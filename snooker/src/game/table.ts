import RAPIER from "@dimforge/rapier2d-compat";
import { toPhysics } from "./shot.js";

export const TABLE_W = 1000;
export const TABLE_H = 560;
export const HEAD_LINE = TABLE_W * 0.2;
export const HOLE_RADIUS = 25;

const D = HOLE_RADIUS + HOLE_RADIUS / 6;

export const HOLES = [
  { x: 0 + D, y: 0 + D },
  { x: TABLE_W / 2, y: 0 + D },
  { x: TABLE_W - D, y: 0 + D },
  { x: TABLE_W - D, y: TABLE_H - D },
  { x: TABLE_W / 2, y: TABLE_H - D },
  { x: 0 + D, y: TABLE_H - D },
];

export type Rect = { x: number; y: number; w: number; h: number };

export function getCushions(): Rect[] {
  const w = TABLE_W;
  const h = TABLE_H;
  const t = 18;
  const inset = 20;
  const corner = 62;
  const mid = 36;

  const pieceLen = w / 2 - mid - corner;
  const leftX = corner + pieceLen / 2;
  const rightX = w - corner - pieceLen / 2;
  const topY = inset + t / 2;
  const bottomY = h - inset - t / 2;
  const sideLen = h - corner * 2;

  return [
    { x: leftX, y: topY, w: pieceLen, h: t },
    { x: rightX, y: topY, w: pieceLen, h: t },
    { x: leftX, y: bottomY, w: pieceLen, h: t },
    { x: rightX, y: bottomY, w: pieceLen, h: t },
    { x: inset + t / 2, y: h / 2, w: t, h: sideLen },
    { x: w - inset - t / 2, y: h / 2, w: t, h: sideLen },
  ];
}

export function buildWalls(world: RAPIER.World) {
  for (const c of getCushions()) {
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(
        toPhysics(c.x),
        toPhysics(c.y),
      ),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        toPhysics(c.w) / 2,
        toPhysics(c.h) / 2,
      ).setRestitution(0.8),
      body,
    );
  }
}
