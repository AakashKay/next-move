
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



export type PuzzleOutcome = "assisted" | "solved" | "solved-clean";

export function needsPractice(result?: PuzzleResult) {
  return !!result && (!result.solvedOn || !(result.lastClean ?? result.firstTry));
}

// Space reviews by calendar days since the first solve. Replaying the same
// position several times today must never push it further into the future.
export function recallDate(result?: PuzzleResult): string | undefined {
  if (!result?.solvedOn || needsPractice(result)) return;
  const last = result.lastSolvedOn || result.solvedOn;
  const day = parseDate(last);
  if (!Number.isFinite(day.getTime())) return;
  const age = Math.round((day.getTime() - parseDate(result.solvedOn).getTime()) / 86400000);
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
  return pack.sort((a, b) => {
    const x = results[a.id], y = results[b.id];
    return rank(x) - rank(y)
      || (x?.lastSolvedOn ?? x?.attemptedOn ?? "").localeCompare(y?.lastSolvedOn ?? y?.attemptedOn ?? "")
      || (x?.solves ?? 0) - (y?.solves ?? 0);
  })[0] ?? gamePuzzles[0];
}
