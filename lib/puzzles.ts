import { Chess, type Move } from "chess.js";
import { type PuzzleResult, dateKey, parseDate } from "./model";

export type PuzzleStep = {
  move: string;
  reply?: string;
  followUp?: string;
  defenses?: Record<string, string>;
  next?: PuzzleStep[];
};

export type GamePuzzle = {
  id: string;
  title: string;
  theme: string;
  gameId: string;
  opponent: string;
  date: string;
  url: string;
  fen: string;
  played: string;
  switched: boolean;
  prompt: string;
  hint: string;
  lesson: string;
  goal: "line" | "mate-one" | "mate";
  steps: PuzzleStep[];
};

type PuzzleDecision = {step?: PuzzleStep; refutation?: Move};

// Confirm every legal defense, including quiet moves. Play one response with
// the fewest mating replies so the learner has to finish the combination.
export function mateInTwoReply(move: Move): PuzzleDecision {
  const board = new Chess(move.after);
  if (board.isGameOver()) return {};
  let selected: PuzzleStep | undefined;
  for (const reply of board.moves({verbose:true})) {
    const position = new Chess(reply.after);
    const mates = position.isDraw() ? [] : position.moves().filter(san => san.endsWith("#"));
    if (!mates.length) return {refutation:reply};
    if (selected?.next && selected.next.length <= mates.length) continue;
    selected = {
      move:move.lan, reply:reply.lan,
      followUp:(reply.color === "w" ? "White" : "Black")+" played "+reply.san+". Find checkmate now.",
      next:mates.map(san => ({move:new Chess(reply.after).move(san).lan})),
    };
  }
  return {step:selected};
}

// Generated mates in older journals only store candidate first moves.
export function generatedMateInTwo(puzzle: GamePuzzle) {
  return puzzle.id.startsWith("auto-") && puzzle.theme==="Mate in two";
}

export function puzzleDecision(puzzle: GamePuzzle, steps: PuzzleStep[], move: Move, first: boolean): PuzzleDecision {
  if (move.san.endsWith("#") && (puzzle.id.startsWith("auto-") || puzzle.goal!=="line")) {
    return {step:{move:move.lan}};
  }
  if (generatedMateInTwo(puzzle)) return first ? mateInTwoReply(move) : {};
  if (puzzle.goal==="mate-one" || (puzzle.goal==="mate" && !steps[0].reply)) return {};
  return {step:steps.find(step => step.move===move.lan)};
}

export type PuzzleOutcome = "assisted" | "solved" | "solved-clean";

export function needsPractice(result?: PuzzleResult) {
  return !!result && (!result.solvedOn || !(result.lastClean ?? result.firstTry));
}

// Space reviews by calendar days since the last recovery. Replaying the same
// position several times today must never push it further into the future.
export function recallDate(result?: PuzzleResult): string | undefined {
  if (!result?.solvedOn || needsPractice(result)) return;
  const last = result.lastSolvedOn || result.solvedOn;
  const day = parseDate(last);
  if (!Number.isFinite(day.getTime())) return;
  const start = parseDate(result.reviewStartedOn || result.solvedOn);
  const age = Math.round((day.getTime() - start.getTime()) / 86400000);
  day.setDate(day.getDate() + (age >= 21 ? 14 : age >= 7 ? 7 : age > 0 ? 3 : 1));
  return dateKey(day);
}

export function reviewDue(result?: PuzzleResult, today = dateKey()) {
  if (needsPractice(result)) return true;
  const due = recallDate(result);
  return !!due && due <= today;
}

export function nextPuzzle(results: Record<string, PuzzleResult>, afterId?: string, gamePuzzles: GamePuzzle[]=[]): GamePuzzle {
  const start = gamePuzzles.findIndex(p => p.id === afterId) + 1;
  const pack = [...gamePuzzles.slice(start), ...gamePuzzles.slice(0, start)].filter(p => p.id !== afterId);
  const today = dateKey();
  const rank = (r?: PuzzleResult) => !r ? 2 : needsPractice(r) ? 0 : reviewDue(r,today) ? 1 : 3;
  const last = (r?: PuzzleResult) => r?.lastAttemptedOn ?? r?.lastSolvedOn ?? r?.attemptedOn ?? "";
  return pack.sort((a, b) => {
    const x = results[a.id], y = results[b.id];
    return rank(x) - rank(y)
      || last(x).localeCompare(last(y))
      || (x?.solves ?? 0) - (y?.solves ?? 0);
  })[0] ?? gamePuzzles[0];
}
