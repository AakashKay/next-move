import { Chess, type Move } from "chess.js";

// Every public score is from White's perspective, including when the board flips.
export type Evaluation = {
  cp: number;
  mate?: number;
  depth: number;
  nodes: number;
  line: string[];
  ending?: string;
};
export type Report = Record<string, Evaluation>;
export const deepNodes = 250000;
const scanNodes = 5200;
const focusNodes = 46000;
const mateValue = 32000;
export const moveKey = (m: Move) => m.from + m.to + (m.promotion || "");
export const keyFor = (index: number, branch: Move[]) => [index,...branch.map(moveKey)].join(" ");
export const numberOf = (m: Move) => m.before.split(" ")[5] + (m.color === "w" ? "." : "…");
export const labelOf = (m: Move) => numberOf(m) + m.san;
export const pieceNames = { p:"pawn", n:"knight", b:"bishop", r:"rook", q:"queen", k:"king" };

// An early f-pawn push can leave the king exposed to a queen check.
export function openKingDiagonal(board:Chess) {
  const white=board.turn()==="w";
  const king=white?"e1":"e8", from=white?"d8":"d1", to=white?"h4":"h5";
  const opponent=white?"b":"w";
  if(board.get(king)?.type!=="k" || board.get(king)?.color!==board.turn() ||
     board.get(from)?.type!=="q" || board.get(from)?.color!==opponent ||
     board.get(white?"f2":"f7") || board.get(white?"g3":"g6") || board.get(to) ||
     !board.attackers(to,opponent).includes(from))return;
  return {king,from,to};
}

export function finalEvaluation(board: Chess): Evaluation | undefined {
  const done = { depth: 0, nodes: Infinity, line: [] };
  if (board.isCheckmate()) return { ...done, ending:"Checkmate", mate:0, cp: board.turn() === "w" ? -mateValue : mateValue };
  if (board.isDraw()) return { ...done, cp:0, ending:board.isStalemate() ? "Stalemate" : board.isInsufficientMaterial() ? "Insufficient material" : board.isThreefoldRepetition() ? "Threefold repetition" : "Fifty-move rule" };
}

export function displayScore(value?: Evaluation) {
  if (!value) return "…";
  const sign = value.cp < 0 ? "−" : value.cp > 0 ? "+" : "";
  if (value.mate === 0) return value.cp > 0 ? "1–0" : "0–1";
  return sign + (value.mate !== undefined ? "M" + value.mate : (Math.abs(value.cp) / 100).toFixed(2));
}

export function variation(fen: string, evaluation?: Evaluation) {
  const board = new Chess(fen);
  const moves: Move[] = [];
  for (const uci of evaluation?.line || []) {
    try { moves.push(board.move(uci)); }
    catch { break; }
  }
  return moves;
}

// A pawn near equality usually matters more than a pawn when already winning by a queen.
export const advantage = (cp: number) => Math.tanh(cp / 440);
export function assess(move: Move, best?: Evaluation, after?: Evaluation) {
  if (!best || !after) return undefined;
  const side = move.color === "w" ? 1 : -1;
  const beforeCp = best.cp * side, afterCp = after.cp * side;
  const swing = advantage(beforeCp) - advantage(afterCp);
  const top = best.line[0] === moveKey(move);
  const miss = !top && beforeCp === mateValue && afterCp < mateValue;
  const allows = !top && afterCp === -mateValue && beforeCp > -mateValue;
  const severity = top ? 0 : miss || allows || swing >= .52 ? 3 : swing >= .24 ? 2 : swing >= .11 ? 1 : 0;
  const verdict = top ? "Best move" : miss ? "Missed mate" : allows ? "Allows mate" :
    ["Good move","Inaccuracy","Mistake","Blunder"][severity];
  return { verdict, severity, top, weight: swing + (miss || allows ? 1 : 0) };
}

