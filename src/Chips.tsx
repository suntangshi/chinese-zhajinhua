import {createPortal} from "react-dom";
import { asset } from "./paths";
import { useRef, useEffect, useState, type CSSProperties } from "react";
export type Chips = Record<string, number>;
export const chipAsset = (value: number | string) =>
  asset(`/chips/${value}.svg`);
export function ChipStacks({
  chips = {},
  compact = false,
  showCounts = false,
  onToss,
  hidden = [],
  onVisibility,
}: {
  chips?: Chips;
  compact?: boolean;
  showCounts?: boolean;
  onToss?: (value: number) => void;
  hidden?: number[];
  onVisibility?: (value: number, hidden: boolean) => void;
}) {
  const [hover,Hover]=useState<{value:number;left:number;top:number}|null>(null);
  useEffect(()=>{const clear=()=>Hover(null);window.addEventListener("scroll",clear,true);window.addEventListener("resize",clear);return()=>{window.removeEventListener("scroll",clear,true);window.removeEventListener("resize",clear)}},[]);
  const click = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const touch=useRef({value:0,time:0,paired:false});
  useEffect(
    () => () => {
      for (const timer of click.current.values()) clearTimeout(timer);
    },
    [],
  );
  return (
    <>
    <div
      className={`chip-rack ${compact ? "compact" : ""} ${showCounts ? "own-chips" : "other-chips"}`}
      aria-label={showCounts ? "本人筹码堆" : "剩余筹码堆"}
    >
      {[1, 2, 5, 10, 20].map((value) => {
        const count = chips[value] || 0;
        if (!count && !showCounts) return null;
        const visible = Math.min(count, 35),
          step = Math.min(4, 36 / Math.max(1, visible - 1));
        return (
          <div
            key={value}
            onPointerEnter={e=>{if(showCounts){const r=e.currentTarget.getBoundingClientRect();Hover({value,left:Math.max(65,Math.min(innerWidth-65,r.left+r.width/2)),top:Math.max(8,r.top-78)})}}}
            onPointerLeave={()=>Hover(null)}
            onFocus={e=>{if(showCounts){const r=e.currentTarget.getBoundingClientRect();Hover({value,left:Math.max(65,Math.min(innerWidth-65,r.left+r.width/2)),top:Math.max(8,r.top-78)})}}}
            onBlur={()=>Hover(null)}
            data-denomination={value}
            className={`denomination chip-${value} ${hidden.includes(value) ? "concealed" : ""}`}
            role={onVisibility ? "button" : undefined}
            tabIndex={onVisibility ? 0 : undefined}
            aria-label={`${value}分筹码${onVisibility ? "：单击隐藏或显示，双击投一枚" : ""}`}
            title={
              onVisibility
                ? `${hidden.includes(value) ? "已隐藏，对方看不到；单击显示" : "单击隐藏，对方看不到"}；双击投一枚`
                : undefined
            }
            onPointerUp={(e)=>{
              if(e.pointerType!=='touch'||!onVisibility)return;
              const previous=touch.current,time=Date.now(),paired=previous.value===value&&time-previous.time<330&&!previous.paired;
              touch.current={value,time,paired};
              clearTimeout(click.current.get(value));
              if(paired){if(count)onToss?.(value);}
              else click.current.set(value,setTimeout(()=>onVisibility(value,!hidden.includes(value)),330));
            }}
            onClick={() => {
              if (!onVisibility) return;
              if(touch.current.value===value&&Date.now()-touch.current.time<650)return;
              clearTimeout(click.current.get(value));
              click.current.set(
                value,
                setTimeout(
                  () => onVisibility(value, !hidden.includes(value)),
                  330,
                ),
              );
            }}
            onDoubleClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if(touch.current.value===value&&Date.now()-touch.current.time<650)return;
              clearTimeout(click.current.get(value));
              if (count) onToss?.(value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter")
                onVisibility?.(value, !hidden.includes(value));
              if (e.key === " ") onToss?.(value);
            }}
          >
            <div className="pile-columns">
              <div className="pile" style={{'--desktop-step':`${step}px`,'--compact-step':`${Math.min(2,16/Math.max(1,visible-1))}px`,'--touch-step':`${Math.min(3,25/Math.max(1,visible-1))}px`} as CSSProperties}>
                {Array.from({ length: visible }, (_, i) => (
                  <i key={i} className="coin" style={{'--chip-index':i,bottom:'calc(var(--chip-index) * var(--stack-step, var(--desktop-step)))'} as CSSProperties}>
                    {i === visible - 1 && (
                      <img draggable={false} src={chipAsset(value)} alt="" />
                    )}
                  </i>
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </div>
    {hover&&showCounts&&createPortal(<span className="chip-count-tooltip chip-count-portal" role="tooltip" style={{left:hover.left,top:hover.top}}><b>{chips[hover.value]||0} 枚</b><small>{hover.value} 分筹码</small></span>,document.body)}
    </>
  );
}
