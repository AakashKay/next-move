import type { Game } from "./model";

function rating(value: number | string | undefined) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function sideRating(game: Game, white: boolean) {
  const pattern = white ? /^\[WhiteElo\s+"(\d+)"\]/im : /^\[BlackElo\s+"(\d+)"\]/im;
  return rating(game.pgn?.match(pattern)?.[1]);
}

export function playerRating(game: Game): number | undefined {
  return rating(game.rating) ?? sideRating(game, game.color === "White");
}

export function opponentRating(game: Game): number | undefined {
  if (game.color !== "White" && game.color !== "Black") return undefined;
  return sideRating(game, game.color === "Black");
}

function startTime(game: Game) {
  return game.pgn?.match(/^\[UTCTime\s+"(\d{2}:\d{2}:\d{2})"\]/im)?.[1]
    || game.pgn?.match(/^\[(?:StartTime|Time)\s+"(\d{2}:\d{2}:\d{2})"\]/im)?.[1] || "";
}

/** Newest first. Keep the supplied order for games without a precise timestamp. */
export function gameOrder(a: Game, b: Game): number {
  return b.date.localeCompare(a.date) || startTime(b).localeCompare(startTime(a));
}

export const matchingGap = 150;

export function strength(game: Game) {
  const me = playerRating(game);
  const them = opponentRating(game);
  if (me === undefined || them === undefined) return "unknown";
  if (them < me - matchingGap) return "lower";
  if (them > me + matchingGap) return "higher";
  return "similar";
}

export function clockSetting(game: Game) {
  const raw = game.pgn?.match(/^\[TimeControl\s+"([^"]+)"\]/im)?.[1] || game.mode;
  const seconds = /^(\d+)(?:\+(\d+))?$/.exec(raw);
  if (!seconds) return "";
  const base = Number(seconds[1]);
  return (base % 60 ? base + "s" : base / 60) + "+" + (seconds[2] || "0");
}

// Anchor each clock to the numbered turn. Black's move number can be omitted
// when it directly follows White's move. Never infer a time from adjacent clocks.
export function thinkTime(game: Game, ply?: number) {
  if (ply === undefined || ply < 0 || ply % 2 !== (game.color === "White" ? 0 : 1)) return;
  const control = game.pgn?.match(/^\[TimeControl\s+"(\d+)(?:\+(\d+))?"\]/im);
  if (!control || /^\[FEN /im.test(game.pgn)) return;
  const moves = game.pgn.replace(/^\[[^\r\n]*\]/gm,"");
  if (moves.includes("(") || moves.includes(";")) return;
  const turn = Math.floor(ply / 2) + 1;
  const white = String.raw`\.(?!\.)\s*`;
  const black = String.raw`(?:\.\.\.\s*|${white}[^\s{}]+\s+(?:\{[^{}]*\}\s*)?)`;
  const prefix = game.color === "White" ? white : black;
  function readClock(move: number) {
    const record = new RegExp(String.raw`(?:^|\s)${move}${prefix}(?!\d+\.)([^\s{}]+)\s*\{[^{}]*?\[%clk\s+(\d+):([0-5]\d):([0-5]\d(?:\.\d+)?)\]`).exec(moves);
    if (!record) return;
    return {san: record[1], seconds: 3600*Number(record[2]) + 60*Number(record[3]) + Number(record[4])};
  }
  const before = turn === 1 ? Number(control[1]) : readClock(turn-1)?.seconds;
  const after = readClock(turn);
  if (before === undefined || !after) return;
  const spent = before + Number(control[2] || 0) - after.seconds;
  if (spent < 0 || spent > before + 1) return;
  return {before, spent: Math.round(spent * 10) / 10, move: turn + (game.color === "White" ? "." : "...") + after.san};
}
