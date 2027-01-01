// 幫 Q 版角色（public/assets/characters/chibi/*.glb，沒有骨架）加上骨架，並把 Quaternius Universal Animation Library
// （CC0）的動作轉過去，輸出成一般的帶骨架動畫 glb：public/assets/characters/chibi-rigged/（每個角色 1 個 mesh、頂點色、1 個 draw call）。
//   node scripts/bake-chibi-rig.mjs <放 UAL1_Standard.glb、UAL2_Standard.glb 的資料夾>
// 動作檔可以從 https://github.com/Sunghwan0112/spritecast 的 skills/spritecast/motions/quaternius/ 取得（或 quaternius.com）。
//
// 做法：
// - 零件（連通的三角形）和 assets-src/prisma-render/chibi-*.json 的零件配對，每個零件整塊跟著一根骨頭（剛體，不會變形）
// - Q 版的比例和真人差很多（頭大、手腳短），所以不直接抄骨頭角度，而是抄「手、腳相對肩膀、髖部的位置」再用 IK 解手肘；
//   手會避開大頭和身體，腳不會踩進地面；武器的方向照原動作手握的方向
// - Q 版模型的武器在 +x 側，原動作的右手在 −x 側，所以動作左右鏡射
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, prune, quantize, resample, weld } from '@gltf-transform/functions';

const SRC = 'public/assets/characters/chibi';
const JSON_DIR = 'assets-src/prisma-render';
const OUT = 'public/assets/characters/chibi-rigged';
const FPS = 30;
const UNIT = 1000;

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();

// ───────── 骨架（公尺，原檔座標；+x 側是拿武器的手 A，−x 側是 B）─────────
const HIP_Y = 0.306;
const ANKLE_Y = 0.108;
const JOINT = {
  hips: V(0, HIP_Y, 0),
  torso: V(0, HIP_Y, 0),
  head: V(0, 0.6, 0),
  cape: V(0, 0.6, -0.1),
  upperA: V(0.178, 0.586, 0),
  foreA: V(0.372, 0.42, 0.048),
  handA: V(0.442, 0.326, 0.078),
  legA: V(0.114, HIP_Y, 0),
  footA: V(0.114, ANKLE_Y, 0.012),
};
for (const b of ['upper', 'fore', 'hand', 'leg', 'foot']) JOINT[`${b}B`] = JOINT[`${b}A`].clone().setX(-JOINT[`${b}A`].x);
const PARENT = { hips: null, torso: 'hips', head: 'torso', cape: 'torso', upperA: 'torso', foreA: 'upperA', handA: 'foreA', upperB: 'torso', foreB: 'upperB', handB: 'foreB', legA: null, legB: null, footA: null, footB: null };
const BONES = Object.keys(PARENT);

const HEAD_PART = /^(head|ear|eye|brow|blush|nose|mouth|helmet|plume|hair|fringe|headband|hood|mask|sideLock|hat|veil|circlet|horn|beard|moustache)/;
const HELD = /^(sword|dagger|staff|mace|shield|holyBook|book|axe)/;
const HELD_B = /^(shield|holyBook|book)/;
function boneOf(name) {
  if (HELD.test(name)) return HELD_B.test(name) ? 'handB' : 'handA';
  const side = name.endsWith('Left') ? 'B' : 'A';
  if (/^(puffSleeve|sleeve)(Right|Left)$/.test(name)) return `upper${side}`;
  if (/^(forearm|wristWrap)/.test(name)) return `fore${side}`;
  if (/^hand(Right|Left)$/.test(name)) return `hand${side}`;
  if (/^leg(Right|Left)$/.test(name)) return `leg${side}`;
  if (/^(bootTop|shoe)/.test(name)) return `foot${side}`;
  if (/^cape$/.test(name)) return 'cape';
  if (HEAD_PART.test(name)) return 'head';
  return 'torso';
}

