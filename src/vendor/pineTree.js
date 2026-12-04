/*!
00GameDevs exported assets — original code only
This license applies only to original code delivered by the VFX, Shader and Object copy/download functions. Website UI code, branding, avatars and promotional images are not licensed by this notice. Third-party code retains its own copyright and license.

The MIT License

Copyright (c) 2026 00GameDevs (@00vchannel)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

Third-party dependency: Three.js (including its addons).
Keep the notices supplied with each dependency when distributing your game.
The notice below does not replace any additional notices in imported modules.

The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/
// 00GameDevs — Pine tree
// Vendored into Diagonal Slash with a small modification (detail option, marked below).
// Complete game object; three@0.187.0. Three.js: MIT / three.js authors.
// Units: meters; Y up; origin: base center.
// const asset = createGameObject(); scene.add(asset.group);
// scene.add(new THREE.HemisphereLight(0xffffff,0x889977,2));
// Add a directional light for props. In your existing loop: asset.update(deltaSeconds);

// Tree leaves settle at local Y=0; there is no external terrain collision.

// asset.setOptions({primary:'#e59a37'}); // Only primary, secondary, accent are accepted.
// asset.stats.triangles is read-only. When finished: asset.dispose();
// No renderer, camera or permanent animation loop is created by createGameObject.

import * as THREE from "three";
let __lowDetail = false; // Diagonal Slash modification (see createGameObject)
var __vfxModule = (function(exports, three) {

Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
//#region \0rolldown/runtime.js
	var __create = Object.create;
	var __defProp = Object.defineProperty;
	var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
	var __getOwnPropNames = Object.getOwnPropertyNames;
	var __getProtoOf = Object.getPrototypeOf;
	var __hasOwnProp = Object.prototype.hasOwnProperty;
	var __copyProps = (to, from, except, desc) => {
		if (from && typeof from === "object" || typeof from === "function") {
			for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
				key = keys[i];
				if (!__hasOwnProp.call(to, key) && key !== except) {
					__defProp(to, key, {
						get: ((k) => from[k]).bind(null, key),
						enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
					});
				}
			}
		}
		return to;
	};
	var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp(target, "default", {
		value: mod,
		enumerable: true
	}) : target, mod));

//#endregion
let three$1 = __toESM(three, 1);
three = __toESM(three);

//#region src/objects/material.js
	function createWatercolorMaterial(options = {}) {
		const material = new three$1.MeshStandardMaterial({
			color: options.color ?? "#86a789",
			roughness: 1,
			metalness: 0,
			vertexColors: options.vertexColors ?? false
		});
		const uniforms = {
			wcWash: { value: options.wash ?? .65 },
			wcPaper: { value: options.paper ?? .5 },
			wcPigment: { value: options.pigment ?? .55 }
		};
		material.userData.watercolor = uniforms;
		material.customProgramCacheKey = () => "00-watercolor-v1";
		material.onBeforeCompile = (shader) => {
			Object.assign(shader.uniforms, uniforms);
			shader.vertexShader = "varying vec3 wcPosition;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nwcPosition = position;");
			shader.fragmentShader = `varying vec3 wcPosition;
  uniform float wcWash,wcPaper,wcPigment;
  float wcHash(vec3 p){p=fract(p*.3183099+vec3(.1,.2,.3));p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
  float wcNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(mix(wcHash(i),wcHash(i+vec3(1,0,0)),f.x),mix(wcHash(i+vec3(0,1,0)),wcHash(i+vec3(1,1,0)),f.x),f.y),mix(mix(wcHash(i+vec3(0,0,1)),wcHash(i+vec3(1,0,1)),f.x),mix(wcHash(i+vec3(0,1,1)),wcHash(i+vec3(1,1,1)),f.x),f.y),f.z);}
  ` + shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
  vec3 p=wcPosition*3.5;
  float drift=wcNoise(p*.8)*2.0;
  float pool=wcNoise(p+vec3(drift,drift*.6,0.0));
  float bloom=smoothstep(.28,.76,pool);
  float ridge=1.0-smoothstep(.025,.11,abs(pool-.49));
  float grain=wcNoise(p*42.0);
  float fibre=wcNoise(p*vec3(18.0,110.0,35.0));
  vec3 paperColor=vec3(1.0,.955,.85);
  diffuseColor.rgb=mix(diffuseColor.rgb,paperColor,.24*wcWash*bloom);
  diffuseColor.rgb*=1.0-wcPigment*(ridge*.13+(1.0-pool)*.19);
  diffuseColor.rgb*=1.0+wcPaper*((grain-.5)*.32+(fibre-.5)*.12);
  `);
		};
		return material;
	}

//#endregion
//#region src/objects/scifi-material.js
	function createSciFiMaterial(options = {}) {
		const role = options.role ?? 0, color = new three$1.Color(options.color ?? "#8797a7");
		const material = new three$1.MeshStandardMaterial({
			color,
			vertexColors: options.vertexColors ?? false,
			metalness: role === 0 ? .78 : role === 1 ? .12 : .18,
			roughness: role === 0 ? .31 : role === 1 ? .65 : .27,
			emissive: role === 2 ? color : 0,
			emissiveIntensity: role === 2 ? 1.15 : 0,
			envMapIntensity: .85
		});
		material.name = [
			"Sci-fi shell",
			"Sci-fi structure",
			"Sci-fi light"
		][role];
		material.userData.sciFiRole = role;
		return material;
	}
	const sciFiEnvironments = /* @__PURE__ */ new WeakMap();
	function createSciFiEnvironment(renderer) {
		let entry = sciFiEnvironments.get(renderer);
		if (!entry) {
			const width = 256, height = 128, data = new Float32Array(width * height * 4);
			for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
				const u = (x + .5) / width, v = (y + .5) / height, sky = .16 + .28 * Math.sin(v * Math.PI), i = (y * width + x) * 4;
				const softbox = (cx, cy, w, h) => Math.max(0, 1 - Math.pow(Math.abs(u - cx) / w, 10)) * Math.max(0, 1 - Math.pow(Math.abs(v - cy) / h, 10));
				const key = softbox(.2, .34, .07, .21) * 3.8, fill = softbox(.69, .4, .12, .13) * 2.1, rim = softbox(.92, .37, .025, .24) * 3;
				data[i] = sky + key + fill * .82 + rim;
				data[i + 1] = sky + key * .97 + fill * .92 + rim * .91;
				data[i + 2] = sky + key * .9 + fill + rim * .78;
				data[i + 3] = 1;
			}
			const source = new three$1.DataTexture(data, width, height, three$1.RGBAFormat, three$1.FloatType);
			source.mapping = three$1.EquirectangularReflectionMapping;
			source.needsUpdate = true;
			const saved = {
				target: renderer.getRenderTarget(),
				face: renderer.getActiveCubeFace(),
				mip: renderer.getActiveMipmapLevel(),
				viewport: renderer.getViewport(new three$1.Vector4()),
				scissor: renderer.getScissor(new three$1.Vector4()),
				test: renderer.getScissorTest(),
				auto: renderer.autoClear
			};
			const pmrem = new three$1.PMREMGenerator(renderer);
			let target;
			try {
				target = pmrem.fromEquirectangular(source);
			} finally {
				source.dispose();
				pmrem.dispose();
				renderer.setRenderTarget(saved.target, saved.face, saved.mip);
				renderer.setViewport(saved.viewport);
				renderer.setScissor(saved.scissor);
				renderer.setScissorTest(saved.test);
				renderer.autoClear = saved.auto;
			}
			entry = {
				target,
				refs: 0
			};
			sciFiEnvironments.set(renderer, entry);
		}
		entry.refs++;
		let released = false;
		return {
			texture: entry.target.texture,
			dispose() {
				if (released) return;
				released = true;
				if (--entry.refs === 0) {
					entry.target.dispose();
					sciFiEnvironments.delete(renderer);
				}
			}
		};
	}

//#endregion
//#region src/objects/painterly.js
	function painterlyWindGLSL() {
		return `
 float grassHash(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
 vec2 windAt(vec2 root, float phase) {
   float wave = sin(dot(root, vec2(1.1, .7)) - uTime * 1.45);
   float gust = .5 + .5 * sin(dot(root, vec2(.48, -.31)) - uTime * .63);
   float flutter = sin(uTime * 2.6 + phase + root.x * 3.0) * .025;
   return vec2(.12 + wave * .11 + gust * .13, .035 + wave * .045 + flutter);
 }
`;
	}
	function painterlyBrushGLSL() {
		return `
 float brushStreak(float h, float seed) {
   return sin(h * 23.0 + sin(h * 9.0 + seed * 11.0) * 2.2 + seed * 31.0);
 }
`;
	}

