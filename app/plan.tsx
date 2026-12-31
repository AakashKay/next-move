"use client";

import { useState } from "react";
import { ArrowRight, CalendarDays, Check, ChevronDown, ChevronRight, Clock3, Plus, Puzzle, Swords, BookOpen, BrainCircuit } from "lucide-react";
import { type Dashboard, type Game, type CoachingWeek, type Activity, dateKey, formatDate, monday, parseDate, drills } from "../lib/model";
import { nextPuzzle, recallDate, reviewDue, needsPractice } from "../lib/puzzles";
import { strength } from "../lib/metrics";
import { Card, inWeek, patternCounts, weekLabel } from "./dashboard";

function scheduledPlan(data:Dashboard, week:string):CoachingWeek {
  if(data.coachingWeek?.week===week) return data.coachingWeek;
  // Use the previous games as a baseline so the plan doesn't drift during the week.
  const prior = data.games.filter(g=>g.date<week && data.reviews[g.id] && (data.reviews[g.id].reviewedOn||g.date)<week).slice(0,20);
  const top=patternCounts(prior,data)[0];
  const tag=top?.count?top.tag:"Calculation";
  const [title,step,minutes]=drills[tag];
  const sample=prior.filter(g=>data.reviews[g.id]?.tags.includes(tag));
  const source=sample.find(g=>strength(g)==="similar") || sample[0] || prior[0];
  const previous=data.activities.filter(a=>a.date<week && a.next)[0];
  function day(n:number) { const dt=parseDate(week); dt.setDate(dt.getDate()+n);return dateKey(dt); }
  const base="plan-"+week+"-";
  return {week,focus:title,sample:sample.length?tag+" appeared in "+sample.length+" of your last "+prior.length+" reviews before this week. Watch for it in your next two games.":"Save a game review and tag mistakes to personalize future plans.",
    sessions:[
      {id:base+"warmup",date:day(0),theme:tag,type:"Drill",minutes:10,title:"Recall last week’s lesson",instructions:previous?.next || "Try one position without hints. Predict their reply, then explain why your move works. If you have no puzzles yet, try a 5-move drill.",next:"Try the same idea in a game and note where you hesitate."},
      {id:base+"focus",date:day(1),theme:tag,type:"Drill",minutes,title,instructions:tag==="Calculation"?"Compare two moves. For each one, picture their best reply and what you would play next. Now test your prediction on the board.":step,next:"Write down the first clue you missed in each position."},
      {id:base+"review",date:day(3),theme:tag,type:"Study",minutes:15,title:"Replay a turning point",gameId:source?.id,instructions:source?"Against "+source.opponent+", find a second candidate before opening the best line. Test the opponent’s strongest reply on the board.":"Choose a recent rapid game, find the first decision you regret and try another move.",next:"Keep one short cue to use before your next move."},
      {id:base+"play",date:day(5),theme:tag,type:"Study",minutes:35,title:"Play a 15+10 rapid game",instructions:"Start with 15 minutes and add 10 seconds after each move. Refresh after the game and find one moment where you used this week’s lesson.",next:"Review the game and tag the decision that mattered most."},
      {id:base+"test",date:day(6),theme:tag,type:"Drill",minutes:10,title:"Test your recall",instructions:"Retry any missed puzzles without hints. Look back at this week’s saved reviews and name one recurring mistake.",next:"Choose one habit to carry into the next week."}
    ]};
}

