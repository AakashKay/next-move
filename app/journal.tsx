"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { BrainCircuit, BarChart3, BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight, CircleHelp, CloudDownload, Crosshair, Database, Flag, LayoutDashboard, Library, Link2, Menu, Plus, Puzzle, RefreshCw, Search, Settings, Target, Upload, X } from "lucide-react";
import { type Activity, type Dashboard, type Game, type Goal, type PuzzleResult, type Resource, dateKey, drills, empty, formatDate, monday, parseDate, validHandle } from "../lib/model";
import { Card, Done, GameTable, Overview, goalValue, patternCounts, weekLabel, weeklyPuzzleResults } from "./dashboard";
import { ActivityForm, GameForm, GoalForm, ImportForm, ResourceForm, ReviewForm, type Write } from "./forms";
import { Insights } from "./insights";
import { PracticePlan, SessionFeedback, StudyEvidence } from "./plan";
import { PuzzleRoom } from "./puzzle-room";
import { nextPuzzle, needsPractice, type PuzzleOutcome } from "../lib/puzzles";
import { download, EmptyState, Field, Modal, parsePgn } from "./ui";

import { AutoQueue, NewLesson } from "./auto-queue";
import type { AutoReport } from "../lib/auto-review";
import { Mentor } from "./mentor";
import { MotionSettings } from "./motion-settings";

const views = [
  { key:"overview", label:"Overview", icon:LayoutDashboard },
  { key:"games", label:"Game journal", icon:BookOpen },
  { key:"patterns", label:"Insights", icon:BarChart3 },
  { key:"coach", label:"Coach", icon:BrainCircuit },
  { key:"practice", label:"Practice plan", icon:Crosshair },
  { key:"puzzles", label:"Puzzles", icon:Puzzle },
  { key:"goals", label:"Weekly goals", icon:Flag },
  { key:"resources", label:"Courses & tools", icon:Library },
  { key:"account", label:"Account settings", icon:Link2 },
];
const descriptions: Record<string,string> = {
  coach:"Choose a question, predict the reply and test your idea on the board.",
  games:"Analyze a game with Stockfish, try a different move and save your lesson.",
  patterns:"Compare decisions across opponents, openings and time controls.",
  practice:"Your weekly schedule, personal drills and session history.",
  puzzles:"Play the critical moves from your own games.",
  goals:"Choose a target you can measure and check your progress each week.",
  resources:"Track what you use, what it costs, and which skills actually improve.",
  account:"Manage your public game feed and export your training journal.",
};
type Dialog =
  | { type:"game" | "review"; game?:Game }
  | { type:"activity"; entry?:Activity; preset?:Partial<Activity> }
  | { type:"goal"; goal?:Goal }
  | { type:"resource"; resource?:Resource }
  | { type:"feedback"; entry:Activity }
  | { type:"import" };

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, body === undefined ? {cache:"no-store"} : {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "The journal is temporarily unavailable.");
  return data as T;
}

