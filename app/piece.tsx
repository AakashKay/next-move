export function Piece({type,color}: {type:string; color:"w"|"b"}) {
  // Scale the original inline-sized SVG without subjecting small chess pieces to rasterization.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="nm-piece" src={"/pieces/"+color+type+".svg"} draggable={false} alt="" aria-hidden="true" style={{width:"90%",height:"90%",display:"block",pointerEvents:"none",userSelect:"none",objectFit:"contain"}}/>;
}
