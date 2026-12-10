import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const FLOOR_HEIGHT = -.28;
const DECK_DEPTH = .81;
const SPEAKER_Z = -3.22;

export function createConcertDeck(surfaceVertex: string) {
  const group = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(32, 20), new THREE.MeshBasicMaterial({ color: 0x080b15 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, FLOOR_HEIGHT, -1);
  floor.updateMatrix();
  floor.matrixAutoUpdate = false;
  const surface = new THREE.ShaderMaterial({
    uniforms: { pulse: { value: 0 } },
    vertexShader: surfaceVertex,
    fragmentShader: `
      uniform float pulse;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2. - 1.;
        float radius = length(p);
        float span = smoothstep(-.85, .85, p.x);
        vec3 light = mix(vec3(.055, .42, .83), vec3(.51, .125, .68), span);
        vec2 panel = vUv * vec2(12., 8.);
        vec2 seam = abs(fract(panel + .5) - .5);
        vec2 width = max(fwidth(panel), vec2(.005));
        float tiles = min(smoothstep(0., width.x, seam.x), smoothstep(0., width.y, seam.y));
        float outline = 1. - smoothstep(.006, .019, abs(radius - .885));
        float rim = smoothstep(.62, 1., radius);
        vec3 color = vec3(.008, .012, .032);
        color += light * (.016 + .042 * rim) * (.57 + .43 * tiles);
        color += light * (.22 + pulse * .105) * outline;
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }
    `,
    toneMapped: false,
  });
  const fascia = new THREE.ShaderMaterial({
    vertexShader: surfaceVertex,
    fragmentShader: `
      varying vec2 vUv;
      void main() {
        float angle = vUv.x * 6.2832;
        float side = .5 + .5 * sin(angle);
        float fade = .22 + .78 * smoothstep(0., .85, vUv.y);
        vec3 tint = mix(vec3(.02, .19, .42), vec3(.24, .065, .36), side);
        vec3 color = vec3(.007, .01, .025) + tint * (.08 + .20 * fade);
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }
    `,
    toneMapped: false,
  });
  const deckGeo = new THREE.CylinderGeometry(1.82, 1.9, .21, 64);
  // Drop hidden bottom-cap group to eliminate an unseen draw call on every frame
  deckGeo.groups = deckGeo.groups.slice(0, 2);
  const deck = new THREE.Mesh(deckGeo, [fascia, surface]);
  deck.position.y = -.105;
  deck.scale.z = DECK_DEPTH;
  deck.updateMatrix();
  deck.matrixAutoUpdate = false;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.94, 2.01, .08, 64), fascia);
  base.position.y = FLOOR_HEIGHT + .042;
  base.scale.z = DECK_DEPTH;
  base.updateMatrix();
  base.matrixAutoUpdate = false;
  group.add(floor, deck, base);

  const rim = new THREE.MeshBasicMaterial({ color: 0x6e9fff, toneMapped: false });
  const rail = new THREE.Mesh(new THREE.TorusGeometry(1.818, .012, 4, 64), rim);
  rail.rotation.x = -Math.PI / 2;
  rail.scale.y = DECK_DEPTH;
  rail.position.y = -.008;
  rail.updateMatrix();
  rail.matrixAutoUpdate = false;
  group.add(rail);

  const segments = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const count = 56;
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(.136, .035, .025), segments, count);
  const matrix = new THREE.Matrix4();
  const light = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const angle = i * Math.PI * 2 / count;
    matrix.makeRotationY(angle);
    matrix.setPosition(Math.sin(angle) * 1.865, -.102, Math.cos(angle) * 1.865 * DECK_DEPTH);
    lamps.setMatrixAt(i, matrix);
    lamps.setColorAt(i, light.setHex(Math.sin(angle) < 0 ? 0x57c7ff : 0xb480ff));
  }
  lamps.matrixAutoUpdate = false;
  group.add(lamps);
  return {
    group,
    update(accent: THREE.Color, pulse: number) {
      surface.uniforms.pulse.value = pulse;
      rim.color.copy(accent).multiplyScalar(.69 + pulse * .19);
      segments.color.setScalar(.36 + pulse * .2);
    },
  };
}

