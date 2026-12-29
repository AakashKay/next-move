import { currentHandle, database, ownerId, scopeFor } from "../../../lib/journal-server";
import { empty, type Dashboard, type Game, type PuzzleResult, validHandle } from "../../../lib/model";
import { gameOrder } from "../../../lib/metrics";
import { revision, saveReport, type StoredReport } from "../../../lib/analysis-store";

export const dynamic = "force-dynamic";
const kinds = new Set(["game", "review", "activity", "goal", "resource", "settings", "puzzle","engine"]);
const json = (data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const unauthorized=()=>json({error:"Sign in to open your journal."},401);
const profileChanged=()=>json({error:"Your active username changed. Refresh before saving."},409);

async function dashboard(owner:string,handle:string) {
  const db=database();
  const {key,personal}=await scopeFor(owner,handle);
  const [entries,feed,status]=await Promise.all([
    db.prepare("SELECT kind,id,data FROM journal WHERE owner=? AND kind <> 'settings' ORDER BY rowid DESC").bind(key).all<{kind:string;id:string;data:string}>(),
    db.prepare("SELECT data FROM imported_games WHERE handle=? ORDER BY played DESC").bind(handle).all<{data:string}>(),
    db.prepare("SELECT synced FROM sync_history WHERE handle=?").bind(handle).first<{synced:number}>(),
  ]);
  const result:Dashboard={...empty,handle,personal,questions:[],aiEnabled:false,synced:status?.synced||0,games:[],reviews:{},activities:[],goals:[],resources:[],puzzleResults:{},reports:{},letters:{},puzzles:[]};
  const map=new Map<string,Game>();
  const engines=new Map<string,StoredReport>();
  for(const row of feed.results) {
    const game=JSON.parse(row.data) as Game;
    map.set(game.id,game);
  }
  for(const row of entries.results) {
    const data=JSON.parse(row.data);
    if(row.kind==="game") map.set(row.id,data);
    if(row.kind==="review") result.reviews[row.id]=data;
    if(row.kind==="activity") result.activities.push(data);
    if(row.kind==="goal") result.goals.push(data);
    if(row.kind==="resource") result.resources.push(data);
    if(row.kind==="puzzle") result.puzzleResults[row.id]=data;
    if(row.kind==="engine") engines.set(row.id,data);
  }
  const seen=new Set<string>();
  result.games=[...map.values()].filter(game=>{
    const id=game.url || game.id;
    if(seen.has(id))return false;
    seen.add(id);return true;
  }).sort(gameOrder);
  await Promise.all(result.games.map(async game=>{
    const saved=engines.get(game.id);
    if(!saved) return;
    const version=await revision(game);
    if(saved?.version!==version)return;
    result.reports[game.id]=saved.report;
    result.reviews[game.id]??=saved.report.review;
  }));
  result.puzzles=result.games.flatMap(g=>result.reports[g.id]?.puzzles||[]);
  result.activities.sort((a,b)=>b.date.localeCompare(a.date));
  return result;
}

export async function GET() {
  const owner=await ownerId();
  if(!owner) return unauthorized();
  const handle=await currentHandle(owner);
  return json(handle?await dashboard(owner,handle):empty);
}

export async function POST(request: Request) {
  const user = await ownerId();
  if (!user) return unauthorized();
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  let body: { profile?:string; kind?: string; id?: string; data?: Record<string, unknown>; remove?: boolean };
  try { body = await request.json() as typeof body; } catch { return new Response(null, { status: 400 }); }
  const { kind, id, data, remove } = body || {};
  if (!kind || !kinds.has(kind) || typeof id !== "string" || !id || id.length > 200 || ["__proto__", "prototype", "constructor"].includes(id)) {
    return Response.json({ error: "Invalid journal entry." }, { status: 400 });
  }
  const db = database();
  const handle=await currentHandle(user);
  if(kind!=="settings" && (!handle||body.profile!==handle))return profileChanged();
  const {key}=await scopeFor(user,handle);
  const owner=kind==="settings"?user:key;
  if(kind==="engine"){
    const game=(await dashboard(user,handle)).games.find(g=>g.id===id);
    if(!game||!data||remove) return json({error:"Source game is missing."},400);
    const {version,report}=data as StoredReport;
    const saved=await saveReport(owner,game,version,report);
    return saved?json({report:saved}):json({error:"This analysis no longer matches the game."},409);
  }
  if (kind === "puzzle") {
    const gamePuzzles=(await dashboard(user,handle)).puzzles;
    const outcome = data?.outcome;
    const date = data?.date;
    if (remove || !gamePuzzles.some(puzzle => puzzle.id === id) ||
      (outcome !== "assisted" && outcome !== "solved" && outcome !== "solved-clean") ||
      typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !(Math.abs(Date.now() - Date.parse(date)) < 2 * 86400000)) {
      return Response.json({ error: "Invalid puzzle result." }, { status: 400 });
    }
    const progress: PuzzleResult = {
      id, attemptedOn: date, solvedOn: outcome === "assisted" ? null : date, firstTry: outcome === "solved-clean",
      ...(outcome !== "assisted" ? { solves: 1, lastSolvedOn: date, lastClean: outcome === "solved-clean" } : {}),
    };
    // Keep the first attempt and first solve across retries and across devices.
    const saved = await db.prepare(
      `INSERT INTO journal (owner,kind,id,data) VALUES (?,'puzzle',?,?)
       ON CONFLICT(owner,kind,id) DO UPDATE SET data =
         CASE WHEN json_extract(excluded.data,'$.solvedOn') IS NULL THEN json_set(journal.data, '$.lastClean', json('false'))
         ELSE json_set(journal.data,
           '$.solvedOn', coalesce(json_extract(journal.data, '$.solvedOn'), json_extract(excluded.data, '$.solvedOn')),
           '$.lastSolvedOn', json_extract(excluded.data, '$.solvedOn'),
           '$.lastClean', json(excluded.data -> '$.lastClean'),
           '$.solves', coalesce(json_extract(journal.data,'$.solves'), (json_extract(journal.data,'$.solvedOn') IS NOT NULL)) + 1
         ) END RETURNING data`
    ).bind(owner,id,JSON.stringify(progress)).first<{data:string}>();
    return Response.json({ progress: JSON.parse(saved!.data) }, { headers: { "Cache-Control": "no-store" } });
  }
  if (remove && kind !== "settings") {
    if (kind==="game") await db.prepare("DELETE FROM journal WHERE owner = ? AND kind='engine' AND id = ?").bind(owner,id).run();
    await db.prepare("DELETE FROM journal WHERE owner = ? AND kind = ? AND id = ?").bind(owner, kind, id).run();
    return Response.json({ ok: true });
  }
  if(kind==="settings" && typeof data?.handle==="string")data.handle=data.handle.trim().toLowerCase();
  const encoded = JSON.stringify(data);
  if (!data || typeof data !== "object" || Array.isArray(data) || encoded.length > 850000) {
    return Response.json({ error: "The entry is invalid or too large." }, { status: 400 });
  }
  if (kind === "settings" && (id !== "account" || typeof data.handle !== "string" || !validHandle(data.handle))) {
    return Response.json({ error: "Enter a valid Chess.com username." }, { status: 400 });
  }
  await db.prepare("INSERT INTO journal (owner, kind, id, data) VALUES (?, ?, ?, ?) ON CONFLICT(owner,kind,id) DO UPDATE SET data = excluded.data")
    .bind(owner, kind, id, encoded).run();
  return Response.json({ ok: true });
}
