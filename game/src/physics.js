// physics.js — Tinkerfall Yard's own 2D rigid-body engine, written for this game.
// Bodies are circles or oriented boxes. The solver is sequential impulses with
// Baumgarte position correction, Coulomb friction, restitution, and simple
// sleeping so stacks settle instead of buzzing. Joints: pin, distance (rod or
// rope), spring (force), weld (pin + angle lock), and a motor that drives a
// pin joint's relative spin (a powered wheel). No library, no network.

// ---------- small vector helpers ----------
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const len2 = (x, y) => x * x + y * y;
export function rot(x, y, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}
export function cross(ax, ay, bx, by) { return ax * by - ay * bx; }

// ---------- bodies ----------
let nextId = 1;
export function makeBody(opts) {
  const shape = opts.shape || 'box';
  const density = opts.density ?? 1;
  let mass = 0, inertia = 0;
  if (shape === 'circle') {
    const r = opts.r;
    mass = density * Math.PI * r * r;
    inertia = 0.5 * mass * r * r;
  } else {
    const w = opts.w, h = opts.h;
    mass = density * w * h;
    inertia = (mass * (w * w + h * h)) / 12;
  }
  const isStatic = !!opts.static;
  if (isStatic) { mass = 0; inertia = 0; }
  return {
    id: nextId++,
    shape,
    x: opts.x || 0, y: opts.y || 0,
    vx: opts.vx || 0, vy: opts.vy || 0,
    angle: opts.angle || 0, av: opts.av || 0,
    w: opts.w || 0, h: opts.h || 0, r: opts.r || 0,
    mass, inertia,
    invMass: mass > 0 ? 1 / mass : 0,
    invInertia: inertia > 0 ? 1 / inertia : 0,
    rest: opts.rest ?? 0.1,          // restitution (bounciness)
    fric: opts.fric ?? 0.6,          // friction coefficient
    linDamp: opts.linDamp ?? 0.01,
    angDamp: opts.angDamp ?? 0.02,
    static: isStatic,
    sleeping: false, sleepTimer: 0,
    material: opts.material || 'wood',
    kind: opts.kind || 'part',       // part | bomb | balloon | wheel | goal...
    data: opts.data || {},
    fx: 0, fy: 0, torque: 0,         // accumulated force this step
    contacts: 0,
    bornAt: 0,
  };
}

export function bodyAABB(b) {
  if (b.shape === 'circle') return [b.x - b.r, b.y - b.r, b.x + b.r, b.y + b.r];
  const hw = b.w / 2, hh = b.h / 2;
  const c = Math.abs(Math.cos(b.angle)), s = Math.abs(Math.sin(b.angle));
  const ex = hw * c + hh * s, ey = hw * s + hh * c;
  return [b.x - ex, b.y - ey, b.x + ex, b.y + ey];
}

export function boxCorners(b) {
  const hw = b.w / 2, hh = b.h / 2;
  const pts = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  return pts.map(([px, py]) => {
    const [rx, ry] = rot(px, py, b.angle);
    return [b.x + rx, b.y + ry];
  });
}

export function pointInBox(px, py, b) {
  const [lx, ly] = rot(px - b.x, py - b.y, -b.angle);
  return Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2;
}

export function pointInBody(px, py, b) {
  if (b.shape === 'circle') return len2(px - b.x, py - b.y) <= b.r * b.r;
  return pointInBox(px, py, b);
}

function wake(b) {
  if (b.sleeping) { b.sleeping = false; b.sleepTimer = 0; }
}
export function wakeBody(b) { wake(b); }

// velocity of a point on a body (world space)
function pointVel(b, px, py) {
  const rx = px - b.x, ry = py - b.y;
  return [b.vx - b.av * ry, b.vy + b.av * rx];
}

function applyImpulse(b, ix, iy, px, py) {
  if (b.invMass === 0) return;
  wake(b);
  b.vx += ix * b.invMass;
  b.vy += iy * b.invMass;
  b.av += b.invInertia * cross(px - b.x, py - b.y, ix, iy);
}

