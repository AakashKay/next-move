"use client";

import { useState } from "react";
import { ArrowRight, ChevronRight, Clock3, Crosshair, Plus, Puzzle, RotateCcw, SlidersHorizontal } from "lucide-react";
import { type Dashboard, type Game, categories, drills, formatDate } from "../lib/model";
import { clockSetting, gameOrder, matchingGap, opponentRating, playerRating, strength, thinkTime } from "../lib/metrics";
import { type GamePuzzle, nextPuzzle, reviewDue } from "../lib/puzzles";
import { Card } from "./dashboard";
import { EmptyState, Modal } from "./ui";

type Props = {
  data: Dashboard;
  openReview: (g: Game) => void;
  spar: (tag:string)=>void;
  drill: (tag: string) => void;
  openPuzzle: (id: string) => void;
};
type Selection = {title: string; games: Game[]; tag?: string};
type Group = Props & {
  games: Game[];
  show: (selection: Selection) => void;
};

const bands = {
  lower: "Lower rated",
  similar: "Similar rating",
  higher: "Higher rated",
  unknown: "Unknown",
};
const bandKeys = Object.keys(bands) as Array<keyof typeof bands>;
const forcing = ["Missed tactics", "Hanging pieces", "Calculation"];
// An exercise can come from a tagged game without testing the tagged skill.
const related:Record<string,string[]> = {
  "Missed tactics": ["Double attack","Mate in one","Mate in two","Forcing moves"],
  "Positional play": ["Active play"],
};
const cues:Record<string,string> = {
  "Hanging pieces":"A hanging piece can be taken without a fair trade. After each move, name the piece your opponent just attacked and who protects it.",
  "Missed tactics":"Look for a move that forces an answer. Check for attacks on the king first, then captures and attacks on two pieces.",
  "King safety":"Imagine your opponent gets another turn. Which check could they give, and where could your king escape?",
  "Opening principles":"Count how many knights and bishops are still on their starting squares. Can you bring one out while protecting the center?",
  "Time management":"Save a longer pause for moves that change what can be captured. Before you commit, name the strongest reply.",
  "Endgame technique":"Count how many turns the fastest pawn needs to reach the last rank. Can the other king get there in time?",
  "Calculation":"Picture three moves before you touch a piece. Name your choice, their strongest reply and what you would do next.",
  "Positional play":"Find your least useful piece. Pick a square where it would protect a teammate or threaten a target.",
};
const blank = {speed:"", side:"", band:"", opening:"", source:""};
const unique = (values:string[]) => [...new Set(values.filter(Boolean))].sort((a,b) => a.localeCompare(b, "en", {numeric:true}));
const percent = (n:number, total:number) => Math.round(100*n / total) + "%";
const gameCount = (n:number) => n + (n === 1 ? " game" : " games");
const record = (games:Game[]) => ["Win","Draw","Loss"].map(r => games.filter(g => g.result===r).length).join("–");
const range = (games:Game[]) => unique([games.at(-1)!.date, games[0].date]).map(day => formatDate(day,{day:"numeric",month:"short",year:"2-digit"})).join(" – ");
const isPuzzleGame = (g:Game, p:GamePuzzle) => g.id===p.gameId;
function sourceOf(data:Dashboard, game:Game) {
  const review = data.reviews[game.id];
  if (review && !review.assisted) return "personal";
  if (data.reports?.[game.id]) return "engine";
  return review ? "assisted" : "none";
}
const reviewLabels = {personal:"Open my review",engine:"Open engine report",assisted:"Open coaching notes",none:"Review game"};
const choices = (values:string[]) => unique(values).map(value => <option key={value}>{value}</option>);

function tagGroups(games:Game[], data:Dashboard) {
  return categories.map(tag => ({tag, games: games.filter(g => data.reviews[g.id]?.tags.includes(tag))}))
    .sort((a,b) => b.games.length-a.games.length);
}

