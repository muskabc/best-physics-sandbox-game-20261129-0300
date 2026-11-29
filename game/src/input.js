// input.js — mouse and keyboard: grab and throw bodies with a spring hand,
// spawn parts from the palette with a ghost preview, pin/rope/spring/weld
// two parts together, delete, detonate, drive motor wheels, pan and zoom.
// It writes into a plain `state` object that main.js and render.js read.

import { pointInBody, wakeBody, clamp } from './physics.js';
import { partById, pinBodies, linkBodies } from './parts.js';

export const TOOLS = [
  { id: 'grab', label: 'Grab', hint: 'Drag parts around, fling to throw' },
  { id: 'spawn', label: 'Build', hint: 'Click to place the chosen part (R rotates)' },
  { id: 'pin', label: 'Pin', hint: 'Click two parts to bolt them at a pivot' },
  { id: 'weld', label: 'Weld', hint: 'Click two parts to fuse them rigidly' },
  { id: 'rope', label: 'Rope', hint: 'Click two points to tie a rope' },
  { id: 'spring', label: 'Spring', hint: 'Click two points to fit a spring' },
  { id: 'rod', label: 'Rod', hint: 'Click two points to fit a rigid rod' },
  { id: 'delete', label: 'Delete', hint: 'Click a part to remove it' },
];

export class Input {
  constructor(canvas, world, cam, sfx) {
    this.canvas = canvas;
    this.world = world;
    this.cam = cam;
    this.sfx = sfx;
    this.tool = 'grab';
    this.partId = 'crate';
    this.spawnAngle = 0;
    this.mouse = [0, 0];        // screen px
    this.mouseWorld = [0, 0];   // world units
    this.grabbed = null;
    this.grabLocal = [0, 0];
    this.linkFirst = null;      // {body, x, y} for two-click joint tools
    this.panning = false;
    this.panStart = [0, 0];
    this.camStart = [0, 0];
    this.keys = new Set();
    this.driveDir = 0;          // -1 / 0 / 1 from arrow keys
    this.onChange = null;       // UI refresh callback
    this.bind();
  }

