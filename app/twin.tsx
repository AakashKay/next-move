"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Color } from "chess.js";
import { Check, ChevronDown, ChevronsUp, CircleCheck, CircleX, Crown, Flag, LoaderCircle, Play, RefreshCw, RotateCcw, Swords, Target, Trophy, UserRound } from "lucide-react";
import { type Activity, type Dashboard, formatDate, dateKey } from "../lib/model";
import { TwinEngine, type Tier } from "../lib/twin-engine";
import { twinProfile } from "../lib/twin-profile";
import { type Match, type Mode, type Result, type RecordCard, type Turn, colorName, conclusion, counts, decisionLabel, finish, initialFen, playTurn, playerTurns, position, progress, roundLength, score, tiers, timeline } from "../lib/twin-match";
import { TwinBoard } from "./twin-board";
import { moveMs } from "./board-motion";
import type { Write } from "./forms";
import { Modal } from "./ui";

function Crest() {
  return <svg className="tw-crest" aria-hidden="true" viewBox="0 0 80 80">
    <path fill="#062c26" d="M40 1 74 14v34L62 64 40 78 18 64 6 48V14Z"/>
    <path stroke="currentColor" opacity=".7" strokeWidth="1.5" fill="none" d="M40 5 70 17v30L59 61 40 73 21 61 10 47V17Z"/>
    <path fill="currentColor" opacity=".4" d="M43 17h7v5h6v6h5v9h4v14h-6V39h-4V29h-6v-6h-6Z"/>
    <path fill="currentColor" d="M30 15h5v5h9v4h6v5h4v10h4v15H27v-5h4v-5h6v-6h-5v3h-6v4h-7v-9h4v-5h4v-5h5v-5h-2Zm0 14v4h4v-4Z" fillRule="evenodd"/>
    <path fill="currentColor" d="M24 56h36v4H24z"/>
    <path fill="#062c26" d="M45 34h3v9h-4v4h-4v-4h3v-4h2z"/>
    <path fill="#fff" opacity=".8" d="M41 22h3v3h-3zM23 38h3v3h-3z"/>
  </svg>;
}
export function TwinInvite({name,playing,open}:{name:string;playing:boolean;open:()=>void}) {
  return <button className="tw-invite" onClick={open}>
    <Crest/><span><b>{playing?"Your match is waiting":"Meet "+name+" Pro"}</b><small>{playing?"Pick up where you left off.":"Spar against a rival that studies your moves."}</small></span>
    <strong><Swords size={17}/>{playing?"Resume":"Play twin"}</strong>
  </button>;
}
type Props={data:Dashboard;name:string;active:boolean;setPlaying:(v:boolean)=>void;write:Write;temporary?:boolean;saveDevice?:()=>void};
const order:Tier[]=["mirror","pro","elite"];
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));

function material(fen:string,side:Color) {
  const values:Record<string,number>={p:1,r:5,n:3,b:3,q:9,k:0};
  return new Chess(fen).board().flat().reduce((sum,p)=>p?sum+(p.color===side?1:-1)*values[p.type]:sum,0);
}
function Player({rival,name,side,live,plus,label}:{rival?:boolean;name:string;side:Color;live:boolean;plus:number;label:string}) {
  return <div className={"tw-player"+(live?" live":"")}>
    {rival?<Crest/>:<span className="tw-you"><UserRound size={18}/></span>}
    <b>{name}</b><i className={"tw-color "+side} aria-label={colorName(side)}/>
    {plus>0&&<span title="Material advantage">+{plus}</span>}
    <strong>{label}</strong>
  </div>;
}
function Review({move}:{move:Turn}){
  const grade=move.grade!;
  return <div className="tw-lesson">
    <div><b>{decisionLabel(move)}</b><span className={grade.held===false?"missed":""}>{grade.verdict}</span></div>
    <p>{grade.explanation}</p>
    <strong>Stockfish line</strong><p className="tw-variation">{grade.line}</p>
  </div>;
}

