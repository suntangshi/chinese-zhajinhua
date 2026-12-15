import crypto from "node:crypto";
export const VERSION = "friends-v2";
export const CAT_NAMES = ["单牌", "对子", "顺子", "金花", "顺金", "豹子"];
export function newDeck() {
  return Array.from({ length: 52 }, (_, i) => ({
    r: 2 + (i % 13),
    s: Math.floor(i / 13),
  }));
}
export function shuffle(deck) {
  for (let pass = 0; pass < 3; pass++)
    for (let i = deck.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
  return deck;
}
export function evaluate(cards) {
  if (cards.length !== 3) throw Error("需要三张牌");
  const rs = cards.map((c) => c.r).sort((a, b) => b - a),
    flush = cards.every((c) => c.s === cards[0].s),
    straight = rs[0] - rs[1] === 1 && rs[1] - rs[2] === 1,
    breaker = !flush && rs.join(",") === "5,3,2";
  if (rs[0] === rs[2])
    return { cat: 5, key: [rs[0]], name: CAT_NAMES[5], breaker };
  if (flush && straight)
    return { cat: 4, key: [rs[0]], name: CAT_NAMES[4], breaker };
  if (flush) return { cat: 3, key: rs, name: CAT_NAMES[3], breaker };
  if (straight) return { cat: 2, key: [rs[0]], name: CAT_NAMES[2], breaker };
  if (rs[0] === rs[1] || rs[1] === rs[2])
    return {
      cat: 1,
      key: [rs[1], rs[0] === rs[1] ? rs[2] : rs[0]],
      name: CAT_NAMES[1],
      breaker,
    };
  return {
    cat: 0,
    key: rs,
    name: breaker ? "单牌 · 235" : CAT_NAMES[0],
    breaker,
  };
}
// 235 > trips is deliberately cyclic: only compare two hands, never sort a table.
export function compare(a, b) {
  const x = evaluate(a),
    y = evaluate(b);
  if (x.breaker && y.cat === 5) return 1;
  if (y.breaker && x.cat === 5) return -1;
  if (x.cat !== y.cat) return x.cat - y.cat;
  for (let i = 0; i < x.key.length; i++)
    if (x.key[i] !== y.key[i]) return x.key[i] - y.key[i];
  return 0;
}