//#endregion
//#region src/objects/vegetation-material.js
	function createVegetationMaterial(T, colors, plain = false) {
		return new T.ShaderMaterial({
			name: "Hand-painted vegetation",
			side: T.DoubleSide,
			transparent: false,
			depthTest: true,
			depthWrite: true,
			uniforms: {
				uTime: { value: 0 },
				uPrimary: { value: new T.Color(colors[0]) },
				uSecondary: { value: new T.Color(colors[1]) },
				uAccent: { value: new T.Color(colors[2]) },
				uPaint: { value: plain ? 0 : 1 },
				uBrush: { value: 1 }
			},
			vertexShader: `attribute vec4 brushData,leafMotion; attribute vec2 plantRoot;
 uniform float uTime; varying vec2 vUv; varying vec4 vBrush; varying vec3 vLocal,vNormal; varying float vLeafVisibility;
 ${painterlyWindGLSL()}
 vec3 leafTurn(vec3 p,float roll,float pitch,float yaw){
  p=vec3(cos(roll)*p.x-sin(roll)*p.y,sin(roll)*p.x+cos(roll)*p.y,p.z);
  p=vec3(p.x,cos(pitch)*p.y-sin(pitch)*p.z,sin(pitch)*p.y+cos(pitch)*p.z);
  return vec3(cos(yaw)*p.x+sin(yaw)*p.z,p.y,-sin(yaw)*p.x+cos(yaw)*p.z);
 }
 void main(){vUv=uv;vBrush=brushData;vLocal=position;vNormal=normalize(mat3(modelMatrix)*normal);vLeafVisibility=1.0;
 vec3 p=position;
 if(brushData.x>8.5){
  float seed=brushData.y,duration=8.0+4.0*fract(seed*13.37),cycle=fract(uTime/duration+leafMotion.w);
  float landing=clamp((cycle-.58)/.20,0.0,1.0),settle=smoothstep(0.0,1.0,landing),angle=seed*6.283185;
  // Integral of 1-smoothstep: arrival speed eases to zero without reversing.
  float flight=clamp((min(cycle,.58)+.20*(landing-pow(landing,3.0)+.5*pow(landing,4.0)))/.68,0.0,1.0);
  // Keep accumulated turns. Both faces may rest flat; pick the closest flat
  // endpoint to the intended flight rotation, never interpolate back to PI/2.
  float landingPitch=1.5707963+3.14159265*floor((angle+9.0-1.5707963)/3.14159265+.5);
  float roll=sin(flight*10.0+angle)*.65*(1.0-settle),pitch=mix(angle,landingPitch,flight),yaw=angle+flight*(2.0+seed*3.0);
  vec3 corner=position-leafMotion.xyz,center=leafMotion.xyz;
  float reach=.25+.4*fract(seed*17.7),sway=.14*sin(flight*12.56637+angle)*sin(flight*3.141593);
  center.xz+=vec2(cos(angle),sin(angle))*reach*flight+vec2(-sin(angle),cos(angle))*sway;
  float verticalExtent=abs(cos(pitch))*(abs(sin(roll)*corner.x)+abs(cos(roll)*corner.y));
  center.y=.012+leafMotion.y*(1.0-flight)+verticalExtent+.035*sin(flight*12.56637+angle)*sin(flight*3.141593);
  p=center+leafTurn(corner,roll,pitch,yaw);vNormal=normalize(mat3(modelMatrix)*leafTurn(normal,roll,pitch,yaw));
  vLeafVisibility=smoothstep(0.0,.045,cycle)*(1.0-smoothstep(.86,.98,cycle));
 }else p.xz+=windAt(plantRoot,plantRoot.x*3.0+plantRoot.y)*brushData.w*.38;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);}`,
			fragmentShader: `uniform vec3 uPrimary,uSecondary,uAccent;uniform float uPaint,uBrush;
 varying vec2 vUv; varying vec4 vBrush; varying vec3 vLocal,vNormal; varying float vLeafVisibility;
 ${painterlyBrushGLSL()}
 void main(){float kind=vBrush.x,seed=vBrush.y,x=vUv.x*2.0-1.0,h=vUv.y;
 float stroke=brushStreak(h,seed),vein=0.0,leafEdge=0.0;vec3 base;
 if(kind>8.5){
   // Surface-anchored brush grains remove pixels, never introducing transparent sorting.
   vec2 grainCell=floor(vUv*vec2(22.0,28.0));
   float dissolve=fract(sin(dot(grainCell,vec2(127.1,311.7))+seed*17.0)*43758.5453)*.7+h*.3;
   if(dissolve>=vLeafVisibility)discard;
 }
 if(kind>8.5&&kind<9.5){
   float y=(h-.5)*2.0,width=max(.035,1.0-y*y),edge=abs(x)/width,rim=.91+.065*sin(y*33.0+seed*19.0);
   if(abs(y)>.99||edge>rim)discard;
   vein=(1.0-smoothstep(.025,.075,abs(x)))*.6+step(.94,cos((y-abs(x)*.6)*24.0))*.25;
   leafEdge=smoothstep(.72,.98,edge);base=mix(uPrimary,uAccent,smoothstep(.48,.92,vBrush.z)*.84);
 }else if(kind>7.5){
   // A comb of tapered needles, with an unbroken central twig. Opaque cutouts keep depth reliable.
   float reach=.88*pow(1.0-h,.65)+.055,side=abs(x),row=fract((h-side*.26)*6.0+seed*.7);
   float needle=abs(row-.5),needleWidth=.34*(1.0-side*.48);
   if(side>reach||side>.065&&needle>needleWidth)discard;
   vein=(1.0-smoothstep(.02,.12,needle))*.45;leafEdge=smoothstep(.6,.95,side/reach);
   base=mix(uPrimary,uAccent,smoothstep(.63,.90,vBrush.z)*.6+h*.12);
 }else if(kind>6.5){
   // Three pointed, finely notched leaves per spatial brush stroke; no solid canopy underneath.
   vec2 q=vec2(x,(h-.5)*2.0);float closest=10.0;vec2 leaf=vec2(0.0);
   for(int i=0;i<3;i++){
     float side=float(i)-1.0;vec2 p=q-vec2(side*.39,i==1?.27:-.26);
     float angle=side*.56,c=cos(angle),s=sin(angle);p=mat2(c,-s,s,c)*p;p/=vec2(i==1?.40:.33,i==1?.67:.51);
     float d=abs(p.x)/max(.04,1.0-p.y*p.y);
     if(d<closest&&abs(p.y)<1.0){closest=d;leaf=p;}
   }
   float rim=.93+.065*sin(leaf.y*36.0+seed*19.0);
   if(closest>rim)discard;
   vein=(1.0-smoothstep(.025,.075,abs(leaf.x)))*.6;
   vein+=step(.94,cos((leaf.y-abs(leaf.x)*.6)*24.0))*.25;
   leafEdge=smoothstep(.72,.98,closest);
   base=mix(uPrimary,uAccent,smoothstep(.48,.92,vBrush.z)*.84);
 }else if(kind>.5&&kind<1.5){
   vec2 q=vec2(x,(h-.5)*2.0);float edge=.80+sin(q.y*13.0+seed*41.0)*.09+sin(q.x*19.0+seed*23.0)*.055;
   float shape=pow(abs(q.x),1.6)+pow(abs(q.y),1.7);
   if(shape>edge||shape>.45&&sin(q.y*25.0+q.x*17.0+seed*50.0)>.94)discard;
   base=mix(uPrimary,uAccent,smoothstep(.58,.86,vBrush.z)*.80);
 }else if((kind>1.5&&kind<2.5)||kind>5.5){
   float tip=1.0-smoothstep(.70,1.03,h),rim=.89+stroke*.028;
   if(abs(x+.12*sin(h*5.0+seed*9.0))>rim*tip)discard;
   if(abs(x)>rim*tip-step(.94,sin(h*21.0+seed*47.0))*.065&&h>.2)discard;
   base=kind>5.5?uSecondary*mix(.75,1.15,h):mix(uSecondary,uPrimary,smoothstep(.1,.75,h));base=mix(base,uAccent,step(.78,vBrush.z)*h*.55);
 }else if(kind>2.5&&kind<3.5){
   if(x*x+pow(abs((h-.46)/.57),4.0)>.74+.09*sin(h*19.0+seed*17.0))discard;
   base=mix(uPrimary,uAccent,smoothstep(.58,1.0,h)*.18);
 }else if(kind>3.5&&kind<4.5){if(length(vec2(x,(h-.5)*2.0))>.86)discard;base=uAccent;
 }else{base=uSecondary;}
 float light=.58+.42*max(0.0,dot(normalize(vNormal),normalize(vec3(-.5,1.0,.6))));
 float tone=mix(.63,1.12,smoothstep(.1,.9,vBrush.z));
 float bands=mix(.73,1.12,step(.53,light+vBrush.z*.15));
 float brush=step(.64,sin(h*10.0+seed*37.0+x*2.3));
 float grain=sin(vLocal.x*173.0+sin(vLocal.z*109.0))*sin(vLocal.y*149.0+seed*7.0);
 vec3 paint=base*tone*bands*(1.0+(brush-.5)*.12*uBrush+grain*.035*uBrush);
 if(kind>6.5)paint*=1.0+(vein*.18+leafEdge*.12)*uBrush;
 if(kind<.5){
   float around=vUv.x*6.28318,grooves=sin(around*9.0+sin(vLocal.y*5.0+around*2.0)*.6);
   float cracks=smoothstep(.77,.96,grooves),plates=step(.88,sin(vLocal.y*21.0+around*2.0));
   float knot=length(vec2(sin(around*1.5)*2.8,(vLocal.y-1.05)*6.0));
   float rings=(1.0-smoothstep(.5,1.8,knot))*sin(knot*19.0);
   paint=base*(.64+.36*light)*(1.0+(-cracks*.30-plates*.10+rings*.12+grain*.055)*uBrush);
 }
 gl_FragColor=vec4(mix(base*light,paint,uPaint),1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`
		});
	}

