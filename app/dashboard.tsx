"use client";

import { useState, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, ArrowDownRight, Check, ChevronLeft, ChevronRight, Clock3, Crosshair, Flag, Plus, Puzzle, RefreshCw, Swords, Target, TrendingUp, BookOpen, BrainCircuit, ChessKnight } from "lucide-react";
import { Chess } from "chess.js";
import { categories, type Dashboard, type Game, type Goal, dateKey, drills, formatDate, parseDate } from "../lib/model";
import { clockSetting, playerRating, opponentRating, strength } from "../lib/metrics";
import { nextPuzzle, type GamePuzzle, needsPractice, recallDate, reviewDue } from "../lib/puzzles";
import { Piece } from "./piece";
import { EmptyState } from "./ui";

export function weekEnd(start: string) {
  const end = parseDate(start);
  end.setDate(end.getDate()+6);
  return dateKey(end);
}
export function weekLabel(week: string) {
  return formatDate(week) + " – " + formatDate(weekEnd(week));
}
export function inWeek(date: string, week: string) {
  return date >= week && date <= weekEnd(week);
}
export function patternCounts(games: Game[], data: Dashboard) {
  return categories.map(tag => ({
    tag, count: games.filter(game => data.reviews[game.id]?.tags.includes(tag)).length,
  })).sort((a,b) => b.count-a.count);
}
export function weeklyPuzzleResults(data: Dashboard, week: string) {
  const manual = data.activities.filter(entry => entry.type === "Puzzles" && inWeek(entry.date,week));
  const interactive = Object.values(data.puzzleResults);
  // Count each position once per week. Older journals only have first and latest dates.
  const solved = interactive.filter(entry => entry.weeks?.[week] ||
    (entry.solvedOn && inWeek(entry.solvedOn,week)) || (entry.lastSolvedOn && inWeek(entry.lastSolvedOn,week)));
  const played = new Set(solved);
  for (const entry of interactive) {
    if (entry.weeks?.[week] !== undefined || inWeek(entry.attemptedOn,week)) played.add(entry);
  }
  return {
    attempted: manual.reduce((sum,entry) => sum+entry.attempted,0) + played.size,
    solved: manual.reduce((sum,entry) => sum+entry.solved,0) + solved.length,
    firstTry: manual.reduce((sum,entry) => sum+entry.solved,0) + solved.filter(entry => entry.firstTry && inWeek(entry.attemptedOn,week)).length,
    interactiveSolved: solved.length,
  };
}
export function goalValue(goal: Goal, data: Dashboard) {
  if (goal.done && goal.metric === "Checklist") return goal.target;
  if (goal.metric === "Games reviewed") return data.games.filter(g => data.reviews[g.id] && !data.reviews[g.id].assisted && inWeek(data.reviews[g.id].reviewedOn || g.date,goal.week)).length;
  const week = data.activities.filter(s => inWeek(s.date,goal.week));
  if (goal.metric === "Puzzles solved") {
    const puzzles = weeklyPuzzleResults(data,goal.week);
    return puzzles.solved;
  }
  if (goal.metric === "Practice minutes") return week.reduce((total, entry) => total + entry.minutes, 0);
  return 0;
}

export function Card({title, subtitle, action, children, className = ""}: {title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string}) {
  return <section className={"panel " + className}>
    <header className="panel-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</header>
    {children}
  </section>;
}
export function Trend({data, mode}: {data: Dashboard; mode: string}) {
  const points = data.games.filter(g => g.mode === mode && g.rating != null).slice(0,35).reverse();
  if (points.length < 2) return <EmptyState title="More ratings needed" text="Import two rated games in the same time control to see a trend."/>;
  const ratings = points.map(p => p.rating!);
  const low = Math.min(...ratings) - 8;
  const high = Math.max(...ratings) + 8;
  const positions = ratings.map((rating,i) => [28 + i * 664/(ratings.length-1), 150 - (rating-low)*125/(high-low)]);
  const path = positions.map(([x,y],i) => (i===0 ? "M" : "L") + x + "," + y).join(" ");
  const delta = ratings.at(-1)! - ratings[0];
  return <div className="trend">
    <div className="rating-summary"><strong>{ratings.at(-1)}</strong><span><TrendingUp size={16}/> {delta > 0 ? "+" : ""}{delta} across {ratings.length} games</span></div>
    <svg viewBox="0 0 720 175" role="img" aria-label={"Rating from " + ratings[0] + " to " + ratings.at(-1)}>
      <defs><linearGradient id="trend-fill" x2="0" y2="1"><stop stopColor="#6ba68a" stopOpacity=".34"/><stop offset="100%" stopColor="#6ba68a" stopOpacity="0"/></linearGradient></defs>
      {[30,70,110,150].map(y => <line key={y} x1="24" x2="696" y1={y} y2={y} stroke="#e4e9df" strokeDasharray="4 5"/>)}
      <path d={path+" L692,155 L28,155 Z"} fill="url(#trend-fill)"/>
      <path d={path} fill="none" stroke="#397758" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/>
      {positions.filter((_,i) => i === 0 || i===positions.length-1).map(([x,y]) => <circle key={x} cx={x} cy={y} r="5" fill="#397758" stroke="white" strokeWidth="2"/>)}
    </svg>
    <div className="chart-dates"><span>{formatDate(points[0].date)}</span><span>{formatDate(points.at(-1)!.date)}</span></div>
  </div>;
}

