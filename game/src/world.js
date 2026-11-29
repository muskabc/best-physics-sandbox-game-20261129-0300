// world.js — the yard itself: terrain, presets and challenges, gravity and
// wind settings, bombs and balloons, particles, and win detection.
// main.js owns the loop; this file owns what is in the scene.

import { Physics, makeBody, blast, wakeBody } from './physics.js';
import { spawnPart, buildTower, buildCar, buildBridge, buildCatapult } from './parts.js';

export const WORLD_W = 2400;
export const GROUND_Y = 620;      // top surface of the ground, world units
export const GRAVITIES = [
  { id: 'earth', label: 'Earth', g: 900 },
  { id: 'moon', label: 'Moon', g: 150 },
  { id: 'mars', label: 'Mars', g: 340 },
  { id: 'zero', label: 'Zero-G', g: 0 },
  { id: 'flip', label: 'Upside-down', g: -900 },
];

// Deterministic RNG so staged screenshot scenes repeat exactly.
export function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class World {
  constructor(seed = 1) {
    this.phys = new Physics();
    this.rng = mulberry32(seed);
    this.particles = [];
    this.shake = 0;
    this.gravityId = 'earth';
    this.wind = 0;
    this.challenge = null;       // {id, title, goal, done, startedAt, partsUsed}
    this.banner = null;          // {text, until}
    this.events = [];            // drained by main.js for sound: {type, ...}
    this.stats = { spawned: 0, booms: 0, popped: 0 };
    this.phys.onImpact = (speed, x, y) => {
      this.events.push({ type: 'thud', speed, x, y });
      if (speed > 260) this.burst(x, y, 5, 'dust');
    };
    this.phys.onJointBreak = (j) => {
      this.events.push({ type: 'snap', x: j.a.x, y: j.a.y });
    };
  }

  setGravity(id) {
    const g = GRAVITIES.find((v) => v.id === id) || GRAVITIES[0];
    this.gravityId = g.id;
    this.phys.gravity = g.g;
    for (const b of this.phys.bodies) wakeBody(b);
  }

  setWind(v) {
    this.wind = v;
    this.phys.wind = v;
    for (const b of this.phys.bodies) wakeBody(b);
  }

  // ---- terrain builders (static bodies the renderer also draws) ----
  groundSegment(x0, x1) {
    const w = x1 - x0;
    const g = makeBody({
      shape: 'box', x: x0 + w / 2, y: GROUND_Y + 40, w, h: 80,
      static: true, material: 'ground', fric: 0.9, rest: 0.05, kind: 'terrain',
    });
    this.phys.add(g);
    return g;
  }

  ramp(x, y, w, angle) {
    const r = makeBody({
      shape: 'box', x, y, w, h: 18, angle,
      static: true, material: 'ramp', fric: 0.7, rest: 0.05, kind: 'terrain',
    });
    this.phys.add(r);
    return r;
  }

  wall(x, y, w, h) {
    const wl = makeBody({
      shape: 'box', x, y, w, h,
      static: true, material: 'wall', fric: 0.6, rest: 0.1, kind: 'terrain',
    });
    this.phys.add(wl);
    return wl;
  }

  bin(x) {
    // an open-topped bin: floor + two side walls, goal zone for "Bin It"
    const floor = this.wall(x, GROUND_Y - 6, 130, 12);
    const left = this.wall(x - 65, GROUND_Y - 46, 12, 92);
    const right = this.wall(x + 65, GROUND_Y - 46, 12, 92);
    return { floor, left, right, zone: { x0: x - 59, x1: x + 59, y0: GROUND_Y - 92, y1: GROUND_Y - 12 } };
  }

  flag(x) {
    return { x, y: GROUND_Y, reached: false };
  }

  // ---- scene presets ----
  loadPreset(id) {
    this.phys = new Physics();
    this.phys.onImpact = (speed, x, y) => {
      this.events.push({ type: 'thud', speed, x, y });
      if (speed > 260) this.burst(x, y, 5, 'dust');
    };
    this.phys.onJointBreak = (j) => this.events.push({ type: 'snap', x: j.a.x, y: j.a.y });
    this.phys.gravity = (GRAVITIES.find((v) => v.id === this.gravityId) || GRAVITIES[0]).g;
    this.phys.wind = this.wind;
    this.particles = [];
    this.challenge = null;
    this.banner = null;
    this.goal = null;

    if (id === 'blank') {
      this.groundSegment(-400, WORLD_W + 400);
      this.challenge = { id: 'free', title: 'Free build', goal: 'Build anything. Break everything.', done: false };
    } else if (id === 'yard') {
      this.groundSegment(-400, WORLD_W + 400);
      buildTower(this.phys, 1700, GROUND_Y, 5);
      buildCar(this.phys, 420, GROUND_Y);
      this.ramp(980, GROUND_Y - 46, 320, -0.32);
      spawnPart(this.phys, 'ball', 1150, GROUND_Y - 240);
      spawnPart(this.phys, 'bomb', 1500, GROUND_Y - 20);
      spawnPart(this.phys, 'plank', 700, GROUND_Y - 10);
      spawnPart(this.phys, 'crate', 760, GROUND_Y - 24);
      this.challenge = { id: 'free', title: 'Free build', goal: 'Build anything. Break everything.', done: false };
    } else if (id === 'topple') {
      this.groundSegment(-400, WORLD_W + 400);
      const t = buildTower(this.phys, 1600, GROUND_Y, 6);
      buildCatapult(this.phys, 500, GROUND_Y);
      spawnPart(this.phys, 'bomb', 900, GROUND_Y - 20);
      spawnPart(this.phys, 'crate', 1050, GROUND_Y - 24);
      spawnPart(this.phys, 'crate', 1050, GROUND_Y - 72);
      this.goal = { type: 'crownDown', crown: t.crown, startY: t.crown.y };
      this.challenge = { id: 'topple', title: 'Challenge: Topple It', goal: 'Knock the golden crown ball off the tower.', done: false };
    } else if (id === 'bridge') {
      const left = this.groundSegment(-400, 900);
      const right = this.groundSegment(1500, WORLD_W + 400);
      // pit floor far below so fallen things rest somewhere visible
      this.wall(1200, GROUND_Y + 240, 700, 20);
      buildBridge(this.phys, 900, 1500, GROUND_Y - 6, left, right);
      const car = buildCar(this.phys, 480, GROUND_Y);
      this.goal = { type: 'carFlag', car: car.chassis, flag: this.flag(1900) };
      this.challenge = { id: 'bridge', title: 'Challenge: Bridge the Gap', goal: 'Drive the car (← →) across the bridge to the flag.', done: false };
    } else if (id === 'bin') {
      this.groundSegment(-400, WORLD_W + 400);
      const b = this.bin(1700);
      buildCatapult(this.phys, 420, GROUND_Y);
      this.ramp(1050, GROUND_Y - 40, 300, -0.28);
      const ball = spawnPart(this.phys, 'ball', 700, GROUND_Y - 300);
      ball.data.goalBall = true;
      this.goal = { type: 'ballBin', ball, zone: b.zone, hold: 0 };
      this.challenge = { id: 'bin', title: 'Challenge: Bin It', goal: 'Get the red ball into the bin and keep it there.', done: false };
    }
    this.presetId = id;
  }

  // ---- actions ----
  spawn(partId, x, y, angle = 0) {
    const b = spawnPart(this.phys, partId, x, y, angle);
    this.stats.spawned++;
    return b;
  }

  detonate(bomb) {
    if (!bomb || bomb.data.boomed) return;
    bomb.data.boomed = true;
    this.stats.booms++;
    blast(this.phys, bomb.x, bomb.y, 340, 650);
    this.shake = Math.min(16, this.shake + 11);
    this.burst(bomb.x, bomb.y, 42, 'fire');
    this.burst(bomb.x, bomb.y, 26, 'smoke');
    this.events.push({ type: 'boom', x: bomb.x, y: bomb.y });
    this.phys.remove(bomb);
  }

  popBalloon(b) {
    this.stats.popped++;
    this.burst(b.x, b.y, 14, 'pop');
    this.events.push({ type: 'pop', x: b.x, y: b.y });
    this.phys.remove(b);
  }

  burst(x, y, n, kind) {
    for (let i = 0; i < n; i++) {
      const a = this.rng() * Math.PI * 2;
      const sp = kind === 'fire' ? 60 + this.rng() * 320 : 20 + this.rng() * 120;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (kind === 'smoke' ? 40 : 0),
        life: 0, ttl: kind === 'smoke' ? 1.4 : 0.5 + this.rng() * 0.5,
        kind, size: kind === 'smoke' ? 10 + this.rng() * 16 : 2 + this.rng() * 4,
      });
    }
    if (this.particles.length > 500) this.particles.splice(0, this.particles.length - 500);
  }

  // ---- per-frame logic (called after physics steps) ----
  update(dt) {
    // particles
    for (const p of this.particles) {
      p.life += dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += (p.kind === 'smoke' ? -30 : 260) * dt;
      p.vx *= 0.985;
    }
    this.particles = this.particles.filter((p) => p.life < p.ttl);
    this.shake *= Math.pow(0.02, dt); // fast decay
    if (this.shake < 0.05) this.shake = 0;

    // balloons pop on hard impacts; bombs arm a short fuse when thrown hard
    for (const b of [...this.phys.bodies]) {
      if (b.kind === 'balloon' && b.contacts > 0) {
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > 520) this.popBalloon(b);
      }
    }

    // challenge win checks
    if (this.challenge && !this.challenge.done && this.goal) {
      const g = this.goal;
      let won = false;
      if (g.type === 'crownDown') {
        won = g.crown.y > g.startY + 150 || Math.abs(g.crown.x - 1600) > 260;
      } else if (g.type === 'carFlag') {
        won = g.car.x >= g.flag.x;
      } else if (g.type === 'ballBin') {
        const b = g.ball;
        const inside = b.x > g.zone.x0 && b.x < g.zone.x1 && b.y > g.zone.y0 && b.y < g.zone.y1;
        g.hold = inside ? g.hold + dt : 0;
        won = g.hold > 0.8;
      }
      if (won) {
        this.challenge.done = true;
        this.banner = { text: 'CHALLENGE COMPLETE!', until: this.phys.time + 4 };
        this.events.push({ type: 'win' });
        this.burst(1200, 260, 60, 'confetti');
      }
    }
    if (this.banner && this.phys.time > this.banner.until) this.banner = null;
  }

  bodyCount() {
    return this.phys.bodies.filter((b) => !b.static).length;
  }
}
