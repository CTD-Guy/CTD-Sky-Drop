import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const PASS = 'CRITCREW';
const VIP_KEY = 'ctdJukeboxVip';
const VOL_KEY = 'ctdJukeboxVol';
const ICON_PLAY = '<path fill="currentColor" d="M8 5v14l11-7z"/>';
const ICON_PAUSE = '<path fill="currentColor" d="M6 5h4v14H6zm8 0h4v14h-4z"/>';

const $ = (id) => document.getElementById(id);
const player = $('player');
const bootMsg = $('bootMsg');
const canvas = $('view');

const api = {
  ready: false,
  phase: 'idle',
  animT: 0,
  playing: false,
  current: null,
  select: (code) => choose(state.tracks.find((t) => t.code === code), true),
  preset: (name, instant) => goPreset(name, !!instant),
};
window.__jukebox = api;

const state = {
  tracks: [],
  current: null,
  queue: [],
  playing: false,
  shuffle: false,
  repeat: 'off',
  pendingLetter: null,
  letterTimer: 0,
  seeking: false,
  shuffleBag: [],
  token: 0,
  onPlatter: null,
  carried: null,
};

let renderer, scene, camera, controls, clock;
let juke, platter, tonearm, carousel, hand, clawL, clawR, hub, shoulder;
let glowMap, glowMat, glowLights = [];
let buttons = [], cards = [], pickables = [], records = [], slots = [], slotAngle = [];
let camAnim = null;
let userOrbed = false;
let presetLock = 0;
let spin = 0;
let tone = { lift: 1, swing: 0, liftT: 1, swingT: 0 };
let analyser = null;
let audioCtx = null;
let anim = null;
const PICKUP = new THREE.Vector3(-0.18, 1.36, 0.08);
const PLATTER = new THREE.Vector3(0.16, 1.32, 0.1);
const CAROUSEL_R = 0.12;

function ease(t) {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 2 * x * x : 1 - ((-2 * x + 2) ** 2) / 2;
}
function lerp(a, b, t) { return a + (b - a) * t; }
function fmt(sec) {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
function duration() {
  if (player.duration && isFinite(player.duration)) return player.duration;
  if (state.current && state.current.duration) return state.current.duration;
  return 0;
}

function unlocked() {
  try { return localStorage.getItem(VIP_KEY) === '1'; } catch (e) { return false; }
}
function previewing() {
  return new URLSearchParams(location.search).get('preview') === '1';
}
function showGate() {
  document.documentElement.classList.add('force-gate');
  $('cabinet') && $('cabinet').setAttribute('inert', '');
  const backOk = unlocked() || previewing() || document.documentElement.classList.contains('vip-open');
  $('gateBack').hidden = !backOk;
  $('gateMsg').textContent = '';
  $('passInput').value = '';
  setTimeout(() => $('passInput').focus(), 30);
}
function hideGate() {
  document.documentElement.classList.remove('force-gate');
  document.documentElement.classList.add('vip-open');
}
if (document.documentElement.classList.contains('vip-open')) hideGate();
$('lockBtn').addEventListener('click', showGate);
$('gateBack').addEventListener('click', hideGate);
$('gateForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const val = $('passInput').value.trim().toUpperCase();
  if (val === PASS) {
    try { localStorage.setItem(VIP_KEY, '1'); } catch (err) {}
    hideGate();
  } else {
    $('gateMsg').textContent = 'Members only — try again.';
    $('gateForm').classList.remove('shake');
    void $('gateForm').offsetWidth;
    $('gateForm').classList.add('shake');
  }
});

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
function star(ctx, x, y, r) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    ctx.lineTo(0, -r);
    ctx.lineTo(r * 0.28, -r * 0.28);
    ctx.rotate(Math.PI / 2);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
function wrap(ctx, text, max, size) {
  ctx.font = size;
  const words = text.split(' ');
  const lines = [];
  let line = '';
  words.forEach((w) => {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > max && line) { lines.push(line); line = w; }
    else line = test;
  });
  if (line) lines.push(line);
  return lines;
}

function makeMaterials(env) {
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd5d8dc, metalness: 1, roughness: 0.22, envMap: env, envMapIntensity: 1.15 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd4b06a, metalness: 1, roughness: 0.28, envMap: env, envMapIntensity: 1.05 });
  const black = new THREE.MeshPhysicalMaterial({ color: 0x070707, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.18, envMap: env, envMapIntensity: 0.7 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xf7fbff, metalness: 0.04, roughness: 0.02, transmission: 0, thickness: 0,
    transparent: true, opacity: 0.14, ior: 1.45, envMap: env, envMapIntensity: 1.15,
    clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide, depthWrite: false,
  });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.72, metalness: 0.15 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf0b429, roughness: 0.35, metalness: 0.15, emissive: 0x5a3a08, emissiveIntensity: 0.15 });
  return { chrome, gold, black, glass, rubber, yellow, env };
}

function diamondTex() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#16161c';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#6a6a78';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(0, h / 2); g.lineTo(w / 2, 0); g.lineTo(w, h / 2); g.lineTo(w / 2, h); g.closePath();
    g.stroke();
    g.strokeStyle = '#1a1a1e';
    g.lineWidth = 2;
    g.stroke();
  });
}

function grooveTex() {
  return canvasTex(512, 512, (g, s) => {
    g.fillStyle = '#0a0a0a';
    g.fillRect(0, 0, s, s);
    const c = s / 2;
    for (let r = 36; r < 248; r += 2) {
      g.strokeStyle = (r / 2) % 2 === 0 ? '#1c1c1c' : '#050505';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(c, c, r, 0, Math.PI * 2);
      g.stroke();
    }
    g.strokeStyle = 'rgba(255,255,255,.22)';
    g.lineWidth = 10;
    g.beginPath();
    g.arc(c, c, 180, -0.5, 0.35);
    g.stroke();
  });
}

