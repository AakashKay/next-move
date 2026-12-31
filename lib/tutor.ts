import { Chess, type Move, type Square } from "chess.js";
import { mateDefense, openKingDiagonal, pieceNames } from "./engine";
import { counts, playerTurns, positionKey, score, type Match, type Turn, type RecordCard } from "./twin-match";
import { exerciseAt } from "./twin-profile";

const goals:Record<string,[string,string,string]>={
  "Recaptures":["Win back material safely","Which pieces can take back? Count what each side could capture next.","Look for a check before taking back. Then count the whole exchange."],
  "Hanging pieces":["Keep your pieces safe","Which piece could be taken for free? Check whether moving its defender would leave it exposed.","For each attacked piece, compare moving it, defending it and removing the attacker."],
  "King safety":["Protect your king","Where could a check come from? Look at the squares beside your king.","Check whether the attacker has a second piece helping it."],
  "Missed tactics":["Find a forcing move","Can a check or capture attack two things at once?","Start with checks. Imagine their reply and see which piece is left behind."],
  "Calculation":["Think one reply ahead","Compare two moves. What would be the strongest reply to each?","Say your move, their reply and your next move before you play."],
  "Opening principles":["Get your pieces into play","Can you bring a new piece toward the center or castle safely?","Check for a threat first, then look for a knight or bishop still on its starting square."],
  "Endgame technique":["Make your king useful","Which pawn could become a queen first? Work out where each king needs to go.","Count pawn moves and king moves. Check whether either king can block the other."],
  "Positional play":["Improve a quiet piece","Which of your pieces has the fewest useful squares? Where could it help?","Look for a better square that you can reach without losing material."],
};
export const goal=(theme:string)=>goals[theme]??goals.Calculation;
export function mission(fen:string,theme:string,prior?:string){
  const b=new Chess(fen), side=b.turn(), enemy=side==="w"?"b":"w";
  const [title,question,cue]=goal(theme);
  const exercise=exerciseAt(theme,fen);
  const to=(prior??exercise?.leadIn)?.slice(2,4) as Square|undefined;
  const last=to&&b.get(to);
  const intro=last?"Their "+pieceNames[last.type]+" just moved to "+to+". ":"";
  const own=b.board().flat().filter(p=>p?.color===side);
  const king=own.find(p=>p?.type==="k");
  const attacked=own.filter(p=>p&&p.type!=="p"&&p.type!=="k"&&b.isAttacked(p.square,enemy));
  const target=attacked.find(p=>p&&!b.isAttacked(p.square,side))||attacked[0];
  if(exercise?.question)return {title:b.inCheck()?"Get out of check":title,question:exercise.question,cue};
  if(king&&b.inCheck()){
    const replies=b.moves({verbose:true});
    const multiple=b.attackers(king.square,enemy).length>1;
    const escape=multiple?"Two pieces give check. You must move your king. Which square is safe?":
      replies.length===1?"Only one move gets you out of check. Can you find it?":
      "Which replies are legal? Compare taking the attacker, blocking and moving your king.";
    return {title:"Get out of check",question:"Your king on "+king.square+" is in check. "+escape,cue};
  }
  const diagonal=theme==="King safety" && openKingDiagonal(b);
  if(diagonal)return {title,question:"Your f-pawn has moved. If the queen gives check from "+diagonal.to+", how could you block it or give your king on "+diagonal.king+" an escape?",cue};
  if(theme==="Recaptures"){
    const recent=to;
    if(recent&&b.moves({verbose:true}).some(m=>m.to===recent&&m.captured))
      return {title,question:"You can capture on "+recent+". Which piece should take, or is there a stronger move first?",cue};
    if(!target)return {title:"Check the next exchange",question:intro+"There is no obvious way to take back. Which capture could happen next, and who would recapture?",cue};
  }
  if((theme==="Hanging pieces"||theme==="Recaptures")&&target)return {title:"Protect the "+pieceNames[target.type],question:"Your "+pieceNames[target.type]+" on "+target.square+" is attacked. Can you keep it safe or create a stronger threat?",cue};
  return {title,question:intro+question,cue};
}
// A side mistake during a drill can be unrelated to its original theme.
export function retrySkill(m:Match,t:Turn) {
  if(t.pressure)return m.theme;
  const b=new Chess(t.before);
  if(b.inCheck()||t.grade?.verdict==="Allows mate")return "King safety";
  const threat=b.board().flat().some(p=>p&&p.color===b.turn()&&"qrbn".includes(p.type)&&b.isAttacked(p.square,b.turn()==="w"?"b":"w"));
  return threat?"Hanging pieces":"Calculation";
}
export function describe(m:Move) {
  const piece=pieceNames[m.piece], at=m.isEnPassant()?m.to[0]+m.from[1]:m.to;
  let action=m.san.startsWith("O-O")?"Castles "+(m.to[0]==="g"?"kingside":"queenside"):
    m.captured?"The "+piece+" from "+m.from+" takes the "+pieceNames[m.captured]+" on "+at+(m.isEnPassant()?" en passant":""):
    "The "+piece+" moves from "+m.from+" to "+m.to;
  if(m.promotion)action+=" and becomes a "+pieceNames[m.promotion];
  const board=new Chess(m.after);
  if(board.isCheckmate())return action+". That’s checkmate.";
  if(board.isStalemate())return action+". No legal moves and no check means stalemate.";
  const threats=board.board().flat().filter(p=>p&&p.color!==m.color&&p.type!=="p"&&p.type!=="k"&&board.attackers(p.square,m.color).includes(m.to));
  const targets=threats.slice(0,2).map(p=>"the "+pieceNames[p!.type]+" on "+p!.square).join(" and ");
  if(board.inCheck())return action+" with check."+(targets?" It also attacks "+targets+".":"");
  if(targets)return action+", attacking "+targets+".";
  if(!m.captured&&!m.promotion&&!m.san.startsWith("O-O")){
    const before=new Chess(m.before);
    if(before.inCheck())return action+" to get out of check.";
    if(before.isAttacked(m.from,board.turn())&&!board.isAttacked(m.to,board.turn()))return action+", out of attack.";
    if("bn".includes(m.piece)&&m.from[1]===(m.color==="w"?"1":"8"))return action+", bringing a new piece into play.";
  }
  return action+".";
}
// Count legal captures, not geometric attacks. A pinned piece might not be
// able to take. Four possible promotions from one square are one capturer.
export function captureCheck(move:Move) {
  if(move.piece==="k")return;
  const board=new Chess(move.after);
  if(board.isGameOver())return;
  const takers=new Map<string,Move>();
  for(const m of board.moves({verbose:true})){
    const capturedSquare=m.isEnPassant()?m.to[0]+m.from[1]:m.to;
    if(m.captured&&capturedSquare===move.to&&!takers.has(m.from))takers.set(m.from,m);
  }
  const who=pieceNames[move.promotion||move.piece]+" on "+move.to;
  const list=Array.from(takers.values()).map(m=>"the "+pieceNames[m.piece]+" on "+m.from+(m.isEnPassant()?" (en passant)":""));
  const hidden=board.attackers(move.to,board.turn()).some(square=>!takers.has(square));
  const explanation=list.length?"It can be taken by "+list.join(list.length===2?" or ":", ")+". What would you do after the capture?":
    hidden?"A piece attacks that square, but taking would leave its king in check.":"No opponent can take it immediately. Could they attack it on their next move?";
  return {count:list.length,question:"After "+move.san+", how many enemy pieces can legally take your "+who+" right away?",explanation};
}
export function decisionKind(t:Turn){
  return t.grade?.guided?"Guided":t.grade?.held==null?"Unscored":!t.pressure?"Practice":t.grade.held?"Passed":"Missed";
}
export function explainScore(m:Match) {
  const moves=playerTurns(m),{held,total}=counts(m);
  const extra=moves.filter(t=>decisionKind(t)==="Practice").length;
  const guided=moves.filter(t=>t.grade?.guided).length;
  const skipped=moves.length-total-guided-extra;
  const words=(n:number,word:string)=>n+" "+word+(n===1?"":"s");
  const breakdown=[extra&&extra+" for practice",guided&&guided+" with help",skipped&&skipped+" unscored"].filter(Boolean).join(", ");
  const summary=total?held===total?"You avoided a major error on every scored key move.":words(total-held,"scored key move")+" to revisit.":"No key moves were scored.";
  return {title:total?score(m):"Practice only",summary,
    detail:words(moves.length,"move")+" played · "+total+" scored"+(breakdown?" · "+breakdown:"")};
}
export function whyCounted(m:Match,t:Turn) {
  if(t.grade?.guided)return "You used a hint. This move is for practice and stays out of your score.";
  if(t.grade?.held==null)return t.grade?.explanation||"This move was unscored.";
  if(!t.pressure)return "This move didn’t test the selected skill, so it didn’t affect your score.";
  const opening=m.mode==="round"&&t.before===m.fen&&m.turns[0]===t;
  const why=opening?"The first move of each drill is a key decision.":"The Twin’s last move tested "+m.theme.toLowerCase()+".";
  return why+" "+(t.grade.held?t.grade.verdict==="Inaccuracy"?"A small slip still passes.":"You avoided a major error.":"Stockfish found a major error here.");
}
function legal(fen:string,list:string[]){
  const board=new Chess(fen),moves:Move[]=[];
  for(const s of list)try{moves.push(board.move(s))}catch{break}
  return moves;
}
export function lines(m:Match,t:Turn) {
  const g=t.grade!,i=m.turns.indexOf(t);
  const played=legal(t.before,m.turns.slice(i,i+2).map(x=>x.uci));
  const best=legal(t.before,g.line.replace(/\d+[.…]+\s*/g,"").trim().split(/\s+/));
  const suggested=best.length&&best[0].lan===g.best?best:legal(t.before,[g.best]);
  const consequence=legal(t.before,[t.uci,...(g.continuation??[])]);
  return {played,suggested,consequence};
}
// Only explain a concrete defense if both moves are legal on this board.
// The alternative is a teaching example, independent of the Twin's actual reply.
export function teachingPoint(turn:Turn) {
  const grade=turn.grade!;
  if(grade.held==null)return "";
  if(grade.repetition)return grade.explanation;
  const preferred=new Chess(turn.before).move(grade.best);
  const board=new Chess(preferred.after);
  if(grade.verdict==="Allows mate" && grade.continuation?.length){
    const defense=mateDefense(preferred,legal(turn.after,grade.continuation)[0]);
    if(defense)return defense;
  }
  if(exerciseAt("King safety",turn.before) && preferred.color==="b"){
    const capture=board.moves({verbose:true}).find(m=>m.piece==="q" && m.to==="f7" && m.captured);
    if(capture){
      const answer=new Chess(capture.after).moves({verbose:true}).find(m=>m.to==="f7" && m.captured==="q");
      if(answer)return preferred.san+" defends f7. If White plays "+capture.san+", your "+pieceNames[answer.piece]+" on "+answer.from+" can take the queen with "+answer.san+".";
    }
    if(preferred.to==="f6" && board.get("f3")?.type==="q")
      return preferred.san+" blocks the white queen’s path from f3 to f7. The bishop alone cannot deliver mate there.";
  }
  if(preferred.lan==="f3d4" && exerciseAt("Recaptures",turn.before) && board.attackers("d4","w").includes("d1"))
    return "Nxd4 wins the pawn back. The queen on d1 protects the knight on d4, so you can answer an exchange there.";
  if(preferred.san.endsWith("#"))return describe(preferred);
  if(grade.held===false)return "";
  return grade.best===turn.uci?describe(preferred):"";
}

