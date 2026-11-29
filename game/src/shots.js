// shots.js — deterministic scenes behind ?shot=flight|collapse|build|result
// (the frames in screenshots/) and the ?selftest=1 physics checks. Each shot
// builds a real scene with the game's own builders, then steps the real
// solver a fixed number of fixed-size steps, so the same seed always gives
// the same frame. Nothing here is faked: every pixel comes from the solver.

import { Physics, makeBody, makeJoint, blast } from './physics.js';
import { World, GROUND_Y } from './world.js';
import { Camera } from './render.js';
import { spawnPart, pinBodies } from './parts.js';

const STEP = 1 / 60;
function run(world, seconds) {
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    world.phys.step(STEP);
    world.update(STEP);
  }
  world.events.length = 0; // staged scenes make no sound
}

function framedCam(x, y, zoom) {
  const cam = new Camera();
  cam.x = x; cam.y = y; cam.zoom = zoom;
  return cam;
}

// The car, launched off the yard ramp, crate aboard, ball bouncing past.
function shotFlight(seed) {
  const world = new World(seed);
  world.loadPreset('yard');
  const car = world.phys.bodies.find((b) => b.data.car);
  // roll the car up the ramp: place it at the ramp lip with speed
  const dx = 1130 - car.x, dy = (GROUND_Y - 150) - car.y;
  for (const b of world.phys.bodies) {
    if (b.data.car || b.data.carPart || b.kind === 'wheel' || b.kind === 'motorwheel') {
      b.x += dx; b.y += dy;
    }
  }
  for (const b of world.phys.bodies) {
    if (b.data.car || b.data.carPart || b.kind === 'wheel' || b.kind === 'motorwheel') {
      b.vx = 660; b.vy = -350; b.av = 1.6;
    }
  }
  const ball = world.phys.bodies.find((b) => b.data.partId === 'ball');
  if (ball) { ball.vx = -180; ball.vy = -420; }
  spawnPart(world.phys, 'crate', 760, GROUND_Y - 320).vx = 120;
  spawnPart(world.phys, 'plank', 640, GROUND_Y - 420).av = 1.4;
  run(world, 0.55);
  return { world, cam: framedCam(1050, 360, 0.66), view: null };
}

// The tower, a breath after the bomb at its foot goes off.
function shotCollapse(seed) {
  const world = new World(seed);
  world.loadPreset('topple');
  const bomb = spawnPart(world.phys, 'bomb', 1600, GROUND_Y - 18);
  run(world, 0.4); // let the tower settle first
  world.detonate(bomb);
  run(world, 0.6);
  return { world, cam: framedCam(1500, 330, 0.68), view: null };
}

// Mid-build: a half-raised scaffold, the next plank hovering as a ghost,
// fresh parts still falling into place.
function shotBuild(seed) {
  const world = new World(seed);
  world.loadPreset('blank');
  // scaffold: two crate columns close enough for the deck plank to span
  for (let i = 0; i < 3; i++) {
    spawnPart(world.phys, 'crate', 1010, GROUND_Y - 24 - i * 47);
    spawnPart(world.phys, 'crate', 1150, GROUND_Y - 24 - i * 47);
  }
  const deck = spawnPart(world.phys, 'plank', 1080, GROUND_Y - 150);
  spawnPart(world.phys, 'crate', 1080, GROUND_Y - 182);
  const falling = spawnPart(world.phys, 'ball', 900, GROUND_Y - 380);
  falling.vx = 90;
  const wheel = spawnPart(world.phys, 'wheel', 1300, GROUND_Y - 300);
  wheel.av = 3;
  run(world, 0.3);
  const ghost = {
    shape: 'box', w: 150, h: 16,
    x: 1080, y: GROUND_Y - 262, angle: 0.06,
    material: 'wood', kind: 'part',
  };
  return {
    world,
    cam: framedCam(1080, 380, 0.78),
    view: { ghost, linkFrom: null, grabbed: null, mouseWorld: [1080, GROUND_Y - 262] },
  };
}

// The result: car across the bridge, parked at the flag, banner up.
function shotResult(seed) {
  const world = new World(seed);
  world.loadPreset('bridge');
  const car = world.goal.car;
  const dx = 1960 - car.x;
  for (const b of world.phys.bodies) {
    if (b.data.car || b.data.carPart || b.kind === 'wheel' || b.kind === 'motorwheel') {
      b.x += dx;
    }
  }
  run(world, 0.8);
  world.update(0.01); // let the win check fire the banner
  return { world, cam: framedCam(1650, 380, 0.66), view: null };
}

export function stageShot(name, seed = 1) {
  if (name === 'collapse') return shotCollapse(seed);
  if (name === 'build') return shotBuild(seed);
  if (name === 'result') return shotResult(seed);
  return shotFlight(seed);
}

// ---------- selftest: the solver checked against plain expectations ----------
function finite(b) {
  return Number.isFinite(b.x + b.y + b.vx + b.vy + b.angle + b.av);
}

