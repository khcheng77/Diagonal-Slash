/**
 * 決定性的亂數與 2D 梯度噪聲（Perlin 風格）。
 * 相同的種子與座標永遠得到相同結果，所以地形與植被不需要存檔也能重現。
 */

/** mulberry32：小而快的種子亂數，回傳 () => [0, 1) */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 兩個整數 → 32 位元雜湊（用來替每個區塊產生種子） */
export function hash2(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 144665)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** 建立一個 2D 梯度噪聲函式，輸出約在 [-1, 1] */
export function createNoise2D(seed) {
  const rand = mulberry32(seed);
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  // 8 個方向的梯度
  const gx = [1, -1, 0, 0, 0.7071, -0.7071, 0.7071, -0.7071];
  const gz = [0, 0, 1, -1, 0.7071, 0.7071, -0.7071, -0.7071];
  const grad = (h, x, z) => gx[h & 7] * x + gz[h & 7] * z;

  return (x, z) => {
    const xi = Math.floor(x);
    const zi = Math.floor(z);
    const xf = x - xi;
    const zf = z - zi;
    const X = xi & 255;
    const Z = zi & 255;
    const aa = perm[perm[X] + Z];
    const ab = perm[perm[X] + Z + 1];
    const ba = perm[perm[X + 1] + Z];
    const bb = perm[perm[X + 1] + Z + 1];
    const u = fade(xf);
    const v = fade(zf);
    const x1 = grad(aa, xf, zf) + u * (grad(ba, xf - 1, zf) - grad(aa, xf, zf));
    const x2 = grad(ab, xf, zf - 1) + u * (grad(bb, xf - 1, zf - 1) - grad(ab, xf, zf - 1));
    return (x1 + v * (x2 - x1)) * 1.414;
  };
}

/** 碎形疊加（fractal Brownian motion） */
export function fbm(noise, x, z, octaves, lacunarity = 2, gain = 0.5) {
  let sum = 0;
  let amp = 1;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x * freq, z * freq) * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}