// ---------- narrowphase: each returns contacts [{x,y,nx,ny,depth}] ----------
// Normal points from A toward B.
function collideCircleCircle(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const rr = a.r + b.r;
  const d2 = len2(dx, dy);
  if (d2 >= rr * rr) return null;
  const d = Math.sqrt(d2) || 0.0001;
  const nx = dx / d, ny = dy / d;
  return [{ x: a.x + nx * a.r, y: a.y + ny * a.r, nx, ny, depth: rr - d }];
}

function collideCircleBox(circle, box, flip) {
  // closest point on box (in box local space) to circle centre
  const [lx, ly] = rot(circle.x - box.x, circle.y - box.y, -box.angle);
  const hw = box.w / 2, hh = box.h / 2;
  const cx = clamp(lx, -hw, hw), cy = clamp(ly, -hh, hh);
  let nx, ny, depth, px, py;
  if (cx === lx && cy === ly) {
    // centre inside the box: push out along the shallowest local axis
    const dxl = hw - Math.abs(lx), dyl = hh - Math.abs(ly);
    let lnx = 0, lny = 0;
    if (dxl < dyl) { lnx = lx >= 0 ? 1 : -1; depth = dxl + circle.r; }
    else { lny = ly >= 0 ? 1 : -1; depth = dyl + circle.r; }
    [nx, ny] = rot(lnx, lny, box.angle);
    [px, py] = rot(cx, cy, box.angle);
    px += box.x; py += box.y;
  } else {
    const [wx, wy] = rot(cx, cy, box.angle);
    px = box.x + wx; py = box.y + wy;
    const dx = circle.x - px, dy = circle.y - py;
    const d2 = len2(dx, dy);
    if (d2 >= circle.r * circle.r) return null;
    const d = Math.sqrt(d2) || 0.0001;
    nx = dx / d; ny = dy / d;
    depth = circle.r - d;
  }
  // nx,ny point from box toward circle. Caller wants A->B.
  if (flip) { nx = -nx; ny = -ny; }
  return [{ x: px, y: py, nx, ny, depth }];
}

function collideBoxBox(a, b) {
  const axes = [];
  for (const body of [a, b]) {
    const c = Math.cos(body.angle), s = Math.sin(body.angle);
    axes.push([c, s], [-s, c]);
  }
  let bestDepth = Infinity, bestNx = 0, bestNy = 0;
  const dx = b.x - a.x, dy = b.y - a.y;
  for (const [ax, ay] of axes) {
    const proj = (body) => {
      const hw = body.w / 2, hh = body.h / 2;
      const c = Math.cos(body.angle), s = Math.sin(body.angle);
      return hw * Math.abs(ax * c + ay * s) + hh * Math.abs(-ax * s + ay * c);
    };
    const dist = dx * ax + dy * ay;
    const overlap = proj(a) + proj(b) - Math.abs(dist);
    if (overlap <= 0) return null;
    if (overlap < bestDepth) {
      bestDepth = overlap;
      const sign = dist >= 0 ? 1 : -1;
      bestNx = ax * sign; bestNy = ay * sign;
    }
  }
  // contact points: corners of each box inside the other
  const contacts = [];
  for (const [px, py] of boxCorners(a)) {
    if (pointInBox(px, py, b)) contacts.push({ x: px, y: py, nx: bestNx, ny: bestNy, depth: bestDepth });
  }
  for (const [px, py] of boxCorners(b)) {
    if (pointInBox(px, py, a)) contacts.push({ x: px, y: py, nx: bestNx, ny: bestNy, depth: bestDepth });
  }
  if (contacts.length === 0) {
    // edge-on-edge with no corner inside: use the midpoint of the centres
    contacts.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, nx: bestNx, ny: bestNy, depth: bestDepth });
  }
  // keep at most 2, preferring the pair farthest apart for stable stacks
  if (contacts.length > 2) {
    let bi = 0, bj = 1, bd = -1;
    for (let i = 0; i < contacts.length; i++) {
      for (let j = i + 1; j < contacts.length; j++) {
        const d = len2(contacts[i].x - contacts[j].x, contacts[i].y - contacts[j].y);
        if (d > bd) { bd = d; bi = i; bj = j; }
      }
    }
    return [contacts[bi], contacts[bj]];
  }
  return contacts;
}

export function collide(a, b) {
  if (a.shape === 'circle' && b.shape === 'circle') return collideCircleCircle(a, b);
  if (a.shape === 'circle' && b.shape === 'box') return collideCircleBox(a, b, true);
  if (a.shape === 'box' && b.shape === 'circle') return collideCircleBox(b, a, false);
  return collideBoxBox(a, b);
}

