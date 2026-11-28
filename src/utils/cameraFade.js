import { config } from '../config.js';

/**
 * 讓物體在離鏡頭很近時「網點淡出」（dither discard），避免樹木、建築擋住玩家視線。
 * 只修改一般渲染的 fragment shader；陰影用的深度材質不受影響，所以陰影仍在。
 * 適用於 MeshLambertMaterial（使用其內建的 vViewPosition）。
 */
export function addCameraFade(material, key) {
  const { near, far } = config.render.cameraFade;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      /* glsl */ `void main() {
        {
          // 與鏡頭距離 near 以內完全透明，到 far 完全不透明；中間用交錯梯度噪聲做網點
          float fadeT = clamp((length(vViewPosition) - ${near.toFixed(2)}) / ${(far - near).toFixed(2)}, 0.0, 1.0);
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (fadeT < 1.0 && fadeT <= ign) discard;
        }`,
    );
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|cameraFade-${key}`;
  return material;
}
