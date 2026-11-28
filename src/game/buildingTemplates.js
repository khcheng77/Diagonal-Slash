import { config } from '../config.js';

/**
 * 中世紀建築樣板：以方塊格子產生一棟建築的所有方塊。
 * 座標為建築區域座標（原點在地面中心），單位公尺。
 * 每個方塊：{ x, y, z, color }，大小一律為 config.village.blockSize。
 *
 * 色彩鍵：stone 石牆、plaster 灰泥、timber 木樑、roof 屋瓦、door 門、window 窗
 */

const WINDOW = 'window';

/** 依格子索引換算方塊中心位置 */
function cellToPos(ix, iy, iz, w, d) {
  const b = config.village.blockSize;
  return { x: (ix - (w - 1) / 2) * b, y: (iy + 0.5) * b, z: (iz - (d - 1) / 2) * b };
}

/**
 * 有山牆屋頂的房子（農舍、長屋、小屋共用）
 * @param {object} o
 * @param {number} o.w 寬（格數，x 方向）
 * @param {number} o.d 深（格數，z 方向；正面在 +z）
 * @param {number} o.h 牆高（格數）
 * @param {number} o.stoneRows 底部幾層是石牆
 * @param {number[]} o.doorCols 門所在的 x 格
 * @param {number[][]} o.frontWindows 正面窗戶的 x 格（每組一扇）
 * @param {number[][]} o.sideWindows 側面窗戶的 z 格
 */
function gableHouse({ w, d, h, stoneRows, doorCols, frontWindows = [], sideWindows = [] }) {
  const blocks = [];
  const add = (ix, iy, iz, color) => blocks.push({ ...cellToPos(ix, iy, iz, w, d), color });
  const windowRow = Math.min(3, h - 2);
  const frontWin = new Set(frontWindows.flat());
  const sideWin = new Set(sideWindows.flat());

  // 牆
  for (let iy = 0; iy < h; iy++) {
    for (let ix = 0; ix < w; ix++) {
      for (let iz = 0; iz < d; iz++) {
        const edgeX = ix === 0 || ix === w - 1;
        const edgeZ = iz === 0 || iz === d - 1;
        if (!edgeX && !edgeZ) continue;

        let color = iy < stoneRows ? 'stone' : 'plaster';
        if (iy >= stoneRows) {
          const corner = edgeX && edgeZ;
          const post = edgeZ && !edgeX && ix % 3 === 0;
          if (corner || post || iy === h - 1) color = 'timber';
        }
        // 正面（+z）的門與窗
        if (iz === d - 1 && !edgeX) {
          if (doorCols.includes(ix) && iy < Math.min(4, h - 1)) color = 'door';
          else if (frontWin.has(ix) && iy === windowRow) color = WINDOW;
        }
        // 兩側（x 端）的窗
        if (edgeX && !edgeZ && sideWin.has(iz) && iy === windowRow) color = WINDOW;
        add(ix, iy, iz, color);
      }
    }
  }

  // 山牆屋頂：屋脊沿 x，向 z 兩側逐層內縮；四周外伸一格
  for (let k = 0; ; k++) {
    const lo = -1 + k;
    const hi = d - k;
    if (lo > hi) break;
    const iy = h + k;
    for (let ix = -1; ix <= w; ix++) {
      add(ix, iy, lo, 'roof');
      if (hi !== lo) add(ix, iy, hi, 'roof');
    }
    // 山牆（兩端三角形牆面）
    for (let iz = lo + 1; iz <= hi - 1; iz++) {
      add(0, iy, iz, 'plaster');
      add(w - 1, iy, iz, 'plaster');
    }
    if (hi - lo <= 1) break;
  }
  return blocks;
}

/** 石造瞭望塔：中空、頂層有地板與城垛 */
function tower({ w = 6, d = 6, h = 14 } = {}) {
  const blocks = [];
  const add = (ix, iy, iz, color) => blocks.push({ ...cellToPos(ix, iy, iz, w, d), color });
  for (let iy = 0; iy < h; iy++) {
    for (let ix = 0; ix < w; ix++) {
      for (let iz = 0; iz < d; iz++) {
        const edge = ix === 0 || ix === w - 1 || iz === 0 || iz === d - 1;
        const floor = iy === h - 1; // 頂樓地板
        if (!edge && !floor) continue;
        let color = 'stone';
        const mid = ix === Math.floor(w / 2) || iz === Math.floor(d / 2);
        if (edge && iz === d - 1 && (ix === 2 || ix === 3) && iy < 4) color = 'door';
        else if (edge && mid && (iy === 6 || iy === 7 || iy === 10)) color = WINDOW; // 箭孔
        else if (floor && !edge) color = 'timber';
        add(ix, iy, iz, color);
      }
    }
  }
  // 城垛
  for (let ix = 0; ix < w; ix++) {
    for (let iz = 0; iz < d; iz++) {
      const edge = ix === 0 || ix === w - 1 || iz === 0 || iz === d - 1;
      if (edge && (ix + iz) % 2 === 0) add(ix, h, iz, 'stone');
    }
  }
  return blocks;
}

export const buildingTemplates = {
  cottage: () =>
    gableHouse({ w: 10, d: 8, h: 6, stoneRows: 2, doorCols: [4, 5], frontWindows: [[1, 2], [7, 8]], sideWindows: [[3, 4]] }),
  longhouse: () =>
    gableHouse({ w: 14, d: 8, h: 5, stoneRows: 1, doorCols: [6, 7], frontWindows: [[2, 3], [10, 11]], sideWindows: [[3, 4]] }),
  shed: () => gableHouse({ w: 6, d: 6, h: 4, stoneRows: 1, doorCols: [2, 3] }),
  tower: () => tower(),
};

export const WINDOW_COLOR = '#2f3d4c';