function Evidence({selection, data, openReview, openPuzzle, drill, spar, close}:Props & {selection:Selection; close:()=>void}) {
  const [limit,setLimit] = useState(8);
  const {tag, games, title} = selection;
  return <Modal title={title} onClose={close}>
    <div className="ins-evidence">
      {tag && <div className="ins-drill">
        <strong>{drills[tag][0]} · {drills[tag][2]} min</strong>
        <p>{cues[tag]}</p><p>{drills[tag][1]}</p>
        <div className="inline-actions">{tag!=="Time management"&&<button type="button" className="button subtle" onClick={()=>{close();spar(tag)}}>Try against Twin <ArrowRight size={15}/></button>}
          <button type="button" className="text-button" onClick={() => {close(); drill(tag);}}><Plus size={15}/>Log drill</button></div>
      </div>}
      {tag && games.length>=2 && <p>Try the same idea in two games. Before revealing either lesson, replay each decision and say what the opponent could do next.</p>}
      {title==="Clock estimates" && <p>Times use your clock before and after the marked move, adjusted for the increment. Only games with both readings are included.</p>}
      <div className="ins-kicker">{gameCount(games.length)} · Newest first</div>
      {games.slice(0,limit).map(game => {
        const review = data.reviews[game.id];
        const time = thinkTime(game,review?.ply);
        return <article key={game.id}>
          <button type="button" className="ins-review" onClick={()=>{close(); openReview(game);}}>
            <span><strong>{game.opponent} {opponentRating(game)}</strong>
              <small>{formatDate(game.date)} · {game.color} · {clockSetting(game) || game.mode} · {game.opening}</small></span>
            <span className={"pill "+game.result.toLowerCase()}>{game.result}</span><ChevronRight size={16}/>
          </button>
          {review && (review.turningPoint || review.lesson || review.next) && <details>
            <summary>Reveal the game lesson</summary>
            <p>{review.turningPoint && <strong>{review.turningPoint} </strong>}{review.lesson || review.next}</p>
          </details>}
          {time && <small>{time.move} · ~{time.spent}s spent · {Math.floor(time.before/60)}m {Math.floor(time.before%60)}s available</small>}
          <div className="ins-actions">
            <button className="text-button" type="button" onClick={()=>{close(); openReview(game);}}>{reviewLabels[sourceOf(data,game)]}<ArrowRight size={14}/></button>
            {(data.puzzles ?? []).filter(p=>isPuzzleGame(game,p)).map(p=><button key={p.id} type="button" className="text-button" onClick={()=>{close(); openPuzzle(p.id);}}><Puzzle size={15}/>{reviewDue(data.puzzleResults[p.id])?"Recall move "+p.fen.split(" ")[5]:p.title}{p.switched?" · Switched sides":""}</button>)}
          </div>
        </article>;
      })}
      {games.length>limit && <button type="button" className="button subtle" onClick={()=>setLimit(limit+8)}>Show more games</button>}
    </div>
  </Modal>;
}

