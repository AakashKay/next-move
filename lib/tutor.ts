import { Chess, type Move, type Square } from "chess.js";
import { pieceNames } from "./engine";
import { counts, playerTurns, type Match, type Turn, type RecordCard } from "./twin-match";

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
  const to=prior?.slice(2,4) as Square|undefined;
  const last=to&&b.get(to);
  const intro=last?"Their "+pieceNames[last.type]+" just moved to "+to+". ":"";
  const own=b.board().flat().filter(p=>p?.color===side);
  const king=own.find(p=>p?.type==="k");
  const attacked=own.filter(p=>p&&p.type!=="p"&&p.type!=="k"&&b.isAttacked(p.square,enemy));
  const target=attacked.find(p=>p&&!b.isAttacked(p.square,side))||attacked[0];
  if(king&&b.inCheck())return {title:"Get out of check",question:"Your king on "+king.square+" is in check. Can you capture the attacker, block the check or move the king?",cue};
  if(theme==="Recaptures"){
    const recent=to??(fen.startsWith("rnbqkbnr/pp2pppp/3p4/8/3pP3/")?"d4":fen.startsWith("rnbqkb1r/ppp2ppp/4pn2/3P4/")?"d5":undefined);
    if(recent&&b.moves({verbose:true}).some(m=>m.to===recent&&m.captured))
      return {title,question:"You can capture on "+recent+". Which piece should take, or is there a stronger move first?",cue};
    if(!target)return {title:"Check the next exchange",question:intro+"There is no obvious way to take back. Which capture could happen next, and who would recapture?",cue};
  }
  if((theme==="Hanging pieces"||theme==="Recaptures")&&target)return {title:"Protect the "+pieceNames[target.type],question:"Your "+pieceNames[target.type]+" on "+target.square+" is attacked. Can you keep it safe or create a stronger threat?",cue};
  if(theme==="King safety"&&(fen.startsWith("r1bqkbnr/pppp1ppp/2n5/4p2Q/")||fen.startsWith("r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/")))return {title,question:"White’s queen and bishop both aim at f7. How can you stop checkmate there?",cue};
  if(theme==="Missed tactics"&&fen.startsWith("3r3k/pp4pp/8/4N3/"))return {title,question:"The king on h8 and rook on d8 could be attacked together. Which move forces the king to respond?",cue};
  if(theme==="Missed tactics"&&fen.startsWith("6k1/pp4pp/8/8/4n3/"))return {title,question:"Can you attack the king on h1 and the rook on d1 with the same move?",cue};
  if(theme==="Calculation"&&fen.startsWith("r1bqkb1r/ppp2ppp/2n2n2/3Pp1N1/"))return {title,question:"White’s bishop and knight both target f7. Compare taking the pawn on d5 with attacking the bishop. What can White do next?",cue};
  return {title,question:intro+question,cue};
}
// A side mistake during a drill can be unrelated to its original theme.
export function retrySkill(m:Match,t:Turn) {
  if(t.pressure)return m.theme;
  const b=new Chess(t.before);
  if(b.inCheck())return "King safety";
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
  const summary=total?held===total?"You avoided a major error on every key move.":words(total-held,"key move")+" to revisit.":"No key moves were scored.";
  return {title:total?held+" of "+total+" key "+(total===1?"move":"moves")+" passed":"Practice only",summary,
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
// A later successful attempt on the same board resolves a missed decision.
// Retries on the same day remain available from the session history.
export function revisit(cards:RecordCard[],today:number){
  const seen=new Set<string>();
  for(const card of cards)for(const turn of playerTurns(card).reverse()){
    if(!turn.grade||turn.grade.held===null||turn.grade.guided)continue;
    const key=turn.before.split(" ").slice(0,4).join(" ");
    if(seen.has(key))continue;
    seen.add(key);
    if(!turn.grade.held&&card.ended<today)return {card,turn};
  }
}