// ---------- joints ----------
export function makeJoint(opts) {
  return {
    id: nextId++,
    type: opts.type,               // pin | distance | spring | weld
    a: opts.a, b: opts.b,          // bodies (b may be null = world anchor)
    ax: opts.ax ?? 0, ay: opts.ay ?? 0,   // anchor on A, local space
    bx: opts.bx ?? 0, by: opts.by ?? 0,   // anchor on B, local space (or world point)
    rest: opts.rest ?? 0,          // rest length for distance/spring
    rope: !!opts.rope,             // distance joint only pulls when stretched
    stiff: opts.stiff ?? 120,      // spring stiffness
    damp: opts.damp ?? 4,          // spring damping
    motor: opts.motor ?? 0,        // target relative angular velocity (rad/s), 0 = off
    motorPower: opts.motorPower ?? 0,
    strain: 0,                     // last solved load, for drawing force colour
    broken: false,
    breakForce: opts.breakForce ?? Infinity,
  };
}

function anchorWorld(body, lx, ly) {
  if (!body) return [lx, ly];
  const [rx, ry] = rot(lx, ly, body.angle);
  return [body.x + rx, body.y + ry];
}

// ---------- the world step ----------
export class Physics {
  constructor() {
    this.bodies = [];
    this.joints = [];
    this.gravity = 900;            // px/s^2, +y is down
    this.wind = 0;                 // px/s^2 sideways push
    this.time = 0;
    this.onImpact = null;          // (speed, x, y) => void, for sound/particles
    this.onJointBreak = null;
  }

  add(body) { body.bornAt = this.time; this.bodies.push(body); return body; }
  addJoint(j) { this.joints.push(j); return j; }
  remove(body) {
    this.bodies = this.bodies.filter((b) => b !== body);
    this.joints = this.joints.filter((j) => j.a !== body && j.b !== body);
  }
  clearDynamic() {
    this.bodies = this.bodies.filter((b) => b.static);
    this.joints = this.joints.filter((j) => j.a.static && (!j.b || j.b.static));
  }

