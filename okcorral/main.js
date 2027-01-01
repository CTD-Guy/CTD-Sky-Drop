import * as THREE from "three/webgpu";
import {
  pass, uv, float, vec3, vec4, mix, smoothstep, sin, time, positionLocal, uniform,
} from "three/tsl";
import { SkyMesh } from "three/addons/objects/SkyMesh.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { film } from "three/addons/tsl/display/FilmNode.js";
import { godrays } from "three/addons/tsl/display/GodraysNode.js";
import { bilateralBlur } from "three/addons/tsl/display/BilateralBlurNode.js";
import { depthAwareBlend } from "three/addons/tsl/display/depthAwareBlend.js";
import { createAmbience } from "./audio.js";

const ASSET = "./okcorral/assets/";
const loader = new GLTFLoader();
const clock = new THREE.Timer();
const ambience = createAmbience();

const TIMES = [
  {
    id: "golden", label: "Golden hour", elevation: 12, azimuth: 258,
    exposure: 0.92, sunColor: 0xffc48a, sunIntensity: 4.6,
    hemiSky: 0xffd7b0, hemiGround: 0x6a4630, hemiIntensity: 0.72,
    fill: 0.22, fog: 0xd7a06a, fogDensity: 0.00115,
    lamp: 0.05, window: 0.04, mie: 0.006, rayleigh: 1.35, clouds: 0.34,
  },
  {
    id: "sundown", label: "Sundown", elevation: 1.6, azimuth: 268,
    exposure: 0.98, sunColor: 0xff8a3c, sunIntensity: 5.4,
    hemiSky: 0xffb07a, hemiGround: 0x4a2c20, hemiIntensity: 0.78,
    fill: 0.12, fog: 0xc47848, fogDensity: 0.00145,
    lamp: 0.7, window: 0.82, mie: 0.014, rayleigh: 2.4, clouds: 0.38,
  },
  {
    id: "dusk", label: "Dusk", elevation: -4.4, azimuth: 272,
    exposure: 1.22, sunColor: 0x9a8aaa, sunIntensity: 0.45,
    hemiSky: 0x8a90b4, hemiGround: 0x4a3430, hemiIntensity: 1.25,
    fill: 0.28, fog: 0x45425a, fogDensity: 0.00105,
    lamp: 1.7, window: 1.85, mie: 0.004, rayleigh: 0.7, clouds: 0.3,
  },
];

const state = {
  timeIndex: 1, roam: false, flyT: 0, flyDuration: 30, flyStarted: 0, lastFrame: 0,
  yaw: 0, pitch: -0.06, keys: new Set(), pointerLocked: false,
  touchMove: { x: 0, y: 0 }, fps: 60, frames: 0, fpsAccum: 0,
};

let renderer, scene, camera, renderPipeline, sky, sunLight, hemi, fillLight, pmrem;
const colliders = [];
let envScene, envRT;
let lampLights = [];
let windowMats = [];
let lampMats = [];
let horses = [];
let tumbleweeds = [];
let birds = [];
let dust;
let windmillRotor;
let swingingSign;
let flyCurve;
let sunDir = new THREE.Vector3();
let TEX;

function $(id) { return document.getElementById(id); }

function hash(n) {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function canvasTex(draw, w = 512, h = 512, repeat = [1, 1], srgb = true) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function makeTextures() {
  const wood = canvasTex((g, w, h) => {
    g.fillStyle = "#7a5230";
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) {
      const shade = 108 + hash(y) * 36;
      g.fillStyle = `rgb(${shade + 28},${shade - 4},${shade - 36})`;
      g.fillRect(0, y, w, 14);
      g.fillStyle = "rgba(40,22,10,.28)";
      g.fillRect(0, y + 14, w, 2);
      for (let i = 0; i < 22; i++) {
        g.strokeStyle = `rgba(50,28,12,${0.06 + hash(y + i) * 0.1})`;
        g.beginPath();
        const yy = y + 2 + hash(y * 3 + i) * 10;
        g.moveTo(0, yy);
        g.bezierCurveTo(w * 0.3, yy + 2, w * 0.65, yy - 2, w, yy);
        g.stroke();
      }
    }
  }, 1024, 1024, [2, 2]);

  const woodV = canvasTex((g, w, h) => {
    g.fillStyle = "#6e4a2c";
    g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 18) {
      const shade = 100 + hash(x) * 40;
      g.fillStyle = `rgb(${shade + 26},${shade - 6},${shade - 34})`;
      g.fillRect(x, 0, 16, h);
      g.fillStyle = "rgba(30,16,8,.32)";
      g.fillRect(x + 16, 0, 2, h);
      for (let i = 0; i < 16; i++) {
        g.strokeStyle = `rgba(40,22,10,${0.07 + hash(x + i) * 0.1})`;
        g.beginPath();
        const xx = x + 3 + hash(x * 2 + i) * 10;
        g.moveTo(xx, 0);
        g.bezierCurveTo(xx + 2, h * 0.3, xx - 1, h * 0.7, xx, h);
        g.stroke();
      }
    }
  }, 1024, 1024, [2, 2]);

  const adobe = canvasTex((g, w, h) => {
    g.fillStyle = "#c4a07a";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2400; i++) {
      const x = hash(i * 1.7) * w;
      const y = hash(i * 2.3) * h;
      const s = 2 + hash(i * 4.1) * 8;
      const v = 150 + hash(i * 5.5) * 50;
      g.fillStyle = `rgba(${v},${v - 28},${v - 58},${0.16 + hash(i) * 0.18})`;
      g.fillRect(x, y, s, s * 0.55);
    }
    g.strokeStyle = "rgba(110,74,42,.16)";
    for (let y = 26; y < h; y += 34) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + 2); g.stroke();
    }
  }, 1024, 1024, [2, 2]);

  const dirt = canvasTex((g, w, h) => {
    g.fillStyle = "#8d6840";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14000; i++) {
      const x = hash(i) * w, y = hash(i + 9) * h;
      const v = 96 + hash(i + 3) * 70;
      g.fillStyle = `rgba(${v + 28},${v + 6},${v - 28},${0.22 + hash(i + 7) * 0.28})`;
      const s = 1 + hash(i + 4) * 3;
      for (const dx of [-w, 0, w]) {
        for (const dy of [-h, 0, h]) g.fillRect(x + dx, y + dy, s, s * 0.7);
      }
    }
    for (let i = 0; i < 180; i++) {
      const x = hash(i + 20) * w, y = hash(i + 40) * h;
      const r = 1.2 + hash(i) * 2.4;
      g.fillStyle = `rgba(${70 + hash(i) * 40},${52 + hash(i + 2) * 24},${34},.55)`;
      g.beginPath(); g.ellipse(x, y, r, r * 0.7, hash(i) * 3, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 70; i++) {
      const x0 = hash(i + 2) * w, y0 = hash(i + 4) * h;
      const x1 = x0 + (hash(i + 6) - 0.5) * 220;
      const y1 = y0 + (hash(i + 8) - 0.5) * 220;
      g.strokeStyle = `rgba(62,40,22,${0.08 + hash(i) * 0.12})`;
      g.lineWidth = 1 + hash(i) * 2.4;
      for (const dx of [-w, 0, w]) {
        for (const dy of [-h, 0, h]) {
          g.beginPath();
          g.moveTo(x0 + dx, y0 + dy);
          g.lineTo(x1 + dx, y1 + dy);
          g.stroke();
        }
      }
    }
  }, 1024, 1024, [22, 22]);

  const street = canvasTex((g, w, h) => {
    g.fillStyle = "#7d5a36";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 8000; i++) {
      const v = 90 + hash(i) * 64;
      g.fillStyle = `rgba(${v + 18},${v + 2},${v - 28},.32)`;
      g.fillRect(hash(i + 1) * w, hash(i + 2) * h, 2, 2);
    }
    // Packed wheel ruts running the length of the street.
    for (const y of [h * 0.34, h * 0.46, h * 0.58, h * 0.70]) {
      g.strokeStyle = "rgba(48,30,16,.38)";
      g.lineWidth = 14;
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x * 0.02) * 3);
      g.stroke();
      g.strokeStyle = "rgba(168,124,74,.18)";
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(0, y - 5);
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y - 5 + Math.sin(x * 0.02) * 3);
      g.stroke();
    }
  }, 1024, 512, [10, 1]);

  const roof = canvasTex((g, w, h) => {
    g.fillStyle = "#5a4030";
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 12) {
      for (let x = 0; x < w; x += 26) {
        const ox = (y / 12) % 2 ? 13 : 0;
        g.fillStyle = `rgb(${78 + hash(x + y) * 28},${52 + hash(x * 2) * 16},${34})`;
        g.fillRect(x + ox, y, 24, 10);
      }
    }
  }, 512, 512, [3, 2]);

  const plank = canvasTex((g, w, h) => {
    g.fillStyle = "#8a6840";
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 22) {
      const shade = 120 + hash(y) * 30;
      g.fillStyle = `rgb(${shade + 20},${shade - 8},${shade - 40})`;
      g.fillRect(0, y, w, 19);
      g.fillStyle = "rgba(40,24,10,.4)";
      g.fillRect(0, y + 19, w, 3);
    }
  }, 512, 512, [1, 8]);

  const bump = canvasTex((g, w, h) => {
    g.fillStyle = "#808080";
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) {
      g.fillStyle = "#b0b0b0";
      g.fillRect(0, y, w, 13);
      g.fillStyle = "#404040";
      g.fillRect(0, y + 13, w, 3);
    }
  }, 512, 512, [2, 2], false);

  return { wood, woodV, adobe, dirt, street, roof, plank, bump };
}

