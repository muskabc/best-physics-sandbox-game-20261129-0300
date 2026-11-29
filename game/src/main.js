// main.js — boots Tinkerfall Yard: builds the toolbar from the part and tool
// catalogues, runs the fixed-step loop, drains world events into sound, and
// handles the ?shot= and ?selftest= modes the screenshots and checks use.

import { World, GRAVITIES } from './world.js';
import { Camera, drawWorld } from './render.js';
import { Input, TOOLS } from './input.js';
import { PARTS } from './parts.js';
import { Sfx } from './audio.js';
import { stageShot, runSelftest } from './shots.js';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 1) || 1;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const sfx = new Sfx();

let world = new World(seed);
let cam = new Camera();
cam.x = 1200; cam.y = 400;
world.loadPreset('yard');

const input = new Input(canvas, world, cam, sfx);

// ---------- canvas sizing ----------
function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return [rect.width, rect.height];
}
let viewW = 960, viewH = 540;
window.addEventListener('resize', () => { [viewW, viewH] = resize(); });
[viewW, viewH] = resize();

// ---------- toolbar construction ----------
const $ = (id) => document.getElementById(id);
const partBtns = new Map();
const toolBtns = new Map();

function swatchColor(part) {
  return {
    wood: '#c98d4e', steel: '#9fb2c4', rubber: '#e2492f', tire: '#33393f',
    bomb: '#2b2f36', balloon: '#57b6e8',
  }[part.material] || '#c98d4e';
}

function buildToolbar() {
  const partsEl = $('parts');
  for (const p of PARTS) {
    const b = document.createElement('button');
    b.className = 'part-btn';
    b.title = p.hint;
    b.innerHTML = `<span class="swatch" style="background:${swatchColor(p)}"></span>${p.label}`;
    b.addEventListener('click', () => {
      input.partId = p.id;
      input.tool = 'spawn';
      sfx.click();
      refreshToolbar();
    });
    partsEl.appendChild(b);
    partBtns.set(p.id, b);
  }
  const toolsEl = $('tools');
  for (const t of TOOLS) {
    const b = document.createElement('button');
    b.className = 'tool-btn';
    b.title = t.hint;
    b.textContent = t.label;
    b.addEventListener('click', () => {
      input.tool = t.id;
      input.linkFirst = null;
      sfx.click();
      refreshToolbar();
    });
    toolsEl.appendChild(b);
    toolBtns.set(t.id, b);
  }
  const gravEl = $('gravity');
  for (const g of GRAVITIES) {
    const o = document.createElement('option');
    o.value = g.id; o.textContent = `Gravity: ${g.label}`;
    gravEl.appendChild(o);
  }
  gravEl.addEventListener('change', () => { world.setGravity(gravEl.value); refreshStats(); });
  $('wind').addEventListener('input', (e) => world.setWind(Number(e.target.value)));
  $('preset').addEventListener('change', (e) => {
    world.loadPreset(e.target.value);
    input.grabbed = null; input.linkFirst = null;
    refreshStats();
  });
  $('pause').addEventListener('click', togglePause);
  $('clear').addEventListener('click', () => { world.phys.clearDynamic(); refreshStats(); });
  $('boomall').addEventListener('click', () => {
    for (const b of [...world.phys.bodies]) if (b.kind === 'bomb') world.detonate(b);
  });
  $('sound').addEventListener('click', () => {
    sfx.setMuted(!sfx.muted);
    $('sound').textContent = sfx.muted ? 'Sound: off' : 'Sound: on';
  });
  $('speed').addEventListener('change', (e) => { timeScale = Number(e.target.value); });
  input.onChange = refreshToolbar;
}

let paused = false;
let timeScale = 1;
function togglePause() {
  paused = !paused;
  $('pause').textContent = paused ? '▶ Play' : '⏸ Pause';
}

function refreshToolbar() {
  for (const [id, b] of partBtns) b.classList.toggle('active', input.partId === id && input.tool === 'spawn');
  for (const [id, b] of toolBtns) b.classList.toggle('active', input.tool === id);
  const tool = TOOLS.find((t) => t.id === input.tool);
  const part = PARTS.find((p) => p.id === input.partId);
  $('hint').textContent = input.tool === 'spawn'
    ? `Build: click to place a ${part.label.toLowerCase()} — R rotates, wheel zooms, drag with Shift pans.`
    : `${tool.label}: ${tool.hint}.`;
  refreshStats();
}

function refreshStats() {
  const ch = world.challenge;
  $('goal').textContent = ch ? `${ch.title} — ${ch.goal}${ch.done ? ' ✓ done!' : ''}` : '';
  $('stats').textContent =
    `${world.bodyCount()} parts · ${world.phys.joints.filter((j) => !j.broken).length} joints · ` +
    `${world.stats.spawned} built · ${world.stats.booms} booms`;
  statusEl.textContent = ch ? `${ch.title}. ${ch.goal}` : 'Free build.';
}

// ---------- main loop ----------
const STEP = 1 / 60;
let last = performance.now();
let acc = 0;

function drainEvents() {
  for (const ev of world.events) {
    if (ev.type === 'thud') sfx.thud(ev.speed);
    else if (ev.type === 'boom') sfx.boom();
    else if (ev.type === 'pop') sfx.pop();
    else if (ev.type === 'snap') sfx.snap();
    else if (ev.type === 'win') { sfx.win(); refreshStats(); }
  }
  world.events.length = 0;
}

function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!paused) {
    acc += dt * timeScale;
    let steps = 0;
    while (acc >= STEP && steps < 4) {
      input.applyDrive();
      input.applyGrab(STEP);
      world.phys.step(STEP);
      world.update(STEP);
      acc -= STEP;
      steps++;
    }
    if (steps === 4) acc = 0; // drop backlog instead of spiralling
    drainEvents();
  }
  drawWorld(ctx, world, cam, viewW, viewH, input.viewState());
}

// ---------- modes ----------
function boot() {
  buildToolbar();
  const shot = params.get('shot');
  if (shot) {
    const staged = stageShot(shot, seed);
    world = staged.world;
    cam = staged.cam;
    input.world = world;
    input.cam = cam;
    if (shot === 'build') { input.tool = 'spawn'; input.partId = 'plank'; }
    const presetSel = $('preset');
    if ([...presetSel.options].some((o) => o.value === world.presetId)) presetSel.value = world.presetId;
    if (staged.view?.mouseWorld) input.mouseWorld = staged.view.mouseWorld;
    refreshToolbar();
    // one frozen frame: the staged scene exactly as the solver left it
    drawWorld(ctx, world, cam, viewW, viewH, staged.view || input.viewState());
    window.__shotReady = true;
    document.title = `Tinkerfall Yard — shot ${shot}`;
    return;
  }
  if (params.has('selftest')) {
    const result = runSelftest();
    window.__selftest = result;
    const pre = document.createElement('pre');
    pre.id = 'selftest';
    pre.textContent = result.checks.map((c) => `${c.pass ? 'PASS' : 'FAIL'} ${c.name} (${c.detail})`).join('\n');
    document.body.appendChild(pre);
    document.title = result.pass ? 'SELFTEST PASS' : 'SELFTEST FAIL';
    drawWorld(ctx, world, cam, viewW, viewH, null);
    return;
  }
  refreshToolbar();
  requestAnimationFrame(frame);
}

boot();
