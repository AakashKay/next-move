"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Chess, type Move, type Square } from "chess.js";
import { ArrowDownToLine, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ClipboardList, ExternalLink, X, Activity, NotebookPen, Pin, RotateCcw, FlipVertical2, MoveUpRight, Undo2, Cpu, ChevronsUp, Check, Info } from "lucide-react";
import { type Game, dateKey, safeLink } from "../lib/model";

import { BoardPieces, moveMs, useBoardDrag } from "./board-motion";
import { advantage, assess, deepNodes, displayScore, feedback, finalEvaluation, keyFor, labelOf, moveKey, numberOf, pieceNames, startAnalysis, variation, type Evaluation, type Report } from "../lib/engine";

export function Field({label, children, wide = false}: {label: string; children: ReactNode; wide?: boolean}) {
  return <label className={wide ? "field wide" : "field"}><span>{label}</span>{children}</label>;
}

export function Modal({title, onClose, children, wide = false}: {title: string; onClose: () => void; children: ReactNode; wide?: boolean}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = ref.current;
    if (modal && !modal.open) modal.showModal();
    return () => modal?.close();
  }, []);
  return <dialog ref={ref} className={wide ? "dialog dialog-wide" : "dialog"} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if(event.target === event.currentTarget) onClose(); }}>
    <div className="dialog-inner">
      <div className="dialog-title"><h2>{title}</h2><button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={20}/></button></div>
      {children}
    </div>
  </dialog>;
}

export function EmptyState({title, text, action}: {title: string; text: string; action?: ReactNode}) {
  return <div className="empty-state"><div className="empty-icon"><ClipboardList size={23}/></div><strong>{title}</strong><p>{text}</p>{action}</div>;
}

export function GameLink({url}: {url: string}) {
  const link = safeLink(url);
  return link ? <a className="button subtle" href={link} target="_blank" rel="noreferrer"><ExternalLink size={16}/> Open source game</a> : null;
}

