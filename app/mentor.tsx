"use client";
import { useMemo, useState } from "react";


import { Chess } from "chess.js";
import { ArrowRight, BookOpen, BrainCircuit, ChevronDown, ChevronLeft, ChevronRight, Clock3, Crosshair, Flag, LineChart, MessageCircle, Puzzle, Sparkles, Swords } from "lucide-react";
import { type Dashboard, type Game, type Review, categories, drills, formatDate, monday } from "../lib/model";
import { clockSetting, gameOrder, matchingGap, opponentRating, strength, thinkTime } from "../lib/metrics";
import { type GamePuzzle, needsPractice, nextPuzzle, reviewDue } from "../lib/puzzles";
import { goalValue } from "./dashboard";
import { Piece } from "./piece";

type Props = { data:Dashboard; review:(game:Game)=>void; solve:(id:string)=>void; nav:(section:string)=>void };
type Example = { game:Game; note?:Review; puzzle?:GamePuzzle; detail?:string };
type Topic = {
  question:string;
  icon:typeof Flag;
  headline:string;
  evidence:string;
  action:string;
  examples:Example[];
  destination?:string;
};

const habits:Record<string,[string,string]> = {
  "Calculation":["Find their best reply first","Pick two candidate moves. For each one, say the opponent’s strongest reply and your answer before you move."],
  "Missed tactics":["Look for a forcing move","List every check before taking material. For each check, look for a capture, a block and a king escape."],
  "Hanging pieces":["Count the defenders","Before an exchange, count attackers and defenders on the landing square. Check which piece your move stops protecting."],
  "King safety":["Check the escape squares","Trace the opponent’s next two checks before moving a pawn near your king. Find a safe square for each check."],
  "Opening principles":["Make development count","Before moving the same piece again, compare developing a new piece or castling. Name the immediate threat that justifies the extra move."],
  "Time management":["Budget your thinking time","Choose 15+10 and note your remaining time on moves 10 and 20. In review, find the move that took longest and explain why."],
  "Endgame technique":["Check before pushing","Before advancing a passed pawn, calculate every opposing check and capture. Compare bringing your king closer."],
  "Positional play":["Improve your least active piece","Name your least useful piece and a better square for it. Check what your opponent can do while you get there."],
};
const count = (n:number,word:string)=>n+" "+word+(n===1?"":"s");
const clock = (seconds:number)=>Math.floor(seconds/60)+"m "+Math.floor(seconds%60)+"s";
const source = (data:Dashboard,e:Example)=>!e.note ? "Game record" : !e.note.assisted ? "Your review" : data.reports?.[e.game.id] ? "Engine report" : "Coach notes";

function frequencies(rows:Example[]) {
  return categories.map(tag=>({tag,rows:rows.filter(e=>e.note?.tags.includes(tag))}))
    .sort((a,b)=>b.rows.length-a.rows.length);
}

function opening(game:Game) {
  if (!game.pgn || /^\[FEN /im.test(game.pgn)) return game.opening;
  const moves = game.pgn.match(/(?:^|\n)\s*1\.\s*(N[acfh]3|[a-h][34])(?:\s*\{[^}]*\})?\s+(?:1\.\.\.\s*)?(N[acfh]6|[a-h][56])\b/);
  return moves ? "1."+moves[1]+" "+moves[2] : game.opening;
}

