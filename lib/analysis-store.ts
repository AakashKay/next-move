import { Chess } from "chess.js";
import { categories, type Game } from "./model";
import type { AutoReport } from "./auto-review";
import { database } from "./journal-server";

export async function revision(game:Game) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode([game.color,game.opponent,game.pgn].join("\n")));
  return Array.from(new Uint8Array(bytes), n=>n.toString(16).padStart(2,"0")).join("");
}
function validString(s:unknown, length=3200) {return typeof s==="string" && s.length<=length}
export function validReport(report:AutoReport,game:Game) {
  try {
    if(!report || !report.review || !Array.isArray(report.puzzles) || report.puzzles.length>3 ||
      !validString(report.summary) || !Number.isFinite(report.analyzedAt) ||
      !Number.isInteger(report.plies) || report.plies<1 || !Number.isInteger(report.issues)||report.issues<0) return false;
    const r=report.review;
    if(!Array.isArray(r.tags) || r.tags.some(tag=>!categories.some(cat=>tag===cat)) || ![r.lesson,r.next,r.turningPoint].every(v=>validString(v)))return false;
    for(const p of report.puzzles) {
      if(!/^auto-[a-z0-9-]{1,90}$/i.test(p.id) || p.gameId!==game.id || !p.steps?.length || ![p.title,p.fen,p.hint,p.lesson,p.prompt,p.theme,p.played].every(v=>validString(v)))return false;
      for(const step of p.steps) {
        const board=new Chess(p.fen);
        if(board.turn()!==((game.color==="White")!==!!p.switched?"w":"b") || !board.move(step.move)) return false;
        if(step.reply) board.move(step.reply);
      }
    }
    return true;
  } catch {return false;}
}

export type StoredReport={version:string;report:AutoReport};
export async function saveReport(key:string, game:Game, version:string, report:AutoReport) {
  if(!validReport(report,game) || !game.pgn || version!==await revision(game)) return null;
  report.review.assisted=true;
  for(const puzzle of report.puzzles) {
    puzzle.opponent=game.opponent; puzzle.url=game.url; puzzle.date=game.date;
  }
  const data=JSON.stringify({version,report});
  if(data.length>90000) return null;
  const saved=await database().prepare(`INSERT INTO journal(owner,kind,id,data) VALUES (?,'engine',?,?)
    ON CONFLICT(owner,kind,id) DO UPDATE SET data=CASE WHEN json_extract(journal.data,'$.version')=json_extract(excluded.data,'$.version')
    THEN journal.data ELSE excluded.data END RETURNING data`).bind(key,game.id,data).first<{data:string}>();
  return (JSON.parse(saved!.data) as StoredReport).report;
}
