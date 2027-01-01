// 把使用者提供的中世紀素材組（assets-src/medieval-set/*.glb：純色材質、沒有貼圖）打包成一個檔案：
// 每件一個節點（名稱＝檔名）、一個 primitive，材質顏色烘成頂點色 RGB（線性），發光材質（glow_ 開頭）記在 A（1＝不發光、0＝發光）。
// 一個檔案＝手機只要下載一次。輸出 public/assets/props/medieval-set.glb
//   node scripts/prepare-set-assets.mjs
import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMeshQuantization } from '@gltf-transform/extensions';
import { quantize, weld } from '@gltf-transform/functions';

const SRC = 'assets-src/medieval-set';
const OUT = 'public/assets/props/medieval-set.glb';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const out = new Document();
out.createExtension(KHRMeshQuantization).setRequired(true);
const buffer = out.createBuffer();
const scene = out.createScene('medieval-set');
const material = out.createMaterial('set');

for (const file of fs.readdirSync(SRC).filter((f) => f.endsWith('.glb')).sort()) {
  const name = path.basename(file, '.glb');
  const doc = await io.read(path.join(SRC, file));
  const pos = [];
  const nor = [];
  const col = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION');
      const N = prim.getAttribute('NORMAL');
      const idx = prim.getIndices();
      const n = idx ? idx.getCount() : P.getCount();
      const mat = prim.getMaterial();
      const rgb = mat.getBaseColorFactor().slice(0, 3);
      const glow = mat.getName().startsWith('glow_') ? 0 : 1;
      for (let i = 0; i < n; i++) {
        const k = idx ? idx.getScalar(i) : i;
        const v = P.getElement(k, []);
        const q = N.getElement(k, []);
        for (let a = 0; a < 3; a++) pos.push(m[a] * v[0] + m[4 + a] * v[1] + m[8 + a] * v[2] + m[12 + a]);
        const r = [0, 1, 2].map((a) => m[a] * q[0] + m[4 + a] * q[1] + m[8 + a] * q[2]);
        const len = Math.hypot(...r) || 1;
        nor.push(...r.map((x) => x / len));
        col.push(...rgb, glow);
      }
    }
  }
  const acc = (type, arr) => out.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  const colors = acc('VEC4', Uint16Array.from(col, (v) => Math.round(v * 65535))).setNormalized(true);
  const prim = out.createPrimitive().setMaterial(material).setAttribute('POSITION', acc('VEC3', new Float32Array(pos))).setAttribute('NORMAL', acc('VEC3', new Float32Array(nor))).setAttribute('COLOR_0', colors);
  scene.addChild(out.createNode(name).setMesh(out.createMesh(name).addPrimitive(prim)));
  console.log(name.padEnd(24), pos.length / 9);
}
await out.transform(weld(), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeColor: 16 }));
await io.write(OUT, out);
console.log(OUT, (fs.statSync(OUT).size / 1024).toFixed(0), 'KB');
