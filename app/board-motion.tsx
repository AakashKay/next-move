"use client";

import { useLayoutEffect, useRef, type PointerEvent } from "react";
import type { Move, Piece as ChessPiece, Square } from "chess.js";
import { Piece } from "./piece";

export function moveMs() {
  const root = document.documentElement;
  if (root.dataset.motion === "off" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;
  const setting = getComputedStyle(root).getPropertyValue("--move-ms").trim();
  const duration = parseFloat(setting);
  if (!Number.isFinite(duration)) return root.dataset.motion === "quick" ? 200 : 360;
  return duration * (setting.endsWith("ms") ? 1 : 1000);
}

// The initial square is a stable identity, even when two identical pieces
// trade places. Replaying the history works for backward jumps and variations.
export function pieceOrigins(history: Move[]) {
  const origins = new Map<Square, Square>();
  const move = (from:Square,to:Square) => {
    origins.set(to, origins.get(from) ?? from);
    origins.delete(from);
  };
  for (const m of history) {
    move(m.from,m.to);
    if (m.isEnPassant()) origins.delete((m.to[0]+m.from[1]) as Square);
    if (m.isKingsideCastle()) move(("h"+m.to[1]) as Square,("f"+m.to[1]) as Square);
    if (m.isQueensideCastle()) move(("a"+m.to[1]) as Square,("d"+m.to[1]) as Square);
  }
  return origins;
}

type Occupant = ChessPiece & {square:Square};
type Snapshot = {square:string; type:string; node:HTMLElement; image:HTMLElement};

// The square buttons keep keyboard focus and hit testing. The sprites are
// siblings, so a move updates a transform instead of replacing an image.
export function BoardPieces({history,squares,flip}: {
  history:Move[]; squares:(Occupant|null)[]; flip:boolean;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const traces = useRef<HTMLDivElement>(null);
  const previous = useRef<{flip:boolean; pieces: Map<string,Snapshot>} | null>(null);
  const origins = pieceOrigins(history);
  const pieces = squares.filter((p):p is Occupant=>!!p)
    .map(p=>({...p, id:origins.get(p.square) ?? p.square}))
    .sort((a,b)=>a.id.localeCompare(b.id));
  const frame = pieces.map(p=>p.id+p.square+p.type).join("");

  useLayoutEffect(()=>{
    const live = layer.current!, ghosts = traces.current!;
    const before = previous.current;
    const now = new Map<string, Snapshot>();
    for (const node of Array.from(live.children) as HTMLElement[]) {
      now.set(node.dataset.origin!, {
        node, square:node.dataset.occupant!, type:node.dataset.type!, image:node.firstElementChild as HTMLElement,
      });
    }
    previous.current = {flip,pieces:now};
    if (!before) return;
    const duration = moveMs();
    if (!duration || !live.animate) return;
    if (before.flip !== flip) {
      // Crossing the whole board with 32 pieces would obscure the position.
      live.dataset.flipping = "";
      void live.offsetWidth;
      delete live.dataset.flipping;
      live.animate([{opacity:.48},{opacity:1}],{duration:duration*.72,easing:"ease-out"});
      return;
    }
    for (const [id,item] of now) {
      const old = before.pieces.get(id);
      if (!old) {
        // Undoing a capture restores the piece after its captor slides away.
        item.node.animate([{opacity:0,scale:".8"},{opacity:1,scale:"1"}],
          {duration:duration*.58,delay:duration*.32,fill:"backwards",easing:"ease-out"});
        continue;
      }
      if (old.square !== item.square) {
        item.node.animate([{zIndex:old.type==="k"?4:3},{zIndex:old.type==="k"?4:3}],{duration});
        if (old.type==="n") item.image.animate([{scale:"1"},{scale:"1.085",offset:.42},{scale:"1"}],{duration,easing:"ease-in-out"});
      }
      if (old.type !== item.type) {
        const pawn = old.image.cloneNode(true) as HTMLElement;
        pawn.classList.add("motion-promotion");
        item.node.appendChild(pawn);
        const fade = pawn.animate([{opacity:1},{opacity:0}],{delay:duration*.65,duration:duration*.35,fill:"both"});
        fade.onfinish = ()=>pawn.remove();
        item.image.animate([{opacity:0,scale:".8"},{opacity:1,scale:"1"}],{delay:duration*.65,duration:duration*.35,fill:"backwards"});
      }
    }
    for (const [id,old] of before.pieces) {
      if (now.has(id)) continue;
      // Keep the victim visible on its own square until contact. This also
      // handles en passant, where the pawn disappears on a different square.
      const captured = old.node.cloneNode(true) as HTMLElement;
      ghosts.appendChild(captured);
      const fade = captured.animate([{opacity:1,scale:"1"},{opacity:0,scale:".7"}],
        {duration:duration*.39,delay:duration*.48,easing:"ease-out",fill:"both"});
      fade.onfinish = ()=>captured.remove();
    }
    return ()=>{
      ghosts.replaceChildren();
      for (const node of live.querySelectorAll(".motion-promotion")) node.remove();
    };
  },[frame,flip]);

  return <>
    <div ref={traces} className="motion-traces" aria-hidden="true"/>
    <div ref={layer} className="motion-pieces" aria-hidden="true">
      {pieces.map(p=>{
        const x=p.square.charCodeAt(0)-97, y=8-Number(p.square[1]);
        const col = flip ? 7-x : x, row = flip ? 7-y : y;
        return <div key={p.id} data-origin={p.id} data-occupant={p.square} data-type={p.type}
          className="motion-token" style={{transform:"translate3d("+col*100+"%,"+row*100+"%,0)"}}>
          <Piece key={p.type} type={p.type} color={p.color}/>
        </div>;
      })}
    </div>
  </>;
}

type Press = {button:HTMLButtonElement; sprite:HTMLElement; square:Square; id:number; x:number; y:number; active:boolean};

function release(press:Press) {
  delete press.sprite.dataset.drag;
  press.sprite.style.removeProperty("translate");
  if (press.button.hasPointerCapture(press.id)) press.button.releasePointerCapture(press.id);
}

export function useBoardDrag(position:string, select:(square:Square)=>void, drop:(from:Square,to:Square)=>void) {
  const hold = useRef<Press|null>(null);
  const suppress = useRef(false);
  useLayoutEffect(()=>()=>{
    if (hold.current) release(hold.current);
    hold.current=null;
  },[position]);
  function down(event:PointerEvent<HTMLButtonElement>,square:Square,enabled:boolean) {
    if (!event.isPrimary || event.button!==0) return;
    suppress.current=false;
    if (!enabled || hold.current) return;
    const button=event.currentTarget;
    const sprite=button.closest(".chessboard")?.querySelector<HTMLElement>('.motion-pieces [data-occupant="'+square+'"]');
    if (!sprite) return;
    hold.current={button,sprite,square,id:event.pointerId,x:event.clientX,y:event.clientY,active:false};
    button.setPointerCapture(event.pointerId);
  }
  function move(event:PointerEvent<HTMLButtonElement>) {
    const h=hold.current;
    if (!h || h.id!==event.pointerId) return;
    const x=event.clientX-h.x, y=event.clientY-h.y;
    if (!h.active) {
      if (Math.hypot(x,y)<5) return;
      h.active=true;
      h.sprite.dataset.drag="";
      select(h.square);
    }
    h.sprite.style.translate=x+"px "+y+"px";
  }
  function up(event:PointerEvent<HTMLButtonElement>) {
    const h=hold.current;
    if (!h || h.id!==event.pointerId) return;
    hold.current=null;
    const target=h.active && event.type==="pointerup" ?
      document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLButtonElement>("button[data-square]") : undefined;
    release(h);
    if (!h.active) return;
    suppress.current=true;
    if (target && target.closest(".chessboard")===h.button.closest(".chessboard")) drop(h.square,target.dataset.square as Square);
  }
  return {down,move,up,click:(event:{detail:number})=>!event.detail || !suppress.current};
}
