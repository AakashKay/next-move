"use client";

import { useMemo, useState } from "react";
import { Chess, type Move } from "chess.js";
import { Check, CircleHelp, Lightbulb, RotateCcw, Target } from "lucide-react";
import { decisionLabel, playerTurns, type Match, type Turn } from "../lib/twin-match";
import { captureCheck, decisionKind, describe, explainScore, goal, lines, mateLesson, teachingPoint, whyCounted } from "../lib/tutor";
import { pieceNames } from "../lib/engine";

export function Rules(){
  return <details className="tt-rules"><summary><CircleHelp size={16}/>How does the score work?</summary>
    <p>In a drill, the first decision and replies to challenges in your chosen skill are key moments. A full game only tests those replies. Practice moves never affect the score.</p>
    <p>A key move passes if Stockfish rates it best, good or a small inaccuracy. A mistake or blunder counts as a miss, as does missing a forced mate or letting your opponent force one. A pass doesn’t guarantee a win.</p>
    <p>Only scored key moves enter the total. Both hint levels, the only legal move, and positions Stockfish already rates at least four pawns worse for you are excluded. Predicting a reply is free. A score of 2 out of 3 means two passes and one miss, even if you made five moves.</p>
    <p><b>Reading the moves</b> · N is a knight, B a bishop, R a rook, Q a queen and K a king. A pawn has no letter. In Nxd4+, the knight captures (x) on d4 and gives check (+). # means checkmate.</p>
  </details>
}

