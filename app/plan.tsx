"use client";

import { useState } from "react";
import { ArrowRight, CalendarDays, Check, ChevronDown, ChevronRight, Clock3, Plus, Puzzle, RefreshCw } from "lucide-react";
import { type Dashboard, type Game, type CoachingWeek, type Activity, dateKey, formatDate, monday, parseDate, drills } from "../lib/model";
import { nextPuzzle, needsPractice } from "../lib/puzzles";
import { strength } from "../lib/metrics";
import { Card, patternCounts, weekLabel } from "./dashboard";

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
      {id:base+"warmup",date:day(0),theme:tag,type:"Drill",minutes:10,title:"Recall last week’s lesson",instructions:previous?.next || "Start with three positions from the puzzle room. Predict the reply to your first move before you play it.",next:"Try the same idea in a game and note where you hesitate."},
      {id:base+"focus",date:day(1),theme:tag,type:"Drill",minutes,title,instructions:step,next:"Write down the first clue you missed in each position."},
      {id:base+"review",date:day(3),theme:tag,type:"Study",minutes:15,title:"Replay a turning point",gameId:source?.id,instructions:source?"Against "+source.opponent+", find a second candidate before opening the best line. Test the opponent’s strongest reply on the board.":"Choose a recent rapid game, find the first decision you regret and try another move.",next:"Keep one short cue to use before your next move."},
      {id:base+"play",date:day(5),theme:tag,type:"Study",minutes:35,title:"Play a 15+10 rapid game",instructions:"Choose an opponent within 150 rating points. After the game, sync and check whether you caught the same threat this time.",next:"Review the game and tag the decision that mattered most."},
      {id:base+"test",date:day(6),theme:tag,type:"Drill",minutes:10,title:"Test your recall",instructions:"Retry any missed puzzles without hints. Look back at this week’s saved reviews and name one recurring mistake.",next:"Choose one habit to carry into the next week."}
    ]};
}

export function trainingPlan(data:Dashboard,week:string):CoachingWeek {
  const plan=scheduledPlan(data,week);
  // Add a targeted block for the newest incomplete studies without rewriting a logged session.
  const recent=data.games.filter(g=>data.reports[g.id] && g.pgn).slice(0,8);
  const queued=recent.filter(g=>!data.activities.some(a=>a.drill==="focus-"+g.id));
  const featured=queued.find(g=>data.reports[g.id].issues>0) || queued[0];
  if(!featured) return plan;
  const report=data.reports[featured.id];
  const action=data.reviews[featured.id]?.next || report.review.next;
  const theme=report.review.tags[0]||"Calculation";
  const add={id:"focus-"+featured.id,date:dateKey(),type:"Drill",title:"Decision vs "+featured.opponent,theme,minutes:8,gameId:featured.id,
    instructions:report.summary+" "+action,next:"Try this position tomorrow without the engine. Predict the reply before moving."};

  const repeats=recent.filter(g=>data.reports[g.id].review.tags.includes(theme)).length;
  return {...plan,focus:action||plan.focus,sample:(repeats?theme+" appeared in "+repeats+" of the last "+recent.length+" automatic reviews. ":"")+"Start with "+featured.opponent+" and compare your move with the strongest reply. Your planned sessions are still available.",
    sessions:[add,...plan.sessions,...recent.filter(g=>data.activities.some(a=>a.drill==="focus-"+g.id && a.date>=week)).map(g=>({...add,id:"focus-"+g.id,gameId:g.id,date:data.activities.find(a=>a.drill==="focus-"+g.id)!.date,title:"Decision vs "+g.opponent,instructions:data.reports[g.id].summary,theme:data.reports[g.id].review.tags[0]||"Calculation"}))]};
}

type PlanProps = {data:Dashboard;nav:(dest:string)=>void;review:(g:Game)=>void;log:(preset:Partial<Activity>)=>void;edit:(a:Activity)=>void};

