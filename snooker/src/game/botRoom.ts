import * as Phaser from "phaser";
import RAPIER from "@dimforge/rapier2d-compat";
import { EventBus } from "./EventBus";
import { Ball } from "./ball";
import { Board } from "./scenes/board";
import { Stick } from "./scenes/stick";
import {
  BALL_LINEAR_DAMPING,
  toPhysics,
  toPixels,
  computeShotSpeed,
  isBallStopped,
} from "./shot";
import {
  buildWalls,
  HOLES,
  HEAD_LINE,
  TABLE_W,
  TABLE_H,
  getCushions,
} from "./table";

const R = Ball.RADIUS_PX; // ball radius (15)
const MAX_PULLBACK = 150;

type Who = "player" | "bot";

export class BotRoom extends Phaser.Scene {
  // ---------- drawing ----------
  board!: Board;
  stick!: Stick;
  guide!: Phaser.GameObjects.Graphics;
  forceText!: Phaser.GameObjects.Text;
  niceshotText!: Phaser.GameObjects.Text;
  me!: Ball; // the white ball
  balls: Ball[] = [];

  // ---------- physics ----------
  world!: RAPIER.World;
  bodies = new Map<number, RAPIER.RigidBody>(); // ball number -> physics body

  // ---------- game state ----------
  ready = false;
  turn: Who = "player";
  shotInProgress = false;
  pocketedThisShot = false;
  group: Record<Who, string> = { player: "", bot: "" }; // "", "solid", "stripe"
  potted: Record<Who, number[]> = { player: [], bot: [] };

  // ---------- player input ----------
  pullBack = 0;
  wasPointerDown = false;
  stickOffset = 20;

  // ---------- fire effect (animation only, physics is not changed) ----------
  activeFire = false; // true while the shot is moving
  fireEffect!: Phaser.GameObjects.Graphics; // the glow around the white ball

  constructor() {
    super("BotRoom");
  }

  preload() {
    this.load.setPath("assets");
    this.load.audio("hole", "hole.mp3");
  }

  // =====================================================================
  // 1. SETUP
  // =====================================================================
  async create() {
    EventBus.emit("current-scene-ready", this);

    // start from a clean state (Phaser reuses this scene when you come back)
    this.ready = false;
    this.balls = [];
    this.bodies = new Map();
    this.turn = "player";
    this.shotInProgress = false;
    this.pocketedThisShot = false;
    this.group = { player: "", bot: "" };
    this.potted = { player: [], bot: [] };
    this.pullBack = 0;
    this.wasPointerDown = false;
    this.activeFire = false;

    await RAPIER.init();

    // table and physics walls
    this.board = new Board(this, TABLE_W, TABLE_H);
    this.world = new RAPIER.World({ x: 0, y: 0 });
    buildWalls(this.world);

    // stick, guide line and texts
    this.stick = new Stick(this, 0, 0);
    this.guide = this.add.graphics().setDepth(50);
    this.fireEffect = this.add.graphics().setDepth(25);

    this.forceText = this.add
      .text(0, 0, "Force: 0%", { color: "#ffffff", fontSize: "18px" })
      .setVisible(false);

    this.niceshotText = this.add
      .text(TABLE_W / 2, TABLE_H / 2, "Nice Shot!", {
        color: "#00ff00",
        fontSize: "24px",
      })
      .setOrigin(0.5)
      .setDepth(200)
      .setVisible(false);

    // balls
    this.createBalls();

    // tell the React panel whose turn it is
    EventBus.emit("change-player", {
      turn: "your-turn",
      playerScore: 0,
      opponentScore: 0,
    });
    this.sendTrays();

    this.ready = true;
  }

