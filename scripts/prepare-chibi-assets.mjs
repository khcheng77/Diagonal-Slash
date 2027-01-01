// 把使用者以 Prisma Render 做的 Q 版角色（*-merged.glb＋同名 .json）整理成遊戲用的 glb：
// 合併檔沒有零件名稱，所以把每個 primitive 依「連通的三角形」拆開，和 JSON 的零件（同材質、中心最近）配對，
// 再依零件名稱分成 body／legRight／legLeft／armRight／armLeft 五個節點（手上拿的武器、盾、書跟著那隻手），
// 輸出到 public/assets/characters/chibi/，並印出髖部與肩膀的支點（貼到 config.characterModels.chibi）。
//   node scripts/prepare-chibi-assets.mjs <解壓後的資料夾>
import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const NAMES = ['knight', 'hero', 'thief', 'mage', 'cleric', 'greatsword'];
const OUT = 'public/assets/characters/chibi';
const UNIT = 1000; // JSON 是公釐
const HELD = /^(sword|dagger|staff|mace|shield|holyBook|book|axe)/;

const src = process.argv[2];
if (!src) throw new Error('用法：node scripts/prepare-chibi-assets.mjs <資料夾>');
fs.mkdirSync(OUT, { recursive: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

/** JSON 零件的大約中心（公尺） */
function partCenter(p) {
  const s = 1 / UNIT;
  if (p.shape === 'sweep') {
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (const q of p.path) q.forEach((v, a) => { mn[a] = Math.min(mn[a], v); mx[a] = Math.max(mx[a], v); });
    return mn.map((v, a) => ((v + mx[a]) / 2) * s);
  }
  const pos = p.pos ?? [0, 0, 0];
  if (p.shape === 'lathe') {
    const ys = p.profile.map((q) => q[1]);
    return [pos[0] * s, (pos[1] + (Math.min(...ys) + Math.max(...ys)) / 2) * s, pos[2] * s];
  }
  return pos.map((v) => v * s);
}

function groupOf(name, parts) {
  if (/^(leg|bootTop|shoe|shoeToe)Right$/.test(name)) return 'legRight';
  if (/^(leg|bootTop|shoe|shoeToe)Left$/.test(name)) return 'legLeft';
  if (/^(puffSleeve|sleeve|forearm|wristWrap|hand)Right$/.test(name)) return 'armRight';
  if (/^(puffSleeve|sleeve|forearm|wristWrap|hand)Left$/.test(name)) return 'armLeft';
  if (HELD.test(name)) {
    // 拿在哪隻手：離哪隻手比較近
    const c = partCenter(parts[name]);
    const d = (h) => (parts[h] ? Math.hypot(...partCenter(parts[h]).map((v, a) => v - c[a])) : Infinity);
    return d('handRight') <= d('handLeft') ? 'armRight' : 'armLeft';
  }
  return 'body';
}

const pivots = {};
for (const n of NAMES) {
  if (!fs.existsSync(path.join(src, `chibi-${n}-merged.glb`))) continue; // 只整理資料夾裡有的角色
  const json = JSON.parse(fs.readFileSync(path.join(src, `chibi-${n}.json`), 'utf8'));
  const parts = json.parts;
  const doc = await io.read(path.join(src, `chibi-${n}-merged.glb`));
  const out = new Document();
  const buffer = out.createBuffer();
  const scene = out.createScene(n);
  const mats = new Map();
  const groups = new Map(); // group → Map(material → { pos: [], nor: [] })
  const used = new Set();
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const matName = prim.getMaterial()?.getName() ?? 'default';
      if (!mats.has(matName)) {
        const m = prim.getMaterial();
        mats.set(matName, out.createMaterial(matName).setBaseColorFactor(m?.getBaseColorFactor() ?? [1, 1, 1, 1]).setMetallicFactor(m?.getMetallicFactor() ?? 0).setRoughnessFactor(m?.getRoughnessFactor() ?? 1));
      }
      const pos = prim.getAttribute('POSITION');
      const nor = prim.getAttribute('NORMAL');
      const idx = prim.getIndices().getArray();
      const nv = pos.getCount();
      // 連通的三角形（位置相同的頂點焊在一起）
      const par = Int32Array.from({ length: nv }, (_, i) => i);
      const find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
      const weld = new Map();
      for (let i = 0; i < nv; i++) {
        const k = pos.getElement(i, []).map((v) => Math.round(v * 1e5)).join(',');
        if (weld.has(k)) par[find(i)] = find(weld.get(k)); else weld.set(k, i);
      }
      for (let t = 0; t < idx.length; t += 3) { par[find(idx[t + 1])] = find(idx[t]); par[find(idx[t + 2])] = find(idx[t]); }
      const comps = new Map();
      for (let t = 0; t < idx.length; t += 3) { const r = find(idx[t]); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(t); }
      const candidates = Object.entries(parts).filter(([, p]) => p.material === matName);
      for (const tris of comps.values()) {
        const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
        for (const t of tris) for (let k = 0; k < 3; k++) pos.getElement(idx[t + k], []).forEach((v, a) => { mn[a] = Math.min(mn[a], v); mx[a] = Math.max(mx[a], v); });
        const c = mn.map((v, a) => (v + mx[a]) / 2);
        let best = null, bestD = Infinity;
        for (const [name, p] of candidates) {
          const d = Math.hypot(...partCenter(p).map((v, a) => v - c[a]));
          if (d < bestD) { bestD = d; best = name; }
        }
        used.add(best);
        const g = best ? groupOf(best, parts) : 'body';
        if (!groups.has(g)) groups.set(g, new Map());
        const gm = groups.get(g);
        if (!gm.has(matName)) gm.set(matName, { pos: [], nor: [] });
        const dst = gm.get(matName);
        for (const t of tris) for (let k = 0; k < 3; k++) { dst.pos.push(...pos.getElement(idx[t + k], [])); dst.nor.push(...nor.getElement(idx[t + k], [])); }
      }
    }
  }
  for (const [g, gm] of groups) {
    const mesh = out.createMesh(g);
    for (const [matName, d] of gm) {
      const p = out.createAccessor().setType('VEC3').setArray(new Float32Array(d.pos)).setBuffer(buffer);
      const q = out.createAccessor().setType('VEC3').setArray(new Float32Array(d.nor)).setBuffer(buffer);
      mesh.addPrimitive(out.createPrimitive().setAttribute('POSITION', p).setAttribute('NORMAL', q).setMaterial(mats.get(matName)));
    }
    scene.addChild(out.createNode(g).setMesh(mesh));
  }
  await io.write(path.join(OUT, `${n}.glb`), out);
  const first = (name) => (parts[name]?.path ? parts[name].path[0].map((v) => +(v / UNIT).toFixed(3)) : parts[name]?.pos.map((v) => +(v / UNIT).toFixed(3)));
  pivots[n] = { legRight: first('legRight'), legLeft: first('legLeft'), armRight: first('sleeveRight'), armLeft: first('sleeveLeft') };
  const missing = Object.keys(parts).filter((k) => !used.has(k));
  console.log(`${n}: ${[...groups.keys()].join(' ')}${missing.length ? `（沒配到：${missing.join(' ')}）` : ''}`);
}
console.log(JSON.stringify(pivots));