export function Done({done}: {done: boolean}) { return done ? <span className="pill win"><Check size={14}/> Complete</span> : <span className="pill">In progress</span>; }

export function GameTable({games, data, onReview, compact=false}: {games:Game[];data:Dashboard;onReview:(game:Game)=>void;compact?:boolean}) {
  return <div className={"game-table"+(compact?" compact":"")}>
    {games.map(game => {
      const r = data.reviews[game.id];
      const elo = opponentRating(game);
      const time = clockSetting(game);
      const detail = r && !r.assisted ? "Reviewed" : data.reports[game.id] ? "Analyzed" : r?.assisted ? "Coach notes" : game.pgn?"Queued":"Review";
      return <button className="game-line" key={game.id} type="button" onClick={()=>onReview(game)} aria-label={"Review "+game.result.toLowerCase()+" vs "+game.opponent+" as "+game.color+", "+game.opening}>
        <span className={"game-side "+game.color.toLowerCase()} title={"Played as "+game.color}><Piece color={game.color==="White"?"w":"b"} type="p"/></span>
        <span className="game-name"><b>{game.opponent}</b>{elo && <small>{elo}</small>}<em>{game.opening}</em></span>
        <span className="game-time"><Clock3 size={14}/>{time || game.mode}</span>
        <span className={"pill "+game.result.toLowerCase()}>{game.result}</span>
        <span className="game-day">{formatDate(game.date)}</span>
        <span className="game-state">{!compact && detail}<ChevronRight size={16}/></span>
      </button>;
    })}
  </div>;
}

function PositionPreview({puzzle}:{puzzle:GamePuzzle}) {
  const position = new Chess(puzzle.fen);
  const squares = position.board().flat();
  if (position.turn()==="b") squares.reverse();
  return <div className="focus-board" aria-hidden="true">{squares.map((piece,i)=><span key={i} className={((i%8+Math.floor(i/8))%2?"shade":"light")}>{piece && <Piece type={piece.type} color={piece.color}/>}</span>)}</div>;
}

