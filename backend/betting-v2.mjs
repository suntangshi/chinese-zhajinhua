import {
  minimumBet as oldMinimum,
  raiseLevel as oldRaise,
  captureBet as oldCapture,
  restoreBet as oldRestore,
} from "./table-flow.mjs";
export function captureBet(r) {
  return {
    ...oldCapture(r),
    tosses: structuredClone(r.tosses || []),
    lastWager: structuredClone(r.lastWager || null),
    participants: structuredClone(r.participants || []),
  };
}
export function restoreBet(r, before) {
  oldRestore(r, before);
  r.tosses = before.tosses;
  r.lastWager = before.lastWager;
  r.participants = before.participants;
  for (const p of [...r.players, ...r.departed])
    p.walletVersion = (p.walletVersion || 0) + 1;
}
export const seenRate = (b) => (b === 2 ? 5 : b * 2);
export const isLegacy = (r) => r.handRules === "legacy-v7";
export function minimumBet(r, p) {
  return isLegacy(r)
    ? oldMinimum(r, p)
    : p.looked
      ? seenRate(r.blindBase || 1)
      : r.blindBase || 1;
}
export function legalAmounts(r, p) {
  if (isLegacy(r)) return [];
  return Array.from({ length: 10 }, (_, i) =>
    p.looked ? seenRate(i + 1) : i + 1,
  ).filter((v) => v >= minimumBet(r, p));
}
export function raiseLevel(r, p, amount) {
  if (isLegacy(r)) return oldRaise(r, p, amount);
  const base = p.looked
    ? Array.from({ length: 10 }, (_, i) => i + 1).find(
        (b) => seenRate(b) === amount,
      )
    : amount;
  if (!base || base < (r.blindBase || 1) || base > 10)
    throw Error(
      p.looked
        ? "明牌请选合法档位：2、5、6、8、10、12、14、16、18、20"
        : "闷牌上限10，不能降低当前跟注",
    );
  r.blindBase = base;
  r.seenFloor = seenRate(base);
}
