import { Scene } from "phaser";
import { HOLES, HEAD_LINE, HOLE_RADIUS, getCushions } from "../table";

export class Board {
  scene: Scene;
  holes = HOLES;
  Line = HEAD_LINE;

  constructor(scene: Scene, w: number, h: number) {
    this.scene = scene;

    this.drawTable(w, h);
    this.createHoles();
    this.createWalls(w, h); // visual wood only
    this.DrawLines(w, h);
    this.drawCushions(w, h);
  }

  drawTable(w: number, h: number) {
    this.scene.add.rectangle(w / 2, h / 2, w, h, 0x0a5c2e);
  }

  DrawLines(_w: number, h: number) {
    this.scene.add
      .rectangle(this.Line, h / 2, 2, h, 0xffffff, 0.35)
      .setDepth(1);
  }

  createWalls(w: number, h: number) {
    const thickness = 20;
    this.drawWood(w / 2, -thickness / 2, w, thickness);
    this.drawWood(w / 2, h + thickness / 2, w, thickness);
    this.drawWood(-thickness / 2, h / 2, thickness, h);
    this.drawWood(w + thickness / 2, h / 2, thickness, h);
  }

  drawWood(x: number, y: number, w: number, h: number) {
    this.scene.add.rectangle(x, y, w + 30, h + 30, 0x70190d).setDepth(3);
  }

  createHoles() {
    const radius = HOLE_RADIUS;

    this.holes.forEach((hole) => {
      this.scene.add.circle(hole.x, hole.y, radius, 0x000000).setDepth(6);
    });
  }

  // cushions drawn as trapezoids: the edge facing the table is shorter,
  // so the ends slope toward the pocket like a real table
  drawCushions(w: number, h: number) {
    const g = this.scene.add.graphics().setDepth(5);
    g.fillStyle(0x1a914b, 1);

    for (const c of getCushions()) {
      const l = c.x - c.w / 2;
      const r = c.x + c.w / 2;
      const t = c.y - c.h / 2;
      const b = c.y + c.h / 2;

      let pts: { x: number; y: number }[];

      if (c.w > c.h) {
        // top or bottom cushion
        const k = c.h; // how far each end slopes in
        pts =
          c.y < h / 2
            ? [
                { x: l, y: t },
                { x: r, y: t },
                { x: r - k, y: b },
                { x: l + k, y: b },
              ]
            : [
                { x: l + k, y: t },
                { x: r - k, y: t },
                { x: r, y: b },
                { x: l, y: b },
              ];
      } else {
        // left or right cushion
        const k = c.w;
        pts =
          c.x < w / 2
            ? [
                { x: l, y: t },
                { x: r, y: t + k },
                { x: r, y: b - k },
                { x: l, y: b },
              ]
            : [
                { x: l, y: t + k },
                { x: r, y: t },
                { x: r, y: b },
                { x: l, y: b - k },
              ];
      }

      g.fillPoints(pts as Phaser.Math.Vector2[], true);
    }
  }
}
