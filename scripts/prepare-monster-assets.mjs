/**
 * 把 Quaternius「Ultimate Monsters」（CC0）的 glTF 轉成遊戲用的精簡 .glb。
 *
 *   node scripts/prepare-monster-assets.mjs [來源資料夾，預設 assets-src/ultimate-monsters]
 *
 * - 只轉 MODELS 列出的模型（對應遊戲裡的敵人種類，見 config.monsterModels）
 * - 只保留 KEEP_CLIPS 列出的動作，其餘動作與沒用到的資料一併移除
 * - base64 內嵌的 .gltf 轉成二進位 .glb（較小、載入較快），輸出到 public/assets/monsters/
 */
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { prune, dedup } from '@gltf-transform/functions';

const MODELS = ['Orc', 'Ninja', 'Tribal', 'Yeti', 'Demon', 'Orc_Skull', 'BlueDemon', 'MushroomKing'];
const KEEP_CLIPS = ['Idle', 'Walk', 'Run', 'Punch', 'Weapon', 'HitReact'];

const src = process.argv[2] ?? 'assets-src/ultimate-monsters';
const out = path.resolve('public/assets/monsters');
fs.mkdirSync(out, { recursive: true });
const io = new NodeIO();

for (const name of MODELS) {
  const doc = await io.read(path.join(src, `${name}.gltf`));
  for (const anim of doc.getRoot().listAnimations()) {
    if (!KEEP_CLIPS.includes(anim.getName())) anim.dispose();
  }
  await doc.transform(dedup(), prune());
  const file = path.join(out, `${name}.glb`);
  await io.write(file, doc);
  const clips = doc.getRoot().listAnimations().map((a) => a.getName());
  console.log(`${name}.glb  ${(fs.statSync(file).size / 1024).toFixed(0)} KB  動作：${clips.join(', ')}`);
}