export function trainingPlan(data:Dashboard,week:string):CoachingWeek {
  const plan=scheduledPlan(data,week);
  // Add a targeted block for the newest incomplete studies without rewriting a logged session.
  const recent=data.games.filter(g=>data.reports[g.id] && g.pgn).slice(0,8);
  const logged=(g:Game)=>data.activities.find(a=>a.drill==="focus-"+g.id);
  const featured=recent.find(g=>!logged(g)&&data.reports[g.id].issues>0);
  const finished=data.games.filter(g=>{const a=logged(g);return data.reports[g.id]&&a&&inWeek(a.date,week)&&a.date<=dateKey()});
  function block(g:Game){
    const entry=logged(g);
    const report=data.reports[g.id];
    return {id:"focus-"+g.id,date:entry?.date||dateKey(),type:"Drill",title:"Decision vs "+g.opponent,theme:report.review.tags[0]||"Calculation",minutes:entry?.minutes||8,gameId:g.id,
      instructions:entry?report.summary:"Pause before your original move. Choose two possible moves, predict the strongest reply to each, then compare your idea with the game.",
      next:"Retry this position on a later day without help. Explain what your move prevents."};
  }
  const sessions=[...(featured?[block(featured)]:[]),...plan.sessions,...finished.map(block)];
  if(!featured) return {...plan,sessions};
  const theme=block(featured).theme;
  const repeats=recent.filter(g=>data.reports[g.id].review.tags.includes(theme)).length;
  return {...plan,focus:theme+" · Compare two moves against "+featured.opponent+" and explain which one survives the reply.",
    sample:(repeats?theme+" appeared in "+repeats+" of your last "+recent.length+" automatic reviews. ":"")+"Extra sessions use decisions from recent games. Log one to see the next suggestion. Your weekly target stays the same.",sessions};
}

type PlanProps = {data:Dashboard;nav:(dest:string)=>void;review:(g:Game)=>void;log:(preset:Partial<Activity>)=>void;edit:(a:Activity)=>void};

