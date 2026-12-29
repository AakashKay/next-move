"use client";
import { useEffect, useState } from "react";
import { Activity, Check, Pause, Play, RotateCcw, Sparkles } from "lucide-react";
import type { Dashboard, Game } from "../lib/model";
import { analyzeGame, type AutoReport } from "../lib/auto-review";

export function needsReport(data:Dashboard,game:Game) {
  return game.pgn?.trim() && !data.reports[game.id];
}
export function AutoQueue({data,saved,busy,open}:{data:Dashboard;saved:(handle:string,id:string,report:AutoReport)=>void;busy:boolean;open:()=>void}) {
  const [skips,skip]=useState<string[]>([]);
  const [paused,pause]=useState(false);
  const [percent,progress]=useState(0);
  const pending=data.games.filter(g=>needsReport(data,g));
  const next=pending.find(g=>!skips.includes(g.id));
  const idle=busy||paused;
  const handle=data.handle;
  const {id="",pgn="",color="",opponent=""}=next??{};
  useEffect(()=>{
    if(id==="" || idle||!next) return;
    const controller=new AbortController();
    const {signal}=controller;
    const start=window.setTimeout(async()=>{
      try {
        progress(0);
        const report=await analyzeGame(next,signal,n=>{if(!signal.aborted)progress(Math.round(n));});
        if(signal.aborted) return;
        const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode([color,opponent,pgn].join("\n")));
        const version=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
        const response=await fetch("/api/journal",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({profile:handle,kind:"engine",id,data:{version,report}}),signal});
        if(!response.ok)throw new Error("Analysis could not be saved");
        const json=await response.json() as {report:AutoReport};
        if(!signal.aborted && json.report)saved(handle,id,json.report);
      } catch {if(!signal.aborted)skip(current=>[...current,id]);}
      finally{if(!signal.aborted)progress(0);}
    },500);
    return ()=>{controller.abort();clearTimeout(start);};
  },[handle,id,pgn,color,opponent,idle,next,saved]);
  if(!handle || !pending.length)return null;
  return <div className="queue-bar" role="status">
    <Activity size={17}/>
    <div><b>{!next?"Review needs attention":idle?"Analysis paused":"Analyzing vs "+opponent}</b>
      <span>{next?(pending.length+" left · "+(idle?"Will resume when ready":percent+"%")):"Check the PGN or retry Stockfish."}</span>
      {next&&<progress value={percent} max={100} aria-label="Analysis progress"/>}
    </div>
    {next?<button className="icon-button" aria-label={paused?"Resume analysis":"Pause analysis"} onClick={()=>pause(!paused)}>{paused?<Play size={16}/>:<Pause size={16}/>}</button>:<><button className="text-button" onClick={open}>Games</button><button className="icon-button" aria-label="Retry analysis" onClick={()=>skip([])}><RotateCcw size={17}/></button></>}
  </div>;
}

export function NewLesson({data,nav,review}:{data:Dashboard;nav:(dest:string)=>void;review:(game:Game)=>void}) {
  const game=data.games.find(g=>data.reports[g.id] || data.letters[g.id]);
  if(!game)return null;
  const report=data.reports[game.id],letter=data.letters[game.id];
  const puzzle=report?.puzzles.find(p=>!data.puzzleResults[p.id]?.solvedOn);
  return <section className="fresh-lesson panel">
    <span className="coach-mark"><Sparkles size={20}/></span>
    <div><span className="hint-tag">{letter?"AI coach":"Stockfish review"} · vs {game.opponent}</span>
      <h3>{letter || report?.summary}</h3>
      {report?.review.next && <p>{report.review.next}</p>}
      <div className="inline-actions">
        {puzzle&&<button className="button primary" onClick={()=>nav("puzzles/"+puzzle.id)}>Practice position</button>}
        <button className="button subtle" onClick={()=>review(game)}>Replay position</button>
        <button className="text-button" onClick={()=>nav("coach")}>Personal coach</button>
      </div>
    </div>
    {report&&<span className="lesson-badge"><Check size={15}/> {report.plies} plies checked</span>}
  </section>;
}