//#endregion
//#region src/objects/demo.js
	function buildObjectDemo(T, spec, renderer, options, createObject) {
		const object = createObject(spec, options), scene = new T.Scene(), camera = new T.PerspectiveCamera(38, 1, .01, 100);
		const authoredTree = spec.materialFamily === "watercolor-tree";
		scene.background = new T.Color(authoredTree ? "#1b2320" : "#e4e0d6");
		scene.add(object.group);
		const environment = spec.materialFamily === "scifi" ? createSciFiEnvironment(renderer) : null;
		if (environment) scene.environment = environment.texture;
		const light = new T.DirectionalLight("#fff4df", 2.5);
		light.position.set(-3, 6, 5);
		scene.add(light, light.target);
		scene.add(new T.HemisphereLight("#eff6ff", "#a19383", 2));
		const baseline = authoredTree ? [] : object.createBaseline?.() ?? object.materials.map((m) => new T.MeshStandardMaterial({
			color: m.color,
			roughness: 1,
			vertexColors: m.vertexColors
		}));
		let width = 640, height = 440, time = 0, turn = 0, disposed = false;
		let motion = {
			rotate: true,
			wind: !!spec.plant,
			fire: true
		};
		const settings = {
			...object.settings,
			...Object.fromEntries((spec.controls ?? []).filter((c) => c.type !== "color").map((c) => [c.key, options?.[c.key] ?? c.default]))
		};
		object.group.updateMatrixWorld(true);
		const bounds = object.animationBounds?.clone() ?? object.modelBounds?.clone() ?? new T.Box3().setFromObject(object.group), center = bounds.getCenter(new T.Vector3());
		let radius = 0;
		const point = new T.Vector3();
		object.group.traverse((o) => {
			if (!o.isMesh || o.userData.objectEffect || o.userData.previewHelper) return;
			const p = o.geometry.attributes.position;
			for (let i = 0; i < p.count; i++) {
				point.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
				radius = Math.max(radius, point.distanceTo(center));
			}
		});
		radius += spec.plant ? .18 : 0;
		if (object.animationBounds) radius = Math.max(radius, bounds.getBoundingSphere(new T.Sphere()).radius);
		const baseCenter = center.clone(), orbitTarget = baseCenter.clone();
		const initialDirection = new T.Vector3(3, 2, 4).normalize(), framingDirection = initialDirection.clone();
		let distance = 1, fireFraming = false;
		const markerResources = [], markers = [];
		if (object.firePoints) {
			const dot = new T.SphereGeometry(.033, 10, 6), tip = new T.ConeGeometry(.035, .09, 8), line = new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3(0, 0, .2)]), material = new T.MeshBasicMaterial({
				color: "#f09034",
				depthWrite: false
			}), lineMaterial = new T.LineBasicMaterial({
				color: "#db7428",
				depthWrite: false
			});
			markerResources.push(dot, tip, line, material, lineMaterial);
			for (const anchor of object.firePoints) {
				const marker = new T.Group();
				marker.name = "preview-marker-" + anchor.name;
				marker.visible = false;
				if (spec.weapon) marker.scale.setScalar(.4);
				const sphere = new T.Mesh(dot, material), cone = new T.Mesh(tip, material);
				cone.rotation.x = Math.PI / 2;
				cone.position.z = .2;
				marker.add(sphere, cone, new T.Line(line, lineMaterial));
				marker.traverse((o) => o.userData.previewHelper = true);
				anchor.add(marker);
				markers.push({
					anchor,
					marker
				});
			}
		}
		function setFirePointMarkers(show, id = "auto") {
			for (const { anchor, marker } of markers) marker.visible = show && (id === "auto" || anchor.name === id);
		}
		function fit() {
			object.group.updateMatrixWorld(true);
			const framed = fireFraming && object.fireBounds ? bounds.clone().union(object.fireBounds).applyMatrix4(object.group.matrixWorld) : null, fitPoints = [];
			if (framed) {
				for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) fitPoints.push(new T.Vector3(x, y, z).applyMatrix4(object.group.matrixWorld));
				for (const anchor of object.firePoints) {
					const start = anchor.getWorldPosition(new T.Vector3()), direction = new T.Vector3(0, 0, 1).applyQuaternion(anchor.getWorldQuaternion(new T.Quaternion()));
					for (const d of [0, object.fireDistance]) {
						const p = start.clone().addScaledVector(direction, d), pad = spec.model === "arc-turret" ? .95 : spec.model === "missile-turret" ? .28 : .21;
						for (const x of [-pad, pad]) for (const y of [-pad, pad]) for (const z of [-pad, pad]) fitPoints.push(p.clone().add(new T.Vector3(x, y, z)));
					}
				}
				framed.setFromPoints(fitPoints);
			}
			const focus = framed ? framed.getCenter(new T.Vector3()) : baseCenter, extent = framed ? framed.getBoundingSphere(new T.Sphere()).radius : radius;
			orbitTarget.copy(focus).multiplyScalar(settings.scale ?? 1);
			distance = extent * (settings.scale === void 0 ? 3.3 : 3.8 * Math.max(1, settings.scale / 1.2)) / Math.min(1, camera.aspect);
			if (framed) {
				const right = new T.Vector3().crossVectors(camera.up, framingDirection).normalize(), up = new T.Vector3().crossVectors(framingDirection, right).normalize(), tanV = Math.tan(camera.fov * Math.PI / 360), tanH = tanV * camera.aspect;
				distance = 0;
				for (const point of fitPoints) {
					const v = point.clone().sub(focus);
					distance = Math.max(distance, v.dot(framingDirection) + Math.max(Math.abs(v.dot(up)) / tanV, Math.abs(v.dot(right)) / tanH));
				}
				distance *= 1.08;
			}
			camera.position.copy(orbitTarget).addScaledVector(framed ? framingDirection : initialDirection, distance);
			camera.near = Math.max(.002, radius * .015);
			camera.far = Math.max(radius, extent) * 40 + 10;
			camera.lookAt(orbitTarget);
			camera.updateProjectionMatrix();
			camera.updateMatrixWorld();
		}
		function resize(w, h, ratio = 1) {
			width = Math.max(1, Math.round(w * ratio));
			height = Math.max(1, Math.round(h * ratio));
			const oldAspect = camera.aspect;
			camera.aspect = width / height;
			camera.updateProjectionMatrix();
			if (oldAspect !== camera.aspect) fit();
		}
		function render({ view = "after" } = {}) {
			if (disposed) return;
			const saved = {
				size: renderer.getSize(new T.Vector2()),
				ratio: renderer.getPixelRatio(),
				target: renderer.getRenderTarget(),
				viewport: renderer.getViewport(new T.Vector4()),
				scissor: renderer.getScissor(new T.Vector4()),
				test: renderer.getScissorTest(),
				auto: renderer.autoClear,
				color: renderer.getClearColor(new T.Color()),
				alpha: renderer.getClearAlpha(),
				space: renderer.outputColorSpace,
				tone: renderer.toneMapping,
				exposure: renderer.toneMappingExposure,
				shadow: renderer.shadowMap.enabled
			};
			const assign = (plain) => object.group.traverse((o) => {
				if (o.isMesh) {
					const i = (plain ? object.materials : baseline).indexOf(o.material);
					if (i >= 0) o.material = (plain ? baseline : object.materials)[i];
				}
			});
			baseline.forEach((m, i) => {
				const source = object.materials[i];
				if (m.uniforms) {
					for (const key of ["uTime", "uBrush"]) m.uniforms[key].value = source.uniforms[key].value;
					for (const key of [
						"uPrimary",
						"uSecondary",
						"uAccent"
					]) m.uniforms[key].value.copy(source.uniforms[key].value);
				} else m.color.copy(source.color);
			});
			try {
				renderer.setPixelRatio(1);
				renderer.setSize(width, height, false);
				renderer.setRenderTarget(null);
				renderer.setViewport(0, 0, width, height);
				renderer.setScissorTest(false);
				renderer.autoClear = true;
				renderer.outputColorSpace = T.SRGBColorSpace;
				renderer.toneMapping = spec.materialFamily === "scifi" ? T.ACESFilmicToneMapping : T.NoToneMapping;
				renderer.toneMappingExposure = 1;
				renderer.shadowMap.enabled = false;
				if (baseline.length && view === "before") {
					assign(true);
					renderer.render(scene, camera);
				} else if (baseline.length && view === "split") {
					renderer.setScissorTest(true);
					renderer.setScissor(0, 0, Math.floor(width / 2), height);
					assign(true);
					renderer.render(scene, camera);
					assign(false);
					renderer.setScissor(Math.floor(width / 2), 0, width - Math.floor(width / 2), height);
					renderer.render(scene, camera);
				} else renderer.render(scene, camera);
			} finally {
				assign(false);
				renderer.setRenderTarget(saved.target);
				renderer.setViewport(saved.viewport);
				renderer.setScissor(saved.scissor);
				renderer.setScissorTest(saved.test);
				renderer.autoClear = saved.auto;
				renderer.setClearColor(saved.color, saved.alpha);
				renderer.outputColorSpace = saved.space;
				renderer.toneMapping = saved.tone;
				renderer.toneMappingExposure = saved.exposure;
				renderer.shadowMap.enabled = saved.shadow;
			}
		}
		function setOptions(values = {}) {
			const v = { ...values };
			const oldScale = settings.scale;
			object.setOptions(v);
			Object.assign(settings, object.settings);
			for (const c of spec.controls ?? []) {
				if (c.type === "color" || !Number.isFinite(v[c.key])) continue;
				settings[c.key] = Math.min(c.max, Math.max(c.min, v[c.key]));
			}
			object.group.scale.setScalar(settings.scale ?? 1);
			for (const m of object.materials) {
				if (m.userData.watercolor) {
					for (const [u, k] of [
						["wcWash", "wash"],
						["wcPaper", "paper"],
						["wcPigment", "pigment"]
					]) if (settings[k] !== void 0) m.userData.watercolor[u].value = settings[k];
				}
				if (m.uniforms?.uBrush && settings.brush !== void 0) m.uniforms.uBrush.value = settings.brush;
			}
			if (oldScale !== settings.scale) fit();
		}
		function reset() {
			time = turn = 0;
			object.reset();
			setOptions(settings);
			object.group.rotation.y = 0;
			fireFraming = false;
			fit();
		}
		function fire(pointId) {
			if (!object.fire) return;
			framingDirection.copy(camera.position).sub(orbitTarget).normalize();
			motion.fire = true;
			fireFraming = true;
			object.fire(pointId && pointId !== "auto" ? { pointId } : {});
			fit();
		}
		setOptions(options);
		fit();
		resize(width, height);
		return {
			scene,
			camera,
			object,
			orbitTarget,
			orbitMin: radius * .7,
			orbitMax: radius * (spec.firing ? 20 : 12),
			render,
			resize,
			reset,
			fire,
			stopFire() {
				object.stopFire?.();
			},
			setFirePointMarkers,
			setMotion(v) {
				motion = {
					...motion,
					...v
				};
			},
			update(dt) {
				const delta = Math.max(0, Math.min(.1, dt || 0));
				time += delta;
				if (motion.wind || motion.fire && object.firing?.active) object.update(delta);
				if (motion.rotate) {
					turn += delta;
					object.group.rotation.y = turn * .3;
				}
			},
			setOptions,
			dispose() {
				if (disposed) return;
				disposed = true;
				for (const { marker } of markers) marker.removeFromParent();
				markerResources.forEach((r) => r.dispose());
				object.dispose();
				baseline.forEach((m) => m.dispose());
				scene.environment = null;
				environment?.dispose();
				scene.clear();
			},
			get isAnimating() {
				return motion.rotate || motion.wind || !!(motion.fire && object.firing?.active);
			},
			get settings() {
				return { ...settings };
			},
			get dimensions() {
				return {
					width,
					height
				};
			},
			get elapsed() {
				return time;
			}
		};
	}

//#endregion
//#region src/objects/stats.js
	function countObjectTriangles(group) {
		let total = 0;
		group.traverse((o) => {
			if (!o.isMesh || o.userData.previewHelper || o.userData.objectEffect) return;
			const g = o.geometry, available = g.index?.count ?? g.attributes.position.count;
			const start = Math.min(available, g.drawRange.start), count = Math.min(available - start, g.drawRange.count);
			total += Math.floor(count / 3) * (o.isInstancedMesh ? o.count : 1);
		});
		return total;
	}

//#endregion
//#region src/objects/object.js
	function assembleObject(THREE, spec, builder, geometryTools, materialFactory, options = {}) {
		const settings = {
			primary: spec.colors[0],
			secondary: spec.colors[1],
			accent: spec.colors[2]
		};
		let disposed = false;
		const group = new THREE.Group();
		group.name = spec.model;
		group.userData = {
			units: "meters",
			origin: spec.weapon ? "grip" : "base-center",
			shader: spec.materialFamily === "scifi" ? "MeshStandardMaterial" : "00-watercolor-v1"
		};
		const materials = spec.colors.map((color, role) => materialFactory({
			color,
			role,
			vertexColors: true
		}));
		builder(geometryTools(THREE, group, materials));
		if (group.position.lengthSq()) {
			const offset = group.position.clone();
			group.children.forEach((o) => o.position.add(offset));
			group.position.set(0, 0, 0);
		}
		const parts = [...group.children], originals = /* @__PURE__ */ new Set();
		group.userData.modeledParts = parts.length;
		materials.forEach((material, role) => {
			const pieces = [];
			let count = 0;
			for (const part of parts) {
				if (part.material !== material) continue;
				part.updateMatrix();
				originals.add(part.geometry);
				const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
				geometry.applyMatrix4(part.matrix);
				pieces.push({
					geometry,
					tone: part.userData.tone ?? 1
				});
				count += geometry.attributes.position.count;
			}
			if (!count) return;
			const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), color = new Float32Array(count * 3);
			let offset = 0;
			for (const { geometry, tone } of pieces) {
				const size = geometry.attributes.position.array.length;
				position.set(geometry.attributes.position.array, offset);
				normal.set(geometry.attributes.normal.array, offset);
				color.fill(tone, offset, offset + size);
				offset += size;
				geometry.dispose();
			}
			const geometry = new THREE.BufferGeometry();
			for (const [name, array] of [
				["position", position],
				["normal", normal],
				["color", color]
			]) geometry.setAttribute(name, new THREE.BufferAttribute(array, 3));
			geometry.computeBoundingSphere();
			const mesh = new THREE.Mesh(geometry, material);
			mesh.name = spec.model + "-palette-" + role;
			mesh.castShadow = mesh.receiveShadow = true;
			group.add(mesh);
		});
		parts.forEach((part) => group.remove(part));
		originals.forEach((geometry) => geometry.dispose());
		group.userData.modelOffset = [
			0,
			0,
			0
		];
		if (!spec.weapon) {
			group.updateMatrixWorld(true);
			const bounds = new THREE.Box3().setFromObject(group), center = bounds.getCenter(new THREE.Vector3());
			group.userData.modelOffset = [
				-center.x,
				-bounds.min.y,
				-center.z
			];
			group.children.forEach((o) => {
				o.geometry.translate(...group.userData.modelOffset);
				o.geometry.computeBoundingSphere();
			});
		}
		function setOptions(values = {}) {
			if (disposed) return;
			for (const key of [
				"primary",
				"secondary",
				"accent"
			]) if (/^#[0-9a-f]{6}$/i.test(values[key])) settings[key] = values[key];
			materials.forEach((m, i) => {
				m.color.set(settings[[
					"primary",
					"secondary",
					"accent"
				][i]]);
				if (m.userData.sciFiRole === 2) m.emissive.copy(m.color);
			});
		}
		function dispose() {
			if (disposed) return;
			disposed = true;
			const geometry = /* @__PURE__ */ new Set();
			group.traverse((o) => {
				if (o.geometry) geometry.add(o.geometry);
			});
			geometry.forEach((g) => g.dispose());
			materials.forEach((m) => m.dispose());
			group.removeFromParent();
			group.clear();
		}
		const stats = Object.freeze({ triangles: countObjectTriangles(group) });
		setOptions(options);
		const initial = { ...settings };
		return {
			group,
			materials,
			stats,
			setOptions,
			update() {},
			reset() {
				setOptions(initial);
			},
			dispose,
			get settings() {
				return { ...settings };
			},
			get disposed() {
				return disposed;
			}
		};
	}