export default function Journal() {
  const [data,setData] = useState<Dashboard>(empty);
  const [ready,setReady] = useState(false);
  const [loadError,setLoadError] = useState("");
  const [view,setView] = useState("overview");
  const [puzzleId,setPuzzleId] = useState("");
  const [week,setWeek] = useState("");
  const [dialog,setDialog] = useState<Dialog | null>(null);
  const [syncing,setSyncing] = useState(false);
  const [syncError,setSyncError] = useState("");
  const [notice,setNotice] = useState("");
  const [mobile,setMobile] = useState(false);
  const [draft,setDraft] = useState(empty.handle);
  const [accountBusy,setAccountBusy] = useState(false);
  const [search,setSearch] = useState("");
  const [gameFilter,setGameFilter] = useState("All reviews");
  const [gameMode,setGameMode] = useState("All time controls");
  const [limit,setLimit] = useState(25);
  const [practiceFilter,setPracticeFilter] = useState("All sessions");

  const syncLock = useRef(false);
  useEffect(()=>{try{document.documentElement.dataset.motion=localStorage.getItem("next-move-motion")||"smooth";}catch{}},[]);
  const autoTried = useRef("");
  const weekStart = view==="overview" ? monday() : week || monday();

  const saved = useCallback((handle:string,id:string,report:AutoReport)=>{
    setData(current=>{
      if(current.handle!==handle||current.reports[id]||!current.games.some(g=>g.id===id))return current;
      const reports={...current.reports,[id]:report};
      const puzzles=[...current.games.flatMap(g=>reports[g.id]?.puzzles||[]),...current.puzzles.filter(p=>!p.id.startsWith("auto-"))];
      return {...current,reports,puzzles,reviews:{...current.reviews,[id]:current.reviews[id]||report.review}};
    });
  },[]);
  const load = useCallback(async () => {
    const journal = await api<Dashboard>("/api/journal");
    setData(current => {
      if(current.handle!==journal.handle)return journal;
      const puzzleResults = {...current.puzzleResults,...journal.puzzleResults};
      for (const result of Object.values(current.puzzleResults)) {
        if (result.solvedOn && !puzzleResults[result.id]?.solvedOn) puzzleResults[result.id] = result;
      }
      return {...journal,puzzleResults};
    });
    setLoadError("");
    return journal;
  }, []);

  const refresh = useCallback(async (handle: string, quiet = false, history = false) => {
    if (!handle || syncLock.current) return;
    syncLock.current = true; setSyncing(true); setSyncError("");
    try {
      const result=await api<{added:number;cached?:boolean}>("/api/sync",{username:handle,manual:!quiet,history});
      await load();
      if (!quiet) setNotice(result.cached ? "Your game feed is up to date." : result.added ? result.added + " new games imported." : "Sync complete. No new games found.");
    } catch (error) {
      setSyncError((error instanceof Error ? error.message : "Chess.com sync did not finish.") + " You can import a PGN or try again.");
    } finally { syncLock.current = false; setSyncing(false); }
  },[load]);

  function nav(dest: string) {
    const [section,puzzle] = dest.split("/");
    if (!views.some(item => item.key===section)) return;
    setView(section);
    if(section==="goals" && view!=="goals") setWeek(monday());
    if (section==="puzzles") {
      const id=puzzle || nextPuzzle(data.puzzleResults,undefined,data.puzzles)?.id||"";
      setPuzzleId(id);
      dest=id?"puzzles/"+id:"puzzles";
    }
    setMobile(false);
    if (window.location.hash.slice(1) !== dest) window.location.assign("#"+dest);
    window.scrollTo({top:0});
  }
  useEffect(() => {
    const route = () => {
      const [key,puzzle] = window.location.hash.slice(1).split("/");
      setView(views.some(item => item.key===key) ? key : "overview");
      if (key==="puzzles") setPuzzleId(puzzle || "");
    };
    const initialRoute = requestAnimationFrame(()=>{route();setWeek(monday());});
    window.addEventListener("hashchange",route);
    Promise.resolve().then(load).then(journal => setDraft(journal.handle)).catch(error => setLoadError(error.message)).finally(() => setReady(true));
    return () => {cancelAnimationFrame(initialRoute);window.removeEventListener("hashchange",route);};
  },[load]);

  useEffect(() => {
    if (ready && view==="puzzles" && !puzzleId && data.puzzles.length) {
      window.location.replace("#puzzles/"+nextPuzzle(data.puzzleResults,undefined,data.puzzles)?.id||"");
    }
  },[ready,view,puzzleId,data.puzzleResults,data.puzzles]);
  useEffect(() => {
    if (!ready || !data.handle || loadError || autoTried.current === data.handle) return;
    autoTried.current = data.handle;
    if (Date.now()-data.synced > 5*60*1000) queueMicrotask(()=>void refresh(data.handle,true));
  },[data.handle,data.synced,loadError,ready,refresh]);

  useEffect(() => {
    if (!ready || !data.handle || loadError) return;
    const onFocus = () => {
      if (!document.hidden && !accountBusy && Date.now()-data.synced >= 5*60*1000) void refresh(data.handle,true);
    };
    window.addEventListener("focus",onFocus);
    return () => {window.removeEventListener("focus",onFocus);};
  },[ready,loadError,data.handle,data.synced,refresh,accountBusy]);

  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""),4500);
    return () => clearTimeout(timeout);
  },[notice]);

  const sync = () => void refresh(data.handle);
  const review = (game: Game) => setDialog({type:"review",game});
  const write: Write = async (kind,id,payload,remove) => {
    await api("/api/journal",{profile:data.handle,kind,id,data:payload,remove});
    await load();
    if (kind==="activity" && !remove && dialog?.type==="activity" && !dialog.entry) {
      setDialog({type:"feedback",entry:payload as Activity});
      return;
    }
    setDialog(null);
    setNotice(remove ? "Entry deleted." : "Saved to your journal.");
  };
  async function recordPuzzle(id: string, outcome: PuzzleOutcome) {
    const {progress} = await api<{progress:PuzzleResult}>("/api/journal",{
      profile:data.handle,kind:"puzzle", id, data:{outcome,date:dateKey()},
    });
    setData(current => current.handle===data.handle?({...current,puzzleResults:{...current.puzzleResults,[id]:progress}}):current);
  }
  async function importPgn(text: string, color: string) {
    const games = await parsePgn(text,data.handle,color);
    const keys = new Set(data.games.flatMap(g => g.url ? [g.id,g.url] : [g.id]));
    let added = 0;
    for (const game of games) {
      if (keys.has(game.id) || (game.url && keys.has(game.url))) continue;
      await api("/api/journal",{profile:data.handle,kind:"game",id:game.id,data:game});
      keys.add(game.id); if (game.url) keys.add(game.url);
      added++;
    }
    await load();
    setDialog(null);
    setNotice(added ? added + " PGN games imported." : "These games are already in your journal.");
  }
  async function updateAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const handle = draft.trim().toLowerCase();
    if (!validHandle(handle)) { setSyncError("Enter a valid Chess.com username."); return; }
    setAccountBusy(true); setSyncError(""); autoTried.current = handle;
    try {
      await api("/api/journal",{kind:"settings",id:"account",data:{handle}});
      await load();
      await refresh(handle);
      setSearch(""); setGameFilter("All reviews");setGameMode("All time controls");
      nav("overview");
    } catch (error) { setSyncError(error instanceof Error ? error.message : "Could not update the account."); }
    finally { setAccountBusy(false); }
  }

  const filteredGames = data.games.filter(g => {
    const query = search.trim().toLowerCase();
    return (!query || [g.opponent,g.opening,g.result,g.color,g.notes||"",data.reviews[g.id]?.lesson||"",...(data.reviews[g.id]?.tags||[])].some(value => value.toLowerCase().includes(query)))
      && (gameMode==="All time controls" || g.mode===gameMode)
      && (gameFilter==="All reviews" || (gameFilter==="Reviewed" ? !!data.reviews[g.id] && !data.reviews[g.id].assisted : !data.reviews[g.id] || !!data.reviews[g.id].assisted));
  });
  const modes = [...new Set(data.games.map(g => g.mode))].sort();
  const topDrills = patternCounts(data.games.slice(0,30),data).filter(row => row.count).slice(0,3);
  const latestAction = data.activities.find(entry => entry.next);
  const latestReview = data.games.filter(g => data.reviews[g.id]?.next && !data.reviews[g.id].assisted).sort((a,b) =>
    (data.reviews[b.id].reviewedOn || b.date).localeCompare(data.reviews[a.id].reviewedOn || a.date))[0];
  const reviewAction = latestReview && data.reviews[latestReview.id];
  const reviewIsNewer = latestReview && reviewAction && (!latestAction || (reviewAction.reviewedOn || latestReview.date) >= latestAction.date);
  const nextAction = reviewIsNewer ? reviewAction.next : latestAction?.next;
  const goalRows = data.goals.filter(goal => goal.week===weekStart);

  function shiftWeek(delta: number) {
    const day = parseDate(weekStart);
    day.setDate(day.getDate()+delta*7);
    setWeek(dateKey(day));
  }
  function toggleGoal(goal: Goal) {
    void write("goal",goal.id,{...goal,done:!goal.done}).catch(error => setNotice(error.message));
  }

  const current = views.find(item => item.key===view) || views[0];
  const formTitle = dialog?.type==="feedback" ? "Session saved" : dialog?.type==="review" ? "Review vs " + dialog.game?.opponent :
    dialog?.type==="game" ? (dialog.game ? "Edit game" : "Log a game") :
    dialog?.type==="import" ? "Import PGN games" : dialog?.type==="activity" ? (dialog.entry ? "Edit practice session" : "Log practice") :
    dialog?.type==="goal" ? (dialog.goal ? "Edit weekly goal" : "Add weekly goal") :
    dialog?.type==="resource" ? (dialog.resource ? "Edit course or tool" : "Add a course or tool") : "";

  const selectedPuzzle=data.puzzles.find(p=>p.id===puzzleId) || nextPuzzle(data.puzzleResults,undefined,data.puzzles);
  const retryCount=data.puzzles.filter(p=>needsPractice(data.puzzleResults[p.id])).length;
  const linkedGame=selectedPuzzle && data.games.find(g=>g.id===selectedPuzzle.gameId || (!!g.url&&g.url===selectedPuzzle.url));
  const profile=data.games[0]?.pgn?.match(data.games[0].color==="White"?/^\[White "([^"]+)"\]/m:/^\[Black "([^"]+)"\]/m)?.[1];
  const display=profile?.toLowerCase()===data.handle?profile:data.handle||"Connect account";
  function menu(keys:string[]) {
    return keys.map(key=>{
      const {label,icon:Icon}=views.find(v=>v.key===key)!;
      return <button key={key} type="button" className={view===key?"active":""} aria-current={view===key?"page":undefined} onClick={()=>nav(key)}><Icon size={19}/>{label}{key==="puzzles" && retryCount>0 && <small>{retryCount}</small>}</button>;
    });
  }
  if(ready && !loadError && !data.handle) return <main className="onboarding">
    <section className="intro-card"><div className="intro-photo"><div className="brand"><span className="logo"/>Next Move</div></div>
      <div className="intro-copy"><h1>Train from your games</h1>
        <p>Connect a public Chess.com username. Stockfish will find decisions worth revisiting and turn them into your first practice plan.</p>
        <form onSubmit={updateAccount}>
          <Field label="Chess.com username"><input name="username" autoComplete="off" required maxLength={32} placeholder="Enter your username" value={draft} onChange={e=>setDraft(e.target.value)}/></Field>
          {syncError&&<p role="alert" className="form-error">{syncError}</p>}
          <button className="button primary" disabled={accountBusy}>{accountBusy?"Connecting…":"Connect and analyze"}</button>
        </form>
        <small>This local preview shares one journal on this machine. Only public games are imported. No Chess.com password is needed.</small>
      </div>
    </section>
  </main>;
  return <div className="shell">
    {mobile && <button type="button" className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobile(false)}/>}
    <aside className={"sidebar " + (mobile ? "sidebar-open" : "")}>
      <button type="button" className="brand" onClick={()=>nav("overview")}><span className="logo"/>Next Move</button>
      <nav aria-label="Workspace"><div className="nav-kicker">Workspace</div>{menu(["overview","games","patterns"])}</nav>
      <nav aria-label="Training"><div className="nav-kicker">Training</div>{menu(["coach","puzzles","practice","goals","resources"])}</nav>
      <div className="sidebar-bottom">
        <button className={"account-nav "+(view==="account"?"active":"")} onClick={()=>nav("account")}><Settings size={19}/>Settings</button>
        <button className="profile-link" onClick={()=>nav("account")}><span className="profile-badge">{display.slice(0,2).toUpperCase()}<i className={data.synced?"active":""}/></span><span><b>{display}</b><small>Chess.com{data.synced?" linked":""}</small></span><ChevronRight size={15}/></button>
      </div>
    </aside>
    <main className="main">
      <div className="toolbar">
        <div className="crumb">
          <button className="icon-button mobile-menu" aria-label="Open navigation" type="button" onClick={()=>setMobile(true)}><Menu size={23}/></button>
          <div className="mobile-logo"><span className="logo"/>Next Move</div>
          {view==="overview"?<div className="heading"><h1>Training overview</h1><p>{ready && formatDate(dateKey(),{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</p></div>:<div className="section-crumb"><current.icon size={18}/>{current.label}</div>}
        </div>
        <div className="toolbar-actions">
          {view==="goals"&&<div className="week-control"><button type="button" aria-label="Previous week" onClick={()=>shiftWeek(-1)}><ChevronLeft size={15}/></button><span><CalendarDays size={15}/>{weekLabel(weekStart)}</span><button type="button" aria-label="Next week" onClick={()=>shiftWeek(1)}><ChevronRight size={15}/></button></div>}
          <button type="button" className="button subtle sync-button" disabled={syncing||!ready} onClick={sync} aria-label={syncing?"Syncing games":"Sync games"} title={data.synced?"Last sync "+new Date(data.synced).toLocaleString():"Sync games"}><RefreshCw size={16} className={syncing?"spinning":""}/><span>{syncing?"Syncing…":"Sync games"}</span></button>
          {view==="overview" && <button className="button primary quick-log" onClick={()=>setDialog({type:"activity"})}><Plus size={18}/>Log practice</button>}
        </div>
      </div>
      <AutoQueue data={data} key={data.handle} saved={saved} busy={dialog?.type==="review" || accountBusy} open={()=>nav("games")}/>
      <div className="content" key={view+"-"+data.handle}>
        {loadError && <div className="banner" role="alert"><CircleHelp size={18}/><span>{loadError}</span><button className="text-button" onClick={() => void load().catch(error => setLoadError(error.message))}>Retry</button></div>}
        {syncError && view!=="account" && <div className="banner" role="status"><CircleHelp size={18}/><span>{syncError}</span><button className="text-button" onClick={() => setDialog({type:"import"})}>Import PGN</button><button className="icon-button" aria-label="Dismiss sync message" onClick={() => setSyncError("")}><X size={17}/></button></div>}
        {!ready && <div className="loading-state" role="status"><RefreshCw className="spinning" size={22}/>Opening your journal…</div>}
        {ready && !loadError && <>
        {view==="overview" && <div className="mobile-heading"><h1>Training overview</h1><p>{formatDate(dateKey(),{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</p></div>}
        {view!=="overview" && <header className="view-header"><div><h1>{current.label}</h1><p>{descriptions[view]}</p></div>
          {view==="games" && <div className="inline-actions"><button className="button subtle" onClick={() => setDialog({type:"import"})}><Upload size={16}/> Import PGN</button><button className="button primary" onClick={() => setDialog({type:"game"})}><Plus size={17}/> Log game</button></div>}
          {view==="practice" && <div className="inline-actions">
            <button className="button subtle" onClick={() => nav("puzzles")}><Puzzle size={16}/> Solve puzzles</button>
            <button className="button primary" onClick={() => setDialog({type:"activity"})}><Plus size={18}/> Log practice</button>
          </div>}
          {view==="goals" && <button className="button primary" onClick={() => setDialog({type:"goal"})}><Plus size={18}/> Add goal</button>}
          {view==="resources" && <button className="button primary" onClick={() => setDialog({type:"resource"})}><Plus size={18}/> Add resource</button>}
        </header>}
        {view==="overview" && <Overview data={data} week={weekStart} syncing={syncing} sync={sync} nav={nav} onReview={review} onGoal={() => {setWeek(monday());setDialog({type:"goal"});}} onLog={() => setDialog({type:"activity"})}/>}
        {view==="games" && <Card title="All games" subtitle={data.games.length + (data.games.length === 1 ? " recorded game" : " recorded games")}>
          <div className="filters"><label className="search"><Search size={17}/><input aria-label="Search games" placeholder="Search games or mistakes" value={search} onChange={event => {setSearch(event.target.value);setLimit(25);}}/></label>
          <select aria-label="Filter review status" value={gameFilter} onChange={event => {setGameFilter(event.target.value);setLimit(25);}}><option>All reviews</option><option>Needs review</option><option>Reviewed</option></select>
          <select aria-label="Filter time control" value={gameMode} onChange={event => {setGameMode(event.target.value);setLimit(25);}}><option>All time controls</option>{modes.map(mode => <option key={mode}>{mode}</option>)}</select></div>
          {filteredGames.length ? <><GameTable games={filteredGames.slice(0,limit)} data={data} onReview={review}/>
          {filteredGames.length > limit && <div className="panel-foot"><button className="button subtle" onClick={() => setLimit(limit+25)}>Show more games</button></div>}</> :
          <EmptyState title={data.games.length ? "No matching games" : "Your game log is empty"} text={data.games.length ? "Try another search or filter." : "Sync Chess.com, import a PGN, or log a game to start reviewing."}
            action={!data.games.length && <button className="button subtle" onClick={() => setDialog({type:"import"})}><Upload size={17}/> Import PGN</button>}/>}
        </Card>}
        {view==="coach" && <Mentor data={data} nav={nav} review={review} solve={id=>nav("puzzles/"+id)}/>}
        {view==="patterns" && <Insights data={data} openReview={review} openPuzzle={id=>nav("puzzles/"+id)} drill={tag=>{
          const [title,instructions,minutes]=drills[tag];
          setDialog({type:"activity",preset:{title,minutes,theme:tag,type:"Drill",drill:tag,next:instructions}});
        }}/>}
        {view==="puzzles" && <PuzzleRoom pack={data.puzzles} id={selectedPuzzle?.id||""} results={data.puzzleResults}
          open={id => nav("puzzles/"+id)} record={recordPuzzle}
          review={linkedGame ? ()=>review(linkedGame) : undefined}/>}
        {view==="practice" && <>
          <NewLesson data={data} nav={nav} review={review}/>
          <PracticePlan data={data} nav={nav} review={review} log={preset=>setDialog({type:"activity",preset})} edit={entry=>setDialog({type:"activity",entry})}/>
          {nextAction && <Card title="Your next action" subtitle={reviewIsNewer ? "From your review vs " + latestReview.opponent : "From " + latestAction?.title}>
            <div className="next-action"><p>{nextAction}</p><button className="button primary" onClick={() => setDialog({type:"activity",preset:{title:nextAction.slice(0,150)}})}><Plus size={16}/> Log this practice</button></div>
          </Card>}
          <Card title="Personalized drills" subtitle={topDrills.length ? "Based on tagged mistakes in your latest 30 games" : "Starter drills until you tag mistakes in your games"}>
            <div className="drills-grid">{(topDrills.length ? topDrills : [{tag:"Hanging pieces",count:0},{tag:"Missed tactics",count:0},{tag:"Endgame technique",count:0}]).map(({tag,count}) => {
              const [title,instructions,minutes] = drills[tag];
              const completed = data.activities.filter(a => a.drill===tag).length;
              return <article className="drill" key={tag}><div className="metric-icon green"><Target size={18}/></div><div className="mini-label">{tag}</div><h3>{title}</h3><p>{instructions}</p>
                <div className="drill-meta"><span>{minutes} min</span>{count>0 && <span>{count} tagged games</span>}{completed>0 && <span>{completed} sessions</span>}</div>
                <button className="button subtle" onClick={() => setDialog({type:"activity",preset:{type:"Drill",title,minutes,theme:tag,drill:tag}})}><Plus size={16}/> Log drill</button></article>;
            })}</div>
          </Card>
          <Card title="Activity over time" subtitle="Practice minutes and puzzle results over the last six weeks">
            <div className="activity-trend">{Array.from({length:6},(_,i) => {
              const start = parseDate(monday());
              start.setDate(start.getDate()-(5-i)*7);
              const end = new Date(start);
              end.setDate(end.getDate()+6);
              const rows = data.activities.filter(a => a.date>=dateKey(start) && a.date<=dateKey(end));
              const puzzles = weeklyPuzzleResults(data,dateKey(start));
              return { week:dateKey(start), minutes:rows.reduce((sum,row) => sum+row.minutes,0), ...puzzles };
            }).map(row => <div className="activity-week" key={row.week}><strong>{formatDate(row.week)}</strong><span>{row.minutes} min</span><span>{row.attempted ? row.solved+"/"+row.attempted+" puzzles" : "—"}</span></div>)}</div>
          </Card>
          <Card title="Practice log" subtitle={data.activities.length+" sessions"} action={<select aria-label="Filter sessions" value={practiceFilter} onChange={e => setPracticeFilter(e.target.value)}><option>All sessions</option><option>Puzzles</option><option>Study</option><option>Drill</option></select>}>
            {data.activities.some(a => practiceFilter==="All sessions" || a.type===practiceFilter) ?
              <div className="table-wrap"><table><thead><tr><th>Session</th><th>Date</th><th>Time</th><th>Result</th><th>Next action</th></tr></thead>
              <tbody>{data.activities.filter(a => practiceFilter==="All sessions" || a.type===practiceFilter).map(a => <tr key={a.id}>
                <td><button className="text-button" onClick={() => setDialog({type:"activity",entry:a})}>{a.title}</button><small>{a.type}{a.theme && " · "+a.theme}</small></td>
                <td className="nowrap">{formatDate(a.date)}</td><td>{a.minutes} min</td><td>{a.type==="Puzzles" ? a.solved+"/"+a.attempted+" solved" : "—"}</td><td>{a.next || "—"}</td>
              </tr>)}</tbody></table></div> : <EmptyState title="No sessions in this view" text="Log a puzzle session, a lesson, or a drill to track your practice."/>}
          </Card>
        </>}
        {view==="goals" && <Card title={weekLabel(weekStart)} subtitle={goalRows.length ? goalRows.filter(g => goalValue(g,data)>=g.target).length+" of "+goalRows.length+" goals complete" : "No goals for this week yet"}>
          {goalRows.length ? <div className="goal-list">{goalRows.map(goal => {
            const value = goalValue(goal,data);
            return <article className="goal-row" key={goal.id}><div className="metric-icon green"><Flag size={19}/></div><div><button className="text-button" onClick={() => setDialog({type:"goal",goal})}>{goal.title}</button><p>{goal.metric === "Checklist" ? "Manual checklist" : value+" / "+goal.target+" · "+goal.metric}</p><progress value={Math.min(value,goal.target)} max={goal.target}/></div><Done done={value>=goal.target}/>
            {goal.metric==="Checklist" && <button aria-label={goal.done ? "Mark incomplete" : "Mark complete"} className="icon-button outlined" onClick={() => toggleGoal(goal)}>{goal.done ? <RefreshCw size={16}/> : <Check size={16}/>}</button>}</article>;
          })}</div> : <EmptyState title="Set a measurable target" text="Try reviewing three games or solving 20 puzzles this week." action={<button className="button primary" onClick={() => setDialog({type:"goal"})}><Plus size={17}/> Add a weekly goal</button>}/>}
        </Card>}
        {view==="resources" && <Card title="Subscriptions and courses" subtitle="Compare the last 10 personal reviews before and after you first studied a theme. Same-day games are excluded.">
          {data.resources.length ? <div className="resource-grid">{data.resources.map(resource => {
            const sessions = data.activities.filter(a => a.resource===resource.id);
            const minutes = sessions.reduce((sum,a) => sum+a.minutes,0);
            const attempts = sessions.reduce((sum,a) => sum+a.attempted,0);
            const solved = sessions.reduce((sum,a) => sum+a.solved,0);
            return <article key={resource.id} className="resource"><div className="resource-top"><div className="metric-icon gold"><Library size={19}/></div><span className="pill">{resource.status}</span></div><h3>{resource.name}</h3>
              <div className="helper">{resource.type}{resource.cost ? " · "+resource.cost : ""}</div><p>{resource.notes || "Add a note on what improved after using this resource."}</p>
              <div className="drill-meta"><span>{sessions.length} sessions</span><span>{minutes} min</span>{attempts>0 && <span>{solved}/{attempts} puzzles</span>}</div>
              <StudyEvidence data={data} sessions={sessions}/>
              <div className="resource-top"><span className="pill">{resource.decision}</span><button className="text-button" onClick={() => setDialog({type:"resource",resource})}>Edit notes</button></div>
              <button className="button subtle" onClick={()=>setDialog({type:"activity",preset:{resource:resource.id,theme:sessions[0]?.theme}})}><Plus size={16}/>Log practice</button></article>;
          })}</div> : <EmptyState title="Track the tools you actually use" text="Add Chess.com Platinum or another course, then link your practice sessions and record what helped." action={<button className="button subtle" onClick={() => setDialog({type:"resource"})}><Plus size={17}/> Add resource</button>}/>}
        </Card>}
        {view==="account" && <div className="account-layout">
          <Card title="Chess.com game feed" subtitle="Imports public standard-chess games by username." action={<span className={"pill "+(data.synced ? "win" : "")}>{data.synced ? "Linked" : "Ready to link"}</span>}>
            <div className="account-body">
              <form onSubmit={updateAccount}><Field label="Chess.com username"><input required maxLength={32} value={draft} onChange={e => setDraft(e.target.value)}/></Field><button className="button primary" disabled={accountBusy || syncing}><Link2 size={16}/> Save and sync</button></form>
              <p className="helper">{data.synced ? "Last successful sync · "+new Date(data.synced).toLocaleString() : "No successful sync yet"}</p>
              <p className="helper">The first sync reads up to three monthly archives. Opening or refocusing the app can trigger another check. Stockfish works through them automatically, one at a time.</p>
              <p className="helper">Each username has a separate journal. Switch back to recover your previous profile.</p>
              {syncError && <p className="form-error" role="alert">{syncError}</p>}
              <div className="inline-actions"><button className="button subtle" onClick={sync} disabled={syncing}><RefreshCw size={16}/> Sync now</button><button className="button subtle" onClick={() => setDialog({type:"import"})}><Upload size={16}/> Import PGN</button></div>
              <p className="helper affiliation">Next Move is an independent app and is not affiliated with Chess.com.</p>
            </div>
          </Card>
          <div className="account-stack"><MotionSettings/>
          <Card title="Your journal data" subtitle="Export your games, reviews, practice log, goals, and resource notes.">
            <div className="account-body"><div className="metric-icon green"><Database size={20}/></div><p>Journal entries are stored in the configured D1 database. Keep exports private.</p>
              <button className="button subtle" onClick={() => download("next-move-journal.json",JSON.stringify(data,null,2),"application/json")}><CloudDownload size={17}/> Export journal</button></div>
          </Card></div>
        </div>}
        </>}
        <footer className="site-footer"><span>Next Move</span><span>Private chess training journal</span></footer>
      </div>
    </main>
    <nav aria-label="Shortcuts" className="mobile-dock">
      {["overview","games","puzzles","coach","practice"].map((key,index)=>{
        const Icon=views.find(v=>v.key===key)!.icon;
        return <button key={key} className={view===key?"active":""} onClick={()=>nav(key)}><Icon size={20}/>{["Home","Games","Puzzles","Coach","Practice"][index]}</button>;
      })}
    </nav>
    {dialog && <Modal key={dialog.type} title={formTitle} wide={dialog.type==="review"} onClose={() => setDialog(null)}>
      {dialog.type==="feedback" && <SessionFeedback entry={dialog.entry} data={data} close={()=>setDialog(null)} nav={nav}/>}
      {dialog.type==="game" && <GameForm game={dialog.game} write={write}/>}
      {dialog.type==="import" && <ImportForm onImport={importPgn}/>}
      {dialog.type==="review" && dialog.game && <ReviewForm game={dialog.game} review={data.reviews[dialog.game.id]} write={write} onEdit={() => setDialog({type:"game",game:dialog.game})}/>}
      {dialog.type==="activity" && <ActivityForm entry={dialog.entry} preset={dialog.preset} resources={data.resources} write={write}/>}
      {dialog.type==="goal" && <GoalForm goal={dialog.goal} week={weekStart} write={write}/>}
      {dialog.type==="resource" && <ResourceForm resource={dialog.resource} write={write}/>}
    </Modal>}
    {notice && <div className="toast" role="status"><Check size={18}/>{notice}<button className="icon-button" aria-label="Dismiss notification" onClick={() => setNotice("")}><X size={17}/></button></div>}
  </div>;
}
