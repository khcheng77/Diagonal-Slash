import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from './terrain.js';

const _target = new THREE.Vector3();

/**
 * 戰鬥事件的調度：
 * - 處理怪物每一步回報的事件（近戰、射箭、蓄力、Boss 重踏與召喚、區域魔王開戰／脫戰）
 * - 決定 Boss 何時出現（每 config.boss.everyLevels 級；玩家倒下時延後重新出現）
 * - 對應的音效、震動、煙塵與提示
 */
export class EncounterDirector {
  constructor(game) {
    this.game = game;
    this.bossTimer = -1; // >= 0：倒數後生成 Boss
  }

  /** 玩家受傷（含音效與震動）；回傳是否真的扣血 */
  hurtPlayer(damage, fromX, fromZ, extraKnockback = 0) {
    const { player, cameraFollow, sfx } = this.game;
    if (player.riding) return false; // 在飛天船上：地面的怪物打不到
    if (!player.takeDamage(damage, fromX, fromZ)) return false;
    if (extraKnockback > 0) {
      const dx = player.position.x - fromX;
      const dz = player.position.z - fromZ;
      const len = Math.hypot(dx, dz) || 1;
      player.velocity.x += (dx / len) * extraKnockback;
      player.velocity.z += (dz / len) * extraKnockback;
    }
    cameraFollow.addTrauma(config.feedback.hurtTrauma);
    sfx.play('hurt');
    return true;
  }

  /** 打中玩家或同伴 */
  hurt(target, damage, fromX, fromZ, extraKnockback = 0) {
    // 村莊的牆（含門）擋住攻擊：牆內是安全的，除非牆被砍出缺口
    if (this.game.walls?.blocks(fromX, fromZ, target.position.x, target.position.z, 'attack')) return false;
    if (target === this.game.player) return this.hurtPlayer(damage, fromX, fromZ, extraKnockback);
    if (target.isCaravan) return this.game.quests.hurtCaravan(damage);
    return this.game.companions.hurt(target, damage, fromX, fromZ, extraKnockback);
  }

  /** @param {{monster: import('../entities/Monster.js').Monster, event: object, target: object}[]} events */
  handleEvents(events) {
    const g = this.game;
    for (const { monster, event, target } of events) {
      switch (event.type) {
        case 'melee':
          this.hurt(target ?? g.player, event.damage, monster.position.x, monster.position.z);
          break;
        case 'shoot': {
          const p = (target ?? g.player).position;
          _target.set(p.x, p.y + 1.1, p.z);
          g.projectiles.fire(event.from, _target, monster.damage);
          g.sfx.play('bow');
          break;
        }
        case 'windup':
          g.sfx.play('growl');
          break;
        case 'slamWarn':
          g.sfx.play('warn');
          break;
        case 'slam': {
          const b = config.boss;
          // 重踏打中範圍內的玩家與所有同伴
          for (const t of [g.player, ...g.companions.grounded, ...g.quests.targets]) {
            const d = Math.hypot(t.position.x - event.x, t.position.z - event.z);
            if (d <= event.radius) this.hurt(t, event.damage, event.x, event.z, b.slamKnockback);
          }
          g.dust.burst(event.x, heightAt(event.x, event.z) + 0.2, event.z, event.radius * 0.8, 50, 1.6);
          g.cameraFollow.addTrauma(b.slamTrauma);
          g.sfx.play('slam');
          break;
        }
        case 'engage':
          g.sfx.play('roar');
          g.cameraFollow.addTrauma(0.35);
          if (monster.lair?.isKing) g.banner.show(`${monster.def.name} 開戰！`, ['重踏一擊致命：看到紅色警示圈就快逃！', `護衛大軍還有 ${g.spawner.hordeRemaining()} 隻`], 'red');
          else g.banner.show(`區域魔王：${monster.def.name}`, ['小心地面的紅色警示圈！', '離開巢穴太遠牠會回去休息'], 'red');
          break;
        case 'disengage':
          g.banner.show(`${monster.def.name} 回到巢穴了`);
          break;
        case 'summon':
          g.spawner.summonAround(monster.position.x, monster.position.z, event.count);
          g.dust.burst(monster.position.x, monster.position.y + 0.3, monster.position.z, config.boss.summonRadius, 30, 0.8);
          g.sfx.play('roar');
          break;
        default:
          break;
      }
    }
  }

  /** 每個邏輯步呼叫：處理 Boss 生成倒數 */
  fixedUpdate(dt) {
    if (this.bossTimer < 0) return;
    this.bossTimer -= dt;
    if (this.bossTimer <= 0) {
      this.bossTimer = -1;
      this.spawnBoss();
    }
  }

  /** 升級時呼叫：到達 Boss 等級就排程出現（等升級橫幅播完） */
  onLevelUp(level) {
    if (level % config.boss.everyLevels === 0 && !this.game.spawner.boss) this.bossTimer = 2.2;
  }

  /** 玩家倒下清場：如果 Boss 在場，過一陣子再讓它回來 */
  onPlayerDeath(hadBoss) {
    if (hadBoss) this.bossTimer = config.boss.respawnDelay;
  }

  spawnBoss() {
    const g = this.game;
    if (g.spawner.boss) return;
    const boss = g.spawner.spawnBoss(g.player, g.cameraFollow.forward);
    if (!boss) {
      this.bossTimer = config.boss.retryDelay; // 玩家在村莊牆內：等出村再出現
      return;
    }
    g.dust.burst(boss.position.x, boss.position.y + 0.3, boss.position.z, 2.5, 60, 1.4);
    g.cameraFollow.addTrauma(0.5);
    g.sfx.play('roar');
    g.banner.show(`BOSS：${config.boss.name}`, ['小心地面的紅色警示圈！'], 'red');
  }

  onBossKilled(boss) {
    const g = this.game;
    g.hitStop.trigger(config.feedback.hitStopMax);
    g.cameraFollow.addTrauma(0.8);
    g.dust.burst(boss.position.x, boss.position.y + 0.5, boss.position.z, 2.5, 60, 1.6);
    g.sfx.play('victory');
    const title = boss.lair?.isKing || boss.isLeader ? `擊敗${boss.def.name}！` : boss.lair ? `擊敗區域魔王「${boss.def.name}」！` : '擊敗 BOSS！';
    g.banner.show(title, [`獲得 ${Math.round(boss.xp)} XP`]);
  }
}
