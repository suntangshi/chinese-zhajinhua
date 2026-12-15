import{useState}from'react';import{CardFace,cardName,type Card}from'./Hand';
export const TABLE_THEMES=[
 {id:'forest',name:'胡桃 · 经典绿呢',color:'#1a4938',rail:'#664632',pattern:'柔绒呢面'},
 {id:'navy',name:'黄铜 · 午夜蓝',color:'#172c50',rail:'#343035',pattern:'提花速滑布'},
 {id:'merlot',name:'黑皮 · 酒红',color:'#622334',rail:'#171a1b',pattern:'细绒呢面'},
 {id:'charcoal',name:'橡木 · 石墨灰',color:'#343b3d',rail:'#68503b',pattern:'几何编织'},
 {id:'plum',name:'黑檀 · 皇家紫',color:'#432c53',rail:'#282028',pattern:'菱格速滑布'},
 {id:'teal',name:'黄铜 · 孔雀青',color:'#164c50',rail:'#3b3330',pattern:'提花速滑布'},
 {id:'espresso',name:'皮革 · 浓咖啡',color:'#4d3b2b',rail:'#201a15',pattern:'柔绒呢面'},
 {id:'slate',name:'原木 · 雾霭蓝',color:'#40515c',rail:'#68503b',pattern:'几何编织'}
];
export function Libraries({tab,close,theme,onTheme,description}:{tab:string,close:()=>void,theme:string,onTheme:(id:string)=>void,description?:string}){
 const[suit,Suit]=useState<number|null>(null),[zoom,Zoom]=useState<Card|null>(null);
 const ranks=[14,2,3,4,5,6,7,8,9,10,11,12,13];
 return <div className="overlay"><section className={`rules library library-${tab}`} role="dialog" aria-modal="true" aria-label={tab==='cards'?'扑克牌图鉴':tab==='themes'?'桌布库':'规则图鉴'}><button onClick={close}>关闭 ×</button>{tab==='cards'?<><h2>经典扑克 · 52 张图鉴</h2><p>J、Q、K 使用同一版式：内框四边等距，角标位置和尺寸一致。数字牌与字母下方使用曲边方块，人物旁使用直边方块。每局 52 张，不含大小王。</p><div className="suit-tabs"><button onClick={()=>Suit(null)} aria-pressed={suit===null}>全部 52 张</button>{['♠ 黑桃','♥ 红桃','♣ 梅花','♦ 方块'].map((v,i)=><button key={i} aria-pressed={suit===i} onClick={()=>Suit(i)}>{v}</button>)}<span className="atlas-back"><CardFace card={null}/></span></div><div className="deck-atlas">{[0,1,2,3].filter(s=>suit===null||suit===s).flatMap(s=>ranks.map(r=><button key={`${s}-${r}`} aria-label={`放大${cardName({r,s})}`} onClick={()=>Zoom({r,s})}><CardFace card={{r,s}}/><small>{cardName({r,s})}</small></button>))}</div>{zoom&&<div className="card-zoom" onClick={()=>Zoom(null)}><button aria-label="收起放大的牌"><CardFace card={zoom}/><span>{cardName(zoom)} · 点击收起</span></button></div>}<p className="asset-credit">人物图形参考实物，采用 <a href="https://github.com/notpeter/Vector-Playing-Cards" target="_blank" rel="noreferrer">公有领域经典矢量图形</a>重新排版；角标、花色与边框均采用统一参数绘制。</p></>:tab==='themes'?<><h2>桌布库</h2><p>为自己切换桌面，自动记住选择。采用常见专业桌呢的绿、午夜蓝、酒红、石墨与紫色，搭配木沿、皮革或黄铜细边。</p><div className="theme-grid">{TABLE_THEMES.map(t=><button key={t.id} className={theme===t.id?'chosen':''} aria-pressed={theme===t.id} onClick={()=>onTheme(t.id)}><div className={`theme-swatch swatch-${t.id}`} style={{backgroundColor:t.color,borderColor:t.rail}}><span>♠</span></div><b>{t.name}</b><small>{t.pattern}{theme===t.id?' · 使用中':''}</small></button>)}</div><p className="asset-credit">配色参考：<a href="https://www.americangamingsupply.com/www.americangamingsupply.com/premiumfeltfabric.aspx" target="_blank" rel="noreferrer">专业牌桌桌呢色卡</a>。</p></>:<><h2>规则图鉴 · 本桌约定</h2><p>炸金花有不同线下约定；以下顺序与服务器判定一致。</p><div className="rank-guide">{[
 ['豹子','三张点数相同；AAA 最大，222 最小。',[{r:14,s:0},{r:14,s:1},{r:14,s:2}]],
 ['顺金','同花且连续；QKA 最大，234 最小；A23不成顺。',[{r:12,s:1},{r:13,s:1},{r:14,s:1}]],
 ['金花','同花但不连续；依次比最大、第二、第三张。',[{r:14,s:2},{r:10,s:2},{r:7,s:2}]],
 ['顺子','连续但不同花；QKA > JQK > … > 234；A23不成顺。',[{r:2,s:0},{r:3,s:1},{r:4,s:2}]],
 ['对子','先比对子点数，再比单张；AA 对最大。',[{r:13,s:0},{r:13,s:1},{r:9,s:2}]],
 ['单张','依次比较三张点数，A > K > Q > … > 2。',[{r:14,s:0},{r:10,s:1},{r:7,s:2}]]
 ].map((row,i)=><article key={i}><strong>{i+1}. {row[0] as string}</strong><div>{(row[2] as Card[]).map((card,k)=><span className="guide-card" key={k}><CardFace card={card}/></span>)}</div><p>{row[1] as string}</p></article>)}</div><div className="rule-notes"><p><b>A、2、3 不算顺子，是含A的最小单牌。</b>同花A23仍算金花；K、A、2也不是顺子。非同花235遇豹子时获胜，其余按单牌比较。花色不分大小。</p><p>牌型顺序：豹子 ＞ 顺金 ＞ 金花 ＞ 顺子 ＞ 对子 ＞ 单张。完全同大时，主动发起比牌的人输。</p><p>闷 1 / 看 2；闷 2 / 看至少 5；闷 5 / 看至少 10；闷 10 / 看至少 20。可加注，档位不能降低。看牌后立即按看牌档位跟筹。</p><p>多人比牌须双方已看牌，仅当前行动者可发起，双方自动亮三张且仅两人可见。最后两人无论是否看过牌，须轮到自己且筹码足够才能开牌；跟牌后只可看牌，其他出牌动作须等下一次合法轮次；当场选择开牌（明）全桌可见，或开牌（私）仅最终两人可见。比牌后从发起者的逆时针下一位在局玩家继续；结果停留3秒，结束后留桌回味，点击下一局才收筹。</p><p><b>大牌主动亮牌与喜钱：</b>至少闷跟过一次，随后看牌仍有效。结束后，顺金每位其他参局者付5，豹子付10；包括弃牌、比输、退出者。本人点击亮牌才公开并领取，每人每局一次；没闷跟的大牌可亮但无喜钱。欠款会保留，结清后才可下一局。</p><details><summary>房间完整规则</summary><p>{description}</p></details></div></>}</section></div>;
}