function Focus({games, data, openPuzzle, openReview, show}:Group) {
  const annotated = games.filter(g=>data.reviews[g.id]);
  const top = tagGroups(annotated,data)[0];
  const tactical = annotated.filter(g=>data.reviews[g.id].tags.some(tag=>forcing.includes(tag)));
  const combine = tactical.length > top.games.length;
  const examples = combine ? tactical : top.games;
  if (!examples.length) return <div className="panel"><EmptyState title="No mistakes tagged yet" text="Replay one game and tag the first decision you would change." action={<button type="button" className="button subtle" onClick={()=>openReview(games.find(g=>!data.reviews[g.id]) || games[0])}>Review a game</button>}/></div>;
  const title = combine ? "Check both sides’ forcing moves" : drills[top.tag][0];
  const themes = combine ? forcing : [top.tag];
  const candidates = (data.puzzles ?? []).filter(p=>!p.switched && examples.some(g=>isPuzzleGame(g,p)) &&
    themes.some(tag=>tag===p.theme || related[tag]?.includes(p.theme)));
  const puzzle = candidates.length ? nextPuzzle(data.puzzleResults,undefined,candidates) : undefined;
  const example = examples[0];
  const won = examples.filter(g=>g.result==="Win").length;
  return <section className="panel ins-focus">
    <div className="ins-ring" aria-hidden="true">
      <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44"/><circle cx="50" cy="50" r="44" pathLength={100} strokeDasharray={100*examples.length/annotated.length+" 100"}/></svg>
      <strong>{percent(examples.length,annotated.length)}</strong>
    </div>
    <div className="ins-message">
      <div className="ins-kicker"><Crosshair size={15}/> Practice focus</div>
      <h2>{title}</h2>
      <p>{combine ? "Missed tactics, loose pieces or calculation errors appeared in " : "The “"+top.tag+"” tag appeared in "}
        <b>{examples.length} of {annotated.length}</b> {annotated.length===1 ? "game" : "games"} with notes{won ? ", including "+won+(won===1?" win":" wins"):""}.
        {" "}{combine ? "Before moving, name your strongest check or capture and their best reply." : cues[top.tag]}</p>
    </div>
    <div className="ins-cta">
      {puzzle ? <button type="button" className="button primary" onClick={()=>openPuzzle(puzzle.id)}><Puzzle size={16}/>Solve position</button> :
        <button type="button" className="button primary" onClick={()=>openReview(example)}>Review position<ArrowRight size={15}/></button>}
      <button type="button" className="text-button" onClick={()=>show({games:examples, title, tag:combine ? undefined : top.tag})}>See {gameCount(examples.length)}<ChevronRight size={15}/></button>
    </div>
  </section>;
}

function Mistakes({games, data, show, openReview}:Group) {
  const [compare,setCompare] = useState(false);
  const notes = games.filter(g=>data.reviews[g.id]);
  const sources = notes.map(g=>sourceOf(data,g));
  const breakdown = (["personal","engine","assisted"] as const).map(key=>{
    const n = sources.filter(source=>source===key).length;
    const label = {personal:"saved review",engine:"engine report",assisted:"coach note"}[key];
    return n ? n+" "+label+(n===1?"":"s") : "";
  }).filter(Boolean).join(" · ");
  const n = Math.min(15, Math.floor(notes.length/2));
  const split = compare && n>=2;
  const sample = split ? notes.slice(0,n*2) : notes;
  const groups = tagGroups(sample,data);
  const recent = new Set(notes.slice(0,n));
  const max = split ? n : notes.length;
  const counts = groups.map(({tag,games:matches})=>{
    const count = split ? matches.filter(g=>recent.has(g)).length : matches.length;
    return {tag,matches,count,before:matches.length-count};
  });
  const changed = [...counts].sort((a,b)=>(b.count-b.before)-(a.count-a.before))[0];
  const summary = changed.count>changed.before
    ? "“"+changed.tag+"” rose from "+changed.before+" to "+changed.count+" games. "
    : "";
  return <Card className="ins-mistakes" title="Mistake categories"
    subtitle={split ? "Latest "+n+" vs previous "+n+" games with notes" : breakdown}
    action={n>=2 ? <button type="button" aria-pressed={split} className="button subtle ins-compare" onClick={()=>setCompare(!split)}>{split?"Show all":"Compare"}</button>:undefined}>
    {notes.length ? <>
      {split && <div className="ins-legend"><span><i/>{range(sample.slice(0,n))} · Latest</span><span><i/>{range(sample.slice(n))} · Previous</span></div>}
      <div className="ins-bars">
        {counts.map(({tag,matches,count,before})=>{
          return <button key={tag} type="button" disabled={!matches.length} onClick={()=>show({title:tag,games:matches,tag})}>
            <span className="ins-bar-label"><strong>{tag}</strong><span>{count}/{max}{split ? " vs "+before+"/"+max : " · "+percent(count,max)}</span><ChevronRight size={15}/></span>
            <span className="ins-track"><i style={{width:count*100/max+"%"}}/></span>
            {split && <span className="ins-track ins-before"><i style={{width:before*100/max+"%"}}/></span>}
          </button>;
        })}
      </div>
      <p className="ins-footnote">{split ? summary+"Compare games at the same time control against similar opponents. A drop means fewer games carried that tag." : "Each bar counts games with that issue, once per game. A game can have several tags. Pick a bar for a drill and replay examples."}</p>
    </> : <EmptyState title="No notes in this view" text="Add a review to start comparing your games." action={<button className="button subtle" type="button" onClick={()=>openReview(games[0])}>Review game</button>}/>}
  </Card>;
}