function labelTex(track, i) {
  const pals = [
    ['#9d141c', '#f6e2b8', '#fff8ea'],
    ['#0c3d8c', '#f2d15a', '#fff6d4'],
    ['#145c32', '#f3e6c4', '#fffaf0'],
    ['#a15c08', '#1a1208', '#f6d48a'],
    ['#4a1468', '#f7d5ea', '#fff'],
    ['#8a1a3a', '#f7e27a', '#2a140c'],
    ['#0e4f5a', '#f3d7a4', '#042428'],
    ['#b45309', '#fff1c9', '#3a1408'],
  ];
  const pal = pals[i % pals.length];
  return canvasTex(512, 512, (g, s) => {
    g.fillStyle = pal[0];
    g.beginPath();
    g.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = pal[1];
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.4, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = pal[2];
    g.font = '700 42px Oswald, sans-serif';
    g.textAlign = 'center';
    g.fillText(track.code, s / 2, s * 0.34);
    g.fillStyle = pal[0];
    g.font = '700 22px "Libre Baskerville", Georgia, serif';
    const lines = wrap(g, track.title, s * 0.62, g.font).slice(0, 3);
    lines.forEach((ln, n) => g.fillText(ln, s / 2, s * 0.48 + n * 26));
    g.font = '600 15px Oswald, sans-serif';
    g.fillStyle = pal[2];
    const brand = wrap(g, 'CTD RECORDS • #CTDAlbum', s * 0.7, g.font);
    brand.forEach((ln, n) => g.fillText(ln, s / 2, s * 0.74 + n * 18));
    g.fillStyle = '#111';
    g.beginPath();
    g.arc(s / 2, s / 2, 18, 0, Math.PI * 2);
    g.fill();
  });
}

function cardTex(track) {
  return canvasTex(512, 220, (g, w, h) => {
    g.fillStyle = '#f4e2c0';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#c4161c';
    g.fillRect(0, 0, 92, h);
    g.fillStyle = '#fff6ea';
    g.font = '700 54px Oswald, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(track.code, 46, h / 2);
    g.fillStyle = '#2a140c';
    g.textAlign = 'left';
    g.font = '600 36px Oswald, sans-serif';
    const lines = wrap(g, track.title, w - 120, g.font).slice(0, 2);
    lines.forEach((ln, n) => g.fillText(ln, 108, h / 2 - (lines.length - 1) * 18 + n * 40));
  });
}

function buildRecord(track, i, mats, grooves) {
  const group = new THREE.Group();
  group.name = 'record-' + track.code;
  group.userData = { index: i, code: track.code, home: i };
  const vinyl = new THREE.Mesh(new THREE.CircleGeometry(0.086, 48), new THREE.MeshStandardMaterial({
    map: grooves, roughness: 0.42, metalness: 0.35, envMap: mats.env, envMapIntensity: 0.8, side: THREE.DoubleSide,
  }));
  const edge = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.086, 0.0032, 32, 1, true), mats.rubber);
  edge.rotation.x = Math.PI / 2;
  const adapter = new THREE.Mesh(new THREE.RingGeometry(0.014, 0.03, 32), mats.yellow);
  adapter.position.z = 0.0012;
  const label = new THREE.Mesh(new THREE.CircleGeometry(0.034, 32), new THREE.MeshBasicMaterial({ map: labelTex(track, i) }));
  label.position.z = 0.0018;
  group.add(vinyl, edge, adapter, label);
  return group;
}

