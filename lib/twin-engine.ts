import { Chess, type Move, type Square } from "chess.js";
import { assess, feedback, finalEvaluation, labelOf, moveKey, openKingDiagonal, pieceNames, variation, type Evaluation } from "./engine";
import { appearances, type Match } from "./twin-match";

export type Tier = "mirror" | "pro" | "elite";
export type Style = { aggression: number; development: number; trades: number };
export type Grade = {
  repetition?:boolean;
  prediction?:string; guided?:boolean; continuation?:string[]; held: boolean | null; verdict: string; best: string; bestSan: string; line: string; explanation: string;
};
export type Reply = { uci: string; reason: string; pressure: boolean };

// This is a search budget and a limit on how much evaluation we will trade
// for player style and targeted pressure. There is no implied Elo conversion.
const levels = {
  mirror: { nodes: 4500, lines: 7, margin: 130, style: 85, pressure: 90, variety: 36 },
  pro: { nodes: 22000, lines: 5, margin: 50, style: 32, pressure: 58, variety: 12 },
  elite: { nodes: 75000, lines: 4, margin: 16, style: 10, pressure: 22, variety: 4 },
};
const gradeNodes = 24000;
const sign = (board: Chess) => board.turn() === "w" ? 1 : -1;
const relative = (value: number) => Math.max(-1, Math.min(1, value * 2 - 1));
const distance = (a: Square, b: Square) =>
  Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(Number(a[1]) - Number(b[1])));

function attributes(m: Move, theme: string, style: Style) {
  const board = new Chess(m.after);
  const remaining = board.board().flat().filter(p => p !== null);
  const pieces = remaining.filter(p => p.color === board.turn());
  const king = pieces.find(p => p.type === "k")!;
  const targets = pieces.filter(p => p.type !== "k" && board.attackers(p.square, m.color).includes(m.to));
  const officers = targets.filter(p => p.type !== "p");
  const loose = officers.find(p => !board.isAttacked(p.square, board.turn()));
  const check = board.isCheck();
  const fork = officers.length + Number(check) >= 2;
  const isTrade = !!m.captured && board.moves({verbose: true}).some(r => r.to === m.to && r.captured);
  const develops = (["b", "n"].includes(m.piece) && m.from[1] === (m.color === "w" ? "1" : "8")) ||
    m.isKingsideCastle() || m.isQueensideCastle();
  const attack = check || officers.length > 0;
  const forcing = attack || !!m.captured;
  const styleFit = ((attack ? 1 : 0) * relative(style.aggression) +
    Number(develops) * relative(style.development) + Number(isTrade) * relative(style.trades)) / 2;
  const center = ["d4", "d5", "e4", "e5"].includes(m.to);
  const nearKing = targets.some(p => distance(p.square, king.square) === 1);
  const openedLine = m.piece==="p" && (m.from==="e7" || m.from==="e2") && openKingDiagonal(board);
  const advanced = m.piece === "p" && (m.color === "w" ? Number(m.to[1]) >= 6 : Number(m.to[1]) <= 3);
  let pressure = 0;
  switch (theme) {
    case "Recaptures": pressure = isTrade ? 1 : m.captured ? .35 : 0; break;
    case "Hanging pieces": pressure = loose ? 1 : officers.length ? .85 : m.captured ? .35 : 0; break;
    case "King safety": pressure = check ? 1 : nearKing || openedLine ? .8 : 0; break;
    // The resulting position determines the phase of the player's decision.
    case "Opening principles":
      if (board.moveNumber() <= 12 && remaining.length > 10)
        pressure = center || develops ? 1 : attack ? .6 : 0;
      break;
    case "Endgame technique":
      if (remaining.length <= 10)
        pressure = m.promotion || advanced ? 1 : m.piece === "k" || m.piece === "p" || isTrade ? .65 : 0;
      break;
    case "Positional play": pressure = center || loose ? 1 : officers.length ? .65 : 0; break;
    case "Missed tactics": pressure = fork ? 1 : attack || isTrade ? .75 : 0; break;
    default: pressure = fork || isTrade || check ? 1 : forcing ? .65 : 0;
  }
  const target = loose || officers[0] || targets[0];
  const reason = m.san.endsWith("#") ? "Checkmate." :
    m.promotion ? "Promoted to a " + pieceNames[m.promotion] + "." :
    isTrade && theme === "Recaptures" ? "An exchange on " + m.to + ". Check for a stronger reply before taking back." :
    check && officers.length ? "Check and an attack on the " + pieceNames[target!.type] + " on " + target!.square + "." :
    check ? "Check. Compare captures, blocks and king moves." :
    openedLine ? "The pawn move opens the queen’s diagonal from "+openedLine.from+" to "+openedLine.to+"." :
    fork ? "A fork hits " + officers.slice(0, 2).map(p => p.square).join(" and ") + "." :
    target ? "Attacks the " + (loose ? "undefended " : "") + pieceNames[target.type] + " on " + target.square + "." :
    isTrade ? "An exchange is possible on " + m.to + "." :
    m.captured ? "Takes the " + pieceNames[m.captured] + " on " + (m.isEnPassant() ? m.to[0] + m.from[1] : m.to) + "." :
    m.san.startsWith("O-O") ? "Castles and brings the rook into play." :
    center ? "Claims space on " + m.to + " in the center." :
    develops ? "Develops the " + pieceNames[m.piece] + " to " + m.to + "." :
    advanced ? "Pushes a pawn closer to promotion." :
    "Plays " + m.san + ". What changed on the board?";
  return { pressure, reason, styleFit };
}

