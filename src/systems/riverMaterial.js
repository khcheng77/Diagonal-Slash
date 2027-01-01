import * as THREE from 'three';
import { config } from '../config.js';

/**
 * 河水材質（config.waterways.river.surface）：Lambert 加上自製的水面，仍是 1 個 draw call、不需要額外的渲染：
 * - 兩到三層往下游流動的起伏（解析梯度的雜訊），決定波紋明暗與反光
 * - 中央深、岸邊淺的顏色與透明度；岸邊一圈隨波紋進退的白沫
 * - 看得越斜反射越多天空色；太陽方向的閃光
 * 網格要有 aRiver（橫向距離、沿河距離、半寬，公尺）；沒有這個屬性的水面（隕坑積水，共用材質）
 * 讀到的是 0，改用世界座標、沒有岸邊白沫、水流較慢。
 */
export function createRiverMaterial() {
  const rc = config.waterways.river;
  const s = rc.surface;
  const mat = new THREE.MeshLambertMaterial({ color: rc.color, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide });
  const uniforms = {
    uTime: { value: 0 },
    uFine: { value: 1 }, // 降級時 0：少算一層細波紋
    uDeep: { value: new THREE.Color(s.deepColor) },
    uShallow: { value: new THREE.Color(s.shallowColor) },
    uSky: { value: new THREE.Color(s.skyColor) },
    uFoam: { value: new THREE.Color(s.foamColor) },
    uSun: { value: new THREE.Vector3(...config.lights.sunOffset).normalize() },
    uFlow: { value: s.flowSpeed },
    uWave: { value: new THREE.Vector3(s.waveScale, s.waveStrength, s.glint) },
    uShore: { value: new THREE.Vector4(s.shoreWidth, s.foamWidth, s.edgeOpacity, s.centerOpacity) },
    uReflect: { value: s.reflect },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute vec3 aRiver;\nvarying vec3 vRiver;\nvarying vec3 vWaterPos;\nvoid main() {\n vRiver = aRiver;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vWaterPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${FRAG_HEAD}\nvoid main() {`)
      .replace('#include <map_fragment>', FRAG_COLOR)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += waterGlow;');
  };
  mat.customProgramCacheKey = () => 'river-surface';
  return mat;
}

const FRAG_HEAD = /* glsl */ `
varying vec3 vRiver;
varying vec3 vWaterPos;
uniform float uTime, uFine, uFlow, uReflect;
uniform vec3 uDeep, uShallow, uSky, uFoam, uSun, uWave;
uniform vec4 uShore;
vec2 waterHash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy) * 2.0 - 1.0;
}
// 梯度雜訊（沒有值雜訊的方塊感）與它的梯度：x = 高度（約 0..1），yz = 梯度
vec3 waterNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 ga = waterHash(i), gb = waterHash(i + vec2(1, 0)), gc = waterHash(i + vec2(0, 1)), gd = waterHash(i + vec2(1, 1));
  float a = dot(ga, f), b = dot(gb, f - vec2(1, 0)), c = dot(gc, f - vec2(0, 1)), d = dot(gd, f - vec2(1, 1));
  float v = a + u.x * (b - a) + u.y * (c - a) + u.x * u.y * (a - b - c + d);
  vec2 dv = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd) + du * (u.yx * (a - b - c + d) + vec2(b, c) - a);
  return vec3(0.5 + 0.7 * v, 0.7 * dv);
}`;

const FRAG_COLOR = /* glsl */ `
vec3 waterGlow;
{
  bool river = vRiver.z > 0.0;
  vec2 wp = river ? vRiver.xy : vWaterPos.xz;
  float flow = uTime * uFlow * (river ? 1.0 : 0.2);
  // 沿河方向拉長的大波＋不同速度的中波、細波
  vec3 n1 = waterNoise(vec2(wp.x, wp.y * 0.55 - flow) * uWave.x);
  vec3 n2 = waterNoise(vec2(wp.x * 0.8 + wp.y * 0.25 + uTime * 0.12, wp.y * 0.8 - flow * 1.5) * uWave.x * 2.3 + 17.0);
  vec3 n3 = vec3(0.5, 0.0, 0.0);
  if (uFine > 0.5) n3 = waterNoise(vec2(wp.x - uTime * 0.2, wp.y - flow * 1.9) * uWave.x * 5.0 + 41.0);
  float h = n1.x * 0.5 + n2.x * 0.32 + n3.x * 0.18;
  vec2 g = n1.yz * 0.5 + n2.yz * 0.45 + n3.yz * 0.4;
  vec3 wn = normalize(vec3(-g.x * uWave.y, 1.0, -g.y * uWave.y));
  vec3 view = normalize(cameraPosition - vWaterPos);

  float shore = river ? vRiver.z - abs(vRiver.x) : 1e3; // 離岸邊多遠（公尺）
  float deep = smoothstep(0.0, uShore.x, shore + (h - 0.5) * 1.2);
  vec3 col = mix(uShallow, uDeep, deep);
  col *= 0.86 + 0.3 * h;
  // 波峰的細亮線（卡通水紋）
  float crest = smoothstep(0.03, 0.0, abs(n1.x * 0.5 + n2.x * 0.5 - 0.56)) * smoothstep(0.45, 0.65, n3.x);
  col = mix(col, uFoam, crest * 0.3);
  // 岸邊白沫：寬度隨波紋變動，往下游流
  float foam = 1.0 - smoothstep(0.0, uShore.y, shore - (n2.x - 0.35) * uShore.y * 1.3);
  foam *= smoothstep(0.25, 0.55, n2.x * 0.6 + n3.x * 0.4);
  col = mix(col, uFoam, foam * 0.75);
  float fres = pow(1.0 - max(dot(view, wn), 0.0), 3.0) * uReflect;
  col = mix(col, uSky, clamp(fres, 0.0, 0.7));
  diffuseColor.rgb = col;
  diffuseColor.a = clamp(mix(uShore.z, uShore.w, deep) + foam * 0.4 + fres * 0.3, 0.0, 1.0);
  float spec = pow(max(dot(wn, normalize(view + uSun)), 0.0), 140.0);
  waterGlow = vec3(1.0, 0.96, 0.84) * spec * uWave.z;
}`;
