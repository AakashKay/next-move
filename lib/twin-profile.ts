import { Chess, type Move } from "chess.js";
import type { Dashboard, Game, Review } from "./model";
import type { GamePuzzle } from "./puzzles";

export type Start = { fen: string; label: string; gameId?: string; leadIn?: string; original?: string };
export type Focus = { theme: string; count: number; cue: string; starts: Start[] };

// Standard opening positions and composed exercises, never another player's data.
// These give every focus a playable position without creating fictitious evidence.
const exercises = new Map<string, string[]>([
  ["Recaptures", [
    "After a capture, check what you can win back and calculate the next reply.",
    "rnbqkbnr/pp2pppp/3p4/8/3pP3/5N2/PPP2PPP/RNBQKB1R w KQkq - 0 4",
    "rnbqkb1r/ppp2ppp/4pn2/3P4/3P4/2N5/PP2PPPP/R1BQKBNR b KQkq - 0 4",
  ]],
  ["Hanging pieces", [
    "Check what the last move attacked. Count defenders before you move one away.",
    "r1bqkb1r/2pp1ppp/p1n2n2/1p2p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 0 6",
    "rnbqkb1r/pppppppp/5n2/4P3/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2",
  ]],
  ["King safety", [
    "Look for checks and mating threats before starting your own attack.",
    "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3",
    "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 3 3",
  ]],
  ["Missed tactics", [
    "Compare all checks and captures. Look for moves that attack two targets.",
    "3r3k/pp4pp/8/4N3/8/8/PP4PP/6K1 w - - 0 22",
    "6k1/pp4pp/8/8/4n3/8/PP4PP/3R3K b - - 0 22",
  ]],
  ["Calculation", [
    "Pick two moves and predict the toughest reply to each before deciding.",
    "r1bqk2r/pppp1ppp/2n2n2/8/1b1NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 3 6",
    "r1bqkb1r/ppp2ppp/2n2n2/3Pp1N1/2B5/8/PPPP1PPP/RNBQK2R b KQkq - 0 5",
  ]],
  ["Opening principles", [
    "Develop a fresh piece, contest the center and find a safe route for your king.",
    "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
    "rnbqkb1r/ppp2ppp/4pn2/3p2B1/2PP4/2N5/PP2PPPP/R2QKBNR b KQkq - 3 4",
  ]],
  ["Endgame technique", [
    "Count pawn moves to promotion and compare both kings’ routes.",
    "8/6pp/4k3/8/4K3/8/5PP1/8 w - - 0 34",
    "8/5pp1/8/3k4/8/2K5/PP6/8 b - - 0 40",
  ]],
  ["Positional play", [
    "Find your least active piece. Improve it without allowing a pawn break.",
    "r1bq1rk1/ppp1npbp/3p1np1/3Pp3/2P1P3/2N2N2/PP2BPPP/R1BQ1RK1 w - - 1 9",
    "r1bq1rk1/pp1nbppp/2p2n2/3p2B1/3P4/2NBP3/PPQ2PPP/R3K1NR w KQ - 2 9",
  ]],
]);

const key = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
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
    const starters = examples.map((fen,i) => ({ fen, label: "Practice position " + (i+1) }));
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
