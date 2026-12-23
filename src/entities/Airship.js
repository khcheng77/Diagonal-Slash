import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { shortestAngle } from '../utils/screenMath.js';

/**
 * 飛天船（秘技 crazyboat）：玩家站在船尾樓上，整艘船跟著玩家飛（船＝玩家的移動，XZ 仍是 player.position）。
 * 模型是使用者以 Prisma Render 做的中世紀帆船（config.airship.model，loadVehicleAsset 合併成 1 個 draw call）；
 * 載入失敗就用內建的方塊船。
 *
 * 狀態：off → rising（玩家跳上甲板、船從地面升到 altitude）→ flying → landing（降回地面）→ off（玩家落地）。
 * 這段期間 player.flightY 是玩家腳底的世界高度（Player.fixedUpdate 用它取代地面高度）、player.riding 為真：
 * 不受地形、建築、河、牆的碰撞，怪物打不到（EncounterDirector.hurtPlayer 直接忽略）。
 */
const _v = new THREE.Vector3();

export class Airship {
  /** @param {THREE.BufferGeometry|null} geometry */
  constructor(scene, geometry) {
    const c = config.airship;
    this.scale = geometry ? c.model.parts[0].scale ?? 1 : 1;
    this.stand = new THREE.Vector3(...c.stand).multiplyScalar(this.scale); // 船的區域座標（已乘縮放）
    this.object = new THREE.Group();
    this.object.name = 'airship';
    this.object.visible = false;
    this.hull = new THREE.Group(); // 搖晃、側傾轉這一層
    this.object.add(this.hull);
    if (geometry) {
      this.material = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: false });
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.castShadow = true;
      this.hull.add(mesh);
    } else {
      this.material = new THREE.MeshLambertMaterial({ color: c.fallbackColor });
      this._buildFallback();
    }
    // 側傾與浮動繞玩家站的地方轉（hull 的原點在站立點），玩家不會滑出船外
    for (const m of this.hull.children) m.position.sub(this.stand);
    this.hull.position.copy(this.stand);
    this._addSeeThrough(this.material);
    this.hull.traverse((o) => o.isMesh && o.material !== this.material && this._addSeeThrough(o.material));
    scene.add(this.object);

    this.state = 'off';
    this.y = 0; // 船底（模型原點）的世界高度
    this.prevY = 0;
    this.lift = 0; // 船底離地面的高度（起飛、降落時變化）
    this.time = 0;
    this.bank = 0;
    this._prevYaw = 0;
  }

  /**
   * 擋在玩家前面的船身（帆、桅杆、船頭）以玩家為中心網點透明：
   * 比玩家近鏡頭、而且在玩家周圍 seeThrough.radius 公尺（在玩家的深度量）內的部分依距離淡出，最少留 minAlpha
   */
  _addSeeThrough(material) {
    const st = config.airship.seeThrough;
    this.seeUniforms ??= { uSeeCenter: { value: new THREE.Vector3(0, 0, -1e6) } };
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uSeeCenter = this.seeUniforms.uSeeCenter;
      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        /* glsl */ `uniform vec3 uSeeCenter;
void main() {
  {
    vec3 fp = -vViewPosition;
    float pz = -uSeeCenter.z;
    if (fp.z > uSeeCenter.z + ${st.depthMargin.toFixed(2)} && pz > 0.0) {
      float d = length(fp.xy / max(-fp.z, 0.01) - uSeeCenter.xy / pz) * pz;
      float keep = max(smoothstep(${(st.radius * st.inner).toFixed(2)}, ${st.radius.toFixed(2)}, d), ${st.minAlpha.toFixed(2)});
      float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (keep < 1.0 && keep <= ign) discard;
    }
  }`,
      );
    };
    material.customProgramCacheKey = () => 'airship-see-through';
  }

  /** 內建的方塊船（模型載入失敗時）：船身、船尾樓、桅杆、帆 */
  _buildFallback() {
    const box = (w, h, d, x, y, z, color) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), color ? new THREE.MeshLambertMaterial({ color }) : this.material);
      m.position.set(x, y, z);
      m.castShadow = true;
      this.hull.add(m);
    };
    const s = this.stand;
    box(3, 2.2, 11, 0, 1.1, 0);
    box(2.6, s.y - 2.2, 2.4, 0, (s.y + 2.2) / 2, s.z - 1.0);
    box(0.25, 7, 0.25, 0, 5.5, 0.5);
    box(4, 3.2, 0.1, 0, 6.5, 0.7, config.airship.fallbackSail);
  }

  get active() {
    return this.state !== 'off';
  }

  /** 開始（玩家跳上甲板，船從地面升起） */
  start(player) {
    if (this.active && this.state !== 'landing') return;
    if (!this.active) {
      this.y = this.prevY = this._ground(player);
      this.lift = 0;
      this._prevYaw = player.yaw;
      this.bank = 0;
    }
    this.state = 'rising';
    this.object.visible = true;
    player.riding = true;
    player.speedFactor = config.airship.speedFactor;
    player.flightY = this.y + this.stand.y;
  }

  /** 開始降落（到地面後 onLanded） */
  land() {
    if (this.state === 'rising' || this.state === 'flying') this.state = 'landing';
  }

  /** 立刻收起來（倒下時） */
  stopNow(player) {
    this.state = 'off';
    this.object.visible = false;
    this._release(player);
  }

  _release(player) {
    player.riding = false;
    player.flightY = null;
    player.speedFactor = 1;
  }

  /** 船身前後幾個點的最高地面（翻山時提早爬升） */
  _ground(player) {
    let h = -Infinity;
    const sx = Math.sin(player.yaw);
    const sz = Math.cos(player.yaw);
    for (const d of config.airship.groundSamples) h = Math.max(h, heightAt(player.position.x + sx * d, player.position.z + sz * d));
    return h;
  }

  /**
   * 每個邏輯步（在 player.fixedUpdate 之前）：決定船的高度，給玩家腳底的高度。
   * @returns {boolean} 這一步剛降落（玩家要找地方站）
   */
  fixedUpdate(dt, player) {
    if (!this.active) return false;
    const c = config.airship;
    this.time += dt;
    this.prevY = this.y;
    if (this.state === 'rising') {
      this.lift = Math.min(c.altitude, this.lift + c.climbSpeed * dt);
      if (this.lift >= c.altitude) this.state = 'flying';
    } else if (this.state === 'landing') {
      this.lift = Math.max(0, this.lift - c.climbSpeed * dt);
    }
    const ground = this._ground(player);
    const want = ground + this.lift;
    // 平滑追上（往上比較快，避免撞山）；起降時直接跟著 lift
    const k = 1 - Math.exp(-(want > this.y ? c.riseSharpness : c.sinkSharpness) * dt);
    this.y = this.state === 'flying' ? this.y + (want - this.y) * k : Math.max(want, this.y + (want - this.y) * Math.min(1, k * 4));
    this.y = Math.max(this.y, ground);
    player.flightY = this.y + this.stand.y;
    if (this.state === 'landing' && this.lift <= 0) {
      this.state = 'off';
      this.object.visible = false;
      this._release(player);
      return true;
    }
    return false;
  }

  /**
   * 船上某個位置（原檔座標，乘縮放前）在這個邏輯步的世界座標（公主的座位用）
   * @param {number[]} local
   */
  localToWorld(local, player, out = new THREE.Vector3()) {
    const s = this.scale;
    const lx = local[0] * s - this.stand.x;
    const lz = local[2] * s - this.stand.z;
    const sin = Math.sin(player.yaw);
    const cos = Math.cos(player.yaw);
    out.set(player.position.x + lx * cos + lz * sin, player.position.y + (local[1] * s - this.stand.y), player.position.z - lx * sin + lz * cos);
    return out;
  }

  /** 跟著玩家（插值後的 player.object）擺放；上下浮動、轉彎時側傾 */
  render(alpha, frameDt, player) {
    if (!this.active) return;
    const c = config.airship;
    const o = player.object;
    const yaw = o.rotation.y;
    const turn = frameDt > 0 ? shortestAngle(this._prevYaw, yaw) / frameDt : 0;
    this._prevYaw = yaw;
    const targetBank = THREE.MathUtils.clamp(-turn * c.bankPerTurn, -c.maxBank, c.maxBank);
    this.bank += (targetBank - this.bank) * Math.min(1, frameDt * c.bankSharpness);
    const flying = Math.min(1, this.lift / c.altitude);
    const bob = Math.sin(this.time * c.bobSpeed * Math.PI * 2) * c.bob * flying;
    this.object.rotation.set(0, yaw, 0);
    // 原點＝玩家腳底往回推站立點（玩家在船上的位置固定）
    _v.copy(this.stand).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
    this.object.position.set(o.position.x - _v.x, o.position.y - this.stand.y, o.position.z - _v.z);
    this.hull.position.set(this.stand.x, this.stand.y + bob, this.stand.z);
    this.hull.rotation.set(Math.sin(this.time * c.bobSpeed * Math.PI * 1.3) * c.pitch * flying, 0, this.bank * flying);
    player.object.position.y += bob; // 玩家跟著船上下
  }

  /** 透視圈的中心：玩家胸口（鏡頭座標）；在鏡頭更新之後呼叫 */
  updateSeeThrough(player, camera) {
    if (!this.active) return;
    camera.updateMatrixWorld();
    this.seeUniforms.uSeeCenter.value.copy(player.object.position).setY(player.object.position.y + config.airship.seeThrough.height).applyMatrix4(camera.matrixWorldInverse);
  }
}
