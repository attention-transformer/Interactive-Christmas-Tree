import { particleField, snowfall, starTexture } from './particles.mjs';

const tau = Math.PI * 2;
const centerY = .13;
const starY = 3.18;

const pointVertex = `
  uniform float uMorph, uTime, uDpr, uSnow, uAngle;
  attribute vec3 aNebula, aColor;
  attribute float aSize, aPhase;
  varying vec3 vColor;
  varying float vGlow, vOpacity;
  void main() {
    float ca = cos(uAngle);
    float sa = sin(uAngle);
    mat2 turn = mat2(ca, -sa, sa, ca);
    vec2 tree = turn * position.xz;
    vec2 orbit = turn * aNebula.xz;
    vec3 target = vec3(orbit.x, aNebula.y + orbit.y * .60 - orbit.x * .22, orbit.y);
    target.y += sin(uTime * 1.2 + aPhase) * .10;
    vec3 p = mix(vec3(tree.x, position.y, tree.y), target, uMorph);
    if (uSnow > .5) {
      p = position;
      p.y = mod(position.y - uTime * (.23 + .24 * fract(aPhase)), 16.) - 8.;
      p.x += sin(uTime * .42 + aPhase) * .28;
    }
    vec4 view = modelViewMatrix * vec4(p, 1.);
    gl_Position = projectionMatrix * view;
    gl_PointSize = max(1., aSize * uDpr * 11.2 / -view.z);
    vec3 ice = mix(vec3(.33, .58, .99), vec3(.69, .85, 1.), fract(aPhase));
    vColor = mix(aColor, mix(aColor, ice, .73), uMorph * .72);
    vGlow = aSize > 5.5 ? 1. : 0.;
    vOpacity = (.79 + .21 * sin(aPhase * 5. + uTime * (1.25 + fract(aPhase))));
    if (uSnow > .5) vOpacity *= .38;
  }
`;
const pointFragment = `
  varying vec3 vColor;
  varying float vGlow, vOpacity;
  void main() {
    float distance = length(gl_PointCoord - .5);
    float disk = 1. - smoothstep(.18, .49, distance);
    float halo = (1. - smoothstep(.07, .5, distance)) * .31;
    float core = 1. - smoothstep(.11, .27, distance);
    float light = mix(disk, halo + core, vGlow);
    gl_FragColor = vec4(mix(vColor, vec3(1., .97, .83), core * vGlow * .48), light * vOpacity);
  }
`;