function curvedSheet(width, p0, p1, p2, segs) {
  const pos = [], uv = [], idx = [];
  const x0 = -width / 2, x1 = width / 2;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const u = 1 - t;
    const y = u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y;
    const z = u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z;
    pos.push(x0, y, z, x1, y, z);
    uv.push(0, t, 1, t);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function profilePoint(t) {
  const p0 = { y: 1.145, z: 0.34 };
  const p1 = { y: 1.72, z: 0.22 };
  const p2 = { y: 1.56, z: -0.18 };
  const u = 1 - t;
  return {
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    z: u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z,
  };
}

function buildCabinet(mats) {
  const g = new THREE.Group();
  const W = 0.82;
  const D = 0.52;
  const quilt = diamondTex();
  quilt.wrapS = quilt.wrapT = THREE.RepeatWrapping;
  quilt.repeat.set(5, 7);
  const quiltBump = quilt.clone();
  quiltBump.colorSpace = THREE.NoColorSpace;
  const quiltMat = mats.black.clone();
  quiltMat.map = quilt;
  quiltMat.bumpMap = quiltBump;
  quiltMat.bumpScale = 0.012;
  quiltMat.metalness = 0.15;
  quiltMat.roughness = 0.78;
  quiltMat.clearcoat = 0.15;

  const shell = mats.black;
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(W, 1.64, 0.04), shell);
  backWall.position.set(0, 0.82, -0.24);
  const sideWallL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.64, 0.5), shell);
  sideWallL.position.set(-W / 2 + 0.02, 0.82, 0);
  const sideWallR = sideWallL.clone();
  sideWallR.position.x = W / 2 - 0.02;
  const innerBack = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.8, 0.02), shell);
  innerBack.position.set(0, 0.46, 0.12);
  g.add(backWall, sideWallL, sideWallR, innerBack);

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, 0.035, D + 0.04), mats.chrome);
  plinth.position.y = 0.018;
  g.add(plinth);

  const sideGeo = new THREE.BoxGeometry(0.02, 0.62, 0.02);
  [-1, 1].forEach((s) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.028, 1.62, 0.028), mats.chrome);
    rail.position.set(s * (W / 2 - 0.01), 0.82, D / 2 - 0.01);
    g.add(rail);
    const quiltPanel = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.58, 0.46), quiltMat);
    quiltPanel.position.set(s * (W / 2 + 0.012), 1.28, 0.02);
    g.add(quiltPanel);
  });

  const coin = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.09, 0.07), mats.chrome);
  coin.position.set(W / 2 + 0.002, 0.78, 0.08);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.16, 0.12), mats.black.clone());
  door.material.color = new THREE.Color(0x101014);
  door.position.set(W / 2 + 0.004, 0.42, 0.05);
  g.add(coin, door);

  const glowTex = canvasTex(64, 512, (ctx, w, h) => {
    const grd = ctx.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0.0, '#ff2d4a');
    grd.addColorStop(0.22, '#ffb020');
    grd.addColorStop(0.4, '#ffe14a');
    grd.addColorStop(0.58, '#3ee6a0');
    grd.addColorStop(0.78, '#ff5a3c');
    grd.addColorStop(1.0, '#ff2a78');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);
  });
  glowTex.wrapT = THREE.RepeatWrapping;
  glowMap = glowTex;
  glowMat = new THREE.MeshBasicMaterial({ map: glowTex, toneMapped: false });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.8), glowMat);
  glow.position.set(0, 0.46, 0.2);
  g.add(glow);

  const slatGeo = new THREE.BoxGeometry(0.66, 0.0045, 0.01);
  const slats = new THREE.InstancedMesh(slatGeo, mats.gold, 46);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 46; i++) {
    dummy.position.set(0, 0.1 + i * 0.0162, 0.25);
    dummy.updateMatrix();
    slats.setMatrixAt(i, dummy.matrix);
  }
  g.add(slats);
  [-0.36, 0.36].forEach((x) => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.78, 0.02), mats.chrome);
    bar.position.set(x, 0.46, 0.258);
    g.add(bar);
  });

  const ringSpots = [
    [-0.18, 0.66, 0.048], [0.12, 0.58, 0.034], [-0.05, 0.5, 0.026],
    [0.2, 0.42, 0.04], [-0.22, 0.32, 0.055], [0.02, 0.28, 0.03],
    [-0.1, 0.16, 0.062], [0.18, 0.14, 0.038], [-0.02, 0.4, 0.022],
  ];
  ringSpots.forEach(([x, y, r]) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.007, 12, 28), mats.chrome);
    ring.position.set(x, y, 0.285);
    g.add(ring);
  });

  [[0.22, 0xff3358], [0.42, 0xffc24a], [0.64, 0x3ee6a0]].forEach(([y, color]) => {
    const L = new THREE.PointLight(color, 4.5, 1.4, 2);
    L.position.set(0, y, 0.12);
    g.add(L);
    glowLights.push(L);
  });

  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.2, 0.03), mats.black);
  badge.position.set(0, 0.98, 0.255);
  g.add(badge);
  const frame = canvasTex(1024, 256, (ctx, w, h) => {
    ctx.fillStyle = '#070707';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e7c98a';
    ctx.lineWidth = 10;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.fillStyle = '#f0d48a';
    star(ctx, 120, h / 2, 36);
    star(ctx, w - 120, h / 2, 36);
    ctx.font = '500 72px "Alfa Slab One", Impact, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('C T D    A L B U M', w / 2, h / 2 + 4);
  });
  const badgeFace = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.175), new THREE.MeshBasicMaterial({ map: frame }));
  badgeFace.position.set(0, 0.98, 0.272);
  g.add(badgeFace);

  const glassGeo = curvedSheet(0.74, { y: 1.15, z: 0.36 }, { y: 1.74, z: 0.2 }, { y: 1.55, z: -0.16 }, 28);
  const glass = new THREE.Mesh(glassGeo, mats.glass);
  g.add(glass);

  const frameMat = mats.chrome;
  const curveL = new THREE.CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map((t) => {
    const p = profilePoint(t);
    return new THREE.Vector3(-0.37, p.y, p.z);
  }));
  const curveR = new THREE.CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map((t) => {
    const p = profilePoint(t);
    return new THREE.Vector3(0.37, p.y, p.z);
  }));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curveL, 32, 0.012, 8, false), frameMat));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curveR, 32, 0.012, 8, false), frameMat));
  const lip = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.02, 0.02), frameMat);
  lip.position.set(0, 1.15, 0.36);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.04, 0.42), mats.black);
  cap.position.set(0, 1.6, -0.02);
  g.add(lip, cap);

  [-1, 1].forEach((s) => {
    const side = new THREE.Shape();
    side.moveTo(0.22, 1.08);
    side.lineTo(-0.2, 1.08);
    for (let i = 8; i >= 0; i--) {
      const p = profilePoint(i / 8);
      side.lineTo(p.z, p.y);
    }
    const sideMesh = new THREE.Mesh(new THREE.ShapeGeometry(side), quiltMat);
    sideMesh.position.x = s * 0.4;
    sideMesh.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    g.add(sideMesh);
  });

  const marqueeMap = canvasTex(1280, 180, (ctx, w, h) => {
    const grd = ctx.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#ffd98a');
    grd.addColorStop(1, '#c47a22');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#7a1020';
    star(ctx, 70, h / 2, 28);
    star(ctx, w - 70, h / 2, 28);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 36px Oswald, sans-serif';
    ctx.fillText('HI-FIDELITY', 280, h / 2);
    ctx.font = '400 78px "Alfa Slab One", Impact, serif';
    ctx.fillText('CTD', w / 2, h / 2 + 2);
    ctx.font = '600 36px Oswald, sans-serif';
    ctx.fillText('SELECTIONS', w - 280, h / 2);
  });
  const marquee = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.1), new THREE.MeshBasicMaterial({ map: marqueeMap, toneMapped: false }));
  marquee.position.set(0, 1.55, 0.12);
  marquee.rotation.x = -0.35;
  g.add(marquee);
  const marqueeLight = new THREE.PointLight(0xffb050, 6, 1.6, 2);
  marqueeLight.position.set(0, 1.48, 0.0);
  g.add(marqueeLight);

  const perf = canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#000';
    for (let y = 8; y < h; y += 14) {
      for (let x = 8; x < w; x += 14) {
        ctx.beginPath();
        ctx.arc(x, y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  perf.colorSpace = THREE.NoColorSpace;
  perf.wrapS = perf.wrapT = THREE.RepeatWrapping;
  perf.repeat.set(8, 4);
  const perfMat = new THREE.MeshStandardMaterial({
    color: 0xd7b25e, metalness: 0.85, roughness: 0.4, alphaMap: perf, transparent: true,
    side: THREE.DoubleSide, envMap: mats.env, depthWrite: false,
  });
  const perfGeo = curvedSheet(0.7, { y: 1.2, z: 0.05 }, { y: 1.58, z: -0.02 }, { y: 1.5, z: -0.2 }, 16);
  g.add(new THREE.Mesh(perfGeo, perfMat));
  const backGlow = new THREE.PointLight(0xff5a2a, 18, 2.2, 2);
  backGlow.position.set(0, 1.4, -0.16);
  g.add(backGlow);

  const wing = (text, x, rot) => {
    const map = canvasTex(512, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#efe6d4';
      ctx.font = '700 72px Oswald, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, h / 2);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.07), new THREE.MeshBasicMaterial({ map, transparent: true }));
    m.position.set(x, 1.28, 0.2);
    m.rotation.y = rot;
    g.add(m);
  };
  wing('CTD', 0.415, Math.PI / 2);
  wing('#CTDAlbum', -0.415, -Math.PI / 2);

  return g;
}

function buildMechanism(mats, trackList) {
  const mech = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 32), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.7, roughness: 0.35, envMap: mats.env }));
  base.position.set(0.02, 1.26, 0.02);
  mech.add(base);

  platter = new THREE.Group();
  platter.position.copy(PLATTER);
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.012, 40), mats.rubber);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.006, 8, 32), mats.chrome);
  rim.rotation.x = Math.PI / 2;
  const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.04, 12), mats.chrome);
  spindle.position.y = 0.02;
  hub = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.02, 16), mats.chrome);
  hub.position.y = 0.055;
  platter.add(pad, rim, spindle, hub);
  mech.add(platter);

  tonearm = new THREE.Group();
  tonearm.position.set(PLATTER.x + 0.12, PLATTER.y + 0.02, PLATTER.z - 0.02);
  const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 16), mats.chrome);
  const wand = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, 0.012), mats.chrome);
  wand.position.set(-0.075, 0.012, 0);
  const headshell = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.012, 0.016), mats.chrome);
  headshell.position.set(-0.15, 0.01, 0);
  const stylus = new THREE.Mesh(new THREE.ConeGeometry(0.002, 0.012, 6), mats.gold);
  stylus.position.set(-0.15, 0.002, 0.006);
  stylus.rotation.x = Math.PI;
  tonearm.add(pivot, wand, headshell, stylus);
  mech.add(tonearm);

  carousel = new THREE.Group();
  carousel.position.set(PICKUP.x, PICKUP.y, PICKUP.z - CAROUSEL_R);
  const grooves = grooveTex();
  const ARC = Math.PI * 0.92;
  trackList.forEach((track, i) => {
    const a = -ARC / 2 + (i + 0.5) * (ARC / trackList.length);
    slotAngle[i] = a;
    const slot = new THREE.Group();
    slot.position.set(Math.sin(a) * CAROUSEL_R, 0, Math.cos(a) * CAROUSEL_R);
    slot.rotation.y = a;
    const rec = buildRecord(track, i, mats, grooves);
    slot.add(rec);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.012, 0.07), mats.chrome);
    foot.position.set(0, -0.09, 0);
    slot.add(foot);
    carousel.add(slot);
    slots.push(slot);
    records.push(rec);
  });
  const rail = new THREE.Mesh(new THREE.TorusGeometry(CAROUSEL_R, 0.006, 8, 40, ARC), mats.chrome);
  rail.rotation.x = Math.PI / 2;
  rail.rotation.z = -ARC / 2 + 0.04;
  carousel.add(rail);
  mech.add(carousel);

  shoulder = new THREE.Object3D();
  shoulder.position.set(0.12, 1.52, -0.1);
  const joint = new THREE.Mesh(new THREE.SphereGeometry(0.016, 16, 12), mats.chrome);
  shoulder.add(joint);
  mech.add(shoulder);
  hand = new THREE.Group();
  hand.position.set(0.12, 1.46, -0.02);
  clawL = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.028, 0.01), mats.chrome);
  clawR = clawL.clone();
  const rubber = new THREE.MeshStandardMaterial({ color: 0x111, roughness: 0.9 });
  const gripL = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.02, 0.006), rubber);
  const gripR = gripL.clone();
  clawL.position.set(0, -0.078, 0.012);
  clawR.position.set(0, -0.078, -0.012);
  gripL.position.copy(clawL.position);
  gripR.position.copy(clawR.position);
  hand.add(clawL, clawR, gripL, gripR);
  mech.add(hand);
  const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.01, 1, 10), mats.chrome);
  const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.008, 1, 10), mats.chrome);
  upper.name = 'upperArm';
  fore.name = 'foreArm';
  mech.add(upper, fore);
  mech.userData.arms = { upper, fore };

  const gear = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.01, 16), mats.gold);
  gear.rotation.x = Math.PI / 2;
  gear.position.set(-0.12, 1.3, -0.02);
  const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 10), new THREE.MeshBasicMaterial({ color: 0xff2244 }));
  jewel.position.set(0.0, 1.34, 0.16);
  mech.add(gear, jewel);
  mech.userData.gear = gear;
  return mech;
}

