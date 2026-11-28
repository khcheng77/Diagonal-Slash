/**
 * 把 Quaternius「RPG Characters」（CC0，只有 FBX）轉成遊戲用的 .glb。
 *
 *   node scripts/prepare-character-assets.mjs <解壓後的「RPG Characters - Nov 2020」資料夾>
 *
 * 需要 Playwright（Chromium）：在無頭瀏覽器裡用 three.js 自己的 FBXLoader 讀取、GLTFExporter 匯出，
 * 不需要額外的轉檔工具。
 * - FBX 的材質沒有指向貼圖：依材質名稱對應到 Textures/ 裡的圖，並縮成 512px JPG 內嵌
 * - 只保留 KEEP_CLIPS 裡的動作（去掉 "CharacterArmature|" 前綴）
 * - 再用 gltf-transform 精簡：去掉多餘的關鍵影格、合併重複資料、量化頂點（KHR_mesh_quantization）
 * - 輸出到 public/assets/characters/<名稱>.glb
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { resample, dedup, prune, quantize } from '@gltf-transform/functions';

// 用 require 載入：全域安裝或專案內安裝的 Playwright 都找得到
const { chromium } = createRequire(import.meta.url)('playwright');

const MODELS = ['Warrior', 'Rogue', 'Wizard', 'Cleric', 'Monk'];
const KEEP_CLIPS = ['Idle', 'Walk', 'Run', 'RecieveHit', 'Death', 'Sword_AttackFast', 'Dagger_Attack', 'Spell1', 'Spell2', 'Attack', 'Attack2'];
const TEXTURE_SIZE = 512;
// FBX 材質名稱 → 貼圖檔名（沒列出的就用「材質名稱.png」）
const TEXTURE_ALIASES = { Bow_Texture: 'Ranger_Bow_Texture' };

const src = process.argv[2];
if (!src || !fs.existsSync(path.join(src, 'FBX'))) {
  console.error('用法：node scripts/prepare-character-assets.mjs <「RPG Characters - Nov 2020」資料夾>');
  process.exit(1);
}
const threeRoot = path.resolve('node_modules/three');
const out = path.resolve('public/assets/characters');
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.route('http://local/**', (route) => {
  const u = decodeURIComponent(new URL(route.request().url()).pathname);
  if (u === '/index.html') {
    return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><script type="importmap">{"imports":{"three":"http://local/three/build/three.module.js","three/addons/":"http://local/three/examples/jsm/"}}</script>',
    });
  }
  const file = u.startsWith('/three/') ? path.join(threeRoot, u.slice(7)) : u.startsWith('/src/') ? path.join(src, u.slice(5)) : null;
  if (!file || !fs.existsSync(file)) return route.fulfill({ status: 404, body: u });
  const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.png') ? 'image/png' : 'application/octet-stream';
  route.fulfill({ body: fs.readFileSync(file), headers: { 'content-type': type } });
});
await page.goto('http://local/index.html');

for (const name of MODELS) {
  const result = await page.evaluate(
    async ({ name, keep, size, aliases }) => {
      const THREE = await import('three');
      const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
      const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
      const obj = await new FBXLoader().loadAsync(`http://local/src/FBX/${name}.fbx`);

      // 貼圖：依材質名稱載入、縮圖成 JPG
      const cache = new Map();
      const texture = async (matName) => {
        const file = aliases[matName] ?? matName;
        if (cache.has(file)) return cache.get(file);
        const img = new Image();
        img.src = `http://local/src/Textures/${file}.png`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        canvas.getContext('2d').drawImage(img, 0, 0, size, size);
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.userData.mimeType = 'image/jpeg';
        cache.set(file, tex);
        return tex;
      };
      const meshes = [];
      obj.traverse((o) => o.isMesh && meshes.push(o));
      for (const m of meshes) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const converted = await Promise.all(
          mats.map(async (src) => new THREE.MeshStandardMaterial({ name: src.name, map: await texture(src.name), roughness: 1, metalness: 0 })),
        );
        m.material = Array.isArray(m.material) ? converted : converted[0];
      }

      const clips = obj.animations
        .map((c) => {
          c.name = c.name.replace(/^.*\|/, '');
          return c;
        })
        .filter((c) => keep.includes(c.name));
      const glb = await new GLTFExporter().parseAsync(obj, { binary: true, animations: clips, onlyVisible: false });
      const bytes = new Uint8Array(glb);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { data: btoa(bin), clips: clips.map((c) => c.name) };
    },
    { name, keep: KEEP_CLIPS, size: TEXTURE_SIZE, aliases: TEXTURE_ALIASES },
  );
  const file = path.join(out, `${name}.glb`);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.readBinary(new Uint8Array(Buffer.from(result.data, 'base64')));
  await doc.transform(resample(), dedup(), prune(), quantize());
  fs.writeFileSync(file, await io.writeBinary(doc));
  console.log(`${name}.glb  ${(fs.statSync(file).size / 1024).toFixed(0)} KB  動作：${result.clips.join(', ')}`);
}
fs.copyFileSync(path.join(src, 'License.txt'), path.join(out, 'LICENSE-Quaternius-RPGCharacters.txt'));
await browser.close();
