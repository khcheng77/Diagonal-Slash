import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { config } from '../config.js';
import { createGameObject as createPine } from '../vendor/pineTree.js';
import { createGameObject as createFence, createWatercolorMaterial } from '../vendor/woodenFence.js';
import { createGameObject as createRock } from '../vendor/angularRock.js';
import { createGameObject as createRoof } from '../vendor/roofModule.js';

/**
 * 00GameDevs 的程序化模型（MIT，src/vendor/）轉成遊戲用的資源：
 * - 圍欄、石頭：用精簡版（detail 0.5：去掉木紋、鉚釘、小碎石），所有零件合併成一個幾何體，
 *   材質顏色烘進頂點色，配上「水彩」Lambert 材質（原模組的水彩 shader 補丁掛在 Lambert 上，手機比 Standard 便宜）
 * - 松樹：精簡版的筆刷幾何體（針葉卡片＋樹皮管），配上改過的植被 ShaderMaterial：
 *   支援 InstancedMesh、霧、靠近鏡頭網點淡出，切片版另外支援 clipping plane、切口色、淡出
 * 數值（顏色、尺寸）在 config.props。
 */

/** 把模型的所有 mesh 合併成一個幾何體：頂點色 × 材質顏色（只保留 position／normal／color） */
function bake(asset) {
  asset.group.updateMatrixWorld(true);
  const parts = [];
  asset.group.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    src.applyMatrix4(o.matrixWorld);
    const n = src.attributes.position.count;
    const vc = src.attributes.color;
    const mc = o.material.color ?? new THREE.Color(1, 1, 1);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = (vc ? vc.getX(i) : 1) * mc.r;
      col[i * 3 + 1] = (vc ? vc.getY(i) : 1) * mc.g;
      col[i * 3 + 2] = (vc ? vc.getZ(i) : 1) * mc.b;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position);
    g.setAttribute('normal', src.attributes.normal);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  });
  asset.dispose();
  const geo = mergeGeometries(parts);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** 水彩風格的 Lambert 材質（頂點色）：借用原模組的水彩 shader 補丁 */
export function watercolorLambert() {
  const wc = createWatercolorMaterial({ vertexColors: true, ...config.props.watercolor });
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = wc.onBeforeCompile;
  mat.customProgramCacheKey = wc.customProgramCacheKey;
  mat.userData.watercolor = wc.userData.watercolor;
  wc.dispose();
  return mat;
}