function std(map, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({
    map: map || null,
    bumpMap: opts.bump || null,
    bumpScale: opts.bumpScale ?? 0.04,
    roughness: opts.roughness ?? 0.82,
    metalness: opts.metalness ?? 0.02,
    color: opts.color ?? 0xffffff,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });
  if (opts.bump && mat.bumpMap) mat.bumpMap.colorSpace = THREE.NoColorSpace;
  return mat;
}

function addMesh(geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = scene) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function signTexture(lines, opts = {}) {
  const w = opts.canvasW ?? 1024;
  const h = opts.canvasH ?? 280;
  return canvasTex((g) => {
    if (opts.mirror) {
      g.translate(w, 0);
      g.scale(-1, 1);
    }
    g.fillStyle = opts.bg ?? "#3a2414";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#2a180c";
    g.fillRect(0, 0, w, 10);
    g.fillRect(0, h - 10, w, 10);
    g.strokeStyle = opts.border ?? "#e2c48a";
    g.lineWidth = 8;
    g.strokeRect(16, 16, w - 32, h - 32);
    g.fillStyle = opts.fg ?? "#f6e2b4";
    g.textAlign = "center";
    g.textBaseline = "middle";
    const size = opts.size ?? 78;
    g.font = `700 ${size}px "Liberation Serif", "Times New Roman", serif`;
    const start = h / 2 - ((lines.length - 1) * (size + 10)) / 2;
    lines.forEach((line, i) => g.fillText(line, w / 2, start + i * (size + 10)));
  }, w, h);
}

function makeWindowMat() {
  const tex = canvasTex((g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, "#3a2a1c");
    grd.addColorStop(0.45, "#6a4524");
    grd.addColorStop(1, "#2a1c12");
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(255, 196, 120, 0.18)";
    g.fillRect(8, 8, w - 16, h * 0.42);
    g.strokeStyle = "#2a1a10";
    g.lineWidth = 10;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.beginPath();
    g.moveTo(w / 2, 8); g.lineTo(w / 2, h - 8);
    g.moveTo(8, h / 2); g.lineTo(w - 8, h / 2);
    g.stroke();
  }, 128, 192);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    color: 0xffffff,
    emissive: 0xffb15a,
    emissiveMap: tex,
    emissiveIntensity: 0.2,
    roughness: 0.22,
    metalness: 0.08,
  });
  windowMats.push(mat);
  return mat;
}

function building(opts) {
  const {
    x, z, w, d, stories = 1, kind = "wood", facing = "north",
    sign = null, falseFront = true, porch = true, paint = null, name = "",
  } = opts;
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  scene.add(group);

  const wallMap = kind === "adobe" ? TEX.adobe : TEX.woodV;
  const wallColor = paint ?? (kind === "adobe" ? 0xd8c0a0 : 0xc4a484);
  const wallMat = std(wallMap, {
    roughness: kind === "adobe" ? 0.92 : 0.8,
    color: wallColor,
    bump: TEX.bump,
    bumpScale: kind === "adobe" ? 0.03 : 0.05,
  });
  const trimMat = std(TEX.wood, { color: 0xc4a078, roughness: 0.7, bump: TEX.bump });
  const roofMat = std(TEX.roof, { roughness: 0.9, color: 0xd0b8a0 });
  const darkMat = std(TEX.wood, { color: 0x6a4a30, roughness: 0.78 });

  const bodyH = stories === 2 ? 6.2 : 3.5;
  addMesh(new THREE.BoxGeometry(w, bodyH, d), wallMat, 0, bodyH / 2, 0, 0, 0, 0, group);

  // Gable roof sitting behind the false front.
  const roof = addMesh(new THREE.BoxGeometry(w + 0.35, 0.12, d * 0.62), roofMat, 0, bodyH + 0.55, 0.15, 0.42, 0, 0, group);
  const roofB = addMesh(new THREE.BoxGeometry(w + 0.35, 0.12, d * 0.62), roofMat, 0, bodyH + 0.55, -0.15, -0.42, 0, 0, group);
  roof.castShadow = roofB.castShadow = true;

  const face = facing === "north" ? -1 : 1;
  const frontZ = face * (d / 2);

  if (falseFront) {
    const ffH = bodyH + (stories === 2 ? 1.7 : 1.85);
    addMesh(new THREE.BoxGeometry(w + 0.28, ffH, 0.14), wallMat, 0, ffH / 2, frontZ + face * 0.08, 0, 0, 0, group);
    addMesh(new THREE.BoxGeometry(w + 0.55, 0.16, 0.32), trimMat, 0, ffH + 0.02, frontZ + face * 0.1, 0, 0, 0, group);
    addMesh(new THREE.BoxGeometry(w + 0.4, 0.1, 0.22), trimMat, 0, ffH - 0.28, frontZ + face * 0.12, 0, 0, 0, group);
    // Side returns so the false front reads in three-quarter view.
    addMesh(new THREE.BoxGeometry(0.12, ffH, 0.7), wallMat, -w / 2 - 0.08, ffH / 2, frontZ - face * 0.2, 0, 0, 0, group);
    addMesh(new THREE.BoxGeometry(0.12, ffH, 0.7), wallMat, w / 2 + 0.08, ffH / 2, frontZ - face * 0.2, 0, 0, 0, group);
  }

  const zFace = frontZ + face * (falseFront ? 0.22 : 0.05);
  const winMat = makeWindowMat();
  const cols = Math.max(2, Math.floor(w / 2.5));
  for (let s = 0; s < stories; s++) {
    for (let i = 0; i < cols; i++) {
      const wx = -w / 2 + 1.15 + i * ((w - 2.3) / Math.max(cols - 1, 1));
      if (s === 0 && Math.abs(wx) < 0.75) continue;
      const wy = 1.75 + s * 2.55;
      addMesh(new THREE.BoxGeometry(1.02, 1.42, 0.08), trimMat, wx, wy, zFace, 0, 0, 0, group);
      addMesh(new THREE.BoxGeometry(0.82, 1.2, 0.05), winMat, wx, wy, zFace + face * 0.03, 0, 0, 0, group);
      addMesh(new THREE.BoxGeometry(0.04, 1.2, 0.04), trimMat, wx, wy, zFace + face * 0.05, 0, 0, 0, group);
      addMesh(new THREE.BoxGeometry(0.82, 0.04, 0.04), trimMat, wx, wy, zFace + face * 0.05, 0, 0, 0, group);
    }
  }
  addMesh(new THREE.BoxGeometry(1.18, 2.28, 0.08), trimMat, 0, 1.14, zFace, 0, 0, 0, group);
  addMesh(new THREE.BoxGeometry(0.96, 2.08, 0.06), darkMat, 0, 1.08, zFace + face * 0.03, 0, 0, 0, group);
  addMesh(new THREE.SphereGeometry(0.04, 8, 8), trimMat, 0.32, 1.1, zFace + face * 0.08, 0, 0, 0, group);

  // Side windows
  const sideWin = makeWindowMat();
  for (const sx of [-1, 1]) {
    addMesh(new THREE.BoxGeometry(0.06, 1.15, 0.8), trimMat, sx * (w / 2 + 0.02), 1.8, 0, 0, 0, 0, group);
    addMesh(new THREE.BoxGeometry(0.04, 0.95, 0.62), sideWin, sx * (w / 2 + 0.05), 1.8, 0, 0, 0, 0, group);
  }

  if (porch) {
    const pz = frontZ + face * 1.2;
    addMesh(new THREE.BoxGeometry(w + 0.5, 0.12, 2.25), std(TEX.plank, { color: 0xd2b48c, roughness: 0.86 }), 0, 0.16, pz, 0, 0, 0, group);
    const posts = Math.max(3, Math.floor(w / 2.4));
    for (let i = 0; i < posts; i++) {
      const px = -w / 2 + 0.35 + i * ((w - 0.7) / Math.max(posts - 1, 1));
      addMesh(new THREE.BoxGeometry(0.12, 2.55, 0.12), trimMat, px, 1.4, frontZ + face * 2.15, 0, 0, 0, group);
      addMesh(new THREE.BoxGeometry(0.08, 0.08, 0.55), trimMat, px, 2.45, frontZ + face * 1.9, 0.5 * face, 0, 0, group);
    }
    const awning = addMesh(
      new THREE.BoxGeometry(w + 0.35, 0.05, 2.35),
      std(TEX.wood, { color: 0xc4a070, roughness: 0.88 }),
      0, 2.72, pz, 0.16 * face, 0, 0, group,
    );
    awning.castShadow = true;
    addMesh(new THREE.BoxGeometry(w + 0.4, 0.1, 0.1), trimMat, 0, 2.52, frontZ + face * 2.2, 0, 0, 0, group);
  }

  if (sign) {
    const tex = signTexture(sign.lines, sign);
    const sm = new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.62, metalness: 0.02,
      emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.28,
    });
    const sw = sign.w ?? Math.min(w * 0.9, 6.4);
    const sh = sign.h ?? (sign.lines.length > 1 ? 1.15 : 0.78);
    const sy = stories === 2 ? 5.55 : 4.25;
    const signMesh = addMesh(
      new THREE.PlaneGeometry(sw, sh), sm,
      0, sy, frontZ + face * (falseFront ? 0.28 : 0.12), 0, facing === "north" ? Math.PI : 0, 0, group,
    );
    signMesh.castShadow = false;
  }

  group.userData.name = name;
  colliders.push({
    minX: x - w / 2 - 0.35,
    maxX: x + w / 2 + 0.35,
    minZ: z - d / 2 - (porch ? 2.4 : 0.35),
    maxZ: z + d / 2 + (porch ? 2.4 : 0.35),
  });
  return group;
}

