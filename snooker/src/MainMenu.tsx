import { useEffect, useRef, useState } from "react";
import type { Scene } from "phaser";
import { Client, Room } from "@colyseus/sdk";
import { EventBus } from "./game/EventBus";
import { FaRobot } from "react-icons/fa";
import { LuUsers } from "react-icons/lu";
const client = new Client("http://localhost:2567");

export default function Menu() {
  const [visible, setVisible] = useState(true);
  const [waiting, setWaiting] = useState(false);

  const sceneRef = useRef<Scene | null>(null); // any active Phaser scene
  const roomRef = useRef<Room | null>(null);
  const joining = useRef(false);

  // Phaser tells us when a scene is ready, so we can start scenes from here
  useEffect(() => {
    const ready = (scene: Scene) => {
      sceneRef.current = scene;
    };
    EventBus.on("current-scene-ready", ready);
    return () => {
      EventBus.off("current-scene-ready", ready);
    };
  }, []);

  useEffect(() => {
    const back = async () => {
      try {
        await roomRef.current?.leave();
      } catch {}
      roomRef.current = null;
      joining.current = false;
      setWaiting(false);
      setVisible(true);
      sceneRef.current?.scene.start("Boot");
    };
    EventBus.on("back-to-menu", back);
    return () => {
      EventBus.off("back-to-menu", back);
    };
  }, []);

  const startScene = (key: string, data?: object) => {
    sceneRef.current?.scene.start(key, data);
  };

  const playOnline = async () => {
    if (joining.current || !sceneRef.current) return; // ignore extra clicks
    joining.current = true;
    setWaiting(true);

    try {
      const room = await client.joinOrCreate("my_room", { name: "Player" });
      roomRef.current = room;

      let launched = false;
      const launch = () => {
        if (launched) return;
        launched = true;
        joining.current = false;
        setWaiting(false);
        setVisible(false);
        EventBus.emit("start-game");
        startScene("Game", { room });
      };

      if ((room.state as any)?.started) launch();
      else room.onStateChange((s: any) => s.started && launch());
    } catch (e) {
      console.error("Could not join:", e);
      joining.current = false;
      setWaiting(false);
    }
  };

  const cancelWaiting = async () => {
    await roomRef.current?.leave();
    roomRef.current = null;
    joining.current = false;
    setWaiting(false);
  };

  const playBot = () => {
    if (joining.current || !sceneRef.current) return;
    setVisible(false);
    EventBus.emit("start-bot-game");
    startScene("BotRoom");
  };

  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#70190d]">
      <div className="w-[min(92vw,420px)] rounded-lg bg-[#0a5c2e] px-6 py-10 text-center text-white">
        <h1 className="text-3xl font-medium tracking-wide">Snooker Showdown</h1>
        <p className="mt-1 mb-8 text-sm text-green-200">
          Pot your balls. Beat your rival.
        </p>

        {waiting ? (
          <div className="flex flex-col gap-3">
            <p className="py-3 text-lg">Waiting for opponent...</p>
            <button
              onClick={cancelWaiting}
              className="rounded-lg border border-green-200 bg-[#1a914b] py-3 font-medium hover:brightness-110"
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <button
              onClick={playOnline}
              className="flex items-center justify-center gap-2 rounded-lg bg-[#f4f4ee] py-3 font-medium text-[#0a5c2e] hover:brightness-95"
            >
              <LuUsers size={20} /> Play online
            </button>
            <button
              onClick={playBot}
              className="flex items-center justify-center gap-2 rounded-lg border border-green-200 bg-[#1a914b] py-3 font-medium hover:brightness-110"
            >
              <FaRobot size={20} /> Play vs bot
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