// One worker per match. Serialize UCI requests so a late result cannot
// accidentally complete a different search. Termination also cancels startup.
export class TwinEngine {
  private worker?: Worker;
  private stopped = false;
  private cancel?: () => void;
  private tail = Promise.resolve();

  dispose() {
    this.stopped = true;
    this.cancel?.();
    this.worker?.terminate();
    this.worker = undefined;
  }

  private ask(commands: string[], done: (s: string) => boolean) {
    return new Promise<void>((resolve, reject) => {
      const worker = this.worker;
      if (!worker || this.stopped) return reject(new Error("Match stopped."));
      const timeout = setTimeout(() => finish(new Error("Stockfish timed out.")), 35000);
      const finish = (error?: unknown) => {
        clearTimeout(timeout);
        this.cancel = undefined;
        worker.onmessage = worker.onmessageerror = worker.onerror = null;
        if (error) {
          worker.terminate();
          this.worker = undefined;
          reject(error);
        } else resolve();
      };
      this.cancel = () => finish(new Error("Match stopped."));
      worker.onerror = worker.onmessageerror = () => finish(new Error("Stockfish unavailable."));
      worker.onmessage = ({ data }) => {
        try { if (typeof data === "string" && done(data.trim())) finish(); }
        catch (error) { finish(error); }
      };
      try { for (const command of commands) worker.postMessage(command); }
      catch (error) { finish(error); }
    });
  }

  private search(board: Chess, nodes: number, count = 1, history?: Match, played?:string): Promise<Evaluation[]> {
    const task = this.tail.then(async () => {
      if (this.stopped) throw new Error("Match stopped.");
      if (!this.worker) {
        this.worker = new Worker("/engine/stockfish-19-lite-single.js");
        await this.ask(["uci"], s => s === "uciok");
        await this.ask(["setoption name Hash value 16", "isready"], s => s === "readyok");
      }
      const batches:Evaluation[][]=[];
      const path=history?.turns.map(t=>t.uci)??[];
      if(played&&history)path.push(played);
      const position="position fen "+(history?.fen??board.fen())+(path.length?" moves "+path.join(" "):"");
      // Reset search state so a previous deep grade cannot leak into Mirror.
      const commands = ["ucinewgame", "setoption name MultiPV value " + count,
        position, "go nodes " + nodes + " depth 17"];
      await this.ask(commands, s => {
        if (s.startsWith("bestmove")) return true;
        if (!s.startsWith("info depth ")) return false;
        const match = /depth (\d+).*?multipv (\d+) score (cp|mate) (-?\d+).*?\bpv (.+)/.exec(s);
        if (!match) return false;
        const depth = Number(match[1]), rank = Number(match[2]), score = Number(match[4]) * sign(board);
        const mate = match[3] === "mate" ? Math.abs(score) : undefined;
        if(rank===1)batches.push([]);
        const batch=batches.at(-1);
        if(!batch || rank!==batch.length+1 || /upperbound|lowerbound/.test(s))return false;
        batch.push({depth, nodes, mate, cp: mate ? Math.sign(score) * 32000 : score,
          line: match[5].split(/\s+/).slice(0, 6)});
        return false;
      });
      // A partial batch can repeat a lower depth for only its final ranks.
      // Keep it separate so it cannot overwrite the last complete batch.
      const legal = new Set(board.moves({verbose: true}).map(moveKey));
      let fallback:Evaluation|undefined;
      for (const lines of batches.reverse()) {
        if(!lines.length || !legal.has(lines[0].line[0]))continue;
        fallback??=lines[0];
        if (lines.length===count && lines.every(e=>e.depth===lines[0].depth && legal.has(e.line[0]))
          && new Set(lines.map(e=>e.line[0])).size===count)return lines;
      }
      if(fallback)return [fallback];
      throw new Error("Stockfish could not evaluate this position.");
    });
    this.tail = task.then(() => {}, () => {});
    return task;
  }

