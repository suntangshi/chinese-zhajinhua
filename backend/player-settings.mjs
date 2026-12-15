import crypto from'node:crypto';
export const DEFAULT_SETTINGS=Object.freeze({openMode:'public',openEffect:'default',shuffleCount:1,washCount:1,cutFraction:0,dealSpeed:1});
export const identityOf=(name,avatar='')=>crypto.createHash('sha256').update(JSON.stringify([String(name).normalize('NFKC').trim().slice(0,16),String(avatar||'')])).digest('hex');
export function settingsOf(p){return{...DEFAULT_SETTINGS,...p?.preferences};}
export function validateSettings(patch){if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('设置格式错误');const allowed={openMode:['public','private'],openEffect:['default','slam','sequence'],shuffleCount:[1,2,3],washCount:[1,2,3,4,5,6],cutFraction:[0,.25,.5],dealSpeed:[1,2,5]};for(const[k,v]of Object.entries(patch))if(!allowed[k]?.includes(v))throw Error('不支持的牌桌选项');return patch;}
export function dealerOf(r){const winnerId=r.archive?.winnerIds?.[0]||r.lastWinnerId;if(r.hand>0&&winnerId)return r.players.find(p=>p.id===winnerId)||null;return r.players.find(p=>p.seat===r.hostSeat)||null;}
export const mayDeal=(r,p)=>dealerOf(r)?.id===p.id;
export function cutPreparedDeck(r,p){const fraction=settingsOf(p).cutFraction;r.cutAway=Math.floor(52*fraction);r.deck=r.preparedDeck.slice(0,52-r.cutAway);}
export function shuffleStages(p,at){const pref=settingsOf(p),stages=[];let cursor=at;for(let i=0;i<pref.shuffleCount;i++){stages.push({kind:'riffle',at:cursor,until:cursor+1100});cursor+=1100;}for(let i=0;i<pref.washCount;i++){stages.push({kind:'wash',at:cursor,until:cursor+850});cursor+=850;}if(pref.cutFraction){stages.push({kind:'cut',at:cursor,until:cursor+750});cursor+=750;}return{stages,until:cursor};}
