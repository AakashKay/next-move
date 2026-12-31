"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Chess, type Move, type Square } from "chess.js";
import { pieceNames } from "../lib/engine";
import { BoardPieces, useBoardDrag } from "./board-motion";
import { Piece } from "./piece";

type BoardProps = {
  fen: string;
  orientation: "w" | "b";
  lastMove?: {from: string; to: string};
  onMove: (uci: string) => void;
  disabled?: boolean;
  hint?: string;
  clue?: string;
};
type Frame = { fen: string; history: Move[] };

// Preserve sprite identities when a new FEN arrives from the engine. A replay
// can rewind, but unrelated starting positions must not animate into each other.
function advance(previous: Frame, fen: string): Frame {
  const rewind = previous.history.findIndex(move => move.before === fen);
  if (rewind >= 0) return {fen, history:previous.history.slice(0, rewind)};
  const move = new Chess(previous.fen).moves({verbose:true}).find(m => m.after === fen);
  return {fen, history:move ? [...previous.history, move] : []};
}

function HintArrow({move, flip}: {move:Move; flip:boolean}) {
  function point(square: Square) {
    const x = square.charCodeAt(0)-97+.5;
    const y = 8.5-Number(square[1]);
    return flip ? [8-x,8-y] : [x,y];
  }
  const [x,y] = point(move.from), [u,v] = point(move.to);
  const angle = Math.atan2(v-y,u-x)*180/Math.PI;
  const tip = Math.hypot(u-x,v-y)-.1;
  return <svg className="analysis-arrow" viewBox="0 0 8 8" aria-hidden="true">
    <path transform={`translate(${x} ${y}) rotate(${angle})`}
      d={`M.11 -.075 H${tip-.34} V-.22 L${tip} 0 L${tip-.34} .22 V.075 H.11 Z`}/>
  </svg>;
}

export function TwinBoard({fen,orientation,lastMove,onMove,disabled=false,hint,clue}:BoardProps) {
  const board = useMemo(()=>new Chess(fen),[fen]);
  const position = board.fen();
  const [frame, setFrame] = useState<Frame>({fen:position,history:[]});
  const [selected, setSelected] = useState<Square>();
  const [promotions, setPromotions] = useState<Move[]>([]);
  const [focus, setFocus] = useState(52);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const flip = orientation === "b";
  const moves = useMemo(()=>board.moves({verbose:true}),[board]);
  const suggestion = hint && moves.find(m=>m.lan===hint);
  const squares = board.board().flat();
  if (flip) squares.reverse();
  const check = board.inCheck();
  const locked = disabled || !moves.length || board.isDraw();
  const blocked = locked || !!promotions.length;
  const targets = selected && !blocked ? moves.filter(m=>m.from===selected) : [];
  const drag = useBoardDrag(position+orientation+blocked, setSelected, (from,to)=>choose(to,from));

  if (frame.fen !== position || (locked && (selected || promotions.length))) {
    if (frame.fen !== position) setFrame(advance(frame,position));
    setSelected(undefined);
    setPromotions([]);
  }

  function finish(move?:Move) {
    if (promotions.length) buttons.current[focus]?.focus({preventScroll:true});
    setPromotions([]);
    setSelected(undefined);
    if (move && !locked) onMove(move.lan);
  }

  function choose(to:Square, from=selected) {
    if (blocked) return;
    const matches = moves.filter(m=>m.from===from && m.to===to);
    if (matches.length>1) setPromotions(matches);
    else if (matches.length) finish(matches[0]);
    else setSelected(from!==to && board.get(to)?.color===board.turn() ? to : undefined);
  }

  function navigate(e:KeyboardEvent<HTMLButtonElement>,index:number) {
    if (e.key==="Escape") return setSelected(undefined);
    let next = index;
    switch (e.key) {
      case "ArrowUp": if (index>=8) next-=8; break;
      case "ArrowDown": if (index<56) next+=8; break;
      case "ArrowLeft": if (index%8) next--; break;
      case "ArrowRight": if (index%8!==7) next++; break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
    buttons.current[next]?.focus();
  }

  return <div className="chessboard analysis-board twin-board" role="group"
    aria-label="Sparring board. Use the arrow keys to navigate, Enter to select and move, Escape to cancel.">
    {squares.map((piece,index)=>{
      const row = Math.floor(index/8), col = index%8;
      const square = ((flip?"hgfedcba":"abcdefgh")[col]+(flip?row+1:8-row)) as Square;
      const active = !blocked && piece?.color===board.turn();
      const target = targets.find(m=>m.to===square);
      const played = lastMove?.from===square || lastMove?.to===square;
      const danger = check && piece?.type==="k" && piece.color===board.turn();
      const label = piece ? (piece.color==="w"?"white ":"black ")+pieceNames[piece.type] : "empty";
      return <button key={square} type="button" data-square={square}
        className={["square",(row+col)%2?"dark":"",played?"played":"",clue===square?"tt-clue":"",selected===square?"picked":"",
          target ? (target.captured?"can-take":"can-play") : "",danger?"in-check":"",active?"can-drag":""].join(" ")}
        aria-label={square+", "+label+(clue===square?", suggested piece":"")+(danger?", in check":"")+(target?", play "+target.san:"")+(played?", last move":"")}
        aria-disabled={blocked} aria-pressed={selected===square}
        ref={node=>{buttons.current[index]=node;}} tabIndex={index===focus && !promotions.length ? 0 : -1}
        onFocus={()=>setFocus(index)} onKeyDown={e=>navigate(e,index)}
        onClick={e=>{if (drag.click(e)) choose(square);}}
        onPointerDown={e=>drag.down(e,square,active)} onPointerMove={drag.move}
        onPointerUp={drag.up} onPointerCancel={drag.up} onLostPointerCapture={drag.up}>
        {!col && <small className="rank" aria-hidden="true">{square[1]}</small>}
        {row===7 && <small className="file" aria-hidden="true">{square[0]}</small>}
      </button>;
    })}
    <BoardPieces key={frame.history[0]?.before ?? position} history={frame.history} squares={squares} flip={flip}/>
    {suggestion && <HintArrow key={suggestion.lan} move={suggestion} flip={flip}/>}
    <span className="twin-board-cue" role="status">
      {suggestion ? "Suggested move "+suggestion.from+" to "+suggestion.to+". " : ""}
      {selected && !blocked ? (targets.length ? "Legal targets "+[...new Set(targets.map(m=>m.to))].join(", ") : "No legal move from "+selected)
        : check ? (moves.length ? "Check." : "Checkmate.") : ""}
    </span>
    {!!promotions.length && <div className="analysis-promotion" role="group" aria-label="Choose promotion"
      onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();finish();}}}>
      <strong>Promote to</strong>
      {(["q","r","b","n"] as const).map(type=>
        <button key={type} type="button" autoFocus={type==="q"} aria-label={"Promote to "+pieceNames[type]}
          onClick={()=>finish(promotions.find(m=>m.promotion===type))}>
          <Piece type={type} color={board.turn()}/>
        </button>)}
      <button type="button" onClick={()=>finish()}>Cancel</button>
    </div>}
  </div>;
}