function boardwalk(x, z, length, alongX = true) {
  const mat = std(TEX.plank, { color: 0xd2b48a, roughness: 0.88, bump: TEX.bump, bumpScale: 0.03 });
  if (alongX) addMesh(new THREE.BoxGeometry(length, 0.14, 2.4), mat, x, 0.1, z);
  else addMesh(new THREE.BoxGeometry(2.4, 0.14, length), mat, x, 0.1, z);
}

function hitchRail(x, z, len = 4) {
  const wood = std(TEX.wood, { color: 0x8a6844 });
  addMesh(new THREE.CylinderGeometry(0.06, 0.07, 1.15, 8), wood, x - len / 2, 0.58, z);
  addMesh(new THREE.CylinderGeometry(0.06, 0.07, 1.15, 8), wood, x + len / 2, 0.58, z);
  const rail = addMesh(new THREE.CylinderGeometry(0.045, 0.045, len, 8), wood, x, 0.95, z);
  rail.rotation.z = Math.PI / 2;
}

function trough(x, z, ry = 0) {
  const wood = std(TEX.wood, { color: 0x7a5534 });
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  scene.add(g);
  addMesh(new THREE.BoxGeometry(2.4, 0.5, 0.72), wood, 0, 0.3, 0, 0, 0, 0, g);
  const water = new THREE.MeshStandardMaterial({
    color: 0x4a5c52, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.88,
  });
  addMesh(new THREE.BoxGeometry(2.15, 0.04, 0.52), water, 0, 0.5, 0, 0, 0, 0, g);
}

function telegraphPole(x, z) {
  const wood = std(TEX.wood, { color: 0x6a4a2c, roughness: 0.9 });
  addMesh(new THREE.CylinderGeometry(0.09, 0.14, 7.4, 8), wood, x, 3.7, z);
  addMesh(new THREE.BoxGeometry(1.7, 0.08, 0.08), wood, x, 6.85, z);
  addMesh(new THREE.BoxGeometry(1.35, 0.07, 0.07), wood, x, 6.35, z);
}

function saggingWire(a, b, y, sag = 0.55) {
  const pts = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const p = new THREE.Vector3().lerpVectors(a, b, t);
    p.y = y - Math.sin(t * Math.PI) * sag;
    pts.push(p);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 28, 0.012, 5, false);
  const mat = new THREE.MeshStandardMaterial({ color: 0x1c1814, roughness: 0.4, metalness: 0.65 });
  const mesh = new THREE.Mesh(geo, mat);
  scene.add(mesh);
}

function lampPost(x, z) {
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.4, metalness: 0.7 });
  addMesh(new THREE.CylinderGeometry(0.045, 0.07, 2.7, 8), iron, x, 1.35, z);
  const glass = new THREE.MeshStandardMaterial({
    color: 0xffe0b0, emissive: 0xffb060, emissiveIntensity: 0.5, roughness: 0.28,
  });
  lampMats.push(glass);
  addMesh(new THREE.BoxGeometry(0.24, 0.34, 0.24), glass, x, 2.82, z);
  addMesh(new THREE.BoxGeometry(0.3, 0.05, 0.3), iron, x, 3.02, z);
  const light = new THREE.PointLight(0xffb060, 0, 14, 2);
  light.position.set(x, 2.82, z);
  scene.add(light);
  lampLights.push(light);
}

function ridgeHeight(x, seed) {
  const broad = Math.abs(Math.sin(x * 0.0048 + seed));
  const peak = Math.abs(Math.sin(x * 0.013 + seed * 1.7));
  const jag = Math.abs(Math.sin(x * 0.031 + seed * 0.6));
  const chip = Math.abs(Math.sin(x * 0.072 + seed * 2.4));
  const h = Math.pow(broad, 1.6) * 0.45 + Math.pow(peak, 1.8) * 0.35 + jag * 0.14 + chip * 0.06;
  return 14 + h * 118;
}

function makeRidge(z, seed, color, scaleY) {
  const width = 2400;
  const segs = 280;
  const geo = new THREE.PlaneGeometry(width, 1, segs, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const top = pos.getY(i) > 0;
    pos.setY(i, top ? ridgeHeight(x, seed) * scaleY : -8);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color, roughness: 1, metalness: 0, flatShading: true, fog: true, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 0, z);
  scene.add(mesh);
  return mesh;
}

function makeMountains() {
  // Layered desert ranges. Near ridges sit darker so the sunset haze separates them.
  makeRidge(-680, 0.4, 0x4a342c, 0.92);
  makeRidge(-980, 1.8, 0x6a4a40, 1.15);
  makeRidge(-1320, 3.1, 0x8a6858, 1.35);
  makeRidge(700, 2.2, 0x46322c, 0.88);
  makeRidge(1040, 4.0, 0x65483e, 1.1);
  const west = makeRidge(-200, 1.1, 0x5a4038, 1.25);
  west.rotation.y = Math.PI / 2;
  west.position.set(-780, 0, 20);
  const east = makeRidge(-200, 2.6, 0x4e3830, 0.95);
  east.rotation.y = Math.PI / 2;
  east.position.set(800, 0, 10);
}

function makeLightShafts() {
  const group = new THREE.Group();
  group.name = "lightShafts";
  const tex = canvasTex((g, w, h) => {
    const grd = g.createLinearGradient(0, 0, w, 0);
    grd.addColorStop(0, "rgba(255,255,255,0)");
    grd.addColorStop(0.5, "rgba(255,220,170,0.9)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    const fade = g.createLinearGradient(0, 0, 0, h);
    fade.addColorStop(0, "rgba(0,0,0,0)");
    fade.addColorStop(0.35, "rgba(0,0,0,1)");
    fade.addColorStop(1, "rgba(0,0,0,0)");
    g.globalCompositeOperation = "destination-in";
    g.fillStyle = fade;
    g.fillRect(0, 0, w, h);
  }, 64, 256);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  for (let i = 0; i < 5; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      color: 0xffc090,
      transparent: true,
      opacity: 0.07,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(2.4 + i * 0.35, 16), mat);
    shaft.userData.phase = i * 0.7;
    group.add(shaft);
  }
  scene.add(group);
  scene.userData.shafts = group;
}

function makeDust() {
  const count = 900;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const seeds = [];
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 80;
    positions[i * 3 + 1] = Math.random() * 7;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 80;
    seeds.push({
      vx: 0.18 + Math.random() * 0.4,
      vy: (Math.random() - 0.5) * 0.1,
      vz: (Math.random() - 0.4) * 0.22,
    });
  }
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  dust = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xffd2a0, size: 0.045, transparent: true, opacity: 0.38, depthWrite: false,
  }));
  dust.userData.seeds = seeds;
  scene.add(dust);
}

function makeTumbleweed(x, z) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x9a7a48, roughness: 0.95 });
  for (let i = 0; i < 22; i++) {
    const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.014, 0.75 + Math.random() * 0.45, 4), mat);
    twig.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    g.add(twig);
  }
  g.position.set(x, 0.42, z);
  g.userData = { speed: 1.1 + Math.random() * 1.5, spin: 1.4 + Math.random() };
  scene.add(g);
  tumbleweeds.push(g);
}

