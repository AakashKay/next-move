"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, CircleCheck, Clock3, RefreshCw, X } from "lucide-react";
import type { Dashboard } from "../lib/model";
import { needsReport } from "./auto-queue";

type FeedResult = {added:number; cached?:boolean; synced?:number};
type Check = (username:string, manual:boolean, history:boolean)=>Promise<FeedResult>;
type Receipt = {
  handle:string;
  phase:"checking"|"waiting"|"done"|"cached"|"failed";
  until?:number;
  time?:number;
  message?:string;
  added?:number;
  reports:Set<string>;
  puzzles:Set<string>;
  notes:Set<string>;
};
function brief(error:unknown){
  return error instanceof Error && error.name!=="TimeoutError" && error.name!=="TypeError"
    ? error.message : "Couldn’t reach Chess.com. Check your connection and try again.";
}

export function useRefresh(data:Dashboard,load:()=>Promise<Dashboard>,check:Check){
  const [syncing,setSyncing]=useState(false);
  const [syncError,setSyncError]=useState("");
  const [receipt,setReceipt]=useState<Receipt>();
  const [attempt,setAttempt]=useState(0);
  const lock=useRef<AbortController|null>(null);
  useEffect(()=>()=>lock.current?.abort(),[]);

  const refresh=useCallback(async(handle:string,quiet=false,history=false,baseline?:Dashboard)=>{
    if(!handle||lock.current)return;
    const controller=new AbortController();
    lock.current=controller;
    const manual=!!baseline;
    const before:Receipt={
      handle,phase:"checking",
      reports:new Set(Object.keys(baseline?.reports??{})),
      puzzles:new Set(baseline?.puzzles.map(p=>p.id)),
      notes:new Set(Object.keys(baseline?.letters??{})),
    };
    setSyncing(true);
    setSyncError("");
    setReceipt(manual?before:undefined);
    if(manual)setAttempt(n=>n+1);
    try{
      for(let pass=0;pass<2;pass++){
        const response=await check(handle,!quiet,history);
        if(controller.signal.aborted)return;
        if(!Number.isInteger(response?.added)||response.added<0)throw new Error("The game feed returned an incomplete response. Try again.");
        let current:Dashboard;
        try{current=await load()}
        catch{
          throw new Error("The game check finished, but the journal didn’t reload. Refresh again to see the latest results.");
        }
        if(controller.signal.aborted||current.handle!==handle)return;
        if(!manual)return;
        const time=response.synced??current.synced;
        // A background sync or another tab may have just checked the feed.
        // Reload saved work immediately, then allow one fresh request after the cooldown.
        if(response.cached && pass===0){
          const wait=Math.min(15250,Math.max(0,time+15250-Date.now()));
          if(wait>0){
            setReceipt({...before,phase:"waiting",time,until:Date.now()+wait});
            await new Promise<void>(resolve=>{
              const timer=setTimeout(resolve,wait);
              controller.signal.addEventListener("abort",()=>{clearTimeout(timer);resolve()},{once:true});
            });
          }
          if(controller.signal.aborted)return;
          setReceipt(before);
          continue;
        }
        const known=new Set(baseline.games.map(g=>g.id));
        const added=current.games.filter(g=>g.source==="Chess.com"&&!known.has(g.id)).length;
        setReceipt({...before,phase:response.cached?"cached":"done",time,added});
        return;
      }
    }catch(error){
      if(controller.signal.aborted)return;
      if(manual)setReceipt({...before,phase:"failed",message:brief(error)});
      else setSyncError(brief(error));
    }finally{
      if(lock.current===controller){lock.current=null;setSyncing(false)}
    }
  },[check,load]);

  function sync(){void refresh(data.handle,false,true,data)}
  function dismiss(){
    if(receipt?.phase==="waiting")lock.current?.abort();
    setReceipt(undefined);
  }
  return {sync,syncing,syncError,setSyncError,refresh,attempt,dismiss,receipt:receipt?.handle===data.handle?receipt:undefined};
}

function timeLabel(ms:number){
  const d=new Date(ms);
  const time=d.toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"});
  return d.toDateString()===new Date().toDateString()?time:d.toLocaleDateString(undefined,{day:"numeric",month:"short"})+" · "+time;
}
function count(n:number,s:string){return n+" "+s+(n===1?"":"s")}

