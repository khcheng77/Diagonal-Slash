import * as THREE from 'three';
import { config } from '../config.js';
import { heightAt } from '../game/terrain.js';
import { shortestAngle } from '../utils/screenMath.js';

/**
 * 飛天船（秘技 crazyboat）：玩家站在船尾樓上，整艘船跟著玩家飛（船＝玩家的移動，XZ 仍是 player.position）。
 * 模型是使用者以 Prisma Render 做的中世紀帆船（this.def.model，loadVehicleAsset 合併成 1 個 draw call）；
 * 載入失敗就用內建的方塊船。
 *
 * 狀態：off → rising（玩家跳上甲板、船從地面升到 altitude）→ flying → landing（降回地面）→ off（玩家落地）。
 * 這段期間 player.flightY 是玩家腳底的世界高度（Player.fixedUpdate 用它取代地面高度）、player.riding 為真：
 * 不受地形、建築、河、牆的碰撞，怪物打不到（EncounterDirector.hurtPlayer 直接忽略）。
 */
const _v = new THREE.Vector3();

export class Airship {
  /**
   * @param {THREE.BufferGeometry|null} geometry
   * @param {object} def 船的設定（config.airship，或 config.airship 再蓋上 config.pirateShip）
   */
  constructor(scene, geometry, def = config.airship) {
    this.def = def;
    this.kind = def.kind ?? 'ship';
    const c = def;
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
    this._buildShield();
    scene.add(this.object);

    this.state = 'off';
    this.y = 0; // 船底（模型原點）的世界高度
    this.prevY = 0;
    this.lift = 0; // 船底離地面的高度（起飛、降落時變化）
    this.altitude = c.altitude; // 飛行高度（setCeiling 依最高的建築抬高）
    this.time = 0;
    this.bank = 0;
    this._prevYaw = 0;
  }

  /**
   * 擋在玩家前面的船身（帆、桅杆、船頭）以玩家為中心網點透明：
   * 比玩家近鏡頭、而且在玩家周圍 seeThrough.radius 公尺（在玩家的深度量）內的部分依距離淡出，最少留 minAlpha
   */
  _addSeeThrough(material) {
    const st = this.def.seeThrough;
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
    box(4, 3.2, 0.1, 0, 6.5, 0.7, this.def.fallbackSail);
  }

