"use client";
import { useState, type FormEvent } from "react";
import { BookLock, FileUp, LockKeyhole, ShieldCheck, LoaderCircle, LogOut } from "lucide-react";
import { Field, Modal } from "./ui";
import { begin, unlockDevice, saveOnDevice, endSession, unsaved } from "../lib/device-journal";
import { TwinRoom } from "./twin";
import { Swords } from "lucide-react";
import { empty, validHandle, type Dashboard, type Activity } from "../lib/model";

export function Welcome({start,twin}:{twin:boolean;start:(data:Dashboard,importing:boolean)=>void}){
  const [demo,tryDemo]=useState(false);
  const [mode,setMode]=useState<"start"|"unlock"|"manual">("start");
  const [name,rename]=useState(""),[pass,secret]=useState("");
  const [busy,loading]=useState(false),[problem,warn]=useState("");
  const unlock=mode==="unlock",manual=mode==="manual";
  function change(next:typeof mode){setMode(next);secret("");warn("")}
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return;
    const username=name.trim().toLowerCase();
    if(!validHandle(username))return warn("Use 3–32 letters, numbers, underscores or hyphens.");
    loading(true);warn("");
    try{
      const profile=unlock?await unlockDevice(username,pass):await begin(username,manual);
      start(profile,manual);
    }catch(error){warn(error instanceof Error?error.message:"Couldn’t load your games. Try importing a PGN instead.");loading(false);}
  }
  if(demo)return <TryTwin exit={()=>tryDemo(false)}/>;
  return <main className="onboarding guest-home">
    <section className="intro-card">
      <div className="intro-photo"><div className="brand"><span className="logo"/>Next Move</div></div>
      <div className="intro-copy">
        <h1>{unlock?"Unlock your journal":manual?"Import a game":twin?"Meet your Sparring Twin":"Train from your games"}</h1>
        <p>{unlock?"Use the same browser, username and journal passphrase you used when saving.":manual?"Choose a player name, then paste a PGN or select a file. Your moves stay on this device.":twin?"Enter your Chess.com username to face a rival built from your moves. Choose Mirror, Pro or Elite.":"Enter your Chess.com username. Stockfish reviews your recent games and turns missed chances into puzzles and a practice plan."}</p>
        <form onSubmit={submit} autoComplete="off">
          <Field label={manual?"Player name":"Chess.com username"}><input required type="text" autoCapitalize="none" autoCorrect="off" spellCheck="false" disabled={busy} autoComplete="off" maxLength={32} placeholder="Your username" value={name} onChange={e=>rename(e.target.value)}/></Field>
          {unlock&&<Field label="Journal passphrase"><input required type="password" autoComplete="off" placeholder="Your local passphrase" value={pass} onChange={e=>secret(e.target.value)}/></Field>}
          {problem&&<p role="alert" className="form-error">{problem}</p>}
          <button className="button primary" type="submit" disabled={busy}>{busy?<><LoaderCircle className="spinning" size={18}/>{unlock?"Opening journal…":"Finding games…"}</>:unlock?"Unlock journal":manual?"Choose a PGN":twin?"Meet my twin":"Analyze my games"}</button>
        </form>
        <div className="guest-links">
          {mode==="start"?<><button disabled={busy} className="text-button" onClick={()=>change("manual")}><FileUp size={17}/>Import PGN</button><button disabled={busy} className="text-button" onClick={()=>change("unlock")}><BookLock size={17}/>Unlock saved journal</button></>:<button disabled={busy} className="text-button" onClick={()=>change("start")}>Back to public games</button>}
        </div>
        {mode==="start"&&<button type="button" className="tt-demo-link" disabled={busy} onClick={()=>tryDemo(true)}><Swords size={18}/>Try a guided 5-move drill</button>}
        <div className="privacy-info"><ShieldCheck size={21}/><small>{unlock?"Your passphrase stays on this device. Clearing browser data removes saved journals.":"No sign-up. Only public games are fetched. Notes and progress stay in this tab unless you save them on this device."}</small></div>
      </div>
    </section>
  </main>
}

export function SessionControl({secured,onSave,kind,close}:{secured:boolean;onSave:()=>void;kind:"save"|"end"|"delete";close:()=>void}){
  const [problem,warn]=useState(""),[busy,loading]=useState(false);
  const [pass,secret]=useState(""),[twice,repeat]=useState("");
  const save=kind==="save",remove=kind==="delete";
  const label=save?"Save on this device":remove?"Delete saved journal":secured?"Lock journal":"End session";
  async function submit(e:FormEvent){
    e.preventDefault();if(busy)return;
    if(save&&pass!==twice)return warn("The passphrases don’t match.");
    loading(true);
    try{
      if(save){await saveOnDevice(pass);onSave();}
      else{await endSession(remove);window.location.replace(window.location.pathname);}
    }catch(error){warn(error instanceof Error?error.message:"This browser could not save your journal.");loading(false)}
  }
  return <Modal title={label} onClose={busy?()=>{}:close}>
    <form className="device-form" onSubmit={submit} autoComplete="off">
      {save?<><p>Choose a new passphrase just for this journal. Your browser will encrypt and save your games, notes and progress here automatically.</p>
        <Field label="Journal passphrase"><input type="password" autoComplete="new-password" minLength={10} maxLength={256} required placeholder="At least 10 characters" value={pass} onChange={e=>secret(e.target.value)}/></Field>
        <Field label="Confirm passphrase"><input type="password" autoComplete="new-password" required maxLength={256} value={twice} onChange={e=>repeat(e.target.value)}/></Field>
        <p className="helper">Use this browser to unlock it later. Forgotten passphrases cannot be recovered. Clearing browser data removes the journal.</p></>:<p>{remove?"This deletes the encrypted journal from this browser and closes this session. This cannot be undone.":secured?"Your encrypted journal will stay on this device. Use your passphrase to unlock it again.":unsaved()?"Your notes and progress will be lost. Cancel and choose Save on this device to keep them.":"This clears the current journal from this tab. You can start again with any username."}</p>}
      {problem&&<p role="alert" className="form-error">{problem}</p>}
      <div className="form-footer">
        <button type="button" disabled={busy} className="button subtle" onClick={close}>Cancel</button>
        <button type="submit" disabled={busy} className={"button "+(remove?"danger":"primary")}>{save||secured?<LockKeyhole size={16}/>:<LogOut size={16}/>}{busy?"Please wait…":label}</button>
      </div>
    </form>
  </Modal>
}

function TryTwin({exit}:{exit:()=>void}){
  const [activities,update]=useState<Activity[]>([]);
  const [playing,setPlaying]=useState(false);
  return <main className="tt-demo">
    <header><span><b>Next Move · Guest practice</b>Demo history clears on exit.</span>
      <button className="button subtle" onClick={()=>{if(!playing||window.confirm("Leave this game and clear your demo progress?"))exit()}}>Exit demo</button></header>
    <TwinRoom demo drill="drill" data={{...empty,activities}} name="Guest" active setPlaying={setPlaying}
      write={async(_,id,record)=>{update(a=>[record as Activity,...a.filter(x=>x.id!==id)])}}/>
  </main>;
}