//#endregion
//#region src/objects/vegetation.js
	function assembleVegetation(T, spec, builder, options = {}) {
		const group = new T.Group();
		group.name = spec.model;
		group.userData = {
			units: "meters",
			origin: "base-center",
			shader: "00-painterly-vegetation",
			plant: true
		};
		const settings = {
			primary: spec.colors[0],
			secondary: spec.colors[1],
			accent: spec.colors[2]
		}, positions = [], normals = [], uvs = [], data = [], roots = [], leaves = [], fallingBounds = new T.Box3();
		const hash = (n) => {
			const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
			return x - Math.floor(x);
		};
		let serial = 0, time = 0, disposed = false;
		const vertex = (p, n, uv, kind, seed, shade, weight, root, leaf = [
			0,
			0,
			0,
			0
		]) => {
			positions.push(...p);
			normals.push(...n);
			uvs.push(...uv);
			data.push(kind, seed, shade, weight);
			roots.push(...root);
			leaves.push(...leaf);
		};
		function strip(points, widths, angle, kind, seed, shade, weights, root = [0, 0], normal) {
			const side = new T.Vector3(Math.cos(angle), 0, Math.sin(angle));
			const n = normal ?? [
				-Math.sin(angle),
				.15,
				Math.cos(angle)
			];
			for (let j = 0; j < points.length - 1; j++) for (const [k, s] of [
				[j, -1],
				[j, 1],
				[j + 1, -1],
				[j, 1],
				[j + 1, 1],
				[j + 1, -1]
			]) {
				const p = new T.Vector3(...points[k]).addScaledVector(side, s * widths[k]);
				vertex(p.toArray(), n, [(s + 1) / 2, k / (points.length - 1)], kind, seed, shade, weights[k], root);
			}
			serial++;
		}
		function stamp(center, size, azimuth, tilt, kind, seed, shade, weight, root = [0, 0], normal) {
			const u = new T.Vector3(Math.cos(azimuth), 0, Math.sin(azimuth)), v = new T.Vector3(-Math.sin(azimuth) * Math.sin(tilt), Math.cos(tilt), Math.cos(azimuth) * Math.sin(tilt));
			const n = normal ?? new T.Vector3().crossVectors(u, v).toArray();
			for (const [x, y] of [
				[-1, -1],
				[1, -1],
				[-1, 1],
				[1, -1],
				[1, 1],
				[-1, 1]
			]) {
				const p = new T.Vector3(...center).addScaledVector(u, x * size[0]).addScaledVector(v, y * size[1]);
				vertex(p.toArray(), n, [(x + 1) / 2, (y + 1) / 2], kind, seed, shade, weight, root);
			}
			serial++;
		}
		function branch(points, radii, steps = 10, sides = 7, height = 3.3) {
			const spline = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))), rings = [];
			for (let i = 0; i <= steps; i++) {
				const t = i / steps, c = spline.getPoint(t), dir = spline.getTangent(t), u = new T.Vector3().crossVectors(dir, new T.Vector3(1, .03, 0)).normalize(), v = new T.Vector3().crossVectors(dir, u), k = t * (radii.length - 1), a = Math.min(radii.length - 2, Math.floor(k)), r = T.MathUtils.lerp(radii[a], radii[a + 1], k - a);
				rings.push(Array.from({ length: sides }, (_, j) => {
					const n = u.clone().multiplyScalar(Math.cos(j * 2 * Math.PI / sides)).addScaledVector(v, Math.sin(j * 2 * Math.PI / sides));
					return {
						p: c.clone().addScaledVector(n, r).toArray(),
						n: n.toArray()
					};
				}));
			}
			for (let i = 0; i < steps; i++) for (let j = 0; j < sides; j++) for (const [a, b] of [
				[i, j],
				[i + 1, j],
				[i, (j + 1) % sides],
				[i, (j + 1) % sides],
				[i + 1, j],
				[i + 1, (j + 1) % sides]
			]) {
				const q = rings[a][b], u = j === sides - 1 && b === 0 ? 1 : b / sides;
				vertex(q.p, q.n, [u, a / steps], 0, 0, .5, Math.pow(Math.max(0, q.p[1]) / height, 2), [0, 0]);
			}
			for (const end of [0, steps]) {
				const center = spline.getPoint(end / steps).toArray(), n = [
					0,
					end === 0 ? -1 : 1,
					0
				];
				for (let j = 0; j < sides; j++) for (const p of [
					center,
					rings[end][j].p,
					rings[end][(j + 1) % sides].p
				]) vertex(p, n, [.5, .5], 0, 0, .5, (Math.max(0, p[1]) / height) ** 2, [0, 0]);
			}
			serial++;
		}
		function fallingLeaf(center, size, seed, phase, needle = false) {
			for (const [x, y] of [
				[-1, -1],
				[1, -1],
				[-1, 1],
				[1, -1],
				[1, 1],
				[-1, 1]
			]) vertex([
				center[0] + x * size[0],
				center[1] + y * size[1],
				center[2]
			], [
				0,
				0,
				1
			], [(x + 1) / 2, (y + 1) / 2], needle ? 10 : 9, seed, .48 + seed * .35, 0, [0, 0], [...center, phase]);
			const reach = .25 + .4 * (seed * 17.7 % 1), a = seed * Math.PI * 2, end = [center[0] + Math.cos(a) * reach, center[2] + Math.sin(a) * reach], pad = Math.hypot(...size) + .15;
			fallingBounds.expandByPoint(new T.Vector3(Math.min(center[0], end[0]) - pad, 0, Math.min(center[2], end[1]) - pad));
			fallingBounds.expandByPoint(new T.Vector3(Math.max(center[0], end[0]) + pad, center[1] + Math.hypot(...size) * 2 + .04, Math.max(center[2], end[1]) + pad));
			serial++;
		}
		builder({
			T,
			hash,
			stamp,
			strip,
			branch,
			fallingLeaf
		});
		const geometry = new T.BufferGeometry();
		for (const [key, array, size] of [
			[
				"position",
				positions,
				3
			],
			[
				"normal",
				normals,
				3
			],
			[
				"uv",
				uvs,
				2
			],
			[
				"brushData",
				data,
				4
			],
			[
				"plantRoot",
				roots,
				2
			],
			[
				"leafMotion",
				leaves,
				4
			]
		]) geometry.setAttribute(key, new T.Float32BufferAttribute(array, size));
		geometry.computeBoundingBox();
		geometry.computeBoundingSphere();
		geometry.boundingBox.expandByVector(new T.Vector3(.16, .02, .1));
		geometry.boundingSphere.radius += .2;
		let animationBounds;
		if (!fallingBounds.isEmpty()) {
			geometry.boundingBox.union(fallingBounds);
			geometry.boundingBox.getBoundingSphere(geometry.boundingSphere);
			animationBounds = geometry.boundingBox.clone();
		}
		const material = createVegetationMaterial(T, spec.colors), mesh = new T.Mesh(geometry, material);
		mesh.name = spec.model + "-brushes";
		group.add(mesh);
		group.userData.modeledParts = serial;
		const stats = Object.freeze({ triangles: countObjectTriangles(group) });
		function setOptions(values = {}) {
			if (disposed) return;
			for (const key of [
				"primary",
				"secondary",
				"accent"
			]) if (/^#[0-9a-f]{6}$/i.test(values[key])) settings[key] = values[key];
			[
				"Primary",
				"Secondary",
				"Accent"
			].forEach((key) => material.uniforms["u" + key].value.set(settings[key.toLowerCase()]));
		}
		setOptions(options);
		const initial = { ...settings };
		return {
			group,
			materials: [material],
			stats,
			animationBounds,
			setOptions,
			update(dt) {
				if (disposed) return;
				time += Math.max(0, Math.min(.1, Number.isFinite(dt) ? dt : 0));
				material.uniforms.uTime.value = time;
			},
			reset() {
				time = 0;
				material.uniforms.uTime.value = 0;
				setOptions(initial);
			},
			createBaseline() {
				return [createVegetationMaterial(T, spec.colors, true)];
			},
			dispose() {
				if (disposed) return;
				disposed = true;
				geometry.dispose();
				material.dispose();
				group.removeFromParent();
				group.clear();
			},
			get settings() {
				return { ...settings };
			},
			get elapsed() {
				return time;
			},
			get disposed() {
				return disposed;
			}
		};
	}