export function PracticePlan({data,nav,review,log,edit}:PlanProps) {
  const [past,setPast]=useState(false);
  const today=dateKey(),week=monday();
  const program=trainingPlan(data,week);
  const plan=(past && data.coachingWeek)||program;
  const linked=(id:string)=>data.activities.find(a=>a.drill===id);
  const todo=plan.sessions.filter(s=>!linked(s.id));
  // A new engine review can suggest an extra session even after the weekly plan is complete.
  const scheduled=plan.sessions.filter(s=>!s.id.startsWith("focus-"));
  const done=scheduled.filter(s=>linked(s.id)).length;
  const lead=todo.find(s=>s.date===today) || todo[0];
  const due=data.puzzles.filter(p=>reviewDue(data.puzzleResults[p.id],today));
  const nextDate=data.puzzles.map(p=>recallDate(data.puzzleResults[p.id])).filter((d):d is string=>!!d&&d>today).sort()[0];
  const target=nextPuzzle(data.puzzleResults,undefined,data.puzzles);
  const [selected,select]=useState<string|undefined>();
  const active=plan.sessions.find(s=>s.id===selected) || lead || plan.sessions[0];
  const train=target && (!data.puzzleResults[target.id]||reviewDue(data.puzzleResults[target.id],today)) ? target : undefined;
  const recall=train && reviewDue(data.puzzleResults[train.id],today);
  const replay=data.games.find(g=>g.id===train?.gameId&&g.pgn)
    ||data.games.find(g=>g.id===active?.gameId&&g.pgn)||data.games.find(g=>g.pgn&&data.reviews[g.id]);
  const theme=train?.theme || active?.theme || "";
  const twinFocus=theme==="Time management"?"Calculation":theme==="Active play"?"Positional play":theme==="Recaptures"||drills[theme]?theme:theme?"Missed tactics":"";
  const twin=()=>nav("sparring/drill"+(twinFocus?"/"+encodeURIComponent(twinFocus):""));
  return <>
    <section className="plan-cover">
      <div className="focus-tag"><CalendarDays size={17}/>{weekLabel(plan.week)}</div>
      <h2>{past?"First week":done===scheduled.length?"Week complete":done+" of "+scheduled.length+" planned sessions complete"}</h2>
      <p>{plan.focus}</p>
      <progress aria-label="Weekly sessions" value={done} max={scheduled.length||1}/>
    </section>
    {!past&&<section className="panel lesson-path" aria-label="Today’s lesson">
      <header><h2>Today’s lesson</h2>
        <span>{due.length?due.length+(due.length===1?" puzzle due":" puzzles due"):nextDate?"Next recall · "+formatDate(nextDate):"Practice in order"}</span>
      </header>
      <div className="lesson-steps">
        {train&&<button type="button" onClick={()=>nav("puzzles/"+train.id)}>
          <Puzzle size={19}/><span><b>{needsPractice(data.puzzleResults[train.id])?"Retry without hints":recall?"Recall the idea":"Find a move"}</b>
          <span>{!recall&&train.title+" · "}{train.switched?"Switch sides · ":""}{train.fen.split(" ")[1]==="w"?"White":"Black"} to move. {!recall&&train.goal==="mate-one"?"Explain why the king cannot escape.":"Predict the reply before you move."}</span></span>
        </button>}
        {replay&&<button type="button" onClick={()=>review(replay)}>
          <BookOpen size={19}/><span><b>Replay vs {replay.opponent}</b>
          <span>Compare your move with another choice. What did your opponent get to do?</span></span>
        </button>}
        <button type="button" onClick={twin}>
          <Swords size={19}/><span><b>Try five moves</b>
          <span>{twinFocus&&!recall?twinFocus+" · ":""}Face your Twin. Name the threat before each turn and retry a missed decision.</span></span>
        </button>
        {!train&&!replay&&<button type="button" onClick={()=>nav("games")}>
          <BookOpen size={19}/><span><b>Bring in a game</b><span>Import a game to build puzzles from your own decisions.</span></span>
        </button>}
      </div>
    </section>}
    <div className="split-plan">
      <Card title="Session plan" action={data.coachingWeek && program.week!==data.coachingWeek.week?<button className="text-button" onClick={()=>{setPast(!past);select(undefined);}}>{past?"Current week":"First week"}</button>:undefined}>
        <div className="timeline">
          {plan.sessions.map(s=>{
            const game=data.games.find(g=>g.id===s.gameId);
            const recorded=linked(s.id), open=s===active;
            const match=nextPuzzle(data.puzzleResults,undefined,data.puzzles.filter(p=>p.gameId===s.gameId));
            return <article className={(open?"selected ":"")+(recorded?"complete":"")} key={s.id}>
              <button type="button" className="session-info" onClick={()=>select(s.id)} aria-expanded={open}>
                <span className="session-date">{formatDate(s.date,{weekday:"short"})}<strong>{parseDate(s.date).getDate()}</strong></span>
                <span><strong>{s.title}</strong><em>{s.id.startsWith("focus-")?"Extra · ":""}{s.minutes} min · {s.theme}{s.date===today?" · Today":""}</em></span>
                {recorded?<Check size={18}/>:open?<ChevronDown size={17}/>:<ChevronRight size={17}/>}
              </button>
              {open&&<div className="session-body"><p>{s.instructions}</p><div className="inline-actions">
                {game && <button className="button subtle" onClick={()=>review(game)}>Review game</button>}
                {target && (match||s.type==="Puzzles" || s.id.endsWith("-test")||s.id.endsWith("-warmup"))&&<button className="button subtle" onClick={()=>nav("puzzles/"+(match?.id||target.id))}><Puzzle size={15}/>Solve</button>}
                {!match&&!game&&s.type==="Drill"&&s.theme!=="Time management"&&<button type="button" className="button subtle" onClick={()=>nav("sparring/drill"+(s.theme==="Recaptures"||drills[s.theme]?"/"+encodeURIComponent(s.theme):""))}><Swords size={15}/>5-move drill</button>}
                {recorded?<button className="text-button" onClick={()=>edit(recorded)}>Edit session</button>:<button className="button primary" onClick={()=>log({title:s.title,type:s.type,minutes:s.minutes,theme:s.theme,next:s.next,drill:s.id})}><Plus size={15}/>Log session</button>}
              </div></div>}
            </article>;
          })}
        </div>
      </Card>
      <div className="plan-advice">
        <Card title="How to test yourself" action={<BrainCircuit size={20}/>}>
          <div className="lesson-copy">
            <p>Say your plan out loud before checking the answer. “I want to play ___ because if they ___, I can ___.”</p>
            <aside><Check size={17}/><span>On another day, try the position without hints. Can you still explain why the move works?</span></aside>
            {due.length>0&&<div className="lesson-recalls"><b>Due for review</b>
              {due.slice(0,3).map(p=><button type="button" key={p.id} className="retry-line" onClick={()=>nav("puzzles/"+p.id)}>Move {p.fen.split(" ")[5]} · {p.fen.split(" ")[1]==="w"?"White":"Black"} vs {p.opponent}{p.switched?" · Switched sides":""}</button>)}
            </div>}
          </div>
        </Card>
        <Card title="Why this plan?"><div className="lesson-copy"><p>{plan.sample}</p>
          <p className="helper">Puzzle results and Twin rounds save automatically. Use Log session for the weekly checklist and record only extra time or outside puzzles.</p>
          <button className="text-button" onClick={()=>nav("patterns")}>Compare games<ArrowRight size={15}/></button>
        </div></Card>
      </div>
    </div>
  </>;
}

