import crypto from "node:crypto";
import { evaluate } from "./cards-v2.mjs";
import { DENOMINATIONS, emptyChips, chipValue, exactChips, addChips, removeChips } from "./chips.mjs";

export const BONUS_RULES = Object.freeze({
  straightFlush: 5, trips: 10, blindFollowRequired: true,
  description: "顺金每位其他参局者付5，豹子付10。至少闷跟过一次，之后看牌仍有资格；底筹和闷开不算闷跟。本人主动亮牌后才领取，每人每局一次；未闷跟的大牌可亮但无喜钱。所有本局参局者支付，含弃牌、比输、已退出者。筹码不足先付可付部分，余款记欠；本局玩家可自愿垫付，欠款清完才可下一局。",
});
const accounts = r => [...r.players, ...(r.departed || [])];
const account = (r, id) => accounts(r).find(p => p.id === id);
export const bonusOutstanding = r => (r.bonusDebts || []).reduce((sum, d) => sum + d.remaining, 0);

export function hydrateBonuses(r, actions = []) {
  r.bonusClaims ??= [];
  r.bonusDebts ??= [];
  if (r.bonusTrackingVersion) return;
  const counts = {}, seen = new Set();
  let last = null;
  for (const a of actions) {
    if (a.type === "look") { seen.add(a.actor); last = null; }
    else if (["call", "toss"].includes(a.type)) {
      last = { actor: a.actor, blind: !seen.has(a.actor) };
      if (last.blind) counts[a.actor] = (counts[a.actor] || 0) + 1;
    } else if (a.type === "undoVote" && a.body?.text?.includes("全员同意")) {
      if (last?.blind) counts[last.actor] = Math.max(0, (counts[last.actor] || 0) - 1);
      last = null;
    } else if (["fold", "compare", "blindOpen", "leave"].includes(a.type)) last = null;
  }
  for (const member of r.participants || []) member.blindCalls ??= counts[member.id] || 0;
  for (const member of r.undoSnapshot?.participants || [])
    member.blindCalls ??= Math.max(0, (counts[member.id] || 0) - (last?.blind && last.actor === member.id ? 1 : 0));
  r.bonusTrackingVersion = 1;
}

export function bonusOffer(r, p) {
  if (r.phase !== "ended" || (r.bonusClaims || []).some(c => c.playerId === p.id)) return null;
  const member = r.participants?.find(m => m.id === p.id);
  if (!member || member.cards?.length !== 3) return null;
  const hand = evaluate(member.cards), perPlayer = hand.cat === 5 ? BONUS_RULES.trips : hand.cat === 4 ? BONUS_RULES.straightFlush : 0;
  return perPlayer ? { kind: hand.name, perPlayer, eligible: (member.blindCalls || 0) > 0 } : null;
}

// Break actual coins against finite bank inventory. Never create value for change.
function draw(wallet, amount, bank) {
  for (let attempt = 0; attempt < 64; attempt++) {
    const chosen = exactChips(wallet, amount);
    if (chosen) { removeChips(wallet, chosen); return chosen; }
    let changed = false;
    for (const v of [...DENOMINATIONS].reverse()) {
      if (v === 1 || !wallet[v]) continue;
      const smaller = Object.fromEntries(DENOMINATIONS.map(n => [n, n < v ? bank[n] : 0]));
      const change = exactChips(smaller, v);
      if (!change) continue;
      wallet[v]--; bank[v]++; removeChips(bank, change); addChips(wallet, change);
      changed = true; break;
    }
    if (!changed) return null;
  }
  return null;
}
function takePayment(r, p, maximum) {
  const reserved = p.pendingCollection || emptyChips();
  const liquid = Object.fromEntries(DENOMINATIONS.map(v => [v, Math.max(0, p.chips[v] - (reserved[v] || 0))]));
  const limit = Math.min(maximum, p.balance, chipValue(p.chips));
  for (let amount = limit; amount > 0; amount--) {
    for (const reverse of [false, true]) {
      const bank = { ...r.bank }, groups = [{ ...liquid }, { ...reserved }], chips = emptyChips();
      let left = amount, valid = true;
      for (const index of reverse ? [1, 0] : [0, 1]) {
        const wanted = Math.min(left, chipValue(groups[index]));
        if (!wanted) continue;
        const chosen = draw(groups[index], wanted, bank);
        if (!chosen) { valid = false; break; }
        addChips(chips, chosen); left -= wanted;
      }
      if (valid && left === 0) {
        r.bank = bank; p.chips = { ...groups[0] }; addChips(p.chips, groups[1]);
        if (p.pendingCollection) p.pendingCollection = groups[1];
        p.balance -= amount; p.walletVersion = (p.walletVersion || 0) + 1;
        return { chips, amount };
      }
    }
  }
  return null;
}