  step(dt) {
    this.time += dt;
    const bodies = this.bodies;

    // 1. forces: gravity, wind, balloons, springs, motors
    for (const b of bodies) {
      b.fx = 0; b.fy = 0; b.torque = 0; b.contacts = 0;
      if (b.invMass === 0 || b.sleeping) continue;
      b.fy += this.gravity * b.mass;
      b.fx += this.wind * b.mass * 0.35;
      if (b.kind === 'balloon') b.fy -= this.gravity * b.mass * 1.9; // net lift
    }
    for (const j of this.joints) {
      if (j.broken || j.type !== 'spring') continue;
      const [pax, pay] = anchorWorld(j.a, j.ax, j.ay);
      const [pbx, pby] = anchorWorld(j.b, j.bx, j.by);
      const dx = pbx - pax, dy = pby - pay;
      const d = Math.sqrt(len2(dx, dy)) || 0.0001;
      const ux = dx / d, uy = dy / d;
      const [vax, vay] = pointVel(j.a, pax, pay);
      const [vbx, vby] = j.b ? pointVel(j.b, pbx, pby) : [0, 0];
      const rel = (vbx - vax) * ux + (vby - vay) * uy;
      const f = j.stiff * (d - j.rest) + j.damp * rel;
      j.strain = Math.abs(f);
      j.a.fx += f * ux; j.a.fy += f * uy;
      if (j.b) { j.b.fx -= f * ux; j.b.fy -= f * uy; }
    }

    // 2. integrate velocities
    for (const b of bodies) {
      if (b.invMass === 0 || b.sleeping) continue;
      b.vx += b.fx * b.invMass * dt;
      b.vy += b.fy * b.invMass * dt;
      b.av += b.torque * b.invInertia * dt;
      const ld = Math.max(0, 1 - b.linDamp * dt * 10);
      const ad = Math.max(0, 1 - b.angDamp * dt * 10);
      b.vx *= ld; b.vy *= ld; b.av *= ad;
    }

    // motors: drive a pin joint's wheel toward a target spin
    for (const j of this.joints) {
      if (j.broken || !j.motor || !j.b) continue;
      const rel = j.b.av - j.a.av;
      const err = j.motor - rel;
      const imp = clamp(err * j.motorPower, -j.motorPower, j.motorPower) * dt;
      if (j.b.invInertia > 0) { wake(j.b); j.b.av += imp * j.b.invInertia * 60; }
      if (j.a.invInertia > 0) { wake(j.a); j.a.av -= imp * j.a.invInertia * 60; }
    }

    // 3. broadphase + narrowphase
    const contacts = [];
    const boxes = bodies.map(bodyAABB);
    for (let i = 0; i < bodies.length; i++) {
      for (let k = i + 1; k < bodies.length; k++) {
        const A = bodies[i], B = bodies[k];
        if (A.invMass === 0 && B.invMass === 0) continue;
        const ba = boxes[i], bb = boxes[k];
        if (ba[2] < bb[0] || bb[2] < ba[0] || ba[3] < bb[1] || bb[3] < ba[1]) continue;
        const cs = collide(A, B);
        if (!cs) continue;
        for (const c of cs) contacts.push({ a: A, b: B, ...c, jn: 0, jt: 0 });
      }
    }

    // wake sleeping bodies hit hard enough
    for (const c of contacts) {
      const [vax, vay] = pointVel(c.a, c.x, c.y);
      const [vbx, vby] = pointVel(c.b, c.x, c.y);
      const vn = (vbx - vax) * c.nx + (vby - vay) * c.ny;
      if (vn < -60) { wake(c.a); wake(c.b); }
      c.vn0 = vn;
      c.rest = Math.max(c.a.rest, c.b.rest);
      c.mu = Math.sqrt(c.a.fric * c.b.fric);
    }

    // 4. velocity solve: contacts + constraint joints, a few passes
    const ITER = 12;
    for (let it = 0; it < ITER; it++) {
      for (const c of contacts) this.solveContact(c, dt);
      for (const j of this.joints) {
        if (j.broken) continue;
        if (j.type === 'pin' || j.type === 'weld') this.solvePin(j);
        else if (j.type === 'distance') this.solveDistance(j);
      }
    }

    // impact events (sound + dust) from the closing speed we recorded
    if (this.onImpact) {
      for (const c of contacts) {
        if (c.vn0 < -140) this.onImpact(-c.vn0, c.x, c.y);
      }
    }

    // 5. integrate positions
    for (const b of bodies) {
      if (b.invMass === 0 || b.sleeping) continue;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.angle += b.av * dt;
    }

    // 6. position correction: push apart along contact normals, split by mass.
    // Once per pair (a box pair reports two corners with one shared depth, and
    // correcting twice would pop the pair apart and destabilise stacks).
    const corrected = new Set();
    for (const c of contacts) {
      c.a.contacts++; c.b.contacts++;
      const key = c.a.id < c.b.id ? `${c.a.id}:${c.b.id}` : `${c.b.id}:${c.a.id}`;
      if (corrected.has(key)) continue;
      corrected.add(key);
      const totalInv = c.a.invMass + c.b.invMass;
      if (totalInv === 0) continue;
      const corr = Math.max(c.depth - 0.5, 0) * 0.5;
      const ca = corr * (c.a.invMass / totalInv);
      const cb = corr * (c.b.invMass / totalInv);
      c.a.x -= c.nx * ca; c.a.y -= c.ny * ca;
      c.b.x += c.nx * cb; c.b.y += c.ny * cb;
    }
    // joint position pass keeps pins tight
    for (const j of this.joints) {
      if (j.broken) continue;
      if (j.type === 'pin' || j.type === 'weld') this.pinPosition(j);
      else if (j.type === 'distance') this.distancePosition(j);
      if (j.strain > j.breakForce) {
        j.broken = true;
        if (this.onJointBreak) this.onJointBreak(j);
      }
    }

    // 7. sleep bookkeeping
    for (const b of bodies) {
      if (b.invMass === 0 || b.sleeping) continue;
      const speed2 = len2(b.vx, b.vy);
      if (speed2 < 36 && Math.abs(b.av) < 0.08 && b.contacts > 0) {
        b.sleepTimer += dt;
        if (b.sleepTimer > 0.45) {
          b.sleeping = true; b.vx = 0; b.vy = 0; b.av = 0;
        }
      } else b.sleepTimer = 0;
    }
  }

