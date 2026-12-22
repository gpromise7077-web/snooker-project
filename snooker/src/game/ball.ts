import { Scene } from "phaser";

// ---- picture settings ----
const TEX_SIZE = 40; // each ball is drawn on a 40 x 40 canvas
const TEX_R = 19; // radius of the ball circle inside that canvas
const MAP_W = 256; // the flat "skin" of the ball
const MAP_H = 128;

// ---- the same for every ball: where each canvas pixel sits on the sphere ----
type Pixel = {
  i: number; // position in the pixel data
  x: number; // direction the pixel faces: right (+) / left (-)
  y: number; // down (+) / up (-)
  z: number; // towards the player
  shade: number; // light and dark
  spec: number; // the shiny spot
  alpha: number; // see-through at the edge
};

let pixelList: Pixel[] | null = null;

function getPixels(): Pixel[] {
  if (pixelList) return pixelList;
  pixelList = [];

  // light comes from the top left, in front of the ball
  const lx = -0.4;
  const ly = -0.5;
  const lz = 0.75;
  const ll = Math.hypot(lx, ly, lz);

  // the direction halfway between the light and the player (for the shiny spot)
  const hx = lx / ll;
  const hy = ly / ll;
  const hz = lz / ll + 1;
  const hl = Math.hypot(hx, hy, hz);

  const c = TEX_SIZE / 2;

  for (let py = 0; py < TEX_SIZE; py++) {
    for (let px = 0; px < TEX_SIZE; px++) {
      const dx = (px + 0.5 - c) / TEX_R;
      const dy = (py + 0.5 - c) / TEX_R;
      const dist = Math.hypot(dx, dy);

      // 1 inside the ball, fades to 0 at the edge (smooth edge)
      const alpha = Math.min(1, Math.max(0, (1 - dist) * TEX_R + 0.5));
      if (alpha <= 0) continue;

      const z = Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
      const n = Math.hypot(dx, dy, z) || 1;
      const nx = dx / n;
      const ny = dy / n;
      const nz = z / n;

      const diffuse = Math.max(0, (nx * lx + ny * ly + nz * lz) / ll);
      const shade = (0.4 + 0.7 * diffuse) * (0.8 + 0.2 * nz);
      const spec =
        Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hl), 40) * 0.7;

      pixelList.push({
        i: (py * TEX_SIZE + px) * 4,
        x: nx,
        y: ny,
        z: nz,
        shade,
        spec,
        alpha,
      });
    }
  }

  return pixelList;
}

const css = (color: number) => "#" + color.toString(16).padStart(6, "0");

