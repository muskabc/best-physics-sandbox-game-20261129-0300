// parts.js — the build palette: every part the player can spawn, and small
// factory helpers that bolt parts together into towers, cars and bridges.
// A part is plain data here; world.js turns it into a physics body.

import { makeBody, makeJoint } from './physics.js';

// Sizes are in world pixels. `density` is per-area mass, so big parts feel
// heavy and small parts feel light. `label`/`hint` feed the toolbar buttons.
export const PARTS = [
  { id: 'crate',  label: 'Crate',      hint: 'Sturdy wooden box',        shape: 'box',    w: 46,  h: 46,  density: 0.010, material: 'wood',  rest: 0.08, fric: 0.7 },
  { id: 'plank',  label: 'Plank',      hint: 'Long wooden board',        shape: 'box',    w: 150, h: 16,  density: 0.008, material: 'wood',  rest: 0.05, fric: 0.6 },
  { id: 'beam',   label: 'Steel beam', hint: 'Heavy, barely bends',      shape: 'box',    w: 120, h: 20,  density: 0.030, material: 'steel', rest: 0.05, fric: 0.4 },
  { id: 'ball',   label: 'Ball',       hint: 'Bouncy rubber ball',       shape: 'circle', r: 20,         density: 0.006, material: 'rubber', rest: 0.72, fric: 0.5 },
  { id: 'wheel',  label: 'Wheel',      hint: 'Free-spinning wheel',      shape: 'circle', r: 24,         density: 0.012, material: 'tire',  rest: 0.15, fric: 0.9, kind: 'wheel' },
  { id: 'motor',  label: 'Motor wheel', hint: 'Drives with ← → keys',    shape: 'circle', r: 24,         density: 0.014, material: 'tire',  rest: 0.15, fric: 1.0, kind: 'motorwheel' },
  { id: 'bomb',   label: 'Bomb',       hint: 'Click it, or press F, to boom', shape: 'circle', r: 18,   density: 0.010, material: 'bomb',  rest: 0.2,  fric: 0.5, kind: 'bomb' },
  { id: 'balloon', label: 'Balloon',   hint: 'Floats up, pops on hard hits', shape: 'circle', r: 26,     density: 0.002, material: 'balloon', rest: 0.3, fric: 0.2, kind: 'balloon', linDamp: 0.06 },
];

export const partById = (id) => PARTS.find((p) => p.id === id) || PARTS[0];

export function spawnPart(phys, partId, x, y, angle = 0) {
  const p = partById(partId);
  const body = makeBody({
    shape: p.shape, w: p.w, h: p.h, r: p.r,
    x, y, angle,
    density: p.density,
    material: p.material,
    rest: p.rest, fric: p.fric,
    kind: p.kind || 'part',
    linDamp: p.linDamp ?? 0.01,
    data: { partId: p.id },
  });
  phys.add(body);
  return body;
}

// Local anchor of a world point on a body (for pinning where the player clicked).
export function localPoint(body, wx, wy) {
  const dx = wx - body.x, dy = wy - body.y;
  const c = Math.cos(-body.angle), s = Math.sin(-body.angle);
  return [dx * c - dy * s, dx * s + dy * c];
}

export function pinBodies(phys, a, b, wx, wy, opts = {}) {
  const [ax, ay] = localPoint(a, wx, wy);
  const [bx, by] = b ? localPoint(b, wx, wy) : [wx, wy];
  const j = makeJoint({
    type: opts.weld ? 'weld' : 'pin',
    a, b, ax, ay, bx, by,
    motor: opts.motor || 0,
    motorPower: opts.motorPower || 0,
  });
  if (opts.weld && b) j.data = { relAngle: b.angle - a.angle };
  phys.addJoint(j);
  return j;
}

export function linkBodies(phys, a, b, wax, way, wbx, wby, kind) {
  const [ax, ay] = localPoint(a, wax, way);
  const [bx, by] = b ? localPoint(b, wbx, wby) : [wbx, wby];
  const rest = Math.hypot(wbx - wax, wby - way);
  const j = makeJoint({
    type: kind === 'spring' ? 'spring' : 'distance',
    a, b, ax, ay, bx, by,
    rest,
    rope: kind === 'rope',
    stiff: 260, damp: 6,
  });
  phys.addJoint(j);
  return j;
}

// ---------- ready-made structures (presets, challenges, staged shots) ----------

// A stacked crate tower with a golden ball on top (the "crown" to knock off).
export function buildTower(phys, x, groundY, floors = 5) {
  const made = [];
  const cw = 46;
  for (let f = 0; f < floors; f++) {
    const y = groundY - cw / 2 - f * (cw + 1);
    const off = f % 2 === 0 ? 0 : cw / 2;
    made.push(spawnPart(phys, 'crate', x - cw / 2 + off, y));
    made.push(spawnPart(phys, 'crate', x + cw / 2 + off, y));
  }
  const crownY = groundY - floors * (cw + 1) - 22;
  const crown = spawnPart(phys, 'ball', x + cw / 2, crownY);
  crown.data.crown = true;
  crown.material = 'gold';
  made.push(crown);
  return { parts: made, crown };
}

// A little car: plank chassis, two wheels, the rear one powered.
export function buildCar(phys, x, groundY) {
  const chassis = spawnPart(phys, 'plank', x, groundY - 52);
  chassis.data.car = true;
  const rear = spawnPart(phys, 'motor', x - 52, groundY - 26);
  const front = spawnPart(phys, 'wheel', x + 52, groundY - 26);
  const j1 = pinBodies(phys, chassis, rear, x - 52, groundY - 26, { motor: 0, motorPower: 900 });
  j1.data = { drive: true };
  pinBodies(phys, chassis, front, x + 52, groundY - 26);
  const crate = spawnPart(phys, 'crate', x - 6, groundY - 92);
  crate.data.carPart = true;
  pinBodies(phys, chassis, crate, x - 6, groundY - 62, { weld: true });
  return { chassis, rear, front, crate };
}

// A rope-and-plank bridge over a gap: two anchored planks linked by ropes.
export function buildBridge(phys, leftX, rightX, deckY, groundLeft, groundRight) {
  const midX = (leftX + rightX) / 2;
  const p1 = spawnPart(phys, 'plank', (leftX + midX) / 2, deckY);
  const p2 = spawnPart(phys, 'plank', (midX + rightX) / 2, deckY);
  pinBodies(phys, p1, groundLeft, leftX, deckY);
  pinBodies(phys, p2, groundRight, rightX, deckY);
  pinBodies(phys, p1, p2, midX, deckY);
  linkBodies(phys, p1, groundLeft, (leftX + midX) / 2, deckY - 8, leftX - 60, deckY - 120, 'rope');
  linkBodies(phys, p2, groundRight, (midX + rightX) / 2, deckY - 8, rightX + 60, deckY - 120, 'rope');
  return { p1, p2 };
}

// A catapult: base, throwing arm on a pin, counterweight crate, ball in the cup.
export function buildCatapult(phys, x, groundY) {
  const base = spawnPart(phys, 'beam', x, groundY - 12);
  base.static = true; base.invMass = 0; base.invInertia = 0;
  const arm = spawnPart(phys, 'plank', x + 30, groundY - 70, -0.5);
  pinBodies(phys, base, arm, x + 30, groundY - 70);
  const weight = spawnPart(phys, 'crate', x - 28, groundY - 44);
  pinBodies(phys, arm, weight, x - 28, groundY - 44, { weld: true });
  const ball = spawnPart(phys, 'ball', x + 118, groundY - 104);
  ball.data.cupBall = true;
  return { base, arm, weight, ball };
}
