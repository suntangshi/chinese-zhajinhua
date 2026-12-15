import "dotenv/config";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import {
  createRoom,
  addPlayer,
  snapshot,
  act,
  tickRoom,
  depart,
  migrateRoom,
  playerAt,
  restoreRoom,
} from "./engine.mjs";
import {
  SESSION_POLICY,
  touchPresence,
  shouldExpireRoom,
} from "./session-policy.mjs";
import { createStore } from "./store.mjs";
import { createProfiles } from "./profiles.mjs";
import { hydrateBonuses } from "./bonuses.mjs";
import {matchesPlayer} from "./session-stats.mjs";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
fs.mkdirSync("data", { recursive: true, mode: 0o700 });
const store = createStore(process.env.DATABASE_PATH || "data/poker.sqlite", {
    adminUser: process.env.ADMIN_USER || "admin",
  }),
  profiles = createProfiles(
    process.env.PROFILE_SOURCE_DIR || path.resolve("data/profiles"),
  );
if (!fs.existsSync("data/.legacy-imported")) {
  try {
    if (!store.load().length && fs.existsSync("data/rooms.json")) {
      for (const r of JSON.parse(fs.readFileSync("data/rooms.json", "utf8"))) {
        delete r.disconnectTimer;
        r.players.forEach((p) => delete p.disconnectTimer);
        migrateRoom(r);
        store.commit(r);
      }
    }
    fs.writeFileSync("data/.legacy-imported", new Date().toISOString(), {
      mode: 0o600,
    });
  } catch (error) {
    console.error("Legacy migration failed", error.message);
    process.exit(1);
  }
}
const rooms = new Map(
    store.load().map((r) => {
      migrateRoom(r);
      hydrateBonuses(r, r.bonusTrackingVersion ? [] : store.handActions(r.handId));
      r.players.forEach(
        (p) => (p.connected = !!r.demo && p.seat !== r.hostSeat),
      );
      return [r.code, r];
    }),
  ),
  sockets = new Map(),
  disconnects = new Map();
function send(ws, x) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(x));
}
function broadcast(r) {
  const summary = store.roomSummary(r);
  for (const p of r.players) {
    const ws = sockets.get(p.secret);
    if (ws) send(ws, { type: "state", state: snapshot(r, p, summary) });
  }
}
function finances(r) {
  return {
    pot: r.pot,
    bank: r.bank,
    accounts: [...r.players, ...r.departed]
      .filter((p) => p.id && p.chips)
      .map((p) => ({
        id: p.id,
        name: p.name,
        balance: p.balance,
        chips: p.chips,
        credit: p.credit,
        transferNet: p.transferNet || 0,
      })),
  };
}
function commit(r, meta) {
  store.commit(r, meta);
  broadcast(r);
}
function removePlayer(r, p, reason) {
  if (!r.players.includes(p)) return;
  const ws = sockets.get(p.secret);
  if (disconnects.has(p.secret)) {
    clearTimeout(disconnects.get(p.secret));
    disconnects.delete(p.secret);
  }
  const before = structuredClone(r);
  try {
    depart(r, p, reason);
    store.commit(r, {
      actor: p.id,
      type: "leave",
      event: {
        ...r.event,
        ledger: { before: finances(before), after: finances(r) },
      },
    });
  } catch (e) {
    restoreRoom(r, before);
    throw e;
  }
  sockets.delete(p.secret);
  if (ws) {
    send(ws, { type: "left", reason });
    ws.r = null;
    ws.p = null;
  }
  broadcast(r);
}
const json = (res, status, body, headers = {}) => {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  res.end(JSON.stringify(body));
};
async function body(req, limit = 16384) {
  if (
    req.headers.origin &&
    new URL(req.headers.origin).host !== req.headers.host
  )
    throw Object.assign(Error("请求来源无效"), { status: 403 });
  if (!req.headers["content-type"]?.startsWith("application/json"))
    throw Object.assign(Error("请使用JSON请求"), { status: 415 });
  let size = 0,
    chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(Error("请求过大"), { status: 413 });
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString() || "{}");
}
function session(req) {
  return (
    (req.headers.cookie || "")
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("poker_admin="))
      ?.slice(12) || ""
  );
}
const secure = (req) =>
  !!req.socket.encrypted ||
  (["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
    req.socket.remoteAddress,
  ) &&
    req.headers["x-forwarded-proto"] === "https");