// ───────── 要烤哪些動作 ─────────
// from：[檔, clip, 開始秒, 結束秒]；time：輸出長度（秒）；loop：頭尾相接；weapon：武器跟著手的程度（0＝保持直立、1＝完全照原動作）
// stride：腳步放大、lean／turn：上身傾斜／轉身的倍率、crouch：蹲低的倍率、home：手靠近原本張開位置的程度、cape：披風飄起的角度
const LOCO = {
  Walk: { from: [1, 'Walk_Loop'], time: 0.72, loop: true, weapon: 0.12, stride: 1.4, cape: 0.2, home: 0.55 },
  Run: { from: [1, 'Jog_Fwd_Loop'], time: 0.6, loop: true, weapon: 0.18, stride: 1.5, cape: 0.38, home: 0.45, lean: 0.7 },
  Hit: { from: [1, 'Hit_Chest'], time: 0.35, weapon: 0.15, cape: 0.15, lean: 1.3, home: 0.4 },
  Death: { from: [1, 'Death01'], time: 1.0, weapon: 0.35, cape: 0.02, home: 0.5 },
};
const IDLE = { from: [1, 'Idle_Loop'], loop: true, weapon: 0.06, cape: 0.05, home: 0.7 };
// 攻擊 0.63 秒＝config.characterModels.attackAnimTime 0.45 × 播放速度 1.4
const A = 0.63;
const SWING = { lean: 0.35, turn: 0.75, crouch: 0.5 };
const slash = {
  A: { from: [2, 'Sword_Regular_A', 0.12, 0.4], time: A, weapon: 1, cape: 0.3, ...SWING },
  B: { from: [2, 'Sword_Regular_B', 0.1, 0.45], time: A, weapon: 1, cape: 0.3, ...SWING },
  C: { from: [2, 'Sword_Regular_C', 0.3, 0.95], time: A, weapon: 1, cape: 0.35, ...SWING },
};
// 施法：抬手 → 射出。巫師不鏡射，變成拿法杖的手往前（法杖往前傾 tilt）；神官鏡射，舉起聖典
const CAST = { from: [1, 'Spell_Simple_Enter', 0.15, 0.53], then: [1, 'Spell_Simple_Shoot', 0, 0.5], time: A, weapon: 0, cape: 0.3 };
const ROLES = {
  knight: { Idle: { ...IDLE }, Attack: slash.A, Attack2: slash.B, Attack3: slash.C },
  hero: { Idle: { ...IDLE }, Attack: slash.C, Attack2: slash.A, Attack3: slash.B },
  thief: { Idle: { ...IDLE }, Attack: slash.B, Attack2: slash.A, Attack3: slash.C },
  mage: { Idle: { ...IDLE }, Attack: { ...CAST, mirror: false, tilt: 0.55 } },
  cleric: { Idle: { ...IDLE }, Attack: { ...CAST, homeA: 0.8 } },
  greatsword: { Idle: { ...IDLE }, Attack: slash.C, Attack2: slash.B, Attack3: slash.A },
};

// ───────── 讀原動作 ─────────
const motionDir = process.argv[2];
if (!motionDir) throw new Error('用法：node scripts/bake-chibi-rig.mjs <放 UAL1_Standard.glb、UAL2_Standard.glb 的資料夾>');
globalThis.self ??= globalThis; // GLTFLoader 在 node 裡需要
const sources = {};
for (const n of [1, 2]) {
  const b = fs.readFileSync(path.join(motionDir, `UAL${n}_Standard.glb`));
  const g = await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '');
  sources[n] = { scene: g.scene, mixer: new THREE.AnimationMixer(g.scene), clips: new Map(g.animations.map((a) => [a.name, a])) };
}

