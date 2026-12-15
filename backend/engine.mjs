import {identityOf,settingsOf,validateSettings,dealerOf,mayDeal,cutPreparedDeck,shuffleStages} from "./player-settings.mjs";
import {
  minimumBet,
  raiseLevel,
  captureBet,
  restoreBet,
} from "./betting-v2.mjs";
export { minimumBet } from "./betting-v2.mjs";
import crypto from "node:crypto";
import {
  VERSION,
  evaluate,
  compare as compareV2,
  newDeck,
  shuffle,
} from "./cards-v2.mjs";
import { legalAmounts, isLegacy } from "./betting-v2.mjs";
import { BONUS_RULES, bonusOffer, bonusOutstanding, revealBonus, payBonusDebt, settleBonuses, giveBonus } from "./bonuses.mjs";
import game from "./legacy-game.cjs";
import {
  INITIAL_CHIPS,
  emptyChips,
  chipValue,
  chipsFor,
  addChips,
  takeChips,
  exactChips,
  removeChips,
  DENOMINATIONS,
} from "./chips.mjs";
export { INITIAL_CHIPS, chipValue, takeChips };
export const rules = {
  version: VERSION,
  initial: 200,
  ante: 1,
  description:
    "2–6人好友局，无行动倒计时。首局房主选择首发，后续从赢家逆时针下家开始。每局由首局房主或上局赢家洗发牌，52张无大小王，多遍加密随机洗牌；可设置洗牌、涮牌、切去顶部¼或½，余牌逆时针发三轮，速度可选1x/2x/5x。闷注1–10，明注为闷注两倍，唯闷2对应明5，明注最高20。A23不是顺子，非同花时是含A的最小单牌，同花仍算金花。非同花235只在对豹子时获胜，其他情况按单牌；完全同大时发起者输。多人比牌双方须已看牌且由当前行动者发起；双方一次亮三张，仅两人可见，结果停留3秒后继续。比牌结束后始终从发起者的逆时针下一位在局玩家继续，不额外补跟。最后两人无论是否看牌，须轮到自己且筹码足够才可开牌，当场选择开牌（明）或开牌（私），默认明；公开全桌可见，私密仅最终两人可见。结果与底池留桌回味，上局赢家点击下一局后缓慢收筹再洗牌。初始200积分，1/2/5/20各5枚、10共6枚。大筹码可预付，不抬高有效下注。隐藏面额仅本人可操作，自己半透明，他人不可见。兑付50/100/200须出筹者确认；公共筹码库按等值组合找零，不增减个人积分。撤销跟注须其余全体玩家同意；表决期间冻结资金操作。喜钱规则：至少闷跟一次后，顺金每位其他参局者付5、豹子付10，含弃牌、比输和退出者；本人主动亮牌才领取，每人每局一次。未闷跟的大牌可亮但无喜钱。欠款清完才可下一局。仅虚拟积分。",
};
export const playerAt = (r, seat) => r.players.find((p) => p.seat === seat);
const active = (r) => r.players.filter((p) => !p.folded);
const inHand = (r) =>
  [
    "ante",
    "dealing",
    "playing",
    "revealing",
    "shuffling",
    "readyToDeal",
    "collecting",
  ].includes(r.phase);
