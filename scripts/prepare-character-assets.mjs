/**
 * 把 KayKit「Character Pack : Adventurers」（CC0，內含 .glb）精簡成遊戲用的 .glb。
 *
 *   node scripts/prepare-character-assets.mjs <解壓或 clone 後的 KayKit Adventurers 資料夾>
 *
 * 處理項目：
 * - 只保留遊戲需要的動作，並將基礎動作改名成統一命名（Walking_A→Walk、Running_A→Run、Hit_A→Hit、Death_A→Death）
 * - 內嵌貼圖縮成 512px PNG（KayKit 為色塊圖集，PNG 無損壓縮體積小且不色偏）
 * - 用 gltf-transform 精簡：去掉多餘關鍵影格、合併重複資料、量化頂點（KHR_mesh_quantization）
 * - 輸出到 public/assets/characters/<名稱>.glb，並複製 CC0 授權檔
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { resample, dedup, prune, quantize } from '@gltf-transform/functions';

const MODELS = {
  Knight: ['1H_Melee_Attack_Slice_Diagonal', '2H_Melee_Attack_Slice'],
  Barbarian: ['2H_Melee_Attack_Chop'],
  Mage: ['Spellcast_Shoot', 'Spellcast_Raise'],
  Rogue: ['1H_Melee_Attack_Slice_Diagonal', 'Sit_Chair_Idle'], // Sit_Chair_Idle：商人坐在馬車上
  Rogue_Hooded: ['Dualwield_Melee_Attack_Slice'],
};

const BASE_CLIPS = new Map([
  ['Idle', 'Idle'],
  ['Walking_A', 'Walk'],
  ['Running_A', 'Run'],
  ['Hit_A', 'Hit'],
  ['Death_A', 'Death'],
]);

const TEXTURE_SIZE = 512;

const srcArg = process.argv[2];
if (!srcArg) {
  console.error('用法：node scripts/prepare-character-assets.mjs <KayKit Adventurers 資料夾>');
  process.exit(1);
}

// 支援傳入 repo 根目錄或內層 addons/kaykit_character_pack_adventures 資料夾
const candidates = [
  srcArg,
  path.join(srcArg, 'addons/kaykit_character_pack_adventures'),
];
const packRoot = candidates.find((p) => fs.existsSync(path.join(p, 'Characters/gltf')));
if (!packRoot) {
  console.error(`找不到 Characters/gltf 資料夾：${srcArg}`);
  process.exit(1);
}

const gltfDir = path.join(packRoot, 'Characters/gltf');
const out = path.resolve('public/assets/characters');
fs.mkdirSync(out, { recursive: true });

// 清除舊的模型與授權檔
for (const f of fs.readdirSync(out)) {
  if (f.endsWith('.glb') || f.startsWith('LICENSE-')) fs.unlinkSync(path.join(out, f));
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

for (const [name, extraClips] of Object.entries(MODELS)) {
  const doc = await io.read(path.join(gltfDir, `${name}.glb`));
  const root = doc.getRoot();

  // 只保留需要的動作並統一命名
  const keepExtra = new Set(extraClips);
  const keptNames = [];
  for (const anim of root.listAnimations()) {
    const oldName = anim.getName();
    if (BASE_CLIPS.has(oldName)) {
      const renamed = BASE_CLIPS.get(oldName);
      anim.setName(renamed);
      keptNames.push(renamed);
    } else if (keepExtra.has(oldName)) {
      keptNames.push(oldName);
    } else {
      for (const ch of anim.listChannels()) ch.dispose();
      for (const s of anim.listSamplers()) s.dispose();
      anim.dispose();
    }
  }

  // 縮小並壓縮內嵌貼圖（保留 PNG 避免色塊圖集 JPEG 暈染）
  for (const tex of root.listTextures()) {
    const img = tex.getImage();
    if (!img) continue;
    const resized = await sharp(Buffer.from(img))
      .resize(TEXTURE_SIZE, TEXTURE_SIZE, { fit: 'inside' })
      .png({ compressionLevel: 9, palette: true })
      .toBuffer();
    tex.setImage(new Uint8Array(resized));
    tex.setMimeType('image/png');
  }

  await doc.transform(resample(), dedup(), prune(), quantize());

  const outFile = path.join(out, `${name}.glb`);
  fs.writeFileSync(outFile, await io.writeBinary(doc));
  console.log(`${name}.glb  ${(fs.statSync(outFile).size / 1024).toFixed(0)} KB  動作：${keptNames.join(', ')}`);
}

const licenseSrc = path.join(packRoot, 'LICENSE.txt');
if (fs.existsSync(licenseSrc)) {
  fs.copyFileSync(licenseSrc, path.join(out, 'LICENSE-KayKit-Adventurers.txt'));
}
