import { Chess, type Move } from "chess.js";
import type { Dashboard, Game, Review } from "./model";
import type { GamePuzzle } from "./puzzles";

export type Start = { fen: string; label: string; gameId?: string; leadIn?: string; original?: string };
export type Focus = { theme: string; count: number; cue: string; starts: Start[] };

// Standard opening positions and composed exercises, never another player's data.
// These give every focus a playable position without creating fictitious evidence.
type Exercise = { fen:string; leadIn?:string; question?:string };
const exercises = new Map<string, [string,...Exercise[]]>([
  ["Recaptures", [
    "After a capture, check what you can win back and calculate the next reply.",
    { fen:"rnbqkbnr/pp2pppp/3p4/8/3pP3/5N2/PPP2PPP/RNBQKB1R w KQkq - 0 4", leadIn:"c5d4" },
    { fen:"rnbqkb1r/ppp2ppp/4pn2/3P4/3P4/2N5/PP2PPPP/R1BQKBNR b KQkq - 0 4", leadIn:"c4d5" },
    { fen:"r1bqk2r/pppp1ppp/2n2n2/2b5/2BpP3/2P2N2/PP3PPP/RNBQK2R w KQkq - 0 6", leadIn:"e5d4" },
    { fen:"rnbq1rk1/p1p1bpp1/1p2pn1p/3P4/3P3B/2N1PN2/PP3PPP/R2QKB1R b KQ - 0 8", leadIn:"c4d5" },
  ]],
  ["Hanging pieces", [
    "Check what the last move attacked. Count defenders before you move one away.",
    { fen:"r1bqkb1r/2pp1ppp/p1n2n2/1p2p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 0 6", leadIn:"b7b5" },
    { fen:"rnbqkb1r/pppppppp/5n2/4P3/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2", leadIn:"e4e5" },
    { fen:"r2qkbnr/ppp2ppp/2np4/4p3/2B1P1b1/5N1P/PPPP1PP1/RNBQ1RK1 b kq - 0 5", leadIn:"h2h3" },
    { fen:"rnbqkb1r/pp3ppp/3p1n2/4p3/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6", leadIn:"e7e5" },
  ]],
  ["King safety", [
    "Look for checks and mating threats before starting your own attack.",
    { fen:"r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3", leadIn:"d1h5",
      question:"White’s queen and bishop both aim at f7. How can you stop checkmate there?" },
    { fen:"r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 3 3", leadIn:"d1f3",
      question:"White threatens checkmate on f7. Can you block the queen’s path or add a defender?" },
    { fen:"rnb1kbnr/pp1ppppp/8/q7/3pP3/5N2/PPP2PPP/RNBQKB1R w KQkq - 2 4", leadIn:"d8a5",
      question:"The queen checks along a5–e1. Can you block the diagonal and help your development?" },
    { fen:"rnbqk1nr/ppp2ppp/4p3/3p4/QbPP4/2N5/PP2PPPP/R1B1KBNR b KQkq - 3 4", leadIn:"d1a4",
      question:"White’s queen checks along a4–e8. Which piece can block the check and join the game?" },
  ]],
  ["Missed tactics", [
    "Compare all checks and captures. Look for moves that attack two targets.",
    { fen:"3r3k/pp4pp/8/4N3/8/8/PP4PP/6K1 w - - 0 22",
      question:"Can your knight check the king on h8 and attack the rook on d8 at the same time?" },
    { fen:"6k1/pp4pp/8/8/4n3/8/PP4PP/3R3K b - - 0 22",
      question:"Can your knight check the king on h1 and attack the rook on d1 at the same time?" },
    { fen:"6k1/r4ppp/8/8/8/8/5PPP/4R1K1 w - - 0 24",
      question:"Black’s pawns leave the king no escape off the back rank. Can you give checkmate in one move?" },
    { fen:"3r2k1/5ppp/8/8/8/8/R4PPP/6K1 b - - 0 24",
      question:"White’s king is trapped behind its pawns. Which rook move gives checkmate now?" },
  ]],
  ["Calculation", [
    "Pick two moves and predict the toughest reply to each before deciding.",
    { fen:"r1bqk2r/pppp1ppp/2n2n2/8/1b1NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 3 6", leadIn:"f8b4",
      question:"The bishop on b4 pins your c3 knight to your king. What happens if your other knight takes on c6?" },
    { fen:"r1bqkb1r/ppp2ppp/2n2n2/3Pp1N1/2B5/8/PPPP1PPP/RNBQK2R b KQkq - 0 5", leadIn:"e4d5",
      question:"White’s knight attacks f7. The pawn on d5 blocks its own bishop on c4. Compare taking on d5 with attacking that bishop." },
    { fen:"r1bqkb1r/pppp1ppp/2n2n2/8/2BpP3/5N2/PPP2PPP/RNBQK2R w KQkq - 0 5", leadIn:"e5d4",
      question:"Black just took on d4. Compare taking back immediately with castling first. What could Black attack next?" },
    { fen:"r1bqk1nr/pppp1ppp/2n5/2b1p3/1PB1P3/5N2/P1PP1PPP/RNBQK2R b KQkq - 0 4", leadIn:"b2b4",
      question:"White offers a pawn on b4. If your bishop takes it, how will you answer a pawn advance to c3?" },
  ]],
  ["Opening principles", [
    "Develop a fresh piece, contest the center and find a safe route for your king.",
    { fen:"r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4", leadIn:"f8c5",
      question:"You can castle now or prepare to push the d-pawn two squares. How would you support it on d4?" },
    { fen:"rnbqkb1r/ppp2ppp/4pn2/3p2B1/2PP4/2N5/PP2PPPP/R2QKBNR b KQkq - 3 4", leadIn:"c1g5",
      question:"The bishop on g5 pins your knight to your queen. Can you break the pin and prepare to castle?" },
    { fen:"rnbqk2r/pppp1ppp/4pn2/8/1bPP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 2 4", leadIn:"f8b4",
      question:"Your knight on c3 is pinned. How could you develop another piece to help it?" },
    { fen:"rnbqkb1r/pp2pppp/3p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R b KQkq - 2 5", leadIn:"b1c3",
      question:"White has two central knights. Compare developing a piece with stopping a knight or bishop from reaching b5." },
  ]],
  ["Endgame technique", [
    "Count pawn moves to promotion and compare both kings’ routes.",
    { fen:"8/6pp/4k3/8/4K3/8/5PP1/8 w - - 0 34",
      question:"Both kings are central. Which route brings your king closer to the pawns without letting Black in?" },
    { fen:"8/5pp1/8/3k4/8/2K5/PP6/8 b - - 0 40",
      question:"The pawns are on opposite wings. Count the moves to promotion for each side before you choose." },
    { fen:"8/5k2/8/4P3/4K3/8/8/8 w - - 0 41",
      question:"Your pawn needs help to reach e8. Where can you put your king to help it advance?" },
    { fen:"8/8/8/8/2k5/1p6/8/4K3 b - - 0 49",
      question:"Your b-pawn is two moves from promotion. Can White’s king catch it, and how can your king help?" },
  ]],
  ["Positional play", [
    "Find your least active piece. Improve it without allowing a pawn break.",
    { fen:"r1bq1rk1/ppp1npbp/3p1np1/3Pp3/2P1P3/2N2N2/PP2BPPP/R1BQ1RK1 w - - 1 9",
      question:"The center is locked. Where can you gain space on the queenside and challenge Black’s pawns?" },
    { fen:"r1bq1rk1/pp1nbppp/2p2n2/3p2B1/3P4/2NBP3/PPQ2PPP/R3K1NR w KQ - 2 9",
      question:"Your king is still in the center. Compare making room for your pieces with preventing a knight from reaching g4." },
    { fen:"r1bq1rk1/2p1bppp/p1np1n2/1p2p3/4P3/1BP2N2/PP1P1PPP/RNBQR1K1 w - - 1 9", leadIn:"e8g8",
      question:"Before advancing your d-pawn, look for a possible pin on your knight on f3. Can you prevent it?" },
    { fen:"rnbq1rk1/ppp2pbp/3p1np1/4p3/2PPP3/2N2N2/PP2BPPP/R1BQ1RK1 b - - 1 7", leadIn:"e1g1",
      question:"The pawns clash in the center. If you capture on d4, where can your queenside knight develop next?" },
  ]],
]);