/** 木圍欄一段：長 cfg.segmentLength、高 cfg.height，原點在底部中央，沿 x 延伸 */
export function createFencePropGeometry(cfg) {
  const p = config.props.fence;
  const geo = bake(createFence({ detail: 0.5, ...p.colors }));
  const b = geo.boundingBox;
  geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  geo.scale(cfg.segmentLength / (b.max.x - b.min.x), cfg.height / (b.max.y - b.min.y), p.depthScale);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** 稜角岩（原點在底部中央） */
export function createRockPropGeometry() {
  const p = config.props.rock;
  const geo = bake(createRock({ detail: 0.5, ...p.colors }));
  geo.scale(p.scale, p.scale, p.scale);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * 公用建築（公會、商店、教堂正殿）的屋頂：00GameDevs Roof module（原點在底部中央、屋脊沿 z、
 * 原尺寸 x ±1、高 0.86、z ±0.87）縮放成 w×l 公尺建築的屋頂，坡度對齊 MegaKit 的山牆 Roof_Front_Brick。
 * 屋頂斜面：y = oy + sy·0.84·(1 − |x|/sx)；斜率 sy·0.84/sx = pitch，在牆線 x = w/2 高出牆頂 lift。
 * 回傳建築區域座標（y = 0 是屋頂底＝最上層的牆頂）的幾何體（position／normal／color）。
 */
export function createRoofModuleGeometry(w, l) {
  const c = config.villageModels.roofModule;
  const geo = bake(createRoof({ ...c.colors }));
  const sx = w / 2 + c.overhang;
  const sy = (c.pitch * sx) / c.modelRise;
  const sz = (l / 2 + c.overhangZ) / c.modelHalfLength;
  const oy = c.lift - sy * c.modelRise * (1 - w / 2 / sx);
  geo.scale(sx, sy, sz);
  geo.translate(0, oy, 0);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** 屋頂模組的材質：水彩 Lambert（頂點色），與村莊零件一樣帶切口色與投影設定 */
export function createRoofModuleMaterial() {
  const mat = watercolorLambert();
  mat.name = 'RoofModule';
  mat.userData.capColor = new THREE.Color(config.villageModels.defaultCap);
  mat.userData.castShadow = true;
  return mat;
}

/**
 * 松樹：精簡版筆刷幾何體＋植被材質。
 * @returns {{geometry: THREE.BufferGeometry, material: THREE.ShaderMaterial, createSliceMaterial: () => THREE.ShaderMaterial, time: {value:number}}}
 */
export function createPineAssets() {
  const p = config.props.pine;
  const asset = createPine({ detail: 0.5, ...p.colors });
  let mesh = null;
  asset.group.traverse((o) => o.isMesh && (mesh = o));
  const geometry = mesh.geometry;
  const src = mesh.material;
  // 放大到與低模松樹差不多高；飄落針葉的中心點（leafMotion.xyz）也要一起縮放
  geometry.scale(p.scale, p.scale, p.scale);
  const lm = geometry.attributes.leafMotion;
  for (let i = 0; i < lm.count; i++) lm.setXYZ(i, lm.getX(i) * p.scale, lm.getY(i) * p.scale, lm.getZ(i) * p.scale);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const time = { value: 0 }; // 所有松樹材質共用（風、飄落的針葉）
  const { near, far } = config.render.cameraFade;
  const vertexShader =
    `varying float vFadeDist;
#include <fog_pars_vertex>
#include <clipping_planes_pars_vertex>
#ifdef USE_INSTANCING
#define IM3 mat3(instanceMatrix)
#define IOFF (instanceMatrix[3].xz * 0.21)
#else
#define IM3 mat3(1.0)
#define IOFF vec2(0.0)
#endif
` +
    replaceOnce(
      replaceOnce(src.vertexShader, 'windAt(plantRoot,', 'windAt(plantRoot+IOFF,'),
      'gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);}',
      `vec4 wp=vec4(p,1.0);
#ifdef USE_INSTANCING
 wp=instanceMatrix*wp;
#endif
 vec4 mvPosition=modelViewMatrix*wp;gl_Position=projectionMatrix*mvPosition;vFadeDist=length(mvPosition.xyz);
#include <clipping_planes_vertex>
#include <fog_vertex>
}`,
    ).replaceAll('mat3(modelMatrix)*', 'mat3(modelMatrix)*IM3*');
  let fragmentShader =
    `varying float vFadeDist;
uniform float uOpacity;
uniform vec3 capColor;
#include <fog_pars_fragment>
#include <clipping_planes_pars_fragment>
` + src.fragmentShader;
  fragmentShader = replaceOnce(
    fragmentShader,
    'void main(){',
    `void main(){
#include <clipping_planes_fragment>
 {
  float fadeT=clamp((vFadeDist-${near.toFixed(2)})/${(far - near).toFixed(2)},0.0,1.0);
  float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))));
  if(fadeT<1.0&&fadeT<=ign)discard;
 }`,
  );
  fragmentShader = replaceOnce(
    fragmentShader,
    'gl_FragColor=vec4(mix(base*light,paint,uPaint),1.0);',
    `gl_FragColor=vec4(mix(base*light,paint,uPaint),1.0);
#ifdef VEG_SLICE
 if(!gl_FrontFacing&&kind<.5)gl_FragColor.rgb=capColor;
 gl_FragColor.a=uOpacity;
#endif`,
  );
  fragmentShader = replaceOnce(fragmentShader, '#include <colorspace_fragment>', '#include <colorspace_fragment>\n #include <fog_fragment>');

  const make = (slice) => {
    const uniforms = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTime: time,
      uPrimary: { value: src.uniforms.uPrimary.value.clone() },
      uSecondary: { value: src.uniforms.uSecondary.value.clone() },
      uAccent: { value: src.uniforms.uAccent.value.clone() },
      uPaint: { value: 1 },
      uBrush: { value: 1 },
      uOpacity: { value: 1 },
      capColor: { value: new THREE.Color() },
    };
    const mat = new THREE.ShaderMaterial({
      name: slice ? 'pine-slice' : 'pine',
      uniforms,
      vertexShader,
      fragmentShader,
      side: THREE.DoubleSide,
      fog: true,
      clipping: slice,
      transparent: slice,
      defines: slice ? { VEG_SLICE: '' } : {},
    });
    if (slice) {
      mat.clippingPlanes = [new THREE.Plane()];
      mat.userData.capColor = uniforms.capColor.value;
      // TreePiece 用 material.opacity 淡出：轉給 uniform
      Object.defineProperty(mat, 'opacity', {
        get: () => uniforms.uOpacity.value,
        set: (v) => (uniforms.uOpacity.value = v),
        configurable: true,
      });
    }
    return mat;
  };
  src.dispose();
  return { geometry, material: make(false), createSliceMaterial: () => make(true), time };
}

function replaceOnce(s, a, b) {
  const i = s.indexOf(a);
  if (i < 0 || s.indexOf(a, i + 1) >= 0) throw new Error(`propAssets: shader patch target not unique: ${a}`);
  return s.slice(0, i) + b + s.slice(i + a.length);
}
