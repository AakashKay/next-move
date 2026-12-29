import { FeedError, getArchive, PayloadTooLarge, readJson } from "../../../lib/chess-feed";
import { validHandle } from "../../../lib/model";

export const dynamic = "force-dynamic";

function respond(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if ((origin !== null && origin !== new URL(request.url).origin) || (site !== null && site !== "same-origin")) {
    return respond({ error: "Sync from the game journal." }, 403);
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return respond({ error: "Send a JSON request." }, 415);
  }

  let body: unknown;
  try {
    body = await readJson(request, 512);
  } catch (error) {
    return error instanceof PayloadTooLarge
      ? respond({ error: "The sync request is too large." }, 413)
      : respond({ error: "The sync request is invalid." }, 400);
  }
  const { username, history } = (body ?? {}) as { username?: unknown; history?: unknown };
  if (typeof username !== "string" || !validHandle(username.trim())) {
    return respond({ error: "Enter a valid Chess.com username." }, 400);
  }
  if (history !== undefined && typeof history !== "boolean") {
    return respond({ error: "The history option must be true or false." }, 400);
  }
  try {
    const games = await getArchive(username.trim(), history === false ? 1 : 3);
    return respond({ games, synced: Date.now() });
  } catch (error) {
    if (error instanceof FeedError) return respond({ error: error.message }, error.status);
    if (error instanceof PayloadTooLarge) return respond({ error: "This Chess.com archive is too large. Import a PGN instead." }, 502);
    return respond({ error: "Chess.com sync is temporarily unavailable. Please try again later." }, 502);
  }
}
