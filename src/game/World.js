import * as THREE from 'three';
import { config } from '../config.js';

/** 天空、霧、光源。地面由 ChunkManager 分塊產生。 */
export class World {
  constructor(scene) {
    this.scene = scene;
    const w = config.world;

    scene.fog = new THREE.Fog(w.fogColor, w.fogNear, w.fogFar);
    scene.background = new THREE.Color(w.fogColor);

    this.sky = this._createSky();
    scene.add(this.sky);

    this._createLights();
  }

  _createSky() {
    const w = config.world;
    // 簡單的垂直漸層天空球，跟著鏡頭移動
    const geo = new THREE.SphereGeometry(config.render.far * 0.9, 24, 12);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(w.skyTopColor) },
        horizonColor: { value: new THREE.Color(w.skyHorizonColor) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        varying vec3 vDir;
        void main() {
          float t = pow(clamp(vDir.y, 0.0, 1.0), 0.6);
          gl_FragColor = vec4(mix(horizonColor, topColor, t), 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;
    mesh.name = 'sky';
    return mesh;
  }

  _createLights() {
    const l = config.lights;
    const r = config.render;

    const hemi = new THREE.HemisphereLight(l.hemiSkyColor, l.hemiGroundColor, l.hemiIntensity);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(l.sunColor, l.sunIntensity);
    sun.castShadow = true;
    sun.shadow.mapSize.set(r.shadowMapSize, r.shadowMapSize);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -r.shadowArea;
    cam.right = cam.top = r.shadowArea;
    cam.near = 1;
    cam.far = 80;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;
    this._sunOffset = new THREE.Vector3(...l.sunOffset);
  }

  /** 每幀呼叫：讓天空跟著鏡頭、陰影範圍跟著焦點（玩家）。 */
  follow(camera, focus) {
    this.sky.position.copy(camera.position);
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).add(this._sunOffset);
  }
}
