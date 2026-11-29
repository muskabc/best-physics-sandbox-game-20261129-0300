// render.js — draws the yard on a 2D canvas: sky and hills, the ground,
// every body with a material look (wood grain, brushed steel, tire tread),
// joints coloured by how hard they are working, particles, the goal flag,
// and the placement ghost. Pure drawing: it never changes the world.

import { boxCorners } from './physics.js';
import { GROUND_Y, WORLD_W } from './world.js';

export class Camera {
  constructor() {
    this.x = 0; this.y = 0; this.zoom = 0.62;
  }
  toWorld(sx, sy, cw, ch) {
    return [
      this.x + (sx - cw / 2) / this.zoom,
      this.y + (sy - ch / 2) / this.zoom,
    ];
  }
  toScreen(wx, wy, cw, ch) {
    return [
      cw / 2 + (wx - this.x) * this.zoom,
      ch / 2 + (wy - this.y) * this.zoom,
    ];
  }
}

const MAT = {
  wood:   { fill: '#c98d4e', edge: '#8a5a28', grain: 'rgba(120,72,20,0.35)' },
  steel:  { fill: '#9fb2c4', edge: '#5d7186', grain: 'rgba(255,255,255,0.25)' },
  rubber: { fill: '#e2492f', edge: '#9c2413', grain: 'rgba(255,255,255,0.35)' },
  gold:   { fill: '#f5c33c', edge: '#a87c10', grain: 'rgba(255,255,255,0.5)' },
  tire:   { fill: '#33393f', edge: '#14181c', grain: 'rgba(255,255,255,0.18)' },
  bomb:   { fill: '#2b2f36', edge: '#0e1013', grain: 'rgba(255,255,255,0.3)' },
  balloon:{ fill: '#57b6e8', edge: '#2b7fb8', grain: 'rgba(255,255,255,0.55)' },
  ground: { fill: '#7a5c38', edge: '#57401f', grain: 'rgba(0,0,0,0.18)' },
  ramp:   { fill: '#8b98a5', edge: '#5d6b78', grain: 'rgba(255,255,255,0.2)' },
  wall:   { fill: '#6e7f8f', edge: '#46525e', grain: 'rgba(255,255,255,0.15)' },
};

