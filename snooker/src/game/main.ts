import { Boot } from "./scenes/Boot";
import { Game as MainGame } from "./scenes/Game";
import { AUTO, Game, Scale, Types } from "phaser";
import { TABLE_W, TABLE_H } from "./table";
import { BotRoom } from "./botRoom";

const config: Types.Core.GameConfig = {
  type: AUTO,
  scale: {
    mode: Scale.FIT,
    autoCenter: Scale.CENTER_BOTH,
    width: TABLE_W,
    height: TABLE_H,
  },
  parent: "game-container",
  backgroundColor: "#028af8",
  scene: [Boot, MainGame, BotRoom],
};

const StartGame = (parent: string) => {
  return new Game({ ...config, parent });
};

export default StartGame;