function buildSelectors(trackList) {
  const tray = new THREE.Group();
  tray.position.set(0, 1.22, 0.2);
  tray.rotation.x = -0.42;
  trackList.forEach((track, i) => {
    const col = i % 8;
    const row = i < 8 ? 1 : 0;
    const card = new THREE.Mesh(
      new THREE.PlaneGeometry(0.086, 0.038),
      new THREE.MeshBasicMaterial({ map: cardTex(track) })
    );
    card.position.set(-0.31 + col * 0.089, row * 0.044, 0.002);
    card.userData.code = track.code;
    tray.add(card);
    cards.push(card);
    pickables.push(card);
  });
  juke.add(tray);

  trackList.forEach((track, i) => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x9a1218, emissive: 0xff241c, emissiveIntensity: 0.45, roughness: 0.38, metalness: 0.2,
    });
    const btn = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.028, 0.02), mat);
    btn.position.set(-0.34 + i * 0.045, 1.105, 0.3);
    btn.userData.code = track.code;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 8), new THREE.MeshBasicMaterial({ color: 0x5a1014 }));
    led.position.set(btn.position.x, 1.132, 0.3);
    led.userData.code = track.code;
    juke.add(btn, led);
    buttons.push(btn);
    pickables.push(btn);
    btn.userData.led = led;
  });
}

function stretch(mesh, from, to) {
  const dir = to.clone().sub(from);
  const len = Math.max(0.001, dir.length());
  mesh.position.copy(from).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.scale.set(1, len, 1);
  mesh.visible = true;
}