  solveContact(c, dt) {
    const { a, b } = c;
    const [vax, vay] = pointVel(a, c.x, c.y);
    const [vbx, vby] = pointVel(b, c.x, c.y);
    const rvx = vbx - vax, rvy = vby - vay;
    const vn = rvx * c.nx + rvy * c.ny;
    const rax = c.x - a.x, ray = c.y - a.y;
    const rbx = c.x - b.x, rby = c.y - b.y;
    const rnA = cross(rax, ray, c.nx, c.ny);
    const rnB = cross(rbx, rby, c.nx, c.ny);
    const kn = a.invMass + b.invMass + a.invInertia * rnA * rnA + b.invInertia * rnB * rnB;
    if (kn === 0) return;
    // restitution only on real hits; Baumgarte bias keeps stacks firm by
    // asking for a separating velocity proportional to the penetration
    const bounce = c.vn0 < -40 ? -c.rest * c.vn0 : 0;
    const bias = Math.min(220, (Math.max(c.depth - 0.4, 0) * 0.22) / dt);
    const target = Math.max(bounce, bias);
    let lambda = -(vn - target) / kn;
    const old = c.jn;
    c.jn = Math.max(0, old + lambda);
    lambda = c.jn - old;
    applyImpulse(a, -lambda * c.nx, -lambda * c.ny, c.x, c.y);
    applyImpulse(b, lambda * c.nx, lambda * c.ny, c.x, c.y);

    // friction
    const [wax, way] = pointVel(a, c.x, c.y);
    const [wbx, wby] = pointVel(b, c.x, c.y);
    const tx = -c.ny, ty = c.nx;
    const vt = (wbx - wax) * tx + (wby - way) * ty;
    const rtA = cross(rax, ray, tx, ty);
    const rtB = cross(rbx, rby, tx, ty);
    const kt = a.invMass + b.invMass + a.invInertia * rtA * rtA + b.invInertia * rtB * rtB;
    if (kt === 0) return;
    let lt = -vt / kt;
    const maxF = c.mu * c.jn;
    const oldT = c.jt;
    c.jt = clamp(oldT + lt, -maxF, maxF);
    lt = c.jt - oldT;
    applyImpulse(a, -lt * tx, -lt * ty, c.x, c.y);
    applyImpulse(b, lt * tx, lt * ty, c.x, c.y);
  }

  solvePin(j) {
    const [pax, pay] = anchorWorld(j.a, j.ax, j.ay);
    const [pbx, pby] = anchorWorld(j.b, j.bx, j.by);
    // solve along both axes with two 1D constraints
    let load = 0;
    for (const [nx, ny] of [[1, 0], [0, 1]]) {
      const [vax, vay] = pointVel(j.a, pax, pay);
      const [vbx, vby] = j.b ? pointVel(j.b, pbx, pby) : [0, 0];
      const vn = (vbx - vax) * nx + (vby - vay) * ny;
      const rax = pax - j.a.x, ray = pay - j.a.y;
      const rbx = j.b ? pbx - j.b.x : 0, rby = j.b ? pby - j.b.y : 0;
      const rnA = cross(rax, ray, nx, ny);
      const rnB = j.b ? cross(rbx, rby, nx, ny) : 0;
      const k = j.a.invMass + (j.b ? j.b.invMass : 0) +
        j.a.invInertia * rnA * rnA + (j.b ? j.b.invInertia * rnB * rnB : 0);
      if (k === 0) continue;
      const lambda = -vn / k;
      load += Math.abs(lambda);
      applyImpulse(j.a, -lambda * nx, -lambda * ny, pax, pay);
      if (j.b) applyImpulse(j.b, lambda * nx, lambda * ny, pbx, pby);
    }
    if (j.type === 'weld') {
      // lock relative angle too
      const rel = (j.b ? j.b.av : 0) - j.a.av;
      const k = j.a.invInertia + (j.b ? j.b.invInertia : 0);
      if (k > 0) {
        const lambda = -rel / k;
        j.a.av -= lambda * j.a.invInertia;
        if (j.b) j.b.av += lambda * j.b.invInertia;
        load += Math.abs(lambda) * 0.01;
      }
    }
    j.strain = load;
  }

