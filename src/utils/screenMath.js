/**
 * 線段與軸對齊矩形是否相交（Liang–Barsky 裁切）。
 * 線段完全在矩形內也算相交。
 */
export function segmentIntersectsRect(x0, y0, x1, y1, minX, minY, maxX, maxY) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const clip = (p, q) => {
    if (p === 0) return q >= 0; // 平行於此邊：在內側才可能相交
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return (
    clip(-dx, x0 - minX) &&
    clip(dx, maxX - x0) &&
    clip(-dy, y0 - minY) &&
    clip(dy, maxY - y0)
  );
}

/** 角度差，結果在 [-π, π]。 */
export function shortestAngle(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** 與幀率無關的平滑係數。 */
export function dampFactor(sharpness, dt) {
  return 1 - Math.exp(-sharpness * dt);
}

/**
 * 把（可帶變換的）軸對齊包圍盒投影到螢幕，回傳 [minX, minY, maxX, maxY]（CSS px）。
 * 任一角在鏡頭後方時回傳 null。
 * @param {import('three').Box3} box
 * @param {import('three').Matrix4|null} matrix 區域→世界變換；null 表示 box 已是世界座標
 * @param {import('three').Camera} camera
 * @param {import('three').Vector3} tmp 暫存向量
 */
export function projectBoxToScreen(box, matrix, camera, tmp) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < 8; i++) {
    tmp.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
    if (matrix) tmp.applyMatrix4(matrix);
    tmp.project(camera);
    if (tmp.z > 1) return null;
    const x = ((tmp.x + 1) / 2) * w;
    const y = ((1 - tmp.y) / 2) * h;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}