function updateArm() {
  const arms = juke.userData.mechArms;
  if (!arms) return;
  const a = shoulder.position;
  const c = hand.position;
  const elbow = a.clone().lerp(c, 0.48);
  elbow.y += 0.045;
  stretch(arms.upper, a, elbow);
  stretch(arms.fore, elbow, c);
}

function highlight(code) {
  buttons.forEach((b) => {
    const on = b.userData.code === code;
    b.material.emissiveIntensity = on ? 2.3 : 0.4;
    b.userData.led.material.color.set(on ? 0xff2a2a : 0x5a1014);
  });
  cards.forEach((c) => { c.material.color.set(c.userData.code === code ? 0xfff1c4 : 0xffffff); });
  document.querySelectorAll('.strip').forEach((el) => el.classList.toggle('is-current', el.dataset.code === code));
  const track = state.tracks.find((t) => t.code === code);
  $('nowCode').textContent = code || 'CTD';
  $('nowTitle').textContent = track ? track.title : 'Make a selection';
  $('selDisplay').textContent = state.pendingLetter ? state.pendingLetter + '–' : (code || '––');
  document.querySelectorAll('.key').forEach((b) => b.classList.toggle('lit', !!state.pendingLetter && b.dataset.key === state.pendingLetter));
  if (track) $('live').textContent = 'Playing ' + track.code + ' ' + track.title;
}

function parkRecord(rec) {
  const slot = slots[rec.userData.index];
  slot.add(rec);
  rec.position.set(0, 0, 0);
  rec.rotation.set(0, 0, 0);
  if (state.onPlatter === rec) state.onPlatter = null;
  if (state.carried === rec) state.carried = null;
}
function seatRecord(rec) {
  platter.add(rec);
  rec.position.set(0, 0.006, 0);
  rec.rotation.set(-Math.PI / 2, 0, 0);
  state.onPlatter = rec;
  state.carried = null;
  hub.position.y = 0.016;
}

function setClaw(open) {
  const z = open ? 0.02 : 0.01;
  clawL.position.z = z;
  clawR.position.z = -z;
}

function poseHand(pos, tilt, open) {
  hand.position.copy(pos);
  hand.rotation.set(tilt, 0, 0);
  setClaw(open);
}

const PRESETS = {
  full: { pos: new THREE.Vector3(2.05, 1.62, 3.35), target: new THREE.Vector3(0.08, 0.86, 0) },
  mechanism: { pos: new THREE.Vector3(0.15, 1.78, 1.05), target: new THREE.Vector3(0.0, 1.36, 0.06) },
  front: { pos: new THREE.Vector3(0, 0.95, 3.35), target: new THREE.Vector3(0, 0.82, 0) },
};
function goPreset(name, instant) {
  const p = PRESETS[name];
  if (!p || !camera) return;
  const distMul = window.innerWidth < 760 ? 1.45 : 1;
  const offset = p.pos.clone().sub(p.target).multiplyScalar(distMul);
  const toP = p.target.clone().add(offset);
  const toT = p.target.clone();
  document.querySelectorAll('.pill').forEach((b) => b.classList.toggle('is-on', b.dataset.cam === name));
  api.presetName = name;
  if (instant) {
    camera.position.copy(toP);
    controls.target.copy(toT);
    camAnim = null;
    controls.update();
    return;
  }
  camAnim = {
    start: performance.now(), dur: 800,
    fromP: camera.position.clone(), toP,
    fromT: controls.target.clone(), toT,
  };
  presetLock = performance.now() + 900;
}

function countPlay(track) {
  const payload = { path: 'jukebox-play-' + track.code.toLowerCase(), title: 'Jukebox: ' + track.title, event: true };
  const fire = () => {
    try { window.goatcounter && window.goatcounter.count && window.goatcounter.count(payload); } catch (e) {}
  };
  if (window.goatcounter && window.goatcounter.count) { fire(); return; }
  let tries = 0;
  const timer = setInterval(() => {
    tries += 1;
    if ((window.goatcounter && window.goatcounter.count) || tries > 24) {
      clearInterval(timer);
      if (window.goatcounter && window.goatcounter.count) fire();
    }
  }, 250);
}