export function mateLesson(move?:Move) {
  if(!move?.san.endsWith("#"))return "";
  const board=new Chess(move.after);
  const king=board.board().flat().find(p=>p?.color===board.turn() && p.type==="k");
  if(!king)return "";
  const guards=board.attackers(move.to,move.color);
  if(guards.length && board.attackers(move.to,board.turn()).includes(king.square) && board.attackers(king.square,move.color).includes(move.to)){
    const guard=board.get(guards[0])!;
    return "The "+pieceNames[guard.type]+" on "+guards[0]+" protects "+move.to+". The king cannot take the "+pieceNames[move.promotion??move.piece]+" there or escape the check.";
  }
  return "The king on "+king.square+" has no safe square, and no legal move can stop the check.";
}
// A same-day correction is useful practice. Recall requires a clean decision
// on a later day, with the corresponding skill and rival.
export function revisit(cards:RecordCard[],today:number){
  const lastPass=new Map<string,number>();
  const pending=new Set<string>();
  for(const card of cards)for(const turn of playerTurns(card).reverse()){
    const grade=turn.grade;
    if(grade?.held==null || (!turn.pressure && (grade.held||grade.guided)))continue;
    const key=[card.tier,retrySkill(card,turn),positionKey(turn.before)].join("|");
    if(pending.has(key))continue;
    if(grade.held&&!grade.guided){
      if(!lastPass.has(key))lastPass.set(key,card.ended);
      continue;
    }
    pending.add(key);
    if(card.ended>=today)continue;
    const tomorrow=new Date(card.ended);
    tomorrow.setHours(24,0,0,0);
    if((lastPass.get(key)??0)<tomorrow.getTime())return {card,turn};
  }
}
