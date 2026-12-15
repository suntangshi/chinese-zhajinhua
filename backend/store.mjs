import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {identityOf} from "./player-settings.mjs";
import { beijingDay, matchesPlayer, summarizePlayers } from "./session-stats.mjs";
export const passwordHash = (
  password,
  salt = crypto.randomBytes(16).toString("hex"),
) => salt + ":" + crypto.scryptSync(password, salt, 64).toString("hex");
const digest = (s) => crypto.createHash("sha256").update(s).digest("hex");
export function createStore(
  filename,
  { adminUser = "admin", adminHash = process.env.ADMIN_PASSWORD_HASH } = {},
) {
  if (filename !== ":memory:")
    fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const db = new Database(filename);
  db.pragma("journal_mode=WAL");
  db.pragma("foreign_keys=ON");
  db.pragma("synchronous=FULL");
  db.exec(`CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY,body TEXT NOT NULL,updated INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS requests(room TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(room,id));
 CREATE TABLE IF NOT EXISTS actions(id INTEGER PRIMARY KEY AUTOINCREMENT,room TEXT NOT NULL,hand_id TEXT,hand_no INTEGER,actor TEXT,type TEXT NOT NULL,at INTEGER NOT NULL,body TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS action_hand ON actions(hand_id,id);
 CREATE TABLE IF NOT EXISTS hands(id TEXT PRIMARY KEY,room TEXT,number INTEGER,day TEXT,started INTEGER,ended INTEGER,body TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS hand_day ON hands(day,ended);
 CREATE TABLE IF NOT EXISTS admins(username TEXT PRIMARY KEY,password_hash TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,username TEXT,expires INTEGER);
 CREATE TABLE IF NOT EXISTS player_preferences(identity TEXT PRIMARY KEY,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS table_sessions(room TEXT PRIMARY KEY,day TEXT NOT NULL,number INTEGER NOT NULL,created INTEGER NOT NULL,body TEXT NOT NULL,UNIQUE(day,number));
 `);
  const ensureSession = (r, at = r.createdAt || Date.now()) => {
    let row=db.prepare("SELECT * FROM table_sessions WHERE room=?").get(r.code);
    if(!row){const day=beijingDay(at),n=db.prepare("SELECT COALESCE(MAX(number),0)+1 n FROM table_sessions WHERE day=?").get(day).n;
      db.prepare("INSERT INTO table_sessions VALUES(?,?,?,?,?)").run(r.code,day,n,at,JSON.stringify({players:[]}));
      row={room:r.code,day,number:n,created:at,body:'{"players":[]}'};
    }
    const old=JSON.parse(row.body),members=new Map((old.players||[]).map(p=>[p.id,p]));
    for(const p of [...(r.departed||[]),...(r.players||[]),...(r.participants||[])])members.set(p.id,{id:p.id,profileId:p.profileId,name:p.name,avatar:p.avatar});
    db.prepare("UPDATE table_sessions SET body=? WHERE room=?").run(JSON.stringify({players:[...members.values()]}),r.code);
    r.session={id:r.code,day:row.day,number:row.number,createdAt:row.created};return r.session;
  };
  db.transaction(()=>{
    const oldRooms=db.prepare("SELECT code,body,updated FROM rooms").all();
    const earliest=db.prepare("SELECT MIN(at) at FROM actions WHERE room=?");
    const oldHands=db.prepare("SELECT room,MIN(started) started FROM hands GROUP BY room ORDER BY started,room").all();
    const known=new Set();
    const historic=oldRooms.map(row=>{const r=JSON.parse(row.body);return{r,at:r.createdAt||earliest.get(row.code).at||oldHands.find(h=>h.room===row.code)?.started||row.updated};});
    for(const h of oldHands)if(!oldRooms.some(r=>r.code===h.room)){const body=JSON.parse(db.prepare("SELECT body FROM hands WHERE room=? ORDER BY started LIMIT 1").get(h.room).body);historic.push({r:{code:h.room,players:body.players},at:h.started});}
    for(const{r,at}of historic.sort((a,b)=>a.at-b.at||a.r.code.localeCompare(b.r.code))){if(known.has(r.code))continue;ensureSession(r,at);known.add(r.code);}
  })();
  if (adminHash) {
    if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(adminHash))
      throw Error("Invalid ADMIN_PASSWORD_HASH");
    db.prepare(
      "INSERT INTO admins VALUES(?,?) ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash",
    ).run(adminUser, adminHash);
  }
  const commit = db.transaction((r, { requestId, actor, type, event } = {}) => {
    ensureSession(r);
    for(const p of [...r.players,...r.departed])if(p.preferences)db.prepare("INSERT INTO player_preferences VALUES(?,?) ON CONFLICT(identity) DO UPDATE SET body=excluded.body WHERE ?").run(p.identity||identityOf(p.name,p.avatar),JSON.stringify(p.preferences),type==='preferences'&&p.id===actor?1:0);
    if (requestId)
      db.prepare("INSERT INTO requests VALUES(?,?)").run(r.code, requestId);
    db.prepare(
      "INSERT INTO rooms VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET body=excluded.body,updated=excluded.updated",
    ).run(
      r.code,
      JSON.stringify(r, (k, v) => (k === "disconnectTimer" ? undefined : v)),
      Date.now(),
    );
    if (type)
      db.prepare(
        "INSERT INTO actions(room,hand_id,hand_no,actor,type,at,body) VALUES(?,?,?,?,?,?,?)",
      ).run(
        r.code,
        r.pendingHandId || r.handId || null,
        r.hand,
        actor || null,
        type,
        Date.now(),
        JSON.stringify(event || {}),
      );
    const h = r.archive;
    if (h?.handId && h.endedAt) {
      const day = new Date(h.endedAt + 8 * 3600000).toISOString().slice(0, 10);
      db.prepare("INSERT INTO hands VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body").run(
        h.handId,
        r.code,
        h.hand,
        day,
        h.startedAt,
        h.endedAt,
        JSON.stringify(h),
      );
    }
  });
  function load() {
    return db
      .prepare("SELECT body FROM rooms")
      .all()
      .map((x) => JSON.parse(x.body));
  }
  function list(filter = {}) {
    const {from="",to="",session="",limit=200}=filter;
    const rows = db
      .prepare(
        "SELECT body,day FROM hands WHERE (? = '' OR day >= ?) AND (? = '' OR day <= ?) AND (? = '' OR room = ?) ORDER BY ended DESC",
      )
      .all(
        from,
        from,
        to,
        to,
        session, session,
      );
    return rows
      .map(({ body, day }) => {const h=JSON.parse(body),s=db.prepare('SELECT day,number FROM table_sessions WHERE room=?').get(h.roomId);return {...h,day,session:s?{id:h.roomId,...s}:null};})
      .filter(h=>h.players.some(p=>matchesPlayer(p,filter)))
      .slice(0,Math.min(5000,Math.max(1,Number(limit)||200)));
  }
  function listSessions(filter={}) {
    return db.prepare('SELECT * FROM table_sessions ORDER BY created DESC,number DESC').all().map(s=>({id:s.room,day:s.day,number:s.number,createdAt:s.created,players:JSON.parse(s.body).players,hands:db.prepare('SELECT COUNT(*) n FROM hands WHERE room=?').get(s.room).n}))
      .filter(s=>(!filter.session||s.id===filter.session)&&(!filter.from||s.day>=filter.from)&&(!filter.to||s.day<=filter.to)&&(!filter.player&&!filter.players?.length||s.players.some(p=>matchesPlayer(p,filter))));
  }
  function knownPlayers(){const m=new Map();for(const s of listSessions())for(const p of s.players)m.set(p.profileId||p.id,{...p,id:p.profileId||p.id});return [...m.values()];}
  function roomSummary(r){const hands=db.prepare('SELECT body FROM hands WHERE room=? ORDER BY started').all(r.code).map(x=>JSON.parse(x.body));const present=new Set(r.players.map(p=>p.id));const roster=[...r.departed,...r.players].filter(p=>p.id).map(p=>({...p,present:present.has(p.id)}));return{totalHands:hands.length,currentHand:r.hand,session:r.session,players:summarizePlayers(hands,roster)};}
  function stats(filter = {}) {
    const hands=list({...filter,limit:5000}),days=new Map();
    for(const h of hands){const d=days.get(h.day)||[];d.push(h);days.set(h.day,d);}
    return {
      daily:[...days].map(([date,hs])=>({date,hands:hs.length,sessions:new Set(hs.map(h=>h.roomId)).size,players:new Set(hs.flatMap(h=>h.players.filter(p=>matchesPlayer(p,filter)).map(p=>p.profileId||p.id))).size,durationMs:hs.reduce((s,h)=>s+Math.max(0,h.endedAt-h.startedAt),0)})),
      players:[...days].flatMap(([date,hs])=>summarizePlayers(hs,[],filter).map(p=>({...p,date}))),
      hands:hands.length,sessions:listSessions(filter).length,truncated:hands.length>=5000
    };
  }
  function login(username, password) {
    const row = db
      .prepare("SELECT password_hash FROM admins WHERE username=?")
      .get(username);
    if (!row) return null;
    const [salt, expected] = row.password_hash.split(":");
    if (
      !crypto.timingSafeEqual(
        Buffer.from(expected, "hex"),
        crypto.scryptSync(password, salt, 64),
      )
    )
      return null;
    const token = crypto.randomBytes(32).toString("hex"),
      expires = Date.now() + 12 * 3600000;
    db.prepare("DELETE FROM sessions WHERE expires<?").run(Date.now());
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
      digest(token),
      username,
      expires,
    );
    return token;
  }
  return {
    db,
    preferences: (name,avatar)=>{const row=db.prepare("SELECT body FROM player_preferences WHERE identity=?").get(identityOf(name,avatar));return row?JSON.parse(row.body):null},
    commit,
    load,
    list,
    stats,
    listSessions, knownPlayers, roomSummary,
    handActions: (id) => db.prepare("SELECT actor,type,body FROM actions WHERE hand_id=? ORDER BY id").all(id || "").map(a => ({ ...a, body: JSON.parse(a.body) })),
    hasRequest: (room, id) =>
      !!db
        .prepare("SELECT 1 FROM requests WHERE room=? AND id=?")
        .get(room, id),
    remove: (code) => db.prepare("DELETE FROM rooms WHERE code=?").run(code),
    login,
    authenticated: (token) =>
      !!db
        .prepare("SELECT 1 FROM sessions WHERE token_hash=? AND expires>?")
        .get(digest(token || ""), Date.now()),
    logout: (token) =>
      db
        .prepare("DELETE FROM sessions WHERE token_hash=?")
        .run(digest(token || "")),
    detail: (id) => {
      const row = db.prepare("SELECT body FROM hands WHERE id=?").get(id);
      return row
        ? {
            ...JSON.parse(row.body),
            actions: db
              .prepare(
                "SELECT id,actor,type,at,body FROM actions WHERE hand_id=? ORDER BY id",
              )
              .all(id)
              .map((x) => ({ ...x, body: JSON.parse(x.body) })),
          }
        : null;
    },
  };
}
