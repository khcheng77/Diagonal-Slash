/**
 * 從 Quaternius「Medieval Village MegaKit」（CC0）挑出遊戲用到的模組，整理成手機友善的版本。
 *
 *   node scripts/prepare-village-assets.mjs <MegaKit 的 glTF 資料夾>
 *
 * - 只複製 PIECES 列出的模組（.gltf + .bin）到 public/assets/village/
 * - 移除 glTF 裡所有貼圖參照（法線、粗糙度等貼圖對手機太重）；材質只留名稱，
 *   遊戲執行時依名稱建立共用的 Lambert 材質（見 src/game/villageAssets.js）
 * - 底色貼圖縮成 512px JPG，放在 public/assets/village/textures/
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const PIECES = [
  'Wall_Plaster_Straight',
  'Wall_Plaster_Door_Round',
  'Wall_Plaster_Window_Wide_Round',
  'Wall_Plaster_WoodGrid',
  'Wall_UnevenBrick_Straight',
  'Wall_UnevenBrick_Door_Round',
  'Wall_UnevenBrick_Window_Wide_Round',
  'Corner_Exterior_Wood',
  'Floor_WoodDark',
  'Floor_UnevenBrick',
  'Door_1_Round',
  'Window_Wide_Round1',
  'Roof_RoundTiles_4x4',
  'Roof_RoundTiles_4x6',
  'Roof_RoundTiles_6x6',
  'Roof_RoundTiles_6x8',
  'Roof_Front_Brick4',
  'Roof_Front_Brick6',
  'Roof_Tower_RoundTiles',
  'Prop_Chimney',
];

// 材質名稱 → 底色貼圖（沒有列出的材質只用顏色）
const TEXTURES = {
  T_WoodTrim_BaseColor: 'woodtrim',
  T_Plaster_BaseColor: 'plaster',
  T_RockTrim_BaseColor: 'rocktrim',
  T_Brick_BaseColor: 'brick',
  T_UnevenBrick_BaseColor: 'unevenbrick',
  T_RoundTiles_BaseColor: 'roundtiles',
  T_MetalOrnaments_BaseColor: 'metal',
};
const TEXTURE_SIZE = 512;

const src = process.argv[2];
if (!src || !fs.existsSync(src)) {
  console.error('用法：node scripts/prepare-village-assets.mjs <MegaKit 的 glTF 資料夾>');
  process.exit(1);
}
const out = path.resolve('public/assets/village');
fs.mkdirSync(path.join(out, 'textures'), { recursive: true });

for (const name of PIECES) {
  const gltf = JSON.parse(fs.readFileSync(path.join(src, `${name}.gltf`), 'utf8'));
  for (const m of gltf.materials ?? []) {
    delete m.normalTexture;
    delete m.occlusionTexture;
    delete m.emissiveTexture;
    if (m.pbrMetallicRoughness) {
      delete m.pbrMetallicRoughness.baseColorTexture;
      delete m.pbrMetallicRoughness.metallicRoughnessTexture;
    }
  }
  delete gltf.images;
  delete gltf.textures;
  delete gltf.samplers;
  fs.writeFileSync(path.join(out, `${name}.gltf`), JSON.stringify(gltf));
  for (const buf of gltf.buffers) fs.copyFileSync(path.join(src, buf.uri), path.join(out, buf.uri));
}

for (const [file, short] of Object.entries(TEXTURES)) {
  await sharp(path.join(src, `${file}.png`))
    .resize(TEXTURE_SIZE, TEXTURE_SIZE, { fit: 'fill' })
    .jpeg({ quality: 82, mozjpeg: true })
    .toFile(path.join(out, 'textures', `${short}.jpg`));
}

const total = fs
  .readdirSync(out, { recursive: true })
  .map((f) => path.join(out, f))
  .filter((f) => fs.statSync(f).isFile())
  .reduce((s, f) => s + fs.statSync(f).size, 0);
console.log(`完成：${PIECES.length} 個模組、${Object.keys(TEXTURES).length} 張貼圖，共 ${(total / 1024).toFixed(0)} KB → ${out}`);
