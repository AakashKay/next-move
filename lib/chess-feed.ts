import { type Game, validHandle } from "./model";

type Player = { username?: string; rating?: number; result?: string };
export type ArchiveGame = {
  uuid?: string; url?: string; pgn?: string; end_time?: number; time_class?: string;
  rules?: string; eco?: string; white?: Player; black?: Player;
};

export function chessRecords(games: ArchiveGame[], handle: string): Game[] {
  return games.flatMap(game => {
    if (game.rules && game.rules !== "chess") return [];
    const white = game.white?.username?.toLowerCase() === handle;
    const me = white ? game.white : game.black;
    const other = white ? game.black : game.white;
    const id = game.uuid || game.url;
    if (!id || me?.username?.toLowerCase() !== handle || !game.end_time) return [];
    const pgn = game.pgn || "";
    const eco = game.eco || pgn.match(/^\[ECOUrl "([^"]+)"\]/m)?.[1] || "";
    const opening = eco.split("/").pop()?.replaceAll("-", " ") || pgn.match(/^\[Opening "([^"]+)"\]/m)?.[1] || "Unclassified";
    const draws = ["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"];
    const result = me.result === "win" ? "Win" : other?.result === "win" ? "Loss" : draws.includes(me.result || "") ? "Draw" : "Other";
    return [{
      id: "chess:" + id, date: new Date(game.end_time * 1000).toISOString().slice(0,10),
      opponent: other?.username || "Unknown", opening, color: white ? "White" : "Black",
      result, mode: game.time_class || "unknown", rating: me.rating, url: game.url || "",
      pgn, source: "Chess.com",
    }];
  });
}

export async function getArchive(handle: string, months: number): Promise<Game[]> {
  if (!validHandle(handle)) throw new Error("Enter a valid Chess.com username.");
  const base = "https://api.chess.com/pub/player/" + handle.toLowerCase() + "/games";
  async function get(url: string) {
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "Next Move chess journal" },
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404) throw new Error("Chess.com could not find this profile.");
    if (!response.ok) throw new Error("Chess.com archive is temporarily unavailable (" + response.status + ").");
    return response.json();
  }
  const { archives } = await get(base + "/archives") as { archives: string[] };
  const records: Game[] = [];
  for (const archive of archives.slice(-months)) {
    const month = archive.match(/\/(\d{4}\/\d{2})$/)?.[1];
    if (!month) continue;
    const { games } = await get(base + "/" + month) as { games: ArchiveGame[] };
    records.push(...chessRecords(games, handle.toLowerCase()));
  }
  return records;
}
