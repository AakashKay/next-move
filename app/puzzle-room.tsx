"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Chess, type Move, type Square } from "chess.js";
import { ArrowUpDown, Check, CheckCircle2, ChevronRight, Circle, Eye, Lightbulb, ListFilter, RotateCcw, Target } from "lucide-react";
import { type PuzzleResult, formatDate } from "../lib/model";
import { type GamePuzzle, type PuzzleOutcome, type PuzzleStep, generatedMateInTwo, puzzleDecision, needsPractice, nextPuzzle, recallDate, reviewDue } from "../lib/puzzles";
import { EmptyState, GameLink } from "./ui";
import { BoardPieces, moveMs, useBoardDrag } from "./board-motion";
import { Piece } from "./piece";

const pieceNames = {p:"pawn",r:"rook",n:"knight",b:"bishop",q:"queen",k:"king"};
const directions: Record<string, [number,number]> = {
  ArrowUp:[-1,0], ArrowDown:[1,0], ArrowLeft:[0,-1], ArrowRight:[0,1],
};
type Recorder = (id: string, outcome: PuzzleOutcome) => Promise<void>;
type Review = (gameId: string) => void;
type Attempt = { text: string; move?: Move; reply?: Move };

function labelMove(move: Move) {
  return move.before.split(" ")[5] + (move.color==="w" ? "." : "…") + move.san;
}

function lengthOf(steps: PuzzleStep[]): number {
  return steps[0]?.next ? 1 + lengthOf(steps[0].next) : 1;
}

