import { Chess, DEFAULT_POSITION, type Color } from "chess.js";
import type { Grade, Tier } from "./twin-engine";
import type { Activity } from "./model";
import { dateKey } from "./model";

export const roundLength = 5;
export const tiers = {
  mirror: {name:"Mirror", text:"Favors familiar moves and gives you more room to recover."},
  pro: {name:"Pro", text:"Looks deeper and puts pressure on your recurring mistakes."},
  elite: {name:"Elite", text:"Searches deepest and stays closest to the strongest line."}
};
export type Mode = "round" | "game";
export type Turn = {uci:string; san:string; before:string; after:string; grade?:Grade; pressure:boolean; reason:string};
export type Match = {
  id:string; started:number; tier:Tier; mode:Mode; color:Color; theme:string; cue:string;
  fen:string; source:string; original?:string; leadIn?:string; turns:Turn[];
};
type Outcome = "Win"|"Loss"|"Draw"|"Complete"|"Stopped";
export type Result = { outcome:Outcome; detail:string };
export type RecordCard = Match & Result & {ended:number};
export const position = (m:Match)=>m.turns.at(-1)?.after || m.fen;
export const playerTurns = (m:Match)=>m.turns.filter(t=>t.grade);
export const pressures = (m:Match)=>playerTurns(m).filter(t=>t.pressure && !t.grade?.guided && t.grade?.held!=null);
export const counts = (m:Match)=>{
  const tests=pressures(m);
  return {held:tests.filter(t=>t.grade?.held).length,total:tests.length};
};
export const score = (m:Match)=>{
  const {held,total}=counts(m);
  return total ? held+" of "+total+" key "+(total===1?"move":"moves")+" passed" : "No scored key moves";
};
export const decisionLabel = (turn:Turn)=>turn.before.split(" ")[5]+(turn.before.split(" ")[1]==="w"?". ":"… ")+turn.san;
export const colorName = (color:Color)=>color==="w"?"White":"Black";
export function playTurn(m:Match,uci:string,pressure:boolean,reason:string,grade?:Grade):Match {
  const before=position(m);
  const board=new Chess(before);
  if ((board.turn()===m.color)!==!!grade) throw Error("Turn mismatch");
  const move=board.move(uci);
  return {...m,turns:[...m.turns,{before,after:board.fen(),san:move.san,uci,pressure,reason,grade}]};
}
export function conclusion(m:Match):Result|undefined {
  const b=new Chess(position(m));
  if(b.isCheckmate())return {outcome:b.turn()===m.color?"Loss":"Win",detail:"Checkmate"};
  // Only the first four fields determine repetition. chess.js suppresses unavailable en passant.
  const key=(fen:string)=>fen.split(" ").slice(0,4).join(" ");
  const repeated=[m.fen,...m.turns.map(t=>t.after)].filter(f=>key(f)===key(b.fen())).length>=3;
  if(repeated||b.isDraw())return {outcome:"Draw",detail:repeated?"Threefold repetition":b.isStalemate()?"Stalemate":b.isInsufficientMaterial()?"Insufficient material":"Fifty-move rule"};
  if(m.mode==="round" && playerTurns(m).length>=roundLength)return {outcome:"Complete",detail:"Five moves played"};
}
export function finish(m:Match,r:Result,elapsed:number):Activity {
  const ended=Date.now();
  const missed=pressures(m).find(t=>t.grade?.held===false)??playerTurns(m).find(t=>!t.grade?.guided&&t.grade?.held===false);
  const focus=missed?"Revisit "+decisionLabel(missed)+". Predict the reply, then try the position again without help.":m.cue;
  return {id:m.id,date:dateKey(),type:"Drill",drill:"sparring",title:"Sparring Twin · "+tiers[m.tier].name+" · "+r.outcome,
    minutes:Math.max(1,Math.min(1440,Math.round(elapsed/60000))), solved:0, attempted:0, theme:m.theme,resource:"",
    notes:[m.source, r.detail, score(m), missed?.grade?.explanation].filter(Boolean).join(" · "),next:focus,
    sparring:{...m,...r,ended}};
}
export function timeline(activities:Activity[]) {
  return activities.flatMap(a=>a.sparring?[a.sparring]:[]).sort((a,b)=>b.ended-a.ended);
}
export function progress(matches:RecordCard[],tier:Tier,theme:string) {
  const games=matches.filter(m=>m.tier===tier && m.mode==="game");
  const totals=(outcome:Outcome)=>games.filter(m=>m.outcome===outcome).length;
  const tests=matches.filter(m=>m.tier===tier&&m.theme===theme).flatMap(m=>pressures(m).reverse());
  const n=Math.min(5,Math.floor(tests.length/2));
  const held=(turns:Turn[])=>turns.filter(t=>t.grade!.held).length;
  return {wins:totals("Win"),losses:totals("Loss"),draws:totals("Draw"),count:tests.length,
    all:held(tests), n, first:n?held(tests.slice(-n)):0,recent:held(tests.slice(0,n))};
}
export const initialFen = DEFAULT_POSITION;
