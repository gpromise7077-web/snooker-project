import { useState, useEffect } from "react";
import { FaUserAstronaut, FaUser, FaRobot } from "react-icons/fa";
import { EventBus } from "./game/EventBus";

// the colour of each ball number (the 8 is black)
const BALL_COLORS = [
  "#ffd700",
  "#0057b8",
  "#d90429",
  "#7b2cbf",
  "#f77f00",
  "#008000",
  "#8b4513",
  "#000000",
];

// 30 -> "0:30"
function formatTime(s: number) {
  const m = Math.floor(s / 60);
  const sec = String(s % 60).padStart(2, "0");
  return `${m}:${sec}`;
}

// one tray = a column of 7 holes, a ball sits in each hole that was filled
function Tray({ balls }: { balls: number[] }) {
  const holes = [0, 1, 2, 3, 4, 5, 6];

  return (
    <div className="flex flex-col items-center gap-2 mt-3">
      {holes.map((i) => {
        const num = balls[i];

        // nothing potted yet: an empty black hole
        if (!num) {
          return (
            <div
              key={i}
              className="w-9 h-9 rounded-full bg-black border border-gray-600"
            ></div>
          );
        }

        const color = BALL_COLORS[(num - 1) % 8];
        const isStripe = num >= 9;

        return (
          <div
            key={i}
            className="w-9 h-9 rounded-full flex items-center justify-center"
            style={{
              background: isStripe
                ? `linear-gradient(#f4f4ee 0 25%, ${color} 25% 75%, #f4f4ee 75%)`
                : color,
            }}
          >
            <div className="w-4 h-4 rounded-full bg-white text-black text-[10px] font-bold flex items-center justify-center">
              {num}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Playersturn() {
  const [turn, setTurn] = useState<"player" | "opponent">("player");
  const [isBot, setIsBot] = useState(false);
  const [myBalls, setMyBalls] = useState<number[]>([]);
  const [theirBalls, setTheirBalls] = useState<number[]>([]);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const changePlayer = (data: any) => {
      setTurn(data.turn === "opponent-turn" ? "opponent" : "player");
    };

    const changeTrays = (data: any) => {
      setMyBalls(data.mine ?? []);
      setTheirBalls(data.theirs ?? []);
    };

    const changeTimer = (data: any) => {
      setSeconds(data.seconds ?? 0);
    };

    // a new match: clear the trays and the timer
    const reset = (bot: boolean) => {
      setIsBot(bot);
      setMyBalls([]);
      setTheirBalls([]);
      setTurn("player");
      setSeconds(0);
    };
    const startPvp = () => reset(false);
    const startBot = () => reset(true);

    EventBus.on("change-player", changePlayer);
    EventBus.on("trays-changed", changeTrays);
    EventBus.on("turn-timer", changeTimer);
    EventBus.on("start-game", startPvp);
    EventBus.on("start-bot-game", startBot);

    return () => {
      EventBus.off("change-player", changePlayer);
      EventBus.off("trays-changed", changeTrays);
      EventBus.off("turn-timer", changeTimer);
      EventBus.off("start-game", startPvp);
      EventBus.off("start-bot-game", startBot);
    };
  }, []);

  return (
    <>
      <div className="flex mb-auto gap-2 items-start">
        {/* you */}
        <div className="flex flex-col items-center">
          <div
            className={
              turn === "player"
                ? "flex flex-col items-center bg-amber-800 text-white px-5 py-5 rounded-sm w-20"
                : "flex flex-col items-center bg-gray-200 text-red-500 px-5 py-5 rounded-sm w-20"
            }
          >
            <FaUserAstronaut size={30} />
            <p className="text-red-500">You</p>
          </div>
          <Tray balls={myBalls} />
        </div>

        {/* countdown between the two players (online only) */}
        {!isBot && (
          <div className="flex h-[88px] items-center">
            <div
              className={`rounded-md px-2 py-1 text-sm font-medium tabular-nums ${
                seconds > 0 && seconds <= 5
                  ? "bg-red-500 text-white"
                  : "bg-gray-800 text-white"
              }`}
            >
              {seconds > 0 ? formatTime(seconds) : "--:--"}
            </div>
          </div>
        )}

        {/* opponent, or bot in the bot game */}
        <div className="flex flex-col items-center">
          <div
            className={
              turn === "opponent"
                ? "mr-2 flex-col flex items-center bg-amber-800 text-white px-5 py-5 rounded-sm w-20"
                : "mr-2 flex-col flex items-center bg-gray-200 text-red-500 px-5 py-5 rounded-sm w-20"
            }
          >
            {isBot ? <FaRobot size={30} /> : <FaUser size={30} />}
            <p className="text-blue-500">{isBot ? "Bot" : "Player2"}</p>
          </div>
          <Tray balls={theirBalls} />
        </div>
      </div>
      <div className="flex flex-col">
        <div className="rounded-[50px] bg-red-500 border-1 border-black"></div>
      </div>
    </>
  );
}
