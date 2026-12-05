import * as THREE from 'three';

/**
 * 把一組物件裡每個 ShaderMaterial 的最終顏色依亮度換成指定色階（保留亮度與透明度）。
 * 用來替換 00GameDevs VFX 的配色而不改原始檔：ramp = [暗, 中, 亮, 最亮] 四個線性 RGB。
 * darkFloor：一般混色（非加法）材質的最低亮度——原本黑色的煙、暗色外殼會變成色階裡的暗色而不是黑色；
 * 加法混色的材質不套用（加法下黑色＝透明，墊高亮度會多出一層霧）。
 */
export function recolorShaders(root, ramp, { darkFloor = 0 } = {}) {
  const [deep, mid, bright, white] = ramp;
  const v = (c) => `vec3(${c.map((x) => x.toFixed(3)).join(', ')})`;
  const makePatch = (floor) => `
  {
    vec3 srcCol = gl_FragColor.rgb;
    float lum = max(dot(srcCol, vec3(0.30, 0.55, 0.15)), ${floor.toFixed(3)});
    vec3 tint = mix(${v(deep)}, ${v(mid)}, smoothstep(0.0, 0.35, lum));
    tint = mix(tint, ${v(bright)}, smoothstep(0.35, 0.80, lum));
    tint = mix(tint, ${v(white)}, smoothstep(0.80, 1.30, lum));
    gl_FragColor.rgb = tint * max(lum, 0.0) / max(dot(tint, vec3(0.30, 0.55, 0.15)), 1e-3);
  }
}`;
  const seen = new Set();
  root.traverse((o) => {
    const m = o.material;
    if (!m || seen.has(m) || !m.isShaderMaterial) return;
    seen.add(m);
    const patch = makePatch(m.blending === THREE.AdditiveBlending ? 0 : darkFloor);
    const i = m.fragmentShader.lastIndexOf('}');
    m.fragmentShader = m.fragmentShader.slice(0, i) + patch + m.fragmentShader.slice(i + 1);
    m.needsUpdate = true;
  });
}
