import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoom, addPlayer, playerAt, act, tickRoom, migrateRoom } from "./engine.mjs";

function setup(count) {
  const r = createRoom();
  for (let i = 0; i < count; i++) addPlayer(r, `玩家${i}`);
  action(r, 0, "shuffle");
  tickRoom(r, r.shuffleUntil);
  action(r, 0, "start");
  tickRoom(r, r.dealingUntil);
  return r;
}
function action(r, seat, type, extra = {}) {
  return act(r, playerAt(r, seat), {
    id: crypto.randomUUID(), hand: r.hand, version: r.version,
    walletVersion: playerAt(r, seat).walletVersion, type, ...extra,
  });
}
function rejectedWithoutChange(r, seat, type, extra, message = /还没轮到/) {
  const before = JSON.stringify(r);
  assert.throws(() => action(r, seat, type, extra), message);
  assert.equal(JSON.stringify(r), before, "rejected action must not change chips, turn, cards or requests");
}
test("following gives up the turn in every 2–6 player game; looking never grants another action", () => {
  for (const count of [2, 3, 4, 5, 6]) {
    const r = setup(count), request = crypto.randomUUID();
    action(r, 0, "call", { id: request });
    assert.equal(r.turn, 1);
    assert.equal(action(r, 0, "call", { id: request }), false);
    action(r, 0, "look");
    assert.equal(r.turn, 1);
    for (const type of ["call", "toss", "fold", "compare", "blindOpen"])
      rejectedWithoutChange(r, 0, type, { payment: 2, target: 1, mode: "public" });
    for (let seat = 1; seat < count; seat++) action(r, seat, "call");
    assert.equal(r.turn, 0);
    action(r, 0, "call");
    assert.equal(r.turn, 1);
  }
});
test("last two players must wait for their turn in both public and private opening modes", () => {
  for (const mode of ["public", "private"]) {
    const r = setup(2);
    action(r, 0, "call");
    rejectedWithoutChange(r, 0, "blindOpen", { mode });
    rejectedWithoutChange(r, 0, "compare", { target: 1, mode });
    action(r, 1, "call");
    assert.equal(r.turn, 0);
    action(r, 0, "blindOpen", { mode });
    assert.equal(r.phase, "revealing");
    assert.equal(r.pendingComparison.initiator, 0);
  }
});
test("another player looking does not let the previous actor compare out of turn", () => {
  const r = setup(3);
  action(r, 0, "call");
  action(r, 0, "look");
  action(r, 2, "look");
  rejectedWithoutChange(r, 0, "compare", { target: 2 });
  rejectedWithoutChange(r, 1, "compare", { target: 2 }, /先看牌|已看牌/);
  action(r, 1, "look");
  r.players[1].cards = [0, 1, 2].map(s => ({ r: 14, s }));
  r.players[2].cards = [{ r: 14, s: 0 }, { r: 2, s: 1 }, { r: 3, s: 2 }];
  action(r, 1, "compare", { target: 2 });
  tickRoom(r, r.pendingComparison.judgeAt);
  assert.equal(r.mustFollowSeat, null);
  assert.equal(r.turn, 0);
  rejectedWithoutChange(r, 1, "blindOpen", { mode: "private" });
  action(r, 0, "call");
  assert.equal(r.turn, 1);
  action(r, 1, "blindOpen", { mode: "private" });
});
test("refresh or server restore does not restore the previous actor's spending permission", () => {
  const r = setup(2);
  action(r, 0, "call");
  const restored = JSON.parse(JSON.stringify(r));
  migrateRoom(restored);
  assert.equal(restored.turn, 1);
  action(restored, 0, "look");
  rejectedWithoutChange(restored, 0, "blindOpen", { mode: "public" });
  action(restored, 1, "blindOpen", { mode: "public" });
  assert.equal(restored.pendingComparison.initiator, 1);
});