function idea(m: Move, continuation?: Move[]) {
  if (m.san.endsWith("#")) return m.san + " delivers checkmate.";
  if (m.promotion) return m.san + " promotes the pawn to a " + pieceNames[m.promotion] + ".";
  if (m.san.startsWith("O-O")) return m.san + " moves the king off the center and brings the rook into play.";
  if (m.captured) return m.san + " takes the " + pieceNames[m.captured] + " on " + (m.isEnPassant() ? m.to[0]+m.from[1] : m.to) + (m.san.endsWith("+") ? " with check." : ".");
  if (m.san.endsWith("+")) return m.san + " forces a response to check.";
  const position = new Chess(m.after);
  const targets = position.board().flat().filter(p => p && p.color !== m.color && p.type !== "p" && position.attackers(p.square, m.color).includes(m.to));
  if (targets.length) return m.san + " attacks the " + targets.map(p => pieceNames[p!.type] + " on " + p!.square).join(" and the ") + ".";
  if (["b","n"].includes(m.piece) && m.from[1] === (m.color === "w" ? "1" : "8")) return m.san + " develops the " + pieceNames[m.piece] + ".";
  const enemy = position.turn();
  if (new Chess(m.before).isAttacked(m.from,enemy) && !position.isAttacked(m.to,enemy)) {
    return m.san + " takes the " + pieceNames[m.piece] + " out of attack.";
  }
  if (continuation && continuation.length >= 3) {
    const [,response,next] = continuation;
    return "Try " + m.san + " and meet " + response.san + " with " + next.san + ".";
  }
  return "Consider " + m.san + " before you commit.";

}

// Replay the mating attempt on the alternative board. The engine's top line
// often changes plans, obscuring which threat the recommended move stopped.
export function mateDefense(best: Move, threat?: Move): string {
  if (!threat?.san.endsWith("#") || best.color === threat.color) return "";
  const board = new Chess(best.after);
  if (board.isGameOver()) return "";
  const attempt = board.moves({verbose:true}).find(m=>m.lan===threat.lan);
  if (!attempt) {
    if (best.to===threat.from && best.captured===threat.piece)
      return labelOf(best) + " removes the attacking " + pieceNames[threat.piece] + " on " + threat.from + ".";
    const file=(square:string)=>square.charCodeAt(0);
    const rank=(square:string)=>Number(square[1]);
    const dx=file(threat.to)-file(threat.from), dy=rank(threat.to)-rank(threat.from);
    if ("qrb".includes(threat.piece)) {
      for(let step=1;step<Math.max(Math.abs(dx),Math.abs(dy));step++) {
        if(file(best.to)===file(threat.from)+step*Math.sign(dx) && rank(best.to)===rank(threat.from)+step*Math.sign(dy))
          return labelOf(best)+" blocks the "+pieceNames[threat.piece]+"’s path from "+threat.from+" to "+threat.to+".";
      }
    }
    return "After " + labelOf(best) + ", the move from " + threat.from + " to " + threat.to + " is no longer legal.";
  }
  if (attempt.san.endsWith("#")) return "";
  if (!attempt.san.endsWith("+")) return "After " + labelOf(best) + ", " + labelOf(attempt) + " no longer gives check.";
  const replies = new Chess(attempt.after).moves({verbose:true});
  const capture = replies.find(m=>m.captured && m.to===attempt.to);
  const intro = "After " + labelOf(best) + ", " + labelOf(attempt) + " gives check. ";
  if (capture?.captured) return intro + "The " + pieceNames[capture.piece] + " on " + capture.from +
    " can take the " + pieceNames[capture.captured] + " with " + labelOf(capture) + ".";
  const block = replies.find(m=>m.piece!=="k" && !m.captured);
  if (block) return intro + "You can block the check with " + labelOf(block) + ".";
  const escape = replies.find(m=>m.piece==="k");
  return escape ? intro + "Your king can escape with " + labelOf(escape) + "." : "";
}

export function feedback(played: Move, before: Evaluation, after: Evaluation, line: Move[]) {
  if (!line.length) return "";
  const reply = variation(played.after, after)[0];
  const best = line[0];
  const grade = assess(played, before, after)!;
  if (grade.verdict === "Missed mate") return (before.mate === 1 ? best.san + " delivers immediate checkmate." : best.san + " starts a forced mate in " + before.mate + " moves.") + " Look for checks before committing to " + played.san + ".";
  if (grade.verdict === "Allows mate" && reply) {
    const danger = reply.san.endsWith("#") ? "After " + played.san + ", " + reply.san + " is checkmate." :
      played.san + " allows a forced mate starting with " + reply.san + ".";
    return danger + " " + (mateDefense(best,reply) || "Try " + best.san + " to defend.");
  }
  if (grade.severity && reply) {
    const detail = idea(reply);
    const threat = detail.startsWith(reply.san) ? detail : "watch for " + reply.san + ".";
    return "After " + played.san + ", " + threat + " " + idea(best, line);
  }
  if (!grade.top) return played.san + " keeps a similar evaluation. " + idea(best, line);
  const action = idea(best, line);
  if (action.startsWith("Try ") || action.startsWith("Consider ")) return reply ? "You found the best move. Can you anticipate " + reply.san + " and plan your next move?" : "You found the engine’s top choice.";
  return action + (reply ? " Look for " + reply.san + " in reply." : "");
}