const key = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
export function exerciseAt(theme:string,fen:string) {
  const positions=exercises.get(theme);
  if(!positions)return;
  const [, ...examples]=positions;
  return examples.find(example=>key(example.fen)===key(fen));
}
const uci = (move: Move) => move.from + move.to + (move.promotion || "");
// Journals replace game objects on edit. Cache only while the object stays alive.
const histories = new WeakMap<Game, Move[]>();
function replay(game: Game) {
  const cached = histories.get(game);
  if (cached) return cached;
  let moves: Move[] = [];
  try {
    const chess = new Chess();
    chess.loadPgn(game.pgn);
    const line = chess.history({ verbose: true });
    if (line[0]?.before === new Chess().fen() && !line.some(m => m.san === "--")) moves = line;
  } catch { /* A manual record may have no playable score. Keep its review tags. */ }
  histories.set(game, moves);
  return moves;
}

function decision(m: Move) {
  const position = new Chess(m.before);
  return !position.isDraw() && position.moves().length > 1;
}

// Only count a missed recapture if a reviewed alternative really takes back on
// the last capture square. A deliberate in-between move alone is not evidence.
function missedRecapture(moves: Move[], i: number, answers: string[]) {
  const last = moves[i - 1], played = moves[i];
  if (!last?.captured || played.to === last.to || !answers.length) return false;
  return answers.every(answer => {
    try {
      const better = new Chess(played.before).move(answer);
      return better.captured && better.to === last.to;
    } catch { return false; }
  });
}