/** 某一格的世界座標與旋轉。mirror：左右鏡射（x → −x），side A＝原動作的右手；不鏡射時 side A＝左手（兩種都在 +x 側） */
function readPose(src, clipName, t, mirror = true) {
  src.mixer.stopAllAction();
  const clip = src.clips.get(clipName);
  if (!clip) throw new Error(`沒有動作 ${clipName}`);
  const action = src.mixer.clipAction(clip);
  action.reset().setLoop(THREE.LoopOnce, 1).play();
  action.clampWhenFinished = true;
  src.mixer.setTime(Math.min(t, clip.duration - 1e-4));
  src.scene.updateMatrixWorld(true);
  const p = (name) => {
    const v = src.scene.getObjectByName(name).getWorldPosition(V());
    if (mirror) v.x *= -1;
    return v;
  };
  const q = (name) => {
    const r = src.scene.getObjectByName(name).getWorldQuaternion(Q());
    return mirror ? r.set(r.x, -r.y, -r.z, r.w) : r;
  };
  const pose = { pelvis: p('pelvis'), qPelvis: q('pelvis'), qChest: q('spine_02'), qHead: q('Head') };
  for (const [S, s] of mirror ? [['A', 'r'], ['B', 'l']] : [['A', 'l'], ['B', 'r']]) {
    const hand = p(`hand_${s}`);
    const mid = p(`middle_01_${s}`);
    const idx = p(`index_01_${s}`);
    const pky = p(`pinky_01_${s}`);
    pose[S] = {
      shoulder: p(`upperarm_${s}`), elbow: p(`lowerarm_${s}`), hand,
      hip: p(`thigh_${s}`), ankle: p(`foot_${s}`), qFoot: q(`foot_${s}`),
      blade: idx.clone().sub(pky).normalize(), // 握劍時劍身的方向：小指 → 食指
      knuckle: mid.clone().sub(hand).normalize(),
    };
  }
  return pose;
}
const REST_MIRROR = readPose(sources[1], 'A_TPose', 0);
const REST_PLAIN = readPose(sources[1], 'A_TPose', 0, false);
let REST = REST_MIRROR;
const SRC_LEG = REST.A.hip.distanceTo(REST.A.ankle);
const SRC_ARM = REST.A.shoulder.distanceTo(REST.A.elbow) + REST.A.elbow.distanceTo(REST.A.hand);

// ───────── 轉到 Q 版骨架 ─────────
const LEN_UPPER = JOINT.upperA.distanceTo(JOINT.foreA);
const LEN_FORE = JOINT.foreA.distanceTo(JOINT.handA);
const LEN_LEG = JOINT.legA.distanceTo(JOINT.footA);
const HEAD_C = V(0, 0.88, 0); // 頭的中心
const HEAD_R = 0.4; // 手離頭中心至少這麼遠（頭半徑 0.34）
const BODY_R = 0.33; // 手離身體中線至少這麼遠（肚子高度）
const OUTWARD = 0.2; // 直立的武器往外張的角度（弧度）
const FOOT_BOX = [[-0.076, 0, -0.061], [0.076, 0, -0.061], [-0.076, 0, 0.226], [0.076, 0, 0.226]].map((c) => V(c[0], c[1] - ANKLE_Y, c[2] - 0.012));
const IDENT = Q();

const damp = (q, k) => Q().slerpQuaternions(IDENT, q, k);
/** 上身的旋轉拆成「傾斜」和「轉身」分別打折：頭大的角色照真人的幅度前傾會整個趴下去 */
function calm(q, lean, turn) {
  const yaw = 2 * Math.atan2(q.y, q.w);
  const wrapped = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  const twist = Q().setFromAxisAngle(V(0, 1, 0), wrapped);
  const swing = q.clone().multiply(twist.clone().invert());
  return Q().slerpQuaternions(IDENT, swing, lean).multiply(Q().setFromAxisAngle(V(0, 1, 0), wrapped * turn));
}
const delta = (q, rest) => q.clone().multiply(rest.clone().invert());