  /** 魔法護盾：橢球、加法混色、邊緣發光（fresnel）＋被打中的漣漪；1 個 draw call */
  _buildShield() {
    const c = this.def.shield;
    const s = this.scale;
    const hits = [];
    for (let i = 0; i < c.maxHits; i++) hits.push(new THREE.Vector4(0, 0, 0, -1)); // xyz＝區域座標的命中點，w＝經過秒數（< 0 沒有）
    this.shieldUniforms = {
      uColor: { value: new THREE.Color(c.color) },
      uTime: { value: 0 },
      uFade: { value: 0 },
      uHits: { value: hits },
      uRadii: { value: new THREE.Vector3(c.radii[0] * s, c.radii[1] * s, c.radii[2] * s) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.shieldUniforms,
      defines: { MAX_HITS: c.maxHits },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform vec3 uRadii; varying vec3 vNormalV; varying vec3 vViewDir; varying vec3 vLocal;
        void main() {
          vLocal = position * uRadii; // 船的區域座標（相對護盾中心，公尺）
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uTime; uniform float uFade; uniform vec4 uHits[MAX_HITS];
        varying vec3 vNormalV; varying vec3 vViewDir; varying vec3 vLocal;
        void main() {
          float rim = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir))), ${c.rimPower.toFixed(2)});
          float bands = 0.75 + 0.25 * sin(vLocal.y * 3.0 - uTime * 2.5);
          float a = (${c.baseAlpha.toFixed(3)} + rim * ${c.rimAlpha.toFixed(3)} * bands) * (0.85 + 0.15 * sin(uTime * ${(c.pulseSpeed * Math.PI * 2).toFixed(3)}));
          for (int i = 0; i < MAX_HITS; i++) {
            vec4 h = uHits[i];
            if (h.w < 0.0) continue;
            float k = h.w / ${c.hitLife.toFixed(3)};
            float d = distance(vLocal, h.xyz);
            float ring = 1.0 - smoothstep(0.0, 0.45, abs(d - k * ${c.hitRadius.toFixed(2)}));
            float core = 1.0 - smoothstep(0.0, 0.9, d);
            a += (ring + core * 0.6) * (1.0 - k) * ${c.hitAlpha.toFixed(2)};
          }
          gl_FragColor = vec4(uColor * a * uFade, 1.0);
        }`,
    });
    const geo = new THREE.SphereGeometry(1, 32, 20);
    this.shield = new THREE.Mesh(geo, mat);
    this.shield.name = 'airshipShield';
    this.shield.renderOrder = 5;
    this.shield.frustumCulled = false;
    // 掛在船身上：原點在站立點，所以中心要減掉 stand
    this.shield.position.set(c.center[0] * s - this.stand.x, c.center[1] * s - this.stand.y, c.center[2] * s - this.stand.z);
    this.shield.scale.set(c.radii[0] * s, c.radii[1] * s, c.radii[2] * s);
    this.hull.add(this.shield);
    this._hitSlot = 0;
  }

  /**
   * 敵人的箭碰到護盾就擋下（邏輯步、用玩家的位置與朝向換算到船的區域座標）
   * @returns {boolean} 擋下了
   */
  shieldBlocks(pos, player) {
    if (!this.active) return false;
    const c = this.def.shield;
    const s = this.scale;
    // 世界 → 船的區域座標（原點在站立點，乘過縮放）
    const dx = pos.x - player.position.x;
    const dz = pos.z - player.position.z;
    const sin = Math.sin(player.yaw);
    const cos = Math.cos(player.yaw);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const ly = pos.y - player.position.y;
    const ex = (lx - (c.center[0] * s - this.stand.x)) / (c.radii[0] * s);
    const ey = (ly - (c.center[1] * s - this.stand.y)) / (c.radii[1] * s);
    const ez = (lz - (c.center[2] * s - this.stand.z)) / (c.radii[2] * s);
    if (ex * ex + ey * ey + ez * ez > 1) return false;
    // 漣漪：記在護盾表面上最靠近的點（區域座標，相對護盾中心，未除以半徑）
    const len = Math.hypot(ex, ey, ez) || 1;
    const h = this.shieldUniforms.uHits.value[this._hitSlot];
    h.set((ex / len) * c.radii[0] * s, (ey / len) * c.radii[1] * s, (ez / len) * c.radii[2] * s, 0);
    this._hitSlot = (this._hitSlot + 1) % c.maxHits;
    return true;
  }

  /** 地圖上最高的建築有多高（離地）：船底要比它高 clearance */
  setCeiling(top) {
    const c = this.def;
    this.altitude = Math.max(c.altitude, top + c.clearance);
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
    player.speedFactor = this.def.speedFactor;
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
    for (const d of this.def.groundSamples) h = Math.max(h, heightAt(player.position.x + sx * d, player.position.z + sz * d));
    return h;
  }

  /**
   * 每個邏輯步（在 player.fixedUpdate 之前）：決定船的高度，給玩家腳底的高度。
   * @returns {boolean} 這一步剛降落（玩家要找地方站）
   */
  fixedUpdate(dt, player) {
    if (!this.active) return false;
    const c = this.def;
    this.time += dt;
    this.prevY = this.y;
    if (this.state === 'rising') {
      this.lift = Math.min(this.altitude, this.lift + c.climbSpeed * dt);
      if (this.lift >= this.altitude) this.state = 'flying';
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
    const c = this.def;
    const o = player.object;
    const yaw = o.rotation.y;
    const turn = frameDt > 0 ? shortestAngle(this._prevYaw, yaw) / frameDt : 0;
    this._prevYaw = yaw;
    const targetBank = THREE.MathUtils.clamp(-turn * c.bankPerTurn, -c.maxBank, c.maxBank);
    this.bank += (targetBank - this.bank) * Math.min(1, frameDt * c.bankSharpness);
    const flying = Math.min(1, this.lift / this.altitude);
    const bob = Math.sin(this.time * c.bobSpeed * Math.PI * 2) * c.bob * flying;
    this.object.rotation.set(0, yaw, 0);
    // 原點＝玩家腳底往回推站立點（玩家在船上的位置固定）
    _v.copy(this.stand).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
    this.object.position.set(o.position.x - _v.x, o.position.y - this.stand.y, o.position.z - _v.z);
    this.hull.position.set(this.stand.x, this.stand.y + bob, this.stand.z);
    this.hull.rotation.set(Math.sin(this.time * c.bobSpeed * Math.PI * 1.3) * c.pitch * flying, 0, this.bank * flying);
    player.object.position.y += bob; // 玩家跟著船上下
    // 護盾：起飛時淡入、降落時淡出；漣漪計時
    const sc = this.def.shield;
    this.shieldUniforms.uTime.value = this.time;
    this.shieldUniforms.uFade.value = flying;
    for (const h of this.shieldUniforms.uHits.value) if (h.w >= 0) h.w = h.w + frameDt > sc.hitLife ? -1 : h.w + frameDt;
  }

  /**
   * 船上某個位置（原檔座標）在這一幀畫面上的世界座標（含浮動、側傾）；render 之後呼叫
   * @param {number[]} local
   */
  seatWorld(local, out) {
    const s = this.scale;
    this.object.updateMatrixWorld(true);
    return this.hull.localToWorld(out.set(local[0] * s - this.stand.x, local[1] * s - this.stand.y, local[2] * s - this.stand.z));
  }

  /** 乘客（同伴、公主）貼到這一幀的船上；render 之後呼叫 */
  placeRider(object, local) {
    if (!this.active) return;
    this.seatWorld(local, object.position);
    object.rotation.y = this.object.rotation.y;
  }

  /** 透視圈的中心：玩家胸口（鏡頭座標）；在鏡頭更新之後呼叫 */
  updateSeeThrough(player, camera) {
    if (!this.active) return;
    camera.updateMatrixWorld();
    this.seeUniforms.uSeeCenter.value.copy(player.object.position).setY(player.object.position.y + this.def.seeThrough.height).applyMatrix4(camera.matrixWorldInverse);
  }
}