function transfer(r, debt, payer, e, advanced = false) {
  const receiver = account(r, debt.to);
  if (!receiver) return false;
  const paid = takePayment(r, payer, debt.remaining);
  if (!paid) return false;
  addChips(receiver.chips, paid.chips); receiver.balance += paid.amount;
  receiver.walletVersion = (receiver.walletVersion || 0) + 1;
  debt.remaining -= paid.amount;
  debt.payments.push({ playerId: payer.id, name: payer.name, amount: paid.amount, advanced, at: Date.now() });
  const from = r.participants.find(m => m.id === payer.id), to = r.participants.find(m => m.id === receiver.id);
  if (from) from.bonusPaid = (from.bonusPaid || 0) + paid.amount;
  if (to) to.bonusReceived = (to.bonusReceived || 0) + paid.amount;
  (e.bonusTransfers ??= []).push({
    fromId: payer.id, fromName: payer.name, fromSeat: payer.seat,
    toId: receiver.id, toName: receiver.name, toSeat: receiver.seat,
    debtorName: debt.fromName, advanced, ...paid,
  });
  return true;
}

export function syncBonusArchive(r) {
  if (!r.archive || !r.bonusClaims?.length) return;
  for (const member of r.participants) {
    const p = account(r, member.id);
    if (p) { member.endBalance = p.balance; member.transferEnd = p.transferNet || 0; }
  }
  r.archive.players = structuredClone(r.participants);
  r.archive.bonusClaims = structuredClone(r.bonusClaims);
  r.archive.bonusDebts = structuredClone(r.bonusDebts);
}

export function settleBonuses(r, e) {
  if (r.phase !== "ended" || !r.bonusClaims?.length) return;
  // Incoming bonus or a confirmed transfer may fund another outstanding payment.
  for (let pass = 0; pass < 64; pass++) {
    let progress = false;
    for (const d of r.bonusDebts) {
      const payer = account(r, d.from);
      if (d.remaining > 0 && payer && transfer(r, d, payer, e)) progress = true;
    }
    if (!progress) break;
  }
  for (const claim of r.bonusClaims)
    claim.received = r.bonusDebts.filter(d => d.claimId === claim.id).reduce((sum, d) => sum + d.amount - d.remaining, 0);
  syncBonusArchive(r);
}

export function revealBonus(r, p, e) {
  const offer = bonusOffer(r, p);
  if (!offer) throw Error("仅本局尚未亮牌的大牌可在结束后主动亮牌");
  const member = r.participants.find(m => m.id === p.id);
  r.faceUp = [...new Set([...r.faceUp, p.id])];
  const claim = { id: crypto.randomUUID(), handId: r.handId, playerId: p.id, name: p.name, seat: p.seat, ...offer, received: 0, createdAt: Date.now() };
  r.bonusClaims.push(claim);
  if (offer.eligible) for (const other of r.participants.filter(m => m.id !== p.id)) {
    r.bonusDebts.push({ id: crypto.randomUUID(), claimId: claim.id, from: other.id, fromName: other.name, to: p.id, toName: p.name, kind: offer.kind, amount: offer.perPlayer, remaining: offer.perPlayer, payments: [] });
  }
  member.bonusRevealed = true;
  settleBonuses(r, e);
  e.text = offer.eligible ? `${p.name} 亮出${offer.kind}，每人喜钱 ${offer.perPlayer}，已收 ${claim.received}` : `${p.name} 亮出${offer.kind}，本局未闷跟，无喜钱`;
}

export function payBonusDebt(r, p, m, e) {
  if (r.phase !== "ended" || !r.participants?.some(x => x.id === p.id)) throw Error("仅本局玩家可结清或垫付喜钱");
  const debt = r.bonusDebts.find(d => d.id === m.debtId && d.remaining > 0);
  if (!debt) throw Error("这笔喜钱已结清");
  if (!transfer(r, debt, p, e, p.id !== debt.from)) throw Error("筹码不足或无法找零，请先向朋友兑换筹码");
  settleBonuses(r, e);
  e.text = p.id === debt.from ? `${p.name} 已偿还喜钱` : `${p.name} 已为 ${debt.fromName} 垫付喜钱`;
}
export function giveBonus(r,p,target,amount,e) {
  if(r.phase==='collecting')throw Error('收筹中，请稍候');
  if(!target||target===p||![5,10].includes(amount))throw Error('请选择其他玩家及5或10分喜钱');
  if(p.balance<amount||chipValue(p.chips)<amount)throw Error('可用筹码不足');
  const paid=takePayment(r,p,amount);if(!paid||paid.amount!==amount)throw Error('请先兑换可支付的筹码');
  addChips(target.chips,paid.chips);target.balance+=amount;target.walletVersion++;
  p.transferNet=(p.transferNet||0)-amount;target.transferNet=(target.transferNet||0)+amount;
  (e.bonusTransfers??=[]).push({fromId:p.id,fromName:p.name,fromSeat:p.seat,toId:target.id,toName:target.name,toSeat:target.seat,debtorName:p.name,advanced:false,...paid});
  e.text=`${p.name} 给 ${target.name} 喜钱 ${amount}`;
}