const loginLimits = new Map();
const cookie = (req, value, maxAge = 43200) =>
  `poker_admin=${value}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure(req) ? "; Secure" : ""}`;
const csvCell = (v) =>
  '"' +
  String(
    typeof v === "string" && /^\s*[=+@-]/.test(v) ? "'" + v : (v ?? ""),
  ).replaceAll('"', '""') +
  '"';
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost"),
      route = url.pathname;
    const filter = {
      from: url.searchParams.get("from") || "",
      to: url.searchParams.get("to") || "",
      player: url.searchParams.get("player") || "",
      players: JSON.parse(url.searchParams.get("players") || "[]"),
      session: url.searchParams.get("session") || "",
      limit: url.searchParams.get("limit") || 200,
    };
    if (route === "/health")
      return json(res, 200, {
        ok: true,
        version: 2,
        rooms: rooms.size,
        storage: "sqlite",
        rtcConfigured: false,
      });
    if (route === "/api/access")
      return json(res, 200, {
        publicUrl: process.env.PUBLIC_URL || "",
        video: false,
      });
    if (route === "/api/profiles") {
      if (req.method === "POST") {
        const player = profiles.add(await body(req, 360000));
        return json(res, 201, { player, players: profiles.list() });
      }
      if (req.method !== "GET") return json(res, 405, { error: "不支持此操作" });
      return json(res, 200, { players: profiles.list() });
    }
    const image = route.match(/^\/api\/profiles\/([^/]+)\/avatar$/);
    if (image) {
      const item = profiles.image(decodeURIComponent(image[1]));
      if (!item) return json(res, 404, { error: "头像不存在" });
      res.writeHead(200, {
        "Content-Type": item.type,
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      });
      return res.end(item.bytes);
    }
    if (route === "/admin" && process.env.ADMIN_HTTPS_URL && !secure(req)) {
      res.writeHead(302, { Location: process.env.ADMIN_HTTPS_URL });
      return res.end();
    }
    if (route.startsWith("/api/admin/")) {
      if (process.env.ADMIN_HTTPS_URL && !secure(req))
        return json(res, 403, { error: "请通过HTTPS后台入口登录" });
      if (route === "/api/admin/login" && req.method === "POST") {
        const key = req.socket.remoteAddress || "",
          now = Date.now(),
          limit = loginLimits.get(key) || { n: 0, until: now + 900000 };
        if (now > limit.until) {
          limit.n = 0;
          limit.until = now + 900000;
        }
        if (limit.n >= 10)
          return json(res, 429, { error: "尝试次数较多，请15分钟后重试" });
        const data = await body(req);
        if (
          typeof data.username !== "string" ||
          typeof data.password !== "string" ||
          data.password.length > 512
        )
          return json(res, 400, { error: "请输入账号和密码" });
        const token = store.login(data.username, data.password);
        if (!token) {
          limit.n++;
          loginLimits.set(key, limit);
          return json(res, 401, { error: "账号或密码错误" });
        }
        loginLimits.delete(key);
        return json(
          res,
          200,
          { ok: true },
          { "Set-Cookie": cookie(req, token) },
        );
      }
      if (!store.authenticated(session(req)))
        return json(res, 401, { error: "请先登录" });
      if (route === "/api/admin/me") return json(res, 200, { ok: true });
      if (route === "/api/admin/logout" && req.method === "POST") {
        await body(req);
        store.logout(session(req));
        return json(
          res,
          200,
          { ok: true },
          { "Set-Cookie": cookie(req, "", 0) },
        );
      }
      if (req.method !== "GET")
        return json(res, 405, { error: "只读统计接口" });
      if (route === "/api/admin/hands")
        return json(res, 200, { hands: store.list(filter) });
      if (route === "/api/admin/stats")
        return json(res, 200, store.stats(filter));
      if (route === "/api/admin/options") {
        const players=new Map(store.knownPlayers().map(p=>[p.id,p]));for(const p of profiles.list())players.set(p.id,p);
        return json(res,200,{players:[...players.values()],sessions:store.listSessions()});
      }
      if (route.startsWith("/api/admin/hands/")) {
        const hand = store.detail(
          decodeURIComponent(route.slice("/api/admin/hands/".length)),
        );
        return json(
          res,
          hand ? 200 : 404,
          hand || { error: "本局尚未结束或不存在" },
        );
      }
      if (route === "/api/admin/export") {
        const rows = [
          [
            "日期",
            "场次",
            "房间",
            "局数",
            "玩家",
            "牌",
            "牌型",
            "是否赢",
            "开始时间",
            "结束时间",
            "累计下注",
            "净盈亏",
            "规则版本",
            "开牌模式",
            "结束原因",
          ],
        ];
        for (const h of store.list({ ...filter, limit: 5000 }))
          for (const p of h.players.filter(p=>matchesPlayer(p,filter)))
            rows.push([
              h.day,
              h.session ? `${h.session.day} 第${h.session.number}场` : h.roomId,
              h.roomId,
              h.hand,
              p.name,
              p.cards
                .map(
                  (c) =>
                    `${["♠", "♥", "♣", "♦"][c.s]}${{ 11: "J", 12: "Q", 13: "K", 14: "A" }[c.r] || c.r}`,
                )
                .join(" "),
              p.cardType,
              p.won ? "是" : "否",
              new Date(h.startedAt).toISOString(),
              new Date(h.endedAt).toISOString(),
              p.contributed,
              (p.endBalance ?? p.startBalance) -
                p.startBalance -
                ((p.transferEnd || 0) - (p.transferStart || 0)),
              h.rulesVersion,
              h.mode,
              h.reason,
            ]);
        res.writeHead(200, {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="poker-hands.csv"',
          "Cache-Control": "no-store",
        });
        return res.end(
          "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n"),
        );
      }
      return json(res, 404, { error: "接口不存在" });
    }
    if (route.startsWith("/api/"))
      return json(res, 404, { error: "接口不存在" });
    const dist = path.resolve("dist");
    let file = path.resolve(dist, "." + decodeURIComponent(route));
    if (
      !file.startsWith(dist + path.sep) ||
      !fs.existsSync(file) ||
      fs.statSync(file).isDirectory()
    )
      file = path.join(dist, "index.html");
    if (!fs.existsSync(file))
      return json(res, 503, { error: "请先运行 npm run build" });
    res.setHeader(
      "Content-Type",
      {
        ".js": "text/javascript",
        ".css": "text/css",
        ".html": "text/html",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
      }[path.extname(file)] || "application/octet-stream",
    );
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("X-Content-Type-Options", "nosniff");
    let payload = file;
    if (
      /\bgzip\b/.test(req.headers["accept-encoding"] || "") &&
      fs.existsSync(file + ".gz")
    ) {
      payload = file + ".gz";
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Vary", "Accept-Encoding");
    }
    fs.createReadStream(payload)
      .on("error", () => res.destroy())
      .pipe(res);
  } catch (e) {
    if (!res.headersSent)
      json(res, e.status || 400, { error: e.message || "请求失败" });
    else res.destroy();
  }
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 16384 });
server.on("upgrade", (req, socket, head) => {
  if (
    req.url?.split("?")[0] === "/ws" &&
    (!req.headers.origin ||
      new URL(req.headers.origin).host === req.headers.host)
  )
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws));
  else socket.destroy();
});
wss.on("connection", (ws) => {
  ws.alive = true;
  ws.on("pong", () => {
    ws.alive = true;
    touchPresence(ws.r);
  });
  ws.on("message", (raw) => {
    try {
      const m = JSON.parse(raw);
      if (m.type === "ping") {
        touchPresence(ws.r);
        return send(ws, { type: "pong", at: m.at });
      }
      if (["create", "join", "resume"].includes(m.type)) {
        if (ws.p) throw Error("已经入座");
        let r, p;
        if (m.type === "create") {
          r = createRoom(!!m.demo);
          rooms.set(r.code, r);
          const profile = m.profileId ? profiles.find(m.profileId) : null;
          if (m.profileId && !profile)
            throw Error("头像资料已变化，请重新选择");
          p = addPlayer(r, profile?.name || m.name, profile || {});
          if (r.demo)
            for (const name of ["阿远", "小林", "可可"]) addPlayer(r, name);
        } else {
          r =
            rooms.get(m.code) ||
            [...rooms.values()].find(
              (r) =>
                r.inviteCode ===
                String(m.code || "")
                  .trim()
                  .toUpperCase(),
            );
          if (!r) throw Error("房间不存在或已过期");
          if (m.type === "resume") {
            p = r.players.find((x) => x.secret === m.secret);
            if(!p){const old=r.departed.find(x=>x.secret===m.secret);if(old)p=addPlayer(r,old.name,{id:old.profileId,avatar:old.avatar});}
          } else {
            const profile = m.profileId ? profiles.find(m.profileId) : null;
            if (m.profileId && !profile)
              throw Error("头像资料已变化，请重新选择");
            p = addPlayer(r, profile?.name || m.name, profile || {});
          }
          if (!p) throw Error("座位凭证无效");
        }
        p.preferences=store.preferences(p.name,p.avatar)||p.preferences;
        const old = sockets.get(p.secret);
        old?.close();
        if (disconnects.has(p.secret)) {
          clearTimeout(disconnects.get(p.secret));
          disconnects.delete(p.secret);
        }
        ws.r = r;
        ws.p = p;
        sockets.set(p.secret, ws);
        p.connected = true;
        touchPresence(r);
        store.commit(r, {
          actor: p.id,
          type: m.type,
          event: { name: p.name, seat: p.seat, profileId: p.profileId },
        });
        send(ws, { type: "joined", code: r.code, secret: p.secret });
        return broadcast(r);
      }
      const { r, p } = ws;
      if (!p || sockets.get(p.secret) !== ws) throw Error("请重新入座");
      if (m.type === "leave") return removePlayer(r, p, "主动退出");
      if (m.type === "kick") {
        if (p.seat !== r.hostSeat) throw Error("仅房主可移出玩家");
        const target = playerAt(r, m.target);
        if (!target || target === p) throw Error("请选择其他玩家");
        return removePlayer(r, target, "房主移出");
      }
      if (typeof m.id !== "string") throw Error("动作编号缺失");
      if (store.hasRequest(r.code, m.id)) return broadcast(r);
      const before = structuredClone(r);
      try {
        if (act(r, p, m))
          store.commit(r, {
            requestId: m.id,
            actor: p.id,
            type: m.type,
            event: {
              ...r.event,
              ledger: { before: finances(before), after: finances(r) },
            },
          });
      } catch (e) {
        restoreRoom(r, before);
        throw e;
      }
      broadcast(r);
    } catch (e) {
      send(ws, { type: "error", message: e.message || "操作失败" });
    }
  });
  ws.on("close", () => {
    if (ws.p && sockets.get(ws.p.secret) === ws) {
      const { r, p } = ws;
      p.connected = false;
      sockets.delete(p.secret);
      touchPresence(r);
      disconnects.set(
        p.secret,
        setTimeout(() => {
          disconnects.delete(p.secret);
          if (!sockets.has(p.secret))
            try {
              removePlayer(r, p, "断线退出");
            } catch (e) {
              console.error("Departure error", e.message);
            }
        }, SESSION_POLICY.reconnectGraceMs),
      );
      store.commit(r);
      broadcast(r);
    }
  });
});
setTimeout(() => {
  for (const r of rooms.values())
    for (const p of [...r.players])
      if (!p.connected && !(r.demo && p.seat !== r.hostSeat))
        try {
          removePlayer(r, p, "离线退出");
        } catch (e) {
          console.error(e.message);
        }
}, 10000).unref();
setInterval(() => {
  const touched = new Set();
  for (const ws of wss.clients)
    if (!ws.alive) ws.terminate();
    else {
      ws.alive = false;
      ws.ping();
      if (ws.r) touched.add(ws.r);
    }
  for (const r of touched) {
    touchPresence(r);
    store.commit(r);
  }
}, SESSION_POLICY.heartbeatMs).unref();
setInterval(() => {
  for (const r of rooms.values()) {
    const before = structuredClone(r);
    try {
      if (tickRoom(r))
        commit(r, {
          type: "system",
          event: {
            ...r.event,
            ledger: { before: finances(before), after: finances(r) },
          },
        });
      if (
        shouldExpireRoom(
          r,
          r.players.some((p) => sockets.has(p.secret)),
        )
      ) {
        rooms.delete(r.code);
        store.remove(r.code);
      }
    } catch (e) {
      restoreRoom(r, before);
      console.error("Room tick failed", r.code, e.message);
    }
  }
}, 100).unref();
server.listen(
  Number(process.env.PORT) || 5188,
  process.env.BIND_HOST || "0.0.0.0",
  () => console.log(`Cloud Poker V2 on ${process.env.PORT || 5188}`),
);
