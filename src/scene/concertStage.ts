import * as THREE from 'three';
import type { AudioAnalysisFrame } from '../types/terpsi';
import { BASE_CHOREOGRAPHY_BPM } from '../engine/danceStateMachine';
import { createConcertDeck, createConcertSpeakers } from './concertScenery';

const CYAN = 0x64d9ff;
const MAGENTA = 0xec69f2;
const AMBER = 0xffb571;
const UP = new THREE.Vector3(0, 1, 0);

const surfaceVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;

function createLedWall(renderer: THREE.WebGLRenderer) {
  // The light pattern is smooth. Draw its motion in a smaller texture and
  // keep the actual LED grid at the stage's drawing-buffer resolution.
  const target = new THREE.WebGLRenderTarget(512, 256, { depthBuffer: false });
  const pattern = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - vec2(.5, .34)) * vec2(2., 1.);
        float radius = length(p);
        float waves = pow(.5 + .5 * sin(radius * 38. - time * 1.8), 7.);
        float columns = pow(.5 + .5 * cos(p.x * 43. + sin(p.y * 8. - time) * .85), 10.);
        float haze = exp(-2.3 * radius) * (.64 + .36 * sin(p.x * 9. - p.y * 7. + time));
        float edge = smoothstep(.12, .43, abs(p.x)) * (1. - smoothstep(.65, 1., abs(p.x)));
        float ribbonY = .24 + .12 * sin(abs(p.x) * 7. - time) + .065 * sin(p.x * 19. + time);
        float ribbon = exp(-18. * abs(p.y - ribbonY));
        gl_FragColor = vec4(haze, edge * (waves * .083 + columns * .064 + ribbon * .12) * 3.5, 0., 1.);
      }
    `,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pattern);
  quad.frustumCulled = false;
  const patternScene = new THREE.Scene();
  patternScene.add(quad);
  const patternCamera = new THREE.Camera();
  const material = new THREE.ShaderMaterial({
    uniforms: { pattern: { value: target.texture }, energy: { value: 0 }, accent: { value: new THREE.Color(CYAN) } },
    vertexShader: surfaceVertex,
    fragmentShader: `
      uniform sampler2D pattern;
      uniform float energy;
      uniform vec3 accent;
      varying vec2 vUv;
      void main() {
        vec2 cell = abs(fract(vUv * vec2(275., 122.)) - .5);
        float pixels = 1. - .36 * smoothstep(.35, .49, max(cell.x, cell.y));
        vec2 light = texture2D(pattern, vUv).rg;
        vec3 color = vec3(.008, .012, .032) + accent * pixels * (light.r * .055 + light.g * (.55 + energy * .8) / 3.5);
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }
    `,
    toneMapped: false,
  });
  let lastTime: number | undefined;
  return {
    material,
    update(time: number, energy: number, accent: THREE.Color) {
      material.uniforms.accent.value.copy(accent);
      material.uniforms.energy.value = energy;
      if (time === lastTime || (lastTime !== undefined && time > lastTime && time - lastTime < .03)) return;
      pattern.uniforms.time.value = time;
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      try {
        renderer.render(patternScene, patternCamera);
        lastTime = time;
      } finally {
        renderer.setRenderTarget(previous);
      }
    },
    invalidate() { lastTime = undefined; },
    dispose() {
      target.dispose();
      quad.geometry.dispose();
      pattern.dispose();
    },
  };
}

function makeBeam(color: number, x: number, y: number, z: number, width: number) {
  const material = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, strength: { value: .3 } },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.);
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vView = -view.xyz;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: `
      uniform vec3 color;
      uniform float strength;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float across = pow(abs(dot(normalize(vNormal), normalize(vView))), 2.);
        float falloff = smoothstep(0., .38, vUv.y) * (.23 + .77 * vUv.y);
        gl_FragColor = vec4(color, across * falloff * strength);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.025, width, 1, 28, 1, true), material);
  const source = new THREE.Vector3(x, y, z);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(.052, 12, 8), new THREE.MeshBasicMaterial({ color }));
  lens.position.copy(source);
  return { beam, lens, source, material };
}