//#endregion
//#region src/objects/helpers.js
	function createGeometryTools(T, group, materials) {
		const hash = (n) => {
			const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
			return x - Math.floor(x);
		};
		let serial = 0;
		const mesh = (geometry, role = 0, p = [
			0,
			0,
			0
		], s = [
			1,
			1,
			1
		], r = [
			0,
			0,
			0
		]) => {
			const m = new T.Mesh(geometry, materials[role]);
			m.position.set(...p);
			m.scale.set(...s);
			m.rotation.set(...r);
			m.castShadow = m.receiveShadow = true;
			m.userData.tone = .88 + hash(++serial) * .2;
			group.add(m);
			return m;
		};
		const shape = (points, depth, p = [
			0,
			0,
			0
		], role = 0, bevel = .012) => {
			const path = new T.Shape();
			points.forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y));
			path.closePath();
			const geo = new T.ExtrudeGeometry(path, {
				depth: Math.max(.001, depth - 2 * bevel),
				bevelEnabled: bevel > 0,
				bevelThickness: bevel,
				bevelSize: bevel,
				bevelSegments: 2,
				steps: 1,
				curveSegments: 8
			});
			geo.translate(0, 0, -Math.max(.001, depth - 2 * bevel) / 2);
			return mesh(geo, role, p);
		};
		const box = (size, p, role = 0, r = [
			0,
			0,
			0
		], bevel = .012) => {
			const [x, y, z] = size, b = Math.min(bevel, x * .16, y * .16, z * .16), m = shape([
				[-x / 2 + b, -y / 2 + b],
				[x / 2 - b, -y / 2 + b],
				[x / 2 - b, y / 2 - b],
				[-x / 2 + b, y / 2 - b]
			], z, p, role, b);
			m.rotation.set(...r);
			return m;
		};
		const ball = (size, p, role = 0, detail = 2) => mesh(new T.IcosahedronGeometry(1, detail), role, p, size);
		const cylinder = (top, bottom, height, p, role = 0, sides = 16, r = [
			0,
			0,
			0
		]) => mesh(new T.CylinderGeometry(top, bottom, height, sides), role, p, [
			1,
			1,
			1
		], r);
		const torus = (radius, tube, p, role = 0, r = [
			Math.PI / 2,
			0,
			0
		], arc = Math.PI * 2) => mesh(new T.TorusGeometry(radius, tube, 6, 32, arc), role, p, [
			1,
			1,
			1
		], r);
		const rod = (a, b, radius, role = 0, endRadius = radius, sides = 8) => {
			const av = new T.Vector3(...a), bv = new T.Vector3(...b), dir = bv.clone().sub(av);
			const m = cylinder(endRadius, radius, dir.length(), av.add(bv).multiplyScalar(.5).toArray(), role, sides);
			m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
			return m;
		};
		const curve = (points, radius, role = 0, segments = 20, sides = 5) => mesh(new T.TubeGeometry(new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))), segments, radius, sides, false), role);
		const branch = (points, radii, role = 1, steps = 18, sides = 9) => {
			const spline = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))), pos = [], idx = [];
			for (let i = 0; i <= steps; i++) {
				const t = i / steps, c = spline.getPoint(t), dir = spline.getTangent(t), u = new T.Vector3().crossVectors(dir, Math.abs(dir.y) > .95 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0)).normalize(), v = new T.Vector3().crossVectors(dir, u), k = t * (radii.length - 1), a = Math.min(radii.length - 2, Math.floor(k)), radius = T.MathUtils.lerp(radii[a], radii[a + 1], k - a);
				for (let j = 0; j < sides; j++) {
					const angle = j * Math.PI * 2 / sides, p = c.clone().addScaledVector(u, Math.cos(angle) * radius).addScaledVector(v, Math.sin(angle) * radius);
					pos.push(...p.toArray());
					if (i < steps) {
						const n = i * sides + j, m = i * sides + (j + 1) % sides;
						idx.push(n, m, n + sides, m, m + sides, n + sides);
					}
				}
			}
			for (const end of [0, steps]) {
				const c = spline.getPoint(end / steps);
				pos.push(...c.toArray());
				const ci = pos.length / 3 - 1;
				for (let j = 0; j < sides; j++) idx.push(ci, end * sides + (end === 0 ? (j + 1) % sides : j), end * sides + (end === 0 ? j : (j + 1) % sides));
			}
			const geo = new T.BufferGeometry();
			geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
			geo.setIndex(idx);
			geo.computeVertexNormals();
			return mesh(geo, role);
		};
		const lathe = (points, p, role = 0, sides = 24) => mesh(new T.LatheGeometry(points.map(([x, y]) => new T.Vector2(x, y)), sides), role, p);
		const leaf = (length, width, p, role = 0, r = [
			0,
			0,
			0
		], bend = .18) => {
			const pos = [], idx = [], steps = 8;
			for (let face = 0; face < 2; face++) for (let i = 0; i <= steps; i++) {
				const t = i / steps, w = width * Math.pow(Math.sin(Math.PI * t), .8);
				for (let j = 0; j < 3; j++) pos.push((j - 1) * w, t * length, bend * t * t + (j === 1 ? width * .26 * Math.sin(Math.PI * t) : 0) + (face ? -.003 : 0));
			}
			const side = 27;
			for (let i = 0; i < steps; i++) for (let j = 0; j < 2; j++) {
				const a = i * 3 + j, b = a + 3;
				idx.push(a, a + 1, b, a + 1, b + 1, b, a + side, b + side, a + 1 + side, a + 1 + side, b + side, b + 1 + side);
			}
			const geo = new T.BufferGeometry();
			geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
			geo.setIndex(idx);
			geo.computeVertexNormals();
			return mesh(geo, role, p, [
				1,
				1,
				1
			], r);
		};
		const rock = (size, p, role = 0, seed = 1, detail = 1) => {
			const geo = new T.IcosahedronGeometry(1, detail), a = geo.attributes.position;
			for (let i = 0; i < a.count; i++) {
				const x = a.getX(i), y = a.getY(i), z = a.getZ(i), n = Math.sin(x * 8.7 + seed) * Math.cos(z * 6.8 - y * 4.3) * .13 + Math.sin(y * 13.2 + x * 3.1 + seed) * .06;
				a.setXYZ(i, x * (1 + n), y * (1 + n * .7), z * (1 + n));
			}
			geo.computeVertexNormals();
			return mesh(geo, role, p, size);
		};
		const stud = (p, radius = .018, role = 2, rotation = [
			Math.PI / 2,
			0,
			0
		]) => {
			return cylinder(radius * .88, radius, .014, p, role, 8, rotation);
		};
		const groove = (a, b, role = 1, radius = .003) => curve([
			a,
			a.map((v, i) => (v + b[i]) * .5 + (i === 0 ? .006 : 0)),
			b
		], radius, role, 10, 4);
		const woodLines = (width, height, p, role = 1, lines = 4) => {
			for (let i = 0; i < lines; i++) {
				const x = (i / (lines - 1) - .5) * width * .75;
				curve([
					[
						p[0] + x,
						p[1] - height * .43,
						p[2]
					],
					[
						p[0] + x + .009,
						p[1] - height * .1,
						p[2]
					],
					[
						p[0] + x - .006,
						p[1] + height * .21,
						p[2]
					],
					[
						p[0] + x + .005,
						p[1] + height * .43,
						p[2]
					]
				], .0025, role, 12, 4);
			}
		};
		const grip = (length = .24, radius = .038, at = [
			0,
			0,
			0
		]) => {
			lathe([
				[0, -length / 2],
				[radius * .85, -length / 2],
				[radius, -length * .33],
				[radius * 1.04, 0],
				[radius, length * .33],
				[radius * .85, length / 2],
				[0, length / 2]
			], at, 1, 16);
			const points = [];
			for (let i = 0; i <= 100; i++) {
				const t = i / 100, a = t * Math.PI * 18;
				points.push([
					at[0] + Math.cos(a) * radius * 1.04,
					at[1] + (t - .5) * length * .9,
					at[2] + Math.sin(a) * radius * 1.04
				]);
			}
			curve(points, .005, 2, 100, 4);
			for (const y of [-length / 2, length / 2]) torus(radius, .007, [
				at[0],
				at[1] + y,
				at[2]
			], 2);
		};
		const blade = (stations, depth = .025, role = 0) => {
			const p = [], idx = [];
			for (const [y, w] of stations) {
				const d = w === 0 ? 0 : Math.min(depth, w * .65);
				p.push(-w, y, 0, 0, y, d, w, y, 0, 0, y, -d);
			}
			for (let i = 0; i < stations.length - 1; i++) for (let j = 0; j < 4; j++) {
				const a = i * 4 + j, b = i * 4 + (j + 1) % 4;
				idx.push(a, b, a + 4, b, b + 4, a + 4);
			}
			const g = new T.BufferGeometry();
			g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
			g.setIndex(idx);
			const facets = g.toNonIndexed();
			g.dispose();
			facets.computeVertexNormals();
			return mesh(facets, role);
		};
		const emblem = (p, size = .1, role = 2) => {
			const [x, y, z] = p;
			shape([
				[0, size],
				[-size * .24, size * .23],
				[-size, 0],
				[-size * .24, -size * .23],
				[0, -size],
				[size * .24, -size * .23],
				[size, 0],
				[size * .24, size * .23]
			], .009, [
				x,
				y,
				z
			], role, .002);
		};
		return {
			T,
			group,
			mesh,
			shape,
			box,
			ball,
			cylinder,
			torus,
			rod,
			curve,
			branch,
			lathe,
			leaf,
			rock,
			stud,
			groove,
			woodLines,
			grip,
			blade,
			emblem,
			hash
		};
	}

//#endregion
//#region src/objects/turret-points.js
	function getTurretFirePointDefinitions(model) {
		const point = (id, zh, en, position, direction = [
			0,
			0,
			1
		]) => ({
			id,
			label: {
				zh,
				en
			},
			position,
			direction
		});
		if (model === "energy-pistol") return [point("pistol-muzzle", "能量手槍槍口", "Pistol muzzle", [
			.377,
			.171,
			0
		], [
			1,
			0,
			0
		])];
		if (model === "pulse-rifle") return [point("rifle-muzzle", "脈衝步槍槍口", "Rifle muzzle", [
			.607,
			.184,
			0
		], [
			1,
			0,
			0
		])];
		if (model === "twin-cannon-turret") return [point("left-barrel", "左砲口", "Left barrel", [
			-.3,
			1.02,
			1.22
		]), point("right-barrel", "右砲口", "Right barrel", [
			.3,
			1.02,
			1.22
		])];
		if (model === "laser-turret") return [point("laser-emitter", "雷射發射口", "Laser emitter", [
			0,
			1.26,
			.422
		])];
		if (model === "railgun-turret") return [point("left-rail", "左磁軌出口", "Left rail muzzle", [
			-.18,
			1.13,
			1.33
		]), point("right-rail", "右磁軌出口", "Right rail muzzle", [
			.18,
			1.13,
			1.33
		])];
		if (model === "missile-turret") {
			const points = [];
			for (const side of [-1, 1]) for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) points.push(point(`${side < 0 ? "left" : "right"}-r${row + 1}-c${col + 1}`, `${side < 0 ? "左" : "右"}艙・${row === 0 ? "下" : "上"}排 ${col + 1}`, `${side < 0 ? "Left" : "Right"} pod · ${row === 0 ? "lower" : "upper"} ${col + 1}`, [
				side * .64 + (col - 1) * .176,
				1.08 + (row - .5) * .24,
				.493
			]));
			return points;
		}
		if (model === "arc-turret") return [point("left-electrode", "左導電叉尖", "Left electrode", [
			-.368419403,
			2.212345133,
			.065
		]), point("right-electrode", "右導電叉尖", "Right electrode", [
			.368419403,
			2.212345133,
			.065
		])];
		return [];
	}

