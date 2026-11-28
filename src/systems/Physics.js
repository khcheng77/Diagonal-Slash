import { config } from '../config.js';

/**
 * 動態載入 Rapier（wasm 約 2MB），不阻塞遊戲首次顯示。
 * 回傳 { RAPIER, world }；地面是一個大的固定方塊碰撞體。
 */
export async function createPhysics() {
  const { default: RAPIER } = await import('@dimforge/rapier3d-compat');
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: config.physics.gravity, z: 0 });
  world.timestep = config.loop.fixedStep;
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.5, 400).setTranslation(0, -0.5, 0).setFriction(1));
  return { RAPIER, world };
}
