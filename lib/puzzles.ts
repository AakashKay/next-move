
import type { PuzzleResult } from "./model";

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

export function nextPuzzle(results: Record<string, PuzzleResult>, afterId?: string, gamePuzzles: GamePuzzle[]=[]): GamePuzzle {
  const start = gamePuzzles.findIndex(p => p.id === afterId) + 1;
  const pack = [...gamePuzzles.slice(start), ...gamePuzzles.slice(0, start)].filter(p => p.id !== afterId);
  const rank = (r?: PuzzleResult) => !r ? 1 : !r.solvedOn ? 0 : needsPractice(r) ? 2 : 3;
  return pack.sort((a, b) => {
    const x = results[a.id], y = results[b.id];
    return rank(x) - rank(y)
      || (x?.lastSolvedOn ?? x?.attemptedOn ?? "").localeCompare(y?.lastSolvedOn ?? y?.attemptedOn ?? "")
      || (x?.solves ?? 0) - (y?.solves ?? 0);
  })[0] ?? gamePuzzles[0];
}