  async hint(fen:string,history?:Match) {
    const [best]=await this.search(new Chess(fen),gradeNodes,1,history);
    return best.line[0];
  }

  async grade(fen: string, uci: string, history?:Match): Promise<Grade> {
    const board = new Chess(fen);
    const player = sign(board);
    const forced = board.moves().length === 1;
    const afterBoard = new Chess(fen);
    const move = afterBoard.move(uci);
    const [best] = await this.search(board, gradeNodes,1,history);
    const moves = variation(fen, best);
    const details = { best: best.line[0], bestSan: moves[0].san, line: moves.slice(0, 4)
      .map((m, i) => i === 0 || m.color === "w" ? labelOf(m) : m.san).join(" ") };
    if (forced || best.cp * player <= -400) return {
      ...details, held: null, verdict: forced ? "Forced move" : "Already losing",
      explanation: forced ? "There was only one legal move. This turn is unscored." :
        "Stockfish already saw a decisive disadvantage. This turn is unscored.",
    };
    // A FEN alone cannot tell us the move has already ended the game.
    const repetition = history && appearances(history,move.after)>=2;
    const after:Evaluation = finalEvaluation(afterBoard) ?? (repetition
      ? {cp:0,depth:0,nodes:0,line:[],ending:"Threefold repetition"}
      : (await this.search(afterBoard, gradeNodes,1,history,uci))[0]);
    const grade = assess(move, best, after)!;
    const continuation = (grade.top && !after.ending ? best.line.slice(1) : after.line).slice(0,3);
    return { ...details, continuation, repetition, held: grade.severity < 2, verdict: grade.verdict,
      explanation: repetition ? move.san+" repeats the position for the third time and ends the game in a draw." :
        feedback(move, best, {...after, line:continuation}, moves) };
  }

  async reply(fen: string, theme: string, tier: Tier, style: Style, book: string[] = [],history?:Match): Promise<Reply> {
    const board = new Chess(fen);
    if (board.isGameOver()) throw new Error("The match has ended.");
    const level = levels[tier];
    const lines = await this.search(board, level.nodes, Math.min(board.moves().length, level.lines),history);
    const best = lines[0];
    const options = lines.map((e, rank) => {
      const m = variation(fen, e)[0];
      const { reason, pressure, styleFit } = attributes(m, theme, style);
      const loss = (best.cp - e.cp) * sign(board);
      // Prefer repertoire moves only inside the level's safety margin.
      const frequency = book.filter(uci => uci === e.line[0]).length;
      const bookBonus = frequency ? 500 + Math.min(50, frequency * 6) : 0;
      // Keep forced wins, and maximize survival time in forced losses.
      const score = best.mate || loss > level.margin ? -rank * 10000 :
        bookBonus + level.pressure * pressure + level.style * styleFit + Math.random() * level.variety - loss;
      return { score, reply: { uci: moveKey(m), reason: (frequency ? "From your repertoire. " : "") + reason, pressure: pressure >= .6 } };
    });
    options.sort((a, b) => b.score - a.score);
    return options[0].reply;
  }
}