export function createConcertSpeakers(cyan: number, magenta: number) {
  const group = new THREE.Group();
  const box = new RoundedBoxGeometry(1, 1, 1, 1, .08);
  // Speaker cabinets share one Phong material via instanceColor to consolidate 10 cabinet draws into 2
  const cabinetMat = new THREE.MeshPhongMaterial({ color: 0xffffff, specular: 0x52678a, shininess: 32 });
  const frame = new THREE.MeshPhongMaterial({ color: 0x3a4863, specular: 0x7085ad, shininess: 42 });
  const rubber = new THREE.MeshPhongMaterial({ color: 0x090d17, specular: 0x1a2236, shininess: 16 });
  const cone = new THREE.MeshPhongMaterial({ color: 0x26334b, specular: 0x516890, shininess: 32 });
  const outerRing = new THREE.TorusGeometry(.93, .067, 6, 28);
  const lightingRing = new THREE.TorusGeometry(.8, .023, 5, 28);
  const soundRing = new THREE.RingGeometry(.94, 1, 32);
  const cap = new THREE.SphereGeometry(1, 14, 10);
  const bowl = new THREE.LatheGeometry([
    new THREE.Vector2(.88, .12), new THREE.Vector2(.8, .133), new THREE.Vector2(.66, .075),
    new THREE.Vector2(.42, -.02), new THREE.Vector2(.22, -.07), new THREE.Vector2(0, -.09),
  ], 24);
  // The profile faces out of the cabinet, with the dust cap set back from the surround.
  bowl.rotateX(Math.PI / 2);
  const view = new THREE.Vector2();
  const matrix = new THREE.Matrix4();
  const drivers = [
    { radius: .294, height: .709, z: .36, amplitude: .36 },
    { radius: .218, height: 1.484, z: .302, amplitude: .19 },
    { radius: .172, height: 1.93, z: .302, amplitude: .06 },
  ];

  const housingColor = new THREE.Color(0x1c2438);
  const recessColor = new THREE.Color(0x101624);
  const frameColor = new THREE.Color(0x3a4863);
  const rubberColor = new THREE.Color(0x090d17);

  const towers = [-1, 1].map((side) => {
    const tower = new THREE.Group();
    group.add(tower);
    tower.position.set(side * 3.04, FLOOR_HEIGHT, SPEAKER_Z);
    tower.rotation.y = -side * .19;
    const color = new THREE.Color(side < 0 ? cyan : magenta);
    const indicator = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    const cabinetParts: Array<{ matrix: THREE.Matrix4; tint: THREE.Color }> = [];

    function panel(tint: THREE.Color, size: [number, number, number], y: number, z: number, x = 0) {
      cabinetParts.push({ matrix: new THREE.Matrix4().makeScale(...size).setPosition(x, y, z), tint });
    }

    panel(housingColor, [.99, .10, .78], .05, 0);
    panel(frameColor, [.83, .029, .62], .112, .006);
    panel(housingColor, [.81, 1.01, .59], .635, 0);
    panel(frameColor, [.736, .928, .04], .635, .293);
    panel(recessColor, [.673, .864, .037], .635, .314);
    panel(housingColor, [.69, 1.14, .52], 1.72, -.02);
    panel(frameColor, [.626, 1.059, .041], 1.72, .24);
    panel(recessColor, [.568, .998, .034], 1.72, .26);
    for (const x of [-.135, .135]) panel(rubberColor, [.183, .054, .019], .283, .341, x);

    const cabinet = new THREE.InstancedMesh(box, cabinetMat, cabinetParts.length);
    cabinetParts.forEach(({ matrix: m, tint }, i) => {
      cabinet.setMatrixAt(i, m);
      cabinet.setColorAt(i, tint);
    });
    cabinet.matrixAutoUpdate = false;
    tower.add(cabinet);

    const badge = new THREE.Mesh(box, indicator);
    badge.scale.set(.212, .024, .018);
    badge.position.set(0, 2.139, .282);
    badge.updateMatrix();
    badge.matrixAutoUpdate = false;
    tower.add(badge);

    const surrounds = new THREE.InstancedMesh(outerRing, frame, drivers.length);
    const lights = new THREE.InstancedMesh(lightingRing, indicator, drivers.length);
    const membranes = new THREE.InstancedMesh(bowl, cone, drivers.length);
    const domes = new THREE.InstancedMesh(cap, rubber, drivers.length);
    surrounds.matrixAutoUpdate = false;
    lights.matrixAutoUpdate = false;
    membranes.matrixAutoUpdate = false;
    domes.matrixAutoUpdate = false;
    for (const moving of [membranes, domes]) {
      moving.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      moving.frustumCulled = false;
    }
    drivers.forEach(({ radius, height, z }, i) => {
      matrix.makeScale(radius, radius, radius);
      surrounds.setMatrixAt(i, matrix.setPosition(0, height, z));
      lights.setMatrixAt(i, matrix.setPosition(0, height, z + .146 * radius));
    });
    tower.add(surrounds, lights, membranes, domes);

    const ripples = [0, .12].map((delay) => {
      const material = new THREE.MeshBasicMaterial({
        color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      });
      const ring = new THREE.Mesh(soundRing, material);
      ring.position.set(0, .709, .52);
      ring.visible = false;
      tower.add(ring);
      return { delay, ring, material };
    });
    return { tower, side, color, indicator, membranes, domes, ripples };
  });

  return {
    group,
    resize(camera: THREE.PerspectiveCamera) {
      camera.getViewSize(camera.position.z - SPEAKER_Z, view);
      const offset = THREE.MathUtils.clamp(view.x * .385, 1.47, 3.3);
      for (const { tower, side } of towers) tower.position.x = side * offset;
    },
    update(energy: number, phase: number, reducedMotion: boolean) {
      const strength = .44 + energy * .56;
      const rebound = reducedMotion ? 0 : Math.exp(-phase * 9.5) * Math.cos(phase * 18) * strength;
      for (const { tower, side, color, indicator, membranes, domes, ripples } of towers) {
        tower.rotation.z = side * rebound * .021;
        indicator.color.copy(color).multiplyScalar(.48 + strength * .26 + Math.max(0, rebound) * .22);
        drivers.forEach(({ radius, height, z, amplitude }, i) => {
          const depth = z + rebound * amplitude * radius;
          membranes.setMatrixAt(i, matrix.makeScale(radius, radius, radius).setPosition(0, height, depth));
          domes.setMatrixAt(i, matrix.makeScale(.34 * radius, .34 * radius, .12 * radius)
            .setPosition(0, height, depth - .052 * radius));
        });
        membranes.instanceMatrix.needsUpdate = true;
        domes.instanceMatrix.needsUpdate = true;
        for (const { delay, ring, material } of ripples) {
          const age = (phase - delay) / .62;
          ring.visible = !reducedMotion && age >= 0 && age < 1;
          if (ring.visible) {
            ring.scale.setScalar(.282 + age * .3);
            material.opacity = (.12 + strength * .28) * (1 - age) ** 2;
          }
        }
      }
    },
  };
}