function makeBird(kind = "bird") {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: kind === "bat" ? 0x1a1210 : 0x2a221c, side: THREE.DoubleSide,
  });
  const wingL = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.16), mat);
  const wingR = wingL.clone();
  wingL.position.x = -0.28;
  wingR.position.x = 0.28;
  g.add(wingL, wingR);
  g.userData = {
    wingL, wingR,
    radius: 18 + Math.random() * 30,
    height: 11 + Math.random() * 10,
    speed: 0.22 + Math.random() * 0.28,
    phase: Math.random() * Math.PI * 2,
    kind,
  };
  scene.add(g);
  birds.push(g);
}

function makeFlag(x, y, z) {
  const pole = std(TEX.wood, { color: 0x6a4a2c });
  addMesh(new THREE.CylinderGeometry(0.035, 0.045, 5.4, 8), pole, x, 2.7, z);
  const geo = new THREE.PlaneGeometry(1.7, 0.95, 18, 10);
  geo.translate(0.85, 0, 0);
  const flagTex = canvasTex((g, w, h) => {
    g.fillStyle = "#b4332a";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 13; i++) {
      g.fillStyle = i % 2 ? "#f2efe6" : "#b4332a";
      g.fillRect(0, (h / 13) * i, w, h / 13 + 0.5);
    }
    g.fillStyle = "#1e3a6e";
    g.fillRect(0, 0, w * 0.4, h * (7 / 13));
    g.fillStyle = "#f2efe6";
    // 1881 flag: 38 stars.
    for (let r = 0; r < 6; r++) {
      const cols = r % 2 ? 6 : 7;
      for (let c = 0; c < cols; c++) {
        if (r === 5 && c > 4) continue;
        g.beginPath();
        g.arc(16 + c * 26 + (r % 2) * 12, 12 + r * 16, 2.4, 0, Math.PI * 2);
        g.fill();
      }
    }
  }, 512, 280);
  const mat = new THREE.MeshStandardNodeMaterial({
    map: flagTex, roughness: 0.72, side: THREE.DoubleSide,
  });
  const fx = uv().x;
  const wave = sin(fx.mul(8).sub(time.mul(4.2))).mul(fx).mul(0.16);
  const wave2 = sin(fx.mul(13).add(time.mul(2.4)).add(uv().y.mul(3))).mul(fx).mul(0.05);
  mat.positionNode = positionLocal.add(vec3(0, wave2, wave.add(wave2)));
  const flag = new THREE.Mesh(geo, mat);
  flag.position.set(x, y, z);
  flag.castShadow = true;
  scene.add(flag);
}

function makeCloth(x, y, z) {
  const geo = new THREE.PlaneGeometry(1.15, 1.45, 12, 14);
  const mat = new THREE.MeshStandardNodeMaterial({
    color: 0xe4d2aa, roughness: 0.86, side: THREE.DoubleSide,
  });
  const fy = uv().y;
  const wave = sin(fy.mul(7).sub(time.mul(3.1)).add(uv().x.mul(2))).mul(float(1).sub(fy)).mul(0.12);
  mat.positionNode = positionLocal.add(vec3(wave, 0, wave.mul(0.6)));
  const cloth = new THREE.Mesh(geo, mat);
  cloth.position.set(x, y, z);
  cloth.castShadow = true;
  scene.add(cloth);
}

function makeSwingingSign(x, y, z) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  scene.add(pivot);
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2420, metalness: 0.6, roughness: 0.4 });
  addMesh(new THREE.BoxGeometry(0.95, 0.04, 0.04), iron, 0.42, 0, 0, 0, 0, 0, pivot);
  const tex = signTexture(["LIVERY & FEED"], { canvasW: 768, canvasH: 220, size: 62, bg: "#3a2412" });
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 0.5),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.68, side: THREE.DoubleSide }),
  );
  board.position.set(0.88, -0.4, 0.012);
  board.rotation.y = Math.PI;
  board.castShadow = true;
  pivot.add(board);
  const back = board.clone();
  back.position.z = -0.012;
  back.rotation.y = 0;
  pivot.add(back);
  swingingSign = pivot;
}

function silhouette(x, z, ry = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  scene.add(g);
  const mat = new THREE.MeshStandardMaterial({ color: 0x1c1410, roughness: 1 });
  addMesh(new THREE.CapsuleGeometry(0.16, 0.72, 4, 8), mat, 0, 1.05, 0, 0, 0, 0, g);
  addMesh(new THREE.SphereGeometry(0.12, 8, 8), mat, 0, 1.62, 0, 0, 0, 0, g);
  addMesh(new THREE.CylinderGeometry(0.15, 0.2, 0.1, 8), mat, 0, 1.74, 0, 0, 0, 0, g);
}

function yucca(x, z, s = 1) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x6a7a48, roughness: 0.85 });
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  scene.add(g);
  for (let i = 0; i < 9; i++) {
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.05 * s, 0.9 * s, 5), mat);
    const a = (i / 9) * Math.PI * 2;
    blade.position.set(Math.cos(a) * 0.12 * s, 0.4 * s, Math.sin(a) * 0.12 * s);
    blade.rotation.z = Math.cos(a) * 0.7;
    blade.rotation.x = Math.sin(a) * 0.7;
    blade.castShadow = true;
    g.add(blade);
  }
}

async function loadModel(file) {
  return loader.loadAsync(ASSET + file);
}

function fitModel(root, targetHeight) {
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const s = targetHeight / Math.max(size.y, 0.001);
  root.scale.setScalar(s);
  root.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(root);
  root.position.y -= box2.min.y;
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      if (o.material && o.material.roughness !== undefined) {
        o.material.roughness = Math.max(o.material.roughness ?? 0.6, 0.62);
        if (o.material.metalness !== undefined) o.material.metalness = Math.min(o.material.metalness ?? 0, 0.08);
      }
    }
  });
  return root;
}

function placeClone(src, x, z, ry, height) {
  const root = src.clone(true);
  fitModel(root, height);
  root.position.x = x;
  root.position.z = z;
  root.rotation.y = ry;
  scene.add(root);
  return root;
}

function prepareHorseTail(horse) {
  const tails = [];
  horse.updateMatrixWorld(true);
  horse.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const geo = o.geometry.clone();
    o.geometry = geo;
    const pos = geo.attributes.position;
    const src = pos.array.slice();
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = src[i * 3 + 1];
      const z = src[i * 3 + 2];
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const depth = Math.max(maxZ - minZ, 0.001);
    const height = Math.max(maxY - minY, 0.001);
    // Tail sits at the rear, above the hocks. Pick the Z end with fewer low vertices.
    const rearBand = depth * 0.2;
    let lowMin = 0;
    let lowMax = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = src[i * 3 + 1];
      const z = src[i * 3 + 2];
      if (y > minY + height * 0.42) continue;
      if (z < minZ + rearBand) lowMin++;
      if (z > maxZ - rearBand) lowMax++;
    }
    const tailAtMin = lowMin < lowMax;
    const idx = [];
    for (let i = 0; i < pos.count; i++) {
      const y = src[i * 3 + 1];
      const z = src[i * 3 + 2];
      const along = tailAtMin ? (minZ + rearBand - z) / rearBand : (z - (maxZ - rearBand)) / rearBand;
      if (along <= 0 || y < minY + height * 0.38) continue;
      idx.push(i, along);
    }
    tails.push({ pos, src, idx, axis: tailAtMin ? -1 : 1 });
  });
  horse.userData.tails = tails;
}

function dressTimber(root) {
  const wood = std(TEX.woodV, { color: 0xc8a57c, roughness: 0.86, bump: TEX.bump, bumpScale: 0.05 });
  const roof = std(TEX.roof, { color: 0xb08a68, roughness: 0.9, bump: TEX.bump, bumpScale: 0.03 });
  const dark = std(TEX.wood, { color: 0x6a4630, roughness: 0.88, bump: TEX.bump, bumpScale: 0.03 });
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const n = o.material.name || "";
    if (n.includes("roof")) o.material = roof;
    else if (n.includes("dark") || n.includes("iron")) o.material = dark;
    else if (n.includes("wood") || n.includes("trim") || n.includes("mill")) o.material = wood;
    o.castShadow = true;
    o.receiveShadow = true;
  });
}