const accounts = (r) => [
  ...r.players,
  ...r.departed.filter((p) => p.id && p.chips),
];
const account = (r, id) => accounts(r).find((p) => p.id === id);
export function createRoom(demo = false) {
  return {
    createdAt: Date.now(),
    engineVersion: 2,
    firstSeat: 0,
    handRules: VERSION,
    bank: { 1: 10000, 2: 10000, 5: 10000, 10: 10000, 20: 10000 },
    requests: [],
    grants: {},
    faceUp: [],
    tosses: [],
    blindBase: 1,
    seenFloor: 2,
    autoReadyVersion: 1,
    accountingVersion: 3,
    inviteCode: crypto.randomBytes(4).toString("hex").toUpperCase(),
    code: crypto.randomBytes(18).toString("base64url"),
    players: [],
    hostSeat: 0,
    phase: "lobby",
    pot: 0,
    potChips: emptyChips(),
    turn: 0,
    hand: 0,
    version: 0,
    actions: 0,
    event: null,
    demo,
    updated: Date.now(),
    departed: [],
    pendingRefunds: [],
    exchanges: [],
    bonusClaims: [],
    bonusDebts: [],
    bonusTrackingVersion: 1,
  };
}
export function migrateRoom(r) {
  r.mustFollowSeat = null;
  r.mustFollowAmount = 0;
  for(const p of [...r.players,...(r.departed||[])]){p.identity??=identityOf(p.name,p.avatar);p.preferences=settingsOf(p);p.smokeUsed??=0;}
  r.bonusClaims ??= [];
  r.bonusDebts ??= [];
  if (!r.engineVersion) {
    r.handRules = ["ante", "dealing", "playing", "revealing"].includes(r.phase)
      ? "legacy-v7"
      : VERSION;
    r.engineVersion = 2;
  }
  r.bank ??= { 1: 10000, 2: 10000, 5: 10000, 10: 10000, 20: 10000 };
  r.requests ??= [];
  r.grants ??= {};
  r.faceUp ??= (r.publicShowdownSeats || [])
    .map((seat) => r.players.find((p) => p.seat === seat)?.id)
    .filter(Boolean);
  r.tosses ??= [];
  r.firstSeat ??= r.hostSeat ?? 0;
  r.lastWinnerSeat ??= r.payout?.seat;
  r.lastWinnerId ??= r.archive?.winnerIds?.[0] || r.players.find(p=>p.seat===r.lastWinnerSeat)?.id;
  delete r.deadline;
  if (!r.flowVersion || r.flowVersion < 7) {
    r.lastBet = null;
    r.undoSnapshot = null;
    r.undoVote = null;
    r.flowVersion = 7;
  }
  if (
    r.phase === "revealing" &&
    r.pendingComparison &&
    !r.pendingComparison.stage
  ) {
    const seats = r.pendingComparison.seats;
    r.pendingComparison = {
      ...r.pendingComparison,
      initiator: seats[0],
      target: seats[1],
      fee: r.event?.amount || 1,
      final: r.players.filter((p) => !p.folded).length <= 2,
      stage: "revealing",
    };
    if (
      seats.every((seat) =>
        r.players.find((p) => p.seat === seat)?.opened?.every(Boolean),
      )
    ) {
      r.pendingComparison.stage = "judging";
      r.pendingComparison.judgeAt = Date.now() + 3000;
    }
  }
  if (!r.autoReadyVersion) {
    if (["lobby", "ended"].includes(r.phase))
      r.players.forEach((p) => (p.ready = true));
    r.autoReadyVersion = 1;
  }
  if (r.pendingComparison && !r.pendingComparison.v2) {
    r.pendingComparison.inspected ??= Object.fromEntries(
      r.pendingComparison.seats.map((seat) => [seat, [false, false, false]]),
    );
    if (
      !r.pendingComparison.simultaneous &&
      r.pendingComparison.stage === "judging" &&
      !r.pendingComparison.seats.every((seat) =>
        r.pendingComparison.inspected[seat]?.every(Boolean),
      )
    )
      r.pendingComparison.stage = "revealing";
  }
  if (r.accountingVersion !== 3 && r.phase === "ended") {
    r.lastPotChips = r.potChips;
    r.potChips = emptyChips();
  }
  r.accountingVersion = 3;
  r.hostSeat ??= r.players[0]?.seat ?? 0;
  r.departed ??= [];
  r.potChips ??= chipsFor(r.pot || 0);
  r.blindBase ??= 1;
  r.seenFloor ??= 2;
  r.pendingRefunds ??= [];
  r.exchanges ??= [];
  for (const p of r.players) {
    p.walletVersion ??= 0;
    p.transferNet ??= 0;
    p.profileId ??= null;
    p.avatar ??= "";
    p.hiddenChips ??= [];
    p.chips ??= chipsFor(p.balance);
    p.credit ??= 0;
    p.opened ??= [false, false, false];
    p.antePaid ??= false;
  }
  if (r.pendingComparison && !r.pendingComparison.v2) {
    const c = r.pendingComparison;
    c.v2 = true;
    c.mode = c.final ? "public" : "private";
    c.stage = "judging";
    c.judgeAt = Date.now() + 3000;
    grant(r, c.seats, c.mode);
    determine(r, c);
  }
  return r;
}
export function addPlayer(r, name, profile = {}) {
  const normalized=String(name||'朋友').normalize('NFKC').trim().slice(0,16),avatar=profile.avatar||'',identity=identityOf(normalized,avatar);
  const live=r.players.find(x=>(x.identity||identityOf(x.name,x.avatar))===identity);
  if(live){if(live.connected)throw Error('该玩家已在牌桌，请恢复原窗口');live.connected=true;return live;}
  const returning=[...r.departed].reverse().find(x=>(x.identity||identityOf(x.name,x.avatar))===identity);
  if(r.players.length>=6)throw Error('房间已满');
  if(inHand(r)&&!returning)throw Error('牌局中不能加入');
  const seat=returning&&!playerAt(r,returning.seat)?returning.seat:[0,1,2,3,4,5].find(i=>!playerAt(r,i));
  const p={id:returning?.id||crypto.randomUUID(),identity,profileId:profile.id||null,avatar,seat,name:normalized,secret:returning?.secret||crypto.randomBytes(32).toString('hex'),balance:200,chips:{...INITIAL_CHIPS},credit:0,hiddenChips:[],walletVersion:0,transferNet:0,antePaid:false,ready:true,connected:true,looked:false,folded:false,cards:[],opened:[false,false,false],seenIds:[],preferences:settingsOf(returning),smokeUsed:0};
  if(returning){for(const key of ['balance','chips','credit','hiddenChips','transferNet','pendingCollection','walletVersion','cards','looked','preferences','smokeUsed','smokingAt','smokingUntil','seenIds'])if(returning[key]!==undefined)p[key]=structuredClone(returning[key]);p.walletVersion++;p.folded=inHand(r);p.foldReason=p.folded?'fold':null;p.antePaid=p.folded;r.departed=r.departed.filter(x=>x!==returning);}
  else removeChips(r.bank,INITIAL_CHIPS);
  r.players.push(p);r.players.sort((a,b)=>a.seat-b.seat);r.version++;if(r.players.length===1)r.hostSeat=seat;return p;
}
function available(p) {
  const wallet = { ...p.chips };
  for (const v of DENOMINATIONS)
    wallet[v] = Math.max(0, (wallet[v] || 0) - (p.pendingCollection?.[v] || 0));
  return wallet;
}
function canSee(r, viewer, target) {
  return (
    r.faceUp.includes(target.id) ||
    (r.grants[viewer.id] || []).includes(target.id)
  );
}
function grant(r, seats, mode) {
  const people = seats.map((s) => playerAt(r, s)).filter(Boolean);
  if (mode === "public")
    r.faceUp = [...new Set([...r.faceUp, ...people.map((p) => p.id)])];
  for (const p of people)
    r.grants[p.id] = [
      ...new Set([...(r.grants[p.id] || []), ...people.map((x) => x.id)]),
    ];
}
function determine(r, c) {
  const a = playerAt(r, c.initiator),
    b = playerAt(r, c.target);
  const result = (isLegacy(r) ? game.compareHands : compareV2)(
    a.cards,
    b.cards,
  );
  c.winner = (result > 0 ? a : b).seat;
  c.loser = (result > 0 ? b : a).seat;
  r.compareResult = {
    id: crypto.randomUUID(),
    winner: playerAt(r, c.winner).name,
    loser: playerAt(r, c.loser).name,
  };
}
export function snapshot(r, p, sessionStats) {
  const c = r.pendingComparison;
  return {
    serverNow: Date.now(),
    code: r.code,
    inviteCode: r.inviteCode,
    you: p.seat,
    hostSeat: r.hostSeat,
    phase: r.phase,
    hand: r.hand,
    version: r.version,
    demo: r.demo,
    firstSeat: r.firstSeat ?? r.hostSeat,
    dealerSeat: dealerOf(r)?.seat ?? -1,
    dealerName: dealerOf(r)?.name || r.archive?.players?.find(x=>x.id===r.archive?.winnerIds?.[0])?.name || "上局赢家",
    preferences: settingsOf(p),
    cutAway: r.cutAway||0,
    shuffleStages: r.shuffleStages||[],
    dealInterval: r.dealInterval||500,
    showdown: r.showdown||null,
    handRules: r.handRules,
    rules,
    session: r.session || null,
    sessionStats: sessionStats || null,
    pot:
      r.phase === "ended" || r.phase === "collecting" || r.pendingComparison?.settled
        ? (r.finalPot ?? r.pot)
        : r.pot,
    potChips:
      r.phase === "ended" || r.phase === "collecting" || r.pendingComparison?.settled
        ? r.displayPotChips || emptyChips()
        : r.potChips,
    players: r.players.map((x) => {
      const visible = canSee(r, p, x);
      return {
        id: x.id,
        profileId: x.profileId,
        avatar: x.avatar,
        name: x.name,
        seat: x.seat,
        connected: x.connected,
        ready: x.ready,
        smokeUsed:x.smokeUsed||0,smokingAt:x.smokingAt||0,smokingUntil:x.smokingUntil||0,
        looked: x.looked,
        folded: r.phase === "revealing" && c?.loser === x.seat ? false : x.folded,
        foldReason: x.foldReason || (x.folded && r.compareResult?.loser === x.name ? "compare" : x.folded ? "fold" : null),
        antePaid: x.antePaid,
        walletVersion: x === p ? x.walletVersion : undefined,
        exchangeWalletVersion:x.walletVersion,
        balance: x === p ? x.balance : undefined,
        available: x === p ? chipValue(available(x)) : undefined,
        credit: x === p ? x.credit : undefined,
        hiddenChips: x === p ? x.hiddenChips : [],
        chips: Object.fromEntries(
          DENOMINATIONS.map((v) => [
            v,
            x === p || !x.hiddenChips.includes(v) ? available(x)[v] : 0,
          ]),
        ),
        publicCards: x.cards.map((card) => (visible ? card : null)),
        compared: visible,
        opened: [visible, visible, visible],
      };
    }),
    yourCards: p.cards.map((card) =>
      p.looked || r.phase === "ended" || r.phase === "collecting" || canSee(r, p, p) ? card : null,
    ),
    turn: r.turn,
    minimum: Math.max(
      minimumBet(r, p),
      r.mustFollowSeat === p.seat ? r.mustFollowAmount || 0 : 0,
    ),
    legalAmounts: legalAmounts(r, p),
    blindMinimum: r.blindBase || 1,
    seenMinimum: minimumBet(r, { looked: true }),
    turnMinimum: playerAt(r, r.turn) ? minimumBet(r, playerAt(r, r.turn)) : 0,
    mustFollowSeat: r.mustFollowSeat,
    mustFollowAmount: r.mustFollowAmount,
    canUndo: r.lastBet?.playerId === p.id && !r.undoVote,
    undoVote: r.undoVote || null,
    exchanges:r.exchanges.filter(x=>x.from===p.id||x.to===p.id),
    requests: r.requests.filter((q) => q.from === p.id || q.to === p.id),
    pendingRefunds: r.pendingRefunds,
    bonusRules: BONUS_RULES,
    bonusOffer: bonusOffer(r, p),
    bonusClaims: r.bonusClaims || [],
    bonusDebts: r.bonusDebts || [],
    bonusOutstanding: bonusOutstanding(r),
    canPayBonus: r.phase === "ended" && !!r.participants?.some(m => m.id === p.id),
    comparison: c
      ? {
          seats: c.seats,
          initiator: c.initiator,
          target: c.target,
          mode: c.mode,
          final: c.final,
          stage: c.stage,
          judgeAt: c.judgeAt,
        }
      : null,
    result: r.phase === "revealing" ? null : r.result,
    compareResult: r.phase === "revealing" ? null : r.compareResult,
    collection: r.collection,
    collectUntil: r.collectUntil,
    tosses: r.tosses,
    lastWager: r.lastWager,
    dealSchedule: r.dealSchedule,
    dealStartedAt: r.dealStartedAt,
    shuffleAt: r.shuffleAt,
    shuffleUntil: r.shuffleUntil,
    event:
      r.event &&
      [
        "changeChips",
        "fundRequest",
        "fundReply",
        "refund",
        "exchangeRequest",
        "exchangeReply",
      ].includes(r.event.type) &&
      r.event.seat !== p.seat &&
      r.event.target !== p.seat
        ? { id: r.event.id, type: "walletUpdate", seat: r.event.seat,
            ...(r.event.bonusTransfers?.length ? { bonusTransfers: r.event.bonusTransfers } : {}) }
        : r.event,
  };
}
export function refundPool(r) {
  const returned = [];
  for (const p of accounts(r)) {
    if (!p.credit) continue;
    const chips = exactChips(r.potChips, p.credit);
    if (!chips) continue;
    removeChips(r.potChips, chips);
    addChips(p.chips, chips);
    returned.push({ seat: p.seat, name: p.name, amount: p.credit, chips });
    p.credit = 0;
    p.walletVersion++;
  }
  return returned;
}
export function refundWinners(r) {
  const returned = [];
  r.pendingRefunds = r.pendingRefunds.filter((debt) => {
    const from = account(r, debt.from),
      to = account(r, debt.to);
    if (!from || !to) return true;
    let chips = exactChips(from.chips, debt.amount);
    if (!chips && r.bank) {
      for (let i = 0; i < 1000 && !chips; i++) {
        const value = [20, 10, 5, 2].find((v) => from.chips[v] > 0);
        if (!value) break;
        const give = emptyChips();
        give[value] = 1;
        const combinations = {
            2: { 1: 2 },
            5: { 1: 1, 2: 2 },
            10: { 1: 1, 2: 2, 5: 1 },
            20: { 1: 4, 2: 3, 5: 2 },
          },
          want = { ...emptyChips(), ...combinations[value] },
          bank = { ...r.bank };
        try {
          addChips(bank, give);
          removeChips(bank, want);
        } catch {
          break;
        }
        removeChips(from.chips, give);
        addChips(from.chips, want);
        r.bank = bank;
        chips = exactChips(from.chips, debt.amount);
      }
    }
    if (!chips) return true;
    removeChips(from.chips, chips);
    addChips(to.chips, chips);
    from.walletVersion = (from.walletVersion || 0) + 1;
    to.walletVersion = (to.walletVersion || 0) + 1;
    returned.push({
      fromSeat: from.seat,
      seat: to.seat,
      name: to.name,
      amount: debt.amount,
      chips,
    });
    return false;
  });
  return returned;
}
function pay(r, p, amount, payment, forcePhysical = false) {
  if (p.balance < amount) throw Error("可用积分不足");
  const used = forcePhysical ? 0 : Math.min(p.credit, amount),
    remaining = amount - used;
  let chips = emptyChips();
  if (remaining) {
    if (payment !== undefined && payment !== null) {
      const value = Number(payment);
      if (
        !DENOMINATIONS.includes(value) ||
        value < remaining ||
        !p.chips[value]
      )
        throw Error("所选筹码不足或面额不够");
      chips[value] = 1;
    } else {
      chips = exactChips(p.chips, remaining);
      if (!chips) {
        // Automatic equal-value change keeps blind following usable after a transfer.
        const wallet = { ...p.chips }, bank = { ...r.bank };
        for (let pass=0;pass<64 && !chips;pass++) {
          let changed=false;
          for (const value of [...DENOMINATIONS].reverse()) {
            if (value===1 || !wallet[value]) continue;
            const change=exactChips(Object.fromEntries(DENOMINATIONS.map(v=>[v,v<value?bank[v]:0])),value);
            if (!change) continue;
            wallet[value]--;bank[value]++;removeChips(bank,change);addChips(wallet,change);changed=true;
            chips=exactChips(wallet,remaining);if(chips)break;
          }
          if (!changed) break;
        }
        if (chips) {p.chips=wallet;r.bank=bank;}
        else {
          // If the bank cannot change, prepay the smallest available combination.
          // With a largest denomination of 20, any sufficient wallet can cover
          // the wager with at most 19 extra points; all extra remains credit.
          for(let physical=remaining+1;physical<=Math.min(chipValue(p.chips),remaining+19)&&!chips;physical++)chips=exactChips(p.chips,physical);
        }
        if (!chips) throw Error(`${p.name} 的筹码暂时无法支付，请兑换筹码`);
      }
    }
  }
  removeChips(p.chips, chips);
  addChips(r.potChips, chips);
  p.credit = p.credit - used + chipValue(chips) - remaining;
  p.balance -= amount;
  p.walletVersion++;
  r.pot += amount;
  return {
    chips,
    usedCredit: used,
    physical: chipValue(chips),
    refunds: refundPool(r),
  };
}
function settle(r, winners) {
  const primary = winners[0];
  if (!primary) {
    r.phase = "ended";
    r.turn = -1;
    return;
  }
  r.finalPot = r.pot;
  r.displayPotChips = { ...r.potChips };
  r.lastWinnerSeat = primary.seat;
  r.lastWinnerId = primary.id;
  const oldChips = { ...primary.chips };
  const total = r.pot,
    credits = accounts(r)
      .filter((p) => p.credit)
      .map((p) => ({ id: p.id, amount: p.credit }));
  r.payout = {
    id: crypto.randomUUID(),
    seat: primary.seat,
    chips: { ...r.potChips },
    amount: total,
  };
  r.lastPotChips = { ...r.potChips };
  addChips(primary.chips, r.potChips);
  r.potChips = emptyChips();
  const part = Math.floor(total / winners.length);
  winners.forEach((p, i) => {
    const amount = part + (i < total % winners.length ? 1 : 0);
    p.balance += amount;
    if (p !== primary && amount)
      r.pendingRefunds.push({
        id: crypto.randomUUID(),
        from: primary.id,
        to: p.id,
        amount,
        reason: "平局分池",
      });
  });
  for (const claim of credits) {
    const p = account(r, claim.id);
    p.credit = 0;
    if (p !== primary)
      r.pendingRefunds.push({
        id: crypto.randomUUID(),
        from: primary.id,
        to: p.id,
        amount: claim.amount,
        reason: "退还预付余款",
      });
  }
  r.settlementRefunds = refundWinners(r);
  primary.pendingCollection = Object.fromEntries(
    DENOMINATIONS.map((v) => [v, Math.max(0, primary.chips[v] - oldChips[v])]),
  );
  primary.walletVersion++;
  r.endedAt = Date.now();
  r.endReason = r.endReason || "比牌结束";
  for (const member of r.participants || []) {
    const current = accounts(r).find((p) => p.id === member.id);
    if (current)
      Object.assign(member, {
        endBalance: current.balance,
        transferEnd: current.transferNet || 0,
        endedAt: member.endedAt || r.endedAt,
        won: winners.some((p) => p.id === member.id),
      });
  }
  r.archive = r.participants?.length
    ? {
        handId: r.handId,
        roomId: r.code,
        hand: r.hand,
        rulesVersion: r.handRules,
        firstSeat: r.firstSeat,
        mode: r.finalMode || "fold",
        startedAt: r.startedAt,
        endedAt: r.endedAt,
        pot: total,
        winnerIds: winners.map((p) => p.id),
        reason: r.endReason,
        players: r.participants || [],
        legacy: isLegacy(r),
      }
    : null;
  r.players.forEach((p) => (p.ready = true));
  r.phase = "ended";
  r.result =
    winners.map((p) => p.name).join("、") +
    " 赢得底池 " +
    total +
    (r.pendingRefunds.length ? " · 有待退还余款，请兑换后清账" : "");
  r.turn = -1;
  delete r.pendingComparison;
}
function next(r) {
  const remaining = active(r);
  if (remaining.length <= 1) return settle(r, remaining);
  const seats = remaining.map((p) => p.seat).sort((a, b) => a - b);
  r.turn = seats.find((s) => s > r.turn) ?? seats[0];
}
function beginDeal(r) {
  if(!r.deck||r.deck.length<r.players.length*3)throw Error("请先重新洗牌");
  r.dealInterval=500/settingsOf(dealerOf(r)).dealSpeed;
  const seats = r.players.map((p) => p.seat).sort((a, b) => a - b);
  const first = seats.includes(r.firstSeat)
      ? r.firstSeat
      : (seats.find((s) => s > (r.firstSeat ?? r.hostSeat)) ?? seats[0]),
    i = seats.indexOf(first),
    order = seats.slice(i).concat(seats.slice(0, i));
  r.firstSeat = first;
  r.dealOrder = order;
  r.dealSchedule = [];
  for (let round = 0; round < 3; round++)
    for (const seat of order) {
      playerAt(r, seat).cards.push(r.deck.pop());
      r.dealSchedule.push({
        seat,
        index: round,
        delay: 200 + r.dealSchedule.length * r.dealInterval,
      });
    }
  r.deck = [];
  r.phase = "dealing";
  r.dealStartedAt = Date.now();
  r.startedAt = r.dealStartedAt;
  r.dealingUntil = r.dealStartedAt + 200 + seats.length * 3 * r.dealInterval + Math.min(300,r.dealInterval*.6);
  r.turn = order[0];
  r.participants = r.players.map((p) => ({
    id: p.id,
    profileId: p.profileId,
    name: p.name,
    avatar: p.avatar,
    seat: p.seat,
    cards: structuredClone(p.cards),
    cardType: isLegacy(r)
      ? game.CAT_NAMES[game.evalHand(p.cards).cat]
      : evaluate(p.cards).name,
    startBalance: p.balance + 1,
    transferStart: p.transferNet || 0,
    endedAt: null,
    won: false,
    contributed: 1,
    blindCalls: 0,
  }));
}
export function depart(r, p, reason = "退出房间") {
  if (!r.players.includes(p)) return false;
  const wasTurn = r.turn === p.seat,
    wasInHand = ["ante", "dealing", "playing", "revealing"].includes(r.phase);
  r.undoVote = null;
  r.lastBet = null;
  r.undoSnapshot = null;
  p.folded = true;
  const member = r.participants?.find((x) => x.id === p.id);
  if (member) member.endedAt = Date.now();
  r.players = r.players.filter((x) => x !== p);
  r.departed.push({
    id: p.id,
    secret:p.secret,identity:p.identity,preferences:settingsOf(p),smokeUsed:p.smokeUsed,smokingAt:p.smokingAt,smokingUntil:p.smokingUntil,seenIds:p.seenIds,
    name: p.name,
    profileId:p.profileId,avatar:p.avatar,hiddenChips:p.hiddenChips,pendingCollection:p.pendingCollection,looked:p.looked,
    balance: p.balance,
    chips: { ...p.chips },
    credit: p.credit,
    seat: p.seat,
    transferNet: p.transferNet || 0,
    walletVersion: p.walletVersion,
    cards: p.cards,
    reason,
    at: Date.now(),
  });
  if (r.hostSeat === p.seat)
    r.hostSeat =
      r.players.find((x) => x.connected)?.seat ?? r.players[0]?.seat ?? 0;
  if (wasInHand && !r.pendingComparison?.settled) {
    if (active(r).length <= 1) {
      r.endReason = "其他玩家退出";
      next(r);
    } else if (wasTurn && r.phase === "playing") next(r);
    else if (r.phase === "ante" && r.players.every((x) => x.antePaid))
      beginDeal(r);
    else if (r.phase === "dealing" && !playerAt(r, r.turn))
      r.turn =
        active(r).find((x) => x.seat > p.seat)?.seat ??
        active(r)[0]?.seat ??
        -1;

  }
  r.requests = r.requests.filter((q) => q.from !== p.id && q.to !== p.id);
  r.exchanges = r.exchanges.filter((x) => x.from !== p.id && x.to !== p.id);
  r.event = {
    id: crypto.randomUUID(),
    type: "leave",
    seat: p.seat,
    text: p.name + " " + reason,
  };
  r.version++;
  r.updated = Date.now();
  return true;
}
function exchange(r, p, m, e) {
  if (m.type === "exchangeRequest") {
    const other=playerAt(r,Number(m.target));
    if(!other||other===p||!other.connected)throw Error("请选择在线的兑换对象");
    const check=(input,owner)=>{if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(v=>!DENOMINATIONS.map(String).includes(v)))throw Error("请选择合法筹码组合");const result=emptyChips();for(const v of DENOMINATIONS){const n=input[v]??0;if(!Number.isSafeInteger(n)||n<0||n>available(owner)[v])throw Error("筹码库存已变化，请重新选择");result[v]=n;}return result;};
    let give,want;
    if(m.give||m.want){give=check(m.give,p);want=check(m.want,other);if(DENOMINATIONS.some(v=>want[v]&&other.hiddenChips.includes(v)))throw Error("对方已隐藏该面额，请先请对方显示");}
    else{const value=Number(m.payment);if(!DENOMINATIONS.includes(value)||!available(p)[value])throw Error("请选择自己持有的筹码");give=emptyChips();give[value]=1;const smaller={...available(other)};for(const v of DENOMINATIONS)if(v>=value)smaller[v]=0;want=exactChips(smaller,value);if(!want)throw Error("对方没有等值找零组合");}
    const value=chipValue(give);
    if(!value||value!==chipValue(want))throw Error("双方筹码总分必须相等且大于0");
    if(DENOMINATIONS.every(v=>give[v]===want[v]))throw Error("请选择不同面额的等值组合");
    if(m.walletVersion!==undefined&&m.walletVersion!==p.walletVersion)throw Error("本人筹码已变化，请重新选择");
    if(m.targetWalletVersion!==undefined&&m.targetWalletVersion!==other.walletVersion)throw Error("对方筹码已变化，请重新选择");
    e.target=other.seat;
    r.exchanges = r.exchanges.filter((x) => x.from !== p.id);
    r.exchanges.push({
      id: crypto.randomUUID(),
      from: p.id,
      to: other.id,
      fromName: p.name,
      toName: other.name,
      give,
      want,
      fromVersion:p.walletVersion,toVersion:other.walletVersion,
      amount: value,
    });
    e.text = `已请求 ${other.name} 兑换 ${value} 分筹码，等待确认`;
  } else {
    const proposal = r.exchanges.find(
      (x) => x.id === m.exchangeId && x.to === p.id,
    );
    if (!proposal) throw Error("兑换请求不存在");
    if (m.accept) {
      const from = account(r, proposal.from);
      if (!from) throw Error("对方已退出");
      if(from.walletVersion!==proposal.fromVersion||p.walletVersion!==proposal.toVersion)throw Error("双方筹码已变化，请拒绝后重新申请");
      for (const v of DENOMINATIONS)
        if (
          (available(from)[v] || 0) < proposal.give[v] ||
          (available(p)[v] || 0) < proposal.want[v]
        )
          throw Error("双方筹码已经变化，请重新请求");
      removeChips(from.chips, proposal.give);
      removeChips(p.chips, proposal.want);
      addChips(from.chips, proposal.want);
      addChips(p.chips, proposal.give);
      from.walletVersion++;p.walletVersion++;e.target=from.seat;
      e.text = "筹码兑换已完成";
      e.refunds = [...refundPool(r), ...refundWinners(r)];
    } else e.text = "已拒绝兑换";
    r.exchanges = r.exchanges.filter((x) => x !== proposal);
  }
}
export function act(r, p, m) {
  const saved = structuredClone(r);
  try {
    return actUnsafe(r, p, m);
  } catch (error) {
    restoreRoom(r, saved);
    throw error;
  }
}
function actUnsafe(r, p, m) {
  if (!r.players.includes(p)) throw Error("你已经退出房间");
  if (p.seenIds.includes(m.id)) return false;
  if (!m.id || typeof m.id !== "string" || m.id.length > 100)
    throw Error("缺少动作编号");
  const independent =
    [
      "ready",
      "look",
      "reveal",
      "revealAll",
      "payAnte",
      "exchangeRequest",
      "exchangeReply",
      "refund",
      "undoRequest",
      "undoVote",
      "chipVisibility",
      "fundRequest",
      "fundReply",
      "changeChips",
      "firstSeat",
      "bonusReveal",
      "bonusPay",
      "bonusGift",
      "preferences",
      "smoke",
    ].includes(m.type) && m.hand === r.hand;
  if (m.hand !== undefined && m.hand !== r.hand)
    throw Error("本局已更新，请重试");
  if (m.version !== r.version && !independent)
    throw Error("状态已更新，请重试");
  const e = { id: crypto.randomUUID(), type: m.type, seat: p.seat };
  const before = ["call", "toss"].includes(m.type) ? captureBet(r) : null;
  if (r.undoVote && !["undoVote", "chipVisibility", "preferences", "smoke"].includes(m.type))
    throw Error("正在等待全员撤销表决");
  if(m.type==='preferences'){
    const patch=validateSettings(m.preferences);
    if(r.phase==='shuffling'&&mayDeal(r,p)&&['shuffleCount','washCount','cutFraction'].some(k=>k in patch))throw Error('洗牌中，请稍后更改');
    p.preferences={...settingsOf(p),...patch};
    if(mayDeal(r,p)&&r.phase==='readyToDeal'&&'cutFraction' in patch&&r.preparedDeck){cutPreparedDeck(r,p);r.shuffleAt=Date.now();r.shuffleUntil=r.shuffleAt+750;r.shuffleStages=[{kind:'cut',at:r.shuffleAt,until:r.shuffleUntil}];r.phase='shuffling';}
  }else if(m.type==='smoke'){
    if(!r.hand)throw Error('开局后可以抽烟');
    if(m.target!==undefined&&Number(m.target)!==p.seat)throw Error('只能为自己点烟');
    if((p.smokingUntil||0)>Date.now())throw Error('这支烟还没抽完');
    if((p.smokeUsed||0)>=5)throw Error('本局5根烟已用完');
    p.smokeUsed=(p.smokeUsed||0)+1;p.smokingAt=Date.now();p.smokingUntil=p.smokingAt+50000;
  }else if (m.type === "bonusGift") {
    if(m.walletVersion!==p.walletVersion)throw Error('筹码已变化，请重试');
    giveBonus(r,p,playerAt(r,Number(m.target)),Number(m.amount),e);
  } else if (m.type === "bonusReveal") {
    revealBonus(r, p, e);
  } else if (m.type === "bonusPay") {
    payBonusDebt(r, p, m, e);
  } else if (m.type === "chipVisibility") {
    const value = Number(m.denomination);
    if (!DENOMINATIONS.includes(value) || typeof m.hidden !== "boolean")
      throw Error("请选择自己的筹码面额");
    p.hiddenChips ??= [];
    p.hiddenChips = m.hidden
      ? [...new Set([...p.hiddenChips, value])]
      : p.hiddenChips.filter((v) => v !== value);
  } else if (["fundRequest", "fundReply", "changeChips"].includes(m.type)) {
    walletAction(r, p, m, e);
  } else if (m.type === "firstSeat") {
    if (
      p.seat !== r.hostSeat ||
      r.hand > 0 ||
      !["lobby", "unshuffled", "readyToDeal"].includes(r.phase) ||
      !playerAt(r, Number(m.target))
    )
      throw Error("仅房主可在首局发牌前选择首发");
    r.firstSeat = Number(m.target);
  } else if (m.type === "next") {
    if (!mayDeal(r,p) || r.phase !== "ended")
      throw Error("由上局赢家收筹并准备下一局");
    if (r.pendingRefunds.length) throw Error("请先找零并清退预付余款");
    if (bonusOutstanding(r)) throw Error("请先结清本局喜钱，再开始下一局");
    const winner = accounts(r).find(x => x.id === r.archive?.winnerIds?.[0]);
    r.collection = {
      id: crypto.randomUUID(),
      seat: r.lastWinnerSeat,
      chips: winner?.pendingCollection || r.displayPotChips || emptyChips(),
    };
    r.collectUntil = Date.now() + 2200;
    r.phase = "collecting";
  } else if (m.type === "shuffle") {
    if (bonusOutstanding(r)) throw Error("请先结清本局喜钱");
    if (
      !mayDeal(r,p) ||
      !["lobby", "unshuffled", "readyToDeal"].includes(r.phase)
    )
      throw Error("仅首局房主或上局赢家可洗牌");
    if (
      r.players.length < 2 ||
      r.players.some((x) => !x.connected || !x.ready || x.balance < 1)
    )
      throw Error("至少两人在线且积分足够");
    r.pendingHandId ??= crypto.randomUUID();
    r.preparedDeck=newDeck();const pref=settingsOf(p);for(let i=0;i<pref.shuffleCount+pref.washCount;i++)shuffle(r.preparedDeck);
    cutPreparedDeck(r,p);r.shuffleAt=Date.now();const animation=shuffleStages(p,r.shuffleAt);r.shuffleStages=animation.stages;r.shuffleUntil=animation.until;
    r.phase = "shuffling";
  } else if (m.type === "undoRequest") {
    if (
      r.phase !== "playing" ||
      r.lastBet?.playerId !== p.id ||
      !r.undoSnapshot
    )
      throw Error("只能撤销尚未发生后续操作的本人上一笔跟牌");
    r.undoVote = {
      id: crypto.randomUUID(),
      requester: p.id,
      name: p.name,
      amount: r.lastBet.amount,
      voters: r.players.filter((x) => x !== p).map((x) => x.id),
      votes: {},
    };
  } else if (m.type === "undoVote") {
    const vote = r.undoVote;
    if (!vote || !vote.voters.includes(p.id) || m.voteId !== vote.id)
      throw Error("没有待处理的撤销请求");
    if (typeof m.accept !== "boolean") throw Error("请明确同意或拒绝");
    if (p.id in vote.votes) throw Error("你已表决");
    vote.votes[p.id] = m.accept;
    if (!m.accept) {
      e.text = "撤销被拒绝，继续牌局";
      r.undoVote = null;
      r.lastBet = null;
      r.undoSnapshot = null;
    } else if (vote.voters.every((id) => vote.votes[id] === true)) {
      restoreBet(r, r.undoSnapshot);
      r.undoVote = null;
      r.lastBet = null;
      r.undoSnapshot = null;
      e.text = "全员同意，上一笔跟牌已撤销";
    }
  } else if (["exchangeRequest", "exchangeReply"].includes(m.type))
    exchange(r, p, m, e);
  else if (m.type === "refund") {
    e.refunds = [...refundPool(r), ...refundWinners(r)];
    scatter(r, p.seat, {}, e.id);
    if (!e.refunds.length)
      throw Error("暂无可凑齐的退还组合，请先找朋友兑换筹码");
  } else if (m.type === "ready") {
    if (inHand(r)) throw Error("本局尚未结束");
    p.ready = typeof m.ready === "boolean" ? m.ready : !p.ready;
  } else if (m.type === "start") {
    if (bonusOutstanding(r)) throw Error("请先结清本局喜钱");
    if (!mayDeal(r,p)) throw Error("仅首局房主或上局赢家可发牌");
    if (
      r.phase !== "readyToDeal" ||
      r.players.length < 2 ||
      r.players.some((x) => !x.ready || !x.connected || x.balance < 1)
    )
      throw Error("需要至少2人在线、积分足够且全部准备");
    if (r.pendingRefunds.length)
      throw Error("请先完成上局待退还余款，可兑换筹码后清账");
    r.handRules = VERSION;
    r.handId = r.pendingHandId || crypto.randomUUID();
    delete r.pendingHandId;
    r.startedAt = null;
    r.participants = [];
    r.endedAt = null;
    r.archive = null;
    r.bonusClaims = [];
    r.bonusDebts = [];
    r.bonusTrackingVersion = 1;
    r.endReason = null;
    r.grants = {};
    r.faceUp = [];
    r.tosses = [];
    r.lastWager = null;
    r.lastComparison = null;
    r.showdown=null;
    r.finalMode = null;
    r.pot = 0;
    r.potChips = emptyChips();
    r.blindBase = 1;
    r.seenFloor = 2;
    r.mustFollowSeat = null;
    r.lastBet = null;
    r.undoSnapshot = null;
    r.undoVote = null;
    r.payout = null;
    r.compareResult = null;
    r.publicShowdownSeats = [];
    r.hand++;
    r.actions = 0;
    r.result = null;
    r.revealed = null;
    r.revealSeats = [];
    r.dealSchedule = [];
    delete r.pendingComparison;
    r.phase = "ante";
    e.antes = [];
    for (const x of r.players) {
      x.smokeUsed=0;
      x.cards = [];
      x.looked = false;
      x.folded = false;
      x.foldReason = null;
      x.opened = [false, false, false];
      x.ready = true;
      x.antePaid = false;
      x.credit = 0;
      if (x.chips[1] > 0) {
        const payment = pay(r, x, 1, 1);
        x.antePaid = true;
        e.antes.push({ seat: x.seat, ...payment });
        scatter(r, x.seat, payment.chips, e.id + x.seat);
      }
    }
    if (r.players.every((x) => x.antePaid)) beginDeal(r);
    else e.text = "有人缺少1分底筹，请兑换或选大筹码预付";
  } else if (m.type === "payAnte") {
    if (r.phase !== "ante" || p.antePaid) throw Error("现在不需要交底筹");
    Object.assign(e, pay(r, p, 1, m.payment));
    e.amount = 1;
    scatter(r, p.seat, e.chips, e.id);
    p.antePaid = true;
    if (r.players.every((x) => x.antePaid)) beginDeal(r);
  } else if (["reveal", "revealAll"].includes(m.type)) {
    const c = r.pendingComparison;
    if (
      r.phase !== "revealing" ||
      !c?.seats.includes(p.seat) ||
      c.stage !== "revealing"
    )
      throw Error("现在不能查看比牌");
    const target = c.seats.find((seat) => seat !== p.seat);
    if (m.target !== target) throw Error("比牌时请点击对方的牌");
    c.inspected ??= Object.fromEntries(
      c.seats.map((seat) => [seat, [false, false, false]]),
    );
    if (m.type === "revealAll") c.inspected[p.seat] = [true, true, true];
    else {
      const i = Number(m.index);
      if (!Number.isInteger(i) || i < 0 || i > 2) throw Error("请选择对方的牌");
      c.inspected[p.seat][i] = true;
    }
    if (c.seats.every((seat) => c.inspected[seat].every(Boolean))) {
      c.stage = "judging";
      c.judgeAt = Date.now() + 3000;
      e.text = "双方已看完，3秒后判定";
    }
  } else {
    if (r.phase !== "playing" || p.folded) throw Error("当前不能操作");
    if (m.type === "look") {
      if (p.looked) throw Error("已经看过牌");
      p.looked = true;
      e.text = "已看牌，跟注至少 " + minimumBet(r, p) + " 分";
    } else {
      if (r.turn !== p.seat)
        throw Error("还没轮到你");
      if (!["call", "toss", "fold", "compare", "blindOpen"].includes(m.type))
        throw Error("无效动作");
      let cost = minimumBet(r, p),
        t;
      if (
        r.mustFollowSeat === p.seat &&
        ["compare", "blindOpen"].includes(m.type)
      )
        throw Error("比牌获胜后，请先补跟筹码");
      if (["compare", "blindOpen"].includes(m.type)) {
        if (m.mode !== undefined && !["public", "private"].includes(m.mode))
          throw Error("请选择公开或隐私开牌");
        t =
          m.type === "blindOpen"
            ? active(r).find((x) => x !== p)
            : playerAt(r, m.target);
        if (!t || t === p || t.folded) throw Error("请选择在局玩家");
        if (m.type === "blindOpen" && active(r).length !== 2)
          throw Error("仅剩两人才能开牌");
        if (active(r).length > 2 && p.looked !== t.looked)
          throw Error("已看牌玩家只能与已看牌玩家比牌");
        if (!p.looked && active(r).length > 2)
          throw Error("多人比牌请先看牌，且选择已看牌玩家");
        e.target = t.seat;
      }
      if (m.type !== "fold") {
        cost = Math.max(
          cost,
          r.mustFollowSeat === p.seat ? r.mustFollowAmount || 0 : 0,
        );
        const requested =
          m.type === "toss"
            ? Number(m.payment) > (p.looked ? 20 : 10) && !isLegacy(r)
              ? Number(m.amount)
              : Number(m.payment)
            : m.amount === undefined
              ? cost
              : Number(m.amount);
        if (
          !Number.isSafeInteger(requested) ||
          requested < cost ||
          requested > 100000
        )
          throw Error(`本次至少需要 ${cost} 分`);
        cost = requested;
        const pricing = { ...r };
        raiseLevel(pricing, p, cost);
        if (m.type === "toss") {
          if (!DENOMINATIONS.includes(Number(m.payment)))
            throw Error("请选择一枚实际筹码");
          e.type = "call";
          e.direct = true;
        }
        Object.assign(e, pay(r, p, cost, m.payment, m.type === "toss"));
        e.amount = cost;
        raiseLevel(r, p, cost);
        const member = r.participants?.find((x) => x.id === p.id);
        if (member) {
          member.contributed += cost;
          if (["call", "toss"].includes(m.type) && !p.looked)
            member.blindCalls = (member.blindCalls || 0) + 1;
        }
        r.lastWager = {
          seat: p.seat,
          name: p.name,
          amount: cost,
          chips: e.chips,
          credit: e.usedCredit,
          physical: e.physical,
          prepaid: p.credit,
          refunded: (e.refunds || [])
            .filter((x) => x.seat === p.seat)
            .reduce((n, x) => n + x.amount, 0),
        };
        scatter(r, p.seat, e.chips, e.id);
      } else {
        p.folded = true;
        p.foldReason = "fold";
        const member = r.participants?.find((x) => x.id === p.id);
        if (member) member.endedAt = Date.now();
      }
      r.actions++;
      r.mustFollowSeat = null;
      if (t) {
        const final = active(r).length === 2,
          mode = final
            ? (m.mode || settingsOf(p).openMode) === "private"
              ? "private"
              : "public"
            : "private";
        const effect=final?(m.effect||settingsOf(p).openEffect):'default';
        if(!['default','slam','sequence'].includes(effect))throw Error('开牌效果不支持');
        const actualMode=effect==='slam'?'public':mode;
        r.showdown={id:e.id,seats:[p.seat,t.seat],final,mode:actualMode,effect,at:Date.now()};
        r.phase = "revealing";
        r.pendingComparison = {
          v2: true,
          seats: [p.seat, t.seat],
          initiator: p.seat,
          target: t.seat,
          fee: cost,
          final,
          mode:actualMode,
          stage: "judging",
          judgeAt: Date.now() + 3000 + (effect==='sequence'?1260:effect==='slam'?650:0),
        };
        if (final) {
          r.grants = {};
          r.faceUp = [];
          r.finalMode = actualMode;
        }
        grant(r, [p.seat, t.seat], actualMode);
        determine(r, r.pendingComparison);
        const compared=r.pendingComparison,loser=playerAt(r,compared.loser);loser.folded=true;loser.foldReason="compare";const eliminated=r.participants?.find(x=>x.id===loser.id);if(eliminated)eliminated.endedAt=Date.now();
        if(final){r.endReason='最终开牌';settle(r,[playerAt(r,compared.winner)]);compared.settled=true;r.pendingComparison=compared;r.phase='revealing';}
        e.type = "compare";
        e.target = t.seat;
        e.text = "双方牌面已展示，3秒后判定";
      } else {
        if (m.type === "fold" && active(r).length <= 1)
          r.endReason = "其他玩家弃牌";
        next(r);
      }
    }
  }
  if (
    ![
      "undoRequest",
      "undoVote",
      "chipVisibility",
      "fundRequest",
      "fundReply",
      "changeChips",
      "firstSeat",
      "preferences",
      "smoke",
    ].includes(m.type)
  ) {
    r.lastBet = null;
    r.undoSnapshot = null;
    if (before && r.phase === "playing") {
      r.lastBet = { playerId: p.id, amount: e.amount };
      r.undoSnapshot = before;
    }
  }

  settleBonuses(r, e);
  r.event = e;
  r.version++;
  r.updated = Date.now();
  p.seenIds.push(m.id);
  p.seenIds = p.seenIds.slice(-256);
  return true;
}
export function tickRoom(r, now = Date.now()) {
  if (r.phase === "shuffling" && now >= r.shuffleUntil) {
    r.phase = "readyToDeal";
    r.version++;
    return true;
  }
  if (r.phase === "collecting" && now >= r.collectUntil) {
    for (const p of accounts(r)) p.pendingCollection = null;
    r.displayPotChips = emptyChips();
    r.pot = 0;
    r.tosses = [];
    r.collection = null;
    r.phase = "unshuffled";
    const seats = r.players.map((p) => p.seat).sort((a, b) => a - b);
    r.firstSeat = seats.find((s) => s > r.lastWinnerSeat) ?? seats[0] ?? 0;
    for (const p of r.players) p.cards = [];
    r.grants = {};
    r.faceUp = [];
    r.version++;
    return true;
  }
  if (
    r.phase === "revealing" &&
    r.pendingComparison &&
    now >= r.pendingComparison.judgeAt
  ) {
    const c=r.pendingComparison,winner=playerAt(r,c.winner),loser=playerAt(r,c.loser);
    if(c.settled){r.phase='ended';delete r.pendingComparison;}
    else {
      if(loser){loser.folded=true;loser.foldReason="compare";const member=r.participants?.find(x=>x.id===loser.id);if(member)member.endedAt??=now;}
      r.phase='playing';r.turn=c.initiator;delete r.pendingComparison;
      if(c.final&&winner)settle(r,[winner]);else if(active(r).length<=1)settle(r,active(r));
      else { r.mustFollowSeat=null; r.mustFollowAmount=0; next(r); }
    }
    r.event={id:crypto.randomUUID(),type:'compareResult',seat:c.winner,target:c.loser,text:(r.compareResult?.loser||'玩家')+' 输了'};
    r.version++;
    r.updated = now;
    return true;
  }
  if (r.phase === "dealing") {
    if (now < r.dealingUntil) return false;
    r.phase = "playing";
    r.version++;
    r.updated = Date.now();
    r.event = {
      id: crypto.randomUUID(),
      type: "dealt",
      text: "逆时针发牌完成",
    };
    return true;
  }
  if (!r.demo) return false;
  if (r.phase === "ante") {
    const p = r.players.find((x) => !x.antePaid && x.seat !== r.hostSeat);
    if (!p) return false;
    act(r, p, {
      type: "payAnte",
      payment: DENOMINATIONS.find((v) => p.chips[v] > 0),
      id: crypto.randomUUID(),
      version: r.version,
      hand: r.hand,
    });
    return true;
  }
  if (r.phase !== "playing") return false;
  const p = playerAt(r, r.turn);
  if (!p || p.seat === r.hostSeat) {
    r.botAt = null;
    return false;
  }
  if (!r.botAt) r.botAt = now + 1800;
  if (now < r.botAt) return false;
  if (!p.looked) {
    act(r, p, {
      type: "look",
      id: crypto.randomUUID(),
      version: r.version,
      hand: r.hand,
    });
    r.botAt = null;
    return true;
  }
  const cost = Math.max(
      minimumBet(r, p),
      r.mustFollowSeat === p.seat ? r.mustFollowAmount || 0 : 0,
    ),
    remaining = Math.max(0, cost - p.credit),
    payment = exactChips(p.chips, remaining)
      ? undefined
      : DENOMINATIONS.find((v) => v >= remaining && p.chips[v]);
  act(r, p, {
    type: p.balance >= cost ? "call" : "fold",
    payment,
    id: crypto.randomUUID(),
    version: r.version,
  });
  r.botAt = null;
  return true;
}