export function runSelftest() {
  const checks = [];
  const add = (name, pass, detail) => checks.push({ name, pass: !!pass, detail });

  { // 1. a dropped ball settles on the ground, finite throughout
    const p = new Physics();
    p.add(makeBody({ shape: 'box', x: 0, y: 340, w: 800, h: 80, static: true }));
    const ball = p.add(makeBody({ shape: 'circle', x: 0, y: 0, r: 20, density: 0.006, rest: 0.4 }));
    for (let i = 0; i < 240; i++) p.step(STEP);
    add('ball settles on ground', finite(ball) && Math.abs(ball.y - 280) < 6 && Math.hypot(ball.vx, ball.vy) < 30,
      `y=${ball.y.toFixed(1)} speed=${Math.hypot(ball.vx, ball.vy).toFixed(1)}`);
  }

  { // 2. a five-crate stack stands still for three seconds
    const p = new Physics();
    p.add(makeBody({ shape: 'box', x: 0, y: 340, w: 800, h: 80, static: true }));
    const crates = [];
    for (let i = 0; i < 5; i++) {
      crates.push(p.add(makeBody({ shape: 'box', x: 0, y: 300 - 23 - i * 47, w: 46, h: 46, density: 0.01 })));
    }
    for (let i = 0; i < 180; i++) p.step(STEP);
    const drift = Math.max(...crates.map((c, i) => Math.hypot(c.x, c.y - (300 - 23 - i * 47))));
    add('crate stack stands', crates.every(finite) && drift < 24, `max drift=${drift.toFixed(1)}px`);
  }

  { // 3. a pinned plank swings but the pin never stretches
    const p = new Physics();
    const anchor = p.add(makeBody({ shape: 'box', x: 0, y: 0, w: 20, h: 20, static: true }));
    const plank = p.add(makeBody({ shape: 'box', x: 90, y: 30, w: 180, h: 16, density: 0.008, angle: 0.4 }));
    const joint = pinBodies(p, anchor, plank, 0, 0);
    let worst = 0;
    for (let i = 0; i < 180; i++) {
      p.step(STEP);
      // where the joint's own anchor on the plank sits in the world now
      const c = Math.cos(plank.angle), s = Math.sin(plank.angle);
      const ax = plank.x + joint.bx * c - joint.by * s;
      const ay = plank.y + joint.bx * s + joint.by * c;
      worst = Math.max(worst, Math.hypot(ax, ay));
    }
    add('pin joint holds', finite(plank) && worst < 8, `worst pin error=${worst.toFixed(1)}px`);
  }

  { // 4. a blast shoves a nearby crate hard
    const p = new Physics();
    p.add(makeBody({ shape: 'box', x: 0, y: 340, w: 800, h: 80, static: true }));
    const crate = p.add(makeBody({ shape: 'box', x: 60, y: 277, w: 46, h: 46, density: 0.01 }));
    for (let i = 0; i < 30; i++) p.step(STEP);
    blast(p, 0, 280, 340, 650);
    p.step(STEP);
    add('blast moves crate', finite(crate) && Math.hypot(crate.vx, crate.vy) > 120,
      `speed=${Math.hypot(crate.vx, crate.vy).toFixed(0)}`);
  }

  { // 5. zero gravity: a body keeps its velocity
    const p = new Physics();
    p.gravity = 0;
    const b = p.add(makeBody({ shape: 'circle', x: 0, y: 0, r: 15, density: 0.01, vx: 120, vy: -45, linDamp: 0 }));
    for (let i = 0; i < 120; i++) p.step(STEP);
    add('zero-g drift is straight', finite(b) && Math.abs(b.vx - 120) < 2 && Math.abs(b.vy + 45) < 2,
      `v=(${b.vx.toFixed(1)}, ${b.vy.toFixed(1)})`);
  }

  { // 6. a spring stretches, pulls back, and stays finite
    const p = new Physics();
    const anchor = p.add(makeBody({ shape: 'box', x: 0, y: 0, w: 16, h: 16, static: true }));
    const mass = p.add(makeBody({ shape: 'circle', x: 0, y: 220, r: 18, density: 0.01 }));
    p.addJoint(makeJoint({ type: 'spring', a: anchor, b: mass, rest: 120, stiff: 260, damp: 3 }));
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < 240; i++) {
      p.step(STEP);
      minY = Math.min(minY, mass.y); maxY = Math.max(maxY, mass.y);
    }
    add('spring oscillates', finite(mass) && maxY - minY > 30, `swing=${(maxY - minY).toFixed(0)}px`);
  }

  { // 7. a motor wheel spins up to speed
    const p = new Physics();
    const chassis = p.add(makeBody({ shape: 'box', x: 0, y: 0, w: 120, h: 18, static: true }));
    const wheel = p.add(makeBody({ shape: 'circle', x: 0, y: 40, r: 24, density: 0.012 }));
    const j = pinBodies(p, chassis, wheel, 0, 40, { motor: 12, motorPower: 900 });
    j.motor = 12;
    for (let i = 0; i < 120; i++) p.step(STEP);
    add('motor wheel spins up', finite(wheel) && wheel.av > 6, `spin=${wheel.av.toFixed(1)} rad/s`);
  }

  return { pass: checks.every((c) => c.pass), checks };
}
