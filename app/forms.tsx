"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Chess } from "chess.js";
import { FileUp, Save } from "lucide-react";
import { categories, dateKey, drills, type Activity, type Game, type Goal, type Resource, type Review } from "../lib/model";
import { Field, GameLink, Replay } from "./ui";

export type Write = (kind: string, id: string, data: unknown, remove?: boolean) => Promise<void>;
const str = (form: FormData, key: string) => String(form.get(key) || "").trim();

function Footer({busy, onDelete, text = "Save entry"}: {busy: boolean; onDelete?: () => void; text?: string}) {
  return <div className="form-footer">{onDelete && <button type="button" className="button danger" onClick={onDelete} disabled={busy}>Delete</button>}
    <button className="button primary" disabled={busy}><Save size={16}/>{busy ? "Saving…" : text}</button></div>;
}
function Form({children, onSave, onDelete, buttonText}: {children: ReactNode; onSave: (form: FormData) => Promise<void>; onDelete?: () => Promise<void>; buttonText?: string}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function run(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); } catch (err) { setError(err instanceof Error ? err.message : "Could not save. Try again."); }
    finally { setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(() => onSave(data));
  }
  return <form onSubmit={submit}>
    <div className="fields">{children}</div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <Footer busy={busy} text={buttonText} onDelete={onDelete ? () => { if(window.confirm("Delete this entry?")) void run(onDelete); } : undefined}/>
  </form>;
}
export function GameForm({game, write}: {game?: Game; write: Write}) {
  return <Form onSave={async form => {
    const id = game?.id || crypto.randomUUID();
    const pgn=str(form,"pgn");
    if(pgn && pgn!==game?.pgn?.trim()){
      const chess=new Chess();
      try { chess.loadPgn(pgn); }
      catch { throw new Error("Check the PGN moves or leave the PGN field blank to save just your notes."); }
      if(!chess.history().length)throw new Error("The PGN needs at least one move. You can also leave it blank.");
    }
    await write("game", id, {
      ...game, id, opponent:str(form,"opponent"), date:str(form,"date"), opening:str(form,"opening") || "Unclassified",
      result:str(form,"result"), color:str(form,"color"), mode:str(form,"mode"), rating: Number(form.get("rating")) || undefined,
      url:str(form,"url"), pgn, notes:str(form,"notes"), source:game?.source || "Manual",
    } satisfies Game);
  }} onDelete={game && game.source !== "Chess.com" ? () => write("game",game.id,null,true) : undefined} buttonText="Save game">
    <Field label="Opponent"><input name="opponent" required maxLength={100} defaultValue={game?.opponent}/></Field>
    <Field label="Date played"><input name="date" type="date" required defaultValue={game?.date || dateKey()}/></Field>
    <Field label="Opening"><input name="opening" maxLength={160} defaultValue={game?.opening}/></Field>
    <Field label="Result"><select name="result" defaultValue={game?.result || "Win"}>{["Win","Loss","Draw","Other"].map(r => <option key={r}>{r}</option>)}</select></Field>
    <Field label="Your color"><select name="color" defaultValue={game?.color || "White"}><option>White</option><option>Black</option></select></Field>
    <Field label="Time control"><select name="mode" defaultValue={game?.mode || "rapid"}>{[...new Set(["rapid","blitz","bullet","daily","other",game?.mode || "rapid"])].map(r => <option key={r}>{r}</option>)}</select></Field>
    <Field label="Your rating"><input name="rating" type="number" min={1} max={4000} defaultValue={game?.rating}/></Field>
    <Field label="Game link"><input name="url" type="url" maxLength={500} defaultValue={game?.url}/></Field>
    <Field label="PGN" wide><textarea name="pgn" rows={3} maxLength={100000} defaultValue={game?.pgn} placeholder="Paste moves to enable board replay"/></Field>
    {game?.pgn&&<p className="helper wide">Changing the moves or your color resets this game’s analysis and puzzle results. Your personal notes stay in the journal.</p>}
    <Field label="Game notes" wide><textarea name="notes" rows={2} maxLength={3000} defaultValue={game?.notes}/></Field>
  </Form>;
}
export function ImportForm({onImport}: {onImport: (text: string, color: string) => Promise<void>}) {
  const [pgn,setPgn] = useState("");
  const [fileError,setFileError] = useState("");
  const [reading,setReading] = useState(false);
  const fileRead=useRef(0);
  return <Form onSave={async form => {
    if (reading) throw new Error("Wait for the file to finish loading.");
    if (fileError) throw new Error("Choose a different file or paste the moves below.");
    if (!pgn.trim()) throw new Error("Choose a PGN file or paste game moves.");
    await onImport(pgn,str(form,"color"));
  }} buttonText="Import games">
    <label className="pgn-file wide"><FileUp size={19}/> Choose a .pgn file<input type="file" accept=".pgn,.txt,application/x-chess-pgn" onChange={async event => {
      const file = event.target.files?.[0];
      if (!file) return;
      const read=++fileRead.current;
      setReading(true);
      setFileError("");
      try {
        if (file.size > 2000000) throw new Error("Choose a PGN file under 2 MB.");
        const text=await file.text();
        if(read===fileRead.current)setPgn(text);
      } catch (error) {
        if(read===fileRead.current)setFileError(error instanceof Error ? error.message : "Could not read the file.");
      } finally {if(read===fileRead.current)setReading(false);}
    }}/></label>
    {fileError && <p className="form-error wide" role="alert">{fileError}</p>}
    <Field label={reading?"Reading file…":"PGN text"} wide><textarea name="pgn" rows={8} value={pgn} disabled={reading} onChange={event => {setFileError("");setPgn(event.target.value)}} placeholder={'[White "Your username"]\n[Black "Opponent"]\n\n1. e4 e5 2. Nf3 Nc6'}/></Field>
    <Field label="Your color if your username is absent" wide><select name="color"><option>White</option><option>Black</option></select></Field>
  </Form>;
}
export function ReviewForm({game, review, write, onEdit}: {game: Game; review?: Review; write: Write; onEdit: () => void}) {
  const [pinned,setPinned] = useState(review?.ply);
  return <div className="review-studio">
    <div className="review-meta">
      <span className={"pill "+game.result.toLowerCase()}>{game.result}</span>
      <span>{game.color} · {game.opening}</span>
      <div className="review-links"><GameLink url={game.url}/><button type="button" className="button subtle" onClick={onEdit}>Edit game details</button></div>
    </div>
    <Replay game={game} initialPly={review?.ply} pinned={pinned} onPin={setPinned} assisted={review?.assisted}>
      {game.notes && <p className="helper">{game.notes}</p>}
      {review?.assisted && <p className="coaching-note">These are coaching notes. Review the position and save your own takeaway to count it toward your goals.</p>}
      <Form onSave={async form => {
        await write("review", game.id, {
          tags:form.getAll("tags").map(String), turningPoint:str(form,"turningPoint"),
          lesson:str(form,"lesson"), next:str(form,"next"), ply:pinned, reviewedOn: review?.assisted ? dateKey() : review?.reviewedOn || dateKey(),
        } satisfies Review);
      }} onDelete={review ? () => write("review",game.id,null,true) : undefined} buttonText="Save review">
        <fieldset className="wide checks"><legend>Mistake categories</legend><div>{categories.map(tag => <label key={tag}><input name="tags" type="checkbox" value={tag} defaultChecked={review?.tags.includes(tag)}/>{tag}</label>)}</div></fieldset>
        <Field label="Turning point" wide><input name="turningPoint" maxLength={160} defaultValue={review?.turningPoint} placeholder="Move number and what changed"/></Field>
        <Field label="Lesson" wide><textarea name="lesson" rows={3} maxLength={3000} defaultValue={review?.lesson} placeholder="What did you miss, and why?"/></Field>
        <Field label="Next practice action" wide><textarea name="next" rows={2} maxLength={1000} defaultValue={review?.next} placeholder="What will you repeat or do differently?"/></Field>
      </Form>
    </Replay>
  </div>;
}
export function ActivityForm({entry, preset, resources, write}: {entry?: Activity; preset?: Partial<Activity>; resources: Resource[]; write: Write}) {
  const [type,setType] = useState(entry?.type || preset?.type || "Study");
  return <Form onSave={async form => {
    const id = entry?.id || crypto.randomUUID();
    const solved = Number(form.get("solved")) || 0;
    const attempted = Number(form.get("attempted")) || 0;
    const theme=str(form,"theme");
    const next=str(form,"next") || (attempted>solved
      ? "Retry the "+(attempted-solved)+" missed "+(attempted-solved===1?"puzzle":"puzzles")+" without hints tomorrow. Name the strongest reply before you move."
      : drills[theme]?.[1] || "Review one position from your next game. Test a second candidate and save the lesson.");
    if (solved > attempted) throw new Error("Puzzles solved cannot exceed attempts.");
    await write("activity",id,{
      id,type, title:str(form,"title"), date:str(form,"date"), minutes:Number(form.get("minutes")), solved, attempted,
      theme, notes:str(form,"notes"), next, resource:str(form,"resource"), drill:entry?.drill || preset?.drill, sparring:entry?.sparring,
    } satisfies Activity);
  }} onDelete={entry ? () => write("activity",entry.id,null,true) : undefined} buttonText="Save session">
    <Field label="Session type"><select name="type" value={type} onChange={event => setType(event.target.value)}><option>Study</option><option>Puzzles</option><option>Drill</option></select></Field>
    <Field label="Date"><input name="date" type="date" required defaultValue={entry?.date || dateKey()}/></Field>
    <Field label="Session title" wide><input name="title" required maxLength={150} defaultValue={entry?.title || preset?.title} placeholder="e.g. Rook endings"/></Field>
    <Field label="Minutes"><input name="minutes" type="number" required min={1} max={1440} defaultValue={entry?.minutes || preset?.minutes || 15}/></Field>
    <Field label="Theme"><select name="theme" defaultValue={entry?.theme || preset?.theme || ""}><option value="">General practice</option>{entry?.theme==="Recaptures" && <option>Recaptures</option>}{categories.map(tag => <option key={tag}>{tag}</option>)}</select></Field>
    {type === "Puzzles" && <><span className="helper wide">Next Move saves its own puzzles automatically. Count only outside attempts here, or enter zero to log time alone.</span>
    <Field label="Outside attempts"><input type="number" name="attempted" required min={0} max={10000} defaultValue={entry?.attempted ?? 0}/></Field>
    <Field label="Solved on first try"><input type="number" name="solved" required min={0} max={10000} defaultValue={entry?.solved ?? 0}/></Field></>}
    <Field label="Course or tool used" wide><select name="resource" defaultValue={entry?.resource || preset?.resource || ""}><option value="">None</option>{resources.map(resource => <option key={resource.id} value={resource.id}>{resource.name}</option>)}</select></Field>
    <Field label="What you learned" wide><textarea name="notes" rows={3} maxLength={3000} defaultValue={entry?.notes}/></Field>
    <Field label="Next practice action" wide><textarea name="next" rows={2} maxLength={1000} defaultValue={entry?.next || preset?.next} placeholder="Leave blank for a suggestion based on this session"/></Field>
  </Form>;
}
export function GoalForm({goal, week, write}: {goal?: Goal; week: string; write: Write}) {
  const [metric,setMetric] = useState(goal?.metric || "Games reviewed");
  return <Form onSave={async form => {
    const id = goal?.id || crypto.randomUUID();
    await write("goal",id,{ id, title:str(form,"title"), week, metric, target:metric === "Checklist" ? 1 : Number(form.get("target")), done:goal?.done || false } satisfies Goal);
  }} onDelete={goal ? () => write("goal",goal.id,null,true) : undefined} buttonText="Save goal">
    <Field label="Goal" wide><input name="title" required maxLength={120} defaultValue={goal?.title} placeholder="e.g. Review 3 rapid games"/></Field>
    <Field label="Measure progress by"><select name="metric" value={metric} onChange={event => setMetric(event.target.value)}>
      {["Games reviewed","Puzzles solved","Practice minutes","Checklist"].map(value => <option key={value}>{value}</option>)}
    </select></Field>
    {metric !== "Checklist" && <Field label="Target"><input name="target" type="number" min={1} max={10080} required defaultValue={goal?.target || 3}/></Field>}
  </Form>;
}
export function ResourceForm({resource, write}: {resource?: Resource; write: Write}) {
  return <Form onSave={async form => {
    const id = resource?.id || crypto.randomUUID();
    await write("resource",id,{ id, name:str(form,"name"), type:str(form,"type"), status:str(form,"status"), cost:str(form,"cost"), notes:str(form,"notes"), decision:str(form,"decision") } satisfies Resource);
  }} onDelete={resource ? () => write("resource",resource.id,null,true) : undefined} buttonText="Save resource">
    <Field label="Name" wide><input name="name" required maxLength={130} defaultValue={resource?.name} placeholder="e.g. Chess.com Platinum"/></Field>
    <Field label="Type"><select name="type" defaultValue={resource?.type || "Subscription"}><option>Subscription</option><option>Course</option><option>Free tool</option><option>Book</option><option>Other</option></select></Field>
    <Field label="Status"><select name="status" defaultValue={resource?.status || "Active"}><option>Active</option><option>Considering</option><option>Trial</option><option>Paused</option><option>Finished</option></select></Field>
    <Field label="Cost and billing period"><input name="cost" maxLength={120} defaultValue={resource?.cost} placeholder="e.g. ₹1,899 / year"/></Field>
    <Field label="Decision"><select name="decision" defaultValue={resource?.decision || "Evaluate"}><option>Evaluate</option><option>Keep</option><option>Replace</option><option>Cancel</option></select></Field>
    <Field label="What helped and how you measured it" wide><textarea name="notes" rows={4} maxLength={4000} defaultValue={resource?.notes} placeholder="Record which skill improved and what evidence you saw."/></Field>
  </Form>;
}