export const predictions=["Check","Capture","Other"] as const;
export function forecast(guess:string|undefined,reply:Turn|undefined){
  if(!reply||!guess)return "";
  const actual=/[+#]$/.test(reply.san)?"Check":reply.san.includes("x")?"Capture":"Other";
  return (guess===actual?"You predicted the reply type. ":"You expected "+(guess==="Other"?"a quiet move":guess==="Check"?"check":"a capture")+". ")+
    "The Twin played "+reply.san+(reply.san.endsWith("#")?" (checkmate).":actual==="Other"?" (no check or capture).":actual==="Check"?" (check).":" (capture).");
}

export function HintBox({move,reveal,loading,failed,show,keyMove}:{move?:Move;reveal:boolean;loading:boolean;failed:boolean;show:()=>void;keyMove:boolean}){
  const warning=keyMove?"Even the first hint makes this move unscored.":"This practice move is already unscored.";
  return <div className="tt-hint">
    <button className="text-button" disabled={loading||reveal} onClick={show}><Lightbulb size={16}/>{loading?"Looking…":failed?"Retry hint":!move?"Hint":reveal?"Move shown":"Show move"}</button>
    <span role="status">{failed?"Hint unavailable. You can still play.":!move?warning:reveal?describe(move):"Consider the "+pieceNames[move.piece]+" on "+move.from+". What can it do?"}</span>
  </div>;
}

export function Ledger({match,select,selected}:{match:Match;select?:(i:number)=>void;selected?:number}){
  const rows=playerTurns(match);
  const score=explainScore(match);
  return <section className="tt-ledger" aria-label="Key move score">
    {select&&<><div className="tt-score"><Target size={19}/><h3>{score.title}</h3></div>
      <p>{score.detail}</p>
      <p>{score.summary} Select a move to see why.</p></>}
    <div className={"tt-strip"+(match.mode==="game"?" full":"")} aria-label="Your moves">
      {Array.from({length:match.mode==="round"?5:rows.length},(_,i)=>{
        const t=rows[i],kind=t?decisionKind(t):"";
        const label=t?decisionLabel(t)+", "+kind+", "+t.grade?.verdict:"Move "+(i+1);
        const content=<><b>{t?t.san:i+1}</b><small>{kind||"Next"}</small></>;
        return t&&select?<button key={i} aria-label={label} aria-pressed={selected===i} title={label} data-kind={kind} onClick={()=>select(i)}>{content}</button>:
          <span key={i} data-kind={kind} aria-label={label}>{t?content:<b>{i+1}</b>}</span>;
      })}
    </div>
  </section>;
}

export type Replay={path:"played"|"suggested"|"consequence";step:number};
export const firstFrame:Replay={path:"played",step:0};
export function ReviewBoard({match,turn,frame,change,again}:{match:Match;turn:Turn;frame:Replay;change:(value:Replay)=>void;again?:()=>void}){
  const paths=lines(match,turn),{path,step}=frame;
  const line=paths[path],move=line[step-1];
  const grade=turn.grade!;
  const different=grade.best!==turn.uci && paths.consequence.length>1 &&
    (paths.consequence[1].lan!==paths.played[1]?.lan || paths.consequence.length>paths.played.length);
  const label=path==="played"?"Actual play":path==="suggested"?"Stockfish suggestion":"Possible response";
  return <div className="tt-replay">
    <div className="tw-switch" role="group" aria-label="Compare lines">
      <button aria-pressed={path==="played"} onClick={()=>change({path:"played",step:1})}>Your move</button>
      {different&&<button aria-pressed={path==="consequence"} onClick={()=>change({path:"consequence",step:2})}>{paths.consequence[1].lan===paths.played[1]?.lan?"Continue line":"Possible reply"}</button>}
      <button aria-pressed={path==="suggested"} onClick={()=>change({path:"suggested",step:0})}>Coach line</button>
    </div>
    <div className="tt-frames" role="group" aria-label={label}>
      <button aria-pressed={step===0} onClick={()=>change({path,step:0})}>Start</button>
      {line.map((x,i)=><button key={i} aria-pressed={step===i+1} onClick={()=>change({path,step:i+1})}>{i%2?"Them":"You"} <b>{x.san}</b></button>)}
    </div>
    <p aria-live="polite">{move?<><b>{step%2?"You":"Opponent"} · {move.san}</b> {describe(move)}</>:path==="suggested"?"Follow the arrow, then tap each move to play the suggested line.":<><b>Before {decisionLabel(turn)}.</b> What would you play and what reply do you expect?</>}</p>
    {path!=="played"&&<small>Stockfish example · This is a possible continuation.</small>}
    {again&&<button className="button subtle" onClick={again}><RotateCcw size={16}/>Try this position again</button>}
  </div>;
}

function CountReplies({turn,show}:{turn:Turn;show:()=>void}){
  const [guess,choose]=useState<number>();
  const quiz=useMemo(()=>captureCheck(new Chess(turn.before).move(turn.uci)),[turn]);
  if(!quiz)return null;
  return <div className="tt-count">
    <p><b>Quick check</b> · {quiz.question}</p>
    <div className="tw-switch" role="group" aria-label="Count legal captures">
      {["None","One","Two or more"].map((s,i)=><button key={s} aria-pressed={guess===i} onClick={()=>{choose(i);show()}}>{s}</button>)}
    </div>
    {guess!=null&&<p role="status"><b>{guess===Math.min(quiz.count,2)?"Exactly.":quiz.count===0?"None.":quiz.count===1?"Just one.":quiz.count+" can take."}</b> {quiz.explanation}</p>}
  </div>;
}

export function Debrief({match,turn,compare,show}:{match:Match;turn:Turn;compare:()=>void;show:()=>void}){
  const grade=turn.grade!,i=match.turns.indexOf(turn);
  const reply=match.turns[i+1], prompt=match.turns[i-1];
  const accuracy=forecast(grade.prediction,reply);
  const paths=lines(match,turn);
  const mate=mateLesson(paths.played[1])||mateLesson(paths.consequence[1])||mateLesson(paths.suggested[0]);
  const lesson=teachingPoint(turn);
  const showQuiz=!mate && grade.held!=null && !["Allows mate","Missed mate"].includes(grade.verdict)
    && (["Recaptures","Hanging pieces"].includes(match.theme) || paths.played[0]?.captured || paths.played[1]?.to===paths.played[0]?.to);
  return <section className="tt-debrief">
    <div className="tw-between"><h3>{decisionLabel(turn)} · {grade.verdict}</h3><strong data-kind={decisionKind(turn)}>{decisionKind(turn)}</strong></div>
    <p>{whyCounted(match,turn)}</p>
    {prompt&&<p><b>Before your move</b> · {prompt.san} · {prompt.reason}</p>}
    {showQuiz&&<CountReplies key={match.id+"-"+i} turn={turn} show={show}/>}
    {reply&&<p><b>Actual reply</b> · {accuracy||reply.san+" · "+reply.reason}</p>}
    {mate&&<p><b>Why it’s mate</b> · {mate}</p>}
    <p><b>{grade.held==null?"Practice cue":grade.best===turn.uci?"Why it works":"Stockfish example"}</b> · {grade.held==null?goal(match.theme)[2]:lesson||grade.explanation}</p>
    <button className="text-button" onClick={compare}>{turn.uci===grade.best?<Check size={16}/>:<Target size={16}/>}Study {grade.bestSan} on the board</button>
  </section>;
}
