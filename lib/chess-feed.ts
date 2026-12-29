import { type Game, validHandle } from "./model";

type Player = { username?: string; rating?: number; result?: string };
export type ArchiveGame = {
  uuid?: string; url?: string; pgn?: string; end_time?: number; time_class?: string;
  rules?: string; eco?: string; white?: Player; black?: Player;
};

export class FeedError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export class PayloadTooLarge extends Error {}

// Enforce the actual byte count even for chunked or compressed bodies.
export async function readJson(input: Request | Response, limit: number): Promise<unknown> {
  if (Number(input.headers.get("content-length")) > limit) throw new PayloadTooLarge();
  const reader = input.body?.getReader();
  if (!reader) throw new Error("Missing body.");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "", bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        void reader.cancel().catch(() => {});
        throw new PayloadTooLarge();
      }
      text += decoder.decode(value, { stream:true });
    }
    return JSON.parse(text + decoder.decode());
  } finally { reader.releaseLock(); }
}

const draws = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);
const maxGames = 50;

function asGame(game: ArchiveGame, handle: string): Game | undefined {
  if (game?.rules !== "chess" || typeof game.pgn !== "string" || game.pgn.length > 65536 || !game.pgn.trim()) return;
  if (!game.end_time || !Number.isSafeInteger(game.end_time) || game.end_time < 1 || game.end_time > 253402300799) return;
  const white = typeof game.white?.username === "string" && game.white.username.toLowerCase() === handle;
  const me = white ? game.white : game.black;
  const other = white ? game.black : game.white;
  if (typeof me?.username !== "string" || me.username.toLowerCase() !== handle) return;
  const url = typeof game.url === "string" && /^https:\/\/(?:www\.)?chess\.com\/game\/(?:daily|live)\/\d{1,24}\/?$/i.test(game.url) ? game.url : "";
  const id = typeof game.uuid === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(game.uuid) ? game.uuid : url;
  if (!id) return;
  const eco = typeof game.eco === "string" && game.eco || game.pgn.match(/^\[ECOUrl "([^"\r\n]+)"\]/m)?.[1] || "";
  const opening = eco.split("/").pop()?.replaceAll("-", " ") || game.pgn.match(/^\[Opening "([^"\r\n]+)"\]/m)?.[1] || "Unclassified";
  return {
    id:"chess:" + id, source:"Chess.com", url, date:new Date(game.end_time * 1000).toISOString().slice(0,10),
    opponent:typeof other?.username === "string" ? other.username.slice(0,64) : "Unknown",
    color:white ? "White" : "Black", opening:opening.slice(0,160), pgn:game.pgn,
    result:me.result === "win" ? "Win" : other?.result === "win" ? "Loss" : draws.has(me.result ?? "") ? "Draw" : "Other",
    mode:typeof game.time_class === "string" ? game.time_class.slice(0,24) : "unknown",
    rating:typeof me.rating === "number" && Number.isSafeInteger(me.rating) ? me.rating : undefined,
  };
}

export async function getArchive(handle: string, months = 3): Promise<Game[]> {
  if (!validHandle(handle)) throw new FeedError("Enter a valid Chess.com username.", 400);
  const username = handle.toLowerCase();
  const base = "https://api.chess.com/pub/player/" + username + "/games/";
  const signal = AbortSignal.timeout(15000);
  async function get(path: string, limit: number) {
    const response = await fetch(base + path, {
      headers: { Accept:"application/json", "User-Agent":"Next Move chess journal" },
      redirect:"error", signal,
    });
    if (response.status === 404 && path === "archives") throw new FeedError("Chess.com could not find this profile.", 404);
    if (response.status === 429) throw new FeedError("Chess.com is limiting requests. Please try again later.", 429);
    if (!response.ok) throw new FeedError("Chess.com archives are temporarily unavailable.", 502);
    return readJson(response, limit);
  }

  const list = await get("archives", 128 * 1024) as { archives?: unknown };
  if (!Array.isArray(list?.archives)) throw new Error("Invalid archives.");
  const paths = new Set<string>();
  for (const url of list.archives) {
    if (typeof url !== "string" || !url.toLowerCase().startsWith(base)) continue;
    const month = url.slice(base.length);
    if (/^\d{4}\/(0[1-9]|1[0-2])$/.test(month)) paths.add(month);
  }

  const games: Game[] = [];
  const seen = new Set<string>();
  const encoder = new TextEncoder();
  let remaining = 1024 * 1024;
  // Monthly archives can contain thousands of games. Fetch serially and stop
  // as soon as the newest records fill the response.
  for (const path of [...paths].sort().reverse().slice(0, Math.max(0, Math.min(months,3)))) {
    const archive = await get(path, 16 * 1024 * 1024) as { games?: ArchiveGame[] };
    if (!Array.isArray(archive?.games)) throw new Error("Invalid games.");
    archive.games.sort((a,b) => (Number(b?.end_time) || 0) - (Number(a?.end_time) || 0));
    for (const row of archive.games) {
      const game = asGame(row, username);
      if (!game || seen.has(game.id)) continue;
      remaining -= encoder.encode(JSON.stringify(game)).length + 1;
      if (remaining < 0) return games;
      games.push(game);
      seen.add(game.id);
      if (games.length === maxGames) return games;
    }
  }
  return games;
}
