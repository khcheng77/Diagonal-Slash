import { config } from '../config.js';

/**
 * iOS Safari 不理會 viewport 的 user-scalable=no（iOS 10 起），點兩下或兩指捏合仍會放大，
 * 放大後遊戲畫面回不來。這裡：
 * - 擋掉 iOS 的捏合手勢（gesturestart／gesturechange）與帶縮放的 touchmove（e.scale ≠ 1）
 * - 擋掉「快速點兩下」的第二下 touchend（雙擊放大）；被擋掉的那一下如果是按鈕，自己補送 click
 *   （指標事件 pointerdown／pointerup 在 touchend 之前就送出了，斬擊、搖桿、攻擊按鈕不受影響）
 * - 萬一還是被放大了（visualViewport.scale > 1），重設 viewport meta 讓畫面縮回 1 倍
 * 方向改變（轉成橫向／直向）時 iOS 的 resize 有時來得太早、尺寸還沒更新：轉向後再補發幾次 resize。
 */
export function installMobileGuards() {
  const c = config.input.mobileGuard;
  const opts = { passive: false };
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, (e) => e.preventDefault(), opts);
  document.addEventListener('dblclick', (e) => e.preventDefault(), opts);
  document.addEventListener(
    'touchmove',
    (e) => {
      if (typeof e.scale === 'number' && e.scale !== 1) e.preventDefault();
    },
    opts,
  );
  let lastEnd = -Infinity;
  document.addEventListener(
    'touchend',
    (e) => {
      if (e.timeStamp - lastEnd < c.doubleTapMs && e.cancelable) {
        e.preventDefault();
        const target = e.target instanceof Element ? e.target.closest('button, label, input, select, [role="button"]') : null;
        if (target && !target.disabled) target.click();
      }
      lastEnd = e.timeStamp;
      resetZoom();
    },
    opts,
  );

  const meta = document.querySelector('meta[name="viewport"]');
  const original = meta?.getAttribute('content') ?? '';
  let resetting = false;
  function resetZoom() {
    const vv = window.visualViewport;
    if (!meta || !vv || vv.scale <= c.zoomTolerance || resetting) return;
    // 改一下 content 再改回來：Safari 會重新套用 initial-scale=1、maximum-scale=1
    resetting = true;
    meta.setAttribute('content', `${original}, minimum-scale=1`);
    requestAnimationFrame(() => {
      meta.setAttribute('content', original);
      window.scrollTo(0, 0);
      resetting = false;
    });
  }
  window.visualViewport?.addEventListener('resize', resetZoom);

  // 轉向後補發 resize（iOS 轉向時的尺寸常常延遲更新）
  const refire = () => {
    for (const ms of c.orientationRefreshMs) setTimeout(() => window.dispatchEvent(new Event('resize')), ms);
  };
  window.addEventListener('orientationchange', refire);
  screen.orientation?.addEventListener?.('change', refire);
}
