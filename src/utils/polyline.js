import * as THREE from 'three';

/** 折線工具：Catmull-Rom 取樣、點到線段距離、線段格子索引（河流、道路、山脊共用） */

const EMPTY = [];

/** 控制點 [[x, z], ...] → 平滑曲線上間距約 step 的點 {x, z} */
export function samplePath(points, step) {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'centripetal',
  );
  const n = Math.max(2, Math.ceil(curve.getLength() / step));
  return curve.getSpacedPoints(n).map((p) => ({ x: p.x, z: p.z }));
}

/** 點到線段：回傳距離平方，參數 t 寫入 out.t */
export function segDist2(seg, x, z, out) {
  const dx = seg.bx - seg.ax;
  const dz = seg.bz - seg.az;
  const len2 = dx * dx + dz * dz || 1;
  let t = ((x - seg.ax) * dx + (z - seg.az) * dz) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = seg.ax + dx * t - x;
  const pz = seg.az + dz * t - z;
  out.t = t;
  return px * px + pz * pz;
}

/** 線段的格子索引：每格記下「影響範圍（pad）碰得到這格」的線段 */
export class SegmentGrid {
  constructor(cell = 32) {
    this.cell = cell;
    this.cells = new Map();
  }

  add(seg, pad) {
    const c = this.cell;
    const x0 = Math.floor((Math.min(seg.ax, seg.bx) - pad) / c);
    const x1 = Math.floor((Math.max(seg.ax, seg.bx) + pad) / c);
    const z0 = Math.floor((Math.min(seg.az, seg.bz) - pad) / c);
    const z1 = Math.floor((Math.max(seg.az, seg.bz) + pad) / c);
    for (let i = x0; i <= x1; i++) {
      for (let j = z0; j <= z1; j++) {
        const key = i * 100003 + j;
        let list = this.cells.get(key);
        if (!list) this.cells.set(key, (list = []));
        list.push(seg);
      }
    }
  }

  query(x, z) {
    return this.cells.get(Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell)) ?? EMPTY;
  }
}
