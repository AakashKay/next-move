"use client";
export function StudyGuide({nav}:{nav:(dest:string)=>void}){
  return <details className="tt-guide">
    <summary>How to learn from a game</summary>
    <p><b>Start with one decision.</b> Open a game and choose Try first. Say what changed, pick a move and explain why it works. Play the reply you expect before looking at Stockfish.</p>
    <p><b>Compare the replies.</b> If the opponent played something else, check whether your idea would still work against the strongest reply. Write one cue for next time, such as “Before a trade, count who can take back.”</p>
    <p><b>Test it twice.</b> Try the same skill against your Twin in a different position. Come back when the puzzle is due and try it from memory, without hints.</p>
    <div className="inline-actions"><button className="button subtle" onClick={()=>nav("sparring/drill")}>Start a 5-move drill</button><button className="text-button" onClick={()=>nav("practice")}>See today’s lesson</button></div>
    <footer>
      <a href="https://repub.eur.nl/pub/66197" target="_blank" rel="noreferrer">Explaining chess moves</a>
      <a href="https://link.springer.com/article/10.1007/s10648-020-09572-8" target="_blank" rel="noreferrer">Spaced practice</a>
      <a href="https://journals.sagepub.com/doi/abs/10.3102/0034654314564881" target="_blank" rel="noreferrer">Explanatory feedback</a>
    </footer>
  </details>
}
