import { Chess, type Move } from "chess.js";
import { advantage, finalEvaluation, labelOf, moveKey, pieceNames, variation, type Evaluation } from "./engine";
import type { Game, Review } from "./model";
import type { GamePuzzle, PuzzleStep } from "./puzzles";

export interface AutoReport {
  review: Review;
  puzzles: GamePuzzle[];
  summary: string;
  analyzedAt: number;
  plies: number;
  /** Distinct positions with a significant loss confirmed on the second pass. */
  issues: number;
}

export type EnginePort = Pick<Worker,"postMessage" | "onmessage" | "onmessageerror" | "onerror" | "terminate">;
type Candidate = { index: number; rank: number; loss: number };
type Moment = {
  index: number;
  move: Move;
  lines: Evaluation[];
  best: Move[];
  after: Evaluation;
  response: Move[];
  loss: number;
};
const clock = 60000;
const side = (move: Move) => move.color === "w" ? 1 : -1;
const checking = (move: Move) => /[+#]$/.test(move.san);
const material = { p:1, n:3, b:3, r:5, q:9, k:0 };
const rootWorker = (): EnginePort => new Worker("/engine/stockfish-19-lite-single.js");

// One worker per game. Cancellation, parse failures and timeouts all release it.
// Node's worker_threads adapter and the in-page worker share this UCI protocol.
function engine(worker: EnginePort, signal: AbortSignal, moves: Move[]) {
  const path = moves.map(moveKey);
  const root = moves[0].before;
  let multiple = 1;
  function ask(commands: string[], done: (line: string) => boolean) {
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => finish(new Error("Stockfish timed out.")), clock);
      const abort = () => finish(signal.reason || new DOMException("Analysis stopped.", "AbortError"));
      function finish(error?: unknown) {
        clearTimeout(timeout);
        signal.removeEventListener("abort", abort);
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        if (error) reject(error);
        else resolve();
      }
      if (signal.aborted) return abort();
      signal.addEventListener("abort", abort, {once:true});
      worker.onerror = worker.onmessageerror = () => finish(new Error("Stockfish could not finish the game."));
      worker.onmessage = ({data}) => {
        if (typeof data !== "string") return;
        try { if (done(data.trim())) finish(); } catch (error) { finish(error); }
      };
      try { for (const command of commands) worker.postMessage(command); }
      catch (error) { finish(error); }
    });
  }
  async function start() {
    await ask(["uci"], line => line === "uciok");
    await ask(["setoption name Hash value 16", "isready"], line => line === "readyok");
  }
  async function search(index: number, nodes: number, count = 1) {
    const commands: string[] = [];
    if (multiple !== count) commands.push("setoption name MultiPV value " + count);
    multiple = count;
    commands.push("position fen " + root + (index ? " moves " + path.slice(0,index).join(" ") : ""));
    commands.push("go nodes " + nodes + " depth " + (nodes < 10000 ? 13 : 17));
    const color = index < moves.length ? side(moves[index]) : -side(moves[index-1]);
    const byDepth = new Map<number, Map<number, Evaluation>>();
    await ask(commands, line => {
      if (line.startsWith("bestmove")) return true;
      if (!line.startsWith("info depth ") || /lowerbound|upperbound/.test(line)) return false;
      const parsed = /depth (\d+).*?multipv (\d+) score (cp|mate) (-?\d+).*?\bpv (.+)/.exec(line);
      if (parsed) {
        const depth = Number(parsed[1]);
        const rank = Number(parsed[2]);
        const score = Number(parsed[4])*color;
        const mate = parsed[3] === "mate" ? Math.abs(score) : undefined;
        const cp = mate === undefined ? score : Math.sign(score)*32000;
        if (!byDepth.has(depth)) byDepth.set(depth, new Map());
        byDepth.get(depth)!.set(rank, {depth, nodes, cp, mate, line:parsed[5].split(/\s+/).slice(0,8)});
      }
      return false;
    });
    // A node limit may interrupt the last MultiPV iteration. Only compare a
    // complete set of scores from the same depth, excluding upper/lower bounds.
    for (const row of [...byDepth.values()].reverse()) {
      if (row.size === count) {
        const lines = Array.from({length:count}, (_,i) => row.get(i+1)!);
        if (lines.every(Boolean) && new Set(lines.map(e => e.line[0])).size === count) return lines;
      }
    }
    throw new Error("Stockfish returned no complete evaluation.");
  }
  return {start, search};
}