export function restoreRoom(r, saved) {
  const people = new Map(r.players.map((p) => [p.id, p]));
  for (const key of Object.keys(r)) delete r[key];
  Object.assign(r, saved);
  r.players = r.players.map((s) => {
    const original = people.get(s.id);
    if (!original) return s;
    for (const key of Object.keys(original)) delete original[key];
    return Object.assign(original, s);
  });
}
function scatter(r, seat, chips, id) {
  r.tosses ??= [];
  for (const v of DENOMINATIONS)
    for (let i = 0; i < (chips?.[v] || 0); i++)
      r.tosses.push({
        id: `${id}-${v}-${i}`,
        value: v,
        seat,
        u: crypto.randomInt(15, 85) / 100,
        v: crypto.randomInt(20, 80) / 100,
        rotation: crypto.randomInt(-50, 51),
      });
  const remaining = { ...r.potChips };
  r.tosses = r.tosses.filter((c) =>
    remaining[c.value] > 0 ? (remaining[c.value]--, true) : false,
  );
}
function walletAction(r, p, m, e) {
  if (r.phase === "collecting") throw Error("收筹中，请稍候");
  if (m.type === "fundRequest") {
    const donor = playerAt(r, Number(m.target)),
      amount = Number(m.amount);
    if (!donor || donor === p || ![50, 100, 200].includes(amount))
      throw Error("请选择朋友与50/100/200积分");
    if (r.requests.some((q) => q.from === p.id && q.to === donor.id))
      throw Error("已有待确认的兑付请求");
    r.requests.push({
      id: crypto.randomUUID(),
      from: p.id,
      to: donor.id,
      fromName: p.name,
      toName: donor.name,
      amount,
    });
    e.text = `已向 ${donor.name} 申请 ${amount} 积分，等待确认`;
    return;
  }
  if (m.walletVersion !== p.walletVersion)
    throw Error("筹码已变化，请重新选择");
  if (m.type === "fundReply") {
    const q = r.requests.find((q) => q.id === m.requestId && q.to === p.id);
    if (!q || typeof m.accept !== "boolean")
      throw Error("兑付请求不存在或已处理");
    if (m.accept) {
      const receiver = r.players.find((x) => x.id === q.from);
      if (!receiver) throw Error("申请人已离开");
      if (p.balance < q.amount) throw Error("可用积分不足");
      const chips = exactChips(available(p), q.amount);
      if (!chips)
        throw Error("现有筹码无法凑齐，请先找零；待收筹或预付积分不可转出");
      removeChips(p.chips, chips);
      addChips(receiver.chips, chips);
      p.balance -= q.amount;
      receiver.balance += q.amount;
      p.transferNet -= q.amount;
      receiver.transferNet += q.amount;
      p.walletVersion++;
      receiver.walletVersion++;
      e.amount = q.amount;
      e.chips = chips;
      e.target = receiver.seat;
      e.text = `${p.name} 已兑付 ${q.amount} 给 ${receiver.name}`;
    } else e.text = "已拒绝兑付请求";
    r.requests = r.requests.filter((x) => x !== q);
    return;
  }
  if (m.type === "changeChips") {
    const selected = m.chips;
    if (
      !selected ||
      typeof selected !== "object" ||
      Object.keys(selected).some((v) => ![2, 5, 10, 20].includes(Number(v)))
    )
      throw Error("请选择自己的大筹码");
    const give = emptyChips(),
      want = emptyChips(),
      combinations = {
        2: { 1: 2 },
        5: { 1: 1, 2: 2 },
        10: { 1: 1, 2: 2, 5: 1 },
        20: { 1: 4, 2: 3, 5: 2 },
      };
    for (const v of [2, 5, 10, 20]) {
      const n = selected[v] || 0;
      if (!Number.isSafeInteger(n) || n < 0 || n > available(p)[v])
        throw Error("所选筹码不足或已经变化");
      give[v] = n;
      for (const [value, count] of Object.entries(combinations[v]))
        want[value] += count * n;
    }
    if (!chipValue(give)) throw Error("请至少选择一枚筹码");
    const bankAfter = { ...r.bank };
    addChips(bankAfter, give);
    removeChips(bankAfter, want);
    removeChips(p.chips, give);
    addChips(p.chips, want);
    r.bank = bankAfter;
    p.walletVersion++;
    e.give = give;
    e.want = want;
    e.amount = chipValue(give);
    e.refunds = [...refundPool(r), ...refundWinners(r)];
    e.text = `已按默认组合找零 ${e.amount} 积分，余额不变`;
  }
}
