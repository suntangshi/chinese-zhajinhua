'use strict';
// 炸金花牌型逻辑:52张牌(无大小王),每局全部收回重新洗牌
const crypto = require('crypto');

// 牌: { r: 2..14 (A=14), s: 0..3 (0黑桃 1红桃 2梅花 3方块) }
function newDeck() {
  const deck = [];
  for (let s = 0; s < 4; s++) {
    for (let r = 2; r <= 14; r++) deck.push({ r, s });
  }
  return deck;
}

// Fisher-Yates 随机打散,使用加密级随机数
function shuffle(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// 牌型: 5豹子 4顺金 3金花 2顺子 1对子 0单张
const CAT_NAMES = ['单张', '对子', '顺子', '金花', '顺金', '豹子'];

function evalHand(cards) {
  const rs = cards.map(c => c.r).sort((a, b) => b - a); // 降序
  const flush = cards[0].s === cards[1].s && cards[1].s === cards[2].s;
  const trips = rs[0] === rs[2];
  let straight = false, shigh = 0;
  if (rs[0] - rs[1] === 1 && rs[1] - rs[2] === 1) { straight = true; shigh = rs[0]; }
  else if (rs[0] === 14 && rs[1] === 3 && rs[2] === 2) { straight = true; shigh = 3; } // A23为最小顺
  if (trips) return { cat: 5, key: [rs[0]] };
  if (straight && flush) return { cat: 4, key: [shigh] };
  if (flush) return { cat: 3, key: rs };
  if (straight) return { cat: 2, key: [shigh] };
  if (rs[0] === rs[1] || rs[1] === rs[2]) {
    const pair = rs[1];
    const kicker = rs[0] === rs[1] ? rs[2] : rs[0];
    return { cat: 1, key: [pair, kicker] };
  }
  return { cat: 0, key: rs };
}

// 返回 >0 a大, <0 b大, 0 完全相等(开牌时平局判发起方输)
function compareHands(a, b) {
  const ea = evalHand(a), eb = evalHand(b);
  if (ea.cat !== eb.cat) return ea.cat - eb.cat;
  for (let i = 0; i < ea.key.length; i++) {
    if (ea.key[i] !== eb.key[i]) return ea.key[i] - eb.key[i];
  }
  return 0;
}

module.exports = { newDeck, shuffle, evalHand, compareHands, CAT_NAMES };