function audienceLights() {
  const count = 460;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  // A fixed layout keeps the crowd in place on re-entry.
  let seed = 81;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    positions[i * 3] = side * (1.5 + random() * 4.6);
    positions[i * 3 + 1] = -.14 + random() * .31;
    positions[i * 3 + 2] = -5 + random() * 7.5;
    phases[i] = random() * Math.PI * 2;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('phase', new THREE.BufferAttribute(phases, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, energy: { value: 0 }, pointScale: { value: 1 } },
    vertexShader: `
      attribute float phase;
      uniform float time;
      uniform float energy;
      uniform float pointScale;
      varying float glow;
      varying float tint;
      void main() {
        vec3 point = position;
        point.y += .065 * sin(time * 2. + phase);
        vec4 view = modelViewMatrix * vec4(point, 1.);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp(27. / -view.z, 2., 14.) * pointScale;
        glow = (.32 + .32 * sin(time * 2.5 + phase)) * (.67 + energy * .43) + .14;
        tint = .5 + .5 * sin(phase * 3.);
      }
    `,
    fragmentShader: `
      varying float glow;
      varying float tint;
      void main() {
        float r = length(gl_PointCoord - .5);
        vec3 color = mix(vec3(.15, .56, 1.), vec3(.88, .26, .64), tint);
        gl_FragColor = vec4(color, glow * (1. - smoothstep(.015, .5, r)));
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Points(geometry, material);
}

export function createConcertStage(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const group = new THREE.Group();

  const ledWall = createLedWall(renderer);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(15, 6), ledWall.material);
  wall.position.set(0, 2.15, -5.2);
  group.add(wall);

  const deck = createConcertDeck(surfaceVertex);
  const speakers = createConcertSpeakers(CYAN, MAGENTA);
  group.add(deck.group, speakers.group);

  const trussMaterial = new THREE.MeshBasicMaterial({ color: 0x10172e });
  const stripMaterial = new THREE.MeshBasicMaterial({ color: 0x599afb, toneMapped: false });
  const trussGeo = new THREE.BoxGeometry(.055, 4.9, .13);
  const stripGeo = new THREE.BoxGeometry(.15, .024, .025);
  const trusses = new THREE.InstancedMesh(trussGeo, trussMaterial, 4);
  const strips = new THREE.InstancedMesh(stripGeo, stripMaterial, 4 * 14);
  const matrix = new THREE.Matrix4();
  for (const [column, x] of [-3.65, -2.15, 2.15, 3.65].entries()) {
    trusses.setMatrixAt(column, matrix.makeTranslation(x, 2.18, -3.9));
    for (let row = 0; row < 14; row++) {
      strips.setMatrixAt(column * 14 + row, matrix.makeTranslation(x, .19 + row * .22, -3.823));
      strips.setColorAt(column * 14 + row, new THREE.Color(row % 5 === 0 ? AMBER : column % 2 === 0 ? CYAN : MAGENTA));
    }
  }
  stripMaterial.color.setHex(0xffffff);
  group.add(trusses, strips);

  const beams = [
    makeBeam(CYAN, -3.1, 2.32, -2.5, .42),
    makeBeam(MAGENTA, 3.1, 2.32, -2.5, .42),
    makeBeam(AMBER, -1.55, 2.39, -3.05, .33),
    makeBeam(CYAN, 1.55, 2.39, -3.05, .38),
    makeBeam(MAGENTA, -3.85, .24, -3.2, .48),
    makeBeam(CYAN, 3.85, .24, -3.2, .48),
  ];
  for (const { beam, lens } of beams) group.add(beam, lens);

  // Keep concert directional lights attached to scene and toggle intensity=0 when hidden
  // so NUM_DIR_LIGHTS stays constant and Three.js never triggers PBR shader recompilation.
  const cyanLight = new THREE.DirectionalLight(CYAN, 0);
  cyanLight.position.set(-2.3, 2.4, -1.3);
  const pinkLight = new THREE.DirectionalLight(MAGENTA, 0);
  pinkLight.position.set(2.6, 2.7, -1);
  const frontLight = new THREE.DirectionalLight(0xffeee6, 0);
  frontLight.position.set(0, 3, 3.9);
  scene.add(cyanLight, pinkLight, frontLight);

  const audience = audienceLights();
  group.add(audience);
  const axis = new THREE.Vector3();
  const target = new THREE.Vector3();
  const blue = new THREE.Color(CYAN);
  const violet = new THREE.Color(MAGENTA);
  const accent = new THREE.Color();

  return {
    setVisible(visible: boolean) {
      if (visible) {
        scene.add(group);
        frontLight.intensity = 0.85;
      } else {
        group.removeFromParent();
        cyanLight.intensity = 0;
        pinkLight.intensity = 0;
        frontLight.intensity = 0;
      }
    },
    restoreContext: ledWall.invalidate,
    resize(bufferHeight: number, camera: THREE.PerspectiveCamera) {
      audience.material.uniforms.pointScale.value = THREE.MathUtils.clamp(bufferHeight / 720, .65, 1.65);
      speakers.resize(camera);
    },
    update(audio: AudioAnalysisFrame, now: number, reducedMotion: boolean) {
      const time = now / 1000;
      const motionTime = reducedMotion ? 0 : time;
      const pulse = reducedMotion ? .18 : Math.exp(-audio.beatPhase * 4.5);
      const energy = THREE.MathUtils.clamp(audio.bass * .75 + audio.mid * .25, 0, 1);
      const mix = .38 + .28 * Math.sin(motionTime * .29);
      deck.update(accent.copy(blue).lerp(violet, mix), pulse);
      speakers.update(reducedMotion ? .22 : energy, audio.beatPhase, reducedMotion);
      ledWall.update(motionTime, energy, accent.copy(violet).lerp(blue, mix));
      audience.material.uniforms.time.value = motionTime;
      audience.material.uniforms.energy.value = energy;
      cyanLight.intensity = .78 + energy * .33;
      pinkLight.intensity = .65 + pulse * .3;

      for (const [index, { beam, material, source }] of beams.entries()) {
        const side = Math.sign(source.x);
        const sweep = Math.sin(motionTime * (.38 + index * .057) + index * .9);
        const uplight = index >= 4;
        target.set(-side * (.85 + sweep * 1.45), uplight ? 2.95 : .02, uplight ? -2.9 : -.36);
        axis.subVectors(source, target);
        beam.scale.y = axis.length();
        beam.position.copy(source).lerp(target, .5);
        beam.quaternion.setFromUnitVectors(UP, axis.normalize());
        material.uniforms.strength.value = .14 + pulse * .105 + energy * .12;
      }
    },
    dispose() {
      ledWall.dispose();
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      group.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
          geometries.add(object.geometry);
          for (const material of [object.material].flat()) materials.add(material);
        }
        if (object instanceof THREE.InstancedMesh) object.dispose();
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      cyanLight.removeFromParent();
      pinkLight.removeFromParent();
      frontLight.removeFromParent();
      group.removeFromParent();
    },
  };
}

export function createSilentConcertBeat(bpm = BASE_CHOREOGRAPHY_BPM) {
  const frame: AudioAnalysisFrame = {
    isPlaying: true, bass: 0, mid: 0, high: 0, rms: 0, bpm,
    isBeat: false, beatPhase: 0, energyLevel: 'mid', bins: [],
  };
  let beat = 0;
  return (dt: number) => {
    const next = beat + dt * frame.bpm / 60;
    frame.isBeat = Math.floor(next) !== Math.floor(beat);
    beat = next;
    frame.beatPhase = beat % 1;
    const pulse = Math.exp(-frame.beatPhase * 4.5);
    const chorus = Math.floor(beat / 16) % 2 === 1;
    frame.energyLevel = chorus ? 'high' : 'low';
    frame.bass = (chorus ? .58 : .25) + pulse * .25;
    frame.mid = chorus ? .52 : .25;
    frame.high = chorus ? .52 : .20;
    frame.rms = chorus ? .52 : .17;
    return frame;
  };
}