function lossOf(move: Move, best: Evaluation, after: Evaluation) {
  if (best.line[0] === moveKey(move) || move.san.endsWith("#")) return 0;
  const a = best.cp * side(move), b = after.cp * side(move);
  const swing = advantage(a) - advantage(b);
  if (best.mate === 1 && a > 0) return 1.7 + swing;
  if (best.mate && best.mate <= 4 && a > 0 && (b <= 0 || !after.mate)) return 1.4 + swing;
  if (after.mate && after.mate <= 5 && b < 0 && a > -375) return 1.2 + swing;
  // Avoid treating fluctuations inside a clearly won/lost position as errors.
  return a > -400 && b < 375 && a - b >= 85 && swing >= .17 ? swing : 0;
}

function priority(move: Move, before: Evaluation, after: Evaluation) {
  const loss = lossOf(move,before,after);
  const best = variation(move.before, before)[0];
  if (!best) return {loss,rank:0};
  const strength = before.cp * side(move);
  const tactical = best.san.endsWith("#") ? 1.6 :
    before.mate === 2 && strength > 0 ? 1.1 :
    (best.captured ? material[best.captured]*.055 : 0) + (checking(best) ? .28 : 0) + (best.promotion ? .65 : 0);
  return {loss,rank:loss*3 + tactical + (moveKey(best) === moveKey(move) ? .025 : 0)};
}

function shortlist(moves: Move[], scores: Evaluation[], color: string) {
  const own: Candidate[] = [], replies: Candidate[] = [];
  for (const [index,move] of moves.entries()) {
    const {rank,loss} = priority(move,scores[index],scores[index+1]);
    if (move.color === color) own.push({index,rank,loss});
    else if (index && rank > .1) replies.push({index,rank,loss});
  }
  const sort = (a:Candidate,b:Candidate) => b.rank-a.rank || a.index-b.index;
  own.sort(sort);
  replies.sort(sort);
  // Review the player's errors first. Positive examples and switched-side
  // tactics provide useful training even in a clean game.
  const picks: Candidate[] = [];
  const seen = new Set<string>();
  for (const item of [...own.filter(row=>row.loss), ...own.slice(0,2), ...replies.slice(0,2), ...own]) {
    const fen = moves[item.index].before.split(" ").slice(0,4).join(" ");
    if (seen.has(fen)) continue;
    seen.add(fen);
    picks.push(item);
    if (picks.length === 6) break;
  }
  return picks;
}

function lineText(line: Move[], limit = 4) {
  return line.slice(0,limit).map((m,i)=>i === 0 || m.color === "w" ? labelOf(m) : m.san).join(" ");
}

function targetsOf(move: Move) {
  const board = new Chess(move.after);
  const targets: string[] = [];
  for (const piece of board.board().flat()) {
    if (piece && piece.color !== move.color && piece.type !== "p" && board.attackers(piece.square, move.color).includes(move.to)) {
      targets.push("the " + pieceNames[piece.type] + " on " + piece.square);
    }
  }
  return targets;
}

function describe(move: Move) {
  if (move.san.endsWith("#")) return "delivers checkmate";
  if (move.promotion) return "promotes the pawn to a " + pieceNames[move.promotion];
  if (move.san.startsWith("O-O")) return "castles and brings the rook into play";
  const targets = targetsOf(move);
  if (move.captured) {
    const square = move.isEnPassant() ? move.to[0]+move.from[1] : move.to;
    const attack = targets.length >= 2 ? " and attacks " + targets.slice(0,2).join(" and ") : checking(move) ? " with check" : "";
    return "takes the " + pieceNames[move.captured] + " on " + square + attack;
  }
  if (targets.length >= 2) return "attacks " + targets.slice(0,2).join(" and ");
  if (checking(move)) return "forces an answer to check";
  if (targets.length) return "attacks " + targets[0];
  const board = new Chess(move.after);
  if (new Chess(move.before).isAttacked(move.from,board.turn()) && !board.isAttacked(move.to,board.turn())) {
    return "moves the " + pieceNames[move.piece] + " out of attack";
  }
  if (["n","b"].includes(move.piece) && move.from[1] === (move.color === "w" ? "1" : "8")) {
    return "develops the " + pieceNames[move.piece];
  }
  return "";
}