function Opponents({games, data, show}:Group) {
  const rows = bandKeys.map(key=>({key,games:games.filter(g=>strength(g)===key)}));
  const [lower,similar] = rows;
  const tagged = similar.games.filter(g=>data.reviews[g.id]);
  const common = tagGroups(tagged,data)[0];
  const caveat = lower.games.length > games.length/2 && games.length>1 ? "Most games were against lower-rated opponents. " : "";
  return <Card title="Opponent strength" subtitle={"Similar means within "+matchingGap+" rating points."}>
    <div className="ins-opponents">
      <div className="ins-stack" aria-hidden="true">{rows.map(r=><i className={"ins-"+r.key} style={{flex:r.games.length}} key={r.key}/>)}</div>
      <div className="ins-band ins-column"><span>Rating</span><span>Games</span><span>W–D–L</span></div>
      {rows.filter(r=>r.games.length).map(r=><button key={r.key} type="button" className="ins-band" onClick={()=>show({title:bands[r.key],games:r.games})}>
        <strong><i className={"ins-"+r.key}/>{bands[r.key]}</strong><span>{r.games.length}</span><span>{record(r.games)}</span><ChevronRight size={15}/>
      </button>)}
    </div>
    <p className="ins-footnote">{caveat}{common.games.length>=2
      ? <>{common.tag} came up in <b>{common.games.length} of {tagged.length}</b> games with notes against similar opponents. {tagged.length<5 && "Test that pattern in your next few games."}</>
      : similar.games.length<5 ? "Play a few more games close to your rating for a better comparison." : "Review your closest matchups to see which mistakes repeat."}</p>
  </Card>;
}

function Pace({games,data,openReview,show}:Group) {
  const timed = games.flatMap(g=>{
    const review = data.reviews[g.id];
    const time = review?.tags.length && thinkTime(g,review.ply);
    return time ? [{game:g,...time}] : [];
  }).sort((a,b)=>a.spent-b.spent);
  if (!timed.length) return null;
  const quick = timed.filter(t=>t.spent<5 && t.before>=60);
  const fastest = quick[0] ?? timed[0];
  return <section className="panel ins-pace">
    <div className="ins-kicker"><Clock3 size={16}/> Time at the turning point</div>
    <h2>~{fastest.spent}s on {fastest.move}</h2>
    <p>You had {Math.floor(fastest.before/60)}m {Math.floor(fastest.before%60)}s left against {fastest.game.opponent}. {quick.length
      ? "In "+quick.length+" of "+timed.length+" tagged positions you moved in under five seconds with at least a minute left."
      : "This was your quickest decision among the tagged positions with clock data."}</p>
    {fastest.spent<5 && fastest.before>=60 && <p className="ins-tempo">Replay this spot slowly. Before moving, name a reply that could spoil your plan.</p>}
    <div className="ins-actions">
      <button type="button" className="text-button" onClick={()=>openReview(fastest.game)}>Replay {fastest.move}<ArrowRight size={15}/></button>
      <button type="button" className="text-button" onClick={()=>show({title:"Clock estimates",games:timed.map(t=>t.game).sort(gameOrder)})}>All estimates<ChevronRight size={15}/></button>
    </div>
  </section>;
}