export function SessionFeedback({entry,data,nav,close}:{entry:Activity;data:Dashboard;nav:(dest:string)=>void;close:()=>void}) {
  const focus=entry.theme && drills[entry.theme];
  const missed=entry.attempted-entry.solved;
  const followup=entry.next || (missed>0?"Revisit the "+missed+" missed "+(missed===1?"position":"positions")+" tomorrow without hints. Predict the strongest reply first.":focus?focus[1]:"Use the next game to test one idea from this session. Save a review before checking the result with the engine.");
  const related=data.activities.filter(a=>a.id!==entry.id && a.date<=entry.date && a.theme===entry.theme && a.attempted>0).slice(0,3);
  const total=related.reduce((n,a)=>n+a.attempted,0);
  const prior=related.reduce((n,a)=>n+a.solved,0);
  return <div className="feedback-summary">
    <span className="mini-label"><Clock3 size={16}/>{entry.minutes} min · {entry.title}</span>
    {!!entry.attempted && <p><strong>{entry.solved} / {entry.attempted} solved</strong> · {Math.round(100*entry.solved/entry.attempted)}% {total>0&&" · Previous "+(entry.theme||"general")+" sessions "+Math.round(100*prior/total)+"% ("+prior+"/"+total+")"}</p>}
    <h3>Next practice</h3><p>{followup}</p>
    <div className="inline-actions">
      <button className="button primary" onClick={()=>{close();nav("practice");}}>Open plan <ArrowRight size={16}/></button>
      <button className="button subtle" onClick={close}>Done</button>
    </div>
  </div>;
}

// Compare observed recurrence around first use, holding the chosen mistake tag constant.
export function StudyEvidence({data, sessions}:{data:Dashboard;sessions:Activity[]}) {
  const themes=[...new Set(sessions.map(s=>s.theme).filter(Boolean))];
  const [choice,choose]=useState("");
  const theme=themes.includes(choice)?choice:themes[0];
  if(!theme) return <div className="study-evidence"><b>Measure a skill</b><p>Choose a theme when you log practice here. Compare how often that mistake appears before and after your first session.</p></div>;
  const work=sessions.filter(s=>s.theme===theme);
  const first=work.at(-1)!.date;
  const reviewed=data.games.filter(g=>data.reviews[g.id] && !data.reviews[g.id].assisted);
  const before=reviewed.filter(g=>g.date<first).slice(0,10);
  const after=reviewed.filter(g=>g.date>first).slice(0,10);
  function row(games:Game[],label:string) {
    const matches=games.filter(g=>data.reviews[g.id].tags.includes(theme)).length;
    return <div><span>{label}</span><progress max={games.length||1} value={matches} aria-label={label+" "+theme}/><b>{games.length?matches+" / "+games.length:"—"}</b></div>;
  }
  return <div className="study-evidence">
    {themes.length>1?<select aria-label="Compare study theme" value={theme} onChange={e=>choose(e.target.value)}>{themes.map(t=><option key={t}>{t}</option>)}</select>:<b>{theme}</b>}
    <small>Games with this mistake · first session {formatDate(first)}</small>
    {row(before,"Before")}{row(after,"After")}
    <p>{before.length>=3 && after.length>=3?"Lower is better. Opponents and time controls may also have changed.":"Use at least three personal reviews on each side of the first session to spot a pattern."}</p>
  </div>;
}