  // creates the white ball and the 15 balls, both the picture and the physics
  createBalls() {
    // white ball
    this.me = new Ball(this, HEAD_LINE, TABLE_H / 2, 0xffffff);
    this.balls.push(this.me);
    this.addBody(0, HEAD_LINE, TABLE_H / 2);

    const ballGap = 32;
    const startX = TABLE_W * 0.72;
    const startY = TABLE_H / 2;

    const objectColors = [
      0xffd700, 0x0057b8, 0xd90429, 0x7b2cbf, 0xf77f00, 0x008000, 0x8b4513,
      0x000000, 0xffd700, 0x0057b8, 0xd90429, 0x7b2cbf, 0xf77f00, 0x008000,
      0x8b4513,
    ];

    const positions: { x: number; y: number }[] = [];
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col <= row; col++) {
        positions.push({
          x: startX + row * (ballGap * 0.9),
          y: startY - (row * ballGap) / 2 + col * ballGap,
        });
      }
    }

    const rackOrder = [0, 1, 2, 3, 7, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14];

    for (let i = 0; i < 15; i++) {
      const pos = positions[i];
      const colorIndex = rackOrder[i];
      const num = colorIndex + 1;
      const isStripe = colorIndex >= 8;

      this.balls.push(
        new Ball(this, pos.x, pos.y, objectColors[colorIndex], isStripe, num),
      );
      this.addBody(num, pos.x, pos.y);
    }
  }

  // one physics body for one ball
  addBody(num: number, x: number, y: number) {
    const rb = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(toPhysics(x), toPhysics(y))
        .setLinearDamping(BALL_LINEAR_DAMPING)
        .setAngularDamping(2.2)
        .setCcdEnabled(true)
        .setAdditionalMass(0.17),
    );

    this.world.createCollider(
      RAPIER.ColliderDesc.ball(toPhysics(R))
        .setRestitution(0.92)
        .setFriction(0.08),
      rb,
    );

    this.bodies.set(num, rb);
  }

  // =====================================================================
  // 2. EVERY FRAME
  // =====================================================================
  update() {
    if (!this.ready) return;

    // the player aims and shoots only on their turn
    if (this.turn === "player" && !this.shotInProgress) {
      this.handlePlayerShot();
    }

    // run the physics while balls are moving
    if (this.shotInProgress) this.stepPhysics();

    // the fire follows the white ball while it moves
    if (this.shotInProgress && this.activeFire) this.fireTrail();

    // the pictures follow the physics
    for (const b of this.balls) b.smooth();
  }

  // =====================================================================
  // 3. THE PLAYER'S SHOT (mouse aim, hold to pull back, release to shoot)
  // =====================================================================
  handlePlayerShot() {
    const pointer = this.input.activePointer;

    const angle = Phaser.Math.Angle.Between(
      this.me.x,
      this.me.y,
      pointer.worldX,
      pointer.worldY,
    );
    this.drawGuide(angle);

    const justReleased = this.wasPointerDown && !pointer.isDown;

    if (pointer.isDown) {
      this.pullBack = Math.min(this.pullBack + 5, MAX_PULLBACK);
      this.forceText.setVisible(true);
      this.forceText.setText(
        `Force: ${Math.round((this.pullBack / MAX_PULLBACK) * 100)}%`,
      );
    } else if (justReleased && this.pullBack > 0) {
      const power = this.pullBack / MAX_PULLBACK;
      this.pullBack = 0;
      this.forceText.setVisible(false);
      this.wasPointerDown = false;
      this.fire(angle, power);
      return;
    }

    this.showStick(angle, this.pullBack);
    this.wasPointerDown = pointer.isDown;
  }

  // puts the stick behind the white ball
  showStick(angle: number, pullBack: number) {
    const gap = this.stickOffset + pullBack;
    const tipX = this.me.x - Math.cos(angle) * gap;
    const tipY = this.me.y - Math.sin(angle) * gap;

    this.stick.Aimat(tipX, tipY, angle);
    this.forceText.setPosition(tipX + 15, tipY - 15);
  }

  // =====================================================================
  // 4. FIRING THE WHITE BALL (used by the player and by the bot)
  // =====================================================================
  fire(angle: number, power: number) {
    if (this.shotInProgress) return;

    // same speed and same direction as before
    const speed = computeShotSpeed(power * MAX_PULLBACK, MAX_PULLBACK);

    this.bodies.get(0)!.setLinvel(
      {
        x: toPhysics(Math.cos(angle) * speed),
        y: toPhysics(Math.sin(angle) * speed),
      },
      true,
    );

    // fire effect: a burst now, then a trail while the ball moves
    this.activeFire = true;
    this.fireBurst();
    this.cameras.main.shake(120, 0.004);

    this.guide.clear();
    this.forceText.setVisible(false);
    this.showStick(angle, 0);

    this.shotInProgress = true;
    this.pocketedThisShot = false;
  }

  // =====================================================================
  // 5. PHYSICS, POCKETS AND THE END OF A SHOT
  // =====================================================================
  stepPhysics() {
    this.world.step();

    let allStopped = true;

    for (const [num, rb] of [...this.bodies]) {
      const p = rb.translation();
      const x = toPixels(p.x);
      const y = toPixels(p.y);

      const inHole = HOLES.some((h) => Math.hypot(x - h.x, y - h.y) < 30);
      const outside = x < 0 || x > TABLE_W || y < 0 || y > TABLE_H;

      if (inHole || outside) {
        if (num === 0) {
          // white ball fell in: put it back on the start line
          rb.setTranslation(
            { x: toPhysics(HEAD_LINE), y: toPhysics(TABLE_H / 2) },
            true,
          );
          rb.setLinvel({ x: 0, y: 0 }, true);
          rb.setAngvel(0, true);
          this.me.setTarget(HEAD_LINE, TABLE_H / 2);
        } else {
          this.pocketBall(num);
        }
        continue;
      }

      // the picture follows this position
      const ball = this.balls.find((b) => b.num === num);
      if (ball) ball.setTarget(x, y);

      const v = rb.linvel();
      if (!isBallStopped(v.x, v.y)) allStopped = false;
    }

    if (allStopped) this.endShot();
  }

  // a coloured ball fell in a hole
  pocketBall(num: number) {
    // remove the physics body
    this.world.removeRigidBody(this.bodies.get(num)!);
    this.bodies.delete(num);

    // remove the picture, with the falling animation and sound
    const i = this.balls.findIndex((b) => b.num === num);
    if (i >= 0) {
      this.playFallAnimation(this.balls[i]);
      this.balls.splice(i, 1);
    }
    this.sound.play("hole");

    this.niceshotText.setVisible(true);
    this.time.delayedCall(1000, () => this.niceshotText.setVisible(false));

    this.scoreBall(num);
  }

  // the ball keeps rolling into the hole, then shrinks and fades behind it
  playFallAnimation(ball: Ball) {
    let hole = this.board.holes[0];
    let best = Infinity;
    for (const h of this.board.holes) {
      const d = Phaser.Math.Distance.Between(
        ball.container.x,
        ball.container.y,
        h.x,
        h.y,
      );
      if (d < best) {
        best = d;
        hole = h;
      }
    }

    const c = ball.container;
    const sx = c.x;
    const sy = c.y;

    c.setDepth(6.5);

    const t = { p: 0 };
    this.tweens.add({
      targets: t,
      p: 1,
      duration: 600,
      ease: "Linear",
      onUpdate: () => {
        const p = t.p;

        const m = 1 - Math.pow(1 - Math.min(p / 0.65, 1), 2);
        c.setPosition(sx + (hole.x - sx) * m, sy + (hole.y - sy) * m);

        const d = Math.max(0, (p - 0.3) / 0.7);
        c.setScale(1 - 0.8 * Math.pow(d, 1.4));
        const v = Math.round(255 * (1 - 0.9 * d));
        ball.body.setTint(Phaser.Display.Color.GetColor(v, v, v));

        c.setAlpha(1 - Math.max(0, (p - 0.8) / 0.2));

        ball.updateRoll();
      },
      onComplete: () => c.destroy(),
    });
  }
  // the first ball potted decides solids or stripes
  scoreBall(num: number) {
    if (num === 8) return; // 8-ball rules come later

    const shooter = this.turn;
    const other: Who = shooter === "player" ? "bot" : "player";
    const ballGroup = num >= 9 ? "stripe" : "solid";

    if (this.group[shooter] === "") {
      this.group[shooter] = ballGroup;
      this.group[other] = ballGroup === "solid" ? "stripe" : "solid";
    }

    // the ball goes in the tray of whoever owns that group
    const owner: Who = this.group.player === ballGroup ? "player" : "bot";
    this.potted[owner].push(num);

    // the shooter keeps the turn only for potting their own group
    if (this.group[shooter] === ballGroup) this.pocketedThisShot = true;

    this.sendTrays();
  }

  // all balls have stopped
  endShot() {
    this.shotInProgress = false;

    // the fire goes out when the balls stop
    this.activeFire = false;
    this.fireEffect.clear();

    if (!this.pocketedThisShot) {
      this.turn = this.turn === "player" ? "bot" : "player";
    }
    this.pocketedThisShot = false;

    EventBus.emit("change-player", {
      turn: this.turn === "player" ? "your-turn" : "opponent-turn",
      playerScore: 0,
      opponentScore: 0,
    });

    if (this.turn === "bot") {
      this.time.delayedCall(1000, () => this.botShoot());
    }
  }

  // sends the trays to the React panel: each player's group as 7 slots,
  // the ball number while it is on the table, 0 (an empty hole) once potted
  sendTrays() {
    const slots = (group: string): number[] => {
      const nums =
        group === "solid"
          ? [1, 2, 3, 4, 5, 6, 7]
          : group === "stripe"
            ? [9, 10, 11, 12, 13, 14, 15]
            : [];

      const gone = nums.filter((n) => !this.bodies.has(n)).length;
      return nums.map((n, i) => (i < gone ? 0 : n));
    };

    EventBus.emit("trays-changed", {
      mine: slots(this.group.player),
      theirs: slots(this.group.bot),
      myGroup: this.group.player,
    });
  }

  // =====================================================================
  // 6. THE BOT
  // =====================================================================
  botShoot() {
    if (this.shotInProgress || this.turn !== "bot") return;

    const cue = this.ballPos(0);

    // which balls the bot may aim at
    let nums = [...this.bodies.keys()].filter((n) => n !== 0);
    const open = nums.filter((n) => n !== 8);
    const own = open.filter(
      (n) => (n >= 9 ? "stripe" : "solid") === this.group.bot,
    );
    if (this.group.bot === "" && open.length) nums = open;
    else if (own.length) nums = own;
    else if (nums.includes(8)) nums = [8];

    // find the ball + hole pair that is close, straight and not blocked
    let best = { angle: 0, score: Infinity, dist: 0 };

    for (const n of nums) {
      const b = this.ballPos(n);

      for (const h of HOLES) {
        // direction from the ball to the hole
        const bhx = h.x - b.x;
        const bhy = h.y - b.y;
        const bh = Math.hypot(bhx, bhy) || 1;
        const ux = bhx / bh;
        const uy = bhy / bh;

        // the spot behind the ball where the white ball must touch it
        const gx = b.x - ux * 2 * R;
        const gy = b.y - uy * 2 * R;
        const cgx = gx - cue.x;
        const cgy = gy - cue.y;
        const cg = Math.hypot(cgx, cgy) || 1;

        const straight = (cgx / cg) * ux + (cgy / cg) * uy; // 1 = straight shot
        if (straight < 0.3) continue; // too thin a cut

        if (this.pathBlocked(cue.x, cue.y, gx, gy, [0, n])) continue;
        if (this.pathBlocked(b.x, b.y, h.x, h.y, [0, n])) continue;

        const score = cg + bh + (1 - straight) * 300;
        if (score < best.score) {
          best = { angle: Math.atan2(cgy, cgx), score, dist: cg + bh };
        }
      }
    }

    // no clean pocket shot: hit the nearest ball
    if (!isFinite(best.score)) {
      let nearest = Infinity;
      for (const n of nums) {
        const b = this.ballPos(n);
        const d = Math.hypot(b.x - cue.x, b.y - cue.y);
        if (d < nearest) {
          nearest = d;
          best = {
            angle: Math.atan2(b.y - cue.y, b.x - cue.x),
            score: d,
            dist: d,
          };
        }
      }
    }

    // a little error so the bot is not perfect, and the bot's own power
    const angle = best.angle + (Math.random() - 0.5) * 0.05;
    const power = Math.min(0.9, Math.max(0.4, 0.3 + best.dist / 1000));

    // show the bot aiming: the stick pulls back slowly, with the guide line
    this.drawGuide(angle);
    const steps = 16;
    for (let i = 1; i <= steps; i++) {
      this.time.delayedCall(i * 50, () => {
        this.showStick(angle, (power * MAX_PULLBACK * i) / steps);
      });
    }

    // then shoot
    this.time.delayedCall(steps * 50 + 150, () => this.fire(angle, power));
  }

  // where a ball is right now, in pixels
  ballPos(num: number) {
    const p = this.bodies.get(num)!.translation();
    return { x: toPixels(p.x), y: toPixels(p.y) };
  }

  // true if another ball is in the way between two points
  pathBlocked(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    ignore: number[],
  ) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;

    for (const n of this.bodies.keys()) {
      if (ignore.includes(n)) continue;

      const p = this.ballPos(n);
      const t = Math.max(
        0,
        Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / len2),
      );
      const d = Math.hypot(p.x - (ax + dx * t), p.y - (ay + dy * t));
      if (d < R * 1.9) return true;
    }
    return false;
  }

  // =====================================================================
  // 7. THE WHITE AIM LINE
  // =====================================================================
  drawGuide(angle: number) {
    const g = this.guide;
    g.clear();

    const ox = this.me.x;
    const oy = this.me.y;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);

    let bestT = 1500; // how far the line goes if it hits nothing
    let hitBall: Ball | null = null;

    // other balls: the white ball touches when the centres are 2R apart
    for (const b of this.balls) {
      if (b === this.me) continue;

      const fx = ox - b.x;
      const fy = oy - b.y;
      const bb = fx * dx + fy * dy;
      const c = fx * fx + fy * fy - 4 * R * R;
      const disc = bb * bb - c;
      if (disc < 0) continue;

      const t = -bb - Math.sqrt(disc);
      if (t > 0 && t < bestT) {
        bestT = t;
        hitBall = b;
      }
    }

    // cushions: each one grown by R, so the ball's edge stops at the cushion
    for (const c of getCushions()) {
      const hw = c.w / 2 + R;
      const hh = c.h / 2 + R;

      let tMin = -Infinity;
      let tMax = Infinity;

      if (Math.abs(dx) < 1e-6) {
        if (ox < c.x - hw || ox > c.x + hw) continue;
      } else {
        const t1 = (c.x - hw - ox) / dx;
        const t2 = (c.x + hw - ox) / dx;
        tMin = Math.max(tMin, Math.min(t1, t2));
        tMax = Math.min(tMax, Math.max(t1, t2));
      }

      if (Math.abs(dy) < 1e-6) {
        if (oy < c.y - hh || oy > c.y + hh) continue;
      } else {
        const t1 = (c.y - hh - oy) / dy;
        const t2 = (c.y + hh - oy) / dy;
        tMin = Math.max(tMin, Math.min(t1, t2));
        tMax = Math.min(tMax, Math.max(t1, t2));
      }

      if (tMax >= tMin && tMin > 0 && tMin < bestT) {
        bestT = tMin;
        hitBall = null;
      }
    }

    const ex = ox + dx * bestT;
    const ey = oy + dy * bestT;

    // main line
    g.lineStyle(2, 0xffffff, 0.8);
    g.beginPath();
    g.moveTo(ox + dx * R, oy + dy * R);
    g.lineTo(ex, ey);
    g.strokePath();

    // ghost white ball where it will touch
    g.lineStyle(2, 0xffffff, 0.9);
    g.strokeCircle(ex, ey, R);

    // direction the hit ball will roll
    if (hitBall) {
      const nx = hitBall.x - ex;
      const ny = hitBall.y - ey;
      const len = Math.hypot(nx, ny) || 1;

      g.lineStyle(2, 0xffffff, 0.6);
      g.beginPath();
      g.moveTo(hitBall.x, hitBall.y);
      g.lineTo(hitBall.x + (nx / len) * 45, hitBall.y + (ny / len) * 45);
      g.strokePath();
    }
  }

  // =====================================================================
  // 8. THE FIRE EFFECT (pictures only, no physics)
  // =====================================================================

  // one small flame piece that drifts, shrinks and fades away
  spark(
    x: number,
    y: number,
    color: number,
    vx: number,
    vy: number,
    size: number,
    life: number,
  ) {
    const dot = this.add.circle(x, y, size, color).setDepth(24);
    this.tweens.add({
      targets: dot,
      x: x + vx,
      y: y + vy,
      scale: 0,
      alpha: 0,
      duration: life,
      onComplete: () => dot.destroy(),
    });
  }

  // a ring of flames that bursts out of the white ball at the strike
  fireBurst() {
    const colors = [0xff3b00, 0xff9500, 0xffd60a];

    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const d = Phaser.Math.Between(30, 60);
      this.spark(
        this.me.x,
        this.me.y,
        Phaser.Utils.Array.GetRandom(colors),
        Math.cos(a) * d,
        Math.sin(a) * d,
        Phaser.Math.Between(4, 8),
        450,
      );
    }
  }

  // a flickering glow and rising flames that follow the white ball
  fireTrail() {
    const x = this.me.x;
    const y = this.me.y;
    const g = this.fireEffect;
    g.clear();

    // glow around the ball that flickers
    g.fillStyle(0xff6a00, 0.25 + 0.1 * Math.sin(this.time.now / 40));
    g.fillCircle(x, y, R + 9);

    // flames that rise from the ball
    for (let i = 0; i < 2; i++) {
      this.spark(
        x + Phaser.Math.Between(-6, 6),
        y + Phaser.Math.Between(-6, 6),
        Phaser.Utils.Array.GetRandom([0xff3b00, 0xff9500, 0xffd60a]),
        Phaser.Math.Between(-12, 12),
        Phaser.Math.Between(-30, -8),
        Phaser.Math.Between(5, 9),
        420,
      );
    }
  }
}
