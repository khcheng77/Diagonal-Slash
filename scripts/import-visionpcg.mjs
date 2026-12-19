/**
 * 把 Vision PCG（https://visionpcg.com，Vision Party）匯出的世界轉成遊戲用的地形資料。
 *
 *   node scripts/import-visionpcg.mjs <解壓後的匯出資料夾> [輸出檔，預設 src/game/data/visionValley.js]
 *
 * 只讀匯出的「資料」：world.json（說明檔）與 geometry.bin（依說明檔的位移與長度讀 32 位元陣列）。
 * 不執行、不複製匯出包裡的 VisionPCG.js／ForestMaterials.js／preview.html（Vision Party 的私有程式）。
 * 匯出的場景採 Vision PCG Asset License：可修改、可整合進遊戲並公開散布，不可單獨轉賣（見 README 素材來源）。
 *
 * 輸出：
 * - 地形高度：規則格網（size 公尺，(size+1)² 個點），以公分存成 Int16、base64
 * - 樹的位置：[x, z, 縮放, 朝向, 種類索引]（種類索引＝trees/N 的 N）
 * - 石頭的位置：[x, z, 縮放, 朝向]（rocks／stone／mineral；太小的碎石略過）
 * 座標是匯出時的 [0, size]（遊戲裡依 config.terrain.imported 擺放、縮放）。
 */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const outFile = path.resolve(process.argv[3] ?? 'src/game/data/visionValley.js');
if (!dir) {
  console.error('用法：node scripts/import-visionpcg.mjs <匯出資料夾> [輸出檔]');
  process.exit(1);
}
const world = JSON.parse(fs.readFileSync(path.join(dir, 'world.json'), 'utf8'));
const bin = fs.readFileSync(path.join(dir, 'geometry.bin'));
if (world.format !== 'vision-pcg/1') throw new Error(`不認得的格式：${world.format}`);

/** 說明檔裡的 {arrayType, offset, length} → 型別陣列（little-endian） */
function read(desc) {
  const buf = bin.buffer.slice(bin.byteOffset + desc.offset, bin.byteOffset + desc.offset + desc.length * 4);
  return desc.arrayType === 'u32' ? new Uint32Array(buf) : new Float32Array(buf);
}

const MIN_ROCK_SCALE = 0.35; // 比這小的碎石不要（匯出有很多小石子）
const size = world.recipe.settings.size;
const grid = size + 1;
const heights = new Float32Array(grid * grid).fill(NaN);
const trees = [];
const rocks = [];

for (const chunk of world.chunks) {
  // 地形：每個頂點都落在整數公尺的格點上
  const pos = read(chunk.surfaces.Terrain.position);
  for (let i = 0; i < pos.length; i += 3) {
    const gx = Math.round(pos[i]);
    const gz = Math.round(pos[i + 2]);
    if (gx < 0 || gz < 0 || gx > size || gz > size) continue;
    heights[gz * grid + gx] = pos[i + 1];
  }
  // 植被與石頭的擺放：每筆 [x, y, z, 縮放, 朝向, 顏色倍率]
  for (const [key, desc] of Object.entries(chunk.instances)) {
    const [kind, idx] = key.split('/');
    const rec = read(desc);
    for (let i = 0; i < rec.length; i += 6) {
      const [x, , z, s, yaw] = rec.subarray(i, i + 5);
      if (kind === 'trees') trees.push([x, z, s, yaw, Number(idx)]);
      else if (kind === 'rocks' && s >= MIN_ROCK_SCALE) rocks.push([x, z, s, yaw]);
      else if (kind === 'stone' || kind === 'mineral') rocks.push([x, z, s * 2, yaw]); // 大石頭
    }
  }
}
const missing = heights.reduce((n, h) => n + (Number.isNaN(h) ? 1 : 0), 0);
if (missing) throw new Error(`地形少了 ${missing} 個格點`);

// 邊緣的平均高度：遊戲裡以它為 0（往內是相對起伏，邊緣淡出接回原本的地形）
let edgeSum = 0;
let edgeN = 0;
for (let i = 0; i < grid; i++) {
  for (const [gx, gz] of [[i, 0], [i, size], [0, i], [size, i]]) {
    edgeSum += heights[gz * grid + gx];
    edgeN++;
  }
}
const cm = new Int16Array(heights.length);
heights.forEach((h, i) => (cm[i] = Math.round(h * 100)));
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

const src = `// 由 scripts/import-visionpcg.mjs 產生，不要手改。
// 來源：Vision PCG（https://visionpcg.com，Vision Party）匯出的「${world.name}」，seed ${world.recipe.seed}，${size}×${size} 公尺。
// Vision PCG Asset License：可修改、可整合進遊戲並散布，不可把這份資料單獨轉賣。
export const visionValley = {
  name: ${JSON.stringify(world.name)},
  seed: ${world.recipe.seed},
  size: ${size}, // 公尺；高度格網 (size+1)²，間距 1 公尺
  edgeHeight: ${r2(edgeSum / edgeN)}, // 邊緣平均高度（公尺）
  heights: '${Buffer.from(cm.buffer).toString('base64')}', // Int16（公分），列優先：index = z × (size+1) + x
  trees: ${JSON.stringify(trees.map(([x, z, s, yaw, k]) => [r1(x), r1(z), r2(s), r2(yaw), k]))}, // [x, z, 縮放, 朝向, 種類]
  rocks: ${JSON.stringify(rocks.map(([x, z, s, yaw]) => [r1(x), r1(z), r2(s), r2(yaw)]))}, // [x, z, 縮放, 朝向]
};
`;
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, src);
console.log(`${path.relative(process.cwd(), outFile)}：地形 ${grid}×${grid}、樹 ${trees.length}、石頭 ${rocks.length}、${(src.length / 1024).toFixed(1)} KB`);