function gift(h: Moment) {
  const [reply,next] = h.response;
  if (!reply?.captured || reply.captured === "p") return false;
  const gain = (h.move.captured ? material[h.move.captured] : 0) + (next?.captured ? material[next.captured] : 0);
  if (gain >= material[reply.captured]) return false;
  const recapture = new Chess(reply.after).moves({verbose:true}).some(m => m.to === reply.to && m.captured);
  return !recapture || material[reply.piece] < material[reply.captured];
}

function topic(h: Moment) {
  const [best] = h.best, [reply] = h.response;
  const board = new Chess(h.move.before);
  const mate = h.lines[0].mate && h.lines[0].cp*side(best) > 0;
  const allows = h.after.mate && h.after.cp*side(best) < 0;
  if (mate) return {
    tag:"Missed tactics",
    next:"Replay the position before " + labelOf(h.move) + ". Mark every king escape, then test each check against captures and blocks.",
  };
  if (allows || best.san.startsWith("O-O")) return {
    tag:"King safety",
    next:"Before " + labelOf(h.move) + ", list the opponent’s checks. Test whether each can be blocked, captured or escaped.",
  };
  if (gift(h)) return {
    tag:"Hanging pieces",
    next:"Return to " + labelOf(h.move) + ". Count attackers and defenders on " + reply.to + ", then calculate the whole exchange before moving.",
  };
  if (best.promotion || board.board().flat().filter(Boolean).length <= 10) return {
    tag:"Endgame technique",
    next:"Set up the position before " + labelOf(h.move) + ". " + (board.board().flat().some(p=>p?.type==="p")
      ? "Count pawn moves to promotion and calculate the opposing king’s quickest route."
      : "Compare the legal checks and mark which squares the opposing king can reach after each one."),
  };
  if (checking(best) || best.captured || targetsOf(best).length >= 2) return {
    tag:"Missed tactics",
    next:"Replay the position before " + labelOf(h.move) + ". List all checks and captures, then name the strongest reply to each.",
  };
  if (board.moveNumber() <= 10 && ["n","b"].includes(best.piece) && ["1","8"].includes(best.from[1])) return {
    tag:"Opening principles",
    next:"Go back to " + labelOf(h.move) + ". Compare developing a new piece with your game move, then look for the opponent’s fastest threat.",
  };
  return {
    tag:"Calculation",
    next:"Cover the moves before " + labelOf(h.move) + ". Write down two candidates and the strongest answer to each, then replay the engine line.",
  };
}

function cause(h: Moment) {
  const best = h.best[0];
  const reply = h.response[0];
  const played = labelOf(h.move);
  if (h.lines[0].mate && h.lines[0].cp*side(best) > 0) {
    return h.lines[0].mate === 1 ? labelOf(best) + " was checkmate in one." :
      labelOf(best) + " starts a forced mate in " + h.lines[0].mate + " moves.";
  }
  if (!reply) return played + " ends in a draw. Compare " + labelOf(best) + ".";
  if (h.after.mate && h.after.cp*side(h.move) < 0) {
    return h.after.mate === 1 ? played + " allows immediate checkmate with " + labelOf(reply) + "." :
      played + " allows mate in " + h.after.mate + " starting with " + labelOf(reply) + ".";
  }
  const threat = describe(reply);
  if (threat) return "After " + played + ", " + labelOf(reply) + " " + threat + ".";
  return played + " gives the opponent " + labelOf(reply) + ". Compare " + labelOf(best) + ".";
}

function alternative(h: Moment) {
  const [best] = h.best;
  const explanation = describe(best);
  if (best.san.endsWith("#")) return labelOf(best) + " covers every escape.";
  const what = explanation ? labelOf(best) + " " + explanation + ". " : "";
  return what + (h.best.length > 1 ? "One line is " + lineText(h.best,5) + "." : what ? "" : "Consider " + labelOf(best) + ".");
}