//#endregion
//#region src/objects/turret-firing.js
	function attachTurretFiring(THREE, asset, spec, createMissile) {
		const definitions = getTurretFirePointDefinitions(spec.model);
		if (!definitions.length) return asset;
		const pointRoot = new THREE.Group(), fxRoot = new THREE.Group();
		pointRoot.name = "fire-points";
		fxRoot.name = "firing-effects";
		fxRoot.userData.objectEffect = true;
		fxRoot.visible = false;
		asset.group.add(pointRoot, fxRoot);
		const offset = new THREE.Vector3().fromArray(asset.group.userData.modelOffset ?? [
			0,
			0,
			0
		]);
		const firePoints = definitions.map((definition) => {
			const point = new THREE.Object3D();
			point.name = definition.id;
			point.position.fromArray(definition.position).add(offset);
			point.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3().fromArray(definition.direction).normalize());
			point.userData = {
				label: definition.label,
				forwardAxis: "+Z"
			};
			pointRoot.add(point);
			return point;
		});
		const kind = spec.model, duration = kind === "energy-pistol" ? .9 : kind === "pulse-rifle" ? 1.1 : kind === "twin-cannon-turret" ? 1.65 : kind === "laser-turret" ? 1.8 : kind === "railgun-turret" ? 1.55 : kind === "missile-turret" ? 2.5 : 2.2;
		const range = kind === "energy-pistol" ? 1.2 : kind === "pulse-rifle" ? 1.8 : kind === "railgun-turret" ? 4 : kind === "missile-turret" ? 3.6 : 3.4;
		const resources = {
			geometries: /* @__PURE__ */ new Set(),
			materials: /* @__PURE__ */ new Set(),
			textures: /* @__PURE__ */ new Set()
		}, allMeshes = [];
		const yAxis = new THREE.Vector3(0, 1, 0), zAxis = new THREE.Vector3(0, 0, 1), tmpDirection = new THREE.Vector3();
		let allocated = false, disposed = false, active = false, elapsed = 0, selected = [], target = null, missileCursor = 0, missile = null, launch = null;
		let flashes = [], tracers = [], charge = null, rings = [], beam = null, smoke = [], flame = null, arc = null, rails = [], impact = null;
		const ownGeometry = (geometry) => {
			resources.geometries.add(geometry);
			return geometry;
		};
		const ownMaterial = (material) => {
			resources.materials.add(material);
			return material;
		};
		const basic = (color, opacity = 1, additive = false) => ownMaterial(new THREE.MeshBasicMaterial({
			color,
			transparent: true,
			opacity,
			blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
			depthTest: true,
			depthWrite: false,
			toneMapped: false
		}));
		let cylinderGeometry, sphereGeometry, ringGeometry;
		function mesh(geometry, material) {
			const item = new THREE.Mesh(geometry, material);
			item.frustumCulled = false;
			item.userData.objectEffect = true;
			item.visible = false;
			fxRoot.add(item);
			allMeshes.push(item);
			return item;
		}
		function line(color, coreRadius = .012, glowRadius = .04, glowColor = color) {
			const core = mesh(cylinderGeometry, basic(color)), glow = mesh(cylinderGeometry, basic(glowColor, .32));
			glow.renderOrder = 1;
			core.renderOrder = 2;
			return {
				core,
				glow,
				coreRadius,
				glowRadius
			};
		}
		function flash(color) {
			const core = mesh(sphereGeometry, basic("#fffdf4")), glow = mesh(sphereGeometry, basic(color, .4, true));
			glow.renderOrder = 1;
			core.renderOrder = 2;
			return {
				core,
				glow
			};
		}
		function arcFlash() {
			const geometry = ownGeometry(new THREE.PlaneGeometry(2, 2));
			const make = (halo) => {
				const material = ownMaterial(new THREE.ShaderMaterial({
					transparent: true,
					depthWrite: false,
					depthTest: true,
					toneMapped: false,
					uniforms: {
						uOpacity: { value: 1 },
						uHalo: { value: halo ? 1 : 0 }
					},
					vertexShader: "varying vec2 vUv;void main(){vUv=uv;vec4 mv=modelViewMatrix*vec4(0.0,0.0,0.0,1.0);mv.xy+=position.xy*vec2(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz));gl_Position=projectionMatrix*mv;}",
					fragmentShader: `varying vec2 vUv;uniform float uOpacity,uHalo;void main(){vec2 p=vUv*2.0-1.0;float r=length(p),hot=exp(-r*r*55.0),halo=exp(-r*r*5.0);
      float streak=exp(-p.y*p.y*900.0)*exp(-abs(p.x)*5.0);
      vec3 color=mix(vec3(.018,.12,1.0),vec3(.8,.97,1.0),hot);
      float a=uHalo>.5?(halo*.45+streak*.15):exp(-r*r*14.0);
      if(uHalo<.5)color=vec3(.85,.98,1.0)+vec3(hot);
      gl_FragColor=vec4(color,a*uOpacity*(1.0-smoothstep(.75,1.0,r)));
      #include <colorspace_fragment>
    }`
				}));
				const item = mesh(geometry, material);
				item.renderOrder = halo ? 1 : 3;
				item.onBeforeRender = () => {
					material.uniforms.uOpacity.value = material.opacity;
				};
				return item;
			};
			return {
				core: make(false),
				glow: make(true)
			};
		}
		function allocate() {
			if (allocated) return;
			allocated = true;
			cylinderGeometry = ownGeometry(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true));
			sphereGeometry = ownGeometry(new THREE.IcosahedronGeometry(1, 1));
			ringGeometry = ownGeometry(new THREE.TorusGeometry(1, .045, 5, 32));
			if (kind === "energy-pistol" || kind === "pulse-rifle") {
				const pistol = kind === "energy-pistol", color = pistol ? "#19d8e6" : "#ff8d32";
				charge = flash(color);
				tracers = Array.from({ length: pistol ? 1 : 3 }, (_, i) => {
					const shot = pistol ? flash(color) : line("#fff0bf", .009, .032, color);
					shot.core.name = "projectile-" + i;
					return shot;
				});
				rings = [mesh(ringGeometry, basic(color, .8))];
			} else if (kind === "twin-cannon-turret") {
				flashes = [flash("#ff9b24"), flash("#ff9b24")];
				tracers = Array.from({ length: 6 }, () => line("#ffe7a4", .009, .027, "#ff8b24"));
			} else if (kind === "railgun-turret") rails = firePoints.map((point) => {
				const beam = line("#e6f5ff", .007, .029, "#5799ff");
				beam.core.name = point.name + "-beam";
				return {
					point,
					charge: flash("#5799ff"),
					beam,
					rings: Array.from({ length: 3 }, () => mesh(ringGeometry, basic("#5799ff", .78)))
				};
			});
			else if (kind === "laser-turret") {
				const color = "#14d9dd";
				charge = flash(color);
				beam = line("#ceffff", .01, .044, color);
				rings = Array.from({ length: 3 }, () => mesh(ringGeometry, basic(color, .78)));
			} else if (kind === "missile-turret") {
				if (typeof createMissile !== "function") throw new Error("The missile turret needs the included missile factory.");
				missile = createMissile();
				missile.group.name = "fired-missile";
				missile.group.scale.setScalar(.26 / .9);
				missile.group.visible = false;
				missile.group.traverse((item) => {
					item.userData.objectEffect = true;
					item.frustumCulled = false;
				});
				missile.materials.forEach((material) => {
					material.transparent = true;
				});
				fxRoot.add(missile.group);
				flame = line("#fff1b8", .023, .06, "#ff8c22");
				const size = 48, pixels = /* @__PURE__ */ new Uint8Array(9216);
				for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
					const dx = (x + .5) / size * 2 - 1, dy = (y + .5) / size * 2 - 1, radius = Math.sqrt(dx * dx + dy * dy), index = (y * size + x) * 4;
					const cloud = .85 + .1 * Math.sin(x * .63 + y * .43) + .05 * Math.sin(x * 1.47 - y * .77), alpha = Math.pow(Math.max(0, 1 - radius), 1.3) * cloud;
					pixels[index] = pixels[index + 1] = pixels[index + 2] = 255;
					pixels[index + 3] = Math.round(alpha * 255);
				}
				const texture = new THREE.DataTexture(pixels, size, size);
				texture.magFilter = texture.minFilter = THREE.LinearFilter;
				texture.needsUpdate = true;
				resources.textures.add(texture);
				smoke = Array.from({ length: 22 }, () => {
					const material = ownMaterial(new THREE.SpriteMaterial({
						map: texture,
						color: "#59626d",
						transparent: true,
						opacity: .3,
						depthTest: true,
						depthWrite: false,
						toneMapped: false
					}));
					const item = new THREE.Sprite(material);
					item.userData.objectEffect = true;
					item.frustumCulled = false;
					item.visible = false;
					fxRoot.add(item);
					allMeshes.push(item);
					return item;
				});
			} else {
				charge = arcFlash();
				impact = arcFlash();
				impact.core.name = "arc-impact-core";
				impact.glow.name = "arc-impact-glow";
				const capacity = 512, geometry = ownGeometry(new THREE.BufferGeometry()), indices = [];
				for (const [name, size] of [
					["position", 3],
					["aPrevious", 3],
					["aNext", 3],
					["aWidth", 1],
					["aPower", 1],
					["uv", 2]
				]) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(capacity * 4 * size), size).setUsage(THREE.DynamicDrawUsage));
				for (let i = 0; i < capacity; i++) {
					const n = i * 4;
					indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
					geometry.attributes.uv.setXY(n, 0, 0);
					geometry.attributes.uv.setXY(n + 1, 0, 1);
					geometry.attributes.uv.setXY(n + 2, 1, 0);
					geometry.attributes.uv.setXY(n + 3, 1, 1);
				}
				geometry.setIndex(indices);
				geometry.setDrawRange(0, 0);
				const ribbon = mesh(geometry, ownMaterial(new THREE.ShaderMaterial({
					transparent: true,
					depthWrite: false,
					depthTest: true,
					side: THREE.DoubleSide,
					toneMapped: false,
					vertexShader: `attribute vec3 aPrevious,aNext;attribute float aWidth,aPower;varying vec2 vUv;varying float vPower;
      void main(){vUv=uv;vPower=aPower;vec4 mv=modelViewMatrix*vec4(position,1.0),p=modelViewMatrix*vec4(aPrevious,1.0),n=modelViewMatrix*vec4(aNext,1.0);
        vec2 d=n.xy-p.xy;float len=length(d);vec2 normal=len>.00001?vec2(-d.y,d.x)/len:vec2(0.0,1.0);
        mv.xy+=normal*(uv.y*2.0-1.0)*aWidth*length(modelMatrix[1].xyz);gl_Position=projectionMatrix*mv;}`,
					fragmentShader: `varying vec2 vUv;varying float vPower;void main(){float e=abs(vUv.y*2.0-1.0),core=exp(-e*e*130.0),sheath=exp(-e*e*26.0),halo=exp(-e*e*5.0);
      vec3 color=vec3(.021,.188,1.0)*(.9+sheath*.65)+vec3(core*1.8);
      gl_FragColor=vec4(color,(core+sheath*.5+halo*.23)*(1.0-smoothstep(.75,1.0,e))*vPower);
      #include <colorspace_fragment>
    }`
				})));
				ribbon.name = "arc-current-ribbons";
				ribbon.renderOrder = 2;
				arc = {
					ribbon,
					geometry,
					capacity,
					count: 0,
					path: Array.from({ length: 97 }, () => new THREE.Vector3()),
					mainPath: Array.from({ length: 65 }, () => new THREE.Vector3())
				};
			}
		}
		function local(world) {
			return fxRoot.worldToLocal(world.clone());
		}
		function frame(point) {
			const origin = point.getWorldPosition(new THREE.Vector3()), rotation = point.getWorldQuaternion(new THREE.Quaternion());
			const direction = zAxis.clone().applyQuaternion(rotation).normalize();
			let distance = range;
			if (target) {
				tmpDirection.subVectors(target, origin);
				if (tmpDirection.lengthSq() > 1e-10) {
					distance = tmpDirection.length();
					direction.copy(tmpDirection).normalize();
				}
			}
			const right = new THREE.Vector3(1, 0, 0).applyQuaternion(rotation).normalize(), up = new THREE.Vector3().crossVectors(direction, right).normalize();
			if (up.lengthSq() < 1e-8) up.set(0, 1, 0);
			right.crossVectors(up, direction).normalize();
			return {
				origin,
				direction,
				right,
				up,
				distance,
				end: origin.clone().addScaledVector(direction, distance)
			};
		}
		function at(frame, distance) {
			return frame.origin.clone().addScaledVector(frame.direction, distance);
		}
		function segment(item, start, end, radius, opacity = 1) {
			const a = local(start), delta = local(end).sub(a), length = delta.length();
			item.visible = length > 1e-7 && opacity > 0;
			if (!item.visible) return;
			item.position.copy(a).addScaledVector(delta, .5);
			item.quaternion.setFromUnitVectors(yAxis, delta.normalize());
			item.scale.set(radius, length, radius);
			item.material.opacity = opacity;
		}
		function drawLine(pair, start, end, weight = 1, opacity = 1) {
			segment(pair.core, start, end, pair.coreRadius * weight, opacity);
			segment(pair.glow, start, end, pair.glowRadius * weight, opacity * .32);
		}
		function orb(item, world, radius, opacity = 1) {
			item.visible = radius > 0 && opacity > 0;
			item.position.copy(local(world));
			item.scale.setScalar(radius);
			item.material.opacity = opacity;
		}
		function drawFlash(pair, pose, size, opacity = 1) {
			const center = at(pose, size * .38);
			orb(pair.core, center, size * .42, opacity);
			orb(pair.glow, center, size, opacity * .4);
			const direction = local(center.clone().add(pose.direction)).sub(local(center)).normalize();
			for (const item of [pair.core, pair.glow]) {
				item.quaternion.setFromUnitVectors(zAxis, direction);
				item.scale.z *= 2.1;
			}
		}
		function ring(item, pose, position, radius, opacity, rotation = 0) {
			item.visible = radius > 0 && opacity > 0;
			item.position.copy(local(position));
			const direction = local(position.clone().add(pose.direction)).sub(item.position).normalize();
			item.quaternion.setFromUnitVectors(zAxis, direction);
			item.rotateZ(rotation);
			item.scale.setScalar(radius);
			item.material.opacity = opacity;
		}
		function arcSegment(start, end, width, opacity, before = start, after = end, endWidth = width, startNext = end, endPrevious = start) {
			if (arc.count >= arc.capacity || start.distanceToSquared(end) < 1e-12 || opacity <= 0) return;
			const a = arc.geometry.attributes, index = arc.count * 4;
			for (let vertex = 0; vertex < 4; vertex++) {
				const finish = vertex > 1, p = local(finish ? end : start), prev = local(finish ? endPrevious : before), next = local(finish ? after : startNext), i = index + vertex;
				a.position.setXYZ(i, p.x, p.y, p.z);
				a.aPrevious.setXYZ(i, prev.x, prev.y, prev.z);
				a.aNext.setXYZ(i, next.x, next.y, next.z);
				a.aWidth.setX(i, finish ? endWidth : width);
				a.aPower.setX(i, opacity);
			}
			arc.count++;
		}
		function jagged(start, end, pose, seed, amplitude, width, opacity, steps = 14, taper = false, saveMain = false) {
			const noise = (h, cells, key) => {
				const x = h * cells, k = Math.floor(x), f = x - k, hash = (n) => {
					const v = Math.sin(n * 127.1 + key * 311.7) * 43758.5453;
					return (v - Math.floor(v)) * 2 - 1;
				};
				return hash(k) * (1 - f) + hash(k + 1) * f;
			};
			for (let i = 0; i <= steps; i++) {
				const t = i / steps, edge = Math.sin(t * Math.PI), point = arc.path[i].copy(start).lerp(end, t);
				point.addScaledVector(pose.right, (noise(t, 7, seed) + noise(t, 53, seed + 9) * .17) * amplitude * edge).addScaledVector(pose.up, (noise(t, 8, seed + 21) + noise(t, 57, seed + 17) * .17) * amplitude * edge);
				if (saveMain) arc.mainPath[i].copy(point);
			}
			for (let i = 0; i < steps; i++) arcSegment(arc.path[i], arc.path[i + 1], width * (taper ? 1 - i / steps * .9 : 1), opacity, arc.path[Math.max(0, i - 3)], arc.path[Math.min(steps, i + 4)], width * (taper ? 1 - (i + 1) / steps * .9 : 1), arc.path[Math.min(steps, i + 3)], arc.path[Math.max(0, i - 2)]);
		}
		function hide() {
			for (const item of allMeshes) item.visible = false;
			if (missile) missile.group.visible = false;
			if (arc) arc.geometry.setDrawRange(0, 0);
		}
		function poseEffects() {
			hide();
			if (!active) return;
			asset.group.updateWorldMatrix(true, true);
			fxRoot.updateWorldMatrix(true, false);
			const t = elapsed, first = frame(selected[0]);
			if (kind === "energy-pistol" || kind === "pulse-rifle") {
				const pistol = kind === "energy-pistol", speed = pistol ? 4.5 : 10;
				for (let i = 0; i < tracers.length; i++) {
					const age = t - i * .19;
					if (age < 0) continue;
					if (age < .12) {
						drawFlash(charge, first, (pistol ? .07 : .055) * (1 - age / .14));
						ring(rings[0], first, at(first, .025), .025 + age * .22, 1 - age / .12);
					}
					const head = age * speed;
					if (head > 0 && head < first.distance) {
						if (pistol) drawFlash(tracers[i], {
							...first,
							origin: at(first, Math.max(0, head - .055))
						}, .06);
						else drawLine(tracers[i], at(first, Math.max(0, head - .3)), at(first, head));
					}
				}
			} else if (kind === "twin-cannon-turret") for (let i = 0; i < 6; i++) {
				const age = t - i * .18;
				if (age < 0) continue;
				const index = i % selected.length, pose = frame(selected[index]);
				if (age < .095) drawFlash(flashes[index], pose, .13 * (1 - age / .11), 1 - age / .105);
				const head = age * 11;
				if (head > .05 && head < pose.distance) drawLine(tracers[i], at(pose, Math.max(.05, head - .38)), at(pose, head));
			}
			else if (kind === "laser-turret") {
				const charging = t < .42, power = charging ? t / .42 : Math.max(0, 1 - (t - 1.42) / .32);
				if (t < 1.74) {
					drawFlash(charge, first, .02 + .055 * power, .65 + .35 * power);
					for (let i = 0; i < 3; i++) ring(rings[i], first, at(first, .04 + i * .055), (.16 - i * .03) * (charging ? 1.25 - power * .55 : 1), .65 * power, t * (i + 1));
				}
				if (t >= .42 && t < 1.58) drawLine(beam, at(first, .025), first.end, Math.max(.05, Math.min(1, (t - .42) / .055, (1.58 - t) / .16)) * (1 + .08 * Math.sin(t * 65)));
			} else if (kind === "railgun-turret") {
				const chargeTime = .62;
				for (const shot of rails) {
					if (!selected.includes(shot.point)) continue;
					const pose = frame(shot.point);
					if (t < chargeTime) {
						const power = t / chargeTime;
						drawFlash(shot.charge, pose, .02 + .055 * power);
						for (let i = 0; i < 3; i++) ring(shot.rings[i], pose, at(pose, .025 + i * .06), (.095 - i * .014) * (1 - .4 * power), .35 + .6 * power, t * 6 + i);
					} else {
						const age = t - chargeTime, fade = Math.max(0, 1 - age / .75);
						if (age < .18) drawFlash(shot.charge, pose, .105 * (1 - age / .18));
						if (age < .62) drawLine(shot.beam, at(pose, .005), pose.end, age < .09 ? 1.6 : .65, Math.max(0, 1 - age / .62));
						for (let i = 0; i < 3; i++) ring(shot.rings[i], pose, at(pose, .1 + age * (1.1 + i * .35)), .065 + age * .16, fade * .75, age * 3 + i);
					}
				}
			} else if (kind === "missile-turret") {
				const flight = 1.75, travel = Math.min(1, t / flight), distance = launch.distance * (.12 * travel + .88 * travel * travel), tail = launch.origin.clone().addScaledVector(launch.direction, distance);
				if (t < flight) {
					missile.group.visible = true;
					missile.group.position.copy(local(tail));
					missile.materials.forEach((material) => {
						material.opacity = Math.min(1, (flight - t) / .12);
					});
					const ahead = local(tail.clone().add(launch.direction)).sub(missile.group.position).normalize();
					missile.group.quaternion.setFromUnitVectors(yAxis, ahead);
					drawLine(flame, tail.clone().addScaledVector(launch.direction, -.16 - .035 * Math.sin(t * 89)), tail, .8 + .1 * Math.sin(t * 75));
				}
				for (let i = 0; i < smoke.length; i++) {
					const born = .04 + i * .072, age = t - born;
					if (age < 0 || age > .88) continue;
					const p = born / flight, d = launch.distance * (.12 * p + .88 * p * p), world = launch.origin.clone().addScaledVector(launch.direction, d - .025).addScaledVector(launch.up, age * .14).addScaledVector(launch.right, Math.sin(i * 5.71) * age * .055);
					orb(smoke[i], world, .052 + age * .2, .48 * (1 - age / .88));
					smoke[i].scale.multiplyScalar(2);
				}
			} else {
				arc.count = 0;
				const charging = t < .5, phase = Math.floor(t * 18), power = charging ? t / .5 : Math.max(0, 1 - (t - 1.3) / .45);
				const center = selected.reduce((sum, point) => sum.add(frame(point).origin), new THREE.Vector3()).multiplyScalar(1 / selected.length);
				const junction = center.clone().addScaledVector(first.direction, .24);
				if (t < 1.75) {
					const origin = charging ? center : junction;
					orb(charge.core, origin, .1 + .09 * power, power);
					orb(charge.glow, origin, .34 + .2 * power, power * .85);
					for (let i = 0; i < selected.length; i++) jagged(frame(selected[i]).origin, junction, first, phase + i, .045, .065, .75 * power, 6);
					if (!charging) {
						jagged(junction, first.end, first, phase, .23, .22, power, 64, false, true);
						for (let i = 0; i < 3; i++) {
							const start = arc.mainPath[14 + i * 15], angle = i * 2.399 + phase * .17, end = start.clone().addScaledVector(first.direction, .48).addScaledVector(first.right, Math.cos(angle) * .48).addScaledVector(first.up, Math.sin(angle) * .48);
							const flicker = .3 + .7 * (Math.sin(phase * 3.7 + i * 4.1) > -.2 ? 1 : 0);
							jagged(start, end, first, phase + 9 + i, .07, .09, power * .7 * flicker, 16, true);
						}
						for (let i = 0; i < 5; i++) {
							const a = i * 2.399 + phase * .09;
							jagged(junction, junction.clone().addScaledVector(first.right, Math.cos(a) * .43).addScaledVector(first.up, Math.sin(a) * .43).addScaledVector(first.direction, -.12), first, phase + i, .05, .085, power * .65, 12, true);
						}
					}
				}
				if (t >= .5) {
					const age = t - .5, fade = Math.min(1, Math.max(0, (2.2 - t) / .55)), pulse = .85 + .15 * Math.sin(age * 48);
					const burst = 1 + Math.exp(-age * 24) * .4;
					orb(impact.core, first.end, .3 * pulse * burst * fade, fade);
					orb(impact.glow, first.end, 1 * pulse * burst * fade, fade);
					for (let i = 0; i < 9; i++) {
						const angle = i * 2.399 + Math.sin(phase * .7 + i) * .18, reach = (.36 + .3 * (.5 + .5 * Math.sin(i * 7.3))) * fade;
						const end = first.end.clone().addScaledVector(first.right, Math.cos(angle) * reach).addScaledVector(first.up, Math.sin(angle) * reach).addScaledVector(first.direction, Math.sin(i * 4.1) * reach * .45);
						const flash = .25 + .75 * (Math.sin(phase * 2.3 + i * 7.9) > 0 ? 1 : 0);
						jagged(first.end, end, first, phase + i, .065, .12, fade * flash, 16, true);
					}
					for (let i = 0; i < 12; i++) {
						const life = (age * (1.3 + i % 3 * .2) + i * .618) % 1, angle = i * 2.399, travel = life * .85, center = first.end.clone().addScaledVector(first.right, Math.cos(angle) * travel).addScaledVector(first.up, Math.sin(angle) * travel).addScaledVector(first.direction, Math.sin(i * 3.7) * travel * .35);
						const end = center.clone().addScaledVector(first.right, Math.cos(angle) * .09 * (1 - life)).addScaledVector(first.up, Math.sin(angle) * .09 * (1 - life));
						arcSegment(center, end, .018, fade * (1 - life), center, end, 0);
					}
				}
				arc.geometry.setDrawRange(0, arc.count * 6);
				arc.ribbon.visible = arc.count > 0;
				for (const [name, attribute] of Object.entries(arc.geometry.attributes)) if (name !== "uv") attribute.needsUpdate = true;
			}
		}
		function stopFire() {
			active = false;
			fxRoot.visible = false;
			hide();
		}
		function fire(options = {}) {
			if (disposed) return false;
			const legacyRail = kind === "railgun-turret" && options.pointId === "rail-channel";
			const requested = options.pointId ? firePoints.find((point) => point.name === options.pointId) : null;
			if (options.pointId && !requested && !legacyRail) throw new RangeError("Unknown firing point: " + options.pointId);
			if (options.target !== void 0 && (!options.target?.isVector3 || !Number.isFinite(options.target.x + options.target.y + options.target.z))) throw new TypeError("target must be a finite THREE.Vector3 in world coordinates.");
			allocate();
			stopFire();
			target = options.target?.clone() ?? null;
			selected = requested ? [requested] : kind === "missile-turret" ? [firePoints[missileCursor++ % firePoints.length]] : firePoints;
			elapsed = 0;
			active = true;
			fxRoot.visible = true;
			asset.group.updateWorldMatrix(true, true);
			if (kind === "missile-turret") launch = frame(selected[0]);
			poseEffects();
			return true;
		}
		const originalUpdate = asset.update.bind(asset), originalReset = asset.reset.bind(asset), originalDispose = asset.dispose.bind(asset), originalSetOptions = asset.setOptions.bind(asset);
		asset.firePoints = firePoints;
		asset.fire = fire;
		asset.stopFire = stopFire;
		const bounds = asset.modelBounds?.clone() ?? new THREE.Box3().setFromObject(asset.group);
		for (const point of firePoints) {
			const end = point.position.clone().addScaledVector(zAxis.clone().applyQuaternion(point.quaternion), range);
			const pad = kind === "arc-turret" ? 1 : .7;
			for (const p of [point.position, end]) {
				bounds.expandByPoint(p.clone().addScalar(-pad));
				bounds.expandByPoint(p.clone().addScalar(pad));
			}
		}
		asset.fireBounds = bounds;
		asset.fireDistance = range;
		const state = Object.freeze({
			get active() {
				return active;
			},
			get elapsed() {
				return elapsed;
			},
			get duration() {
				return duration;
			}
		});
		Object.defineProperty(asset, "firing", {
			enumerable: true,
			get: () => state
		});
		asset.setOptions = (values) => {
			if (disposed) return;
			originalSetOptions(values);
			missile?.setOptions(asset.settings);
		};
		asset.update = (dt) => {
			if (disposed) return;
			originalUpdate(dt);
			if (active && Number.isFinite(dt) && dt > 0) {
				elapsed = Math.min(duration, elapsed + dt);
				if (elapsed >= duration) stopFire();
				else poseEffects();
			}
		};
		asset.reset = () => {
			if (disposed) return;
			stopFire();
			elapsed = 0;
			missileCursor = 0;
			target = null;
			originalReset();
			missile?.setOptions(asset.settings);
		};
		asset.dispose = () => {
			if (disposed) return;
			disposed = true;
			stopFire();
			missile?.dispose();
			missile = null;
			fxRoot.removeFromParent();
			pointRoot.removeFromParent();
			resources.geometries.forEach((geometry) => geometry.dispose());
			resources.materials.forEach((material) => material.dispose());
			resources.textures.forEach((texture) => texture.dispose());
			fxRoot.clear();
			pointRoot.clear();
			originalDispose();
		};
		return asset;
	}

