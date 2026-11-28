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
