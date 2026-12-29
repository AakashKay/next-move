import { getArchive } from "../../../lib/chess-feed";
import { currentHandle, database, ownerId, storeGames } from "../../../lib/journal-server";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  const owner = await ownerId();
  if (!owner) return new Response(null, { status: 401 });
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  const handle = await currentHandle(owner);
  if (!handle) return Response.json({error:"Connect your Chess.com username first."},{status:400});
  const body = (await request.json().catch(() => ({})) || {}) as { history?: boolean; manual?: boolean; username?: string };
  if(owner && body.username && body.username!==handle) return Response.json({error:"Profile changed. Refresh before syncing."},{status:409});
  const existing = await database().prepare("SELECT synced FROM sync_history WHERE handle = ?")
    .bind(handle).first<{ synced: number }>();
  if (existing && Date.now() - existing.synced < (owner && body.manual ? 15000 : 5 * 60 * 1000)) {
    return Response.json({ added: 0, synced: existing.synced, cached: true });
  }
  try {
    const games = await getArchive(handle, !existing || body.history ? 3 : 2);
    return Response.json(await storeGames(handle, games));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return Response.json({ error: message.startsWith("Chess.com") ? message : "Chess.com sync is temporarily unavailable." }, { status: 502 });
  }
}
