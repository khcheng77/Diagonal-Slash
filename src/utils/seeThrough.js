/**
 * 擋在玩家前面的部分以玩家為中心網點透明：比玩家近鏡頭（超過 depthMargin）、
 * 而且在玩家周圍 radius 公尺（在玩家的深度量）內的片段依距離淡出，最少留 minAlpha。
 * 飛天船的帆、橋的塔樓與屋頂共用。uSeeCenter 是鏡頭座標裡的玩家胸口，每幀用 updateSeeCenter 更新。
 * @param {THREE.Material} material 有 vViewPosition 的內建材質（Lambert）
 * @param {{ value: THREE.Vector3 }} center 共用的 uniform
 * @param {{ radius:number, inner:number, minAlpha:number, depthMargin:number, below?:number }} st
 */
export function addSeeThrough(material, center, st, key) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSeeCenter = center;
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      /* glsl */ `uniform vec3 uSeeCenter;
void main() {
  {
    vec3 fp = -vViewPosition;
    float pz = -uSeeCenter.z;
    // 比胸口低 below 公尺以下的（腳下的橋面）不透明
    float up = dot(fp - uSeeCenter, viewMatrix[1].xyz);
    if (fp.z > uSeeCenter.z + ${st.depthMargin.toFixed(2)} && pz > 0.0 && up > -${(st.below ?? 1e3).toFixed(2)}) {
      float d = length(fp.xy / max(-fp.z, 0.01) - uSeeCenter.xy / pz) * pz;
      float keep = max(smoothstep(${(st.radius * st.inner).toFixed(2)}, ${st.radius.toFixed(2)}, d), ${st.minAlpha.toFixed(2)});
      float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (keep < 1.0 && keep <= ign) discard;
    }
  }`,
    );
  };
  material.customProgramCacheKey = () => `see-through-${key}`;
}

/** 玩家胸口（腳底＋height）換成鏡頭座標 */
export function updateSeeCenter(center, pos, height, camera) {
  camera.updateMatrixWorld();
  center.value.copy(pos).setY(pos.y + height).applyMatrix4(camera.matrixWorldInverse);
}