function webgl(THREE, host, field, flakes, starArt) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  try {
    renderer.setClearColor(0, 0);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, .1, 70);
    const uniforms = { uMorph: { value: 0 }, uTime: { value: 0 }, uDpr: { value: 1 }, uAngle: { value: 0 } };
    function points(formed, dispersed, colors, sizes, phases, isSnow) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(formed, 3));
      geometry.setAttribute('aNebula', new THREE.Float32BufferAttribute(dispersed, 3));
      geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
      geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
      geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
      const material = new THREE.ShaderMaterial({
        uniforms: { ...uniforms, uMorph: isSnow ? { value: 0 } : uniforms.uMorph, uSnow: { value: Number(isSnow) } },
        vertexShader: pointVertex,
        fragmentShader: pointFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const object = new THREE.Points(geometry, material);
      object.frustumCulled = false;
      return object;
    }
    const colors = field.colors.flatMap((value) => [1, 3, 5].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255));
    scene.add(points(field.tree, field.nebula, colors, field.sizes, field.phases, false));
    const snowPositions = flakes.flatMap((flake) => flake.slice(0, 3));
    const snowColors = flakes.flatMap(() => [.7, .81, .93]);
    const snow = points(snowPositions, snowPositions, snowColors, flakes.map((flake) => flake[3]), flakes.map((flake) => flake[4]), true);
    scene.add(snow);
    const starMap = new THREE.CanvasTexture(starArt);
    starMap.colorSpace = THREE.SRGBColorSpace;
    const starMaterial = new THREE.SpriteMaterial({ map: starMap, transparent: true, depthWrite: false });
    const star = new THREE.Sprite(starMaterial);
    star.position.set(0, starY, .02);
    star.renderOrder = 2;
    scene.add(star);
    const floor = new THREE.Group();
    const floorMaterials = [];
    for (const [radius, opacity] of [[2.62, .22], [3.35, .15], [4.28, .075], [5.65, .045]]) {
      const coordinates = Array.from({ length: 144 }, (_, i) => {
        const angle = i / 144 * tau;
        return new THREE.Vector3(radius * Math.cos(angle), -3.04, radius * Math.sin(angle));
      });
      const geometry = new THREE.BufferGeometry().setFromPoints(coordinates);
      const material = new THREE.LineBasicMaterial({ color: '#b58755', transparent: true, opacity, depthWrite: false });
      floor.add(new THREE.LineLoop(geometry, material));
      floorMaterials.push({ material, opacity });
    }
    scene.add(floor);
    host.replaceChildren(renderer.domElement);
    return {
      kind: 'webgl',
      canvas: renderer.domElement,
      resize(width, height) {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.65);
        const distance = distanceFor(width, height);
        uniforms.uDpr.value = dpr * Math.max(.77, Math.min(1, height / 590));
        renderer.setPixelRatio(dpr);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.position.set(0, .82, distance);
        camera.lookAt(0, centerY, 0);
        camera.updateProjectionMatrix();
      },
      draw(morph, time, angle) {
        uniforms.uMorph.value = morph;
        uniforms.uTime.value = time;
        uniforms.uAngle.value = angle;
        starMaterial.opacity = (1 - morph) ** 2;
        star.scale.setScalar(1.37 + .085 * Math.sin(time * 1.25));
        floorMaterials.forEach(({ material, opacity }) => { material.opacity = opacity * (1 - morph); });
        renderer.render(scene, camera);
      },
      dispose() {
        scene.traverse((object) => {
          object.geometry?.dispose();
          object.material?.dispose();
        });
        starMap.dispose();
        renderer.dispose();
      },
    };
  } catch (error) {
    renderer.dispose();
    throw error;
  }
}

function distanceFor(width, height) {
  return 11.05 * Math.max(1, .89 * height / width);
}