function makeProceduralBarn(x, z, ry) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  scene.add(g);
  const wood = std(TEX.woodV, { color: 0xd2b08a, roughness: 0.84, bump: TEX.bump });
  const dark = std(TEX.wood, { color: 0x6a4a30, roughness: 0.86 });
  const roof = std(TEX.roof, { color: 0xc4a888, roughness: 0.9 });
  addMesh(new THREE.BoxGeometry(14.6, 4.2, 0.18), wood, 0, 2.1, 4.1, 0, 0, 0, g);
  addMesh(new THREE.BoxGeometry(0.18, 4.2, 8.2), wood, -7.3, 2.1, 0, 0, 0, 0, g);
  addMesh(new THREE.BoxGeometry(0.18, 4.2, 8.2), wood, 7.3, 2.1, 0, 0, 0, 0, g);
  addMesh(new THREE.BoxGeometry(14.6, 1.3, 0.16), wood, 0, 3.55, -4.1, 0, 0, 0, g);
  for (const px of [-7.1, -3.55, 0, 3.55, 7.1]) {
    addMesh(new THREE.BoxGeometry(0.18, 3.1, 0.18), dark, px, 1.55, -4.1, 0, 0, 0, g);
  }
  for (const px of [-5.3, -1.8, 1.8, 5.3]) {
    addMesh(new THREE.BoxGeometry(2.2, 1.35, 0.08), dark, px, 0.75, -4.15, 0, 0, 0, g);
  }
  addMesh(new THREE.BoxGeometry(8.2, 0.12, 5.2), roof, -2.3, 5.15, 0, 0, 0, 0.46, g);
  addMesh(new THREE.BoxGeometry(8.2, 0.12, 5.2), roof, 2.3, 5.15, 0, 0, 0, -0.46, g);
  addMesh(new THREE.BoxGeometry(1.4, 1.0, 0.08), dark, 0, 3.5, -4.18, 0, 0, 0, g);
  return g;
}

async function buildWorld() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 900),
    std(TEX.dirt, { roughness: 0.96, color: 0xc4a078, bump: TEX.bump, bumpScale: 0.06 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const streetMat = std(TEX.street, { roughness: 0.98, color: 0xd2b08a, bump: TEX.bump, bumpScale: 0.04 });
  const fremont = new THREE.Mesh(new THREE.PlaneGeometry(180, 11.2), streetMat);
  fremont.rotation.x = -Math.PI / 2;
  fremont.position.set(0, 0.025, 0);
  fremont.receiveShadow = true;
  scene.add(fremont);
  const allen = fremont.clone();
  allen.position.set(0, 0.025, 74);
  scene.add(allen);
  const third = new THREE.Mesh(new THREE.PlaneGeometry(10, 90), streetMat);
  third.rotation.x = -Math.PI / 2;
  third.position.set(-46, 0.025, 37);
  third.receiveShadow = true;
  scene.add(third);
  const fourth = third.clone();
  fourth.position.set(46, 0.025, 37);
  scene.add(fourth);

  boardwalk(0, -6.5, 156, true);
  boardwalk(0, 6.5, 156, true);
  boardwalk(0, 67.5, 156, true);
  boardwalk(0, 80.5, 156, true);

  // Fremont south side: Harwood | 18 ft lot | Fly boarding, gallery behind.
  // Lot runs x = -7.0 to -1.5.
  building({
    x: -11.7, z: 12.4, w: 9.2, d: 8.6, stories: 2, kind: "wood", facing: "north",
    paint: 0xc8aa88, sign: { lines: ["HARWOOD HOUSE"], size: 64 }, name: "Harwood",
  });
  building({
    x: 3.9, z: 12.6, w: 10.6, d: 8.8, stories: 2, kind: "wood", facing: "north",
    paint: 0xd2b898, sign: { lines: ["FLY'S BOARDING HOUSE"], size: 50 }, name: "Fly boarding",
  });
  building({
    x: 4.2, z: 23.2, w: 8.4, d: 7.0, stories: 1, kind: "wood", facing: "north",
    porch: false, paint: 0xcbb496,
    sign: { lines: ["FLY'S PHOTOGRAPH GALLERY"], size: 40, w: 7.2 }, name: "Fly gallery",
  });
  building({
    x: 16.4, z: 12.2, w: 8.2, d: 7.6, stories: 1, kind: "adobe", facing: "north",
    sign: { lines: ["ASSAY OFFICE"], size: 58 }, name: "Assay",
  });
  building({
    x: 27.2, z: 12.4, w: 9.0, d: 8.0, stories: 1, kind: "wood", facing: "north",
    sign: { lines: ["FEED STORE"], size: 58 },
  });

  building({
    x: -28.5, z: -12.6, w: 11, d: 8.2, stories: 1, kind: "wood", facing: "south",
    sign: { lines: ["FEED & GRAIN"], size: 60 },
  });
  building({
    x: -15.2, z: -12.8, w: 10.2, d: 8.4, stories: 2, kind: "wood", facing: "south",
    sign: { lines: ["BOARDING"], size: 62 },
  });
  building({
    x: -2.6, z: -12.4, w: 9.6, d: 8.0, stories: 1, kind: "adobe", facing: "south",
    sign: { lines: ["CITY BAKERY"], size: 58 },
  });
  building({
    x: 10.2, z: -12.7, w: 10.6, d: 8.4, stories: 2, kind: "wood", facing: "south",
    sign: { lines: ["FREMONT HOUSE"], size: 52 },
  });
  building({
    x: 23.4, z: -12.5, w: 9.8, d: 8.2, stories: 1, kind: "wood", facing: "south",
    sign: { lines: ["DRY GOODS"], size: 60 },
  });

  // O.K. Corral office on Allen Street: two-story adobe, periods in the name.
  building({
    x: 4.5, z: 86.8, w: 12.4, d: 9.2, stories: 2, kind: "adobe", facing: "north",
    sign: { lines: ["O.K. CORRAL", "LIVERY AND FEED STABLE"], size: 56, h: 1.35, w: 9.2, bg: "#2c1a0e", fg: "#ffe7b0" },
  });
  building({
    x: -12.4, z: 86.4, w: 10.2, d: 8.4, stories: 1, kind: "wood", facing: "north",
    sign: { lines: ["WELLS FARGO"], size: 56 },
  });
  building({
    x: 20.6, z: 86.6, w: 11, d: 8.6, stories: 2, kind: "wood", facing: "north",
    sign: { lines: ["LODGING"], size: 60 },
  });
  building({
    x: -10.5, z: 62.4, w: 10.4, d: 8.0, stories: 1, kind: "wood", facing: "south",
    sign: { lines: ["LIVERY & FEED"], size: 54 },
  });
  building({
    x: 18.5, z: 62.2, w: 9.6, d: 7.8, stories: 1, kind: "adobe", facing: "south",
    sign: { lines: ["HARNESS SHOP"], size: 52 },
  });

  const lot = new THREE.Mesh(
    new THREE.PlaneGeometry(5.5, 18),
    std(TEX.dirt, { color: 0xb08960, roughness: 1, bump: TEX.bump, bumpScale: 0.08 }),
  );
  lot.rotation.x = -Math.PI / 2;
  lot.position.set(-4.25, 0.04, 15.2);
  lot.receiveShadow = true;
  scene.add(lot);
  const plankMat = std(TEX.plank, { color: 0x8a6844, roughness: 0.9 });
  addMesh(new THREE.BoxGeometry(1.6, 0.05, 0.22), plankMat, -5.4, 0.06, 9.2, 0, 0.4, 0);
  addMesh(new THREE.BoxGeometry(1.1, 0.04, 0.18), plankMat, -3.1, 0.055, 12.6, 0, -0.7, 0);
  addMesh(new THREE.BoxGeometry(0.9, 0.04, 0.16), plankMat, -5.0, 0.05, 17.4, 0, 1.1, 0);

  hitchRail(-16, 8.3, 5);
  hitchRail(14, 8.3, 5);
  hitchRail(2, 66.6, 6);
  trough(-5.5, 36, 0.15);
  trough(12, 42, -0.25);
  trough(1.5, 52, 0.1);

  lampPost(-24, 7.3);
  lampPost(-10, 7.3);
  lampPost(4, 7.3);
  lampPost(18, 7.3);
  lampPost(-12, 66.9);
  lampPost(8, 66.9);
  lampPost(-4.2, 30);

  const poles = [];
  for (let x = -64; x <= 64; x += 21) {
    telegraphPole(x, -8.7);
    poles.push(new THREE.Vector3(x, 0, -8.7));
  }
  for (let i = 0; i < poles.length - 1; i++) {
    saggingWire(poles[i], poles[i + 1], 6.85, 0.72);
    saggingWire(poles[i], poles[i + 1], 6.35, 0.64);
  }

  makeMountains();
  makeDust();
  makeLightShafts();
  makeFlag(-15.8, 4.6, 7.6);
  makeCloth(6.4, 2.15, 7.15);
  makeSwingingSign(3.9, 3.55, 7.4);

  for (let i = 0; i < 6; i++) makeTumbleweed(-34 + i * 12, 16 + (i % 3) * 9);
  for (let i = 0; i < 9; i++) makeBird("bird");
  for (let i = 0; i < 6; i++) makeBird("bat");

  silhouette(-52, 1.6, 0.3);
  silhouette(54, -1.8, -0.5);
  silhouette(22, 70.5, 1.1);

  for (const [x, z, s] of [[-38, 22, 1], [36, -20, 0.8], [-30, 58, 1.1], [34, 50, 0.9], [-42, -18, 0.7]]) {
    yucca(x, z, s);
  }

  const hayMat = std(TEX.wood, { roughness: 0.95, color: 0xe0c070 });
  for (const [x, z] of [[-8, 40], [-6.4, 41.1], [16, 48], [17.3, 49]]) {
    addMesh(new THREE.CylinderGeometry(0.72, 0.78, 0.68, 12), hayMat, x, 0.34, z);
  }

  const files = {
    bay: "bay-horse.glb", brown: "brown-horse.glb", black: "black-horse.glb",
    palomino: "palomino-horse.glb", buckskin: "buckskin-horse.glb", mustang: "mustang-horse.glb",
    cart: "horse-cart.glb", wagon: "covered-pioneer-wagon.glb", coach: "western-stagecoach.glb",
    cactus: "cactus.glb", pear: "prickly-pear-cactus.glb",
    bale: "hay-bale.glb", barrel: "wooden-barrel.glb",
    barn: "livery-barn.glb", mill: "wooden-windmill.glb",
  };
  const loaded = {};
  await Promise.all(Object.entries(files).map(async ([k, f]) => {
    try {
      loaded[k] = (await loadModel(f)).scene;
    } catch (err) {
      console.warn("Missing asset", f, err);
      loaded[k] = null;
    }
  }));

  const horseSpecs = [
    ["bay", 1.8, 37, 0.5],
    ["brown", 8.2, 43, -1.0],
    ["black", -2.4, 47, 2.1],
    ["palomino", 14.5, 35, 0.7],
    ["buckskin", 11.2, 51, -2.3],
    ["mustang", -6.5, 54, 1.4],
  ];
  for (const [key, x, z, ry] of horseSpecs) {
    if (!loaded[key]) continue;
    const h = placeClone(loaded[key], x, z, ry, 1.68);
    h.userData.baseY = h.position.y;
    h.userData.phase = Math.random() * 10;
    h.userData.ry = ry;
    prepareHorseTail(h);
    horses.push(h);
  }

  if (loaded.barn) {
    const barn = placeClone(loaded.barn, 6.5, 46.5, Math.PI, 6.2);
    dressTimber(barn);
    colliders.push({ minX: -1.2, maxX: 14.2, minZ: 40.2, maxZ: 52.8 });
  } else makeProceduralBarn(6.5, 46.5, Math.PI);

  if (loaded.mill) {
    const mill = placeClone(loaded.mill, 24, 48, 0.3, 10.2);
    dressTimber(mill);
    mill.traverse((o) => { if (o.name === "Rotor") windmillRotor = o; });
    if (windmillRotor) {
      // Blades were exported in tower space. Rebase them onto the hub so the wheel turns in place.
      const hub = windmillRotor.position.clone();
      for (const blade of windmillRotor.children) blade.position.sub(hub);
    }
  }
  // Keep a second wheel only if the modeled mill failed to load.
  if (!loaded.mill) makeWoodenWindmill(-22, 44);

  if (loaded.wagon) {
    placeClone(loaded.wagon, -16, 56, 0.8, 2.7);
    placeClone(loaded.wagon, -22, 8.6, 1.55, 2.55);
  }
  if (loaded.cart) {
    placeClone(loaded.cart, 16, 8.8, -1.2, 2.3);
    placeClone(loaded.cart, 28, -8.4, 0.4, 2.15);
  }
  if (loaded.coach) {
    placeClone(loaded.coach, 18, 68.5, 1.35, 2.55);
    placeClone(loaded.coach, 8, -8.2, -1.45, 2.45);
  }

  // The scanned fence mesh is ~20k triangles per bay. A built rail fence keeps the yard readable and cheap.
  makeRailFence(-10, 29.0, -7.4, 29.0);
  makeRailFence(-1.0, 29.0, 22.2, 29.0);
  makeRailFence(-10, 60.2, 1.6, 60.2);
  makeRailFence(10.4, 60.2, 22.2, 60.2);
  makeRailFence(-11.2, 31, -11.2, 58.4);
  makeRailFence(23.4, 31, 23.4, 58.4);

  if (loaded.bale) {
    for (const [x, z, h] of [[-7.5, 41.5, 0.62], [-6.2, 42.4, 0.62], [15.5, 49.2, 0.58], [3.2, 33.5, 0.55]]) {
      placeClone(loaded.bale, x, z, Math.random(), h);
    }
  }
  if (loaded.barrel) {
    placeClone(loaded.barrel, -14.5, 8.5, 0.2, 0.88);
    placeClone(loaded.barrel, 9.5, 8.4, 1.1, 0.88);
    placeClone(loaded.barrel, 1.2, 66.2, 0.4, 0.88);
    placeClone(loaded.barrel, -5.6, 11.4, 0.5, 0.82);
    placeClone(loaded.barrel, -2.6, 20.5, 1.4, 0.78);
  }
  for (let i = 0; i < 12; i++) {
    const x = -72 + hash(i + 3) * 144;
    const z = (hash(i + 8) > 0.5 ? 1 : -1) * (30 + hash(i + 11) * 48);
    const model = i % 3 === 0 ? loaded.cactus : loaded.pear;
    if (model) placeClone(model, x, z, hash(i) * 6, 1.2 + hash(i + 2) * 1.1);
  }
}

function makeRailFence(x0, z0, x1, z1) {
  const wood = std(TEX.wood, { color: 0xc4a078, roughness: 0.88, bump: TEX.bump, bumpScale: 0.03 });
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.round(len / 2.05));
  const yaw = Math.atan2(dx, dz);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + dx * t;
    const z = z0 + dz * t;
    addMesh(new THREE.BoxGeometry(0.12, 1.28, 0.12), wood, x, 0.64, z);
  }
  for (const y of [0.52, 0.98]) {
    const rail = addMesh(new THREE.BoxGeometry(0.07, 0.08, len), wood, (x0 + x1) / 2, y, (z0 + z1) / 2);
    rail.rotation.y = yaw;
  }
}