function report(moves: Move[], moments: Moment[], puzzles: GamePuzzle[], color: string): AutoReport {
  const own = moments.filter(h=>h.move.color===color);
  const errors = own.filter(h=>h.loss>0).sort((a,b)=>b.loss-a.loss);
  const main = errors[0];
  const base = {puzzles, analyzedAt:Date.now(), plies:moves.length, issues:errors.length};
  if (!main) {
    const example = own.find(h=>h.best[0].san === h.move.san && checking(h.move))
      ?? own.find(h=>h.best[0].san === h.move.san)
      ?? own[0];
    const summary = own.length ? "No clear mistake stood out in the engine scan." : "The game ended before your first move.";
    const review: Review = { tags:[], assisted:true, turningPoint:"", lesson:summary,
      next:"Play a longer game and record the first position where you had two plausible choices." };
    if (example) {
      review.ply = example.index;
      review.turningPoint = labelOf(example.move);
      const match = example.best[0].san === example.move.san;
      const action = describe(example.move);
      const text = match ? labelOf(example.move) + " was the engine’s first choice." :
        "Compare your " + labelOf(example.move) + " with " + labelOf(example.best[0]) + ".";
      const note = match && action ? " It " + action + "." : "";
      review.lesson += " " + text + note + (example.response.length ? " After your move, a possible continuation is " + lineText(example.response,3) + "." : "");
      review.next = example.move.san.endsWith("#") ?
        "Set up the position before " + labelOf(example.move) + " again and explain how each escape square is covered." :
        "Return to the position before " + labelOf(example.move) + ". Predict the opponent’s best defense to two candidate moves.";
    }
    return {...base, summary, review};
  }
  const {next} = topic(main);
  const tags = [...new Set(errors.map(h=>topic(h).tag))].slice(0,3);
  const played = labelOf(main.move);
  const summary = cause(main);
  const lesson = [summary];
  if (main.lines[0].mate && main.lines[0].cp*side(main.move)>0) {
    const reply = main.response[0];
    lesson.push("You played " + played + (reply ? ", allowing " + labelOf(reply) : "") + ".");
    if (main.best.length > 1) lesson.push("One line is " + lineText(main.best,7) + ".");
    else lesson.push("Check the king’s escape squares before extending the attack.");
  } else lesson.push(alternative(main));
  if (errors.length > 1) lesson.push("Also revisit " + labelOf(errors[1].move) + " and compare " + labelOf(errors[1].best[0]) + ".");
  return {...base, summary, review:{
    assisted:true, ply:main.index, tags, turningPoint:played + " → " + labelOf(main.best[0]),
    lesson:lesson.join(" "), next,
  }};
}

// Verify short mating patterns on the board. Every defense must allow mate.
function forcesMateInTwo(move: Move) {
  const board = new Chess(move.after);
  const defenses = board.moves({verbose:true});
  return defenses.length > 0 && defenses.every(defense => {
    const position = new Chess(defense.after);
    return !position.isDraw() && position.moves().some(san=>san.endsWith("#"));
  });
}

function solutions(h: Moment, board: Chess): Move[] {
  const [best] = h.best;
  if (best.san.endsWith("#")) {
    const mates = board.moves({verbose:true}).filter(move=>move.san.endsWith("#"));
    return [best,...mates.filter(m=>m.san!==best.san)];
  }
  const [a,b,c] = h.lines;
  // A single legal evasion can be verified exhaustively without a second PV.
  if (!b && board.inCheck() && board.moves().length===1) return [best];
  if (!b || a.depth < 8 || board.isDraw()) return [];
  const cp = (line:Evaluation) => side(best)*line.cp;
  if (a.mate === 2 && cp(a)>0) {
    const mating = h.lines.filter(line=>line.mate===2 && cp(line)>0);
    if (mating.length===3) return [];
    const choices = mating.map(line=>variation(best.before,line)[0]);
    return choices.every(move=>move && forcesMateInTwo(move)) ? choices : [];
  }
  if (cp(a) < -125) return [];
  const clear = (top:Evaluation, next:Evaluation) => {
    if (cp(next) >= 250) return false;
    return cp(top)-cp(next)>=95 && advantage(cp(top))-advantage(cp(next))>=.17;
  };
  if (clear(a,b)) return [best];
  // Two good answers are welcome if both clearly beat the rest. Avoid
  // accepting a barely distinguishable third choice as a "wrong" answer.
  if (!c || cp(a)-cp(b)>42 || !clear(b,c)) return [];
  const second = variation(best.before,b)[0];
  if (!second || Math.sign(cp(a)) !== Math.sign(cp(b)) && Math.abs(cp(a))>30) return [];
  if (a.mate !== undefined || b.mate !== undefined) return [];
  return [best,second];
}

