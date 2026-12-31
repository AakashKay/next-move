"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Color, type Move } from "chess.js";
import { Check, ChevronDown, ChevronsUp, Crown, Flag, LoaderCircle, Play, RefreshCw, RotateCcw, Swords, Target, Trophy, UserRound } from "lucide-react";
import { type Activity, type Dashboard, formatDate, dateKey } from "../lib/model";
import { TwinEngine, type Tier } from "../lib/twin-engine";
import { twinProfile } from "../lib/twin-profile";
import { type Match, type Mode, type Result, type RecordCard, type Turn, colorName, conclusion, counts, decisionLabel, finish, initialFen, playTurn, playerTurns, position, positionKey, progress, roundLength, score, tiers, timeline } from "../lib/twin-match";
import { Debrief, HintBox, Ledger, Rules, ReviewBoard, firstFrame, forecast, predictions, type Replay } from "./twin-tutor";
import { decisionKind, goal, lines, mission, revisit, retrySkill, teachingPoint, whyCounted } from "../lib/tutor";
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
type Props={demo?:boolean;drill?:string;data:Dashboard;name:string;active:boolean;setPlaying:(v:boolean)=>void;write:Write;temporary?:boolean;saveDevice?:()=>void};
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
export function TwinRoom({demo,drill,data,name,active,setPlaying,write,temporary,saveDevice}:Props){
  const [tier,chooseTier]=useState<Tier>(demo?"mirror":"pro");
  const [mode,chooseMode]=useState<Mode>(drill?"round":"game");
  const [side,chooseSide]=useState<Color>("w");
  const [theme,chooseTheme]=useState(drill==="drill"?"":drill||"");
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
  const [frame,setFrame]=useState<Replay>(firstFrame);
  const [coach,setCoach]=useState(false);
  const [guess,predict]=useState("");
  const [help,hint]=useState<{fen:string;move?:Move;loading?:boolean;show?:boolean;error?:boolean}>();
  const requested=useRef("");
  useEffect(()=>{
    const next=active&&drill?drill:"";
    if(next && requested.current!==next && !running && !unsaved && !saving){
      chooseMode("round");chooseIndex(0);setDone(undefined);setMatch(undefined);setSelected(undefined);
      chooseTheme(next==="drill"?"":next);
    }
    requested.current=next;
  },[active,drill]);
  const engine=useRef<TwinEngine|null>(null);
  const lock=useRef(false);
  const elapsed=useRef(0);
  const since=useRef(0);
  const stage=useRef<HTMLDivElement>(null);
  const history=useMemo(()=>timeline(data.activities),[data.activities]);
  const seen=useMemo(()=>new Set(history.flatMap(card=>playerTurns(card).map(turn=>positionKey(turn.before)))),[history]);
  const [historyLimit,setHistoryLimit]=useState(5);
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
  const format=match?.mode??mode;
  const stats=useMemo(()=>progress(history,level,focus.theme,format),[history,level,focus.theme,format]);
  const decisions=match?playerTurns(match):[];
  const review=done&&selected!==undefined?decisions[selected]:undefined;
  const previous=match?.turns.at(-1);
  const last=pending?.uci??previous?.uci;
  const replayLine=review&&match?lines(match,review)[frame.path]:undefined;
  const replayMove=replayLine?.[frame.step-1];
  const fen=review?(replayMove?.after??review.before):pending?.fen??(match?position(match):choice);
  const drillMode=format==="round";
  const assist=help?.fen===fen?help:undefined;
  const startFen=match?.fen??choice;
  const leadIn=match?match.leadIn:mode==="round"?starter.leadIn:undefined;
  const starting=useMemo(()=>mission(startFen,focus.theme,leadIn),[startFen,focus.theme,leadIn]);
  const question=useMemo(()=>mission(fen,focus.theme,previous?.uci),[fen,focus.theme,previous?.uci]);
  const today=new Date().setHours(0,0,0,0);
  const due=useMemo(()=>revisit(history,today),[history,today]);
  const diff=material(fen,player);
  const ready=running&&!error&&!working&&active&&new Chess(fen).turn()===player;
  const board=useMemo(()=>new Chess(fen),[fen]);
  const check=board.inCheck();
  const forced=ready&&board.moves().length===1;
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
    setMatch(current);setDone(result);setSelected(undefined);setFrame(firstFrame);
    void save(finish(current,result,elapsed.current));
  }
  async function requestHint(){
    if(!ready||lock.current||assist?.loading)return;
    if(assist?.move){hint({...assist,show:true});return}
    const bot=engine.current??new TwinEngine();
    engine.current=bot;
    hint({fen,loading:true});
    try{
      const uci=await bot.hint(fen,match);
      if(engine.current===bot)hint({fen,move:new Chess(fen).move(uci)});
    }catch{if(engine.current===bot)hint({fen,error:true})}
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
        const grade=await bot.grade(before,uci,current);
        if(help?.fen===before&&help.move)grade.guided=true;
        if(guess)grade.prediction=guess;
        if(engine.current!==bot)return;
        const pressure=current.turns.at(-1)?.pressure??(current.mode==="round");
        current=playTurn(current,uci,pressure,"",grade);
        setPending(undefined);setMatch(current);predict("");hint(undefined);
        const end=conclusion(current);
        if(end){complete(current,end);return}
      }
      const board=position(current);
      const {style,book}=frozen.current;
      const choices=current.mode==="game"?book[board.split(" ").slice(0,4).join(" ")]:undefined;
      const answer=await bot.reply(board,current.theme,current.tier,style,choices,current);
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
    const skill=again&&seed?retrySkill(seed,again):seed?.theme??focus.theme;
    const m:Match={id:crypto.randomUUID(),tier:seed?.tier??tier,color:seed?.color??player,mode:again?"round":seed?.mode??mode,
      theme:skill,cue:fresh.focuses.find(f=>f.theme===skill)?.cue??focus.cue,started:Date.now(),turns:[],
      leadIn:again&&seed?(seed.turns.indexOf(again)===0?seed.leadIn:seed.turns[seed.turns.indexOf(again)-1]?.uci):seed?seed.leadIn:mode==="round"?starter.leadIn:undefined,
      original:again?undefined:seed?seed.original:mode==="round"?starter.original:undefined,
      fen:again?.before??seed?.fen??choice,source:again?"Retry · move "+again.before.split(" ")[5]:seed?.source??(mode==="game"?"Starting position":starter.label)};
    hint(undefined);predict("");setError(false);
    frozen.current=fresh;
    setDone(undefined);setSelected(undefined);setPending(undefined);setFrame(firstFrame);setMatch(m);
    elapsed.current=0;since.current=Date.now();top();
    if(new Chess(m.fen).turn()!==m.color)void respond(m);
  }
  function setup(){
    engine.current?.dispose();engine.current=null;lock.current=false;
    hint(undefined);predict("");setMatch(undefined);setDone(undefined);setSelected(undefined);setFrame(firstFrame);setStop(false);setPending(undefined);setError(false);setWorking(false);
    top();
  }
  function end(){
    setStop(false);
    if(!match||error||!decisions.length){setup();return}
    complete(match,match.mode==="game"?{outcome:"Loss",detail:"Resigned"}:{outcome:"Stopped",detail:"Ended early"});
  }
  function reviewGame(row:RecordCard){
    setMatch(row);setDone(row);setSelected(undefined);setFrame(firstFrame);top();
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
  const displayMove=review?replayMove?.lan:match?last??match.leadIn:mode==="round"?starter.leadIn:undefined;
  const pressureScore=match?counts(match):{held:0,total:0};
  const missed=decisions.findIndex(t=>decisionKind(t)==="Missed");
  const crucial=missed>=0?missed:decisions.findIndex(t=>!t.grade?.guided&&t.grade?.held===false);
  const needsHelp=decisions.findIndex(t=>t.grade?.guided);
  const passed=decisions.findIndex(t=>decisionKind(t)==="Passed");
  const recommended=crucial>=0?crucial:needsHelp>=0?needsHelp:Math.max(0,passed);
  const focusTurn=decisions[recommended];
  const nextKey=previous?.pressure??drillMode;
  const moveStatus=assist?.move?"Guided · unscored":forced?"Only legal move · unscored":nextKey?"Key moment":"Practice · unscored";
  const reveal=ready&&assist?.show?assist.move?.lan:undefined;
  function see(i:number|undefined,path:Replay["path"]="played"){
    setSelected(i);setFrame({path,step:0});
    if(stage.current&&stage.current.getBoundingClientRect().top< -80)top();
  }
  const peer=lastDecision&&previous&&!previous.grade?previous:undefined;
  const lesson=done&&match&&decisions[recommended]?mission(decisions[recommended].before,retrySkill(match,decisions[recommended]),match.turns[match.turns.indexOf(decisions[recommended])-1]?.uci??match.leadIn):undefined;
  const nextStart=focus.starts.find(x=>!seen.has(positionKey(x.fen)) && x.fen!==match?.fen);
  function newPosition(){
    if(!match)return;
    const n=focus.starts.findIndex(x=>x.fen===match.fen);
    const start=nextStart??focus.starts[(n+1)%focus.starts.length];
    chooseIndex(focus.starts.indexOf(start));
    launch({...match,mode:"round",fen:start.fen,color:new Chess(start.fen).turn(),leadIn:start.leadIn,source:start.label,original:start.original});
  }

  return <section className="tw-room" aria-label="Sparring Twin">
    <div className={"tw-arena"+(!match?" setup":"")} ref={stage}>
      <div className="tw-stage">
        <Player rival name={rival} side={player==="w"?"b":"w"} live={running&&working} plus={-diff} label={running&&working?"Thinking…":colorName(player==="w"?"b":"w")}/>
        <TwinBoard fen={fen} orientation={player} disabled={!ready||!!assist?.loading}
          lastMove={displayMove?{from:displayMove.slice(0,2),to:displayMove.slice(2,4)}:undefined}
          hint={review&&frame.path==="suggested"&&!frame.step?review.grade?.best:reveal}
          clue={ready&&!reveal?assist?.move?.from:undefined}
          onMove={uci=>{if(match&&ready)void respond(match,uci)}}/>
        <Player name={name+" (you)"} side={player} plus={diff} live={ready} label={ready?check?"Check · move":"Your move":colorName(player)}/>
        {review&&match&&<ReviewBoard match={match} turn={review} frame={frame} change={setFrame}
          again={saving||unsaved?undefined:()=>launch(match,review)}/>}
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
            <label className="tw-choice"><b>Skill to practice</b><span>{focusText}</span>
              <select value={focus.theme} onChange={e=>{chooseTheme(e.target.value);chooseIndex(0)}}>{profile.focuses.map(f=><option key={f.theme} value={f.theme}>{f.theme}{f.count?" ("+f.count+")":""}</option>)}</select>
              <ChevronDown size={17}/>
            </label>
            {mode==="round"?<div className="tw-source"><span>{starter.label}{seen.has(positionKey(starter.fen))?" · Seen before":""}</span>
            {focus.starts.length>1&&<button className="text-button" onClick={()=>chooseIndex((index+1)%focus.starts.length)}><RefreshCw size={14}/>Switch position</button>}</div>
              :<div className="tw-switch" aria-label="Play as" role="group">{(["w","b"] as Color[]).map(s=><button key={s} aria-pressed={side===s} onClick={()=>chooseSide(s)}><i className={"tw-color "+s}/>{colorName(s)}</button>)}</div>}
          </div>
          {mode==="round"?<div className="tt-mission">
            <div className="tw-eyebrow"><Target size={16}/>Your goal as {colorName(player)}</div>
            <h2>{starting.title}</h2><p>{starting.question}</p>
            <p>Play five moves of your own, unless the game ends sooner. Aim to avoid a major error on each key move. You don’t need to win.</p>
          </div>:<label className="tt-coach"><input type="checkbox" checked={coach} onChange={e=>setCoach(e.target.checked)}/>Coach me during play</label>}
          <button className="button primary tw-play" onClick={()=>launch()}><Play size={18} fill="currentColor"/>{mode==="round"?"Start drill":"Play"} as {colorName(player)}</button>
          <p className="tw-muted">{mode==="round"?"The first decision and later challenges can count. Hinted, forced and already-losing turns are unscored.":coach?"Get prompts without revealing a move. Only eligible replies to your chosen skill count.":"Play an untimed game. Review key decisions and the game result separately afterward."}</p>
          <Rules/>
          {due&&<button className="tt-due" onClick={()=>launch(due.card,due.turn)}><RotateCcw size={18}/><span><b>Try this position from memory</b><small>{retrySkill(due.card,due.turn)} · {tiers[due.card.tier].name} · {formatDate(dateKey(new Date(due.card.ended)))}</small></span></button>}
          <details><summary>How your twin plays</summary><p>{profile.styleDetail}</p><p>Stockfish chooses from strong moves that fit your habits and challenge the selected weakness. Higher tiers search deeper and allow fewer deviations. These levels have no fixed Elo.</p></details>
        </div>:running?<div className="tw-body">
          <div className="tw-between"><h2 role="status">{working&&<LoaderCircle size={20} className="spinning"/>}{turnLabel}</h2>
            <span className="tw-meta">{match.mode==="round"?decisions.length+" / "+roundLength+" moves":"Move "+fen.split(" ")[5]}</span></div>
          {drillMode&&<Ledger match={match}/>}
          {error?<div className="tw-note" role="alert"><h3>Stockfish paused</h3><p>Check your connection and retry from the current position.</p>
            <button className="button subtle" onClick={()=>void respond(match,pending?.uci)}><RotateCcw size={16}/>Retry</button></div>:
            ready&&(drillMode||coach)?<>
              <div className="tt-mission" aria-live="polite">
                <div className="tw-eyebrow"><Target size={16}/>{moveStatus} · {match.theme}</div>
                <h3>{!previous?starting.title:check||nextKey?question.title:"What changed?"}</h3>
                {previous&&<p><b>Twin played {previous.san}</b> · {previous.reason}</p>}
                {(!previous||check||nextKey||!previous.reason.endsWith("?"))&&<p>{!previous?starting.question:check||nextKey?question.question:"Can the Twin give check, take a piece or create a threat next?"}</p>}
                {drillMode&&<HintBox move={assist?.move} keyMove={nextKey&&!forced} reveal={!!assist?.show} failed={!!assist?.error} loading={!!assist?.loading} show={requestHint}/>}
              </div>
              {drillMode&&decisions.length<roundLength-1&&<details className="tt-predict">
                <summary>{guess?"Your prediction · "+guess:"Predict their reply (optional)"}</summary>
                <p>Choose a reply type before moving. This prediction never changes your score. A capture that gives check counts as check.</p>
                <div className="tw-switch">{predictions.map(x=><button key={x} aria-pressed={guess===x} onClick={()=>predict(x===guess?"":x)}>{x}</button>)}</div>
              </details>}
            </>:working?(drillMode||coach)&&<div className="tt-mission tt-thinking"><div className="tw-eyebrow">{match.theme}</div><h3>Picture the next move</h3><p>Can the Twin give check, make a capture or threaten a piece?</p></div>:<div className="tw-note"><h3>{match.theme}</h3><p>{match.cue}</p></div>}
          {drillMode&&lastDecision&&<div className="tt-last" role="status">
            <b>{decisionLabel(lastDecision)} · {lastDecision.grade?.verdict} · {decisionKind(lastDecision)}</b>
            <p>{whyCounted(match,lastDecision)}</p>
            {lastDecision.grade?.held!=null&&<p>{lastDecision.grade.best===lastDecision.uci?teachingPoint(lastDecision):<><b>Stockfish analysis</b> · {lastDecision.grade.explanation}</>}</p>}
            {peer&&lastDecision.grade?.prediction&&<p>{forecast(lastDecision.grade.prediction,peer)}</p>}
          </div>}
          {!drillMode&&<label className="tt-coach"><input type="checkbox" checked={coach} onChange={e=>setCoach(e.target.checked)}/>Coach me during play</label>}
          {!drillMode&&!!bookPly?.length&&<p className="tw-muted">From your own openings · {bookPly.map(decisionLabel).join(" · ")}</p>}
          {!previous&&<p className="tw-muted">Drag a piece or tap it, then tap its destination.</p>}
          {!drillMode&&!!previous&&<div className="tw-moves" aria-label="Recent moves">{match.turns.slice(-10).map((t,i)=><span key={i} className={t.grade?"own":""}>{decisionLabel(t)}</span>)}</div>}
          <div className="tw-between"><span className="tw-meta">{!drillMode?"Review after play":pressureScore.total?score(match):"No scored moves yet"}</span><button className="button subtle" disabled={working} onClick={()=>setStop(true)}><Flag size={15}/>{stopText}</button></div>
          {drillMode&&<Rules/>}
        </div>:done&&<div className="tw-body">
          <div className="tw-between"><h2>{done.outcome==="Complete"?"Round complete":done.outcome==="Stopped"?"Round stopped":done.outcome}</h2>
            <span className="tw-meta">{done.detail}</span></div>
          <Ledger match={match} select={i=>see(i)} selected={selected}/>
          {review?<><Debrief match={match} turn={review} compare={()=>see(selected,"suggested")} show={()=>setFrame({path:"played",step:1})}/>
            <button className="text-button" onClick={()=>see(undefined)}>Show final board</button></>:
            !!decisions.length&&<div className="tt-mission">
              <div className="tw-eyebrow">Your next step</div>
              <h3>{crucial>=0?"Revisit ":needsHelp>=0?"Try without help · ":passed>=0?"Explain why this worked · ":"Review "}{decisionLabel(focusTurn)}</h3>
              {crucial>=0&&<p>{focusTurn.grade?.explanation}</p>}
              {crucial<0&&needsHelp<0&&passed>=0&&<p>{teachingPoint(focusTurn)||focusTurn.grade?.explanation}</p>}
              <p>{crucial>=0?"Try again · ":""}{lesson?.question??goal(match.theme)[2]}</p>
              <div className="tw-actions">
                <button className="button primary" onClick={()=>see(recommended)}>Review this move</button>
                <button disabled={saving||!!unsaved} className="button subtle" onClick={()=>launch(match,decisions[recommended])}>Retry position</button>
              </div>
            </div>}
          {comparison&&<details><summary>Compare with your original game</summary>{comparison}</details>}
          <Rules/>
          {!drillMode&&!!bookPly?.length&&<p className="tw-muted">From your own openings · {bookPly.map(decisionLabel).join(" · ")}</p>}
          {unsaved&&!saving?<div role="alert"><p>Couldn’t save this result. Keep this tab open.</p><button className="button subtle" onClick={()=>void save(unsaved)}>Retry save</button> <button className="text-button" onClick={()=>{setUnsaved(undefined);setup()}}>Discard result</button></div>:<>
            {saving?<p role="status">Saving result…</p>:<p className="tw-saved"><Check size={15}/>{demo?"Saved for this demo session":"Saved in your practice log"}</p>}
            <div className="tw-actions">
              {drillMode&&focus.starts.length>1&&<button disabled={saving} className="button primary" onClick={newPosition}>{nextStart?"New position":"Next position"}</button>}
              <button disabled={saving} className="button subtle" onClick={()=>launch(match)}><RotateCcw size={16}/>Rematch</button>
              <button className="button subtle" disabled={saving} onClick={setup}>Change setup</button>
            </div>
          </>}
        </div>}
      </div>
    </div>
    {temporary&&<div className="tw-local"><span>Progress stays in this tab until you save it on this device.</span><button className="text-button" onClick={saveDevice}>Save on device</button></div>}
    <div className="tw-lower">
      <section className="tw-history">
        <div className="tw-between"><h2><Target size={19}/>Key moves</h2><span className="tw-meta">{tiers[level].name}</span></div>
        <h3>{focus.theme} · {drillMode?"Drills":"Full games"}</h3>
        <div className="tt-attempts">
          <div><span>New positions</span><b>{stats.fresh?stats.freshPassed+" of "+stats.fresh+" passed":"No scores yet"}</b></div>
          <div><span>Repeat attempts</span><b>{stats.repeats?stats.repeatPassed+" of "+stats.repeats+" passed":"No scores yet"}</b></div>
        </div>
        {stats.n>=2?<div className="tw-trend">{[["First",stats.first],["Latest",stats.recent]].map(([title,total])=><div key={title}><span>{title} {stats.n}</span>
          <progress max={stats.n} value={Number(total)} aria-label={title+" key moves passed"}/><b>{total}/{stats.n}</b></div>)}
            <p className="tw-muted">{stats.first===stats.recent?"You passed the same number of key moves in both groups.":stats.recent>stats.first?"You passed "+(stats.recent-stats.first)+" more in the latest group.":"You passed "+(stats.first-stats.recent)+" fewer in the latest group. Revisit the missed positions."}</p></div>:
          <p className="tw-muted">Play a key move without hints in {4-stats.fresh} more {stats.fresh===3?"new position":"new positions"} to compare your first and latest results.</p>}
        <p className="tw-muted">The trend uses up to five new positions per group, for this skill, tier and format. A board you’ve played before, even with a hint, goes under repeats. Only scored moves appear.</p>
        <Rules/>
      </section>
      <section className="tw-history"><div className="tw-between"><h2><Trophy size={19}/>Head to head</h2><span className="tw-meta">{tiers[level].name} · Full games</span></div>
        <div className="tw-record"><b>{stats.wins} <span>Won</span></b><b>{stats.draws} <span>Drawn</span></b><b>{stats.losses} <span>Lost</span></b></div>
        <h3>Recent sessions · All tiers</h3>
        {history.length?history.slice(0,historyLimit).map(row=><button disabled={running||saving||!!unsaved} key={row.id} className="tw-row" onClick={()=>reviewGame(row)}>
          <span>{tiers[row.tier].name} · {row.theme}<small>{formatDate(dateKey(new Date(row.ended)))} · {row.mode==="game"?"Full game":row.source}{row.outcome==="Stopped"?" · Ended early":""}</small></span><b>{row.mode==="game"?row.outcome+" · ":""}{score(row)}</b>
        </button>):<p className="tw-muted">After your first session, open it here to replay decisions and retry tough positions.</p>}
        {history.length>historyLimit&&<button className="text-button" onClick={()=>setHistoryLimit(limit=>limit+10)}>Show older sessions</button>}
      </section>
    </div>
    {confirmStop&&<Modal title={stopText+"?"} onClose={()=>setStop(false)}>
      <p>{error||!decisions.length?"This match will close without a result.":match?.mode==="game"?"This counts as a loss. You can still review your moves.":"Your moves will be saved. Only eligible key moves count. "+(match?score(match)+".":"")}</p>
      <div className="form-footer"><button className="button subtle" onClick={()=>setStop(false)}>Cancel</button><button className="button danger" onClick={end}>{stopText}</button></div>
    </Modal>}
  </section>
}