function makeWoodenWindmill(x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  scene.add(g);
  const wood = std(TEX.wood, { color: 0x9a7048 });
  const bladeMat = std(TEX.wood, { color: 0xc4a070, roughness: 0.7, side: THREE.DoubleSide });
  const h = 9.0;
  for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    const leg = addMesh(new THREE.BoxGeometry(0.1, h, 0.1), wood, sx * 0.8, h / 2, sz * 0.8, 0, 0, 0, g);
    leg.rotation.z = -sx * 0.07;
    leg.rotation.x = sz * 0.07;
  }
  for (const y of [2, 4, 6, 8]) {
    addMesh(new THREE.BoxGeometry(1.6 - y * 0.05, 0.06, 0.06), wood, 0, y, 0.65, 0, 0, 0, g);
    addMesh(new THREE.BoxGeometry(0.06, 0.06, 1.6 - y * 0.05), wood, 0.65, y, 0, 0, 0, 0, g);
  }
  const rotor = new THREE.Group();
  rotor.position.set(0, 9.2, 0.55);
  g.add(rotor);
  for (let i = 0; i < 16; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.55, 0.03), bladeMat);
    const a = (i / 16) * Math.PI * 2;
    blade.position.set(Math.sin(a) * 0.9, Math.cos(a) * 0.9, 0);
    blade.rotation.z = -a;
    blade.rotation.y = 0.32;
    blade.castShadow = true;
    rotor.add(blade);
  }
  addMesh(new THREE.BoxGeometry(0.04, 0.65, 0.85), bladeMat, 0, 9.2, -1.15, 0, 0, 0, g);
  if (!windmillRotor) windmillRotor = rotor;
  else g.userData.rotor = rotor;
  g.userData.rotor = rotor;
  scene.userData.extraMill = g;
}

function applyTime(index, rebuildEnv = true) {
  state.timeIndex = index;
  const tod = TIMES[index];
  $("todBtn").textContent = tod.label;

  const phi = THREE.MathUtils.degToRad(90 - tod.elevation);
  const theta = THREE.MathUtils.degToRad(tod.azimuth);
  sunDir.setFromSphericalCoords(1, phi, theta);
  sky.sunPosition.value.copy(sunDir);
  sky.mieCoefficient.value = tod.mie;
  sky.rayleigh.value = tod.rayleigh;
  sky.cloudCoverage.value = tod.clouds;
  sky.cloudDensity.value = 0.48;
  if (sky.showSunDisc) sky.showSunDisc.value = tod.elevation > 0;

  sunLight.position.copy(sunDir).multiplyScalar(180);
  sunLight.color.set(tod.sunColor);
  sunLight.intensity = tod.sunIntensity;
  hemi.color.set(tod.hemiSky);
  hemi.groundColor.set(tod.hemiGround);
  hemi.intensity = tod.hemiIntensity;
  fillLight.intensity = tod.fill;
  scene.fog.color.set(tod.fog);
  scene.fog.density = tod.fogDensity;
  renderer.toneMappingExposure = tod.exposure;

  for (const l of lampLights) l.intensity = tod.lamp * 5.2;
  for (const m of lampMats) m.emissiveIntensity = 0.35 + tod.lamp * 1.8;
  for (const m of windowMats) m.emissiveIntensity = tod.window;

  if (rebuildEnv && pmrem) {
    sky.showSunDisc.value = false;
    envScene.add(sky);
    envRT = pmrem.fromScene(envScene, 0, 0.1, 1000, { renderTarget: envRT });
    scene.environment = envRT.texture;
    if (scene.environmentIntensity !== undefined) scene.environmentIntensity = 0.32;
    sky.showSunDisc.value = tod.elevation > 0;
    scene.add(sky);
  }
}