// Disposable, per-tab results. Neither the PGN nor the player's identity leaves the page.
// Key by initial position AND actual moves so edited PGNs cannot reuse stale results.
const cache = new Map<string, Report>();
type Job = { index: number; branch: Move[]; key: string; nodes: number };

export function startAnalysis(moves: Move[], end: Evaluation | undefined, publish: (data: Report) => void, failed: () => void) {
  const root = moves[0].before;
  const sequence = moves.map(moveKey);
  const id = root + " " + sequence.join(" ");
  const results: Report = cache.get(id) ?? {};
  if (end) results[moves.length] = end;
  cache.delete(id);
  cache.set(id, results);
  if (cache.size > 32) cache.delete(cache.keys().next().value!);

  const worker = new Worker("/engine/stockfish-19-lite-single.js");
  let stopped = false;
  let ready = false;
  let current: Job | undefined;
  let latest: Evaluation | undefined;
  let focus: Job[] = [];
  let nextIndex = 0;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;

  function close() {
    stopped = true;
    clearTimeout(deadline);
    clearTimeout(flushTimer);
    worker.terminate();
  }
  function fail() {
    if (stopped) return;
    close();
    failed();
  }
  function sendData() {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    if (!stopped) publish({...results});
  }
  function run() {
    if (stopped || !ready || current) return;
    const priority = focus.find(job => (results[job.key]?.nodes ?? 0) < job.nodes);
    while (nextIndex <= moves.length && results[nextIndex]) nextIndex++;
    if (!priority && nextIndex > moves.length) return;
    current = priority ?? {index: nextIndex, branch: [], nodes: scanNodes, key: String(nextIndex)};
    const { index, branch, nodes } = current;
    latest = undefined;
    // Supply the complete history for correct repetition and castling decisions.
    const path = [...sequence.slice(0,index), ...branch.map(moveKey)];
    worker.postMessage("position fen " + root + (path.length ? " moves " + path.join(" ") : ""));
    worker.postMessage("go nodes " + nodes + " depth " + (nodes === deepNodes ? 20 : nodes === scanNodes ? 12 : 16));
    deadline = setTimeout(fail, 30000);
  }
  function select(index: number, branch: Move[], deep = false) {
    const nodes = deep ? deepNodes : focusNodes;
    const key = keyFor(index,branch);
    if (branch.length && !results[key]) {
      const chess = new Chess(root);
      for (const m of [...moves.slice(0,index), ...branch]) chess.move(m);
      const finished = finalEvaluation(chess);
      if (finished) { results[key] = finished; queueMicrotask(sendData); }
    }
    focus = [{ index, branch, nodes, key }];
    if (branch.length) focus.push({ index, branch: [], nodes:focusNodes, key:String(index) });
    if (index < moves.length) focus.push({ index:index+1, branch:[], nodes, key:String(index+1) });
    run();
  }
  worker.onmessage = ({data}) => {
    if (stopped || typeof data !== "string") return;
    if (data === "uciok") {
      worker.postMessage("setoption name Hash value 16");
      worker.postMessage("isready");
    } else if (data === "readyok") {
      clearTimeout(deadline);
      ready = true;
      run();
    } else if (current && data.startsWith("info ")) {
      const info = /\bdepth (\d+).*?\bscore (cp|mate) (-?\d+).*?\bpv (.+)/.exec(data);
      if (!info || /upperbound|lowerbound/.test(data)) return;
      const { index, branch, nodes } = current;
      const fen = branch.at(-1)?.after || moves[index]?.before || moves[moves.length-1].after;
      const white = fen.split(" ")[1] === "w" ? 1 : -1;
      const score = white * Number(info[3]);
      const mate = info[2] === "mate" ? Math.abs(score) : undefined;
      latest = { depth:Number(info[1]), nodes, mate, cp:mate ? Math.sign(score)*mateValue : score, line:info[4].trim().split(/\s+/).slice(0,8) };
    } else if (current && data.startsWith("bestmove")) {
      clearTimeout(deadline);
      if (!latest) { fail(); return; }
      results[current.key] = latest;
      const important = focus.some(item => item.key === current?.key);
      current = undefined;
      if (important) sendData();
      else flushTimer ??= setTimeout(sendData,110);
      run();
    }
  };
  worker.onerror = fail;
  worker.onmessageerror = fail;
  deadline = setTimeout(fail, 35000);
  worker.postMessage("uci");
  queueMicrotask(sendData);
  return { select, close };
}