function Focus({data,nav}:{data:Dashboard;nav:(dest:string)=>void}) {
  const [offset,setOffset] = useState(0);
  const suggested = nextPuzzle(data.puzzleResults,undefined,data.puzzles);
  if(!suggested)return <section className="plan-cover onboarding-focus">
    <div className="focus-tag"><Crosshair size={16}/>Training focus</div>
    <h2>Spot the threat</h2>
    <p>Take five turns against your Twin. Before each move, say what your opponent could do next and how you’ll respond.</p>
    <div className="focus-controls"><button className="button focus-cta" onClick={()=>nav("sparring/drill")}>Try a 5-move drill</button>
    <button className="text-button" onClick={()=>nav("games")}>{data.games.length?"Review a game":"Add games"}</button></div>
  </section>;
  const remaining=data.puzzles.filter(p=>p.id!==suggested.id);
  const deck=[suggested,...remaining.filter(p=>!data.puzzleResults[p.id]?.solvedOn), ...remaining.filter(p=>data.puzzleResults[p.id]?.solvedOn)];
  const puzzle=deck[offset % deck.length];
  const start = ()=>nav("puzzles/"+puzzle.id);
  const side=puzzle.fen.split(" ")[1]==="b"?"Black":"White";
  const seen=data.puzzleResults[puzzle.id];
  const due=reviewDue(seen);
  const later=recallDate(seen);
  const cue=needsPractice(seen)?"Try without hints":due?"Recall due":later?"Revisit "+formatDate(later):offset?"Game puzzle":"Today’s focus";
  const title=due?"Find the move from memory":puzzle.title;
  return <section className="focus-card">
    <div className="focus-copy">
      <div className="focus-tag"><Crosshair size={16}/>{cue}</div>
      <h2>{title}</h2>
      <p>{due?"What changed on the board? Choose a move and predict the strongest reply.":puzzle.prompt}</p>
      <div className="focus-meta"><i className={side}/>{side} to move <span/> Move {puzzle.fen.split(" ")[5]}</div>
      <div className="focus-source">vs {puzzle.opponent} · {formatDate(puzzle.date)}{puzzle.switched?" · Switched sides":""}</div>
      <div className="focus-controls"><button type="button" className="button focus-cta" onClick={start}>{due?"Try again":seen?"Replay early":"Solve puzzle"}</button>
        {deck.length>1&&<><button type="button" className="round" aria-label="Previous drill" onClick={()=>setOffset((offset+deck.length-1)%deck.length)}><ChevronLeft size={17}/></button>
        <button type="button" className="round" aria-label="Next drill" onClick={()=>setOffset((offset+1)%deck.length)}><ChevronRight size={17}/></button></>}
      </div>
    </div>
    <button className="board-launch" type="button" aria-label={"Play "+title} onClick={start}><PositionPreview puzzle={puzzle}/></button>
  </section>;
}

function RatingCard({data,review,nav}:{data:Dashboard;review:(g:Game)=>void;nav:(dest:string)=>void}) {
  const [chosen,setChosen]=useState("");
  const [at,setAt]=useState<number>();
  const modes=[...new Set(data.games.map(g=>g.mode))];
  const mode=modes.includes(chosen)?chosen:modes.includes("rapid")?"rapid":modes[0]||"rapid";
  const sample=data.games.filter(g=>g.mode===mode).slice(0,40);
  const points=sample.filter(g=>playerRating(g)).reverse();
  const ys=points.map(g=>playerRating(g)!);
  const low=Math.floor((Math.min(...ys)-2)/10)*10;
  const high=Math.ceil((Math.max(...ys)+2)/10)*10;
  const last=ys.length-1;
  const delta=ys[last]-ys[0];
  const index=at!=null && at<=last?at:last;
  const x = (i:number)=>3+i*294/Math.max(1,last);
  const y = (n:number)=>7+87*(high-n)/(high-low);
  const line=ys.map((rating,i)=>(i?"L":"M")+x(i)+","+y(rating)).join(" ");
  return <section className="panel rating-card">
    <header><h2>Rating history</h2><select aria-label="Rating time control" value={mode} onChange={e=>{setChosen(e.target.value);setAt(undefined);}}>{(modes.length?modes:[mode]).map(m=><option key={m} value={m}>{m.charAt(0).toUpperCase()+m.slice(1)}</option>)}</select></header>
    {last>=0 && <div className="rating-now"><strong>{ys[index]}</strong>{last>0 && (at===undefined?<><span className={delta<0?"down":""}>{delta<0?<ArrowDownRight size={16}/>:<ArrowUpRight size={16}/>}{delta>0?"+":""}{delta}</span><small>over {ys.length} games</small></>:<small>{formatDate(points[index].date)} · vs {points[index].opponent}</small>)}</div>}
    {last>0?<div className="history">
      <div className="scale">{[high,(high+low)/2,low].map(n=><span key={n}>{n}</span>)}</div>
      <div className="plot">
        <svg viewBox="0 0 300 103" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="diffuse" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#3cb885" stopOpacity=".34"/><stop offset="100%" stopColor="#3cb885" stopOpacity=".028"/></linearGradient></defs>
          {[7,50.5,94].map(h=><line key={h} x1="0" x2="300" y1={h} y2={h} stroke="#dce6e1" strokeDasharray="3 4"/>)}
          <path d={line+" L297 103 H3Z"} fill="url(#diffuse)"/>
          <path d={line} fill="none" vectorEffect="non-scaling-stroke" stroke="#15916a" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/>
          {at!==undefined && <line x1={x(index)} x2={x(index)} y1={y(ys[index])} y2="103" stroke="#129269" strokeDasharray="3 2"/>}
        </svg>
        <span className="rating-point" style={{left:x(index)/3+"%",top:y(ys[index])*100/103+"%"}}/>
        <button type="button" className="chart-hover" aria-label="Rating by game. Use arrow keys to browse and enter to review." onMouseLeave={()=>setAt(undefined)} onBlur={()=>setAt(undefined)} onMouseMove={e=>{const r=e.currentTarget.getBoundingClientRect();setAt(Math.max(0,Math.min(last,Math.round(((e.clientX-r.left)/r.width*300-3)*last/294))))}} onKeyDown={e=>{if(e.key==="ArrowLeft" || e.key==="ArrowRight"){e.preventDefault();setAt(Math.min(last,Math.max(0,index+(e.key==="ArrowLeft"?-1:1))));}}} onClick={()=>review(points[index])}/>
        <div className="axis">{[0,...(last>3?[Math.round(last/2)]:[]),last].map(i=><span key={i}>{formatDate(points[i].date)}</span>)}</div>
      </div>
    </div>:<p className="helper">Add two games with ratings in this time control to see your trend.</p>}
    <button type="button" className="result-line" onClick={()=>nav("patterns")} aria-label="Compare results in Insights">
      {["Win","Draw","Loss"].map((r,i)=>{
        const n=sample.filter(g=>g.result===r).length;
        return <span key={r}><i/><b>{n}</b>{n===1?r:["Wins","Draws","Losses"][i]}</span>;
      })}<ArrowUpRight size={16}/>
    </button>
  </section>;
}

