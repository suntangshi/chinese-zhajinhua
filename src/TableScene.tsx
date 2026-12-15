import { asset } from "./paths";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CardFace } from "./Hand";
import { ChipStacks, chipAsset } from "./Chips";
import { seatLayout, portraitLayout } from "./layout";
import { DealerControls, ShufflePack, SmokeEffects, useOutsideDismiss } from "./TableControls";
import { DealAnimation } from "./DealAnimation";
import type { State, Player, Action, Toss, BonusTransfer } from "./types";
function AvatarMenu({mobile,name,close,children}:{mobile:boolean;name:string;close:()=>void;children:ReactNode}){
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close()};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[close]);
 if(!mobile)return <div className="avatar-menu" role="menu">{children}</div>;
 return createPortal(<div className="mobile-avatar-overlay" onClick={close}><section className="avatar-menu mobile-avatar-menu" role="dialog" aria-modal="true" aria-label={`${name}玩家操作`} onClick={e=>e.stopPropagation()}><div className="mobile-menu-heading"><strong>{name}</strong><button aria-label="关闭玩家菜单" onClick={close}>关闭 ×</button></div>{children}</section></div>,document.body);
}
export function Avatar({
  player,
  size = 48,
}: {
  player: { name: string; avatar?: string };
  size?: number;
}) {
  return (
    <span className="avatar-image" style={{ width: size, height: size }}>
      {player.avatar ? (
        <img src={asset(player.avatar)} alt={player.name} draggable={false} />
      ) : (
        <span style={{ fontSize: (player.name.length > 2 ? 13 : 20) * (size >= 96 ? 2 : 1) }}>
          {player.name.slice(0, 4)}
        </span>
      )}
    </span>
  );
}
export function TableScene({
  state: s,
  action,
  busy,
  notice,
  onNotice,
  onFund,
  onChange,
  onToss,
  now,
  fx,
}: {
  state: State;
  action: Action;
  busy: boolean;
  notice: string;
  onNotice: () => void;
  onFund: (p: Player) => void;
  onChange: (p?:Player) => void;
  onToss: (value: number) => void;
  now: number;
  fx?: State["event"];
}) {
  const [menu, Menu] = useState<number | null>(null),
    me = s.players.find((p) => p.seat === s.you)!,
    seats = s.players.map((p) => p.seat).sort((a, b) => a - b),
    active = s.players.filter((p) => !p.folded),
    playing = s.phase === "playing",
    myTurn = playing && s.turn === s.you && !me.folded && !s.undoVote;
  const [giftMenu, GiftMenu] = useState(false);
  useOutsideDismiss(menu!==null,()=>Menu(null),".player-avatar,.avatar-menu");
  const [mobile,Mobile]=useState(()=>window.matchMedia('(max-width: 800px)').matches);
  useEffect(()=>{const query=window.matchMedia('(max-width: 800px)'),update=()=>Mobile(query.matches);query.addEventListener('change',update);return()=>query.removeEventListener('change',update)},[]);
  const relative = (seat: number) =>
    (seats.indexOf(seat) - seats.indexOf(s.you) + seats.length) % seats.length;
  const layout = (seat: number) => (mobile?portraitLayout:seatLayout)(seats.length, relative(seat));
  const style = (seat: number) => {
    const l = layout(seat);
    return { left: `${l.x}%`, top: `${l.y}%` } as CSSProperties;
  };
  const count = (seat: number) =>
    ["lobby", "unshuffled", "shuffling", "readyToDeal", "ante"].includes(
      s.phase,
    )
      ? 0
      : s.phase === "dealing"
        ? (s.dealSchedule || []).filter(
            (c) =>
              c.seat === seat && now >= (s.dealStartedAt || 0) + c.delay + Math.min(300,(s.dealInterval||500)*.6),
          ).length
        : 3;
  const compareAllowed = (p: Player) =>
    p !== me &&
    !p.folded &&
    me.looked &&
    p.looked &&
    myTurn &&
    active.length >= 3 &&
    s.mustFollowSeat !== s.you;
  const potCoins = s.tosses || [];
  function coinPosition(c: Toss) {
    const l = layout(c.seat),
      x = 0.5 + (l.x / 100 - 0.5) * 0.5 + (c.u - 0.5) * 0.45,
      y = 0.5 + (l.y / 100 - 0.5) * 0.5 + (c.v - 0.5) * 0.45;
    return {
      left: `${x * 100}%`,
      top: `${y * 100}%`,
      "--coin-rotate": `${c.rotation}deg`,
    } as CSSProperties;
  }
  function flight(c: Toss) {
    const board = document.querySelector(".table")?.getBoundingClientRect(),
      pool = document.querySelector(".scatter-zone")?.getBoundingClientRect(),
      rack =
        document
          .querySelector(
            `.player-zone[data-seat="${c.seat}"] [data-denomination="${c.value}"]`,
          )
          ?.getBoundingClientRect() ||
        document
          .querySelector(`.player-zone[data-seat="${c.seat}"] .personal-chips`)
          ?.getBoundingClientRect();
    if (!board || !pool || !rack) return undefined;
    const pos = coinPosition(c),
      left = parseFloat(String(pos.left)) / 100,
      top = parseFloat(String(pos.top)) / 100,
      x = pool.left + pool.width * left,
      y = pool.top + pool.height * top;
    return {
      left: x - board.left,
      top: y - board.top,
      "--from-x": `${rack.left + rack.width / 2 - x}px`,
      "--from-y": `${rack.top + rack.height / 2 - y}px`,
      "--coin-rotate": `${c.rotation}deg`,
    } as CSSProperties;
  }
  function collection() {
    const board = document.querySelector(".table")?.getBoundingClientRect(),
      pool = document.querySelector(".scatter-zone")?.getBoundingClientRect(),
      rack = document
        .querySelector(
          `.player-zone[data-seat="${s.collection?.seat}"] .personal-chips`,
        )
        ?.getBoundingClientRect();
    if (!board || !pool || !rack) return undefined;
    return {
      left: pool.left + pool.width / 2 - board.left,
      top: pool.top + pool.height / 2 - board.top,
      "--to-x": `${rack.left + rack.width / 2 - pool.left - pool.width / 2}px`,
      "--to-y": `${rack.top + rack.height / 2 - pool.top - pool.height / 2}px`,
    } as CSSProperties;
  }
  function bonusFlight(t: BonusTransfer, index: number) {
    const board = document.querySelector(".table")?.getBoundingClientRect();
    if (!board) return undefined;
    const anchor = (id: string, fallback: number) => {
      const player = s.players.find(p => p.id === id);
      const box = player && document.querySelector(`.player-zone[data-seat="${player.seat}"] .personal-chips`)?.getBoundingClientRect();
      return box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : { x: board.left + board.width * fallback, y: board.top + board.height / 2 };
    };
    const from = anchor(t.fromId, .04), to = anchor(t.toId, .96);
    return { left: to.x - board.left, top: to.y - board.top,
      "--from-x": `${from.x - to.x}px`, "--from-y": `${from.y - to.y}px`,
      animationDelay: `${index * 80}ms` } as CSSProperties;
  }
  return (
    <div className="table-stage" data-count={s.players.length} data-mobile={mobile?'true':undefined} aria-label={mobile?'牌桌，可上下滑动查看':''}>
      <div
        className={`table ${s.phase === "collecting" ? "is-collecting" : ""} ${s.phase==="revealing"&&s.showdown?.effect==="slam"?"table-impact":""}`}
        style={mobile?{'--mobile-board-min':`${Math.max(1,Math.ceil((seats.length-1)/2))*84+284}px`,'--mobile-pool-top':`${(Math.max(1,Math.ceil((seats.length-1)/2))*84+18)/(Math.max(1,Math.ceil((seats.length-1)/2))*84+284)*100}%`}as CSSProperties:undefined}
      >
        <div className="table-surface">
          <div className="felt-texture" />
          <div className="table-watermark">
            云 扑 克<small>FRIENDS AT THE TABLE</small>
          </div>
        </div>
        {s.players.map((p) => (
          <section
            key={p.id}
            className={`player-zone side-${layout(p.seat).side} ${p.seat === s.turn && playing ? "zone-turn" : ""} ${p.folded ? "zone-folded" : ""} ${p.compared ? "zone-exposed" : ""}`}
            style={style(p.seat)}
            data-seat={p.seat}
            data-self={p===me?'true':undefined}
            data-side={layout(p.seat).side}
            data-status={p.folded ? (p.foldReason === "compare" ? "compared" : "folded") : p.looked ? "seen" : "blind"}
            aria-label={`${p.name}的筹码与手牌`}
          >
            <button
              className={`player-avatar ${p.seat === s.turn && playing ? "turn-avatar" : ""}`}
              aria-label={`${p.name}头像菜单`}
              title={`${p.name}${p === me ? " · 我" : ""}${p.seat === s.hostSeat ? " · 房主" : ""}`}
              onClick={() => {Menu(menu === p.seat ? null : p.seat);GiftMenu(false);}}
            >
              <Avatar player={p} size={96} />
              {p.seat === s.hostSeat && <i className="host-crown">♛</i>}
              {p.seat === s.turn && playing && <i className="turn-light" />}
              {!p.connected && <small>离线</small>}
            </button>
            {menu === p.seat && (
              <AvatarMenu mobile={mobile} name={p.name} close={() => Menu(null)}>
                {p===me&&<button disabled={busy||!s.hand||(p.smokeUsed||0)>=5||(p.smokingUntil||0)>now} onClick={()=>{action("smoke");Menu(null)}}>抽烟 · {Math.max(0,5-(p.smokeUsed||0))}/5</button>}
                {p !== me && (
                  <>
                    <button
                      disabled={!compareAllowed(p)}
                      onClick={() => {
                        action("compare", {
                          target: p.seat,
                          amount: s.minimum,
                        });
                        Menu(null);
                      }}
                    >
                      比牌
                    </button>
                    <button
                      onClick={() => {
                        onFund(p);
                        Menu(null);
                      }}
                    >
                      兑付筹码
                    </button>
                    <button onClick={() => GiftMenu(!giftMenu)} aria-expanded={giftMenu}>给他喜钱 ▸</button>
                    {giftMenu && <div className="gift-options">{[5,10].map(amount=><button key={amount} disabled={busy || (me.balance||0)<amount} onClick={()=>{action("bonusGift",{target:p.seat,amount});Menu(null);GiftMenu(false);}}>给 {amount} 分</button>)}</div>}
                  </>
                )}
                <button
                  onClick={() => {
                    onChange(p===me?undefined:p);
                    Menu(null);
                  }}
                >
                  筹码找零
                </button>
                {p !== me && s.you === s.hostSeat && (
                  <button
                    className="danger"
                    onClick={() => {
                      action("kick", { target: p.seat });
                      Menu(null);
                    }}
                  >
                    移出玩家
                  </button>
                )}
              </AvatarMenu>
            )}
            <div className="personal-chips">
              <ChipStacks
                chips={p.chips}
                compact
                showCounts={p === me}
                hidden={p === me ? p.hiddenChips : []}
                onVisibility={
                  p === me
                    ? (v, hidden) =>
                        action("chipVisibility", { denomination: v, hidden })
                    : undefined
                }
                onToss={p === me ? onToss : undefined}
              />
            </div>
            <div className="cards-slot">
              {p.folded && p.foldReason !== "compare" && !s.bonusClaims?.some(c=>c.playerId===p.id) && count(p.seat)>0 ? <div className="folded-mark">已弃牌</div> :
              <div
                key={s.showdown?.seats.includes(p.seat)?s.showdown.id:"hand"}
                className={`table-hand ${s.showdown?.seats.includes(p.seat)&&((s.showdown.final&&s.phase==="ended")||s.phase==="revealing")?`hand-revealed effect-${s.showdown.effect}`:""} ${p.looked || p.compared || (p===me && s.phase==='ended') ? 'hand-seen' : 'hand-blind'} ${p.compared ? "compared-cards" : ""}`}
              >
                {Array.from({ length: count(p.seat) }, (_, i) => {
                  const card = p === me ? s.yourCards[i] : p.publicCards[i];
                  return (
                    <span
                      key={i}
                      style={{"--card-index":i,"--show-delay":`${Math.max(-10000,(s.showdown?.at||now)-now+i*420)}ms`} as CSSProperties}
                      className={`table-card ${card ? "face" : "back"}`}
                      aria-label={
                        card
                          ? `${p.name}第${i + 1}张牌面`
                          : `${p.name}第${i + 1}张牌背`
                      }
                    >
                      <CardFace card={card || null} />
                    </span>
                  );
                })}
              </div>}
            </div>
            <span className="player-mark">
              {["playing","revealing","ended"].includes(s.phase)&&!p.folded&&<i className={`status-dot ${p.looked?"is-seen":"is-blind"}`}/>}
              {["playing","revealing","ended"].includes(s.phase)
                ? p.folded
                  ? p.foldReason === "compare" ? "比牌落败" : "已弃牌"
                  : p.looked
                    ? "明牌"
                    : "闷牌"
                : ""}
            </span>
          </section>
        ))}
        <div className="pot" aria-label="公共底池">
          <div className="scatter-zone">
            {potCoins.map((c) => (
              <span
                key={c.id}
                style={coinPosition(c)}
                className={`scattered-chip ${fx && c.id.startsWith(fx.id) ? "new-coin" : ""}`}
              >
                <img src={chipAsset(c.value)} alt={`${c.value}分入池筹码`} />
              </span>
            ))}
          </div>
          <div className="pot-label">
            <small>公共底池</small>
            <strong>{s.pot || 0}</strong>
          </div>
        </div>
        <div className={`center-feedback ${['lobby','unshuffled','shuffling','readyToDeal','ante'].includes(s.phase)?'feedback-idle':''}`} role="status" onClick={onNotice}>
          {notice ? (
            <span className="notice">{notice}</span>
          ) : s.phase === "ended" ? (
            <strong>{s.result}</strong>
          ) : s.phase === "revealing" ? (
            <strong>双方牌面已展示 · 3秒后判定</strong>
          ) : playing ? (
            <>
              <span>
                {s.players.find((p) => p.seat === s.turn)?.name} 行动 · 闷{" "}
                {s.blindMinimum} / 明 {s.seenMinimum}
              </span>
              {s.lastWager && (
                <small className="last-wager">
                  上一家 {s.lastWager.name}：
                  {Object.entries(s.lastWager.chips)
                    .filter(([, n]) => n)
                    .map(([v, n]) => (
                      <span key={v}>
                        <img src={chipAsset(v)} alt={`${v}分`} />
                        {n > 1 && <b>×{n}</b>}
                      </span>
                    ))}
                  <em>
                    有效 {s.lastWager.amount}
                    {s.lastWager.physical > s.lastWager.amount
                      ? ` · 实投${s.lastWager.physical}${s.lastWager.refunded ? `，已退${s.lastWager.refunded}` : `，预付余${s.lastWager.prepaid || 0}`}`
                      : s.lastWager.credit
                        ? ` · 预付抵扣${s.lastWager.credit}`
                        : ""}
                  </em>
                </small>
              )}
            </>
          ) : (
            <span>
              {s.phase === "collecting"
                ? "筹码收归赢家"
                : s.phase === "dealing"
                  ? "逆时针逐张发牌"
                  : s.phase === "shuffling"
                    ? "充分洗牌中"
                    : "朋友齐了，洗牌开桌"}
            </span>
          )}
        </div>
        {["lobby","unshuffled","shuffling","readyToDeal"].includes(s.phase)&&<div className="deck-pad"><ShufflePack state={s} now={now}/><DealerControls state={s} action={action} busy={busy}/></div>}
        <SmokeEffects state={s} now={now}/>
        {s.phase === "dealing" && (
          <DealAnimation
            schedule={s.dealSchedule || []}
            startedAt={s.dealStartedAt || 0}
            serverNow={now}
            interval={s.dealInterval}
          />
        )}
        {fx &&
          potCoins
            .filter((c) => c.id.startsWith(fx.id))
            .map((c) => (
              <span
                key={c.id + "fly"}
                className="flying-toss"
                style={flight(c)}
              >
                <img src={chipAsset(c.value)} alt="投筹码" />
              </span>
            ))}
        {fx?.bonusTransfers?.flatMap((t, index) => Object.entries(t.chips).flatMap(([value, count]) =>
          Array.from({ length: Math.min(count, 10) }, (_, i) => (
            <span key={`${fx.id}-bonus-${index}-${value}-${i}`} className="bonus-flight"
              style={bonusFlight(t, index + i * .35)} aria-label={`${t.fromName}向${t.toName}支付喜钱${value}分`}>
              <img src={chipAsset(value)} alt={`${value}分喜钱`} />
            </span>
          ))))}
        {s.phase === "collecting" && s.collection && (
          <div
            key={s.collection.id}
            className="collection-flight"
            style={collection()}
            aria-label="缓慢收筹"
          >
            {Object.entries(s.collection.chips).flatMap(([v, n]) =>
              Array.from({ length: Math.min(n, 12) }, (_, i) => (
                <img key={v + "-" + i} src={chipAsset(v)} alt="赢家收筹" />
              )),
            )}
          </div>
        )}
      </div>
    </div>
  );
}