let primeToken = 0;
function primeAudio(track) {
  const token = ++primeToken;
  const next = new URL('audio/' + track.filename, location.href).href;
  if (player.src !== next) player.src = 'audio/' + track.filename;
  else { try { player.currentTime = 0; } catch (e) {} }
  player.volume = 0;
  const p = player.play();
  if (p && p.then) {
    p.then(() => {
      if (token !== primeToken || state.playing) return;
      player.pause();
      try { player.currentTime = 0; } catch (e) {}
    }).catch(() => {});
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
}

function audiblePlay(track) {
  primeToken += 1;
  player.volume = Number($('volume').value);
  const p = player.play();
  state.playing = true;
  api.playing = true;
  if (p && p.then) {
    p.then(() => { countPlay(track); syncPlayIcon(); }).catch(() => { state.playing = false; api.playing = false; syncPlayIcon(); });
  } else countPlay(track);
  $('total').textContent = fmt(duration());
  tone.liftT = 0;
  tone.swingT = 1;
  syncPlayIcon();
}

function syncPlayIcon() {
  const on = state.playing && !player.paused && !player.ended;
  $('playIcon').innerHTML = on ? ICON_PAUSE : ICON_PLAY;
  $('playBtn').setAttribute('aria-label', on ? 'Pause' : 'Play');
}

function choose(track, fromGesture) {
  if (!track) return;
  if (state.carried) parkRecord(state.carried);
  const token = ++state.token;
  state.current = track;
  state.pendingLetter = null;
  clearTimeout(state.letterTimer);
  api.current = track.code;
  highlight(track.code);
  if (fromGesture) primeAudio(track);
  if (state.onPlatter && state.onPlatter.userData.code === track.code && !state.carried) {
    try { player.currentTime = 0; } catch (e) {}
    audiblePlay(track);
    anim = null;
    api.phase = 'play';
    return;
  }
  anim = {
    token,
    track,
    t: 0,
    dur: state.onPlatter || state.carried ? 2.15 : 1.9,
    mode: state.onPlatter || state.carried ? 'swap' : 'fresh',
    grabbed: false,
    seated: false,
    returned: false,
  };
  tone.liftT = 1;
  tone.swingT = 0;
}

function carouselTarget(index) { return -slotAngle[index]; }

function handWorld(localYOffset, tilt) {
  return { y: localYOffset, tilt };
}

function stepAnim(dt) {
  if (!anim) { api.phase = state.playing && !player.paused ? 'play' : 'idle'; api.animT = 0; return; }
  anim.t += dt;
  const u = anim.t / anim.dur;
  api.animT = anim.t;
  const swap = anim.mode === 'swap';
  const retEnd = swap ? 0.32 : 0;
  const idxEnd = swap ? 0.48 : 0.28;
  const grabEnd = swap ? 0.78 : 0.72;
  const placeEnd = 0.9;

  if (u < retEnd) {
    api.phase = 'return';
    tone.liftT = 1; tone.swingT = 0; spinTarget = 0;
    const k = ease(u / retEnd);
    if (state.onPlatter && !anim.returned) {
      state.carried = state.onPlatter;
      hand.attach(state.carried);
      state.carried.position.set(0, 0, 0);
      state.carried.rotation.set(0, 0, 0);
      state.onPlatter = null;
      hub.position.y = 0.05;
      anim.returned = true;
    }
    const from = PLATTER.clone(); from.y += 0.008;
    const mid = PICKUP.clone();
    poseHand(from.clone().lerp(mid, k), lerp(-Math.PI / 2, 0, k), false);
    if (k > 0.98 && state.carried && !anim.returnedDone) {
      parkRecord(state.carried);
      anim.returnedDone = true;
    }
  } else if (u < idxEnd) {
    api.phase = 'index';
    const k = ease((u - retEnd) / Math.max(0.001, idxEnd - retEnd));
    if (anim.carouselFrom == null) anim.carouselFrom = carousel.rotation.y;
    const idx = state.tracks.indexOf(anim.track);
    carousel.rotation.y = lerp(anim.carouselFrom, carouselTarget(idx), k);
    poseHand(shoulder.position.clone().lerp(PICKUP, 0.15), 0, true);
  } else if (u < grabEnd) {
    api.phase = 'grab';
    const k = (u - idxEnd) / (grabEnd - idxEnd);
    const idx = state.tracks.indexOf(anim.track);
    carousel.rotation.y = carouselTarget(idx);
    if (k < 0.28) {
      poseHand(shoulder.position.clone().lerp(PICKUP, ease(k / 0.28)), 0, true);
    } else if (k < 0.4) {
      poseHand(PICKUP, 0, false);
      if (!anim.grabbed) {
        const rec = records[idx];
        if (state.onPlatter === rec) state.onPlatter = null;
        hand.attach(rec);
        rec.position.set(0, 0, 0);
        rec.rotation.set(0, 0, 0);
        state.carried = rec;
        anim.grabbed = true;
      }
    } else {
      const travel = ease((k - 0.4) / 0.6);
      const hover = PLATTER.clone();
      hover.y += 0.12;
      poseHand(PICKUP.clone().lerp(hover, travel), lerp(0, -Math.PI / 2, travel), false);
    }
  } else if (u < placeEnd) {
    api.phase = 'place';
    const k = ease((u - grabEnd) / (placeEnd - grabEnd));
    const hover = PLATTER.clone(); hover.y += 0.12;
    const down = PLATTER.clone(); down.y += 0.006;
    poseHand(hover.clone().lerp(down, k), -Math.PI / 2, false);
    hub.position.y = lerp(0.05, 0.016, k);
    if (k > 0.92 && state.carried && !anim.seated) {
      seatRecord(state.carried);
      anim.seated = true;
      setClaw(true);
    }
  } else {
    if (state.carried && !anim.seated) {
      seatRecord(state.carried);
      anim.seated = true;
    }
    api.phase = 'needle';
    const k = ease((u - placeEnd) / (1 - placeEnd));
    tone.liftT = 1 - k;
    tone.swingT = k;
    spinTarget = k;
    const park = shoulder.position.clone();
    park.y -= 0.04;
    poseHand(hand.position.clone().lerp(park, Math.min(1, k * 1.4)), 0, true);
    if (u >= 1 && anim.token === state.token) {
      audiblePlay(anim.track);
      anim = null;
      api.phase = 'play';
      if (!userOrbed && performance.now() > presetLock) {
        const mech = PRESETS.mechanism;
        camAnim = {
          start: performance.now(), dur: 1400,
          fromP: camera.position.clone(),
          toP: camera.position.clone().lerp(mech.pos, 0.18),
          fromT: controls.target.clone(),
          toT: controls.target.clone().lerp(mech.target, 0.18),
        };
      }
    }
  }
}

let spinTarget = 0;

function renderQueue() {
  const list = $('queueList');
  list.textContent = '';
  $('queueEmpty').hidden = state.queue.length > 0;
  state.queue.forEach((track, index) => {
    const li = document.createElement('li');
    const code = document.createElement('b');
    code.textContent = track.code;
    const title = document.createElement('span');
    title.className = 'q-title';
    title.textContent = track.title;
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'q-x';
    x.textContent = '×';
    x.setAttribute('aria-label', 'Remove ' + track.title + ' from the queue');
    x.addEventListener('click', () => { state.queue.splice(index, 1); renderQueue(); });
    li.append(code, title, x);
    list.appendChild(li);
  });
}
function enqueue(track) {
  if (!state.current && !anim) { choose(track, true); return; }
  state.queue.push(track);
  renderQueue();
}
function refillBag() {
  const pool = state.tracks.filter((t) => !state.current || t.code !== state.current.code);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
  }
  state.shuffleBag = pool;
}
function takeNext(fromUser) {
  if (state.queue.length) { const q = state.queue.shift(); renderQueue(); return q; }
  if (state.shuffle) {
    if (!state.shuffleBag.length) refillBag();
    return state.shuffleBag.shift() || null;
  }
  if (!state.current) return state.tracks[0] || null;
  const i = state.tracks.findIndex((t) => t.code === state.current.code);
  if (i >= 0 && i < state.tracks.length - 1) return state.tracks[i + 1];
  if (fromUser || state.repeat === 'all') return state.tracks[0];
  return null;
}