// Show a verified defense for mating problems and legal examples for other drills.
function explain(position: Chess, move: Move, puzzle: GamePuzzle, steps: PuzzleStep[], refutation?:Move): Attempt {
  const replies = position.moves({verbose:true});
  const side = position.turn() === "w" ? "White" : "Black";
  const fail = (text:string,reply?:Move) => ({text,move,reply});
  if (position.isStalemate()) return fail(move.san+" leaves no legal reply, but the king is safe. That’s stalemate.");
  if (position.isDraw()) return fail(move.san+" ends the game in a draw. Look for another way to reach the goal.");
  if (position.isCheckmate()) return fail(move.san+" is mate. This drill asks for a specific pattern. Try it from the same position.");
  const mate = replies.find(r => r.san.endsWith("#"));
  if (mate) return fail(move.san+" lets "+side+" play "+mate.san+" immediately. Stop that threat first.",mate);
  if (refutation) return fail("After "+move.san+", "+side+" can play "+refutation.san+". You then have no checkmate in one. Which move closes that escape?",refutation);
  const defense = replies.find(r => r.san === steps[0].defenses?.[move.lan]);
  if (defense && !puzzle.id.startsWith("auto-")) return fail("After "+move.san+", "+defense.san+" prevents mate in the remaining "+(lengthOf(steps)===2 ? "move." : "two moves."),defense);
  if (puzzle.goal !== "line" || puzzle.theme === "Mate in two") {
    if (!position.inCheck()) return fail(move.san+" leaves the king out of check. Find a check that also cuts off every escape.");
    const answer = replies.find(r=>r.to===move.to && r.captured) ?? replies.find(r=>r.piece==="k") ?? replies[0];
    const why = answer.to===move.to && answer.captured ? "takes the piece you moved" : answer.piece==="k" ? "lets the king escape" : "answers the check";
    return fail(move.san+" gives check, but "+answer.san+" "+why+".",answer);
  }
  const target = new Chess(move.before).move(steps[0].move);
  if (puzzle.id.startsWith("auto-")) {
    // For an unscored attempt we can show a legal continuation without
    // claiming the move loses or that the saved engine line is unique.
    const values = {p:1,n:3,b:3,r:5,q:9,k:0};
    const captures = replies.filter(r=>r.captured).sort((a,b)=>values[b.captured!] - values[a.captured!]);
    const hanging = captures.find(r=>!new Chess(r.after).moves({verbose:true}).some(m=>m.to===r.to && m.captured));
    const answer = defense ?? hanging ?? captures.find(r=>r.to===move.to) ?? replies.find(r=>r.san.endsWith("+")) ?? (position.inCheck() ? replies[0] : undefined);
    const idea = target.isKingsideCastle() || target.isQueensideCastle() ? "Check whether castling keeps your king safer." :
      target.promotion ? "Look for a way to promote your pawn." :
      target.san.endsWith("+") ? "Compare the checks you can give with your "+pieceNames[target.piece]+"." :
      target.captured ? "Look for a capture of the "+pieceNames[target.captured]+" on "+(target.isEnPassant()? target.to[0]+target.from[1] : target.to)+"." :
      "Explore a different move with the "+pieceNames[target.piece]+" on "+target.from+".";
    const lead = move.san===puzzle.played ? move.san+" was played in the game." : "You tried "+move.san+".";
    if (!answer) return fail(lead+" "+idea);
    const consequence = answer.captured ? " can take your "+pieceNames[answer.captured]+" with "+answer.san :
      answer.san.endsWith("+") ? " can give check with "+answer.san :
      position.inCheck() ? " can escape check with "+answer.san : " can reply with "+answer.san;
    return fail(lead+" "+side+consequence+". "+idea,answer);
  }
  const caught = replies.find(r=>r.to===move.to && r.captured);
  if (caught) return fail("After "+move.san+", "+side+" can take your "+pieceNames[move.piece]+" with "+caught.san+". "+(target.captured ? "Look for a capture on "+target.to+"." : "Try the pattern in the prompt."),caught);
  if (target.captured) {
    const name = pieceNames[target.captured];
    const escape = replies.find(r=>r.from===target.to && !new Chess(r.after).isAttacked(r.to,move.color) && r.to!==move.to);
    if (escape) return fail(move.san+" gives the "+name+" on "+target.to+" time to move, for example "+escape.san+". Can you take it immediately?",escape);
    return fail(move.san+(position.inCheck() ? " gives check but" : "")+" leaves the "+name+" on "+target.to+". Look for a direct capture.");
  }
  if (puzzle.id==="win-a-tempo") return fail(move.san+" doesn’t attack f6 with a pawn. A white pawn needs to reach e5 or g5 to do that.");
  if (puzzle.id==="queen-skewer") return fail(move.san+" misses the line of the skewer. Check from the eighth rank, directly above the king.");
  const answer = replies.find(r=>r.piece==="k");
  return position.inCheck() && answer
    ? fail(move.san+" checks, but after "+answer.san+" your knight still needs to attack the rook.",answer)
    : fail(move.san+" doesn’t give the knight check. Look for a square that attacks the king and rook together.");
}