export function Overview({data,week,syncing,sync,nav,onReview,onGoal,onLog}:{
  data:Dashboard;week:string;syncing:boolean;sync:()=>void;nav:(v:string)=>void;
  onReview:(g:Game)=>void;onGoal:()=>void;onLog:()=>void;
}) {
  const goals=data.goals.filter(g=>g.week===week);
  const reviewed=data.games.filter(g=>data.reviews[g.id]).slice(0,30);
  const patterns=patternCounts(reviewed,data).filter(p=>p.count>0).slice(0,3);
  const puzzles=weeklyPuzzleResults(data,week);
  const revisits=data.puzzles.filter(p=>data.puzzleResults[p.id]?.firstTry===false);
  const recovered=revisits.filter(p=>{
    const r=data.puzzleResults[p.id];
    return r.lastClean && r.solvedOn && (r.lastSolvedOn||r.solvedOn)>r.attemptedOn;
  }).length;
  const practice=data.activities.filter(s=>inWeek(s.date,week));
  const similar=data.games.filter(g=>strength(g)==="similar");
  const fewer=data.games.filter(g=>strength(g)==="lower").length;
  const nextGame=data.games.find(g=>!data.reviews[g.id])||similar.find(g=>data.reviews[g.id]?.assisted)||data.games.find(g=>data.reviews[g.id]?.assisted);
  const [lesson, setLesson] = useState(0);
  const candidate=Array.from(new Set([...data.games.filter(g=>data.letters[g.id]||data.reports[g.id]),...similar,...data.games])).filter(g=>data.reviews[g.id]?.lesson);
  const game=candidate.length?candidate[lesson%candidate.length]:undefined;
  const link=(text:string,dest:string)=><button type="button" className="text-button" onClick={()=>nav(dest)}>{text}<ArrowRight size={15}/></button>;
  const minutes=practice.reduce((n,s)=>n+s.minutes,0);
  return <div className="home-grid">
    <Focus data={data} nav={nav}/>
    <RatingCard data={data} review={onReview} nav={nav}/>
    <Card className="recent-games" title="Recent games" action={link("All games","games")}>
      {data.games.length?<GameTable games={data.games.slice(0,5)} data={data} onReview={onReview} compact/>:<EmptyState title="Bring in your games" text={"Import the public game history for "+data.handle+" or add a game manually."} action={<button className="button subtle" disabled={syncing} onClick={sync}><RefreshCw className={syncing?"spinning":""} size={16}/>{syncing?"Syncing…":"Sync Chess.com"}</button>}/>}
      {nextGame && <button className="review-hint" type="button" onClick={()=>onReview(nextGame)}><BrainCircuit size={19}/><span>{data.reviews[nextGame.id]?"Explore the turning point":"Analyze your game"} vs <b>{nextGame.opponent}</b></span><ChevronRight size={16}/></button>}
    </Card>
    <Card title="Training this week" subtitle="Saved personal reviews, distinct puzzles solved and logged minutes" action={link("View plan","practice")} className="weekly">
      <div className="week-totals">
        {[[BookOpen,data.games.filter(g=>data.reviews[g.id] && !data.reviews[g.id].assisted && inWeek(data.reviews[g.id].reviewedOn || g.date,week)).length,"Reviews","games"],[Puzzle,puzzles.solved,"Puzzles","puzzles"],[Clock3,minutes,"Minutes","practice"]].map(([Icon,n,label,dest])=>{
          const Glyph=Icon as typeof Clock3;
          return <button key={String(label)} onClick={()=>nav(String(dest))}><Glyph size={19}/><strong>{String(n)}</strong>{String(label)}</button>;
        })}
      </div>
      {revisits.length>0&&<button type="button" className="recall-result" onClick={()=>nav("practice")}>
        <RefreshCw size={18}/><span><b>All-time recall · {recovered} of {revisits.length}</b><br/>After a first miss or hint, how many did you solve unaided on a later day? This uses your latest attempt.</span>
      </button>}
      <div className="week-sub"><h3>Weekly goals</h3><button className="icon-button" type="button" aria-label="Add weekly goal" onClick={onGoal}><Plus size={18}/></button></div>
      {goals.length?<div className="goals-preview">{goals.slice(0,3).map(goal=>{
        const value=goalValue(goal,data);
        return <button key={goal.id} className="goal-preview" onClick={()=>nav("goals")}><div><strong>{goal.title}</strong><span>{value>=goal.target?<Check size={16}/>:value+" / "+goal.target}</span></div><progress value={Math.min(value,goal.target)} max={goal.target} aria-label={goal.title}/></button>;
      })}</div>:<div className="goal-empty"><span><Flag size={19}/></span><div><strong>Set your first target</strong><p>Try two game reviews this week.</p><button className="text-button" onClick={onGoal}>Add a goal <ArrowRight size={15}/></button></div></div>}
      <div className="plan-bottom">{link("Manage goals","goals")}<button className="text-button" onClick={onLog}><Plus size={15}/>Log session</button></div>
    </Card>
    <Card title={game&&data.letters[game.id]?"AI coach":"Coach’s notebook"} className="notebook" action={candidate.length>1?<div className="inline-actions"><button className="icon-button outlined" aria-label="Previous lesson" onClick={()=>setLesson((lesson+candidate.length-1)%candidate.length)}><ChevronLeft size={16}/></button><button className="icon-button outlined" aria-label="Next lesson" onClick={()=>setLesson((lesson+1)%candidate.length)}><ChevronRight size={16}/></button></div>:undefined}>
      {game?<div className="lesson-copy"><div className="lesson-meta"><ChessKnight size={17}/>vs {game.opponent} · {formatDate(game.date)} · {data.reviews[game.id].assisted?"Coaching note":"Your review"}</div>
        <p>What was the turning point? Name a second move and the reply you’d expect.</p>
        <details key={game.id} className="notebook-lesson"><summary>Read the lesson</summary>
        <h3>{data.reviews[game.id].turningPoint || game.opening}</h3><p>{data.letters[game.id] || data.reviews[game.id].lesson}</p>
        {data.reviews[game.id].next&&<aside><Target size={19}/><span>{data.reviews[game.id].next}</span></aside>}
        </details>
        <div className="inline-actions"><button type="button" className="button subtle" onClick={()=>onReview(game)}>Explore position</button>{link("Ask your coach","coach")}</div></div>:<EmptyState title="Learn from your last game" text="Save a lesson in a review to revisit it here." action={link("Open journal","games")}/>}
    </Card>
    <Card title="Recurring mistakes" className="recurring" action={link("Insights","patterns")}>
      {patterns.length?<div className="issue-list">{patterns.map(({tag,count})=><button key={tag} onClick={()=>nav("patterns")} title={drills[tag][1]}><span>{tag}<b>{count} of {reviewed.length}</b></span><progress value={count} max={reviewed.length} aria-label={tag}/></button>)}</div>:<EmptyState title="No patterns yet" text="Tag a mistake in your game journal to start tracking it."/>}
      {fewer>data.games.length/2 && <button className="context-link" onClick={()=>nav("patterns")}><Swords size={19}/><span>{fewer} of {data.games.length} opponents were more than 150 points below you. Compare your {similar.length} closer matchups.</span></button>}
    </Card>
  </div>;
}
