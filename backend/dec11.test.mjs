import {test}from'node:test';import assert from'node:assert/strict';
import{createRoom,addPlayer,act,tickRoom,snapshot,chipValue}from'./engine.mjs';
import{createStore}from'./store.mjs';import{summarizePlayers}from'./session-stats.mjs';
const a=(r,i,type,x={})=>act(r,r.players.find(p=>p.seat===i),{type,id:crypto.randomUUID(),hand:r.hand,version:r.version,walletVersion:r.players.find(p=>p.seat===i)?.walletVersion,...x});
const setup=n=>{const r=createRoom();for(let i=0;i<n;i++)addPlayer(r,'p'+i);a(r,0,'shuffle');tickRoom(r,r.shuffleUntil);a(r,0,'start');tickRoom(r,r.dealingUntil);return r};
const total=r=>chipValue(r.bank)+chipValue(r.potChips)+[...r.players,...r.departed].reduce((s,p)=>s+chipValue(p.chips),0);
test('confirmed transfer of large chips can immediately fund a blind follow with exact value',()=>{
 const r=setup(2),p=r.players[0];for(const v of[1,2,5,10,20]){r.bank[v]+=p.chips[v];p.chips[v]=0;}r.bank[20]-=2;p.chips[20]=2;p.balance=40;
 const before=total(r);a(r,0,'fundRequest',{target:1,amount:100});a(r,1,'fundReply',{requestId:r.requests[0].id,accept:true});
 assert.equal(p.looked,false);assert.equal(p.balance,140);assert.equal(p.chips[1],0);
 const pot=r.pot;a(r,0,'call');assert.equal(p.looked,false);assert.equal(p.balance,139);assert.equal(r.pot,pot+1);assert.equal(r.event.physical,1);assert.equal(total(r),before);assert.equal(r.turn,1);
});
test('manual 5/10 gifts move real chips without advancing the turn or inventing funds',()=>{
 const r=setup(3),before=r.players.map(p=>p.balance),wealth=total(r),turn=r.turn;
 a(r,0,'bonusGift',{target:1,amount:5});assert.equal(r.turn,turn);assert.deepEqual(r.players.map(p=>p.balance-before[p.seat]),[-5,5,0]);assert.equal(r.event.bonusTransfers[0].amount,5);assert.equal(total(r),wealth);
 const prior=JSON.stringify(r);assert.throws(()=>a(r,0,'bonusGift',{target:1,amount:20}));assert.equal(JSON.stringify(r),prior);
 a(r,1,'bonusGift',{target:2,amount:10});assert.equal(r.players[1].looked,false);assert.equal(r.turn,turn);assert.equal(total(r),wealth);
});
test('a sufficient blind wallet can prepay multiple coins even without bank change',()=>{
 const r=setup(2),p=r.players[0];p.chips={1:0,2:3,5:0,10:0,20:0};p.balance=6;r.bank={1:0,2:0,5:0,10:0,20:0};
 const before=total(r);a(r,0,'call',{amount:5});assert.equal(p.looked,false);assert.equal(p.balance,1);assert.equal(r.event.physical,6);assert.equal(r.turn,1);assert.equal(total(r),before);
});
test('comparison always resumes after initiator, skipping eliminated target but never other live seats',()=>{
 for(const initiatorWins of[false,true]){const r=setup(5);for(let i=0;i<2;i++)a(r,i,'call');a(r,2,'look');a(r,4,'look');
 r.players[2].cards=initiatorWins?[{r:14,s:0},{r:14,s:1},{r:14,s:2}]:[{r:7,s:0},{r:5,s:1},{r:3,s:2}];r.players[4].cards=initiatorWins?[{r:7,s:0},{r:5,s:1},{r:3,s:2}]:[{r:14,s:0},{r:14,s:1},{r:14,s:2}];
 a(r,2,'compare',{target:4});tickRoom(r,r.pendingComparison.judgeAt);assert.equal(r.turn,3);a(r,3,'call');assert.equal(r.turn,initiatorWins?0:4);}
});
test('blind survivor privately receives their cards after opponent folds; public faces stay hidden',()=>{
 const r=setup(2);a(r,0,'fold');assert.equal(r.phase,'ended');assert.ok(snapshot(r,r.players[1]).yourCards.every(Boolean));assert.ok(snapshot(r,r.players[0]).players[1].publicCards.every(x=>!x));
});
test('room URLs allocate stable per-Beijing-day sessions and OR player filters precede limits',()=>{
 const db=createStore(':memory:'),at=Date.UTC(2026,11,10,16,5),rooms=[];
 for(let i=0;i<3;i++){const r=createRoom();r.createdAt=at+i;addPlayer(r,'A',{id:'A'});addPlayer(r,i===1?'C':'B',{id:i===1?'C':'B'});db.commit(r);rooms.push(r);assert.equal(r.session.day,'2026-12-11');assert.equal(r.session.number,i+1);db.commit(r);assert.equal(r.session.number,i+1);
 r.archive={handId:'hand'+i,roomId:r.code,hand:1,startedAt:at+i,endedAt:at+1000+i,players:r.players.map((p,j)=>({...p,cardType:'单牌',won:j===0,startBalance:200,endBalance:j===0?201:199,transferStart:0,transferEnd:0}))};db.commit(r);}
 assert.equal(db.listSessions().length,3);assert.equal(db.stats().sessions,3);
 assert.equal(db.list({session:rooms[1].code}).length,1);assert.equal(db.list({players:['C'],limit:1})[0].roomId,rooms[1].code);
 assert.equal(db.stats({players:['A','C']}).players.length,2);assert.equal(db.stats({players:['C']}).players[0].hands,1);assert.equal(db.stats({session:rooms[0].code}).sessions,1);
 const summary=db.roomSummary(rooms[0]);assert.equal(summary.totalHands,1);assert.ok(summary.players.every(p=>p.balance===200));assert.ok(!JSON.stringify(summary).includes('secret'));assert.ok(!JSON.stringify(summary).includes('cards'));db.db.close();
});
test('winning and losing streaks count only each player’s actual completed appearances',()=>{
 const hs=[true,true,false,false,false,true].map((won,i)=>({roomId:'one',hand:i+1,startedAt:i,endedAt:i+1,players:[{id:'A',name:'A',won,startBalance:200,endBalance:200,cardType:i===0?'豹子':i===1?'顺金':'金花'}]}));
 hs.splice(2,0,{roomId:'one',hand:20,startedAt:1.5,endedAt:2,players:[{id:'B',name:'B',won:true,startBalance:200,endBalance:200,cardType:'单牌'}]});
 const row=summarizePlayers(hs).find(p=>p.id==='A');assert.equal(row.hands,6);assert.equal(row.wins,3);assert.equal(row.maxWinStreak,2);assert.equal(row.maxLoseStreak,3);assert.equal(row.trips,1);assert.equal(row.straightFlush,1);assert.equal(row.flush,4);
});