/** Everything here is derived locally and scoped to the active player's game IDs. */
export function buildCoachContext(data:Dashboard) {
  const games = data.games.slice().sort(gameOrder);
  const all = new Map<string,Example>(games.map(game=>[game.id,{game,note:data.reviews[game.id] ?? data.reports?.[game.id]?.review}]));
  const recent = [...all.values()].slice(0,30);
  const notes = recent.filter(e=>e.note);
  const peers = notes.filter(e=>strength(e.game)==="similar");
  const recurring = frequencies(peers)[0];
  // Prefer a repeated error against close opponents over a large number of uneven games.
  const usePeers = recurring.rows.length>=2 && recurring.rows.length*2>=peers.length;
  const top = usePeers ? recurring : frequencies(notes)[0];
  const sample = usePeers ? peers : notes;
  const [headline,habit] = habits[top.tag] || drills[top.tag];
  const featured = top.rows.length ? top.rows : recent;
  const wins = top.rows.filter(e=>e.game.result==="Win").length;
  const fallback = "Replay a recent game, pause at the first decision you were unsure about and save your own takeaway.";
  const focus:Topic = {
    question:"What should I fix first?", icon:Crosshair,
    headline:top.rows.length ? headline : "Start with one decision",
    evidence:top.rows.length
      ? "“"+top.tag+"” appears in "+top.rows.length+" of "+count(sample.length,"game")+" with notes"+(usePeers?" against opponents within "+matchingGap+" rating points":"")+". "+(wins ? (top.rows.length===1?"You still won that game. ":"You won "+wins+" of those games. "):"")+(sample.length<5?"Treat this as an early clue.":"")
      : notes.length ? "Your recent notes have no mistake tags. Add one to track whether the same decision keeps coming up." : "Your recent games don’t have notes yet. A review will help you choose what to practice.",
    action:top.rows.length ? habit : fallback,
    examples:featured,
  };

  const timed = notes.flatMap(e=>{
    const timing = e.note?.tags.length && thinkTime(e.game,e.note.ply);
    return timing ? [{...e,...timing,detail:timing.move+" took about "+timing.spent+"s with "+clock(timing.before)+" available."}] : [];
  }).sort((a,b)=>a.spent-b.spent);
  const quick = timed.filter(t=>t.spent<5 && t.before>=60);
  const pace:Topic = {
    question:"Am I moving too fast?", icon:Clock3,
    headline:quick.length?"Pause before the automatic move":timed.length?"Review your thinking time":"Record a clock checkpoint",
    evidence:timed.length ? "You spent under five seconds with at least a minute left on "+quick.length+" of "+count(timed.length,"tagged move")+". Clock readings include the increment. They can’t tell us why a mistake happened."
      : "A reliable estimate needs a marked decision and clock readings on either side of it. Your recent tagged games don’t have that combination.",
    action:quick.length?"Replay the decision slowly. Spend ten seconds looking only for the opponent’s checks and captures, then compare your original choice.":habits["Time management"][1],
    examples:quick.length ? quick : timed.length ? timed : recent,
  };

  const openingNotes = notes.filter(e=>e.note?.tags.includes("Opening principles"));
  const lines = new Map<string,Example[]>();
  for (const e of recent) {
    const name = opening(e.game)+" as "+e.game.color;
    if (!lines.has(name)) lines.set(name,[]);
    lines.get(name)!.push(e);
  }
  const [line,matches] = [...lines].sort((a,b)=>b[1].length-a[1].length)[0] ?? ["",[]];
  const early = openingNotes.filter(e=>e.note?.ply!==undefined && e.note.ply<20);
  const openings:Topic = {
    question:"How should I open?", icon:BookOpen,
    headline:openingNotes.length?"Develop with a purpose":"Build a plan for move ten",
    evidence:(matches.length>1 ? "You played "+line+" in "+count(matches.length,"game")+". ":"")+
      (notes.length ? "Across all openings, "+openingNotes.length+" of "+count(notes.length,"game")+" with notes flagged opening play." : "There are no opening notes yet. Start by looking at what each early move achieves."),
    action:"Replay just the first ten moves. When you move a piece twice, compare developing a new piece or castling. What threat made a second move necessary?",
    examples:early.length?early:openingNotes.length?openingNotes:matches,
  };

  const pool = (data.puzzles ?? []).filter(p=>all.has(p.gameId));
  const results = data.puzzleResults;
  const attempted = pool.filter(p=>results[p.id]);
  const missed = attempted.filter(p=>needsPractice(results[p.id]));
  const first = attempted.filter(p=>results[p.id].firstTry);
  const next = nextPuzzle(results,undefined,pool);
  const priority = (p:GamePuzzle)=>p===next ? 0 : reviewDue(results[p.id]) ? 1 : !results[p.id] ? 2 : 3;
  pool.sort((a,b)=>priority(a)-priority(b));
  const puzzles:Topic = {
    question:"What should I solve?", icon:Puzzle,
    headline:pool.length?"Predict the reply":"Make a position to practice",
    evidence:attempted.length ? "You solved "+first.length+" of "+count(attempted.length,"position")+" on the first try. "+(missed.length?count(missed.length,"position")+(missed.length===1?" needs":" need")+" another attempt without help.":"Your most recent solve on each was unassisted.")
      : pool.length ? "You have "+count(pool.length,"practice position")+" from your games. Try one without hints to set a baseline." : "There are no practice positions linked to your current games. Analyze a game to look for a tactical opportunity.",
    action:pool.length ? "Take up to a minute. Choose your move and say the strongest reply before touching a piece. Repeat any misses tomorrow." : fallback,
    examples:pool.length ? pool.map(p=>({...all.get(p.gameId)!,puzzle:p,detail:reviewDue(results[p.id])?"Try this from memory. What does the opponent threaten?":p.prompt})) : featured,
  };

  // Measure the same opponents and games that suggested this focus.
  const n = Math.min(10,Math.floor(sample.length/2));
  const hits = (rows:Example[])=>rows.filter(e=>e.note?.tags.includes(top.tag)).length;
  const before = hits(sample.slice(n,n*2)), now = hits(sample.slice(0,n));
  const comparison = usePeers?"games with notes against similarly rated opponents":"games with notes";
  const lower = recent.filter(e=>strength(e.game)==="lower").length;
  const progress:Topic = {
    question:"Am I improving?", icon:LineChart,
    headline:n<3 || !top.rows.length?"Build a comparison":now<before?"Fewer flags in recent games":now===before?"No change between groups":"A pattern to retest",
    evidence:(n>=3 && top.rows.length ? "“"+top.tag+"” appeared in "+now+" of your last "+n+" "+comparison+" and "+before+" of the previous "+n+". ":"Compare two groups of at least three "+comparison+" once a mistake is tagged. ")+
      (lower>recent.length/2 ? lower+" of "+recent.length+" recent games were against lower-rated opponents, so wins alone can be misleading." : "Time control and opponent strength can affect the comparison."),
    action:"Play two 15+10 games against opponents within "+matchingGap+" rating points. Save a review for each and check "+(top.rows.length?"whether “"+top.tag+"” recurs.":"which decisions repeat."),
    examples:sample.length ? n>=3 ? sample.slice(0,n*2) : sample : recent, destination:"patterns",
  };
  const latest:Topic = {
    question:"What did I miss?", icon:Swords,
    headline:"Revisit a decision", evidence:"", action:"", examples:recent,
  };
  return {recent,notes,topics:[focus,latest,pace,openings,puzzles,progress]};
}