//#endregion
//#region src/objects/runtime-core.js
	function createObjectFromBuilder(spec, builder, options = {}, createMissile) {
		const asset = spec.plant ? assembleVegetation(three$1, spec, builder, options) : assembleObject(three$1, spec, builder, createGeometryTools, spec.materialFamily === "scifi" ? createSciFiMaterial : createWatercolorMaterial, options);
		if (spec.firing) {
			asset.modelBounds = new three$1.Box3().setFromObject(asset.group);
			attachTurretFiring(three$1, asset, spec, () => createMissile(asset.settings));
		}
		return asset;
	}

//#endregion
//#region src/objects/plant-builders.js
	function pine_tree(g) {
		const { hash, stamp, branch, fallingLeaf } = g, height = 3.9;
		branch([
			[
				0,
				0,
				0
			],
			[
				.035,
				.8,
				.015
			],
			[
				-.035,
				1.8,
				0
			],
			[
				.02,
				2.8,
				-.025
			],
			[
				0,
				3.65,
				0
			]
		], [
			.16,
			.115,
			.075,
			.035,
			.004
		], __lowDetail ? 12 : 26, __lowDetail ? 7 : 9, height);
		for (let j = 0; j < 5; j++) {
			const a = j * 1.256;
			branch([
				[
					Math.cos(a) * .3,
					0,
					Math.sin(a) * .3
				],
				[
					Math.cos(a) * .16,
					.12,
					Math.sin(a) * .16
				],
				[
					0,
					.42,
					0
				]
			], [
				.012,
				.048,
				.07
			], __lowDetail ? 3 : 4, __lowDetail ? 4 : 5, height);
		}
		for (let layer = 0; layer < 8; layer++) {
			const y = .73 + layer * .35, r = 1.12 - layer * .125, arms = layer < 5 ? 5 : 4;
			for (let arm = 0; arm < arms; arm++) {
				const n = layer * 151 + arm * 37, a = arm * Math.PI * 2 / arms + layer * 1.71 + hash(n) * .27, len = r * (.83 + hash(n + 9) * .26), dy = (hash(n + 18) - .5) * .17;
				const point = (t) => [
					Math.cos(a) * len * t,
					y + dy - .18 * Math.sin(t * Math.PI) + t * t * .19,
					Math.sin(a) * len * t
				];
				branch([
					[
						0,
						y + .04,
						0
					],
					point(.4),
					point(.75),
					point(1)
				], [
					.045 * (1 - layer * .07),
					.025,
					.013,
					.002
				], __lowDetail ? 4 : 7, __lowDetail ? 4 : 5, height);
				for (let side = -1; side <= 1; side += 2) for (let twig = 0; twig < 5; twig++) {
					const t = .25 + twig * .145, base = point(t), aa = a + side * (.75 - t * .24), reach = len * (.25 - .1 * t), tip = [
						base[0] + Math.cos(aa) * reach,
						base[1] + .1 + hash(n + twig) * .06,
						base[2] + Math.sin(aa) * reach
					];
					if (!__lowDetail && (twig === 2 || twig === 4)) branch([
						base,
						base.map((v, k) => (v + tip[k]) * .5),
						tip
					], [
						.01,
						.006,
						.001
					], 2, 4, height);
					for (let j = 0; j < 5; j++) {
						const seed = hash(n + twig * 19 + j + side * 217), q = .18 + j * .2, p = base.map((v, k) => v + (tip[k] - v) * q);
						p[1] += (seed - .5) * .07;
						stamp(p, [.065 + seed * .035, .14 + seed * .07], aa + hash(n + j) * 1.4, .65 + hash(n + twig + j * 33) * 1.8, 8, seed, .21 + hash(n + twig * 17 + j) * .57, (p[1] / height) ** 2, [0, 0], [
							Math.cos(aa) * .3,
							.85,
							Math.sin(aa) * .3
						]);
					}
				}
				const tip = point(1);
				for (let j = 0; j < 5; j++) stamp([
					tip[0],
					tip[1] + j * .027,
					tip[2]
				], [.075, .16], a + j * 1.25, .2 + j * .5, 8, hash(n + j), .65, (tip[1] / height) ** 2, [0, 0], [
					Math.cos(a) * .3,
					1,
					Math.sin(a) * .3
				]);
			}
		}
		for (let i = 0; i < 60; i++) {
			const a = i * 2.39996, y = 3.22 + hash(i + 81) * .43, r = (3.74 - y) * .25;
			stamp([
				Math.cos(a) * r,
				y,
				Math.sin(a) * r
			], [.055, .12], a, hash(i) * 1.5, 8, hash(i + 6), .5 + hash(i) * .3, (y / height) ** 2, [0, 0], [
				0,
				1,
				0
			]);
		}
		for (let i = 0; i < 24; i++) {
			const seed = hash(i + 8101), layer = i % 8, arms = layer < 5 ? 5 : 4, arm = Math.floor(i / 8) % arms, n = layer * 151 + arm * 37, a = arm * Math.PI * 2 / arms + layer * 1.71 + hash(n) * .27, y = .73 + layer * .35, r = (1.12 - layer * .125) * (.83 + hash(n + 9) * .26) * (.55 + hash(i + 8309) * .35);
			fallingLeaf([
				Math.cos(a) * r,
				y + .09,
				Math.sin(a) * r
			], [.033 + seed * .014, .065 + seed * .02], seed, (i + hash(i + 8401) * .8) / 24, true);
		}
	}

