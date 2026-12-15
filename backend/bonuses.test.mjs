import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoom, addPlayer, act, tickRoom, playerAt, depart, snapshot, chipValue, migrateRoom } from "./engine.mjs";
import { hydrateBonuses, bonusOutstanding } from "./bonuses.mjs";
import { createStore } from "./store.mjs";

const trips = [{ r: 14, s: 0 }, { r: 14, s: 1 }, { r: 14, s: 2 }];
const straightFlush = [{ r: 7, s: 1 }, { r: 8, s: 1 }, { r: 9, s: 1 }];
function a(r, seat, type, extra = {}) { return act(r, playerAt(r, seat), { id: crypto.randomUUID(), hand: r.hand, version: r.version, walletVersion: playerAt(r, seat)?.walletVersion, type, ...extra }); }
function setup(n = 3) { const r = createRoom(); for (let i = 0; i < n; i++) addPlayer(r, "玩家" + i); a(r, 0, "shuffle"); tickRoom(r, r.shuffleUntil); a(r, 0, "start"); tickRoom(r, r.dealingUntil); return r; }
function hand(r, seat, cards) { r.players[seat].cards = structuredClone(cards); r.participants[seat].cards = structuredClone(cards); }
function wealth(r) { return chipValue(r.bank) + chipValue(r.potChips) + [...r.players, ...r.departed].reduce((s, p) => s + chipValue(p.chips), 0); }
function end(r) { while (r.phase === "playing") { const other = r.players.find(p => !p.folded && p.seat !== 0); if (!other) break; if (r.turn === 0) a(r, 0, "call"); else a(r, r.turn, "fold"); } assert.equal(r.phase, "ended"); }