function setupFlythrough() {
  const pts = [
    new THREE.Vector3(34, 2.55, 0.15),
    new THREE.Vector3(22, 2.4, 0.05),
    new THREE.Vector3(10, 2.3, 0.2),
    new THREE.Vector3(1.2, 2.22, 1.4),
    new THREE.Vector3(-4.2, 2.15, 7.4),
    new THREE.Vector3(-4.15, 2.18, 15.5),
    new THREE.Vector3(-2.2, 2.3, 26),
    new THREE.Vector3(3.8, 2.42, 36),
    new THREE.Vector3(8.2, 2.48, 46),
    new THREE.Vector3(6.2, 2.42, 58),
    new THREE.Vector3(4.6, 2.5, 70),
    new THREE.Vector3(4.4, 2.55, 78.5),
    new THREE.Vector3(16, 2.55, 72),
    new THREE.Vector3(18, 2.4, 50),
    new THREE.Vector3(16, 2.35, 34),
    new THREE.Vector3(-4.2, 2.25, 18),
    new THREE.Vector3(-4.2, 2.2, 8),
    new THREE.Vector3(6, 2.3, 0.4),
  ];
  flyCurve = new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.28);
}

function updateFly() {
  if (!state.flyStarted) state.flyStarted = performance.now();
  state.flyT = (performance.now() - state.flyStarted) / 1000;
  const u = Math.min(state.flyT / state.flyDuration, 1);
  const p = flyCurve.getPointAt(u);
  const ahead = flyCurve.getPointAt(Math.min(u + 0.02, 1));
  camera.position.copy(p);
  if (ahead.distanceToSquared(p) < 0.01) {
    const back = flyCurve.getPointAt(Math.max(u - 0.02, 0));
    camera.lookAt(p.x + (p.x - back.x), p.y - 0.2, p.z + (p.z - back.z));
  } else {
    camera.lookAt(ahead.x, ahead.y - 0.25, ahead.z);
  }
  if (u >= 1 && !state.roam) {
    state.roam = true;
    const e = new THREE.Euler().setFromQuaternion(camera.quaternion, "YXZ");
    state.yaw = e.y;
    state.pitch = e.x;
    $("hint").textContent = "WASD to walk, mouse to look. Time of day and sound are in the corner.";
    $("titleBlock").style.opacity = "0.88";
  }
}

function updateRoam(dt) {
  const speed = (state.keys.has("ShiftLeft") || state.keys.has("ShiftRight") ? 9 : 4.2) * dt;
  const forward = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
  const right = new THREE.Vector3(Math.cos(state.yaw), 0, -Math.sin(state.yaw));
  const prev = camera.position.clone();
  if (state.keys.has("KeyW") || state.keys.has("ArrowUp")) camera.position.addScaledVector(forward, speed);
  if (state.keys.has("KeyS") || state.keys.has("ArrowDown")) camera.position.addScaledVector(forward, -speed);
  if (state.keys.has("KeyA") || state.keys.has("ArrowLeft")) camera.position.addScaledVector(right, -speed);
  if (state.keys.has("KeyD") || state.keys.has("ArrowRight")) camera.position.addScaledVector(right, speed);
  camera.position.addScaledVector(forward, -state.touchMove.y * speed);
  camera.position.addScaledVector(right, state.touchMove.x * speed);
  const blocked = colliders.some((c) => (
    camera.position.x > c.minX && camera.position.x < c.maxX &&
    camera.position.z > c.minZ && camera.position.z < c.maxZ
  ));
  if (blocked) camera.position.copy(prev);
  camera.position.y = 1.7;
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -80, 80);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -70, 100);
  camera.quaternion.setFromEuler(new THREE.Euler(state.pitch, state.yaw, 0, "YXZ"));
}

function updateLife(t, dt) {
  if (windmillRotor) windmillRotor.rotation.z += dt * 0.9;
  const extra = scene.userData.extraMill;
  if (extra?.userData.rotor && extra.userData.rotor !== windmillRotor) {
    extra.userData.rotor.rotation.z += dt * 0.75;
  }
  if (swingingSign) swingingSign.rotation.z = Math.sin(t * 1.3) * 0.12;
  for (const h of horses) {
    const p = h.userData.phase;
    h.position.y = h.userData.baseY + Math.sin(t * 1.4 + p) * 0.014;
    h.rotation.y = h.userData.ry + Math.sin(t * 0.35 + p) * 0.05;
    h.rotation.z = Math.sin(t * 0.9 + p) * 0.012;
    if (h.userData.tails) {
      const sway = Math.sin(t * 2.6 + p) * 0.045;
      const lift = Math.sin(t * 1.8 + p) * 0.012;
      for (const tail of h.userData.tails) {
        const { pos, src, idx } = tail;
        for (let k = 0; k < idx.length; k += 2) {
          const i = idx[k];
          const along = idx[k + 1];
          const w = along * along;
          pos.array[i * 3] = src[i * 3] + sway * w;
          pos.array[i * 3 + 1] = src[i * 3 + 1] + lift * w;
          pos.array[i * 3 + 2] = src[i * 3 + 2];
        }
        pos.needsUpdate = true;
      }
    }
  }
  for (const w of tumbleweeds) {
    w.position.x += w.userData.speed * dt;
    w.position.z += Math.sin(t + w.position.x) * 0.4 * dt;
    w.rotation.x += w.userData.spin * dt;
    w.rotation.z += w.userData.spin * 0.7 * dt;
    w.position.y = 0.42 + Math.abs(Math.sin(t * 2 + w.position.x)) * 0.16;
    if (w.position.x > 52) w.position.x = -52;
  }
  const dusk = state.timeIndex === 2;
  for (const b of birds) {
    const u = b.userData;
    u.phase += dt * u.speed * (dusk && u.kind === "bat" ? 1.6 : 1);
    const flap = Math.sin(t * (u.kind === "bat" ? 14 : 8) + u.phase) * 0.7;
    u.wingL.rotation.z = flap;
    u.wingR.rotation.z = -flap;
    b.position.set(
      Math.cos(u.phase) * u.radius,
      u.height + Math.sin(u.phase * 2) * 1.2,
      Math.sin(u.phase) * u.radius * 0.7 + 20,
    );
    b.rotation.y = -u.phase;
    b.visible = dusk ? u.kind === "bat" || Math.sin(t) > -0.2 : u.kind === "bird";
  }
  const shafts = scene.userData.shafts;
  if (shafts) {
    const dusk = state.timeIndex === 2;
    shafts.visible = !dusk;
    const origin = camera.position;
    shafts.children.forEach((shaft, i) => {
      const dist = 10 + i * 5.5;
      shaft.position.set(
        origin.x + sunDir.x * dist,
        4.2 + Math.sin(t * 0.15 + shaft.userData.phase) * 0.3,
        origin.z + sunDir.z * dist,
      );
      shaft.lookAt(origin.x, 2.2, origin.z);
      shaft.material.opacity = (state.timeIndex === 0 ? 0.03 : 0.055) * (0.75 + Math.sin(t * 0.4 + i) * 0.25);
    });
  }
  if (dust) {
    const pos = dust.geometry.attributes.position;
    const seeds = dust.userData.seeds;
    for (let i = 0; i < seeds.length; i++) {
      pos.array[i * 3] += seeds[i].vx * dt * 2.2;
      pos.array[i * 3 + 1] += seeds[i].vy * dt;
      pos.array[i * 3 + 2] += seeds[i].vz * dt;
      if (pos.array[i * 3] > 48) pos.array[i * 3] = -48;
      if (pos.array[i * 3 + 1] > 8) pos.array[i * 3 + 1] = 0.4;
      if (pos.array[i * 3 + 1] < 0.2) pos.array[i * 3 + 1] = 7.5;
    }
    pos.needsUpdate = true;
    dust.position.copy(camera.position);
    dust.position.y = 0;
  }
  const tod = TIMES[state.timeIndex];
  lampLights.forEach((l, i) => {
    const flick = 0.86 + Math.sin(t * 11 + i * 2.1) * 0.08 + Math.sin(t * 23 + i) * 0.05;
    l.intensity = tod.lamp * 5.2 * flick;
  });
  windowMats.forEach((m, i) => {
    const flick = 0.92 + Math.sin(t * 7 + i) * 0.06;
    m.emissiveIntensity = tod.window * flick;
  });
}