//#endregion
//#region src/objects/__standalone-entry.js
	function createRuntimeObject(spec, options) {
		return createObjectFromBuilder(spec, pine_tree, options, void 0);
	}

//#endregion
exports.buildObjectDemo = buildObjectDemo;
exports.createRuntimeObject = createRuntimeObject;
exports.createSciFiEnvironment = createSciFiEnvironment;
exports.createSciFiMaterial = createSciFiMaterial;
exports.createVegetationMaterial = createVegetationMaterial;
exports.createWatercolorMaterial = createWatercolorMaterial;
return exports;
})({}, THREE);
const buildObjectDemo = __vfxModule.buildObjectDemo;
const createRuntimeObject = __vfxModule.createRuntimeObject;
const createSciFiEnvironment = __vfxModule.createSciFiEnvironment;
const createSciFiMaterial = __vfxModule.createSciFiMaterial;
const createVegetationMaterial = __vfxModule.createVegetationMaterial;
const createWatercolorMaterial = __vfxModule.createWatercolorMaterial;

const spec={"model":"pine-tree","zh":"松樹","english":"Pine tree","category":"plants","description":{"zh":"向外伸展的枝條長滿細針葉，近看能找到小枝、樹皮紋路和淺色新芽。","en":"Spreading branches carry needle sprays. Look closer for little twigs, bark grooves and pale new growth."},"colors":["#477c59","#806044","#b5b766"],"weapon":false,"plant":true,"materialFamily":"vegetation","builderSource":"plant-builders","id":"object-pine-tree","name":"松樹","controls":[{"key":"primary","label":"主色","en":"Primary color","type":"color","default":"#477c59"},{"key":"secondary","label":"輔色","en":"Secondary color","type":"color","default":"#806044"},{"key":"accent","label":"點綴色","en":"Accent color","type":"color","default":"#b5b766"}],"adapter":"object","objectDemo":true,"custom":true,"turret":false,"firing":false};
export const defaultOptions={"primary":"#477c59","secondary":"#806044","accent":"#b5b766"};
export {createVegetationMaterial};
// Diagonal Slash modification: options.detail < 1 builds a lighter mesh for game forests
// (fewer branch segments, no tiny twig tubes; the needle sprays are unchanged).
export function createGameObject(options={}){__lowDetail=(options.detail??1)<1;try{return createRuntimeObject(spec,{...defaultOptions,...options});}finally{__lowDetail=false;}}
export default createGameObject;
