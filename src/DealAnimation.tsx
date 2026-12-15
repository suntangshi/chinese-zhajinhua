import {useRef,type CSSProperties} from 'react';
export function DealAnimation({schedule,startedAt,serverNow,interval=500}:{schedule:{seat:number,index:number,delay:number}[],startedAt:number,serverNow?:number;interval?:number}){
 const elapsed=useRef((serverNow??Date.now())-startedAt).current;
 const board=document.querySelector('.table')?.getBoundingClientRect();
 const deck=document.querySelector('.deck-pack')?.getBoundingClientRect();
 const start=useRef(board?{x:deck?deck.left+deck.width/2-board.left:board.width/2,y:deck?deck.top+deck.height/2-board.top:board.height/2}:{x:0,y:0}).current;
 return <div className="deal-animation" aria-label="逆时针逐张发牌">{schedule.map((card,i)=>{
  const slot=document.querySelector(`.player-zone[data-seat="${card.seat}"] .cards-slot`),target=slot?.getBoundingClientRect();
  const gap=parseFloat(slot?.firstElementChild?getComputedStyle(slot.firstElementChild).columnGap:'0')||0;
  const x=board&&target?target.left+target.width/2+(card.index-1)*(target.width+gap)/3-board.left:start.x;
  const y=board&&target?target.top+target.height/2-board.top:start.y;
  return <i key={`${startedAt}-${i}`} className="dealt-card" data-to-seat={card.seat} style={{left:`calc(${start.x}px - var(--deal-width)/2)`,top:`calc(${start.y}px - var(--deal-height)/2)`,'--deal-dx':`${x-start.x}px`,'--deal-dy':`${y-start.y}px`,animationName:'dealToSeat',animationDuration:`${Math.min(300,interval*.6)}ms`,animationDelay:`${Math.max(-10000,card.delay-elapsed)}ms`} as CSSProperties}>♠</i>;
 })}</div>;
}