export function RefreshButton({synced,disabled,busy,run}:{synced:number;disabled:boolean;busy:boolean;run:()=>void}){
  return <div className="refresh-control">
    {!!synced&&<time dateTime={new Date(synced).toISOString()} title={new Date(synced).toLocaleString()}>Checked {timeLabel(synced)}</time>}
    <button type="button" disabled={disabled||busy} aria-busy={busy}
      className="button refresh-now" onClick={run}
      title="Refresh Chess.com games and retry pending reviews">
      <RefreshCw size={16} className={busy?"spinning":""}/>
      <span>{busy?"Checking…":<>Refresh<span className="refresh-long"> now</span></>}</span>
    </button>
  </div>;
}

function Countdown({until}:{until:number}){
  const [now,tick]=useState(Date.now);
  useEffect(()=>{const id=setInterval(()=>tick(Date.now()),300);return ()=>clearInterval(id)},[]);
  return <>Checking again in {Math.max(1,Math.ceil((until-now)/1000))}s</>;
}
export function RefreshStatus({receipt:r,data,dismiss,run,nav,openImport,blocked}:{
  receipt?:Receipt;data:Dashboard;dismiss:()=>void;run:()=>void;nav:(dest:string)=>void;openImport:()=>void;blocked:boolean;
}){
  if(!r)return null;
  const checking=r.phase==="checking",waiting=r.phase==="waiting",failed=r.phase==="failed",cached=r.phase==="cached";
  const Icon=failed?CircleAlert:waiting||cached?Clock3:checking?RefreshCw:CircleCheck;
  const pending=data.games.filter(g=>needsReport(data,g)).length;
  const reviews=Object.keys(data.reports).filter(id=>!r.reports.has(id)).length;
  const puzzles=data.puzzles.filter(p=>!r.puzzles.has(p.id));
  const notes=Object.keys(data.letters).filter(id=>!r.notes.has(id)).length;
  const detail=[
    r.time&&((cached||waiting?"Last check ":"Checked ")+timeLabel(r.time)),
    reviews&&count(reviews,"new review"),
    puzzles.length&&count(puzzles.length,"new puzzle"),
    notes&&count(notes,"new coach note"),
    pending?(blocked?"Analysis resumes after play or review":count(pending,"review")+" pending in Stockfish"):null,
  ].filter(Boolean).join(" · ");
  const title=checking?"Checking Chess.com":waiting?<Countdown until={r.until!}/>:failed?"Refresh incomplete":
    r.added?count(r.added,"new game")+" in your journal":cached?"Showing the latest saved games":"No new games on Chess.com";
  const message=failed?r.message:checking?"Looking for finished games by "+r.handle+"…":
    waiting?"Your journal is up to date with the last check. A fresh request will run automatically.":detail;
  const jump=(dest:string)=>{dismiss();nav(dest)};
  return <section className={"refresh-result"+(failed?" problem":"")} aria-label="Refresh status">
    <Icon size={21} className={checking?"spinning":""}/>
    <div className="refresh-copy" role={failed?"alert":"status"}>
      <strong>{title}</strong>
      {message&&<p>{message}</p>}
    </div>
    <div className="refresh-links">
      {waiting?<button className="text-button" onClick={dismiss}>Cancel</button>:failed?
        <><button className="text-button" onClick={run}>Try again</button><button className="text-button" onClick={()=>{dismiss();openImport()}}>Import PGN</button></>:
        !checking&&<>
          {puzzles.length>0&&<button className="text-button" onClick={()=>jump("puzzles/"+puzzles[0].id)}>Solve puzzle</button>}
          {!!r.added&&<button className="text-button" onClick={()=>jump("games")}>View games</button>}
          {!!reviews&&<button className="text-button" onClick={()=>jump("practice")}>Practice plan</button>}
          {!!notes&&<button className="text-button" onClick={()=>jump("coach")}>Coach</button>}
        </>}
    </div>
    {!checking&&!waiting&&<button className="icon-button" aria-label="Dismiss refresh status" onClick={dismiss}><X size={17}/></button>}
  </section>
}