// draws the flat skin: colour, stripe band and number discs
function makeSkin(color: number, stripe: boolean, num: number) {
  const canvas = document.createElement("canvas");
  canvas.width = MAP_W;
  canvas.height = MAP_H;
  const ctx = canvas.getContext("2d")!;

  // base: white for stripes, the ball's colour for solids
  ctx.fillStyle = stripe ? "#f4f4ee" : css(color);
  ctx.fillRect(0, 0, MAP_W, MAP_H);

  // the stripe is a band around the middle of the ball
  if (stripe) {
    ctx.fillStyle = css(color);
    ctx.fillRect(0, MAP_H / 2 - 24, MAP_W, 48);
  }

  if (num > 0) {
    // number discs on the front and on the back (the edges are the back)
    for (const x of [0, MAP_W / 2, MAP_W]) {
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(x, MAP_H / 2, 17, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#111111";
      ctx.font = `bold ${num > 9 ? 17 : 24}px Arial`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(num), x, MAP_H / 2 + 1);
    }
  } else {
    // cue ball: small red dots, so you can see it roll
    ctx.fillStyle = "#c0392b";
    for (const x of [0, MAP_W / 4, MAP_W / 2, (MAP_W * 3) / 4, MAP_W]) {
      for (const y of [MAP_H * 0.25, MAP_H * 0.5, MAP_H * 0.75]) {
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  return ctx.getImageData(0, 0, MAP_W, MAP_H).data;
}

export class Ball {
  static readonly RADIUS_PX = 15;

  scene: Scene;
  container: Phaser.GameObjects.Container;
  body: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Arc;
  colorValue: number;
  isStripe: boolean;
  num: number;

  // where the server says the ball is
  targetX: number;
  targetY: number;

  private skin: Uint8ClampedArray;
  private ctx: CanvasRenderingContext2D;
  private image: ImageData;
  private texture: Phaser.Textures.CanvasTexture;
  private lastX: number;
  private lastY: number;

  // how the ball is turned: 3 x 3 numbers (it starts as "not turned")
  private m = [1, 0, 0, 0, 1, 0, 0, 0, 1];

  constructor(
    scene: Scene,
    x: number,
    y: number,
    color: number = 0xe74c3c,
    isStripe: boolean = false,
    num: number = 0,
  ) {
    this.scene = scene;
    this.colorValue = color;
    this.isStripe = isStripe;
    this.num = num;
    this.lastX = x;
    this.lastY = y;
    this.targetX = x;
    this.targetY = y;

    // every ball gets its own small canvas to draw itself on
    const key = `ball-${num}-${isStripe ? "stripe" : "solid"}-${color}`;
    if (scene.textures.exists(key)) scene.textures.remove(key);
    this.texture = scene.textures.createCanvas(key, TEX_SIZE, TEX_SIZE)!;
    this.ctx = this.texture.getContext();
    this.image = this.ctx.createImageData(TEX_SIZE, TEX_SIZE);
    this.skin = makeSkin(color, isStripe, num);

    // start turned in a random direction, like balls in a real rack
    const a = Math.random() * Math.PI * 2;
    const z = Math.random() * 2 - 1;
    const r = Math.sqrt(1 - z * z);
    this.turn(r * Math.cos(a), r * Math.sin(a), z, Math.random() * Math.PI * 2);
    this.draw();

    const size = (TEX_SIZE * Ball.RADIUS_PX) / TEX_R;

    this.shadow = this.scene.add.circle(2, 3, Ball.RADIUS_PX, 0x000000, 0.22);
    this.body = this.scene.add.image(0, 0, key).setDisplaySize(size, size);

    this.container = this.scene.add
      .container(x, y, [this.shadow, this.body])
      .setDepth(20);
  }

  get x() {
    return this.container.x;
  }

  get y() {
    return this.container.y;
  }

  // called when the server sends a new position
  setTarget(x: number, y: number) {
    this.targetX = x;
    this.targetY = y;
  }

  // call every frame: moves smoothly toward the server position
  smooth() {
    const dx = this.targetX - this.container.x;
    const dy = this.targetY - this.container.y;

    // big jump (cue ball reset): snap, don't roll
    if (Math.hypot(dx, dy) > 60) {
      this.container.setPosition(this.targetX, this.targetY);
      this.lastX = this.targetX;
      this.lastY = this.targetY;
      return;
    }

    this.container.setPosition(
      this.container.x + dx * 0.35,
      this.container.y + dy * 0.35,
    );
    this.updateRoll();
  }

  // turns the ball by however far it moved since the last frame
  updateRoll() {
    const dx = this.container.x - this.lastX;
    const dy = this.container.y - this.lastY;
    this.lastX = this.container.x;
    this.lastY = this.container.y;

    const d = Math.hypot(dx, dy);

    // not moving, or it was put somewhere by hand (like the cue ball): don't roll
    if (d < 0.05 || d > 60) return;

    // a rolling ball turns around the line sideways to where it is going
    this.turn(-dy / d, dx / d, 0, d / Ball.RADIUS_PX);
    this.fixTurn();
    this.draw();
  }

  // turns the ball by "angle" around the line (ax, ay, az)
  private turn(ax: number, ay: number, az: number, angle: number) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const m = this.m;

    for (let col = 0; col < 3; col++) {
      const vx = m[col];
      const vy = m[3 + col];
      const vz = m[6 + col];

      const dot = ax * vx + ay * vy + az * vz;
      const cx = ay * vz - az * vy;
      const cy = az * vx - ax * vz;
      const cz = ax * vy - ay * vx;

      m[col] = vx * c + cx * s + ax * dot * (1 - c);
      m[3 + col] = vy * c + cy * s + ay * dot * (1 - c);
      m[6 + col] = vz * c + cz * s + az * dot * (1 - c);
    }
  }

  // many small turns add up tiny errors, so tidy the numbers up each time
  private fixTurn() {
    const m = this.m;

    let l = Math.hypot(m[0], m[3], m[6]);
    m[0] /= l;
    m[3] /= l;
    m[6] /= l;

    const d = m[1] * m[0] + m[4] * m[3] + m[7] * m[6];
    m[1] -= d * m[0];
    m[4] -= d * m[3];
    m[7] -= d * m[6];
    l = Math.hypot(m[1], m[4], m[7]);
    m[1] /= l;
    m[4] /= l;
    m[7] /= l;

    m[2] = m[3] * m[7] - m[6] * m[4];
    m[5] = m[6] * m[1] - m[0] * m[7];
    m[8] = m[0] * m[4] - m[3] * m[1];
  }

  // draws the ball: for every pixel, find which spot of the skin faces us
  private draw() {
    const data = this.image.data;
    const skin = this.skin;
    const m = this.m;

    data.fill(0);

    for (const p of getPixels()) {
      // where on the ball's own surface is this pixel?
      const lx = m[0] * p.x + m[3] * p.y + m[6] * p.z;
      const ly = m[1] * p.x + m[4] * p.y + m[7] * p.z;
      const lz = m[2] * p.x + m[5] * p.y + m[8] * p.z;

      const u = Math.atan2(lx, lz) / (Math.PI * 2) + 0.5;
      const v = Math.asin(Math.max(-1, Math.min(1, ly))) / Math.PI + 0.5;

      const sx = Math.min(MAP_W - 1, Math.floor(u * MAP_W));
      const sy = Math.min(MAP_H - 1, Math.floor(v * MAP_H));
      const s = (sy * MAP_W + sx) * 4;

      // colour from the skin, then light and shine on top
      data[p.i] = Math.min(255, skin[s] * p.shade + p.spec * 255);
      data[p.i + 1] = Math.min(255, skin[s + 1] * p.shade + p.spec * 255);
      data[p.i + 2] = Math.min(255, skin[s + 2] * p.shade + p.spec * 255);
      data[p.i + 3] = p.alpha * 255;
    }

    this.ctx.putImageData(this.image, 0, 0);
    this.texture.refresh();
  }
}
