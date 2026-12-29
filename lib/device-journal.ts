// Only the public feed uses the network. A new tab starts with an empty journal.
// Saving a journal is opt-in. No username, passphrase or personal notes in URLs.
import { empty, validHandle, type Dashboard, type Game, type Review, type Goal, type Activity, type Resource, type PuzzleResult } from "./model";
import { gameOrder } from "./metrics";
import type { AutoReport } from "./auto-review";

const enc = new TextEncoder();
type Key = {id:string; key:CryptoKey; rev:number};
type RecordData = { iv:Uint8Array<ArrayBuffer>; bytes:ArrayBuffer; rev:number };
let active:Key|undefined;
let state:Dashboard=empty;
let line=Promise.resolve();
let epoch=0;
let dirty=false;
export const isLockedOnDisk=()=>!!active;
export const unsaved=()=>dirty && !active;
export const snapshot=()=>state;
function serialize<T>(task:()=>Promise<T>):Promise<T> {
  const session=epoch;
  const work=line.then(()=>{if(session!==epoch)throw new Error("This session has ended.");return task()});
  line=work.then(()=>{},()=>{});
  return work;
}
function openStorage():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const r=indexedDB.open("next-move-personal-v1",1);
    r.onupgradeneeded=()=>r.result.createObjectStore("vaults");
    r.onsuccess=()=>resolve(r.result);
    r.onerror=r.onblocked=()=>reject(new Error("Enable browser storage to save a journal."));
  });
}
async function access<T>(name:string,action?:(value:T|undefined)=>T|null):Promise<T|undefined> {
  const db=await openStorage();
  try{
    return await new Promise<T|undefined>((resolve,reject)=>{
      const tx=db.transaction("vaults",action?"readwrite":"readonly");
      const store=tx.objectStore("vaults");
      const read=store.get(name);
      let val:T|undefined;
      read.onsuccess=()=>{
        val=read.result as T|undefined;
        if(!action)return;
        try{
          const next=action(val);
          if(next===null){store.delete(name);val=undefined;}
          else{store.put(next,name);val=next;}
        }catch(err){tx.abort();reject(err);}
      };
      tx.oncomplete=()=>resolve(val);
      tx.onabort=()=>reject(new Error("Could not save in this browser. Check available storage."));
    });
  }finally{db.close()}
}
async function localKey(handle:string,pass:string):Promise<Key>{
  if(!validHandle(handle)||pass.length<10)throw new Error("Use a username and a journal passphrase of at least 10 characters.");
  const salt=await access<Uint8Array<ArrayBuffer>>("salt",prev=>prev??crypto.getRandomValues(new Uint8Array(16)));
  if(!salt)throw new Error("Browser storage is unavailable.");
  const base=await crypto.subtle.importKey("raw",enc.encode(handle+"\n"+pass),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:600000,hash:"SHA-256"},base,512);
  const id=Array.from(new Uint8Array(bits,0,32),n=>n.toString(16).padStart(2,"0")).join("");
  const key=await crypto.subtle.importKey("raw",bits.slice(32),"AES-GCM",false,["encrypt","decrypt"]);
  return {id,key,rev:0};
}
function checkRevision(row:RecordData|undefined,k:Key) {
  if((row?.rev??0)!==k.rev)throw new Error("This journal changed in another tab. Export your work and reopen your saved journal.");
}
async function commit(next:Dashboard, key=active){
  if(key){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const bytes=await crypto.subtle.encrypt({name:"AES-GCM",iv},key.key,enc.encode(JSON.stringify(next)));
    const rev=key.rev+1;
    await access<RecordData>(key.id,prev=>{checkRevision(prev,key);return {iv,bytes,rev}});
    key.rev=rev;
  }
  state=next;
}
export function saveOnDevice(pass:string) {
  return serialize(async()=>{
    if(active||!state.handle)throw new Error("Start a fresh journal to save it.");
    const k=await localKey(state.handle,pass);
    if(await access<RecordData>(k.id))throw new Error("A journal with these details already exists. Choose another passphrase or end this session and unlock it.");
    await commit(state,k);active=k;
  });
}
export function unlockDevice(handle:string,pass:string){
  return serialize(async()=>{
    if(state.handle)throw new Error("End this session first.");
    const k=await localKey(handle,pass);
    const row=await access<RecordData>(k.id);
    if(!row)throw new Error("No matching journal in this browser. Check the username and passphrase or use the original device.");
    const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:row.iv},k.key,row.bytes);
    const next=JSON.parse(new TextDecoder().decode(plain)) as Dashboard;
    if(next.handle!==handle)throw new Error("This journal could not be opened.");
    k.rev=row.rev;active=k;state=next;
    return state;
  });
}
export function endSession(remove=false){
  return serialize(async()=>{
    const k=active;
    if(remove&&k)await access<RecordData>(k.id,prev=>{checkRevision(prev,k);return null});
    epoch++;active=undefined;state=empty;dirty=false;
  });
}
function assertHandle(profile:string){
  if(!state.handle||profile!==state.handle)throw new Error("Start a new session for this username.");
}
async function publicGames(username:string,history:boolean){
  const response=await fetch("/api/sync",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username,history}),credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(36000)});
  const result=await response.json().catch(()=>({})) as {games?:Game[];error?:string};
  if(!response.ok||!Array.isArray(result.games))throw new Error(result.error||"Chess.com is temporarily unavailable.");
  return result.games;
}
export async function begin(handle:string,manual=false) {
  const token=epoch;
  if(!validHandle(handle)||state.handle)throw new Error("Enter a valid Chess.com username.");
  const games=manual?[]:await publicGames(handle,true);
  return serialize(async()=>{
    if(token!==epoch||state.handle)throw new Error("Session changed.");
    state={...empty,handle,games:games.sort(gameOrder),synced:manual?0:Date.now()};
    return state;
  });
}
export async function syncGames(username:string,manual=false,history=false){
  assertHandle(username);
  const token=epoch;
  if(state.synced&&Date.now()-state.synced<(manual?15000:300000))return {added:0,cached:true};
  const games=await publicGames(username,history);
  return serialize(async()=>{
    assertHandle(username);
    if(token!==epoch)throw new Error("Session changed.");
    const seen=new Set(state.games.flatMap(g=>[g.id,g.url].filter(Boolean)));
    const news=games.filter(g=>{if(seen.has(g.id)||g.url&&seen.has(g.url))return false;seen.add(g.id);if(g.url)seen.add(g.url);return true;});
    await commit({...state,games:[...news,...state.games].sort(gameOrder),synced:Date.now()});
    return {added:news.length,cached:false};
  });
}
function updateList<T extends {id:string}>(a:T[],id:string,item:T,remove:boolean){
  const rest=a.filter(v=>v.id!==id);return remove?rest:[item,...rest];
}
function positions(data:Dashboard){return data.games.flatMap(g=>data.reports[g.id]?.puzzles??[]);}
export function change(profile:string,kind:string,id:string,value:unknown,remove=false){
  return serialize(async()=>{
    assertHandle(profile);
    const next={...state};
    if(!id||["__proto__","prototype","constructor"].includes(id))throw new Error("Invalid journal entry.");
    if(kind==="activity")next.activities=updateList(state.activities,id,value as Activity,remove).sort((a,b)=>b.date.localeCompare(a.date));
    else if(kind==="goal")next.goals=updateList(state.goals,id,value as Goal,remove);
    else if(kind==="resource")next.resources=updateList(state.resources,id,value as Resource,remove);
    else if(kind==="review"){
      next.reviews={...state.reviews};
      if(remove)delete next.reviews[id];else next.reviews[id]=value as Review;
    }else if(kind==="game"){
      const old=state.games.find(g=>g.id===id),game=value as Game;
      next.games=updateList(state.games,id,game,remove).sort(gameOrder);
      if(remove||old&&(old.pgn!==game.pgn||old.color!==game.color||old.opponent!==game.opponent)){
        next.reports={...state.reports};delete next.reports[id];
        next.reviews={...state.reviews};if(remove||next.reviews[id]?.assisted)delete next.reviews[id];
        next.puzzles=positions(next);
      }
    }else throw new Error("Unknown entry.");
    await commit(next);dirty=true;
  });
}
export function recordEngine(profile:string,game:Game,report:AutoReport,signal:AbortSignal){
  return serialize(async()=>{
    if(signal.aborted)return;
    assertHandle(profile);
    const current=state.games.find(g=>g.id===game.id);
    if(!current||current.color!==game.color||current.pgn!==game.pgn||current.opponent!==game.opponent)return;
    const next={...state,reports:{...state.reports,[game.id]:report},reviews:{...state.reviews,[game.id]:state.reviews[game.id]??report.review}};
    next.puzzles=positions(next);await commit(next);
  });
}
export function attempt(profile:string,id:string,outcome:string,date:string){
  return serialize(async()=>{
    assertHandle(profile);
    if(!state.puzzles.some(p=>p.id===id))throw new Error("Puzzle unavailable.");
    const prior=state.puzzleResults[id],clean=outcome==="solved-clean";
    const progress:PuzzleResult={
      ...(prior||{id,attemptedOn:date,solvedOn:null,firstTry:clean}),lastClean:clean,
      ...(outcome==="assisted"?{}:{solvedOn:prior?.solvedOn||date,lastSolvedOn:date,solves:(prior?.solves||0)+1})
    };
    await commit({...state,puzzleResults:{...state.puzzleResults,[id]:progress}});dirty=true;return progress;
  });
}