function renderStrips(list) {
  const rack = $('rack');
  rack.textContent = '';
  const addHead = (text) => {
    const h = document.createElement('div');
    h.className = 'side-label';
    h.textContent = text;
    rack.appendChild(h);
  };
  addHead('SIDE A');
  list.forEach((track) => {
    if (track.code === 'B1') addHead('SIDE B');
    const row = document.createElement('div');
    row.className = 'strip';
    row.dataset.code = track.code;
    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'strip-play';
    play.setAttribute('aria-label', 'Play ' + track.code + ' ' + track.title);
    const code = document.createElement('span');
    code.className = 'strip-code';
    code.textContent = track.code;
    const meta = document.createElement('span');
    const title = document.createElement('span');
    title.className = 'strip-title';
    title.textContent = track.title;
    const time = document.createElement('span');
    time.className = 'strip-time';
    time.textContent = track.duration_formatted;
    meta.append(title, time);
    play.append(code, meta);
    play.addEventListener('click', () => choose(track, true));
    const q = document.createElement('button');
    q.type = 'button';
    q.className = 'strip-q';
    q.textContent = '+';
    q.setAttribute('aria-label', 'Queue ' + track.title);
    q.addEventListener('click', () => enqueue(track));
    row.append(play, q);
    rack.appendChild(row);
  });
}

