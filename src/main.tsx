import { ProfileSetup } from "./ProfileSetup";
import { BASE, api, asset } from "./paths";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { TableScene, Avatar } from "./TableScene";
import { Libraries, TABLE_THEMES } from "./Libraries";
import { Admin } from "./Admin";
import { OpeningControl, useOutsideDismiss } from "./TableControls";
import { ChangeDialog, ExchangeReply } from "./ChangeDialog";
import { SessionPanel } from "./SessionPanel";
import { chipAsset } from "./Chips";
import type { State, Player, Profile, Action, Event } from "./types";
export type { State, Player } from "./types";
import "./v2.css";
import "./mobile.css";
import "./iteration.css";
const id = () =>
  globalThis.crypto.randomUUID?.() ||
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
function App() {
  const [s, S] = useState<State | null>(null),
    [profiles, Profiles] = useState<Profile[]>([]),
    [profileId, ProfileId] = useState(
      localStorage.getItem("poker-profile") || "",
    ),
    [nickname, Nickname] = useState(""),
    [picker, Picker] = useState(false),
    [search, Search] = useState(""),
    [manual, Manual] = useState(false),
    [joinCode, JoinCode] = useState(""),
    [connected, Connected] = useState(false),
    [notice, Notice] = useState(""),
    [settings, Settings] = useState(false),
    [library, Library] = useState(""),
    [share, Share] = useState(""),
    [soundOn, SoundOn] = useState(
      localStorage.getItem("poker-sound") !== "off",
    ),
    [volume, Volume] = useState(0.25),
    [theme, Theme] = useState(
      localStorage.getItem("cloud-table-theme") || "forest",
    ),
    [clock, Clock] = useState(Date.now()),
    [fx, Fx] = useState<Event>(),
    [raiseOpen, RaiseOpen] = useState(false),
    [fund, Fund] = useState<Player | null>(null),
    [fundAmount, FundAmount] = useState(100),
    [change, Change] = useState(false),
    [selected, Selected] = useState<Record<string, boolean>>({}),
    [walletVersion, WalletVersion] = useState(0),
    [prepay, Prepay] = useState<number | null>(null),
    [prepayAmount, PrepayAmount] = useState(1),
    [busy, Busy] = useState(false);
  const [changeTarget,ChangeTarget]=useState<number|undefined>(),[adminPanel,AdminPanel]=useState(false);
  const [bonusDialog, BonusDialog] = useState(false);
  const ws = useRef<WebSocket | null>(null),
    current = useRef(s),
    pending = useRef(false),
    offset = useRef(0),
    audio = useRef<AudioContext | null>(null),
    settingsAudio = useRef({ on: soundOn, volume }),
    lastEvent = useRef(""),
    fxTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useOutsideDismiss(settings,()=>Settings(false),".settings-panel,[aria-label=设置],header > a");
  useOutsideDismiss(picker,()=>Picker(false),".profile-picker");
  useOutsideDismiss(raiseOpen,()=>RaiseOpen(false),".raise-control");
  current.current = s;
  settingsAudio.current = { on: soundOn, volume };
  const me = s?.players.find((p) => p.seat === s.you),
    myTurn =
      connected &&
      s?.phase === "playing" &&
      s.turn === s.you &&
      !me?.folded &&
      !s.undoVote,
    finalPair = s?.players.filter((p) => !p.folded).length === 2,
    canOpen =
      myTurn &&
      finalPair &&
            (me?.balance || 0) >= (s?.minimum || 1),
    invite = new URLSearchParams(location.search).get("room");
  function tone(deal = false) {
    const ctx = audio.current;
    if (!ctx || !settingsAudio.current.on) return;
    const osc = ctx.createOscillator(),
      g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(deal ? 700 : 170, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(
      deal ? 180 : 48,
      ctx.currentTime + 0.06,
    );
    g.gain.setValueAtTime(
      settingsAudio.current.volume * (deal ? 0.12 : 0.35),
      ctx.currentTime,
    );
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
    osc.connect(g).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
  }
  function raw(message: object) {
    if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(message));
    else Notice("连接恢复中，请稍候");
  }
  const action: Action = (type, extra = {}) => {
    if (pending.current && type !== "chipVisibility") {
      Notice("请求处理中，请稍候");
      return;
    }
    const state = current.current;
    if (!state) return;
    audio.current ??= new AudioContext();
    void audio.current.resume();
    if (type !== "chipVisibility") {
      pending.current = true;
      Busy(true);
    }
    Notice("");
    const player = state.players.find((p) => p.seat === state.you);
    raw({
      type,
      id: id(),
      version: state.version,
      hand: state.hand,
      walletVersion: player?.walletVersion,
      ...extra,
    });
  };
  useEffect(() => {
    api("/api/profiles")
      .then((r) => r.json())
      .then((data) => Profiles(data.players || []))
      .catch(() => Notice("头像列表暂不可用，可输入昵称入座"));
  }, []);
  useEffect(() => {
    let stopped = false,
      retry: ReturnType<typeof setTimeout>;
    function connect() {
      const socket = new WebSocket(
        `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${BASE}/ws`,
      );
      ws.current = socket;
      socket.onopen = () => {
        Connected(true);
        const text = sessionStorage.getItem("cloud-seat");
        if (text) {
          try {
            const saved = JSON.parse(text);
            if (!new URLSearchParams(location.search).get('room') || saved.code === new URLSearchParams(location.search).get('room'))
              raw({ type: "resume", ...saved });
          } catch {}
        }
      };
      socket.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.type === "joined") {
          sessionStorage.setItem(
            "cloud-seat",
            JSON.stringify({ code: m.code, secret: m.secret }),
          );
          history.replaceState(null, "", BASE + "/?room=" + m.code);
        }
        if (m.type === "state") {
          pending.current = false;
          Busy(false);
          offset.current = Date.now() - (m.state.serverNow || Date.now());
          S(m.state);
          Clock(Date.now() - offset.current);
          const e = m.state.event;
          if (e && e.id !== lastEvent.current) {
            const first = !lastEvent.current;
            lastEvent.current = e.id;
            if (!first) {
              Fx(e);
              if (fxTimer.current) clearTimeout(fxTimer.current);
              fxTimer.current = setTimeout(() => Fx(undefined), e.bonusTransfers?.length ? 2400 + e.bonusTransfers.length * 120 : 1600);
              if (["call", "payAnte", "compare"].includes(e.type) || (e.antes?.length||0)>0 || e.bonusTransfers?.length)
                setTimeout(() => tone(), 1000);
              if (e.text) Notice(e.text);
            }
          }
        }
        if (m.type === "error") {
          pending.current = false;
          Busy(false);
          Notice(m.message);
          if (/凭证|房间不存在/.test(m.message)) {
            sessionStorage.removeItem("cloud-seat");
            S(null);
          }
        }
        if (m.type === "left") {
          pending.current = false;
          Busy(false);
          sessionStorage.removeItem("cloud-seat");
          S(null);
          current.current = null;
          lastEvent.current = "";
          history.replaceState(null, "", BASE + "/");
          Notice(m.reason || "已退出");
        }
      };
      socket.onclose = () => {
        Connected(false);
        pending.current = false;
        Busy(false);
        if (!stopped) retry = setTimeout(connect, 1200);
      };
    }
    connect();
    const interval = setInterval(() => {
      if (ws.current?.readyState === 1) raw({ type: "ping", at: Date.now() });
    }, 15000);
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(interval);
      ws.current?.close();
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => Notice(""), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const unlock = () => {
      audio.current ??= new AudioContext();
      void audio.current.resume();
    };
    window.addEventListener("pointerdown", unlock);
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);
  const smokingUntil=Math.max(0,...(s?.players||[]).map(p=>p.smokingUntil||0));
  useEffect(() => {
    if(!s)return;
    const animating=["dealing","shuffling","collecting"].includes(s.phase);
    if(!animating&&smokingUntil<=Date.now()-offset.current)return;
    const timer=setInterval(()=>{const now=Date.now()-offset.current;Clock(now);if(!animating&&now>=smokingUntil)clearInterval(timer)},animating?100:1000);
    return()=>clearInterval(timer);
  },[s?.phase,smokingUntil]);
  useEffect(() => {
    if (s?.phase !== "dealing") return;
    const timers = (s.dealSchedule || []).map((card) => {
      const delay =
        (s.dealStartedAt || 0) + card.delay - (Date.now() - offset.current);
      return delay >= 0 ? setTimeout(() => tone(true), delay) : null;
    });
    return () => timers.forEach((t) => t && clearTimeout(t));
  }, [s?.phase, s?.dealStartedAt]);
  useEffect(() => {
    if (s) {
      RaiseOpen(false);
    }
  }, [s?.minimum, s?.turn, s?.hand]);
  useEffect(() => {
    if (s?.phase === "ante" && me && !me.chips[prepayAmount])
      PrepayAmount([1, 2, 5, 10, 20].find((v) => me.chips[v]) || 1);
  }, [s?.phase, me?.walletVersion]);
  function enter() {
    const profile = profiles.find((p) => p.id === profileId);
    if (!manual && !profile) {
      Notice("请选择自己的头像，或在列表末尾选择输入昵称");
      return;
    }
    if (manual && !nickname.trim()) {
      Notice("请输入昵称");
      return;
    }
    localStorage.setItem("poker-profile", manual ? "" : profileId);
    const code = invite || joinCode.trim();
    raw({
      type: code ? "join" : "create",
      code,
      profileId: manual ? undefined : profileId,
      name: manual ? nickname.trim() : profile?.name,
    });
  }
  function showChange(target?:Player) {
    ChangeTarget(target?.seat);
    if (!me) return;
    WalletVersion(me.walletVersion || 0);
    Selected({});
    Change(true);
  }
  function toss(value: number) {
    if (!myTurn) {
      Notice("还没轮到你，筹码暂未投出");
      return;
    }
    if (!s || !me) return;
    if (value > (me.looked ? 20 : 10) && s.handRules !== "legacy-v7") {
      Prepay(value);
      PrepayAmount(s.minimum);
      return;
    }
    action("toss", { payment: value });
  }
  function changeChips() {
    const chips: Record<string, number> = {};
    for (const key of Object.keys(selected))
      if (selected[key]) {
        const v = key.split("-")[0];
        chips[v] = (chips[v] || 0) + 1;
      }
    action("changeChips", { chips, walletVersion });
    Change(false);
  }
  const incoming = s?.requests.find((q) => q.to === me?.id),
    ownRequests = s?.requests.filter((q) => q.from === me?.id) || [];
  return (
    <div
      className={`app ${s ? "in-room" : ""}`}
      data-table-theme={
        TABLE_THEMES.some((t) => t.id === theme) ? theme : "forest"
      }
    >
      <header>
        <a
          href={BASE + "/"}
          onClick={(e) => {
            if (s) {
              e.preventDefault();
              Settings(!settings);
            }
          }}
        >
          <i>♠</i> 云扑克
        </a>
        {s && (
          <span className="room-meta">
            第 {s.hand} 局 · {s.players.length}/6 · 邀请码 {s.inviteCode}
          </span>
        )}
        <div className="toptools">
          <span className={`connection ${connected ? "online" : ""}`}>
            {connected ? "已连接" : "连接恢复中"}
          </span>
          <SessionPanel state={s}/>
          <button
            onClick={() => {
              SoundOn(!soundOn);
              localStorage.setItem("poker-sound", soundOn ? "off" : "on");
              audio.current ??= new AudioContext();
              void audio.current.resume();
            }}
          >
            声音{soundOn ? "开" : "关"}
          </button>
          {s && (
            <button
              onClick={() => {
                const url = location.origin + BASE + "/?room=" + s.code;
                Share(url);
                void navigator.clipboard?.writeText(url).catch(() => {});
              }}
            >
              邀请朋友
            </button>
          )}
          <button aria-label="设置" onClick={() => Settings(!settings)}>
            ⋯
          </button>
        </div>
        {settings && (
          <div className="settings-panel">
            <button onClick={()=>{AdminPanel(true);Settings(false)}}>管理后台</button>
            <button
              onClick={() => {
                Library("rules");
                Settings(false);
              }}
            >
              规则图鉴
            </button>
            <button
              onClick={() => {
                Library("cards");
                Settings(false);
              }}
            >
              扑克牌图鉴
            </button>
            <button
              onClick={() => {
                Library("themes");
                Settings(false);
              }}
            >
              桌布库
            </button>
            {document.fullscreenEnabled && <button
              onClick={() => void document.documentElement.requestFullscreen().catch(()=>Notice("暂时无法进入全屏"))}
            >
              全屏
            </button>}
            <label>
              音效音量{" "}
              <input
                aria-label="音效音量"
                type="range"
                min="0"
                max="1"
                step=".05"
                value={volume}
                onChange={(e) => Volume(+e.target.value)}
              />
            </label>
            {s && (
              <button
                className="danger"
                onClick={() => {
                  action("leave");
                  Settings(false);
                }}
              >
                退出房间
              </button>
            )}
          </div>
        )}
      </header>
      {!s ? (
        <main className="entry">
          <div className="entry-card">
            <span className="entry-eyebrow">CLOUD POKER · 好友桌</span>
            <h1>选好头像，入座。</h1>
            <ProfileSetup empty={profiles.length === 0} onSaved={(players, player) => {
              Profiles(players); ProfileId(player.id); Manual(false); Picker(false);
              localStorage.setItem("poker-profile", player.id);
            }} />
            <div className="profile-picker">
              <button
                role="combobox"
                aria-label="选择玩家头像"
                aria-expanded={picker}
                onClick={() => Picker(!picker)}
              >
                {!manual && profiles.find((p) => p.id === profileId) ? (
                  <>
                    <Avatar
                      player={profiles.find((p) => p.id === profileId)!}
                      size={38}
                    />
                    <span>
                      {profiles.find((p) => p.id === profileId)?.name}
                    </span>
                  </>
                ) : (
                  <span>{manual ? "使用新昵称" : "选择自己的头像"}</span>
                )}
                <span>⌄</span>
              </button>
              {picker && (
                <div className="profile-options" role="listbox">
                  <input
                    aria-label="筛选玩家"
                    placeholder="筛选玩家"
                    value={search}
                    onChange={(e) => Search(e.target.value)}
                  />
                  {profiles
                    .filter((p) => p.name.includes(search.trim()))
                    .map((p) => (
                      <button
                        role="option"
                        aria-selected={p.id === profileId && !manual}
                        key={p.id}
                        onClick={() => {
                          ProfileId(p.id);
                          Manual(false);
                          Picker(false);
                        }}
                      >
                        <Avatar player={p} size={34} />
                        {p.name}
                      </button>
                    ))}
                  <button
                    role="option"
                    aria-selected={manual}
                    onClick={() => {
                      Manual(true);
                      ProfileId("");
                      Picker(false);
                    }}
                  >
                    列表中没有我，输入昵称
                  </button>
                </div>
              )}
            </div>
            {manual && (
              <input
                aria-label="昵称"
                placeholder="输入昵称"
                maxLength={16}
                value={nickname}
                onChange={(e) => Nickname(e.target.value)}
              />
            )}
            <button
              className="primary enter-button"
              disabled={
                !connected ||
                (!manual && !profileId) ||
                (manual && !nickname.trim())
              }
              onClick={enter}
            >
              {invite || joinCode ? "进入房间" : "创建牌桌"}
            </button>
            {!invite && (
              <details className="code-entry">
                <summary>使用邀请码</summary>
                <input
                  aria-label="邀请码"
                  value={joinCode}
                  maxLength={8}
                  placeholder="输入8位邀请码"
                  onChange={(e) => JoinCode(e.target.value.toUpperCase())}
                />
              </details>
            )}
            {notice && (
              <p role="status" className="entry-notice">
                {notice}
              </p>
            )}
          </div>
        </main>
      ) : (
        <main className="game-main">
          <TableScene
            state={s}
            action={action}
            busy={busy}
            notice={notice}
            onNotice={() => Notice("")}
            onFund={(p) => {
              Fund(p);
              FundAmount(100);
            }}
            onChange={showChange}
            onToss={toss}
            now={clock}
            fx={fx}
          />
          <div className="actionbar">
            <div className={`table-state ${myTurn ? "is-your-turn" : ""}`}>
              {s.phase === "playing"
                ? myTurn
                  ? "轮到你行动"
                  : finalPair && !me?.folded
                    ? `等待 ${s.players.find((p) => p.seat === s.turn)?.name} · 轮到自己才能开牌`
                    : `等待 ${s.players.find((p) => p.seat === s.turn)?.name}`
                : s.phase === "ended"
                  ? "本局已结束 · 留桌回味"
                  : s.phase === "revealing"
                    ? "比牌结果展示中"
                    : s.phase === "collecting"
                      ? "缓慢收筹中"
                      : s.phase === "dealing"
                        ? "逐张发牌中"
                        : s.phase === "shuffling"
                          ? "洗牌中"
                          : "等待房主洗牌发牌"}
              {s.handRules === "legacy-v7" && (
                <small>本局沿用旧规则，下局切换 V2</small>
              )}
            </div>
            <div className="gameactions">
              {s.phase === "ante" ? (
                <>
                  <span>
                    等待{" "}
                    {s.players
                      .filter((p) => !p.antePaid)
                      .map((p) => p.name)
                      .join("、")}{" "}
                    交底筹
                  </span>
                  <button onClick={()=>showChange()}>筹码找零</button>
                  {!me?.antePaid && (
                    <>
                      <select
                        aria-label="底筹支付面额"
                        value={prepayAmount}
                        onChange={(e) => PrepayAmount(+e.target.value)}
                      >
                        {[1, 2, 5, 10, 20]
                          .filter((v) => me?.chips[v])
                          .map((v) => (
                            <option key={v} value={v}>
                              {v} 分筹码
                            </option>
                          ))}
                      </select>
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() =>
                          action("payAnte", { payment: prepayAmount })
                        }
                      >
                        交底筹 1
                      </button>
                    </>
                  )}
                </>
              ) : s.phase === "playing" ? (
                <>
                  <button
                    disabled={busy || me?.looked || me?.folded}
                    onClick={() => action("look")}
                  >
                    看牌
                  </button>
                  <button
                    className="primary"
                    disabled={!myTurn || busy}
                    onClick={() => action("call", { amount: s.minimum })}
                  >
                    跟牌 {s.minimum}
                  </button>
                  <div className="raise-control">
                    <button
                      disabled={!myTurn || busy || ![2,5,10,20].some(v=>v>(s.lastWager?.amount||0)&&v>=s.minimum&&s.legalAmounts.includes(v))}
                      aria-expanded={raiseOpen}
                      onClick={() => RaiseOpen(!raiseOpen)}
                    >
                      加注 ▾
                    </button>
                    {raiseOpen && <div className="raise-menu" role="menu" aria-label="加注金额">{[2,5,10,20].filter(v=>v>(s.lastWager?.amount||0)&&v>=s.minimum&&s.legalAmounts.includes(v)).map(value=><button key={value} role="menuitem" disabled={busy} onClick={()=>{action("call",{amount:value});RaiseOpen(false)}}>{value}</button>)}</div>}
                  </div>
                  {finalPair && <OpeningControl state={s} action={action} busy={busy} canOpen={!!canOpen}/>}
                  <button
                    className="danger"
                    disabled={!myTurn || busy}
                    onClick={() => action("fold")}
                  >
                    弃牌
                  </button>
                  <button
                    disabled={!s.canUndo || !!s.undoVote || busy}
                    onClick={() => action("undoRequest")}
                  >
                    撤销跟牌
                  </button>
                </>
              ) : s.phase === "ended" ? (
                <>
                  {s.bonusOffer && (
                    <button className="primary bonus-reveal" onClick={() => action("bonusReveal")} disabled={busy}
                      title={s.bonusOffer.eligible ? `每位其他参局者支付 ${s.bonusOffer.perPlayer} 分` : "本局没有闷跟过，亮牌不领取喜钱"}>
                      {s.bonusOffer.eligible ? "亮牌领喜" : "亮牌（无喜钱）"} · {s.bonusOffer.kind}
                    </button>
                  )}
                  {s.bonusClaims?.find(c => c.playerId === me?.id) && (
                    <span className="bonus-received">已亮牌 · 喜钱 {s.bonusClaims.find(c => c.playerId === me?.id)?.received}</span>
                  )}
                  {s.bonusOutstanding > 0 && <button onClick={() => BonusDialog(true)}>喜钱待结清 {s.bonusOutstanding}</button>}
                  {s.you === s.dealerSeat && <>
                  <button
                    className="primary"
                    disabled={busy || !!s.pendingRefunds.length || s.bonusOutstanding > 0}
                    onClick={() => action("next")}
                  >
                    下一局 · 收筹
                  </button>
                  {s.pendingRefunds.length > 0 && (
                    <button onClick={() => action("refund")}>退还余款</button>
                  )}
                  </>}
                </>
              ) : null}
            </div>
          </div>
        </main>
      )}
      {s && bonusDialog && (
        <div className="overlay"><section className="dialog bonus-dialog" role="dialog" aria-label="喜钱结算">
          <button className="close" onClick={() => BonusDialog(false)}>关闭 ×</button>
          <h2>喜钱结算</h2>
          <p>顺金每人5，豹子每人10。所有本局参局者支付；未清欠款会保留，结清后才可下一局。</p>
          {s.bonusDebts.filter(d => d.remaining > 0).map(d => <div className="bonus-debt" key={d.id}>
            <span>{d.fromName} → {d.toName}<strong>还欠 {d.remaining} 分</strong></span>
            {s.canPayBonus && <button disabled={busy || !(me?.balance || 0)} onClick={() => action("bonusPay", {debtId:d.id})}>
              {d.from === me?.id ? "偿还" : "我来垫付"} {d.remaining}
            </button>}
          </div>)}
          {!s.bonusOutstanding && <p>本局喜钱已全部结清。</p>}
          <small>垫付会扣除本人的筹码，并记明为谁支付。收到兑付或喜钱后，本人欠款会自动偿还。</small>
        </section></div>
      )}
      {share && (
        <div className="overlay">
          <div className="dialog">
            <button className="close" onClick={() => Share("")}>
              关闭 ×
            </button>
            <h2>邀请朋友</h2>
            <p>朋友打开链接，选择头像即可入座。</p>
            <input
              aria-label="邀请链接"
              readOnly
              value={share}
              onFocus={(e) => e.target.select()}
            />
            <small>邀请码 {s?.inviteCode}</small>
          </div>
        </div>
      )}
      {library && (
        <Libraries
          tab={library}
          close={() => Library("")}
          theme={theme}
          onTheme={(value) => {
            Theme(value);
            localStorage.setItem("cloud-table-theme", value);
          }}
          description={s?.rules.description}
        />
      )}
      {fund && (
        <div className="overlay">
          <div className="dialog">
            <button className="close" onClick={() => Fund(null)}>
              关闭 ×
            </button>
            <h2>向 {fund.name} 申请兑付</h2>
            <p>需要对方同意，只转移积分，不计游戏输赢。</p>
            <div className="amount-options">
              {[50, 100, 200].map((v) => (
                <button
                  aria-pressed={v === fundAmount}
                  key={v}
                  onClick={() => FundAmount(v)}
                >
                  {v}
                </button>
              ))}
            </div>
            <button
              className="primary"
              onClick={() => {
                action("fundRequest", {
                  target: fund.seat,
                  amount: fundAmount,
                });
                Fund(null);
              }}
            >
              申请 {fundAmount}
            </button>
          </div>
        </div>
      )}
      {change&&s&&me&&<ChangeDialog state={s} busy={busy} target={changeTarget} action={action} close={()=>Change(false)}/>}
      {s&&<ExchangeReply state={s} action={action} busy={busy} notice={notice}/>}
      {adminPanel&&<div className="overlay admin-overlay"><section className="admin-frame-dialog"><button className="close" onClick={()=>AdminPanel(false)}>返回牌桌 ×</button><iframe title="管理后台登录" src={BASE+"/admin"}/></section></div>}
      {prepay && s && (
        <div className="overlay">
          <div className="dialog">
            <button className="close" onClick={() => Prepay(null)}>
              关闭 ×
            </button>
            <h2>用 {prepay} 分大筹码预付</h2>
            <p>
              闷牌有效下注不能超过10。请选择有效金额，余款记预付，不能抬高下一家跟注。
            </p>
            <select
              aria-label="预付的有效下注"
              value={prepayAmount}
              onChange={(e) => PrepayAmount(+e.target.value)}
            >
              {s.legalAmounts
                .filter((v) => v <= prepay)
                .map((v) => (
                  <option value={v} key={v}>
                    {v}
                  </option>
                ))}
            </select>
            <button
              className="primary"
              onClick={() => {
                action("toss", { payment: prepay, amount: prepayAmount });
                Prepay(null);
              }}
            >
              投一枚 {prepay} · 有效下注 {prepayAmount}
            </button>
          </div>
        </div>
      )}
      {s?.undoVote && (
        <div className="overlay">
          <div className="dialog">
            <h2>撤销跟牌请求</h2>
            <p>
              {s.undoVote.name} 请求撤销 {s.undoVote.amount}{" "}
              分。其余所有玩家同意才生效；表决期间资金操作暂停。
            </p>
            {s.undoVote.voters.includes(me?.id || "") &&
            !(me!.id in s.undoVote.votes) ? (
              <>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    action("undoVote", { voteId: s.undoVote!.id, accept: true })
                  }
                >
                  同意撤销
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    action("undoVote", {
                      voteId: s.undoVote!.id,
                      accept: false,
                    })
                  }
                >
                  拒绝撤销
                </button>
              </>
            ) : (
              <p>等待其他玩家表决…</p>
            )}
          </div>
        </div>
      )}
      {incoming && !s?.undoVote && !change && !fund && (
        <div className="fund-request">
          <strong>
            {incoming.fromName} 向你申请 {incoming.amount} 积分
          </strong>
          <span>同意后从你的可用筹码中转出</span>
          <button
            disabled={busy}
            className="primary"
            onClick={() =>
              action("fundReply", { requestId: incoming.id, accept: true })
            }
          >
            同意兑付
          </button>
          <button
            disabled={busy}
            onClick={() =>
              action("fundReply", { requestId: incoming.id, accept: false })
            }
          >
            拒绝
          </button>
        </div>
      )}
      {ownRequests.length > 0 && (
        <div className="request-pending">
          等待 {ownRequests.map((q) => q.toName).join("、")} 确认兑付
        </div>
      )}
    </div>
  );
}
document.documentElement.style.setProperty(
  "--card-back",
  `url("${asset("/cards/back.svg")}")`,
);
createRoot(document.getElementById("root")!).render(
  location.pathname.endsWith("/admin") ? <Admin /> : <App />,
);