function drawBody(ctx, b) {
  const m = MAT[b.material] || MAT.wood;
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle);
  if (b.shape === 'circle') {
    ctx.beginPath();
    ctx.arc(0, 0, b.r, 0, Math.PI * 2);
    ctx.fillStyle = m.fill; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = m.edge; ctx.stroke();
    if (b.material === 'tire') {
      // tread blocks + hub, so spin reads clearly
      ctx.fillStyle = m.edge;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        ctx.save(); ctx.rotate(a);
        ctx.fillRect(b.r - 6, -3, 6, 6);
        ctx.restore();
      }
      ctx.beginPath(); ctx.arc(0, 0, b.r * 0.38, 0, Math.PI * 2);
      ctx.fillStyle = '#c7d2dc'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = m.edge; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = m.edge; ctx.fill();
      if (b.kind === 'motorwheel') {
        ctx.fillStyle = '#f5c33c';
        ctx.beginPath(); ctx.arc(0, 0, b.r * 0.2, 0, Math.PI * 2); ctx.fill();
      }
    } else if (b.material === 'bomb') {
      ctx.fillStyle = '#e8e2d4';
      ctx.fillRect(-3, -b.r - 5, 6, 7); // fuse cap
      ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -b.r - 5);
      ctx.quadraticCurveTo(6, -b.r - 12, 11, -b.r - 9); ctx.stroke();
      ctx.fillStyle = '#ffb03a';
      ctx.beginPath(); ctx.arc(11, -b.r - 9, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('!', 0, 1);
    } else if (b.material === 'balloon') {
      ctx.beginPath();
      ctx.ellipse(-b.r * 0.32, -b.r * 0.38, b.r * 0.3, b.r * 0.18, -0.6, 0, Math.PI * 2);
      ctx.fillStyle = m.grain; ctx.fill();
      ctx.fillStyle = m.edge;
      ctx.beginPath();
      ctx.moveTo(-4, b.r - 1); ctx.lineTo(4, b.r - 1); ctx.lineTo(0, b.r + 6);
      ctx.closePath(); ctx.fill();
    } else {
      // plain ball: a highlight arc so rotation is visible
      ctx.beginPath();
      ctx.arc(-b.r * 0.35, -b.r * 0.35, b.r * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = m.grain; ctx.fill();
      ctx.strokeStyle = m.edge; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(0, 0, b.r * 0.62, 0.4, 2.2); ctx.stroke();
    }
  } else {
    const w = b.w, h = b.h;
    ctx.fillStyle = m.fill;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.lineWidth = 2.5; ctx.strokeStyle = m.edge;
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    if (b.material === 'wood') {
      ctx.strokeStyle = m.grain; ctx.lineWidth = 1.4;
      const rows = Math.max(1, Math.floor(h / 12));
      for (let i = 1; i <= rows; i++) {
        const y = -h / 2 + (h / (rows + 1)) * i;
        ctx.beginPath(); ctx.moveTo(-w / 2 + 3, y);
        ctx.bezierCurveTo(-w / 6, y + 2, w / 6, y - 2, w / 2 - 3, y);
        ctx.stroke();
      }
      // corner nails
      ctx.fillStyle = m.edge;
      for (const [nx, ny] of [[-w / 2 + 6, -h / 2 + 6], [w / 2 - 6, -h / 2 + 6], [-w / 2 + 6, h / 2 - 6], [w / 2 - 6, h / 2 - 6]]) {
        ctx.beginPath(); ctx.arc(nx, ny, 1.8, 0, Math.PI * 2); ctx.fill();
      }
    } else if (b.material === 'steel') {
      ctx.fillStyle = m.grain;
      ctx.fillRect(-w / 2 + 3, -h / 2 + 3, w - 6, 3);
      ctx.fillStyle = m.edge;
      const n = Math.max(2, Math.floor(w / 26));
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + 10 + i * ((w - 20) / Math.max(1, n - 1));
        ctx.beginPath(); ctx.arc(x, 0, 2.6, 0, Math.PI * 2); ctx.fill();
      }
    } else if (b.material === 'ground') {
      ctx.fillStyle = '#8fae4e';
      ctx.fillRect(-w / 2, -h / 2, w, 9); // grass lip
      ctx.strokeStyle = m.grain; ctx.lineWidth = 2;
      for (let x = -w / 2 + 14; x < w / 2; x += 46) {
        ctx.beginPath(); ctx.moveTo(x, -h / 2 + 16); ctx.lineTo(x + 18, -h / 2 + 26); ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function strainColor(strain, kind) {
  // green = loafing, amber = working, red = about to snap
  const t = Math.min(1, strain / (kind === 'spring' ? 900 : 2600));
  const hue = 130 - t * 130;
  return `hsl(${hue}, 85%, 45%)`;
}

function drawJoint(ctx, j) {
  if (j.broken) return;
  const aw = anchorOf(j.a, j.ax, j.ay);
  const bw = j.b ? anchorOf(j.b, j.bx, j.by) : [j.bx, j.by];
  ctx.save();
  if (j.type === 'spring') {
    // zig-zag coil between the anchors
    const dx = bw[0] - aw[0], dy = bw[1] - aw[1];
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d, px = -uy, py = ux;
    const coils = 9, amp = 7;
    ctx.beginPath(); ctx.moveTo(aw[0], aw[1]);
    for (let i = 1; i < coils; i++) {
      const t = i / coils;
      const off = (i % 2 === 0 ? 1 : -1) * amp;
      ctx.lineTo(aw[0] + dx * t + px * off, aw[1] + dy * t + py * off);
    }
    ctx.lineTo(bw[0], bw[1]);
    ctx.strokeStyle = strainColor(j.strain, 'spring');
    ctx.lineWidth = 3; ctx.stroke();
  } else if (j.type === 'distance') {
    ctx.beginPath(); ctx.moveTo(aw[0], aw[1]); ctx.lineTo(bw[0], bw[1]);
    ctx.strokeStyle = j.rope ? '#b08d57' : strainColor(j.strain, 'rod');
    ctx.lineWidth = j.rope ? 3.5 : 4;
    if (j.rope) ctx.setLineDash([7, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    // pin / weld: a bolt at the shared anchor
    const [x, y] = aw;
    ctx.beginPath(); ctx.arc(x, y, j.type === 'weld' ? 7 : 5.5, 0, Math.PI * 2);
    ctx.fillStyle = j.type === 'weld' ? '#f0b429' : '#e8edf2'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#3a4552'; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2);
    ctx.fillStyle = '#3a4552'; ctx.fill();
  }
  ctx.restore();
}

function anchorOf(body, lx, ly) {
  if (!body) return [lx, ly];
  const c = Math.cos(body.angle), s = Math.sin(body.angle);
  return [body.x + lx * c - ly * s, body.y + lx * s + ly * c];
}

function drawBackdrop(ctx, cam, cw, ch, time) {
  const sky = ctx.createLinearGradient(0, 0, 0, ch);
  sky.addColorStop(0, '#a8d4f0');
  sky.addColorStop(0.55, '#d7ecfa');
  sky.addColorStop(1, '#f3e9cf');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, cw, ch);
  // sun
  ctx.fillStyle = 'rgba(255, 214, 90, 0.9)';
  ctx.beginPath(); ctx.arc(cw - 110, 84, 34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255, 214, 90, 0.25)';
  ctx.beginPath(); ctx.arc(cw - 110, 84, 52, 0, Math.PI * 2); ctx.fill();
  // drifting clouds (parallax against the camera)
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 7; i++) {
    const baseX = ((i * 431 + 120) % (WORLD_W + 600)) - 300;
    const cx = baseX - cam.x * 0.25 + ((time * 6 + i * 37) % 60);
    const cy = 60 + (i % 3) * 46;
    const [sx, sy] = cam.toScreen(cx, cy, cw, ch);
    const s = cam.zoom * (0.8 + (i % 3) * 0.22);
    ctx.beginPath();
    ctx.ellipse(sx, sy, 52 * s, 17 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(sx + 30 * s, sy + 4 * s, 38 * s, 13 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(sx - 32 * s, sy + 5 * s, 34 * s, 12 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // far hills
  ctx.fillStyle = '#b7d3a1';
  ctx.beginPath();
  ctx.moveTo(0, ch);
  for (let sx = 0; sx <= cw; sx += 24) {
    const wx = cam.x + (sx - cw / 2) / cam.zoom;
    const hy = GROUND_Y - 130 - Math.sin(wx * 0.004) * 42 - Math.sin(wx * 0.011) * 16;
    const [, sy] = cam.toScreen(wx, hy, cw, ch);
    ctx.lineTo(sx, sy);
  }
  ctx.lineTo(cw, ch); ctx.closePath(); ctx.fill();
}

function drawParticles(ctx, world) {
  for (const p of world.particles) {
    const t = 1 - p.life / p.ttl;
    if (p.kind === 'fire') ctx.fillStyle = `rgba(255, ${120 + Math.floor(110 * t)}, 40, ${t})`;
    else if (p.kind === 'smoke') ctx.fillStyle = `rgba(90, 90, 95, ${0.35 * t})`;
    else if (p.kind === 'confetti') ctx.fillStyle = `hsl(${(p.x * 7 + p.y * 3) % 360}, 90%, 55%)`;
    else if (p.kind === 'pop') ctx.fillStyle = `rgba(87, 182, 232, ${t})`;
    else ctx.fillStyle = `rgba(160, 135, 95, ${0.5 * t})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (p.kind === 'smoke' ? (1.6 - t * 0.6) : 1), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFlag(ctx, flag, time) {
  ctx.save();
  ctx.strokeStyle = '#46525e'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(flag.x, flag.y); ctx.lineTo(flag.x, flag.y - 130); ctx.stroke();
  const wave = Math.sin(time * 6) * 5;
  ctx.fillStyle = '#e2492f';
  ctx.beginPath();
  ctx.moveTo(flag.x, flag.y - 130);
  ctx.quadraticCurveTo(flag.x + 34, flag.y - 122 + wave, flag.x + 62, flag.y - 112 + wave);
  ctx.quadraticCurveTo(flag.x + 32, flag.y - 102 + wave, flag.x, flag.y - 96);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('GOAL', flag.x + 30, flag.y - 108 + wave);
  ctx.restore();
}

export function drawWorld(ctx, world, cam, cw, ch, view) {
  drawBackdrop(ctx, cam, cw, ch, world.phys.time);
  ctx.save();
  // world transform (+ screen shake)
  const shX = world.shake ? (Math.sin(world.phys.time * 91) * world.shake) : 0;
  const shY = world.shake ? (Math.cos(world.phys.time * 83) * world.shake) : 0;
  ctx.translate(cw / 2 + shX, ch / 2 + shY);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  // faint build grid over the yard
  ctx.strokeStyle = 'rgba(70, 110, 150, 0.10)';
  ctx.lineWidth = 1 / cam.zoom;
  ctx.beginPath();
  for (let gx = -200; gx <= WORLD_W + 200; gx += 100) { ctx.moveTo(gx, -200); ctx.lineTo(gx, GROUND_Y); }
  for (let gy = -200; gy <= GROUND_Y; gy += 100) { ctx.moveTo(-200, gy); ctx.lineTo(WORLD_W + 200, gy); }
  ctx.stroke();

  // goal zone tint (bin challenge)
  if (world.goal?.type === 'ballBin') {
    const z = world.goal.zone;
    ctx.fillStyle = 'rgba(87, 182, 232, 0.18)';
    ctx.fillRect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
    ctx.strokeStyle = 'rgba(43, 127, 184, 0.6)';
    ctx.setLineDash([8, 6]); ctx.lineWidth = 2;
    ctx.strokeRect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
    ctx.setLineDash([]);
  }
  if (world.goal?.type === 'carFlag') drawFlag(ctx, world.goal.flag, world.phys.time);

  // bodies: terrain first, then parts, then joints on top
  const bodies = world.phys.bodies;
  for (const b of bodies) if (b.static) drawBody(ctx, b);
  for (const b of bodies) if (!b.static) drawBody(ctx, b);
  for (const j of world.phys.joints) drawJoint(ctx, j);

  drawParticles(ctx, world);

  // placement ghost + joint-tool preview, supplied by input state
  if (view?.ghost) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    drawBody(ctx, view.ghost);
    ctx.restore();
  }
  if (view?.linkFrom) {
    ctx.strokeStyle = '#e2492f'; ctx.lineWidth = 3; ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(view.linkFrom[0], view.linkFrom[1]);
    ctx.lineTo(view.mouseWorld[0], view.mouseWorld[1]);
    ctx.stroke(); ctx.setLineDash([]);
  }
  if (view?.grabbed) {
    const b = view.grabbed;
    ctx.strokeStyle = 'rgba(226, 73, 47, 0.8)'; ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(view.mouseWorld[0], view.mouseWorld[1]);
    ctx.stroke();
  }
  ctx.restore();

  // challenge banner across the top of the playfield
  if (world.banner) {
    ctx.save();
    ctx.fillStyle = 'rgba(20, 60, 30, 0.88)';
    const bw = Math.min(560, cw - 40);
    ctx.beginPath();
    ctx.roundRect((cw - bw) / 2, 84, bw, 62, 14);
    ctx.fill();
    ctx.fillStyle = '#b8f5c8';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(world.banner.text, cw / 2, 116);
    ctx.restore();
  }
}