  bind() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.onDown(e));
    c.addEventListener('pointermove', (e) => this.onMove(e));
    c.addEventListener('pointerup', (e) => this.onUp(e));
    c.addEventListener('pointerleave', () => { this.grabbed = null; });
    c.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
  }

  syncMouse(e) {
    const rect = this.canvas.getBoundingClientRect();
    this.mouse = [e.clientX - rect.left, e.clientY - rect.top];
    this.mouseWorld = this.cam.toWorld(this.mouse[0], this.mouse[1], rect.width, rect.height);
  }

  pickBody(wx, wy) {
    const bodies = this.world.phys.bodies;
    for (let i = bodies.length - 1; i >= 0; i--) {
      const b = bodies[i];
      if (pointInBody(wx, wy, b)) return b;
    }
    return null;
  }

  onDown(e) {
    this.sfx.ensure();
    this.syncMouse(e);
    const [wx, wy] = this.mouseWorld;
    if (e.button === 1 || e.button === 2 || e.shiftKey) {
      this.panning = true;
      this.panStart = [...this.mouse];
      this.camStart = [this.cam.x, this.cam.y];
      return;
    }
    const world = this.world;
    if (this.tool === 'grab') {
      const b = this.pickBody(wx, wy);
      if (b && !b.static) {
        this.grabbed = b;
        wakeBody(b);
        const dx = wx - b.x, dy = wy - b.y;
        const c = Math.cos(-b.angle), s = Math.sin(-b.angle);
        this.grabLocal = [dx * c - dy * s, dx * s + dy * c];
        if (b.kind === 'bomb' && e.detail === 2) world.detonate(b);
      }
    } else if (this.tool === 'spawn') {
      const b = world.spawn(this.partId, wx, wy, this.spawnAngle);
      this.sfx.place();
      this.changed();
      return b;
    } else if (this.tool === 'delete') {
      const b = this.pickBody(wx, wy);
      if (b && !b.static) {
        if (b.kind === 'bomb') world.detonate(b);
        else world.phys.remove(b);
        this.sfx.click();
        this.changed();
      }
    } else {
      // two-click joint tools: pin, weld, rope, spring, rod
      const b = this.pickBody(wx, wy);
      if (!this.linkFirst) {
        if (b) this.linkFirst = { body: b, x: wx, y: wy };
      } else {
        const first = this.linkFirst;
        this.linkFirst = null;
        if (b && b !== first.body) {
          if (this.tool === 'pin' || this.tool === 'weld') {
            pinBodies(world.phys, first.body, b, wx, wy, { weld: this.tool === 'weld' });
          } else {
            linkBodies(world.phys, first.body, b, first.x, first.y, wx, wy, this.tool);
          }
          this.sfx.place();
          this.changed();
        }
      }
    }
  }

  onMove(e) {
    this.syncMouse(e);
    if (this.panning) {
      const dx = (this.mouse[0] - this.panStart[0]) / this.cam.zoom;
      const dy = (this.mouse[1] - this.panStart[1]) / this.cam.zoom;
      this.cam.x = this.camStart[0] - dx;
      this.cam.y = this.camStart[1] - dy;
    }
  }

  onUp() {
    this.grabbed = null;
    this.panning = false;
  }

  onWheel(e) {
    e.preventDefault();
    this.syncMouse(e);
    const rect = this.canvas.getBoundingClientRect();
    const before = this.cam.toWorld(this.mouse[0], this.mouse[1], rect.width, rect.height);
    this.cam.zoom = clamp(this.cam.zoom * (e.deltaY < 0 ? 1.12 : 0.89), 0.25, 2.2);
    const after = this.cam.toWorld(this.mouse[0], this.mouse[1], rect.width, rect.height);
    this.cam.x += before[0] - after[0];
    this.cam.y += before[1] - after[1];
  }

  onKey(e, down) {
    const k = e.key.toLowerCase();
    if (down) this.keys.add(k); else this.keys.delete(k);
    this.driveDir = (this.keys.has('arrowright') || this.keys.has('d') ? 1 : 0) -
      (this.keys.has('arrowleft') || this.keys.has('a') ? 1 : 0);
    if (!down) return;
    const world = this.world;
    if (k === 'r') this.spawnAngle += Math.PI / 12;
    else if (k === 'f') {
      // detonate the bomb nearest the cursor
      let best = null, bd = Infinity;
      for (const b of world.phys.bodies) {
        if (b.kind !== 'bomb') continue;
        const d = (b.x - this.mouseWorld[0]) ** 2 + (b.y - this.mouseWorld[1]) ** 2;
        if (d < bd) { bd = d; best = b; }
      }
      if (best) world.detonate(best);
    } else if (k === 'c') { world.phys.clearDynamic(); this.changed(); }
    else if (k >= '1' && k <= '8') {
      const t = TOOLS[Number(k) - 1];
      if (t) { this.tool = t.id; this.linkFirst = null; this.changed(); }
    }
  }

  // Spring hand: pull the grabbed body toward the cursor. Called per step.
  applyGrab(dt) {
    if (!this.grabbed) return;
    const b = this.grabbed;
    if (!this.world.phys.bodies.includes(b)) { this.grabbed = null; return; }
    wakeBody(b);
    const c = Math.cos(b.angle), s = Math.sin(b.angle);
    const gx = b.x + this.grabLocal[0] * c - this.grabLocal[1] * s;
    const gy = b.y + this.grabLocal[0] * s + this.grabLocal[1] * c;
    const stiff = 26, damp = 3.2;
    const fx = (this.mouseWorld[0] - gx) * stiff * b.mass - b.vx * damp * b.mass;
    const fy = (this.mouseWorld[1] - gy) * stiff * b.mass - b.vy * damp * b.mass;
    b.vx += (fx * b.invMass) * dt;
    b.vy += (fy * b.invMass) * dt;
    b.av *= 0.92;
  }

  // Drive every motor-wheel joint from the arrow keys.
  applyDrive() {
    for (const j of this.world.phys.joints) {
      if (j.data?.drive) j.motor = this.driveDir * 14;
    }
  }

  ghostBody() {
    if (this.tool !== 'spawn') return null;
    const p = partById(this.partId);
    return {
      shape: p.shape, w: p.w, h: p.h, r: p.r,
      x: this.mouseWorld[0], y: this.mouseWorld[1],
      angle: this.spawnAngle,
      material: p.material, kind: p.kind || 'part',
    };
  }

  viewState() {
    return {
      ghost: this.ghostBody(),
      linkFrom: this.linkFirst ? [this.linkFirst.x, this.linkFirst.y] : null,
      grabbed: this.grabbed,
      mouseWorld: this.mouseWorld,
    };
  }

  changed() { if (this.onChange) this.onChange(); }
}