function preview(example:Example) {
  const {game,note,puzzle} = example;
  try {
    const board = new Chess();
    let last:string[] = [], played = "";
    if (puzzle) board.load(puzzle.fen);
    else {
      if (!game.pgn) return;
      board.loadPgn(game.pgn);
      const history = board.history({verbose:true});
      // Without a marked decision, start at an actual move by this player near move ten.
      const side = game.color==="White"?"w":"b";
      const index = note?.ply ?? history.slice(0,20).findLastIndex(m=>m.color===side);
      const move = history[index];
      if (!move) return;
      board.load(move.before);
      played = board.moveNumber() + (move.color==="w"?".":"...") + move.san;
      if (index) last = [history[index-1].from,history[index-1].to];
    }
    const squares = board.board().flat();
    if (board.turn()==="b") squares.reverse();
    const moves = board.moves();
    const checks = moves.filter(m=>/[+#]$/.test(m));
    const captures = moves.filter(m=>m.includes("x"));
    const quiz = checks.length ? {kind:"checks",moves:checks} : {kind:"captures",moves:captures};
    return {squares,last,played,quiz,side:board.turn()==="w"?"White":"Black",move:board.moveNumber()};
  } catch { return; }
}

function Challenge({moves,kind}:{moves:string[];kind:string}) {
  const [guess,setGuess] = useState<number>();
  const choices = [0,1,2,3];
  const answer = Math.min(3,moves.length);
  return <div className="mentor-quiz">
    <span>How many {kind} can you find?</span>
    <div>{choices.map(n=><button type="button" key={n} aria-pressed={guess===n} onClick={()=>setGuess(n)}>{n===3?"3+":n}</button>)}</div>
    {guess!==undefined && <p role="status"><b>{guess===answer?"Correct. ":"Look again. "}</b>{moves.length ? "Legal "+kind+" include "+moves.join(", ")+". "+(kind==="checks"?"Which responses are forced?":"What can they take back?") : "No legal captures here. Look for threats instead."}</p>}
  </div>;
}

function BoardLesson({example,topic,review,solve,data,nav}:{example:Example;topic:Topic} & Props) {
  const {game,note,puzzle} = example;
  const position = useMemo(()=>preview(example),[example]);
  const letter = data.letters?.[game.id];
  const report = data.reports?.[game.id];
  const linked = puzzle || nextPuzzle(data.puzzleResults,undefined,data.puzzles.filter(p=>
    p.gameId===game.id && (!data.puzzleResults[p.id] || reviewDue(data.puzzleResults[p.id]))));
  const launch = ()=>puzzle ? solve(puzzle.id) : review(game);
  const inspect = topic.icon===Swords;
  const readLetter = topic.icon===Sparkles;
  const feedback = letter && <div className="mentor-letter">
    <b><Sparkles size={16}/> AI coach · vs {game.opponent}</b><p>{letter}</p>
  </div>;
  const tag = note?.tags.find(tag=>habits[tag]);
  const recall = puzzle && reviewDue(data.puzzleResults[puzzle.id]);
  const headline = recall ? "Recall position" : puzzle?.title || (position?.played ? "Before "+position.played : game.opening);
  return <div className={"mentor-lesson"+(position?"":" mentor-no-board")}>
    <div className="mentor-copy">
      <h3>{recall ? "Recall without a hint" : inspect ? note?.turningPoint || game.opening : topic.headline}</h3>
      {readLetter ? feedback : <><p>{inspect ? note?.lesson || report?.summary || "This game has no lesson yet. Replay it and test the first move you were unsure about." : topic.evidence}</p>
      <div className="mentor-action">{inspect ? note?.next || (tag ? habits[tag][1] : "Choose a second candidate. What changes if your opponent answers with a check?") : topic.action}</div></>}
      <div className="mentor-game">
        <span className="mentor-game-label">{headline} · vs {game.opponent} {opponentRating(game)}</span>
        <small>{formatDate(game.date)} · {clockSetting(game)||game.mode} · You played {game.color} · {game.result} · {source(data,example)}</small>
      </div>
      {example.detail && <p>{puzzle?.switched && <b>Play your opponent’s side. </b>}{example.detail}</p>}
      {topic.icon===Crosshair && note?.next && <p>{note.next}</p>}
      {position && !puzzle && <Challenge {...position.quiz}/>}
      <div className="mentor-buttons">
        <button type="button" className="button primary" onClick={launch}>{puzzle?"Solve position":"Review game"}<ArrowRight size={15}/></button>
        {puzzle ? <button type="button" className="text-button" onClick={()=>review(game)}>Review game</button> :
          linked ? <button type="button" className="text-button" onClick={()=>solve(linked.id)}><Puzzle size={15}/>Play game puzzle</button> : null}
        {topic.destination && <button type="button" className="text-button" onClick={()=>nav(topic.destination!)}>Compare games</button>}
      </div>
    </div>
    {position && <button type="button" className="mentor-preview" onClick={launch} aria-label={puzzle?"Open puzzle "+headline:"Review game against "+game.opponent}>
      <span className="focus-board" aria-hidden="true">{position.squares.map((piece,i)=>{
        const row = Math.floor(i/8), file = i%8;
        const coord = position.side==="White" ? "abcdefgh"[file]+(8-row) : "hgfedcba"[file]+(row+1);
        return <span key={i} className={((row+file)%2?"shade":"light")+(position.last.includes(coord)?" latest":"")}>
          {piece && <Piece type={piece.type} color={piece.color}/>}
        </span>;
      })}</span>
      <small><i className={position.side}/>{position.side} to move · Move {position.move}</small>
    </button>}
    {!readLetter && !puzzle && feedback}
    {!inspect && !puzzle && (note?.lesson || note?.next || report?.summary) && <details className="mentor-note">
      <summary><MessageCircle size={15}/>Show {source(data,example).toLowerCase()}<ChevronDown size={16}/></summary>
      {note?.turningPoint && <p><strong>{note.turningPoint}</strong></p>}
      {note?.lesson && <p>{note.lesson}</p>}
      {note?.next && topic.icon!==Crosshair && <p><strong>Try this</strong> · {note.next}</p>}
      {report?.summary && report.summary!==note?.lesson && <p><strong>Engine summary</strong> · {report.summary}</p>}
    </details>}
  </div>;
}

function CoachPanel(props:Props) {
  const {data,nav} = props;
  const {recent,topics,notes} = useMemo(()=>buildCoachContext(data),[data]);
  const [question,choose] = useState("");
  const [index,select] = useState(0);
  const letters = data.games.filter(g=>data.letters?.[g.id]).sort(gameOrder);
  const options:Topic[] = [...topics];
  if (letters.length) options.unshift({
    question:"AI coach notes", icon:Sparkles, headline:"Your personal game notes",
    evidence:"", action:"",
    examples:letters.map(game=>({game,note:data.reviews[game.id] ?? data.reports?.[game.id]?.review})),
  });
  const topic = options.find(t=>t.question===question) || options[0];
  const size = topic.examples.length;
  const at = index<size?index:0;
  const current = topic.examples[at];
  const goals = data.goals.filter(g=>g.week===monday());
  const goal = goals.find(g=>goalValue(g,data)<g.target) || goals[0];
  const progress = goal ? Math.min(goalValue(goal,data),goal.target) : 0;
  return <section className="panel mentor">
    <header className="mentor-head">
      <span className="mentor-mark"><BrainCircuit size={21}/></span>
      <div><h2>Personal coach</h2><small>{recent.length ? count(recent.length,"recent game")+" · "+notes.length+" with notes" : "Built from your games"}</small></div>
    </header>
    {current ? <div className="mentor-body">
      <div className="mentor-menu" role="group" aria-label="Coaching questions">
        {options.map(t=><button type="button" key={t.question} onClick={()=>{choose(t.question); select(0);}} aria-pressed={topic===t}>
          <t.icon size={17}/>{t.question}<ChevronRight size={15}/>
        </button>)}
        <select aria-label="Coaching question" value={topic.question} onChange={event=>{choose(event.target.value);select(0);}}>{options.map(t=><option key={t.question}>{t.question}</option>)}</select>
      </div>
      <div className="mentor-answer">
        <div className="mentor-pager">
          <span>{current.puzzle?"Puzzle":"Game"} {at+1} of {size}</span>
          {size>1 && <>
            <button type="button" className="icon-button outlined" aria-label="Previous example" onClick={()=>select((at+size-1)%size)}><ChevronLeft size={16}/></button>
            <button type="button" className="icon-button outlined" aria-label="Next example" onClick={()=>select((at+1)%size)}><ChevronRight size={16}/></button>
          </>}
        </div>
        <BoardLesson key={topic.question+"-"+current.game.id+"-"+at} {...props} example={current} topic={topic}/>
      </div>
    </div> : <div className="mentor-empty"><h3>Bring a game to your first lesson</h3><p>Import a PGN or sync your games, then review one position to get a practice suggestion.</p><button type="button" className="button primary" onClick={()=>nav("games")}>Open game journal<ArrowRight size={15}/></button></div>}
    <button type="button" className="mentor-goal" onClick={()=>nav("goals")}>
      <Flag size={16}/><span>{goal ? goal.title : "Set a goal for this week"}</span>
      {goal && <><progress aria-label="Weekly goal progress" value={progress} max={goal.target}/><b>{progress} / {goal.target}</b></>}
      <ChevronRight size={16}/>
    </button>
  </section>;
}

export function Mentor(props:Props) {
  return <CoachPanel key={props.data.handle} {...props}/>;
}