function Rating({games,openReview}:Group) {
  const [mode,setMode] = useState("");
  const [point,setPoint] = useState("");
  const modes = unique(games.map(g=>g.mode));
  const choice = modes.includes(mode) ? mode : modes.includes("rapid") ? "rapid" : modes[0];
  const rated = games.flatMap(game=>{
    const rating = playerRating(game);
    return game.mode===choice && rating ? [{game,rating}] : [];
  }).slice(0,35).reverse();
  const last = rated.at(-1);
  const delta = last ? last.rating-rated[0].rating : 0;
  const heights = rated.map(r=>r.rating);
  const min = Math.min(...heights)-5;
  const max = Math.max(...heights)+5;
  const dots = rated.map((r,i)=>({...r,x:100*i/Math.max(1,rated.length-1),y:100*(max-r.rating)/(max-min)}));
  const selected = dots.find(d=>d.game.id===point) || dots.at(-1);
  const line = dots.map(d=>d.x+","+d.y).join(" ");
  return <Card title="Rating trend" subtitle="Up to 35 games per time control"
    action={<select aria-label="Rating time control" value={choice} onChange={e=>setMode(e.target.value)}>{choices(modes)}</select>}>
    {rated.length>1 && selected && last ? <div className="ins-rating">
      <div><strong>{last.rating}</strong><span>{delta>0?"+":""}{delta} across {gameCount(rated.length)}</span></div>
      <div className="ins-line">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="ins-fade" x2="0" y2="1"><stop stopColor="#149574" stopOpacity=".24"/><stop offset="100%" stopColor="#149574" stopOpacity=".01"/></linearGradient></defs>
          <polygon points={"0,100 "+line+" 100,100"} fill="url(#ins-fade)"/>
          <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
        </svg>
        {dots.map(({game,rating,x,y})=><button key={game.id} type="button" aria-label={formatDate(game.date)+", "+game.opponent+", rating "+rating} aria-pressed={selected.game===game}
          style={{left:x+"%",top:y+"%",width:Math.min(12,100/(dots.length-1))+"%"}}
          onMouseEnter={()=>setPoint(game.id)} onClick={()=>setPoint(game.id)} onFocus={()=>setPoint(game.id)}/>)}
      </div>
      <div className="ins-dates"><span>{formatDate(rated[0].game.date)}</span><span>{formatDate(last.game.date)}</span></div>
      <button type="button" className="ins-point" onClick={()=>openReview(selected.game)}>
        <span><strong>{selected.rating} · {selected.game.opponent}</strong><small>{formatDate(selected.game.date)} · {selected.game.color} · {selected.game.result}</small></span><ChevronRight size={17}/>
      </button>
    </div> : <EmptyState title="More ratings needed" text="Compare two games with ratings in one time control to see a trend."/>}
  </Card>;
}

// Group standard first moves even when the PGN gives each variation a unique name.
function firstMoves(g:Game) {
  if (!g.pgn || /^\[FEN /im.test(g.pgn)) return;
  const pair = g.pgn.match(/(?:^|\n)\s*1\.\s*(N[acfh]3|[a-h][34])(?:\s*\{[^}]*\})?\s+(?:1\.\.\.\s*)?(N[acfh]6|[a-h][56])\b/);
  return pair && "1."+pair[1]+" "+pair[2];
}

function Openings({games,data,show}:Group) {
  const [limit,setLimit] = useState(5);
  const [method,setMethod] = useState("First moves");
  const byOpening = new Map<string,Game[]>();
  for (const g of games) {
    const label = method==="First moves" ? firstMoves(g) || g.opening : g.opening;
    const key = label + " · " + g.color;
    if (!byOpening.has(key)) byOpening.set(key,[]);
    byOpening.get(key)!.push(g);
  }
  const rows = [...byOpening].sort((a,b)=>b[1].length-a[1].length);
  return <Card title="Opening breakdown" subtitle="Select a line to replay its games."
    action={<select aria-label="Group openings by" value={method} onChange={e=>{setMethod(e.target.value); setLimit(5);}}><option>First moves</option><option>Opening name</option></select>}>
    <div className="ins-openings">
      <div className="ins-line-row ins-column"><span>Opening</span><span>Games</span><span>W–D–L</span></div>
      {rows.slice(0,limit).map(([title,matches])=>{
        const grouped = tagGroups(matches,data);
        const most = grouped[0];
        const topTags = grouped.filter(g=>g.games.length===most.games.length).map(g=>g.tag);
        return <button key={title} type="button" className="ins-line-row" onClick={()=>show({title,games:matches})}>
          <span><strong>{title}</strong><small>{most.games.length ? topTags.join(" · ")+" ("+most.games.length+(topTags.length>1?" each":"")+")" : "No mistakes tagged"}</small></span>
          <span>{matches.length}</span><span>{record(matches)}</span><ChevronRight size={16}/>
        </button>;
      })}
      {rows.length>5 && <button type="button" className="text-button" onClick={()=>setLimit(limit===5?rows.length:5)}>{limit===5?"Show all "+rows.length+" lines":"Show fewer lines"}</button>}
    </div>
  </Card>;
}

