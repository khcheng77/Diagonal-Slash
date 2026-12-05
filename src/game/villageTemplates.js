import { config } from '../config.js';

/**
 * 用 MegaKit 模組組出的中世紀建築樣板。
 * 回傳零件清單 { piece, x, y, z, rot }，座標為建築區域座標（原點在地面中心），rot 為繞 y 軸的弧度。
 *
 * 模組慣例（由模型尺寸推得）：
 * - 牆：寬 2m（x: -1..1）、高 3.12m，外側朝 +z
 * - 地板：2×2m
 * - 屋頂 Roof_RoundTiles_AxB：A 為 x 方向跨度、B 為 z 方向長度，屋脊沿 z；山牆 Roof_Front_BrickA 放在 z 兩端
 * 建築正面（門）朝 +z。
 * 公用建築（商店、公會、教堂）的屋頂改用 00GameDevs 屋頂模組（roof: 'module'），山牆照用 MegaKit。
 */

const HALF_PI = Math.PI / 2;

/**
 * 一般房屋：w×l 公尺（2 的倍數）、stories 層、山牆屋頂
 * @param {object} o
 * @param {number} o.w x 方向寬度（4 或 6）
 * @param {number} o.l z 方向長度
 * @param {number} o.stories 樓層數
 * @param {'Plaster'|'UnevenBrick'} [o.ground] 一樓牆面材質
 * @param {'Plaster'|'UnevenBrick'} [o.upper] 二樓以上牆面材質
 * @param {boolean} [o.chimney]
 * @param {'tiles'|'module'} [o.roof] 'module'＝00GameDevs 屋頂模組（公用建築；零件 RoofModule_WxL 由 ModelBuildingSystem 產生）
 */
function house({ w, l, stories, ground = 'Plaster', upper = 'Plaster', chimney = false, roof = 'tiles' }) {
  const g = config.villageModels.gridSize;
  const h = config.villageModels.storyHeight;
  const out = [];
  const add = (piece, x, y, z, rot = 0) => out.push({ piece, x, y, z, rot });
  const nx = w / g;
  const nz = l / g;

  for (let s = 0; s < stories; s++) {
    const y = s * h;
    const kind = s === 0 ? ground : upper;
    // 正面（+z）：一樓中間是門，其他是窗
    for (let i = 0; i < nx; i++) {
      const x = -w / 2 + g / 2 + i * g;
      const isDoor = s === 0 && i === Math.floor((nx - 1) / 2);
      add(isDoor ? `Wall_${kind}_Door_Round` : `Wall_${kind}_Window_Wide_Round`, x, y, l / 2, 0);
      if (!isDoor) add('Window_Wide_Round1', x, y, l / 2, 0);
      // 背面（-z）
      add(s > 0 && kind === 'Plaster' ? 'Wall_Plaster_WoodGrid' : `Wall_${kind}_Straight`, x, y, -l / 2, Math.PI);
    }
    // 兩側（±x）：中間開窗
    for (let j = 0; j < nz; j++) {
      const z = -l / 2 + g / 2 + j * g;
      const win = j === Math.floor(nz / 2);
      const wall = win ? `Wall_${kind}_Window_Wide_Round` : `Wall_${kind}_Straight`;
      add(wall, w / 2, y, z, HALF_PI);
      add(wall, -w / 2, y, z, -HALF_PI);
      if (win) {
        add('Window_Wide_Round1', w / 2, y, z, HALF_PI);
        add('Window_Wide_Round1', -w / 2, y, z, -HALF_PI);
      }
    }
    // 四角木柱
    for (const [cx, cz] of [
      [w / 2, l / 2],
      [-w / 2, l / 2],
      [w / 2, -l / 2],
      [-w / 2, -l / 2],
    ]) {
      add('Corner_Exterior_Wood', cx, y, cz, 0);
    }
    // 地板（一樓與各層樓板）：切開時看得到室內
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        add('Floor_WoodDark', -w / 2 + g / 2 + i * g, y + 0.02, -l / 2 + g / 2 + j * g, 0);
      }
    }
  }

  const top = stories * h;
  add(roof === 'module' ? `RoofModule_${w}x${l}` : `Roof_RoundTiles_${w}x${l}`, 0, top, 0, 0);
  add(`Roof_Front_Brick${w}`, 0, top, l / 2, 0);
  add(`Roof_Front_Brick${w}`, 0, top, -l / 2, Math.PI);
  if (chimney) add('Prop_Chimney', w / 4, top + 0.6, -l / 4, 0);
  return out;
}

