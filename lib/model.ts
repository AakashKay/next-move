import type { AutoReport } from "./auto-review";
import type { GamePuzzle } from "./puzzles";
export const validHandle = (handle: string) => /^[a-zA-Z0-9_-]{3,32}$/.test(handle);

export const categories = [
  "Hanging pieces", "Missed tactics", "King safety", "Opening principles",
  "Time management", "Endgame technique", "Calculation", "Positional play",
] as const;

export const drills: Record<string, [string, string, number]> = {
  "Hanging pieces": ["Threat scan", "Solve 8 defensive puzzles. Before each move, name what your opponent threatens and check which pieces are undefended.", 15],
  "Missed tactics": ["Forcing moves", "Solve 8 mixed tactics. List all checks, captures, and threats before choosing a move. Reattempt any misses tomorrow.", 20],
  "King safety": ["Check the king", "Replay two reviewed positions. Find the first move that exposed your king and write down a safer candidate.", 15],
  "Opening principles": ["Opening recall", "Replay the first 10 moves from two games with this opening. Identify one development priority and one recurring pawn break.", 20],
  "Time management": ["Clock checkpoints", "Play one 15+10 game. Check your clock at moves 10 and 20 and note where you spent the most time.", 30],
  "Endgame technique": ["Convert the ending", "Practice five king-and-pawn positions. Predict the outcome before moving, then repeat any position you got wrong.", 20],
  "Calculation": ["Calculate before moving", "Choose five positions and calculate each candidate three plies deep. Write the line before checking the solution.", 20],
  "Positional play": ["Find the worst piece", "Pause at three middlegame positions. Identify your least useful piece and give it a specific improvement plan.", 15],
};

export type Game = {
  id: string; date: string; opponent: string; opening: string; result: string;
  color: string; mode: string; rating?: number; url: string; pgn: string;
  source: string; notes?: string;
};
export type Review = { tags: string[]; turningPoint: string; lesson: string; next: string; reviewedOn?: string; assisted?: boolean; ply?: number };
export type Activity = {
  id: string; type: string; title: string; date: string; minutes: number;
  solved: number; attempted: number; theme: string; notes: string; next: string;
  resource: string; drill?: string; sparring?: import("./twin-match").RecordCard;
};
export type Goal = { id: string; title: string; week: string; metric: string; target: number; done: boolean };
export type Resource = { id: string; name: string; type: string; status: string; cost: string; notes: string; decision: string };
export type CoachingWeek = {
  week: string; focus: string; sample: string;
  sessions: { id: string; date: string; title: string; minutes: number; type: string; theme: string; instructions: string; next: string; gameId?: string }[];
};
export type PuzzleResult = {
  id: string; attemptedOn: string; solvedOn: string | null; firstTry: boolean;
  solves?: number; lastSolvedOn?: string; lastClean?: boolean; lastAttemptedOn?: string;
  reviewStartedOn?: string;
  /** Monday of each active week. True once the puzzle was solved that week. */
  weeks?: Record<string, boolean>;
};
export type CoachQuestion = { id:string;question:string;gameId:string;createdAt:number;answer:string };
export type Dashboard = {
  questions:CoachQuestion[];
  originals:string[]; puzzles: GamePuzzle[]; reports: Record<string, AutoReport>; letters: Record<string,string>; aiEnabled:boolean; personal:boolean;
  handle: string; synced: number; games: Game[]; reviews: Record<string, Review>;
  activities: Activity[]; goals: Goal[]; resources: Resource[]; coachingWeek?: CoachingWeek;
  puzzleResults: Record<string, PuzzleResult>;
};
export const empty: Dashboard = { handle: "", questions:[], originals:[], personal:false, puzzles:[], reports:{}, letters:{}, aiEnabled:false, synced: 0, games: [], reviews: {}, activities: [], goals: [], resources: [], puzzleResults: {} };
export const dateKey = (date = new Date()) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
};
export const parseDate = (date: string) => new Date(date + "T12:00:00");
export const monday = (date = new Date()) => {
  const day = new Date(date);
  day.setDate(day.getDate() - (day.getDay() + 6) % 7);
  return dateKey(day);
};
export const formatDate = (date: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) =>
  date ? parseDate(date).toLocaleDateString("en-GB", opts) : "—";
export const safeLink = (url: string) => {
  try {
    const value = new URL(url);
    return ["http:", "https:"].includes(value.protocol) ? value.href : "";
  } catch { return ""; }
};
