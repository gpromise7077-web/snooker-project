import { useRef } from "react";
import { IRefPhaserGame, PhaserGame } from "./PhaserGame";
import Playersturn from "./players_turn";
import Menu from "./MainMenu";

function App() {
  //  References to the PhaserGame component (game and scene are exposed)
  const phaserRef = useRef<IRefPhaserGame | null>(null);

  return (
    <div className="bg-black" id="app">
      <PhaserGame ref={phaserRef} />
      <Playersturn />
      <Menu />
    </div>
  );
}

export default App;