export function TwinRoom({data,name,active,setPlaying,write,temporary,saveDevice}:Props){
  const [tier,chooseTier]=useState<Tier>("pro");
  const [mode,chooseMode]=useState<Mode>("game");
  const [side,chooseSide]=useState<Color>("w");
  const [theme,chooseTheme]=useState("");
  const [index,chooseIndex]=useState(0);
  const [match,setMatch]=useState<Match>();
  const [done,setDone]=useState<Result>();
  const [saving,setSaving]=useState(false);
  const [unsaved,setUnsaved]=useState<Activity>();
  const [working,setWorking]=useState(false);
  const [pending,setPending]=useState<{fen:string;uci:string}>();
  const [error,setError]=useState(false);
  const [confirmStop,setStop]=useState(false);
  const [selected,setSelected]=useState<number>();
  const [original,setOriginal]=useState(false);
  const engine=useRef<TwinEngine|null>(null);
  const lock=useRef(false);
  const elapsed=useRef(0);
  const since=useRef(0);
  const stage=useRef<HTMLDivElement>(null);
  const history=useMemo(()=>timeline(data.activities),[data.activities]);
  const running=!!match&&!done;
  // Keep a stable repertoire while a game is live, even if another game is imported.
  const fresh=useMemo(()=>twinProfile(data),[data.games,data.puzzles,data.reports,data.reviews]);
  const frozen=useRef(fresh);
  const profile=running?frozen.current:fresh;
  const focus=profile.focuses.find(f=>f.theme===(match?.theme||theme))||profile.focuses[0];
  const starter=focus.starts[index%focus.starts.length];
  const level=match?.tier??tier;
  const rival=name+" "+tiers[level].name;
  const choice=mode==="round"?starter.fen:initialFen;
  const player=match?.color??(mode==="round"?new Chess(choice).turn():side);
  const stats=progress(history,level,focus.theme);
  const decisions=match?playerTurns(match):[];
  const review=done&&selected!==undefined?decisions[selected]:undefined;
  const previous=match?.turns.at(-1);
  const last=pending?.uci??previous?.uci;
  const fen=review?(original?review.after:review.before):pending?.fen??(match?position(match):choice);
  const diff=material(fen,player);
  const ready=running&&!error&&!working&&active&&new Chess(fen).turn()===player;
  const check=new Chess(fen).inCheck();
  function stopClock(){
    if(since.current)elapsed.current+=Date.now()-since.current;
    since.current=0;
  }
  useEffect(()=>{
    setPlaying(running);
    if(!running)return;
    const track=()=>{stopClock();if(active&&!document.hidden)since.current=Date.now()};
    track(); document.addEventListener("visibilitychange",track);
    return ()=>{document.removeEventListener("visibilitychange",track);stopClock()};
  },[active,running,setPlaying]);
  useEffect(()=>{
    if(!running&&!unsaved)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[running,unsaved]);
  useEffect(()=>()=>{engine.current?.dispose();engine.current=null;setPlaying(false)},[setPlaying]);

  function top(){
    requestAnimationFrame(()=>stage.current?.scrollIntoView({block:"start",behavior:moveMs()?"smooth":"instant"}));
  }
  async function save(entry:Activity){
    setSaving(true);setUnsaved(entry);
    try{await write("activity",entry.id,entry);setUnsaved(undefined)}
    catch{setUnsaved(entry)}
    finally{setSaving(false)}
  }
  function complete(current:Match,result:Result){
    engine.current?.dispose();engine.current=null;
    stopClock();setWorking(false);lock.current=false;setError(false);setPending(undefined);
    setMatch(current);setDone(result);setSelected(undefined);setOriginal(false);
    void save(finish(current,result,elapsed.current));
  }
  async function respond(start:Match,uci?:string){
    if(lock.current)return;
    lock.current=true;setWorking(true);setError(false);
    const bot=engine.current??new TwinEngine();
    engine.current=bot;
    const began=performance.now();
    try{
      let current=start;
      if(uci){
        const before=position(current);
        const played=new Chess(before).move(uci);
        setPending({fen:played.after,uci});
        const grade=await bot.grade(before,uci);
        if(engine.current!==bot)return;
        const pressure=current.turns.at(-1)?.pressure??(current.mode==="round");
        current=playTurn(current,uci,pressure,"",grade);
        setPending(undefined);setMatch(current);
        const end=conclusion(current);
        if(end){complete(current,end);return}
      }
      const board=position(current);
      const {style,book}=frozen.current;
      const choices=current.mode==="game"?book[board.split(" ").slice(0,4).join(" ")]:undefined;
      const answer=await bot.reply(board,current.theme,current.tier,style,choices);
      await pause(Math.max(0,moveMs()+330-(performance.now()-began)));
      if(engine.current!==bot)return;
      const next=playTurn(current,answer.uci,answer.pressure,answer.reason);
      setMatch(next);
      const result=conclusion(next);
      if(result){complete(next,result);return}
      await pause(moveMs());
    }catch{
      if(engine.current===bot){setError(true);bot.dispose();engine.current=null}
    }finally{
      if(engine.current===bot||engine.current===null){lock.current=false;setWorking(false)}
    }
  }
  function launch(seed?:Match,again?:Turn){
    if(lock.current||unsaved||saving)return;
    const m:Match={id:crypto.randomUUID(),tier:seed?.tier??tier,color:seed?.color??player,mode:again?"round":seed?.mode??mode,
      theme:seed?.theme??focus.theme,cue:seed?.cue??focus.cue,started:Date.now(),turns:[],
      original:again?undefined:seed?seed.original:mode==="round"?starter.original:undefined,
      fen:again?.before??seed?.fen??choice,source:again?"Retry · move "+again.before.split(" ")[5]:seed?.source??(mode==="game"?"Starting position":starter.label)};
    frozen.current=fresh;
    setDone(undefined);setSelected(undefined);setPending(undefined);setOriginal(false);setMatch(m);
    elapsed.current=0;since.current=Date.now();top();
    if(new Chess(m.fen).turn()!==m.color)void respond(m);
  }
  function setup(){
    engine.current?.dispose();engine.current=null;lock.current=false;
    setMatch(undefined);setDone(undefined);setSelected(undefined);setOriginal(false);setStop(false);setPending(undefined);setError(false);setWorking(false);
    top();
  }
  function end(){
    setStop(false);
    if(!match||error||!decisions.length){setup();return}
    complete(match,match.mode==="game"?{outcome:"Loss",detail:"Resigned"}:{outcome:"Stopped",detail:"Ended early"});
  }
  function reviewGame(row:RecordCard){
    setMatch(row);setDone(row);setSelected(undefined);setOriginal(false);top();
    chooseTier(row.tier);chooseTheme(row.theme);chooseMode(row.mode);chooseSide(row.color);
  }
  const focusText=focus.count?focus.count+" of "+profile.reviewed+" reviewed games":"Practice theme";
  const lastDecision=decisions.at(-1);
  const first=decisions[0];
  const bookPly=match?.turns.filter(t=>!t.grade&&t.reason.startsWith("From your repertoire."));
  const comparison=match?.original && first && <div className="tw-compare">
    <div><span>Original game</span><b>{match.original}</b></div>
    <div><span>This round</span><b>{first.san}</b></div>
    <div><span>Stockfish</span><b>{first.grade?.bestSan}</b></div>
  </div>;
  const turnLabel=error?"Paused":working?"Thinking…":check?"Check · your move":"Your move";
  const stopText=error||!decisions.length?"Discard match":match?.mode==="game"?"Resign":"End round";
  const displayMove=review?(original?review.uci:undefined):last;
  const pressureScore=match?counts(match):{held:0,total:0};
  const missed=decisions.findIndex(t=>t.pressure && t.grade?.held===false);
  const crucial=missed>=0?missed:decisions.findIndex(t=>t.grade?.held===false);
  const canRetry=review?.pressure?review:missed>=0?decisions[missed]:undefined;

  return <section className="tw-room" aria-label="Sparring Twin">
    <div className={"tw-arena"+(!match?" setup":"")} ref={stage}>
      <div className="tw-stage">
        <Player rival name={rival} side={player==="w"?"b":"w"} live={running&&working} plus={-diff} label={running&&working?"Thinking…":colorName(player==="w"?"b":"w")}/>
        <TwinBoard fen={fen} orientation={player} disabled={!ready}
          lastMove={displayMove?{from:displayMove.slice(0,2),to:displayMove.slice(2,4)}:undefined}
          hint={review&&!original?review.grade?.best:undefined}
          onMove={uci=>{if(match&&ready)void respond(match,uci)}}/>
        <Player name={name+" (you)"} side={player} plus={diff} live={ready} label={ready?check?"Check · move":"Your move":colorName(player)}/>
        {review&&<div className="tw-switch">
          <button aria-pressed={original} onClick={()=>setOriginal(true)}>Played {review.san}</button>
          <button aria-pressed={!original} onClick={()=>setOriginal(false)}>Best {review.grade?.bestSan}</button>
        </div>}
      </div>
      <div className="tw-panel">
        <header className={"tw-identity "+level}>
          <Crest/><div><div className="tw-eyebrow">{!match?"Your sparring twin":done?"Match review":match.mode==="game"?"Full game":"Focused round"}</div>
            <h1>{rival}</h1>
            <p>{match?match.theme+" · "+match.source:profile.sample?profile.styleLabel+" · "+profile.sample+(profile.sample===1?" game":" games")+" studied":"Starter rival · Stockfish"}</p>
          </div>
        </header>
        {!match?<div className="tw-body">
          <div className="tw-switch tw-tiers" role="group" aria-label="Choose your rival">
            {order.map((t,i)=>{const Icon=[UserRound,ChevronsUp,Crown][i];return <button key={t} aria-pressed={tier===t} onClick={()=>chooseTier(t)}><Icon size={17}/>{tiers[t].name}</button>})}
          </div>
          <p className="tw-muted">{tiers[tier].text}</p>
          <div className="tw-form">
            <div className="tw-switch" role="group" aria-label="Game format">
              <button aria-pressed={mode==="round"} onClick={()=>chooseMode("round")}><Target size={16}/>5-move drill</button>
              <button aria-pressed={mode==="game"} onClick={()=>chooseMode("game")}><Swords size={16}/>Full game</button>
            </div>
            <label className="tw-choice"><b>Target weakness</b><span>{focusText}</span>
              <select value={focus.theme} onChange={e=>{chooseTheme(e.target.value);chooseIndex(0)}}>{profile.focuses.map(f=><option key={f.theme} value={f.theme}>{f.theme}{f.count?" ("+f.count+")":""}</option>)}</select>
              <ChevronDown size={17}/>
            </label>
            {mode==="round"?<div className="tw-source"><span>{starter.label}</span>
            {focus.starts.length>1&&<button className="text-button" onClick={()=>chooseIndex((index+1)%focus.starts.length)}><RefreshCw size={14}/>Switch position</button>}</div>
              :<div className="tw-switch" aria-label="Play as" role="group">{(["w","b"] as Color[]).map(s=><button key={s} aria-pressed={side===s} onClick={()=>chooseSide(s)}><i className={"tw-color "+s}/>{colorName(s)}</button>)}</div>}
          </div>
          <button className="button primary tw-play" onClick={()=>launch()}><Play size={18} fill="currentColor"/>Play as {colorName(player)}</button>
          <p className="tw-muted">{mode==="round"?"Play five moves against your twin, then review the turning points.":"Untimed, from move one. Your twin can use your own openings. Review your decisions after the game."}</p>
          <details><summary>How your twin plays</summary><p>{profile.styleDetail}</p><p>Stockfish chooses from strong moves that fit your habits and challenge the selected weakness. Higher tiers search deeper and allow fewer deviations. These levels have no fixed Elo.</p></details>
        </div>:running?<div className="tw-body">
          <div className="tw-between"><h2 role="status">{working&&<LoaderCircle size={20} className="spinning"/>}{turnLabel}</h2>
            <span className="tw-meta">{match.mode==="round"?decisions.length+" / "+roundLength+" moves":"Move "+fen.split(" ")[5]}</span></div>
          {match.mode==="round"&&<div className="tw-steps">{Array.from({length:roundLength},(_,i)=><i key={i} className={i<decisions.length?"filled":""}/>)}</div>}
          {error?<div className="tw-note" role="alert"><h3>Stockfish paused</h3><p>Check your connection and retry from the current position.</p>
            <button className="button subtle" onClick={()=>void respond(match,pending?.uci)}><RotateCcw size={16}/>Retry</button></div>:
            <div className="tw-note">
              <div className="tw-eyebrow"><Target size={15}/>{match.theme}</div>
              <p>{match.mode==="round"&&previous?.reason?decisionLabel(previous)+" · "+previous.reason:match.cue}</p>
            </div>}
          {match.mode==="game"&&!!bookPly?.length&&<p className="tw-muted">From your own openings · {bookPly.map(decisionLabel).join(" · ")}</p>}
          {decisions.length===1&&comparison}
          {match.mode==="round"&&lastDecision&&<div className="tw-latest"><b>{decisionLabel(lastDecision)} · {lastDecision.grade?.verdict}</b>
            <p>{lastDecision.grade?.held===false?"Stockfish preferred "+lastDecision.grade.bestSan+". Compare the lines after this round.":lastDecision.grade?.held===null?lastDecision.grade.explanation:lastDecision.grade?.bestSan===lastDecision.san?"You found Stockfish’s top choice.":"Stockfish also considered "+lastDecision.grade?.bestSan+"."}</p></div>}
          {!previous&&<p className="tw-muted">Drag a piece or tap it, then tap its destination.</p>}
          {!!previous&&<div className="tw-moves" aria-label="Recent moves">{match.turns.slice(-10).map((t,i)=><span key={i} className={t.grade?"own":""}>{decisionLabel(t)}</span>)}</div>}
          <div className="tw-between"><span className="tw-meta">{match.mode==="game"?"Review after play":score(match)}</span><button className="button subtle" disabled={working} onClick={()=>setStop(true)}><Flag size={15}/>{stopText}</button></div>
        </div>:done&&<div className="tw-body">
          <div className="tw-between"><h2>{done.outcome==="Complete"?"Round complete":done.outcome==="Stopped"?"Round stopped":done.outcome}</h2>
            <span className="tw-meta">{done.detail}</span></div>
          <div className="tw-note"><h3>{pressureScore.total?score(match)+" under pressure":"No scored pressure tests"}</h3>
            <p>{crucial>=0?"Look again at "+decisionLabel(decisions[crucial])+". Try "+decisions[crucial].grade?.bestSan+" and compare the reply.":pressureScore.total?"You avoided a major error on each scored test. Try another position.":"Try a focused round to test this weakness directly."}</p>
          </div>
          {comparison}
          {match.mode==="game"&&!!bookPly?.length&&<p className="tw-muted">From your own openings · {bookPly.map(decisionLabel).join(" · ")}</p>}
          <h3>Review your moves</h3>
          <div className="tw-moves" aria-label="Review decisions">{decisions.map((t,i)=><button key={i} onClick={()=>{setSelected(i);setOriginal(false)}} aria-pressed={selected===i} className={t.grade?.held===false?"missed":""}>
            {t.grade?.held===false?<CircleX size={14}/>:t.grade?.held?<CircleCheck size={14}/>:null}{decisionLabel(t)}{t.pressure&&<Target size={13} aria-label="Pressure test"/>}</button>)}
            <button aria-pressed={selected===undefined} onClick={()=>setSelected(undefined)}>Final board</button>
          </div>
          {review?<Review move={review}/>:<p className="tw-muted">Select a move to compare your choice with Stockfish on the board.</p>}
          {unsaved&&!saving?<div role="alert"><p>Couldn’t save this result. Keep this tab open.</p><button className="button subtle" onClick={()=>void save(unsaved)}>Retry save</button> <button className="text-button" onClick={()=>{setUnsaved(undefined);setup()}}>Discard result</button></div>:<>
            {saving?<p role="status">Saving result…</p>:<p className="tw-saved"><Check size={15}/>Saved in your practice log</p>}
            <div className="tw-actions">
              {canRetry&&<button disabled={saving} className="button primary" onClick={()=>launch(match,canRetry)}>Retry position</button>}
              <button disabled={saving} className={"button "+(canRetry?"subtle":"primary")} onClick={()=>launch(match)}><RotateCcw size={16}/>Rematch</button>
              <button className="button subtle" disabled={saving} onClick={setup}>New match</button>
            </div>
          </>}
        </div>}
      </div>
    </div>
    {temporary&&<div className="tw-local"><span>Progress stays in this tab until you save it on this device.</span><button className="text-button" onClick={saveDevice}>Save on device</button></div>}
    <div className="tw-lower">
      <section className="tw-history">
        <div className="tw-between"><h2><Target size={19}/>Under pressure</h2><span className="tw-meta">{tiers[level].name}</span></div>
        <h3>{focus.theme}</h3>
        <div className="tw-numbers">{stats.count?<><b>{stats.all}/{stats.count}</b> tests held</>:<span>Your first scored test sets the baseline.</span>}</div>
        {stats.n>=2?<div className="tw-trend">{[["First",stats.first],["Latest",stats.recent]].map(([title,total])=><div key={title}><span>{title} {stats.n}</span>
          <progress max={stats.n} value={Number(total)} aria-label={title+" tests held"}/><b>{total}/{stats.n}</b></div>)}
            <p className="tw-muted">{stats.first===stats.recent?"You held the same number of tests in both groups.":stats.recent>stats.first?"You held "+(stats.recent-stats.first)+" more in the latest group.":"You held "+(stats.first-stats.recent)+" fewer in the latest group. Revisit the missed positions."}</p></div>:
          <p className="tw-muted">First and latest results appear after four scored tests on this theme and tier.</p>}
        <details><summary>What counts as a hold?</summary><p>The first decision in a drill and replies to threats linked to your focus count as tests. A hold means Stockfish found no mistake or blunder. Inaccuracies still count as holds. Forced moves and positions already down at least four pawns in evaluation are excluded.</p>
          <p>Results include retries. The comparison uses up to five tests in each group without overlap.</p></details>
      </section>
      <section className="tw-history"><div className="tw-between"><h2><Trophy size={19}/>Head to head</h2><span className="tw-meta">{tiers[level].name} · Full games</span></div>
        <div className="tw-record"><b>{stats.wins} <span>Won</span></b><b>{stats.draws} <span>Drawn</span></b><b>{stats.losses} <span>Lost</span></b></div>
        <h3>Recent sessions · All tiers</h3>
        {history.length?history.slice(0,5).map(row=><button disabled={running||saving||!!unsaved} key={row.id} className="tw-row" onClick={()=>reviewGame(row)}>
          <span>{tiers[row.tier].name} · {row.theme}<small>{formatDate(dateKey(new Date(row.ended)))} · {row.mode==="game"?"Full game":"Drill"}</small></span><b>{row.mode==="game"?row.outcome:score(row)}</b>
        </button>):<p className="tw-muted">After your first session, open it here to replay decisions and retry tough positions.</p>}
      </section>
    </div>
    {confirmStop&&<Modal title={stopText+"?"} onClose={()=>setStop(false)}>
      <p>{error||!decisions.length?"This match will close without a result.":match?.mode==="game"?"This counts as a loss. You can still review your moves.":"Your completed moves will be scored and saved."}</p>
      <div className="form-footer"><button className="button subtle" onClick={()=>setStop(false)}>Cancel</button><button className="button danger" onClick={end}>{stopText}</button></div>
    </Modal>}
  </section>
}