function retarget(pose, def, phase, k) {
  const out = {}; // 骨頭 → 世界座標的 { p, q, s }
  const dPelvis = delta(pose.qPelvis, REST.qPelvis);
  const dChest = delta(pose.qChest, REST.qChest);
  const dHead = delta(pose.qHead, REST.qHead);
  const legK = LEN_LEG / SRC_LEG;

  const hipShift = pose.pelvis.clone().sub(REST.pelvis).multiplyScalar(legK * 1.15);
  hipShift.y *= def.crouch ?? 1;
  const hips = JOINT.hips.clone().add(hipShift);
  const qHips = calm(dPelvis, def.lean ?? 1, def.turn ?? 1);
  const qTorso = calm(dChest, def.lean ?? 1, def.turn ?? 1);
  // 上身傾斜打折時，手和武器的方向跟著一起轉回來（保持和身體的相對關係）
  const fix = qTorso.clone().multiply(dChest.clone().invert());
  const at = (joint, base, p0, q) => JOINT[joint].clone().sub(JOINT[base]).applyQuaternion(q).add(p0);

  // 頭（跟著胸口，自己的轉動打折，大頭才不會甩來甩去）
  const qHead = qTorso.clone().slerp(dHead, 0.6);
  const headCenter = () => HEAD_C.clone().sub(JOINT.head).applyQuaternion(qHead).add(at('head', 'torso', hips, qTorso));
  // 倒下時頭不陷進地面
  const sink = 0.33 - headCenter().y;
  if (sink > 0) hips.y += sink;

  out.hips = { p: hips.clone(), q: qHips };
  out.torso = { p: hips.clone(), q: qTorso };
  out.head = { p: at('head', 'torso', hips, qTorso), q: qHead };
  const flap = def.cape ?? 0;
  const wave = Math.sin(phase * Math.PI * 4) * flap * 0.18;
  const capeUp = def.loop ? flap + wave : flap * Math.sin(Math.PI * Math.min(1, k * 1.1));
  out.cape = { p: at('cape', 'torso', hips, qTorso), q: qTorso.clone().multiply(Q().setFromAxisAngle(V(1, 0, 0), Math.max(0, capeUp))) };

  const center = headCenter();
  const up = V(0, 1, 0).applyQuaternion(qTorso);
  for (const S of ['A', 'B']) {
    const sx = S === 'A' ? 1 : -1;
    const src = pose[S];
    const s = {
      ...src,
      arm: src.hand.clone().sub(src.shoulder).applyQuaternion(fix),
      elbowDir: src.elbow.clone().sub(src.shoulder).applyQuaternion(fix),
      blade: src.blade.clone().applyQuaternion(fix),
      knuckle: src.knuckle.clone().applyQuaternion(fix),
    };
    // 手的目標：手相對肩膀的位置，照手臂長度縮小
    const shoulder = at(`upper${S}`, 'torso', hips, qTorso);
    const reach = (LEN_UPPER + LEN_FORE) * 0.985;
    const hand = s.arm.clone().multiplyScalar(reach / SRC_ARM).add(shoulder);
    // 走、跑、待機：手靠近模型原本張開的位置，直立的武器才不會插進大頭裡
    const home = (S === 'A' ? def.homeA : null) ?? def.home ?? 0;
    if (home) hand.lerp(at(`hand${S}`, 'torso', hips, qTorso), home);
    // Q 版身體胖：手往外推
    const side = V(sx, 0, 0).applyQuaternion(qTorso);
    for (let i = 0; i < 6; i++) {
      const d = hand.clone().sub(center);
      if (d.length() < HEAD_R) {
        d.addScaledVector(side, 0.12);
        hand.copy(center).addScaledVector(d.normalize(), HEAD_R);
      }
      const rel = hand.clone().sub(hips);
      const h = rel.dot(up);
      const radial = rel.clone().addScaledVector(up, -h);
      if (h < 0.35 && radial.length() < BODY_R) {
        radial.addScaledVector(side, 0.1).setLength(BODY_R);
        hand.copy(hips).addScaledVector(up, h).add(radial);
      }
      const arm = hand.clone().sub(shoulder);
      if (arm.length() > reach) hand.copy(shoulder).addScaledVector(arm.normalize(), reach);
      if (hand.y < 0.08) hand.y = 0.08;
    }
    // 兩段 IK：手肘朝原動作的手肘方向、再往外
    const dir = hand.clone().sub(shoulder);
    const dist = THREE.MathUtils.clamp(dir.length(), Math.abs(LEN_UPPER - LEN_FORE) + 0.01, LEN_UPPER + LEN_FORE - 1e-4);
    dir.normalize();
    hand.copy(shoulder).addScaledVector(dir, dist);
    const pole = s.elbowDir.clone().normalize().addScaledVector(side, 0.6);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const ca = THREE.MathUtils.clamp((LEN_UPPER ** 2 + dist ** 2 - LEN_FORE ** 2) / (2 * LEN_UPPER * dist), -1, 1);
    const elbow = shoulder.clone().addScaledVector(dir, LEN_UPPER * ca).addScaledVector(pole, LEN_UPPER * Math.sqrt(1 - ca * ca));
    const aim = (from, to, a, b) => {
      // 先跟著身體轉，再用最小旋轉對準
      const rest = JOINT[b].clone().sub(JOINT[a]).normalize().applyQuaternion(qTorso);
      return Q().setFromUnitVectors(rest, to.clone().sub(from).normalize()).multiply(qTorso);
    };
    out[`upper${S}`] = { p: shoulder, q: aim(shoulder, elbow, `upper${S}`, `fore${S}`) };
    out[`fore${S}`] = { p: elbow, q: aim(elbow, hand, `fore${S}`, `hand${S}`) };

    // 手（和拿的東西）：A 手的武器照原動作的握法；B 手的盾、書跟著身體
    let qHand = qTorso.clone();
    if (S === 'A') {
      const y = s.blade.clone();
      const x = s.knuckle.clone().addScaledVector(y, -s.knuckle.dot(y)).normalize();
      // 劍身寬的那一面（模型的 x 軸）朝指節方向；兩個方向都對稱，挑離直立姿勢近的
      let best = null;
      for (const sign of [1, -1]) {
        const xx = x.clone().multiplyScalar(sign);
        const m = new THREE.Matrix4().makeBasis(xx, y, xx.clone().cross(y));
        const q = Q().setFromRotationMatrix(m);
        if (!best || q.angleTo(qTorso) < best.angleTo(qTorso)) best = q;
      }
      qHand = qTorso.clone().slerp(best, def.weapon ?? 1);
      // 直立時往外張一點，避開大頭；施法時往前傾
      const out = OUTWARD * (1 - (def.weapon ?? 1));
      const tilt = (def.tilt ?? 0) * Math.sin(Math.PI * Math.min(1, k * 1.2) * 0.6);
      qHand.multiply(Q().setFromEuler(new THREE.Euler(tilt, 0, -out)));
    }
    out[`hand${S}`] = { p: hand, q: qHand };

    // 腳：腳踝相對髖部的位置，照腿長縮小、步伐放大
    const hip = JOINT[`leg${S}`].clone().sub(JOINT.hips).applyQuaternion(qHips).add(hips);
    const rel = s.ankle.clone().sub(s.hip);
    const restRel = REST[S].ankle.clone().sub(REST[S].hip);
    const mv = rel.sub(restRel).multiplyScalar(legK);
    mv.z *= def.stride ?? 1;
    const ankle = JOINT[`foot${S}`].clone().sub(JOINT[`leg${S}`]).add(mv).add(hip);
    const qFoot = damp(delta(s.qFoot, REST[S].qFoot), 0.85);
    const low = Math.min(...FOOT_BOX.map((c) => c.clone().applyQuaternion(qFoot).y));
    ankle.y = Math.max(ankle.y, -low);
    const leg = ankle.clone().sub(hip);
    const legRest = JOINT[`foot${S}`].clone().sub(JOINT[`leg${S}`]);
    out[`leg${S}`] = { p: hip, q: Q().setFromUnitVectors(legRest.clone().normalize(), leg.clone().normalize()), s: V(1, THREE.MathUtils.clamp(leg.length() / LEN_LEG, 0.35, 1.6), 1) };
    out[`foot${S}`] = { p: ankle, q: qFoot };
  }
  return out;
}