export function twinProfile(data: Dashboard) {
  const book: Record<string, string[]> = {};
  const tags = new Map<string, Set<string>>();
  const positions = new Map<string, Start[]>();
  const puzzles = new Map<string, GamePuzzle[]>();
  for (const p of data.puzzles) {
    if (p.switched) continue;
    if (!puzzles.has(p.gameId)) puzzles.set(p.gameId, []);
    puzzles.get(p.gameId)!.push(p);
  }
  let sample = 0, reviewed = 0, parsed = 0;
  let checks = 0, swaps = 0, own = 0, developed = 0, early = 0;
  const seen = new Set<string>();
  for (const game of data.games) {
    if (seen.has(game.id)) continue;
    seen.add(game.id);
    const report = data.reports[game.id];
    const reviews = [data.reviews[game.id], report?.review].filter((r): r is Review => !!r);
    if (reviews.length) reviewed++;
    function register(theme: string, move?: Move) {
      if (!exercises.has(theme)) return;
      if (!tags.has(theme)) tags.set(theme, new Set());
      tags.get(theme)!.add(game.id);
      if (!move) return;
      const list = positions.get(theme) ?? [];
      if (list.length >= 12 || list.some(s => key(s.fen) === key(move.before)) || !decision(move)) return;
      const label = "vs " + (game.opponent || "opponent") + " · move " + move.before.split(" ")[5];
      const prior=moves[moves.indexOf(move)-1];
      list.push({ fen: move.before, label, gameId: game.id, original: move.san,
        leadIn:prior?.after===move.before ? prior.lan : undefined });
      positions.set(theme, list);
    }
    for (const r of reviews) for (const tag of r.tags) register(tag);

    // The journal is newest first. Bound PGN parsing even for large archives.
    const side = game.color === "White" ? "w" : game.color === "Black" ? "b" : null;
    if (!side || !game.pgn || game.pgn.length > 65536 || parsed >= 24) continue;
    parsed++;
    const moves = replay(game);
    if (!moves.some(m => m.color === side)) continue;
    sample++;
    for (const [i, m] of moves.entries()) {
      if (m.color !== side) continue;
      own++;
      if (/[+#]$/.test(m.san)) checks++;
      if (m.captured && moves[i+1]?.captured && moves[i+1].to === m.to) swaps++;
      if (i < 16) {
        early++;
        if ((/[bn]/.test(m.piece) && m.from[1] === (side === "w" ? "1" : "8")) || m.san.startsWith("O-O")) developed++;
      }
      if (i < 12) (book[key(m.before)] ??= []).push(uci(m));
    }
    if (!reviews.length) continue;
    for (const review of reviews) {
      const i = review.ply;
      if (i === undefined || !Number.isInteger(i) || i < 0 || i > moves.length) continue;
      // A manual pin may be one ply after the decision. Engine pins are exact.
      const at: number = moves[i]?.color === side ? i : review.assisted ? -1 : i - 1;
      const move: Move | undefined = moves[at];
      if (move?.color !== side) continue;
      // Engine tags can span multiple moments. Its pinned ply is the primary issue.
      const theme = review.tags.find(tag => exercises.has(tag));
      if (!theme) continue;
      register(theme, move);
      const alternative = review.assisted && review.turningPoint.split("→")[1]?.trim().replace(/^\d+[.…]+\s*/, "");
      if (alternative && missedRecapture(moves, at, [alternative])) register("Recaptures", move);
    }
    for (const puzzle of puzzles.get(game.id) ?? report?.puzzles ?? []) {
      if (puzzle.switched) continue;
      const at = moves.findIndex(m => m.color === side && key(m.before) === key(puzzle.fen) && m.san === puzzle.played);
      const move: Move | undefined = moves[at];
      if (!move || puzzle.steps.some(s => s.move === uci(move))) continue;
      if (missedRecapture(moves, at, puzzle.steps.map(s => s.move))) register("Recaptures", move);
      if (tags.get(puzzle.theme)?.has(game.id)) register(puzzle.theme, move);
    }
  }
  const focuses: Focus[] = [];
  for (const [theme, [cue, ...examples]] of exercises) {
    const starters = examples.map(({fen,leadIn},i) => ({ fen, leadIn, label: "Practice position " + (i+1) }));
    const starts = [...(positions.get(theme) ?? []), ...starters.filter(s=>!positions.get(theme)?.some(x=>key(x.fen)===key(s.fen)))];
    focuses.push({ theme, count: tags.get(theme)?.size ?? 0, starts, cue });
  }
  focuses.sort((a,b) => b.count - a.count || Number(!!b.starts[0].gameId) - Number(!!a.starts[0].gameId));

  // These are tuning anchors for the move selector, not rating estimates.
  // Shrink short samples toward neutral so one early check cannot define a style.
  function weight(value: number, total: number, midpoint: number, prior: number) {
    const rate = (value + prior * midpoint) / (total + prior);
    return Math.min(1, rate / (2 * midpoint));
  }
  const style = {
    aggression: weight(checks, own, .08, 45),
    development: weight(developed, early, .45, 16),
    trades: weight(swaps, own, .13, 45),
  };
  const pct = (n: number, d: number) => Math.round(100 * n / d) + "%";
  const strongest = Math.max(style.aggression, style.trades, style.development);
  const styleLabel = !sample ? "Balanced" : own < 24 ? "Learning your style" : strongest < .54 ? "Balanced"
    : strongest === style.aggression ? "Check seeker" : strongest === style.trades ? "Exchange seeker" : "Fast development";
  const styleDetail = sample
    ? pct(checks, own) + " of your moves gave check. " + pct(swaps, own) + " were captures met by a recapture. " +
      pct(developed, early) + " of your first eight moves developed a minor piece or castled."
    : "Import a game to teach your twin your opening moves and playing habits.";
  return { style, styleLabel, styleDetail, sample, reviewed, focuses, book };
}