function setupInput() {
  const canvas = renderer.domElement;
  canvas.addEventListener("click", () => {
    ambience.start();
    if (state.roam) canvas.requestPointerLock?.();
  });
  document.addEventListener("pointerlockchange", () => {
    state.pointerLocked = document.pointerLockElement === canvas;
  });
  document.addEventListener("mousemove", (e) => {
    if (!state.roam || !state.pointerLocked) return;
    state.yaw -= e.movementX * 0.0022;
    state.pitch -= e.movementY * 0.0022;
    state.pitch = THREE.MathUtils.clamp(state.pitch, -1.2, 1.2);
  });
  window.addEventListener("keydown", (e) => {
    state.keys.add(e.code);
    if (e.code === "KeyT") cycleTime();
    if (e.code === "KeyM") toggleMute();
  });
  window.addEventListener("keyup", (e) => state.keys.delete(e.code));

  $("todBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    ambience.start();
    cycleTime();
  });
  $("muteBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    ambience.start();
    toggleMute();
  });

  const touch = $("touch");
  if (matchMedia("(pointer: coarse)").matches) touch.classList.add("show");
  const stick = $("stick");
  const knob = $("knob");
  let stickId = null;
  stick.addEventListener("pointerdown", (e) => {
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    ambience.start();
  });
  stick.addEventListener("pointermove", (e) => {
    if (stickId !== e.pointerId) return;
    const r = stick.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    state.touchMove.x = x;
    state.touchMove.y = y;
    knob.style.transform = `translate(${x * 28}px, ${y * 28}px)`;
  });
  const endStick = (e) => {
    if (stickId !== e.pointerId) return;
    stickId = null;
    state.touchMove.x = 0;
    state.touchMove.y = 0;
    knob.style.transform = "";
  };
  stick.addEventListener("pointerup", endStick);
  stick.addEventListener("pointercancel", endStick);

  const look = $("lookPad");
  let lookId = null, lx = 0, ly = 0;
  look.addEventListener("pointerdown", (e) => {
    lookId = e.pointerId;
    lx = e.clientX; ly = e.clientY;
    ambience.start();
    if (!state.roam) {
      state.flyStarted = performance.now() - state.flyDuration * 1000;
      state.flyT = state.flyDuration;
    }
  });
  look.addEventListener("pointermove", (e) => {
    if (lookId !== e.pointerId || !state.roam) return;
    state.yaw -= (e.clientX - lx) * 0.005;
    state.pitch -= (e.clientY - ly) * 0.005;
    state.pitch = THREE.MathUtils.clamp(state.pitch, -1.2, 1.2);
    lx = e.clientX; ly = e.clientY;
  });
  look.addEventListener("pointerup", () => { lookId = null; });
}

function cycleTime() {
  applyTime((state.timeIndex + 1) % TIMES.length, true);
}

function toggleMute() {
  ambience.setMuted(!ambience.isMuted());
  $("muteBtn").textContent = ambience.isMuted() ? "Muted" : "Sound on";
}

function setupPost() {
  renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const color = scenePass.getTextureNode("output");
  const depth = scenePass.getTextureNode("depth");

  let composed = color;
  const useRays = renderer.backend?.isWebGPUBackend === true;
  if (useRays) {
    try {
      const rays = godrays(depth, camera, sunLight);
      rays.raymarchSteps.value = 24;
      const blurred = bilateralBlur(rays.getTextureNode());
      composed = depthAwareBlend(color, blurred.getTextureNode(), depth, camera, {
        blendColor: uniform(new THREE.Color(0xffc090)),
        edgeRadius: uniform(2),
        edgeStrength: uniform(1.1),
      });
    } catch (err) {
      console.warn("God rays unavailable", err);
    }
  }

  const bloomPass = bloom(composed, 0.28, 0.48, 0.72);
  bloomPass.strength.value = 0.28;
  let out = composed.add(bloomPass);
  out = film(out, 0.038);

  const v = uv().sub(0.5).length();
  const vig = smoothstep(1.02, 0.38, v).mul(0.22).add(0.78);
  renderPipeline.outputNode = vec4(out.rgb.mul(vig), out.a);
}

async function webgpuCanPresent() {
  if (!navigator.gpu) return false;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return false;
    const device = await adapter.requestDevice();
    const probe = document.createElement("canvas");
    probe.width = 16;
    probe.height = 16;
    const ctx = probe.getContext("webgpu");
    if (!ctx) {
      device.destroy();
      return false;
    }
    ctx.configure({
      device,
      format: navigator.gpu.getPreferredCanvasFormat(),
      alphaMode: "opaque",
    });
    const texture = ctx.getCurrentTexture();
    const ok = !!texture;
    device.destroy();
    return ok;
  } catch (err) {
    console.warn("WebGPU present probe failed, using WebGL2.", err);
    return false;
  }
}

async function init() {
  const params = new URLSearchParams(location.search);
  const forceWebGL = params.has("webgl") || !(await webgpuCanPresent());
  renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.15));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  if (renderer.shadowMap) renderer.shadowMap.type = THREE.PCFShadowMap;
  document.body.appendChild(renderer.domElement);
  await renderer.init();

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xd49262, 0.00085);
  camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 12000);
  camera.position.set(34, 2.55, 0.15);

  sky = new SkyMesh();
  sky.scale.setScalar(8000);
  sky.cloudElevation.value = 0.45;
  scene.add(sky);
  renderer.setClearColor(0x1a0c08, 1);

  sunLight = new THREE.DirectionalLight(0xffb06a, 3.1);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 4;
  sunLight.shadow.camera.far = 280;
  sunLight.shadow.camera.left = -72;
  sunLight.shadow.camera.right = 72;
  sunLight.shadow.camera.top = 72;
  sunLight.shadow.camera.bottom = -72;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.04;
  if (sunLight.shadow.intensity !== undefined) sunLight.shadow.intensity = 0.92;
  scene.add(sunLight);
  scene.add(sunLight.target);

  hemi = new THREE.HemisphereLight(0xffc8a0, 0x6a4430, 0.7);
  scene.add(hemi);
  fillLight = new THREE.DirectionalLight(0xffd2b0, 0.18);
  fillLight.position.set(40, 8, -20);
  scene.add(fillLight);

  TEX = makeTextures();
  await buildWorld();
  setupFlythrough();

  pmrem = new THREE.PMREMGenerator(renderer);
  envScene = new THREE.Scene();
  applyTime(1, true);

  setupPost();
  setupInput();

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  $("load").style.display = "none";
  clock.connect(document);
  state.flyStarted = performance.now();
  renderer.setAnimationLoop(frame);

  window.__okcorral = {
    get fps() { return state.fps; },
    get roam() { return state.roam; },
    cycleTime,
    skipFly() {
      state.flyStarted = performance.now() - state.flyDuration * 1000;
      state.flyT = state.flyDuration;
    },
    debug() {
      return {
        children: scene.children.length,
        cam: camera.position.toArray(),
        exposure: renderer.toneMappingExposure,
        backend: renderer.backend?.constructor?.name || "unknown",
        fps: state.fps,
        triangles: renderer.info?.render?.triangles ?? null,
        calls: renderer.info?.render?.calls ?? null,
        time: TIMES[state.timeIndex].id,
      };
    },
    look(x, y, z, tx, ty, tz) {
      state.roam = true;
      state.flyT = state.flyDuration;
      state.flyStarted = performance.now() - state.flyDuration * 1000;
      camera.position.set(x, y, z);
      camera.lookAt(tx, ty, tz);
      const e = new THREE.Euler().setFromQuaternion(camera.quaternion, "YXZ");
      state.yaw = e.y;
      state.pitch = e.x;
    },
  };
}

function frame() {
  clock.update();
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.getElapsed();
  const now = performance.now();
  const realDt = state.lastFrame ? (now - state.lastFrame) / 1000 : dt;
  state.lastFrame = now;
  if (!state.roam) updateFly();
  else updateRoam(dt);
  updateLife(t, dt);
  ambience.update(dt);
  sunLight.target.position.set(camera.position.x, 0, camera.position.z);
  sunLight.target.updateMatrixWorld();

  if (new URLSearchParams(location.search).has("raw")) renderer.render(scene, camera);
  else renderPipeline.render();

  state.frames++;
  state.fpsAccum += realDt;
  if (state.fpsAccum >= 0.5) {
    state.fps = state.frames / state.fpsAccum;
    state.frames = 0;
    state.fpsAccum = 0;
    window.__okcorralFps = state.fps;
  }
}

init().catch((err) => {
  console.error(err);
  $("load").style.display = "none";
  $("fail").style.display = "flex";
  $("fail").textContent = "The scene could not start. " + (err && err.message ? err.message : "");
});