test("blind-follow winner may choose to reveal; all participants pay actual chips once", () => {
 const r = setup(); hand(r, 0, trips); a(r, 0, "call"); a(r, 1, "fold"); depart(r, playerAt(r, 2));
 const p = playerAt(r, 0), total = wealth(r), before = p.balance;
 assert.equal(snapshot(r, p).bonusOffer.eligible, true);
 assert.ok(snapshot(r, p).yourCards.every(Boolean));
 assert.ok(snapshot(r, p).players[0].publicCards.every(c => !c));
 a(r, 0, "bonusReveal"); assert.equal(p.balance, before + 20); assert.equal(wealth(r), total);
 assert.equal(r.bonusDebts.length, 2); assert.ok(r.bonusDebts.every(d => d.remaining === 0));
 assert.equal(snapshot(r, p).yourCards.length, 3); assert.ok(snapshot(r, p).players[0].publicCards.every(Boolean));
 assert.throws(() => a(r, 0, "bonusReveal")); assert.equal(p.balance, before + 20);
 assert.equal(r.event.bonusTransfers.length, 2);
});
test("looking immediately gives no bonus; non-large hands never offer a reveal button", () => {
 const r = setup(2); hand(r, 0, straightFlush); a(r, 0, "look"); a(r, 0, "call"); a(r, 1, "fold");
 const balance = r.players[0].balance; assert.equal(snapshot(r, r.players[0]).bonusOffer.eligible, false);
 a(r, 0, "bonusReveal"); assert.equal(r.players[0].balance, balance); assert.equal(r.bonusDebts.length, 0);
 assert.equal(snapshot(r, r.players[1]).bonusOffer, null);
});
test("multiple large hands claim separately; winner/loser status does not exclude a participant", () => {
 const r = setup(); hand(r, 0, trips); hand(r, 1, straightFlush);
 for (let seat = 0; seat < 3; seat++) a(r, seat, "call");
 a(r, 0, "look"); a(r, 0, "call"); a(r, 1, "fold"); a(r, 2, "fold");
 const balances = r.players.map(p => p.balance), total = wealth(r);
 a(r, 0, "bonusReveal"); a(r, 1, "bonusReveal");
 assert.deepEqual(r.players.map((p,i) => p.balance - balances[i]), [15, 0, -15]);
 assert.equal(wealth(r), total); assert.equal(bonusOutstanding(r), 0);
});
test("insufficient chips stay as debt across reload; explicit advance clears it and unblocks next", () => {
 const r = setup(2); hand(r, 0, trips); a(r, 0, "call"); a(r, 1, "fold");
 const debtor = r.players[1]; for (const v of [1,2,5,10,20]) { r.bank[v] += debtor.chips[v]; debtor.chips[v] = 0; } debtor.balance = 0;
 const total = wealth(r); a(r, 0, "bonusReveal"); assert.equal(bonusOutstanding(r), 10);
 assert.throws(() => a(r, 0, "next"), /喜钱/);
 const loaded = JSON.parse(JSON.stringify(r)); migrateRoom(loaded); hydrateBonuses(loaded);
 assert.equal(bonusOutstanding(loaded), 10);
 // Even a zero-liquid winner can fund the advance from their already-owned winnings.
 a(loaded, 0, "bonusPay", { debtId: loaded.bonusDebts[0].id });
 assert.equal(bonusOutstanding(loaded), 0); assert.equal(wealth(loaded), total);
 a(loaded, 0, "next"); assert.equal(loaded.phase, "collecting");
});
test("undone blind contribution cannot qualify for a bonus", () => {
 const r = setup(2); hand(r, 0, trips); a(r, 0, "call"); a(r, 0, "undoRequest");
 a(r, 1, "undoVote", { voteId: r.undoVote.id, accept: true });
 assert.equal(r.participants[0].blindCalls, 0); a(r, 0, "look"); a(r, 0, "call"); a(r, 1, "fold");
 assert.equal(snapshot(r, r.players[0]).bonusOffer.eligible, false);
});
test("bonus is unavailable mid-hand, private until manual reveal, and archived profit remains zero sum", () => {
 const r = setup(2); hand(r, 0, trips); const store = createStore(":memory:");
 a(r, 0, "call"); assert.throws(() => a(r, 0, "bonusReveal")); a(r, 1, "fold"); store.commit(r);
 const old = store.list()[0].players[0].endBalance;
 a(r, 0, "bonusReveal"); store.commit(r, { type: "bonusReveal", actor: r.players[0].id, event: r.event });
 const h = store.list()[0]; assert.equal(h.players[0].endBalance, old + 10); assert.equal(h.bonusClaims.length, 1);
 assert.equal(h.players.reduce((s,p) => s + p.endBalance-p.startBalance-(p.transferEnd-p.transferStart), 0), 0);
 store.db.close();
});
test("upgrade rebuilds blind-follow eligibility from persisted look/call/approved-undo history", () => {
 const r = setup(2); delete r.bonusTrackingVersion; r.participants.forEach(p => delete p.blindCalls);
 const [p,q] = r.players;
 hydrateBonuses(r, [{actor:p.id,type:"call",body:{}},{actor:p.id,type:"undoVote",body:{text:"全员同意，上一笔跟牌已撤销"}},{actor:p.id,type:"look",body:{}},{actor:p.id,type:"call",body:{}},{actor:q.id,type:"toss",body:{}},{actor:q.id,type:"look",body:{}}]);
 assert.equal(r.participants[0].blindCalls, 0); assert.equal(r.participants[1].blindCalls, 1);
});
test("public bonus repayment animation survives private wallet-event filtering", () => {
 const r = setup(), observer = r.players[2];
 r.event = { id: "repayment", type: "fundReply", seat: 0, target: 1, amount: 100,
   bonusTransfers: [{ fromId:r.players[1].id, toId:observer.id, amount:5, chips:{5:1} }] };
 const event = snapshot(r, observer).event;
 assert.equal(event.type, "walletUpdate"); assert.equal(event.amount, undefined);
 assert.equal(event.bonusTransfers[0].amount, 5);
});
