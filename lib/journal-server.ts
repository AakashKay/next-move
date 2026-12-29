import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../app/chatgpt-auth";
import { type Game } from "./model";

export function database() {
  if (!env.DB) throw new Error("Journal storage is unavailable.");
  return env.DB;
}

export async function ownerId() {
  if (import.meta.env.DEV) return "local-preview";
  if (env.TRUST_SITES_GATEWAY !== "true") return null;
  return (await getChatGPTUser())?.userId ?? null;
}

export async function currentHandle(owner: string) {
  const row = await database().prepare("SELECT data FROM journal WHERE owner = ? AND kind = 'settings' AND id = 'account'")
    .bind(owner).first<{ data: string }>();
  if (row) return JSON.parse(row.data).handle as string;
  return "";
}

export async function storeGames(handle: string, games: Game[]) {
  const db = database();
  const writes = games.map(game => db.prepare("INSERT OR IGNORE INTO imported_games (handle, id, played, data) VALUES (?, ?, ?, ?)")
    .bind(handle, game.id, Date.parse(game.date), JSON.stringify(game)));
  let added = 0;
  for (let offset = 0; offset < writes.length; offset += 40) {
    const results = await db.batch(writes.slice(offset, offset + 40));
    added += results.reduce((sum, result) => sum + (result.meta.changes || 0), 0);
  }
  const synced = Date.now();
  await db.prepare("INSERT INTO sync_history (handle, synced) VALUES (?, ?) ON CONFLICT(handle) DO UPDATE SET synced = MAX(synced, excluded.synced)")
    .bind(handle, synced).run();
  return { added, synced, total: games.length };
}

export async function scopeFor(owner:string, handle:string) {
  return { personal:false, key:JSON.stringify([owner,handle]) };
}