// Use legal moves from this exact position. A possible reply is not a claim
// about the best continuation and has no effect on the saved puzzle score.
function ReplyCheck({move,preview,view}:{move:Move;preview:(reply:Move)=>void;view?:Move|"start"}) {
  const [guess,setGuess]=useState<boolean>();
  if(view)return null;
  const board=new Chess(move.after);
  const side=board.turn()==="w"?"White":"Black";
  if(board.isCheckmate()){
    const king=board.findPiece({type:"k",color:board.turn()})[0];
    const adjacent=board.board().flat().filter(p=>p?.color===board.turn() && p.type!=="k" &&
      Math.abs(p.square.charCodeAt(0)-king.charCodeAt(0))<=1 && Math.abs(+p.square[1]-Number(king[1]))<=1).map(p=>p!.square);
    const checkers=board.attackers(king,move.color).map(s=>pieceNames[board.get(s)!.type]+" on "+s);
    return <details className="drill-reply" open><summary>Why is this mate?</summary>
      <p>The {checkers.join(" and the ")} {checkers.length===1?"checks":"check"} the king on {king}.
      {adjacent.length?" Its own pieces block "+adjacent.join(", ")+".":""} Every other escape is covered. No capture or block can stop the check.</p>
    </details>;
  }
  if(board.isGameOver())return null;
  const replies=board.moves({verbose:true});
  const capture=replies.find(m=>m.captured && (m.isEnPassant()?m.to[0]+m.from[1]:m.to)===move.to);
  const piece=pieceNames[move.promotion??move.piece];
  const kingMove=move.piece==="k";
  const answer=kingMove ? replies.find(m=>/[+#]$/.test(m.san)) : capture;
  const yes=!!answer;
  return <div className="drill-reply">
    <b>Read the reply</b>
    <p>{kingMove?"Can "+side+" give check immediately?":"Can "+side+" legally take your "+piece+" on "+move.to+" right away?"}</p>
    {guess===undefined ? <div className="drill-line">
      <button type="button" onClick={()=>setGuess(true)}>Yes</button>
      <button type="button" onClick={()=>setGuess(false)}>No</button>
    </div> : <div role="status">
      <p><b>{guess===yes?"Exactly.":"Look again."}</b> {answer ?
        side+" can play "+answer.san+" with the "+pieceNames[answer.piece]+" from "+answer.from+(answer.isEnPassant()?" (en passant)":"")+". "+(kingMove?"Which reply gets your king out of check?":"What would you play next?") :
        kingMove?"None of the legal replies gives check." :
        board.inCheck()?"No capture of that piece gets the king out of check.":board.isAttacked(move.to,board.turn())?"It is attacked, but a capture would leave the king in check.":"No opposing piece attacks that square."}</p>
      {answer && <button type="button" className="text-button" onClick={()=>preview(answer)}><Eye size={15}/>See {labelMove(answer)}</button>}
    </div>}
  </div>;
}

export function PuzzleRoom({id,pack,results,open,record,review}: {
  id:string; pack:GamePuzzle[]; results:Record<string,PuzzleResult>; open:(id:string)=>void; record:Recorder; review?:Review;
}) {
  const [filter,setFilter] = useState("All");
  const [source,setSource] = useState("all");
  if (!pack.length) return <section className="panel"><EmptyState title="No positions yet" text="Analyze a game to find positions to practice here."/></section>;
  const puzzle = pack.find(p=>p.id===id) ?? nextPuzzle(results,undefined,pack);
  const generated = pack.filter(p=>p.id.startsWith("auto-"));
  const curated = pack.filter(p=>!p.id.startsWith("auto-"));
  const library = source==="generated" ? generated : source==="curated" ? curated : pack;
  const solved = library.filter(p=>results[p.id]?.solvedOn);
  const packs:Record<string, GamePuzzle[]> = {
    All:library, Review:library.filter(p=>reviewDue(results[p.id])), Unseen:library.filter(p=>!results[p.id]), Solved:solved,
  };
  const available = packs[filter];
  const next = available.some(p => p.id !== puzzle.id) ? nextPuzzle(results,puzzle.id,available) : undefined;
  function continueWithAll() {
    setSource("all");
    setFilter("All");
    open(nextPuzzle(results,puzzle.id,pack).id);
  }
  return <div className="training-room">
    <PuzzleBoard key={puzzle.id} pack={pack} puzzle={puzzle} previous={results[puzzle.id]} record={record} review={review}
      next={next ? ()=>open(next.id) : undefined} continueWithAll={continueWithAll}/>
    <section className="panel drill-pack" aria-label="Puzzle library">
      <header>
        <div><h2>Your game positions</h2>
          <p>{solved.length} of {library.length} solved · {solved.filter(p=>results[p.id].firstTry).length} on the first try</p>
          <progress aria-label="Puzzle pack progress" value={solved.length} max={library.length || 1}/>
        </div>
        <div className="drill-filter-row">
          {(source!=="all" || !!curated.length && !!generated.length) && <select aria-label="Puzzle source" value={source} onChange={e=>setSource(e.target.value)}>
            <option value="all">All sources ({pack.length})</option>
            <option value="generated">Generated ({generated.length})</option>
            <option value="curated">Curated ({curated.length})</option>
          </select>}
          <div className="drill-filters" role="group" aria-label="Filter puzzles">
            {Object.entries(packs).map(([name,rows])=><button type="button" key={name} onClick={()=>setFilter(name)}
              aria-pressed={filter===name}>{name} <span>{rows.length}</span></button>)}
          </div>
        </div>
      </header>
      {filter==="Review" && <p className="drill-note">Missed a move or used a hint? Try again without help. Clean solves return after a day, then at longer intervals so you can test your memory.</p>}
      {!packs[filter].length && <p className="drill-empty"><ListFilter size={16}/>{!library.length ?
        source==="generated" ? "New positions will appear as your games are analyzed." : "No curated positions are available." :
        filter==="Unseen" ? "You’ve tried every position." : filter==="Solved" ? "Your completed positions will appear here." : "You’re caught up. Misses and scheduled reviews will appear here."}</p>}
      <ol className="drill-grid">
        {packs[filter].map(entry=>{
          const r = results[entry.id];
          const pending = reviewDue(r);
          const Icon = pending ? RotateCcw : r?.solvedOn ? CheckCircle2 : Circle;
          return <li key={entry.id}><button type="button" className="puzzle-choice" aria-current={entry===puzzle ? "true" : undefined} onClick={()=>open(entry.id)}>
            <Icon className={pending ? "drill-retry" : r?.solvedOn ? "drill-tick" : "drill-new"} size={17}
              aria-label={pending ? "Review" : r?.solvedOn ? "Solved" : "Unseen"}/>
            <span><strong>{pending ? needsPractice(r) ? "Try without hints" : "Recall due" : entry.title}</strong><small>{pending ? formatDate(entry.date) : entry.theme} · {entry.opponent}</small></span>
            <ChevronRight size={15} aria-hidden="true"/>
          </button></li>;
        })}
      </ol>
    </section>
  </div>;
}

function PuzzleBoard({puzzle,pack,previous,record,next,continueWithAll,review}: {
  puzzle:GamePuzzle; pack:GamePuzzle[]; previous?:PuzzleResult; record:Recorder; next?:()=>void; continueWithAll:()=>void; review?:Review;
}) {
  const [recall,setRecall]=useState(()=>reviewDue(previous));
  const due=recallDate(previous);
  const [steps,setSteps] = useState(puzzle.steps);
  const [selected,setSelected] = useState<Square>();
  const [focusIndex,setFocusIndex] = useState(0);
  const [flipped,setFlipped] = useState(()=>new Chess(puzzle.fen).turn()==="b");
  const [solved,setSolved] = useState(false);
  const [moves,setMoves] = useState<Move[]>([]);
  const [message,setMessage] = useState("");
  const [pending,setPending] = useState<{move:Move; reply?:Move; step?:PuzzleStep; delay:number}>();
  useEffect(()=>{
    if (!pending) return;
    const timer = window.setTimeout(()=>{
      if (pending.reply && pending.step?.next) {
        setSteps(pending.step.next);
        setMessage(pending.step.followUp || "Find your next move.");
        setMoves(current=>[...current,pending.move,pending.reply!]);
      }
      setPending(undefined);
    },pending.delay);
    return ()=>window.clearTimeout(timer);
  },[pending]);
  const [miss,setMiss] = useState<Attempt>();
  const [view,setView] = useState<Move|"start">();
  const [hint,setHint] = useState(0);
  const [attempt,setAttempt] = useState<"clean"|"retried"|"guided">("clean");
  const assisted = attempt !== "clean";
  const [promotion,setPromotion] = useState<{from:Square;to:Square}>();
  const [saveError,setSaveError] = useState<PuzzleOutcome>();
  const [saving,setSaving] = useState(false);
  const saveQueue = useRef(Promise.resolve());
  const squareButtons = useRef<(HTMLButtonElement|null)[]>([]);
  const hideGoal=recall && !assisted && !solved && !moves.length;
  const viewing = view && view!=="start" ? moves.indexOf(view) : -1;
  const history = pending ? [...moves,pending.move] : view==="start" ? [] :
    !view ? moves : viewing>=0 ? moves.slice(0,viewing+1) :
    solved && view.before===moves.at(-1)?.after ? [...moves,view] :
    view===miss?.reply && miss.move ? [...moves,miss.move,view] :
    view===miss?.move ? [...moves,view] : [view];
  const last = history.at(-1);
  const position = new Chess(last?.after ?? puzzle.fen);
  const turnLabel = puzzle.fen.split(" ")[1] === "w" ? "White" : "Black";
  const legalMoves = selected && !solved && !view && !pending ? position.moves({square:selected,verbose:true}) : [];
  const ranks = position.board();
  if (flipped) ranks.reverse().forEach(rank=>rank.reverse());
  const mateInTwo = generatedMateInTwo(puzzle);
  const total = mateInTwo ? 2 : lengthOf(puzzle.steps);
  const stepNumber = solved ? total : 1+moves.length/2;
  const prompt = mateInTwo ? "Force checkmate in two moves. Play the first move, then finish after the reply." : puzzle.prompt;
  let question = message || prompt;
  if (solved) question = position.isCheckmate() ? "Which pieces cover the king’s escape squares?" : "What changed after your move?";
  if (hideGoal || view==="start") question = "What would you play here? Predict the reply before you move.";
  else if (view) {
    const side = position.turn()==="w" ? "White" : "Black";
    if (position.isCheckmate()) question = view.san+" is checkmate. Which squares are covered?";
    else if (position.isDraw()) question = "This position is a draw. Where could you have played differently?";
    else question = "After "+view.san+", what can "+side+" play next?";
  }
  const target = hint && !view && !solved && !pending ? new Chess(position.fen()).move(steps[0].move) : undefined;
  const clue = target && (hint===3 ? "Play "+target.san+" from "+target.from+" to "+target.to+"." :
    hint===2 ? "Look at the "+pieceNames[target.piece]+" on "+target.from+"." :
    !moves.length ? puzzle.hint :
    target.san.endsWith("#") ? "Check with the "+pieceNames[target.piece]+" and cover the king’s exits." :
    target.captured ? "Which piece can you take on "+target.to+"?" :
    "Try moving your "+pieceNames[target.piece]+" to the "+target.to[0]+"-file.");

  function save(outcome: PuzzleOutcome) {
    setSaveError(undefined);
    setSaving(true);
    const queued = saveQueue.current.catch(()=>{}).then(()=>record(puzzle.id,outcome));
    saveQueue.current = queued;
    void queued.catch(()=>{
      if (saveQueue.current===queued) setSaveError(outcome);
    }).finally(()=>{
      if (saveQueue.current===queued) setSaving(false);
    });
  }
  function markAssisted(reason:"guided"|"retried") {
    if (attempt!=="guided") setAttempt(reason);
    if (!assisted) save("assisted");
  }
  function restart() {
    setRecall(solved || recall || !!previous?.solvedOn || assisted);
    setPending(undefined);
    setSteps(puzzle.steps);
    setSelected(undefined);
    setMoves([]);
    setMessage("");
    setMiss(undefined);
    setView(undefined);
    setHint(0);
    setAttempt("clean");
    setSolved(false);
    setPromotion(undefined);
  }

  function play(from:Square,to:Square,promote?:string) {
    const move = position.move({from,to,promotion:promote});
    const {step:expected,refutation} = puzzleDecision(puzzle,steps,move,moves.length===0);
    const duration = moveMs();
    setSelected(undefined);
    setPromotion(undefined);
    if (!expected) {
      markAssisted("retried");
      setMiss(explain(position,move,puzzle,steps,refutation));
      if (duration) setPending({move,delay:duration+105});
      return;
    }
    setMiss(undefined);
    const reply = expected.reply ? position.move(expected.reply) : undefined;
    if (reply && duration) {
      setPending({move,reply,step:expected,delay:duration+105});
    } else if (reply) {
      setSteps(expected.next || []);
      setMessage(expected.followUp || "Find your next move.");
      setMoves(current=>[...current,move,reply]);
    } else {
      setMoves(current=>[...current,move]);
      setSolved(true);
      save(assisted ? "solved" : "solved-clean");
    }
    setHint(0);
  }

  function closePromotion(piece?:string) {
    if (!promotion) return;
    squareButtons.current[focusIndex]?.focus({preventScroll:true});
    if (piece) play(promotion.from,promotion.to,piece);
    else setPromotion(undefined);
  }

  function choose(square:Square,from=selected) {
    if (solved || promotion || view || pending) return;
    if (from===square) return setSelected(undefined);
    const matching = from ? position.moves({square:from,verbose:true}).filter(m=>m.to===square) : [];
    if (matching.length>1 && from) return setPromotion({from,to:square});
    if (matching.length===1 && from) return play(from,square,matching[0].promotion);
    const piece = position.get(square);
    if (piece?.color===position.turn()) {
      setSelected(square);
      if (!position.moves({square}).length) {
        setMiss({text:position.inCheck() ? "This piece can’t stop the check. Look for a capture, a block or a king move." : "The "+pieceNames[piece.type]+" on "+square+" has no legal move."});
      } else if (!miss?.move) setMiss(undefined);
    } else if (from) {
      setMiss({text:"The "+pieceNames[position.get(from)!.type]+" on "+from+" cannot move to "+square+". Try a highlighted square."});
    }
  }

  const drag = useBoardDrag(position.fen()+flipped,setSelected,(a,b)=>choose(b,a));

  function navigateBoard(event:KeyboardEvent<HTMLButtonElement>,index:number) {
    if (event.key==="Escape") {
      setSelected(undefined);
      setView(undefined);
      setPromotion(undefined);
      return;
    }
    const delta = directions[event.key];
    if (!delta) return;
    event.preventDefault();
    const row = Math.max(0,Math.min(7,Math.floor(index/8)+delta[0]));
    const col = Math.max(0,Math.min(7,index%8+delta[1]));
    squareButtons.current[row*8+col]?.focus();
  }

  return <section className="panel drill-stage" aria-label={hideGoal?"Recall practice":puzzle.title}>
    <header className="drill-heading">
      <div className="drill-kicker"><span><Target size={15}/>{hideGoal?"Recall practice":puzzle.theme}</span><span>{String(pack.indexOf(puzzle)+1).padStart(2,"0")} / {pack.length}</span></div>
      <h2>{hideGoal?"Spot the idea again":puzzle.title}</h2>
      <p>vs {puzzle.opponent} · {formatDate(puzzle.date)} · {puzzle.id.startsWith("auto-") ? "Generated" : "Curated"}{puzzle.switched ? " · Switched sides" : ""}</p>
      <div className="drill-question">{question}</div>
    </header>
    <div className="drill-board-area">
      <div className="drill-board-tools">
        <strong aria-live="polite">{pending ? pending.reply ? "Opponent’s reply…" : "Trying "+pending.move.san+"…" : view ? <><Eye size={16}/>{view==="start"?"Starting position":"Viewing "+labelMove(view)}</> : solved ? <><Check size={16}/>Solved</> :
          <><i className={turnLabel.toLowerCase()}/>{turnLabel} to move{position.inCheck()?" · In check":""}</>}</strong>
        <div>
          <button type="button" className="icon-button" aria-label="Flip board" title="Flip board" onClick={()=>setFlipped(f=>!f)} disabled={!!pending}><ArrowUpDown size={17}/></button>
          <button type="button" className="icon-button" aria-label={solved?"Replay":"Reset"} title={solved?"Replay":"Reset"} onClick={restart}><RotateCcw size={17}/></button>
        </div>
      </div>
      <div className="drill-surface">
        <div className="chessboard puzzle-board" role="group" aria-label="Puzzle chessboard. Arrows move focus. Enter selects a piece or plays a move.">
          {ranks.map((rank,row)=>rank.map((piece,col)=>{
            const square = ((flipped ? "hgfedcba" : "abcdefgh")[col] + (flipped ? row+1 : 8-row)) as Square;
            const index = row*8+col;
            const legal = legalMoves.find(m=>m.to===square);
            const label = piece ? (piece.color==="w"?"White ":"Black ")+pieceNames[piece.type]+" on "+square : square+", empty";
            const marked = (hint>=2 && target?.from===square) || (hint===3 && target?.to===square);
            const active = !(view || solved || promotion || pending) && piece?.color===position.turn();
            return <button type="button" className={"square"+((row+col)%2?" dark":"")+
              (last && (last.from===square || last.to===square)?" played":"")+(selected===square?" square-selected":"")+
              (legal?" square-target":"")+(legal?.captured?" square-capture":"")+(marked?" drill-mark":"")+
              (active?" drill-grab":"")}
              key={square} data-square={square} aria-pressed={selected===square}
              aria-label={label+(legal ? legal.promotion ? ", choose promotion" : ", legal destination" : "")+(marked ? target?.from===square ? ", suggested piece" : ", suggested destination" : "")}
              aria-disabled={!!(view||solved||promotion||pending)} tabIndex={!promotion && focusIndex===index ? 0 : -1}
              ref={node=>{squareButtons.current[index]=node;}}
              onFocus={()=>setFocusIndex(index)} onClick={e=>{if(drag.click(e)) choose(square);}}
              onKeyDown={event=>navigateBoard(event,index)} onPointerDown={event=>drag.down(event,square,active)}
              onPointerMove={drag.move} onPointerUp={drag.up} onPointerCancel={drag.up} onLostPointerCapture={drag.up}>
              {col===0 && <small className="rank" aria-hidden="true">{square[1]}</small>}
              {row===7 && <small className="file" aria-hidden="true">{square[0]}</small>}
            </button>;
          }))}
          <BoardPieces history={history} squares={ranks.flat()} flip={flipped}/>
        </div>
        {promotion && <div className="drill-overlay" role="group" aria-label="Choose promotion"
          onKeyDown={event=>{if(event.key==="Escape"){event.stopPropagation();closePromotion()}}}>
          <div><strong>Promote to</strong><div>{(["q","r","b","n"] as const).map(piece=>
            <button type="button" key={piece} autoFocus={piece==="q"} aria-label={"Promote to "+pieceNames[piece]} onClick={()=>closePromotion(piece)}>
              <Piece type={piece} color={position.turn()}/>
            </button>)}</div>
            <button type="button" className="text-button" onClick={()=>closePromotion()}>Cancel</button></div>
        </div>}
        {view && <button type="button" className="button primary drill-return" onClick={()=>setView(undefined)}>Back to {solved?"solution":"puzzle"}</button>}
      </div>
    </div>
    <div className="drill-coach">
      <div className="drill-track">
        <strong>{solved ? "Your solution" : hideGoal ? "Your move" : "Move "+stepNumber+" of "+total}</strong>
        {!hideGoal && <div>{Array.from({length:total},(_,i)=><i key={i} className={solved || i<stepNumber-1 ? "done" : i===stepNumber-1 ? "now" : ""}/>)}</div>}
      </div>
      {moves.length>0 && <div className="drill-line" role="group" aria-label="Moves in the training line">
        <button type="button" disabled={!!pending || !!promotion} aria-pressed={view==="start"}
          onClick={()=>{setSelected(undefined);setView("start")}}>Start</button>
        {moves.map((m,i)=>
          <button type="button" disabled={!!pending || !!promotion} key={i} aria-pressed={last===m}
            onClick={()=>{setSelected(undefined);setView(i===moves.length-1 ? undefined : m);}}>{labelMove(m)}</button>)}
      </div>}
      <div className="drill-feedback" aria-live="polite">
        {!solved && !miss && !clue && !moves.length && <p className="drill-help">{hideGoal?"Try from memory. Showing the goal counts as help.":"Predict their best reply and explain why your move works. Drag a piece or tap it, then tap its destination."}</p>}
        {miss && <div className="drill-wrong">
          <p>{miss.text}</p>
          {miss.move && <div className="drill-line">{[miss.move,miss.reply].map(m=>m && <button type="button" key={m.lan} disabled={!!pending || !!promotion}
            aria-pressed={view===m} onClick={()=>{setSelected(undefined);setView(view===m ? undefined : m);}}><Eye size={13}/>{labelMove(m)}</button>)}</div>}
        </div>}
        {clue && <div className="drill-clue"><Lightbulb size={16}/>{clue}</div>}
        {solved && <div className="drill-success">
          <strong><CheckCircle2 size={17}/>{attempt==="guided" ? "Solved with help" : attempt==="retried" ? "Solved after a retry" : "Solved without help"}</strong>
          {mateInTwo && moves.length===3 && <p>{moves[0].san} forced mate against every legal reply. You finished with {moves[2].san} after {moves[1].san}.</p>}
          <p>{puzzle.lesson}</p>
          <button type="button" className="text-button" onClick={()=>setView(view ? undefined : new Chess(puzzle.fen).move(puzzle.played))}>
            <Eye size={14}/>{view ? "Back to solution" : "In the game · "+puzzle.played}
          </button>
        </div>}
        {solved && <ReplyCheck move={moves.at(-1)!} preview={setView} view={view}/>}
        {saveError && <p role="alert" className="drill-wrong">Progress could not be saved. <button type="button" className="text-button" onClick={()=>save(saveError)}>Retry save</button> <button type="button" className="text-button" onClick={()=>setSaveError(undefined)}>Continue without saving</button></p>}
        {solved && saving && <p className="drill-help">Saving progress…</p>}
      </div>
      <div className="drill-actions">
        {solved ? <>
          {pack.length>1 && <button type="button" className="button primary" disabled={saving || !!saveError} onClick={next ?? continueWithAll}>{next ? "Next puzzle" : "Continue with all puzzles"}</button>}
          <button type="button" className="button subtle" onClick={restart}><RotateCcw size={15}/>{assisted ? "Try unaided" : "Replay"}</button>
        </> : view ? <button type="button" className="button primary" onClick={()=>setView(undefined)}>Back to puzzle</button> : <>
          <button type="button" className="button primary" onClick={()=>{markAssisted("guided");if(!hideGoal)setHint(h=>h+1);setMiss(undefined);}} disabled={hint>=3 || !!promotion || !!pending}>
            <Lightbulb size={16}/>{hideGoal?"Show goal":["Show hint","Show piece","Reveal move","Move shown"][hint]}
          </button>
          {next && <button type="button" className="button subtle" disabled={!!pending || saving || !!saveError} onClick={next}>Skip <ChevronRight size={16}/></button>}
        </>}
      </div>
      <footer>
        {review ? <button type="button" className="text-button" onClick={()=>review(puzzle.gameId)}>Review game</button> : <GameLink url={puzzle.url}/>}
        {previous?.solvedOn ? <span>{previous.solves ?? 1}× solved · {needsPractice(previous) ? "Retry without hints" : reviewDue(previous) ? "Recall due" : due ? "Review "+formatDate(due) : "Practiced"}</span> :
          previous ? <span>In review</span> : <span>Hints count as help</span>}
      </footer>
    </div>
  </section>;
}
