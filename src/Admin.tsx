import { BASE, api as fetchApi } from "./paths";
import { useEffect, useState } from "react";
import { CardFace, type Card } from "./Hand";
import {PlayerFilter,type FilterPlayer}from'./PlayerFilter';
type HandPlayer = {
  id: string;
  profileId?: string;
  name: string;
  avatar?: string;
  seat: number;
  cards: Card[];
  cardType: string;
  won: boolean;
  startBalance: number;
  endBalance: number;
  transferStart?: number;
  transferEnd?: number;
  contributed: number;
  endedAt: number;
};
type Hand = {
  handId: string;
  roomId: string;
  hand: number;
  day: string;
  rulesVersion: string;
  mode: string;
  startedAt: number;
  endedAt: number;
  pot: number;
  reason: string;
  players: HandPlayer[];
  session?: {id:string;day:string;number:number};
  actions?: {
    id: number;
    actor: string;
    type: string;
    at: number;
    body: Record<string, unknown>;
  }[];
};
type Stats = {
  sessions: number;
  hands: number;
  truncated: boolean;
  daily: { date: string; hands: number; players: number; durationMs: number }[];
  players: {
    date: string;
    id: string;
    name: string;
    hands: number;
    wins: number;
    winRate: number;
    trips: number;
    straightFlush: number;
    flush: number;
    breakerWins: number;
    net: number;
    durationMs: number;
    maxWinStreak:number;
    maxLoseStreak:number;
  }[];
};
const time = (n: number) =>
  new Date(n).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
const duration = (n: number) =>
  `${Math.floor(n / 60000)}分${Math.floor(n / 1000) % 60}秒`;
const net = (p: HandPlayer) =>
  p.endBalance -
  p.startBalance -
  ((p.transferEnd || 0) - (p.transferStart || 0));