/** 石造塔樓：4×4m、多層，頂端塔頂屋頂 */
function tower({ stories = 3 } = {}) {
  const g = config.villageModels.gridSize;
  const h = config.villageModels.storyHeight;
  const s = 4;
  const out = [];
  const add = (piece, x, y, z, rot = 0) => out.push({ piece, x, y, z, rot });
  for (let k = 0; k < stories; k++) {
    const y = k * h;
    for (let i = 0; i < s / g; i++) {
      const p = -s / 2 + g / 2 + i * g;
      const front = k === 0 && i === 0 ? 'Wall_UnevenBrick_Door_Round' : k > 0 && i === 1 ? 'Wall_UnevenBrick_Window_Wide_Round' : 'Wall_UnevenBrick_Straight';
      add(front, p, y, s / 2, 0);
      add(k > 0 && i === 0 ? 'Wall_UnevenBrick_Window_Wide_Round' : 'Wall_UnevenBrick_Straight', p, y, -s / 2, Math.PI);
      add('Wall_UnevenBrick_Straight', s / 2, y, p, HALF_PI);
      add('Wall_UnevenBrick_Straight', -s / 2, y, p, -HALF_PI);
      for (let j = 0; j < s / g; j++) add('Floor_UnevenBrick', p, y + 0.02, -s / 2 + g / 2 + j * g, 0);
    }
  }
  add('Roof_Tower_RoundTiles', 0, stories * h, 0, 0);
  return out;
}

export const villageTemplates = {
  cottage: () => house({ w: 4, l: 6, stories: 2, ground: 'UnevenBrick', upper: 'Plaster', chimney: true }),
  longhouse: () => house({ w: 6, l: 8, stories: 1, ground: 'Plaster', chimney: true }),
  shed: () => house({ w: 4, l: 4, stories: 1, ground: 'Plaster' }),
  // 兩層大宅：石造一樓、灰泥二樓
  townhouse: () => house({ w: 6, l: 6, stories: 2, ground: 'UnevenBrick', upper: 'Plaster', chimney: true }),
  // 兩層小屋：全灰泥
  smallCottage: () => house({ w: 4, l: 4, stories: 2, ground: 'Plaster', upper: 'Plaster' }),
  // 石造平房
  brickHouse: () => house({ w: 4, l: 6, stories: 1, ground: 'UnevenBrick', chimney: true }),
  // 商店小屋（不可破壞）：石造一樓、煙囪
  shop: () => house({ w: 4, l: 4, stories: 1, ground: 'UnevenBrick', chimney: true, roof: 'module' }),
  // 冒險者公會（不可破壞，每個村莊一間）：全石造的兩層大廳 6×8（村裡唯一這個尺寸的兩層建築）
  guild: () => house({ w: 6, l: 8, stories: 2, ground: 'UnevenBrick', upper: 'UnevenBrick', chimney: true, roof: 'module' }),
  tower: () => tower({ stories: 3 }),
  // 教堂（不可破壞）：石造正殿 4×6，後面接兩層鐘樓；區域座標 x ∈ [-2, 2]、z ∈ [-7.2, 3]，門朝 +z
  chapel: () => [
    ...house({ w: 4, l: 6, stories: 1, ground: 'UnevenBrick', roof: 'module' }),
    ...tower({ stories: 2 }).map((p) => ({ ...p, z: p.z - 5.2 })),
  ],
};