function wireUI() {
  $('tunesBtn').addEventListener('click', () => {
    const open = $('drawer').classList.toggle('open');
    $('tunesBtn').setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.querySelectorAll('.pill').forEach((b) => b.addEventListener('click', () => goPreset(b.dataset.cam)));
  $('keys').addEventListener('click', (e) => {
    const btn = e.target.closest('.key');
    if (!btn) return;
    pressKey(btn.dataset.key);
  });
  $('clearQueue').addEventListener('click', () => { state.queue = []; renderQueue(); });
  $('playBtn').addEventListener('click', () => {
    if (anim) return;
    if (!state.current) {
      const first = state.queue.shift() || state.tracks[0];
      renderQueue();
      if (first) choose(first, true);
      return;
    }
    if (!player.paused && !player.ended) {
      player.pause();
      state.playing = false;
      api.playing = false;
      tone.liftT = 1;
      tone.swingT = 0;
      spinTarget = 0;
      syncPlayIcon();
      return;
    }
    if (player.ended) { choose(state.current, true); return; }
    state.playing = true;
    api.playing = true;
    player.volume = Number($('volume').value);
    player.play().then(() => { tone.liftT = 0; tone.swingT = 1; spinTarget = 1; syncPlayIcon(); }).catch(() => { state.playing = false; syncPlayIcon(); });
  });
  $('prevBtn').addEventListener('click', () => {
    if (!state.current) return;
    if (player.currentTime > 3 && !anim) { try { player.currentTime = 0; } catch (e) {} return; }
    const i = state.tracks.findIndex((t) => t.code === state.current.code);
    choose(state.tracks[(i - 1 + state.tracks.length) % state.tracks.length], true);
  });
  $('nextBtn').addEventListener('click', () => { const t = takeNext(true); if (t) choose(t, true); });
  $('shuffleBtn').addEventListener('click', () => {
    state.shuffle = !state.shuffle;
    state.shuffleBag = [];
    $('shuffleBtn').classList.toggle('is-on', state.shuffle);
    $('shuffleBtn').setAttribute('aria-pressed', state.shuffle ? 'true' : 'false');
    $('shuffleBtn').setAttribute('aria-label', state.shuffle ? 'Shuffle on' : 'Shuffle off');
  });
  $('repeatBtn').addEventListener('click', () => {
    state.repeat = state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off';
    const labels = { off: 'Repeat off', all: 'Repeat all', one: 'Repeat one' };
    $('repeatBtn').dataset.mode = state.repeat;
    $('repeatBtn').classList.toggle('is-on', state.repeat !== 'off');
    $('repeatBtn').setAttribute('aria-label', labels[state.repeat]);
  });
  const seek = $('seek');
  seek.addEventListener('pointerdown', () => { state.seeking = true; });
  window.addEventListener('pointerup', () => { state.seeking = false; });
  seek.addEventListener('input', () => {
    seek.style.setProperty('--fill', (seek.value / 10) + '%');
    $('elapsed').textContent = fmt((seek.value / 1000) * duration());
  });
  seek.addEventListener('change', () => {
    const d = duration();
    if (d) { try { player.currentTime = (seek.value / 1000) * d; } catch (e) {} }
    state.seeking = false;
  });
  player.addEventListener('timeupdate', () => {
    const d = duration();
    if (!d || state.seeking) return;
    const v = Math.round((player.currentTime / d) * 1000);
    seek.value = String(v);
    seek.style.setProperty('--fill', (v / 10) + '%');
    $('elapsed').textContent = fmt(player.currentTime);
    $('total').textContent = fmt(d);
  });
  player.addEventListener('ended', () => {
    if (anim) return;
    if (state.repeat === 'one' && state.current) { choose(state.current, false); return; }
    const t = takeNext(false);
    if (t) choose(t, false);
    else {
      state.playing = false; api.playing = false; spinTarget = 0; tone.liftT = 1; tone.swingT = 0; syncPlayIcon();
    }
  });
  player.addEventListener('error', () => {
    if (!player.error || player.error.code === 1) return;
    $('nowTitle').textContent = 'This side could not play. Try another selection.';
  });
  try {
    const saved = localStorage.getItem(VOL_KEY);
    if (saved != null && saved !== '') $('volume').value = saved;
  } catch (e) {}
  $('volume').style.setProperty('--fill', (Number($('volume').value) * 100) + '%');
  $('volume').addEventListener('input', () => {
    const v = Number($('volume').value);
    if (state.playing) player.volume = v;
    $('volume').style.setProperty('--fill', (v * 100) + '%');
    try { localStorage.setItem(VOL_KEY, $('volume').value); } catch (e) {}
  });
  document.addEventListener('keydown', (e) => {
    if (document.documentElement.classList.contains('force-gate')) return;
    if (!document.documentElement.classList.contains('vip-open')) return;
    if (e.target && e.target.closest && e.target.closest('input, textarea')) return;
    const k = e.key.toUpperCase();
    if (k === 'A' || k === 'B' || (k >= '1' && k <= '8')) { e.preventDefault(); pressKey(k); }
    else if (e.code === 'Space') { e.preventDefault(); $('playBtn').click(); }
  });
}

function pressKey(k) {
  if (k === 'A' || k === 'B') {
    state.pendingLetter = k;
    clearTimeout(state.letterTimer);
    state.letterTimer = setTimeout(() => { state.pendingLetter = null; highlight(state.current && state.current.code); }, 6000);
    highlight(state.current && state.current.code);
    return;
  }
  if (!state.pendingLetter) { $('selDisplay').textContent = '??'; return; }
  const code = state.pendingLetter + k;
  state.pendingLetter = null;
  const track = state.tracks.find((t) => t.code === code);
  if (track) choose(track, true);
  else highlight(state.current && state.current.code);
}

function pulseAmount() {
  if (analyser && state.playing && !player.paused) {
    const bins = analyser._bins || (analyser._bins = new Uint8Array(analyser.frequencyBinCount));
    analyser.getByteFrequencyData(bins);
    let sum = 0;
    for (let i = 0; i < bins.length; i++) sum += bins[i];
    return Math.min(1, (sum / bins.length) / 140);
  }
  if (state.playing && !player.paused) return 0.35 + Math.sin(performance.now() / 160) * 0.25;
  return 0.15 + Math.sin(performance.now() / 900) * 0.05;
}

function setupAnalyser() {
  if (analyser) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
    const src = audioCtx.createMediaElementSource(player);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 64;
    src.connect(analyser);
    analyser.connect(audioCtx.destination);
  } catch (e) { analyser = null; }
}

function initThree() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setClearColor(0x070605, 1);
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070605);
  scene.fog = new THREE.Fog(0x070605, 7.5, 16);
  camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.05, 40);
  camera.position.copy(PRESETS.full.pos);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  const mats = makeMaterials(envTex);

  scene.add(new THREE.AmbientLight(0xfff2e4, 0.18));
  const key = new THREE.DirectionalLight(0xfff1dd, 2.4);
  key.position.set(2.4, 4.2, 3.2);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fd4ff, 1.15);
  rim.position.set(-3.2, 2.4, -2.2);
  scene.add(rim);
  const fill = new THREE.PointLight(0xffb060, 6, 6, 2);
  fill.position.set(0.4, 2.2, 1.4);
  scene.add(fill);

  const floor = new THREE.Mesh(new THREE.CircleGeometry(7, 64), new THREE.MeshStandardMaterial({
    color: 0x12100e, metalness: 0.82, roughness: 0.28, envMap: envTex, envMapIntensity: 0.55,
  }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const shadow = canvasTex(256, 256, (ctx, w, h) => {
    const grd = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, 120);
    grd.addColorStop(0, 'rgba(0,0,0,.55)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);
  });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.1), new THREE.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.002;
  scene.add(blob);

  juke = buildCabinet(mats);
  const mech = buildMechanism(mats, state.tracks);
  juke.userData.mechArms = mech.userData.arms;
  juke.userData.gear = mech.userData.gear;
  juke.add(mech);
  buildSelectors(state.tracks);
  scene.add(juke);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(PRESETS.full.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 0.62;
  controls.maxDistance = 4.2;
  controls.minPolarAngle = 0.28;
  controls.maxPolarAngle = 1.55;
  controls.addEventListener('start', () => { userOrbed = true; camAnim = null; });
  controls.update();

  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 6) return;
    if (!document.documentElement.classList.contains('vip-open') || document.documentElement.classList.contains('force-gate')) return;
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(pickables, false);
    if (!hits.length) return;
    const code = hits[0].object.userData.code;
    const track = state.tracks.find((t) => t.code === code);
    if (track) choose(track, true);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
  clock = new THREE.Clock();
  setupAnalyser();
}

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.2, clock ? clock.getDelta() : 0.016);
  stepAnim(dt);
  tone.lift = lerp(tone.lift, tone.liftT, 1 - Math.pow(0.001, dt));
  tone.swing = lerp(tone.swing, tone.swingT, 1 - Math.pow(0.001, dt));
  if (tonearm) {
    tonearm.rotation.x = -0.55 * tone.lift;
    tonearm.rotation.y = lerp(0.15, 1.05, 1 - tone.swing);
  }
  spin = lerp(spin, spinTarget, 1 - Math.pow(0.012, dt));
  if (platter) platter.rotation.y += dt * spin * (45 / 60) * Math.PI * 2;
  if (glowMap) glowMap.offset.y = (glowMap.offset.y + dt * 0.04) % 1;
  const pulse = pulseAmount();
  if (glowMat) glowMat.color.setScalar(0.65 + pulse * 0.7);
  glowLights.forEach((L, i) => { L.intensity = 2.2 + pulse * 5 + Math.sin(performance.now() / 400 + i) * 0.4; });
  if (juke && juke.userData.gear && state.playing) juke.userData.gear.rotation.z += dt * 1.4;
  updateArm();
  if (camAnim && camera) {
    const k = ease((performance.now() - camAnim.start) / camAnim.dur);
    camera.position.lerpVectors(camAnim.fromP, camAnim.toP, k);
    controls.target.lerpVectors(camAnim.fromT, camAnim.toT, k);
    if (k >= 1) camAnim = null;
  }
  if (controls) controls.update();
  if (renderer) renderer.render(scene, camera);
  api.phase = anim ? api.phase : (state.playing && !player.paused ? 'play' : api.phase === 'play' && player.paused ? 'paused' : api.phase);
  api.playing = state.playing && !player.paused;
}

async function boot() {
  const res = await fetch('audio/tracks.json');
  if (!res.ok) throw new Error('tracks');
  state.tracks = await res.json();
  renderStrips(state.tracks);
  wireUI();
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  initThree();
  bootMsg.textContent = '';
  api.ready = true;
  frame();
}

boot().catch((err) => {
  bootMsg.textContent = 'The jukebox could not start.';
  api.ready = false;
  api.bootError = String(err && err.message || err);
});