function drill(h: Moment, accepted: Move[]) {
  const best = accepted[0];
  const samePiece = accepted.every(m=>m.piece===best.piece);
  const piece = pieceNames[best.piece];
  const hint = samePiece ? "Start by checking what your " + piece + " can do." : "Compare the checks and captures before looking at quiet moves.";
  const allCheck = accepted.every(checking);
  if (best.san.endsWith("#")) return {
    title:"Close the net", theme:"Mate in one",
    prompt:"Deliver checkmate in one move.", hint:"List the king’s escape squares. Which check also rules out a block or capture?",
  };
  if (h.lines[0].mate === 2 && h.lines[0].cp*side(best)>0) return {
    title:"Set up checkmate", theme:"Mate in two",
    prompt:"Find the first move that forces mate on your next turn.", hint:allCheck ? "Start with a check and test every possible defense." : hint,
  };
  if (h.lines.length===1) return {
    title:"Find the only defense", theme:"King safety",
    prompt:"Your king is in check. Find the only legal reply.", hint:"Look for captures or blocks as well as king moves.",
  };
  if (new Chess(best.before).inCheck()) return {
    title:"Answer the check", theme:"King safety",
    prompt:"Your king is in check. Find the strongest way out.", hint:"Compare capturing the checker, blocking the line and moving your king.",
  };
  if (accepted.every(m=>m.promotion)) return {
    title:"Choose the promotion", theme:"Endgame technique",
    prompt:"Find the strongest promotion here.", hint:"Check for stalemate or an immediate counterattack after the pawn promotes.",
  };
  if (allCheck && accepted.every(m=>targetsOf(m).length >= 2)) return {
    title:"Attack two targets", theme:"Double attack",
    prompt:"Find a check that attacks another piece at the same time.", hint:"Trace the checking piece’s attacks from its landing square.",
  };
  if (allCheck) return {
    title:"Force a reply", theme:"Forcing moves",
    prompt:"Which check puts the most pressure on the opponent?", hint:"Look at the king’s legal replies to each check. " + hint,
  };
  if (accepted.every(m=>m.captured)) return {
    title:"Choose the capture", theme:"Calculation",
    prompt:"Find the strongest capture, allowing for your opponent’s reply.", hint:"Count the attackers and defenders before you take. " + hint,
  };
  if (h.loss && h.after.mate && h.after.cp*side(best)<0) return {
    title:"Spot the danger", theme:"King safety",
    prompt:"Find the best move to prevent a mating attack.", hint:"Look at the checks your opponent would have if you did nothing. " + hint,
  };
  if (h.loss && gift(h)) return {
    title:"Read the threat", theme:"Hanging pieces",
    prompt:"One of your pieces could be lost. Find the strongest continuation.", hint:"Check which pieces could be captured after a careless move. " + hint,
  };
  if (accepted.every(m=>targetsOf(m).length)) return {
    title:"Create a threat", theme:"Active play",
    prompt:"Which move is strongest and attacks an opposing piece?", hint,
  };
  return undefined;
}