function bakeClip(def) {
  const [n, clipName, t0 = 0, t1 = null] = def.from;
  const src = sources[n];
  const clip = src.clips.get(clipName);
  if (!clip) throw new Error(`沒有動作 ${clipName}`);
  const end = t1 ?? clip.duration;
  const time = def.time ?? end - t0;
  const mirror = def.mirror ?? true;
  REST = mirror ? REST_MIRROR : REST_PLAIN;
  // 動作可以接第二段（then）：前半段播 from、後半段播 then，依兩段長度分配
  const second = def.then;
  const len1 = end - t0;
  const len2 = second ? second[3] - second[2] : 0;
  const poseAt = (k) => {
    const t = k * (len1 + len2);
    return t <= len1 ? readPose(src, clipName, t0 + t, mirror) : readPose(sources[second[0]], second[1], second[2] + t - len1, mirror);
  };
  const frames = Math.max(2, Math.round(time * FPS) + 1);
  const times = [];
  const tracks = Object.fromEntries(BONES.map((b) => [b, { t: [], r: [], s: [] }]));
  const prev = {};
  for (let i = 0; i < frames; i++) {
    const k = i / (frames - 1);
    times.push(k * time);
    // 迴圈動作的最後一格＝第一格
    const pose = poseAt(def.loop && i === frames - 1 ? 0 : k);
    const w = retarget(pose, def, def.loop && i === frames - 1 ? 0 : k, k);
    for (const b of BONES) {
      const par = PARENT[b] ? w[PARENT[b]] : null;
      const inv = par ? par.q.clone().invert() : IDENT;
      const p = par ? w[b].p.clone().sub(par.p).applyQuaternion(inv) : w[b].p.clone();
      const q = inv.clone().multiply(w[b].q).normalize();
      if (prev[b] && prev[b].dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      prev[b] = q.clone();
      tracks[b].t.push(...p.toArray());
      tracks[b].r.push(...q.toArray());
      tracks[b].s.push(...(w[b].s ?? V(1, 1, 1)).toArray());
    }
  }
  return { times, tracks };
}

// ───────── 模型：零件配骨頭、合成一個帶頂點色的 mesh ─────────
function partCenter(p) {
  const s = 1 / UNIT;
  if (p.shape === 'sweep') {
    const box = new THREE.Box3().setFromPoints(p.path.map((q) => V(...q)));
    return box.getCenter(V()).multiplyScalar(s);
  }
  const pos = V(...(p.pos ?? [0, 0, 0]));
  if (p.shape === 'lathe') {
    const ys = p.profile.map((q) => q[1]);
    pos.y += (Math.min(...ys) + Math.max(...ys)) / 2;
  }
  return pos.multiplyScalar(s);
}

function components(pos, idx) {
  const par = Int32Array.from({ length: pos.getCount() }, (_, i) => i);
  const find = (i) => {
    while (par[i] !== i) i = par[i] = par[par[i]];
    return i;
  };
  const seen = new Map();
  for (let i = 0; i < par.length; i++) {
    const key = pos.getElement(i, []).map((v) => Math.round(v * 1e5)).join(',');
    if (seen.has(key)) par[find(i)] = find(seen.get(key));
    else seen.set(key, i);
  }
  for (let t = 0; t < idx.length; t += 3) {
    par[find(idx[t + 1])] = find(idx[t]);
    par[find(idx[t + 2])] = find(idx[t]);
  }
  const out = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(idx[t]);
    if (!out.has(r)) out.set(r, []);
    out.get(r).push(idx[t], idx[t + 1], idx[t + 2]);
  }
  return [...out.values()];
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
fs.mkdirSync(OUT, { recursive: true });

for (const [name, clips] of Object.entries(ROLES)) {
  const parts = JSON.parse(fs.readFileSync(path.join(JSON_DIR, `chibi-${name}.json`), 'utf8')).parts;
  const src = await io.read(path.join(SRC, `${name}.glb`));
  const pos = [];
  const nor = [];
  const col = [];
  const joints = [];
  const weights = [];
  const count = {};
  for (const mesh of src.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      const color = mat.getBaseColorFactor().slice(0, 3); // 線性色彩空間
      const P = prim.getAttribute('POSITION');
      const N = prim.getAttribute('NORMAL');
      const idx = prim.getIndices()?.getArray() ?? Uint32Array.from({ length: P.getCount() }, (_, i) => i);
      const cands = Object.entries(parts).filter(([, p]) => p.material === mat.getName());
      for (const tris of components(P, idx)) {
        const c = new THREE.Box3().setFromPoints(tris.map((i) => V(...P.getElement(i, [])))).getCenter(V());
        let best = null;
        let bestD = Infinity;
        for (const [key, p] of cands) {
          const d = partCenter(p).distanceTo(c);
          if (d < bestD) [best, bestD] = [key, d];
        }
        const bone = best ? boneOf(best) : 'torso';
        count[bone] = (count[bone] ?? 0) + 1;
        for (const i of tris) {
          pos.push(...P.getElement(i, []));
          nor.push(...N.getElement(i, []));
          col.push(...color);
          joints.push(BONES.indexOf(bone), 0, 0, 0);
          weights.push(1, 0, 0, 0);
        }
      }
    }
  }

  const doc = new Document();
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  const buffer = doc.createBuffer();
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  const scene = doc.createScene(name);
  const nodes = {};
  for (const b of BONES) {
    const par = PARENT[b];
    const t = par ? JOINT[b].clone().sub(JOINT[par]) : JOINT[b];
    nodes[b] = doc.createNode(b).setTranslation(t.toArray());
    (par ? nodes[par] : scene).addChild(nodes[b]);
  }
  const ibm = new Float32Array(BONES.length * 16);
  BONES.forEach((b, i) => new THREE.Matrix4().makeTranslation(JOINT[b].clone().negate()).toArray(ibm, i * 16));
  const skin = doc.createSkin(name).setInverseBindMatrices(acc('MAT4', ibm));
  for (const b of BONES) skin.addJoint(nodes[b]);
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', acc('VEC3', new Float32Array(pos)))
    .setAttribute('NORMAL', acc('VEC3', new Float32Array(nor)))
    .setAttribute('COLOR_0', acc('VEC3', new Float32Array(col)))
    .setAttribute('JOINTS_0', acc('VEC4', new Uint8Array(joints)))
    .setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(weights)))
    .setMaterial(doc.createMaterial(name).setRoughnessFactor(1).setMetallicFactor(0));
  scene.addChild(doc.createNode(`${name}-mesh`).setMesh(doc.createMesh(name).addPrimitive(prim)).setSkin(skin));

  for (const [clipName, def] of Object.entries({ ...clips, ...LOCO })) {
    const { times, tracks } = bakeClip(def);
    const anim = doc.createAnimation(clipName);
    const input = acc('SCALAR', new Float32Array(times));
    for (const b of BONES) {
      for (const [key, pathName, type] of [['t', 'translation', 'VEC3'], ['r', 'rotation', 'VEC4'], ['s', 'scale', 'VEC3']]) {
        if (key === 's' && !b.startsWith('leg')) continue;
        const sampler = doc.createAnimationSampler().setInput(input).setOutput(acc(type, new Float32Array(tracks[b][key]))).setInterpolation('LINEAR');
        anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodes[b]).setTargetPath(pathName).setSampler(sampler));
      }
    }
  }

  // 位置不量化：量化會在 mesh 節點加縮放，蒙皮模型用不到那個節點的位移
  await doc.transform(weld(), resample(), dedup(), prune({ keepLeaves: true }), quantize({ pattern: /^(NORMAL|COLOR|WEIGHTS|JOINTS)(_\d+)?$/ }));
  const file = path.join(OUT, `${name}.glb`);
  await io.write(file, doc);
  console.log(`${name}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB，${pos.length / 9} 個三角形，`, JSON.stringify(count));
}
fs.copyFileSync(path.join(motionDir, 'License.txt'), path.join(OUT, 'LICENSE-Quaternius-UniversalAnimationLibrary.txt'));