export function Insights(props:Props) {
  return <AccountInsights key={props.data.handle} {...props}/>;
}

function AccountInsights(props:Props) {
  const {data} = props;
  const [filters,setFilters] = useState(blank);
  const [selection,show] = useState<Selection|null>(null);
  const {speed,side,band,opening,source} = filters;
  const select = (field:keyof typeof blank) => ({
    value:filters[field],onChange:(e:{target:{value:string}})=>setFilters({...filters,[field]:e.target.value}),
  });
  const games = data.games.filter(g=>{
    return (!speed || speed==="mode:"+g.mode || speed==="clock:"+clockSetting(g))
      && (!side || g.color===side) && (!band || strength(g)===band) && (!opening || g.opening===opening)
      && (!source || source===sourceOf(data,g));
  }).sort(gameOrder);
  const modes = unique(data.games.map(g=>g.mode));
  const clocks = unique(data.games.map(clockSetting));
  const group = {...props,games,show};
  if (!data.games.length) return <div className="panel"><EmptyState title="No games yet" text="Log or import your first game in the game journal to start exploring patterns."/></div>;
  return <div className="insights">
    <div className="ins-filters">
      <SlidersHorizontal size={17} aria-hidden="true"/>
      <select aria-label="Time control" {...select("speed")}><option value="">All time controls</option>
        <optgroup label="Game type">{modes.map(m=><option key={m} value={"mode:"+m}>{m}</option>)}</optgroup>
        {!!clocks.length && <optgroup label="Clock">{clocks.map(c=><option key={c} value={"clock:"+c}>{c}</option>)}</optgroup>}
      </select>
      <select aria-label="Color" {...select("side")}><option value="">All colors</option><option>White</option><option>Black</option></select>
      <select aria-label="Opponent strength" {...select("band")}><option value="">All opponents</option>{bandKeys.map(key=><option key={key} value={key}>{bands[key]}</option>)}</select>
      <select aria-label="Opening" {...select("opening")}><option value="">All openings</option>{choices(data.games.map(g=>g.opening))}</select>
      <select aria-label="Notes" {...select("source")}><option value="">All notes</option><option value="personal">Saved reviews</option><option value="engine">Engine reports</option><option value="assisted">Coach notes</option><option value="none">Without notes</option></select>
      <span role="status">{gameCount(games.length)}</span>
      {Object.values(filters).some(Boolean) && <button type="button" className="text-button" onClick={()=>setFilters(blank)}><RotateCcw size={14}/>Reset</button>}
    </div>
    {games.length ? <>
      <Focus {...group}/>
      <div className="ins-grid"><Mistakes key={JSON.stringify(filters)} {...group}/><div className="ins-stack-cards"><Opponents {...group}/><Pace {...group}/></div></div>
      <div className="ins-grid"><Openings key={JSON.stringify(filters)} {...group}/><Rating {...group}/></div>
    </> : <div className="panel"><EmptyState title="No games match these filters" text="Try a different combination or show your full history." action={<button type="button" className="button subtle" onClick={()=>setFilters(blank)}>Clear filters</button>}/></div>}
    {selection && <Evidence {...props} selection={selection} close={()=>show(null)}/>}
  </div>;
}