  pinPosition(j) {
    const [pax, pay] = anchorWorld(j.a, j.ax, j.ay);
    const [pbx, pby] = anchorWorld(j.b, j.bx, j.by);
    const dx = pbx - pax, dy = pby - pay;
    const totalInv = j.a.invMass + (j.b ? j.b.invMass : 0);
    if (totalInv === 0) return;
    const sa = (j.a.invMass / totalInv) * 0.5;
    const sb = j.b ? (j.b.invMass / totalInv) * 0.5 : 0;
    j.a.x += dx * sa; j.a.y += dy * sa;
    if (j.b) { j.b.x -= dx * sb; j.b.y -= dy * sb; }
    if (j.type === 'weld' && j.b) {
      let da = j.b.angle - j.a.angle - (j.data?.relAngle ?? 0);
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const totI = j.a.invInertia + j.b.invInertia;
      if (totI > 0) {
        j.a.angle += da * (j.a.invInertia / totI) * 0.5;
        j.b.angle -= da * (j.b.invInertia / totI) * 0.5;
      }
    }
  }

  solveDistance(j) {
    const [pax, pay] = anchorWorld(j.a, j.ax, j.ay);
    const [pbx, pby] = anchorWorld(j.b, j.bx, j.by);
    const dx = pbx - pax, dy = pby - pay;
    const d = Math.sqrt(len2(dx, dy)) || 0.0001;
    if (j.rope && d <= j.rest) { j.strain = 0; return; }
    const nx = dx / d, ny = dy / d;
    const [vax, vay] = pointVel(j.a, pax, pay);
    const [vbx, vby] = j.b ? pointVel(j.b, pbx, pby) : [0, 0];
    const vn = (vbx - vax) * nx + (vby - vay) * ny;
    const rax = pax - j.a.x, ray = pay - j.a.y;
    const rbx = j.b ? pbx - j.b.x : 0, rby = j.b ? pby - j.b.y : 0;
    const rnA = cross(rax, ray, nx, ny);
    const rnB = j.b ? cross(rbx, rby, nx, ny) : 0;
    const k = j.a.invMass + (j.b ? j.b.invMass : 0) +
      j.a.invInertia * rnA * rnA + (j.b ? j.b.invInertia * rnB * rnB : 0);
    if (k === 0) return;
    const lambda = -vn / k;
    j.strain = Math.abs(lambda);
    applyImpulse(j.a, -lambda * nx, -lambda * ny, pax, pay);
    if (j.b) applyImpulse(j.b, lambda * nx, lambda * ny, pbx, pby);
  }

  distancePosition(j) {
    const [pax, pay] = anchorWorld(j.a, j.ax, j.ay);
    const [pbx, pby] = anchorWorld(j.b, j.bx, j.by);
    const dx = pbx - pax, dy = pby - pay;
    const d = Math.sqrt(len2(dx, dy)) || 0.0001;
    if (j.rope && d <= j.rest) return;
    const err = d - j.rest;
    const nx = dx / d, ny = dy / d;
    const totalInv = j.a.invMass + (j.b ? j.b.invMass : 0);
    if (totalInv === 0) return;
    const sa = (j.a.invMass / totalInv) * err * 0.5;
    const sb = j.b ? (j.b.invMass / totalInv) * err * 0.5 : 0;
    j.a.x += nx * sa; j.a.y += ny * sa;
    if (j.b) { j.b.x -= nx * sb; j.b.y -= ny * sb; }
  }
}

// Radial blast: shove every dynamic body away from (x, y), falloff with range.
export function blast(phys, x, y, radius, power) {
  for (const b of phys.bodies) {
    if (b.invMass === 0) continue;
    const dx = b.x - x, dy = b.y - y;
    const d = Math.sqrt(len2(dx, dy)) || 1;
    if (d > radius) continue;
    const fall = 1 - d / radius;
    const ix = (dx / d) * power * fall * b.mass;
    const iy = (dy / d - 0.35) * power * fall * b.mass; // a little upward bias
    applyImpulse(b, ix, iy, b.x, b.y - (b.h || b.r || 0) * 0.3);
    // deterministic spin kick (hash of the body id) so staged scenes repeat exactly
    b.av += (((b.id * 2654435761) % 1000) / 1000 - 0.5) * 2 * fall;
  }
}