export function PracticePlan({data,nav,review,log,edit}:PlanProps) {
  const [past,setPast]=useState(false);
  const today=dateKey(),week=monday();
  const program=trainingPlan(data,week);
  const plan=(past && data.coachingWeek)||program;
  const linked=(id:string)=>data.activities.find(a=>a.drill===id);
  const todo=plan.sessions.filter(s=>!linked(s.id));
  const done=plan.sessions.length-todo.length;
  const lead=todo.find(s=>s.date===today) || todo[0];
  const queue=data.puzzles.filter(p=>needsPractice(data.puzzleResults[p.id]));
  const target=nextPuzzle(data.puzzleResults,undefined,data.puzzles);
  const [selected,select]=useState<string|undefined>();
  const active=plan.sessions.find(s=>s.id===selected) || lead || plan.sessions[0];
  return <>
    <section className="plan-cover">
      <div className="focus-tag"><CalendarDays size={17}/>{weekLabel(plan.week)}</div>
      <h2>{past?"First week":done===plan.sessions.length?"Week complete":done+" of "+plan.sessions.length+" sessions complete"}</h2>
      <p>{plan.focus}</p>
      <progress aria-label="Weekly sessions" value={done} max={plan.sessions.length}/>
    </section>
    <div className="split-plan">
      <Card title="Session plan" action={data.coachingWeek && program.week!==data.coachingWeek.week?<button className="text-button" onClick={()=>{setPast(!past);select(undefined);}}>{past?"Current week":"First week"}</button>:undefined}>
        <div className="timeline">
          {plan.sessions.map(s=>{
            const game=data.games.find(g=>g.id===s.gameId);
            const recorded=linked(s.id), open=s===active;
            const match=data.puzzles.find(p=>p.gameId===s.gameId && !data.puzzleResults[p.id]?.solvedOn)||data.puzzles.find(p=>p.gameId===s.gameId);
            return <article className={(open?"selected ":"")+(recorded?"complete":"")} key={s.id}>
              <button type="button" className="session-info" onClick={()=>select(s.id)} aria-expanded={open}>
                <span className="session-date">{formatDate(s.date,{weekday:"short"})}<strong>{parseDate(s.date).getDate()}</strong></span>
                <span><strong>{s.title}</strong><em>{s.minutes} min · {s.theme}{s.date===today?" · Today":""}</em></span>
                {recorded?<Check size={18}/>:open?<ChevronDown size={17}/>:<ChevronRight size={17}/>}
              </button>
              {open&&<div className="session-body"><p>{s.instructions}</p><div className="inline-actions">
                {game && <button className="button subtle" onClick={()=>review(game)}>Review game</button>}
                {target && (match||s.type==="Puzzles" || s.id.endsWith("-test")||s.id.endsWith("-warmup"))&&<button className="button subtle" onClick={()=>nav("puzzles/"+(match?.id||target.id))}><Puzzle size={15}/>Solve</button>}
                {recorded?<button className="text-button" onClick={()=>edit(recorded)}>Edit session</button>:<button className="button primary" onClick={()=>log({title:s.title,type:s.type,minutes:s.minutes,theme:s.theme,next:s.next,drill:s.id})}><Plus size={15}/>Log session</button>}
              </div></div>}
            </article>;
          })}
        </div>
      </Card>
      <div className="plan-advice">
        <Card title={queue.length?"Retry without hints":"Up next on the board"} action={<RefreshCw size={18}/>}>
          <div className="lesson-copy">
            <p>{queue.length?queue.length+" positions still need a clean solve. Come back to the first move and name the threat.":"Play through your own positions, then revisit the ones that needed hints."}</p>
            {(queue.length?queue.slice(0,4):target?[target]:[]).map(p=><button key={p.id} className="retry-line" onClick={()=>nav("puzzles/"+p.id)}>{p.title}<ArrowRight size={16}/></button>)}
          </div>
        </Card>
        <Card title="Why this plan?"><div className="lesson-copy"><p>{plan.sample}</p>
          <p className="helper">Puzzle room solves count automatically. Enter only outside puzzles in the practice log to avoid counting them twice.</p>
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
