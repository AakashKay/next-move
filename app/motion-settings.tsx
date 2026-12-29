"use client";
import { useState } from "react";
import { Card } from "./dashboard";

export function MotionSettings(){
  const [speed,setSpeed]=useState(()=>typeof document!=="undefined"?document.documentElement.dataset.motion||"smooth":"smooth");
  return <Card title="Motion" subtitle="Choose a pace for piece movement and page transitions.">
    <div className="speed-group" aria-label="Motion speed" role="group">
      {["smooth","quick","off"].map(choice=><button type="button" aria-pressed={speed===choice} key={choice} onClick={()=>{
        document.documentElement.dataset.motion=choice;
        setSpeed(choice);
        try{localStorage.setItem("next-move-motion",choice);}catch{}
      }}>{choice}</button>)}
    </div><p className="motion-caption">Your device’s reduced motion setting takes priority.</p>
  </Card>;
}