export function Admin() {
  const [ready, Ready] = useState(false),
    [authed, Authed] = useState(false),
    [username, Username] = useState("admin"),
    [password, Password] = useState(""),
    [error, ErrorText] = useState(""),
    [from, From] = useState(""),
    [to, To] = useState(""),
    [playerIds, PlayerIds] = useState<string[]>([]),
    [filterPlayers, FilterPlayers] = useState<FilterPlayer[]>([]),
    [sessionId, SessionId] = useState(""),
    [sessions, Sessions] = useState<{id:string;day:string;number:number;hands:number}[]>([]),
    [hands, Hands] = useState<Hand[]>([]),
    [stats, StatsState] = useState<Stats | null>(null),
    [detail, Detail] = useState<Hand | null>(null),
    [tab, Tab] = useState("stats"),
    [loading, Loading] = useState(false);
  async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
    const r = await fetchApi(url, { credentials: "same-origin", ...options });
    const body = await r.json();
    if (!r.ok) {
      if (r.status === 401) Authed(false);
      throw Error(body.error || "请求失败");
    }
    return body;
  }
  const query = new URLSearchParams({
    from,
    to,
    players:JSON.stringify(playerIds),
    session:sessionId,
    limit: "5000",
  }).toString();
  async function load() {
    Loading(true);
    ErrorText("");
    try {
      const [result, s] = await Promise.all([
        api<{ hands: Hand[] }>("/api/admin/hands?" + query),
        api<Stats>("/api/admin/stats?" + query),
      ]);
      Hands(result.hands);
      StatsState(s);
    } catch (e) {
      ErrorText(String(e));
    } finally {
      Loading(false);
    }
  }
  useEffect(() => {
    api("/api/admin/me")
      .then(() => Authed(true))
      .catch(() => {})
      .finally(() => Ready(true));
  }, []);
  useEffect(() => {
    if (authed) {void load();void api<{players:FilterPlayer[];sessions:typeof sessions}>("/api/admin/options").then(x=>{FilterPlayers(x.players);Sessions(x.sessions)}).catch(e=>ErrorText(String(e)));}
  }, [authed]);
  async function login(e: React.FormEvent) {
    e.preventDefault();
    ErrorText("");
    Loading(true);
    try {
      await api("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      Password("");
      Authed(true);
    } catch (e) {
      ErrorText(String(e));
    } finally {
      Loading(false);
    }
  }
  return (
    <div className="admin-app">
      <header>
        <a href={BASE + "/"}>♠ 云扑克</a>
        <span>牌局管理后台</span>
        {authed && (
          <button
            onClick={() =>
              void api("/api/admin/logout", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: "{}",
              }).then(() => Authed(false))
            }
          >
            退出登录
          </button>
        )}
      </header>
      {!ready ? (
        <p>检查登录状态…</p>
      ) : !authed ? (
        <form className="admin-login" onSubmit={login}>
          <h1>管理后台登录</h1>
          <label>
            账号
            <input
              aria-label="管理员账号"
              autoComplete="username"
              value={username}
              onChange={(e) => Username(e.target.value)}
            />
          </label>
          <label>
            密码
            <input
              aria-label="管理员密码"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => Password(e.target.value)}
            />
          </label>
          <button className="primary" disabled={loading}>
            登录
          </button>
          {error && <p role="alert">{error}</p>}
        </form>
      ) : (
        <main className="admin-main">
          <div className="admin-filter">
            <label>
              开始日期
              <input
                aria-label="开始日期"
                type="date"
                value={from}
                onChange={(e) => From(e.target.value)}
              />
            </label>
            <label>
              结束日期
              <input
                aria-label="结束日期"
                type="date"
                value={to}
                onChange={(e) => To(e.target.value)}
              />
            </label>
            <label>
              场次
              <select aria-label="筛选场次" value={sessionId} onChange={e=>SessionId(e.target.value)}><option value="">全部场次</option>{sessions.map(s=><option key={s.id} value={s.id}>{s.day} 第{s.number}场 · {s.hands}局</option>)}</select>
            </label>
            <button
              className="primary"
              disabled={loading}
              onClick={() => void load()}
            >
              查询
            </button>
            <a className="button" href={BASE + "/api/admin/export?" + query}>
              导出 CSV
            </a>
          </div>
          <PlayerFilter players={filterPlayers} selected={playerIds} onChange={PlayerIds}/>
          {error && (
            <p role="alert" className="notice">
              {error}
            </p>
          )}
          <div className="admin-tabs">
            <button aria-pressed={tab === "stats"} onClick={() => Tab("stats")}>
              统计指标
            </button>
            <button aria-pressed={tab === "hands"} onClick={() => Tab("hands")}>
              逐局明细
            </button>
          </div>
          <p className="admin-note">
            按北京时间结束日期统计；仅计已完成对局。转账、找零、预付退款不计牌局盈亏。完整牌面仅在本局结束后归档开放。
            {stats?.truncated ? "当前最多显示5000局，请缩小日期范围。" : ""}
          </p>
          {tab === "stats" ? (
            <>
              <div className="admin-kpis">
                <article><small>总场次</small><strong>{stats?.sessions||0}</strong></article>
                <article>
                  <small>完成对局</small>
                  <strong>{stats?.hands || 0}</strong>
                </article>
                <article>
                  <small>参与玩家</small>
                  <strong>
                    {new Set(stats?.players.map((p) => p.id)).size}
                  </strong>
                </article>
                <article>
                  <small>豹子 / 顺金 / 金花</small>
                  <strong>
                    {stats?.players.reduce((n, p) => n + p.trips, 0) || 0} /{" "}
                    {stats?.players.reduce((n, p) => n + p.straightFlush, 0) ||
                      0}{" "}
                    / {stats?.players.reduce((n, p) => n + p.flush, 0) || 0}
                  </strong>
                </article>
              </div>
              <h2>日期与玩家</h2>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        "日期",
                        "玩家",
                        "参与局数",
                        "胜局",
                        "胜率",
                        "最大连胜",
                        "最大连败",
                        "豹子",
                        "顺金",
                        "金花",
                        "235胜局",
                        "总盈亏",
                        "战斗时长",
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {stats?.players.map((p) => (
                      <tr key={p.date + p.id}>
                        <td>{p.date}</td>
                        <td>{p.name}</td>
                        <td>{p.hands}</td>
                        <td>{p.wins}</td>
                        <td>{(p.winRate * 100).toFixed(1)}%</td>
                        <td>{p.maxWinStreak}</td><td>{p.maxLoseStreak}</td>
                        <td>{p.trips}</td>
                        <td>{p.straightFlush}</td>
                        <td>{p.flush}</td>
                        <td>{p.breakerWins}</td>
                        <td className={p.net >= 0 ? "positive" : "negative"}>
                          {p.net > 0 ? "+" : ""}
                          {p.net}
                        </td>
                        <td>{duration(p.durationMs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h2>每日概览</h2>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>日期</th>
                      <th>玩家数</th>
                      <th>场次</th>
                      <th>完成局数</th>
                      <th>牌局累计时长</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats?.daily.map((d) => (
                      <tr key={d.date}>
                        <td>{d.date}</td>
                        <td>{d.players}</td>
                        <td>{(d as typeof d & {sessions:number}).sessions}</td>
                        <td>{d.hands}</td>
                        <td>{duration(d.durationMs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        "日期",
                        "场次",
                        "局数",
                        "玩家",
                        "牌信息",
                        "牌型",
                        "是否赢",
                        "开始时间",
                        "结束时间",
                        "上筹码数",
                        "净盈亏",
                        "操作",
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {hands.flatMap((h) =>
                      h.players.filter(p=>!playerIds.length||playerIds.includes(p.profileId||p.id)).map((p) => (
                        <tr key={h.handId + p.id}>
                          <td>{h.day}</td>
                          <td>{h.session?`${h.session.day} 第${h.session.number}场`:h.roomId}</td>
                          <td title={h.roomId}>第 {h.hand} 局</td>
                          <td>{p.name}</td>
                          <td>
                            <div className="admin-cards">
                              {p.cards.map((c, i) => (
                                <span key={i}>
                                  <CardFace card={c} />
                                </span>
                              ))}
                            </div>
                          </td>
                          <td>{p.cardType}</td>
                          <td>{p.won ? "赢" : "未赢"}</td>
                          <td>{time(h.startedAt)}</td>
                          <td>{time(h.endedAt)}</td>
                          <td>{p.contributed}</td>
                          <td className={net(p) >= 0 ? "positive" : "negative"}>
                            {net(p)}
                          </td>
                          <td>
                            <button
                              onClick={() =>
                                void api<Hand>("/api/admin/hands/" + h.handId)
                                  .then(Detail)
                                  .catch((e) => ErrorText(String(e)))
                              }
                            >
                              本局详情
                            </button>
                          </td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </div>
              {!hands.length && <p>暂无已完成对局。</p>}
            </>
          )}
        </main>
      )}
      {detail && (
        <div className="overlay">
          <section className="dialog admin-detail">
            <button className="close" onClick={() => Detail(null)}>
              关闭 ×
            </button>
            <h2>
              第 {detail.hand} 局 ·{" "}
              {detail.mode === "public"
                ? "公开开牌"
                : detail.mode === "private"
                  ? "隐私开牌"
                  : "弃牌结算"}
            </h2>
            <p>
              {detail.rulesVersion} · 底池 {detail.pot} · {detail.reason}
            </p>
            <p>
              {time(detail.startedAt)} — {time(detail.endedAt)}
            </p>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>时间</th>
                    <th>玩家</th>
                    <th>动作</th>
                    <th>有效金额 / 筹码 / 备注</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.actions?.map((a) => (
                    <tr key={a.id}>
                      <td>{time(a.at)}</td>
                      <td>
                        {detail.players.find((p) => p.id === a.actor)?.name ||
                          "系统"}
                      </td>
                      <td>
                        {(
                          {
                            shuffle: "洗牌",
                            start: "发牌",
                            look: "看牌",
                            call: "跟注",
                            toss: "投筹",
                            compare: "比牌",
                            blindOpen: "最终开牌",
                            fold: "弃牌",
                            fundReply: "兑付确认",
                            changeChips: "找零",
                            next: "收筹",
                            system: "系统推进",
                            undoRequest: "申请撤销",
                            undoVote: "撤销表决",
                          } as Record<string, string>
                        )[a.type] || a.type}
                      </td>
                      <td>
                        <pre>{JSON.stringify(a.body, null, 2)}</pre>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