function toPuzzle(game: Game, id: string, h: Moment, color: string): GamePuzzle | undefined {
  const fen = h.move.before;
  const board = new Chess(fen);
  const accepted = solutions(h, board);
  if (!accepted.length) return;
  const task = drill(h,accepted);
  if (!task) return;
  const defenses: Record<string,string> = {};
  const includeReply = (m:Move, reply?: Move) => {
    if (reply && !accepted.some(item=>item.san===m.san)) defenses[moveKey(m)] = reply.san;
  };
  for (const row of h.lines.slice(1)) {
    const [move,reply] = variation(fen,row);
    if (move) includeReply(move,reply);
  }
  includeReply(h.move,h.response[0]);
  const steps: PuzzleStep[] = accepted.map(m=>({move:moveKey(m)}));
  if (Object.keys(defenses).length) steps[0].defenses = defenses;
  const switched = h.move.color !== color;
  const matches = accepted.some(m=>m.san===h.move.san);
  const person = switched ? "Your opponent" : "You";
  const contrast = matches ? person + " found " + labelOf(h.move) + " in the game." :
    person + " played " + labelOf(h.move) + (h.response.length ? ", allowing " + labelOf(h.response[0]) + "." : ".");
  const line = accepted[0].san.endsWith("#") ? labelOf(accepted[0]) + " gives the king no legal escape." : alternative(h);
  const other = accepted.length>1 ? " You can also play " + accepted.slice(1).map(m=>m.san).join(" or ") + "." : "";
  return {
    id, gameId:game.id, date:game.date, opponent:game.opponent, url:game.url, fen, switched,
    played:h.move.san, goal:accepted[0].san.endsWith("#") ? "mate-one" : "line", steps,
    ...task, lesson:contrast + " " + line.trim() + other,
  };
}

async function shortId(id: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id)));
  return Array.from(bytes.slice(0,8), n=>n.toString(16).padStart(2,"0")).join("");
}

/** A full game scan, then deeper MultiPV checks on up to six distinct positions.
 * Progress runs from 0 through 100. No persistence, network calls or UI side effects.
 */
export async function analyzeGame(game: Game, signal: AbortSignal, progress: (percent:number)=>void, createWorker: ()=>EnginePort = rootWorker): Promise<AutoReport> {
  signal.throwIfAborted();
  progress(0);
  const chess = new Chess();
  chess.loadPgn(game.pgn);
  const moves = chess.history({verbose:true});
  if (!moves.length) throw new Error("This game has no moves to analyze.");
  const color = game.color==="White" ? "w" : game.color==="Black" ? "b" : "";
  if (!color) throw new Error("Choose your color before reviewing this game.");
  const end = finalEvaluation(chess);
  const id = await shortId(game.id);
  signal.throwIfAborted();
  const worker = createWorker();
  try {
    const sf = engine(worker,signal,moves);
    await sf.start();
    const scores: Evaluation[] = [];
    let percent = 0;
    for (let i=0;i<=moves.length;i++) {
      scores.push(i === moves.length && end ? end : (await sf.search(i,5200))[0]);
      const value = Math.floor(56*(i+1)/(moves.length+1));
      if (value>percent) progress(percent=value);
    }
    const candidates = shortlist(moves,scores,color);
    const moments: Moment[] = [];
    for (const [n,{index}] of candidates.entries()) {
      const move = moves[index];
      const count = Math.min(3,new Chess(move.before).moves().length);
      const lines = await sf.search(index,66000,count);
      const best = variation(move.before,lines[0]);
      const after = index+1 === moves.length && end ? end : (await sf.search(index+1,30000))[0];
      const response = variation(move.after,after);
      if (!best.length || !after.ending && !response.length) throw new Error("An engine line could not be replayed.");
      const played = lines.find(line=>line.line[0]===moveKey(move));
      const instantMate = lines[0].mate === 1 && lines[0].cp*side(move)>0;
      const loss = !instantMate && played && (lines[0].cp-played.cp)*side(move) < 70 ? 0 : lossOf(move,lines[0],after);
      moments.push({index,move,lines,best,after,response,loss});
      progress(56+Math.floor((n+1)*42/candidates.length));
    }
    const puzzles: GamePuzzle[] = [];
    const rank = (h: Moment) => (h.move.color === color ? 3 : 0) + h.loss + (h.best[0].san.endsWith("#") ? .5 : 0);
    for (const item of moments.slice().sort((a,b)=>rank(b)-rank(a))) {
      signal.throwIfAborted();
      const puzzle = toPuzzle(game,"auto-"+id+"-"+item.index,item,color);
      if (!puzzle) continue;
      puzzles.push(puzzle);
      if (puzzles.length===3) break;
    }
    const result = report(moves,moments,puzzles,color);
    signal.throwIfAborted();
    progress(100);
    return result;
  } finally { worker.terminate(); }
}