function canvas2d(host, field, flakes, starArt) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let width;
  let height;
  let focal;
  let distance;
  host.replaceChildren(canvas);
  return {
    kind: 'canvas',
    canvas,
    resize(w, h) {
      width = w;
      height = h;
      distance = distanceFor(w, h);
      focal = h / (2 * Math.tan(19 * Math.PI / 180));
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    },
    draw(morph, time, angle) {
      ctx.clearRect(0, 0, width, height);
      const sine = Math.sin(angle);
      const cosine = Math.cos(angle);
      ctx.globalCompositeOperation = 'source-over';
      if (morph < .99) {
        ctx.strokeStyle = '#b58755';
        [2.62, 3.35, 4.28].forEach((radius, index) => {
          ctx.globalAlpha = (.23 - index * .055) * (1 - morph);
          ctx.beginPath();
          for (let i = 0; i <= 72; i++) {
            const fraction = i / 72 * tau;
            const z = radius * Math.sin(fraction);
            const scale = focal / (distance - z);
            const x = width / 2 + radius * Math.cos(fraction) * scale;
            const y = height / 2 + (3.04 + centerY + z * .062) * scale;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        });
      }
      ctx.fillStyle = '#c3dbfa';
      for (const [x, baseY, z, size, phase] of flakes) {
        const y = ((baseY - time * (.23 + .16 * Math.sin(phase))) % 16 + 16) % 16 - 8;
        const scale = focal / (distance - z);
        const radius = Math.max(.45, size * .42);
        ctx.globalAlpha = .16 + .14 * Math.sin(time + phase) ** 2;
        ctx.beginPath();
        ctx.arc(width / 2 + (x + .28 * Math.sin(time * .4 + phase)) * scale, height / 2 - y * scale, radius, 0, tau);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < field.sizes.length; i++) {
        if (i % 2 && field.sizes[i] < 5) continue;
        const offset = i * 3;
        const x = blend(field.tree[offset], field.nebula[offset], morph);
        const z = blend(field.tree[offset + 2], field.nebula[offset + 2], morph);
        const depth = z * cosine - x * sine;
        const orbitX = field.nebula[offset] * cosine + field.nebula[offset + 2] * sine;
        const orbitZ = field.nebula[offset + 2] * cosine - field.nebula[offset] * sine;
        const nebulaY = field.nebula[offset + 1] + orbitZ * .60 - orbitX * .22 + Math.sin(time * 1.2 + field.phases[i]) * .10;
        const y = blend(field.tree[offset + 1], nebulaY, morph);
        const scale = focal / (distance - depth);
        const size = field.sizes[i] * (scale / 77);
        const px = width / 2 + (x * cosine + z * sine) * scale;
        const py = height / 2 - (y - centerY - depth * .062) * scale;
        ctx.fillStyle = morph > .67 && i % 3 === 0 ? '#78a5fb' : field.colors[i];
        ctx.globalAlpha = .52 + .26 * Math.sin(time * 1.5 + field.phases[i]) ** 2;
        if (size < 2.15) {
          ctx.fillRect(px, py, size, size);
        } else {
          ctx.beginPath();
          ctx.arc(px, py, size * .38, 0, tau);
          ctx.fill();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = (1 - morph) ** 2;
      const starSize = focal / distance * (1.37 + .085 * Math.sin(time * 1.25));
      ctx.drawImage(starArt, (width - starSize) / 2, (height - starSize) / 2 - (starY - centerY) * focal / distance, starSize, starSize);
      ctx.globalAlpha = 1;
    },
  };
}

function blend(start, end, amount) {
  return start + (end - start) * amount;
}

export function createScene(host) {
  const field = particleField();
  const flakes = snowfall();
  const starArt = starTexture();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const stage = host.closest('.stage');
  let surface = canvas2d(host, field, flakes, starArt);
  let morph = 0;
  let target = 0;
  let time = 0;
  let angle = .15;
  let frame = 0;
  let previous = 0;
  let drag = null;
  let width = 0;
  let height = 0;

  function requestDraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function draw(now) {
    frame = 0;
    const elapsed = Math.min((now - (previous || now)) / 1000, .05);
    previous = now;
    if (motion.matches) {
      morph = target;
      time = 0;
    } else {
      morph = blend(morph, target, 1 - Math.exp(-elapsed * 3.2));
      if (Math.abs(morph - target) < .001) morph = target;
      time += elapsed;
      if (!drag) angle += elapsed * blend(.087, .39, morph);
    }
    if (width && height) surface.draw(morph, time, angle);
    if (!motion.matches) requestDraw();
  }
  function resize() {
    width = host.clientWidth;
    height = host.clientHeight;
    if (width && height) surface.resize(width, height);
    requestDraw();
  }
  function useSurface(next) {
    surface.dispose?.();
    surface = next;
    stage.dataset.renderer = next.kind;
    resize();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  stage.dataset.renderer = surface.kind;
  const updateMotion = () => {
    stage.dataset.motion = motion.matches ? 'reduced' : 'full';
    requestDraw();
  };
  motion.addEventListener('change', updateMotion);
  updateMotion();
  host.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX };
    host.setPointerCapture(event.pointerId);
  });
  host.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    angle += (event.clientX - drag.x) * .012;
    drag.x = event.clientX;
    requestDraw();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    host.addEventListener(type, (event) => {
      if (drag?.id === event.pointerId) drag = null;
    });
  }

  import('/vendor/three/three.module.min.js').then((THREE) => {
    const next = webgl(THREE, host, field, flakes, starArt);
    next.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      useSurface(canvas2d(host, field, flakes, starArt));
    }, { once: true });
    useSurface(next);
  }).catch(() => { /* The canvas renderer is already active. */ });

  return {
    setMode(mode) {
      target = Number(mode === 'nebula');
      requestDraw();
    },
  };
}