export function download(name: string, data: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function parsePgn(text: string, handle: string, fallbackColor: string): Promise<Game[]> {
  const sections = text.trim().split(/\r?\n\s*\r?\n[ \t]*(?=\[\w+\s+")/);
  return Promise.all(sections.map(async (section,index) => {
    const chess = new Chess();
    try { chess.loadPgn(section); }
    catch { throw new Error("Check game "+(index+1)+" for invalid moves or missing PGN headers. No games were imported."); }
    const moves = chess.history();
    if (!moves.length) throw new Error("Game "+(index+1)+" has no playable moves. No games were imported.");
    const headers = chess.getHeaders();
    const white = headers.White?.toLowerCase();
    const black = headers.Black?.toLowerCase();
    const color = white === handle ? "White" : black === handle ? "Black" : fallbackColor;
    const result = headers.Result === "1/2-1/2" ? "Draw" : headers.Result === "1-0" ? (color === "White" ? "Win" : "Loss") : headers.Result === "0-1" ? (color === "Black" ? "Win" : "Loss") : "Other";
    const date = (headers.UTCDate || headers.Date || "").replaceAll(".", "-");
    // Site can name the host of an entire tournament. Keep the source link,
    // but only use a game-specific URL as an identity.
    const link = safeLink(headers.Link || "");
    const site = safeLink(headers.Site || "");
    const gameSite = /^https?:\/\/(?:(?:www\.)?chess\.com\/game\/(?:live|daily)\/\d+|lichess\.org\/[a-z\d]{8,12})(?:[/?#]|$)/i;
    const url = [link,site].find(value=>value&&new URL(value).pathname!=="/") || "";
    const identity = [headers.White,headers.Black,date,headers.UTCTime,moves];
    if(headers.FEN)identity.push(headers.FEN);
    const key = url && (url===link || gameSite.test(url)) ? url : JSON.stringify(identity);
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
    const id = "pgn:" + Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,"0")).join("");
    return {
      id, date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : dateKey(),
      opponent: (color === "White" ? headers.Black : headers.White)?.replace(/^\?$/,"") || "Unknown",
      opening: headers.Opening || headers.ECOUrl?.split("/").pop()?.replaceAll("-", " ") || "Unclassified",
      color, result, mode: headers.TimeControl || "other", url, pgn: section.trim(), source: "PGN",
    };
  }));
}

export const pieces: Record<string, string> = { p:"♟", r:"♜", n:"♞", b:"♝", q:"♛", k:"♚" };
type ReplayProps = {
  game: Game; initialPly?: number; pinned?: number; onPin: (index?: number) => void;
  assisted?: boolean; children: ReactNode;
};

export function Replay(props: ReplayProps) {
  const {game, children} = props;
  const record = useMemo(() => {
    try {
      const imported = new Chess();
      imported.loadPgn(game.pgn);
      return {moves:imported.history({verbose:true}), end:finalEvaluation(imported)};
    } catch { return null; }
  }, [game.pgn]);
  if (!record?.moves.length) return <div className="review-layout">
    <div className="replay-placeholder"><p>{game.pgn ? "This PGN could not be replayed. Check the moves in game details." : "Add PGN moves in game details to enable analysis."}</p></div>
    <div>{children}</div>
  </div>;
  return <Studio key={game.pgn} {...props} {...record}/>;
}

function Recommendation({move, flip}: {move:Move; flip:boolean}) {
  const coords = (square:Square) => {
    const x = square.charCodeAt(0) - 97, y = 8 - Number(square[1]);
    return flip ? [7.5-x,7.5-y] : [x+.5,y+.5];
  };
  const [x1,y1] = coords(move.from), [x2,y2] = coords(move.to);
  const angle = Math.atan2(y2-y1,x2-x1)*180/Math.PI;
  const length = Math.hypot(x2-x1,y2-y1) - .16;
  return <svg className="analysis-arrow" aria-hidden="true" viewBox="0 0 8 8">
    <g transform={`translate(${x1},${y1}) rotate(${angle})`}>
      <path d={`M.13 -.08 H${length-.34} V-.22 L${length} 0 L${length-.34} .22 V.08 H.13 Z`}/>
    </g>
  </svg>;
}

type BoardProps = {fen:string;flip:boolean;last?:Move;best?:Move;onPlay:(m:Move)=>void;ended:boolean};

function TryBoard({history, ...props}:BoardProps & {history:Move[]}) {
  const {fen,flip} = props;
  const board = useMemo(()=>new Chess(fen),[fen]);
  const squares = useMemo(()=>board.board().flat(),[board]);
  return <div className="chessboard analysis-board" role="group" aria-label="Analysis board. Select or drag a piece to try a move.">
    <BoardControls key={fen+flip} {...props} board={board}/>
    <BoardPieces history={history} squares={squares} flip={flip}/>
  </div>;
}

function BoardControls({fen,board,flip,last,best,onPlay,ended}:BoardProps & {board:Chess}) {
  const [from,choose] = useState<Square>();
  const [promotion,promote] = useState<Move[]>([]);
  const legal = useMemo(()=>from ? board.moves({square:from,verbose:true}) : [],[board,from]);
  function click(square:Square, origin=from) {
    if (ended || promotion.length) return;
    const options = origin && origin!==from ? board.moves({square:origin,verbose:true}) : legal;
    const candidates = options.filter(m=>m.to===square);
    if (candidates.length>1) promote(candidates);
    else if (candidates.length) onPlay(candidates[0]);
    else choose(square!==origin && board.get(square)?.color===board.turn() ? square : undefined);
  }
  const drag = useBoardDrag(fen+flip,choose,(a,b)=>click(b,a));
  const squares = board.board().flat();
  if (flip) squares.reverse();
  const check = board.inCheck();
  return <>
    {squares.map((piece,i)=>{
      const row = Math.floor(i/8), col = i%8;
      const square = ((flip ? "hgfedcba" : "abcdefgh")[col] + (flip ? row+1 : 8-row)) as Square;
      const highlight = last?.from===square || last?.to===square;
      const target = legal.find(m=>m.to===square);
      const active = !ended && !promotion.length && piece?.color===board.turn();
      const inCheck = check && piece?.type==="k" && piece.color===board.turn();
      return <button key={square} type="button" data-square={square}
        className={["square",(row+col)%2 ? "dark":"", highlight?"played":"", from===square?"picked":"", target ? (target.captured?"can-take":"can-play"):"",inCheck?"in-check":"",active?"can-drag":""].join(" ")}
        aria-label={square + (piece ? " " + (piece.color==="w" ? "white " : "black ") + pieceNames[piece.type] : "") + (target ? ", play " +target.san : "")}
        aria-pressed={square===from} onClick={e=>{if(drag.click(e)) click(square);}} tabIndex={active || target ? 0 : -1}
        onPointerDown={e=>drag.down(e,square,active)} onPointerMove={drag.move} onPointerUp={drag.up}
        onPointerCancel={drag.up} onLostPointerCapture={drag.up}>
        {col===0 && <small className="rank">{square[1]}</small>}
        {row===7 && <small className="file">{square[0]}</small>}
      </button>;
    })}
    {!from && best && <Recommendation key={fen} move={best} flip={flip}/>}
    {!!promotion.length && <div className="analysis-promotion">
      <strong>Promote to</strong>
      {promotion.map(m=><button key={m.san} type="button" className="button subtle" onClick={()=>onPlay(m)}>{pieceNames[m.promotion!]}</button>)}
      <button type="button" className="button subtle" onClick={()=>promote([])}>Cancel</button>
    </div>}
  </>;
}

function EvaluationChart({moves, data, index, jump}: {moves:Move[]; data:Report; index:number; jump:(i:number)=>void}) {
  const [hover,setHover] = useState<number>();
  const spot = hover ?? index;
  const text = (i:number) => (i === moves.length ? "End" : "Before " + labelOf(moves[i])) + " · " + displayScore(data[i]);
  const x = (i:number) => 100*i/moves.length;
  const y = (i:number) => 50-46*advantage(data[i].cp);
  let path = "", count = 0;
  for (; count<=moves.length && data[count];count++) {
    path += (count ? "L" : "M") + x(count) + " " + y(count) + " ";
  }
  return <div className="analysis-graph">
    <div className="analysis-row"><strong>Evaluation</strong><span>{text(spot)}</span></div>
    <div className="analysis-plot" onPointerMove={event=>{
      const rect = event.currentTarget.getBoundingClientRect();
      setHover(Math.max(0,Math.min(moves.length, Math.round((event.clientX - rect.left)/rect.width*moves.length))));
    }} onPointerLeave={()=>setHover(undefined)}>
      <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
        {count>1 && <>
          <path d={path + "L" + x(count-1) + " 0 H0 Z"} fill="#344844"/>
          <path d={path + "L" + x(count-1) + " 100 H0 Z"} fill="#fafbf9"/>
          <path d={path} fill="none" stroke="#40b490" strokeWidth="1.8" vectorEffect="non-scaling-stroke"/>
        </>}
        <path d="M0 50H100" stroke="#91a79e" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke"/>
      </svg>
      <span className="graph-cursor" style={{left:x(index)+"%"}}/>
      {hover!=null && <span className="graph-cursor hover" style={{left:x(hover)+"%"}}/>}
      <input type="range" min={0} max={moves.length} step={1} value={index} aria-label="Jump to a position on the evaluation graph" aria-valuetext={text(index)} onChange={e=>jump(+e.target.value)}/>
    </div>
    <div className="analysis-row graph-labels"><span>White +</span><span>Jump to any position</span><span>Black −</span></div>
  </div>;
}

function MoveNavigator({moves, data, index, side, jump}: {moves:Move[]; data:Report; index:number; side:string; jump:(i:number)=>void}) {
  const moveList = useRef<HTMLDivElement>(null);
  const grades = moves.map((m,i)=>assess(m,data[i],data[i+1]));
  const chances = moves.map((m,i)=>({m,i,grade:grades[i]})).filter(({m,grade})=>m.color===side && grade?.severity)
    .sort((a,b)=>b.grade!.weight-a.grade!.weight).slice(0,4);
  useEffect(()=>{
    const list = moveList.current;
    const selected = list?.querySelector<HTMLButtonElement>("[aria-current=true]");
    if (!list || !selected) return;
    if (selected.offsetTop < list.scrollTop || selected.offsetTop+selected.offsetHeight > list.scrollTop+list.clientHeight) {
      list.scrollTop = selected.offsetTop - list.clientHeight/2 + selected.offsetHeight/2;
    }
  },[index]);
  return <>
    <div className="analysis-chances">
      <strong>Your missed chances</strong>
      <div>{chances.map(({i,m,grade})=><button type="button" key={i} title={grade!.verdict} className={"grade-"+grade!.severity} aria-current={i===index} onClick={()=>jump(i)}>{labelOf(m)}</button>)}
        {!chances.length && <span>{moves.every((_,i)=>grades[i]) ? "No large swings found." : "Checking your moves…"}</span>}</div>
    </div>
    <div className="analysis-row"><strong>Game moves</strong><span>Select a move to review it</span></div>
    <div ref={moveList} className="analysis-moves">
      {moves.map((m,i)=>{
        const grade = grades[i];
        return <button type="button" key={i} aria-current={i===index} onClick={()=>jump(i)} title={grade?.verdict}>
          <span>{numberOf(m)}</span>{m.san}
          {!!grade?.severity && <i className={"grade-"+grade.severity}>{grade.severity===1?"?!":grade.severity===2?"?":"??"}</i>}
        </button>;
      })}
      <button type="button" aria-current={index===moves.length} onClick={()=>jump(moves.length)}>End</button>
    </div>
  </>;
}

function describeMove(m:Move) {
  if(m.san.startsWith("O-O")) return m.san.startsWith("O-O-O") ? "the king castles queenside" : "the king castles kingside";
  const to = m.isEnPassant() ? m.to[0]+m.from[1] : m.to;
  return "the "+pieceNames[m.piece]+" on "+m.from+(m.captured
    ? " takes the "+pieceNames[m.captured]+" on "+to+(m.isEnPassant()?" and lands on "+m.to:"")
    : " moves to "+m.to)+(m.promotion?" and promotes to a "+pieceNames[m.promotion]:"")+
    (m.san.endsWith("#")?" for checkmate":m.san.endsWith("+")?" with check":"");
}

function questionFor(current:Move, previous?:Move) {
  if (new Chess(current.before).isCheck()) return "Your king is in check. Can you capture the attacker, block the check or move the king?";
  if (previous?.captured) return "They took your "+pieceNames[previous.captured]+". Can you take back on "+previous.to+" safely, or do you have a stronger threat?";
  if (previous) {
    const board=new Chess(current.before);
    const hit=board.board().flat().find(p=>p && p.color===current.color && p.type!=="p" && board.attackers(p.square,previous.color).includes(previous.to));
    if(hit)return "Their "+pieceNames[previous.promotion || previous.piece]+" on "+previous.to+" attacks your "+pieceNames[hit.type]+" on "+hit.square+". Must you save it, or do you have a stronger threat?";
  }
  return "If you passed, what could your opponent take or threaten? Choose a move and say why it works.";
}

function ReadingGuide(){
  return <details className="review-key">
    <summary>How to read moves and scores</summary>
    <p><b>N</b> is a knight, <b>B</b> a bishop, <b>R</b> a rook, <b>Q</b> a queen and <b>K</b> a king. A lowercase file letter starts a pawn move.</p>
    <p><b>Nxe5+</b> means a knight captures on e5 and gives check. <b>#</b> means checkmate. <b>O-O</b> and <b>O-O-O</b> mean castling kingside and queenside.</p>
    <p><b>+1.00</b> gives White about one pawn’s advantage. <b>−1.00</b> favors Black, even when the board is flipped. This estimates the whole position. <b>M3</b> means the engine sees a forced mate in three moves.</p>
    <p><b>?!</b> marks a small slip, <b>?</b> a mistake and <b>??</b> a major error. Stockfish can revise these estimates as it searches deeper.</p>
  </details>;
}

function Studio({ game, moves, end, initialPly, pinned, onPin, assisted, children }: ReplayProps & {moves:Move[]; end?:Evaluation}) {
  const side = game.color === "Black" ? "b" : "w";
  const [index,setIndex] = useState(() => Number.isInteger(initialPly) ? Math.min(moves.length,Math.max(0,initialPly!)) : Math.max(0,moves.findIndex(m=>m.color===side)));
  const [flip,setFlip] = useState(side==="b");
  const [arrow,setArrow] = useState(true);
  const [practice,setPractice] = useState(()=>initialPly===index && moves[index]?.color===side);
  const [reveal,setReveal] = useState(false);
  const [notes,setNotes] = useState(false);
  const [branch,setBranch] = useState<Move[]>([]);
  const [continuation,setContinuation] = useState<Move[]>([]);
  const [data,setData] = useState<Report>({});
  const [retry,setRetry] = useState(0);
  const [failed,setFailed] = useState(false);
  const [deep,setDeep] = useState(false);
  const session = useRef<ReturnType<typeof startAnalysis> | null>(null);
  const history = useMemo(()=>moves.slice(0,index).concat(branch),[moves,index,branch]);
  const current = moves[index];
  const last = branch.at(-1) || moves[index-1];
  const fen = last?.after ?? moves[0].before;
  const turn = fen.split(" ")[1] === "w" ? "White" : "Black";
  const position = keyFor(index,branch);
  const evaluation = data[position];
  const after = data[index+1];
  const grade = current ? assess(current,data[index],after) : undefined;
  const line = useMemo(()=>variation(fen,evaluation),[fen,evaluation]);
  const message = useMemo(()=>current && !branch.length && evaluation && after ? feedback(current,evaluation,after,line) : "", [current,branch.length,evaluation,after,line]);
  const progress = moves.reduce((n,_,i)=>n+Number(!!data[i]), Number(!!data[moves.length]));
  const total = moves.length+1;
  const atEnd = index===moves.length;
  const trial = !!branch.length;
  const done = !!evaluation?.ending;
  const refined = evaluation?.nodes >= deepNodes && (trial || atEnd || after?.nodes >= deepNodes);
  const moveName = (n:number) => moves[n] ? labelOf(moves[n]) : "end position";
  const hasPin = pinned !== undefined && pinned >= 0 && pinned <= moves.length;
  const pinnedHere = hasPin && pinned === index;
  // Grade the learner’s first choice, even after they predict the reply.
  const attempt=branch[0], prediction=branch[1];
  const candidate=attempt && data[keyFor(index,[attempt])];
  const baseline=data[index];
  const verdict=attempt && assess(attempt,baseline,candidate);
  const answer=practice && attempt && (reveal || !!prediction || !!candidate?.ending);
  const best=useMemo(()=>practice && current ? variation(current.before,baseline) : [],[practice,current,baseline]);
  const response=useMemo(()=>practice && attempt ? variation(attempt.after,candidate)[0] : undefined,[practice,attempt,candidate]);
  const rationale=useMemo(()=>{
    if (!practice || !attempt || !baseline || !candidate || !best.length) return "";
    const text=feedback(attempt,baseline,candidate,best);
    if (text.startsWith("You found the")) return "Stockfish also chose "+attempt.san+". What does this move protect or attack?";
    return text;
  },[practice,attempt,baseline,candidate,best]);
  const share = 50 + (flip ? -46 : 46)*advantage(evaluation?.cp || 0);
  const jump = useCallback((n:number) => {
    setPractice(false);
    setReveal(false);
    setContinuation([]);
    setIndex(Math.max(0,Math.min(moves.length,n)));
    setDeep(false);
    setBranch([]);
  }, [moves.length]);
  function practiceAt(n:number) {
    jump(n);
    setNotes(false);
    setPractice(true);
  }
  function tryMoves(more:Move[]) {
    if (!more.length || more[0].before!==fen || continuation.length) return;
    const sequential = more.length>1 && moveMs()>0;
    setBranch(previous=>previous.concat(sequential ? more.slice(0,1) : more));
    setContinuation(sequential ? more.slice(1) : []);
    setDeep(false);
    setNotes(false);
  }
  function undo() {
    setContinuation([]);
    setBranch(previous=>previous.slice(0,-1));
    setDeep(false);
  }
  useEffect(()=>{
    try {
      const active = startAnalysis(moves,end,setData,()=>setFailed(true));
      session.current = active;
      return ()=>{active.close(); session.current=null;};
    } catch { queueMicrotask(()=>setFailed(true)); }
  },[moves,end,retry]);
  useEffect(()=>{
    if (!continuation.length) {
      session.current?.select(index,branch,deep);
      return;
    }
    const timer=window.setTimeout(()=>{
      setBranch(current=>current.concat(continuation[0]));
      setContinuation(continuation.slice(1));
    },moveMs()+95);
    return ()=>window.clearTimeout(timer);
  },[index,branch,deep,retry,continuation]);
  useEffect(()=>{
    function key(event:KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.target instanceof HTMLElement && event.target.closest("input,textarea,select,[contenteditable]")) return;
      if (!["ArrowRight","ArrowLeft"].includes(event.key)) return;
      event.preventDefault();
      jump(index+(event.key==="ArrowRight"?1:-1));
    }
    document.addEventListener("keydown",key);
    return ()=>document.removeEventListener("keydown",key);
  },[index,jump]);

  const prompt=practice && (!trial ? "Play your choice" : answer ? "Compare moves" : "Play their reply");
  return <div className="analysis-layout">
    <div className="analysis-stage">
      <div className="analysis-row board-heading">
        <strong><i className={"turn-"+turn}/>{done ? evaluation.ending : turn+" to move"}</strong>
        <span>{prompt || (continuation.length ? "Playing line…" : trial ? "Variation" : atEnd ? "End of game" : "Before "+moveName(index))}</span>
        {practice ? <b>Move {current.before.split(" ")[5]}</b> : <b title="Positive scores favor White. M means mate.">{failed && !evaluation ? "—" : displayScore(evaluation)}</b>}
      </div>
      <div className="analysis-frame">
        <div className={"analysis-meter"+(flip?" flipped":"")} style={{visibility:practice?"hidden":"visible"}} aria-hidden="true"><div style={{height:share+"%"}}/></div>
        <TryBoard history={history} fen={fen} flip={flip} last={last} best={!practice && arrow && !notes && !continuation.length ? line[0]:undefined} onPlay={m=>tryMoves([m])} ended={done || !!continuation.length || !!(practice && trial && (!candidate || answer))}/>
      </div>
      <div className="analysis-buttons">
        <button type="button" aria-label="Flip board" title="Flip board" onClick={()=>setFlip(!flip)}><FlipVertical2 size={17}/></button>
        <button type="button" aria-label="First position" title="First position" onClick={()=>jump(0)} disabled={!index && !trial}><ChevronsLeft size={18}/></button>
        <button type="button" aria-label="Previous move" title="Previous game move (←)" onClick={()=>jump(index-1)} disabled={!index}><ChevronLeft size={19}/></button>
        <span>{index} / {moves.length}</span>
        <button type="button" aria-label="Next move" title="Next game move (→)" onClick={()=>jump(index+1)} disabled={atEnd}><ChevronRight size={19}/></button>
        <button type="button" aria-label="Final position" title="Final position" onClick={()=>jump(moves.length)} disabled={atEnd && !trial}><ChevronsRight size={18}/></button>
        <button type="button" aria-label="Show best move arrow" title="Show best move arrow" aria-pressed={arrow && !practice} disabled={practice} onClick={()=>{setArrow(!arrow); setNotes(false);}}><MoveUpRight size={18}/></button>
      </div>
      {practice ? <div className="review-task" role="status">
        {answer ? "Your line · "+branch.map(labelOf).join(" ") : trial ? candidate ? "Play the strongest reply for "+turn+", or check your move below." : failed ? "Engine paused. Retry below." : "Checking the position…" : questionFor(current,last)}
      </div> : trial ? <div className="variation-actions">
        <button type="button" className="text-button" onClick={undo}><Undo2 size={15}/>Undo</button>
        <span>{branch.slice(-4).map(labelOf).join(" ")}</span>
        <button type="button" className="text-button" onClick={()=>jump(index)}><RotateCcw size={14}/>Back to game</button>
      </div> : <div className="analysis-row board-tip">
        <span>{done ? "Game complete" : "Select or drag a piece to try a move."}</span>
        <button className="text-button" type="button" onClick={()=>download("game.pgn",game.pgn,"application/x-chess-pgn")}><ArrowDownToLine size={14}/>PGN</button>
      </div>}
    </div>

    <div className="analysis-panel">
      <div className="analysis-tabs tutor-tabs">
        <button type="button" aria-pressed={practice} disabled={!current} onClick={()=>{if(!practice)practiceAt(index)}}>Try first</button>
        <button type="button" aria-pressed={!notes&&!practice} onClick={()=>{if(practice)jump(index);setNotes(false)}}><Activity size={16}/>Analysis</button>
        <button type="button" aria-pressed={notes} onClick={()=>{setNotes(true); if (trial || practice) jump(index);}}><NotebookPen size={16}/>Review notes{assisted && <i title="Includes coaching notes"/>}</button>
      </div>
      <section hidden={!notes} className="analysis-notes">
        <div className="review-pin">
          <button type="button" className="text-button" onClick={()=>onPin(pinnedHere?undefined:index)}><Pin size={15}/>{pinnedHere ? "Unpin " : "Pin "}{moveName(index)}</button>
          {hasPin && !pinnedHere ? <button type="button" className="text-button" onClick={()=>jump(pinned)}>Go to {moveName(pinned)}</button> : <span>{pinnedHere ? "Save to reopen here" : "Save this position with your review"}</span>}
        </div>
        {children}
      </section>
      {!notes && <section className="analysis-main">
        <div className="analysis-row engine-status">
          <span title="Analyzed locally in your browser"><Cpu size={15}/>Stockfish 19 Lite{evaluation?.depth ? " · Depth "+evaluation.depth : ""}</span>
          {failed ? <button type="button" className="text-button" onClick={()=>{setFailed(false);setRetry(r=>r+1);}}>Retry engine</button>
            : <span>{progress===total ? <><Check size={14}/>Analyzed</> : progress ? `${progress} / ${total} positions` : "Starting…"}</span>}
        </div>
        {!failed && progress<total && <progress aria-label="Game analysis" max={total} value={progress}/>}
        {failed && <p role="alert" className="form-error">Stockfish couldn’t finish. You can still replay moves and save notes.</p>}
        {practice ? <div className="analysis-insight review-practice">
          {!answer ? <>
            <strong>{trial ? "What would they play?" : "What would you play?"}</strong>
            <p>{trial ? "You chose "+attempt.san+". Switch sides for one move. Look for a check, a capture or an attack on two pieces." : "Move a piece on the board, then predict the other side’s response. The original moves and engine suggestions stay hidden until you compare."}</p>
            <div className="review-choices">
              {trial && <button type="button" className="button primary" disabled={!candidate} onClick={()=>setReveal(true)}>Check my move</button>}
              {trial && <button type="button" className="text-button" onClick={()=>practiceAt(index)}>Choose again</button>}
              {!trial && <button type="button" className="button subtle" onClick={()=>jump(index)}>Show analysis</button>}
            </div>
          </> : <>
            <div className="analysis-row" role="status"><strong>Your choice · {attempt.san}</strong>
              {verdict && <span className={"move-grade grade-"+verdict.severity}>{verdict.verdict}</span>}</div>
            {candidate?.ending && <p>{candidate.ending}{candidate.mate===0 ? "." : " · Draw"}</p>}
            {rationale ? <p>{rationale}</p> : !failed && <p>Comparing moves…</p>}
            {response && <p><b>{!prediction ? "Stockfish’s reply" : moveKey(response)===moveKey(prediction) ? "You predicted the top reply" : "You predicted "+prediction.san+". Top reply"} · {response.san}</b><br/>{describeMove(response)[0].toUpperCase()+describeMove(response).slice(1)}.</p>}
            <p><b>In the game</b> · {labelOf(current)}{moves[index+1]?" "+labelOf(moves[index+1]):""}. {moveKey(current)===moveKey(attempt) ? "You repeated the game move." : "You chose a different move."}</p>
            <div className="review-choices">
              {response && <button type="button" className="button primary" onClick={()=>{jump(index);setBranch([attempt,response])}}>Explore reply</button>}
              <button type="button" className="button subtle" onClick={()=>practiceAt(index)}>Try again</button>
              <button type="button" className="text-button" onClick={()=>jump(index)}>Show analysis</button>
            </div>
          </>}
        </div> : <>
        <div className="analysis-insight">
          <div className="analysis-row">
            <strong>{trial ? "Exploring "+labelOf(last!) : atEnd ? "Final position" : (current.color === side ? "You played " : "Opponent played ") + labelOf(current)}</strong>
            {!trial && grade && <span className={"move-grade grade-"+grade.severity}>{grade.verdict}</span>}
          </div>
          {done ? <p>{evaluation.ending}{evaluation.mate===0 ? (evaluation.cp>0 ? " · White wins" : " · Black wins") : " · Draw"}</p> :
            <>
              <div className="analysis-comparison">
                {!trial && current && <button type="button" onClick={()=>jump(index+1)} title="Show the game position after this move">
                  <span>Played</span><b>{current.san}</b><em>{displayScore(after)}</em>
                </button>}
                {trial && current && <button type="button" onClick={()=>jump(index)} title="Return to the original position">
                  <span>Game</span><b>{current.san}</b><em>{displayScore(after)}</em>
                </button>}
                <button className="analysis-best" type="button" onClick={()=>tryMoves(line.slice(0,1))} disabled={!line.length || !!continuation.length} title="Try the strongest move">
                  <span>{trial || atEnd ? "Best next" : "Best"}</span><b>{line[0]?.san || "…"}</b><em>{displayScore(evaluation)}</em>
                </button>
              </div>
              {trial ? <p>{branch.length===1 && data[index]?.line[0]===moveKey(branch[0]) ? "You found the engine’s top choice. " : ""}{turn} to move. Try a reply or return to the game.</p>
                : atEnd ? <p>The recorded moves end here. Try a continuation for {turn}.</p>
                : <p>{message || (failed ? "Select a move to replay the game." : "Comparing the two continuations…")}</p>}
              {!!line.length && <div className="analysis-line"><span>Best line</span>{line.slice(0,5).map((m,i)=>
                <button type="button" key={i} disabled={!!continuation.length} title={"Explore through "+labelOf(m)} onClick={()=>tryMoves(line.slice(0,i+1))}>{!i || m.color==="w" ? labelOf(m) : m.san}</button>)}</div>}
            </>}
          <div className="analysis-row engine-tools">
            <a href="/engine/SOURCE.txt" target="_blank" rel="noreferrer" title="Local analysis · Stockfish source and license"><Info size={13}/>Engine source</a>
            {!failed && !done && <button type="button" className="text-button" onClick={()=>setDeep(true)} disabled={refined || deep || !!continuation.length}><ChevronsUp size={14}/>{refined ? "Deep analysis complete" : deep ? "Analyzing deeper…" : "Analyze deeper"}</button>}
          </div>
        </div>
        <EvaluationChart moves={moves} index={index} data={data} jump={jump}/>
        <MoveNavigator moves={moves} index={index} data={data} jump={jump} side={side}/>
        </>}
        <ReadingGuide/>
      </section>}
    </div>
  </div>;
}
