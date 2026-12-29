import * as THREE from 'https://unpkg.com/three@0.128.0/build/three.module.js';

// CapsuleGeometry is unavailable in r128 — build limbs from cylinder + sphere caps
function limbGeometry(radius, length, segments = 8) {
  const g = new THREE.CylinderGeometry(radius, radius, length, segments);
  g.translate(0, 0, 0);
  return g;
}

// ─── Procedural Textures ───────────────────────────────────────────────────

function makeCanvasTexture(drawFn, size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createGroundTexture(season) {
  if (season === 'winter') {
    return makeCanvasTexture((ctx, s) => {
      ctx.fillStyle = '#e8eef5';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 800; i++) {
        const g = 200 + Math.random() * 55;
        ctx.fillStyle = `rgb(${g},${g + 5},${g + 15})`;
        ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
      }
      for (let i = 0; i < 60; i++) {
        ctx.strokeStyle = `rgba(180,200,220,${0.15 + Math.random() * 0.2})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.random() * s, Math.random() * s);
        ctx.lineTo(Math.random() * s, Math.random() * s);
        ctx.stroke();
      }
    }, 512);
  }
  return makeCanvasTexture((ctx, s) => {
    ctx.fillStyle = '#2d5a27';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 1200; i++) {
      const hue = 80 + Math.random() * 40;
      ctx.fillStyle = `hsl(${hue},${45 + Math.random() * 25}%,${22 + Math.random() * 18}%)`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 3, 2 + Math.random() * 3);
    }
    for (let i = 0; i < 200; i++) {
      ctx.fillStyle = `rgba(90,60,30,${0.1 + Math.random() * 0.15})`;
      ctx.beginPath();
      ctx.arc(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }, 512);
}

function createStoneTexture() {
  return makeCanvasTexture((ctx, s) => {
    ctx.fillStyle = '#5a5a62';
    ctx.fillRect(0, 0, s, s);
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const x = col * (s / 8) + (row % 2) * (s / 16);
        const y = row * (s / 8);
        const shade = 70 + Math.random() * 40;
        ctx.fillStyle = `rgb(${shade},${shade - 5},${shade - 10})`;
        ctx.fillRect(x + 2, y + 2, s / 8 - 4, s / 8 - 4);
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.strokeRect(x + 2, y + 2, s / 8 - 4, s / 8 - 4);
      }
    }
  }, 256);
}

function createWoodTexture() {
  return makeCanvasTexture((ctx, s) => {
    ctx.fillStyle = '#6b4423';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 30; i++) {
      ctx.strokeStyle = `rgba(40,25,10,${0.2 + Math.random() * 0.3})`;
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.beginPath();
      const y = Math.random() * s;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(s * 0.3, y + 5, s * 0.7, y - 5, s, y);
      ctx.stroke();
    }
  }, 128);
}

// ─── Sky & Atmosphere ──────────────────────────────────────────────────────

export function createVisualEnvironment(scene, renderer) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputEncoding = THREE.sRGBEncoding;

  const env = {
    timeOfDay: 0.72,
    timeSpeed: 0.000018,
    season: 'summer',
    seasonTimer: 0,
    weather: 'clear',
    weatherTimer: 0,
    weatherIntensity: 0,
    skyMesh: null,
    sunMesh: null,
    moonMesh: null,
    moonGlow: null,
    stars: null,
    ambientLight: null,
    sunLight: null,
    moonLight: null,
    hemisphereLight: null,
    rainSystem: null,
    snowSystem: null,
    fireflies: null,
    groundMesh: null,
    groundMat: null,
    groundTex: null,
    fog: scene.fog
  };

  // Sky dome shader
  const skyGeo = new THREE.SphereGeometry(400, 32, 16);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      topColor: { value: new THREE.Color(0x0077ff) },
      bottomColor: { value: new THREE.Color(0x89cff0) },
      sunColor: { value: new THREE.Color(0xffdd88) },
      sunPos: { value: new THREE.Vector3(0, 1, 0) },
      nightMix: { value: 0 }
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPosition = wp.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      uniform vec3 sunColor;
      uniform vec3 sunPos;
      uniform float nightMix;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition).y;
        float t = max(pow(max(h, 0.0), 0.6), 0.0);
        vec3 daySky = mix(bottomColor, topColor, t);
        vec3 nightSky = mix(vec3(0.02,0.03,0.08), vec3(0.05,0.08,0.18), t);
        vec3 sky = mix(daySky, nightSky, nightMix);
        vec3 dir = normalize(vWorldPosition);
        float sunDot = max(dot(dir, normalize(sunPos)), 0.0);
        sky += sunColor * pow(sunDot, 128.0) * (1.0 - nightMix);
        sky += sunColor * pow(sunDot, 8.0) * 0.15 * (1.0 - nightMix);
        gl_FragColor = vec4(sky, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false
  });
  env.skyMesh = new THREE.Mesh(skyGeo, skyMat);
  scene.add(env.skyMesh);

  // Sun
  const sunGeo = new THREE.SphereGeometry(3.5, 16, 16);
  const sunMat = new THREE.MeshBasicMaterial({ color: 0xffee88 });
  env.sunMesh = new THREE.Mesh(sunGeo, sunMat);
  scene.add(env.sunMesh);

  // Moon with craters
  const moonGroup = new THREE.Group();
  const moonGeo = new THREE.SphereGeometry(2.8, 24, 24);
  const moonMat = new THREE.MeshStandardMaterial({ color: 0xdde4f0, roughness: 0.9, emissive: 0x334455, emissiveIntensity: 0.3 });
  const moon = new THREE.Mesh(moonGeo, moonMat);
  moonGroup.add(moon);
  for (let i = 0; i < 8; i++) {
    const crater = new THREE.Mesh(
      new THREE.CircleGeometry(0.2 + Math.random() * 0.5, 8),
      new THREE.MeshStandardMaterial({ color: 0xaabbcc, roughness: 1 })
    );
    const phi = Math.random() * Math.PI;
    const theta = Math.random() * Math.PI * 2;
    crater.position.set(
      Math.sin(phi) * Math.cos(theta) * 2.75,
      Math.cos(phi) * 2.75,
      Math.sin(phi) * Math.sin(theta) * 2.75
    );
    crater.lookAt(0, 0, 0);
    moonGroup.add(crater);
  }
  const glowGeo = new THREE.SphereGeometry(4.5, 16, 16);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xaaccff, transparent: true, opacity: 0.12 });
  env.moonGlow = new THREE.Mesh(glowGeo, glowMat);
  moonGroup.add(env.moonGlow);
  env.moonMesh = moonGroup;
  scene.add(env.moonMesh);

  // Stars
  const starCount = 1200;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const r = 350;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = Math.abs(r * Math.cos(phi));
    starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 1.2, transparent: true, opacity: 0 });
  env.stars = new THREE.Points(starGeo, starMat);
  scene.add(env.stars);

  // Lights
  env.ambientLight = new THREE.AmbientLight(0x404060, 0.35);
  scene.add(env.ambientLight);

  env.hemisphereLight = new THREE.HemisphereLight(0x87ceeb, 0x3d5c2e, 0.5);
  scene.add(env.hemisphereLight);

  env.sunLight = new THREE.DirectionalLight(0xfff4e0, 1.0);
  env.sunLight.position.set(30, 50, 20);
  env.sunLight.castShadow = true;
  env.sunLight.shadow.mapSize.set(2048, 2048);
  env.sunLight.shadow.camera.near = 0.5;
  env.sunLight.shadow.camera.far = 200;
  const sd = 50;
  env.sunLight.shadow.camera.left = -sd;
  env.sunLight.shadow.camera.right = sd;
  env.sunLight.shadow.camera.top = sd;
  env.sunLight.shadow.camera.bottom = -sd;
  env.sunLight.shadow.bias = -0.0005;
  scene.add(env.sunLight);

  env.moonLight = new THREE.DirectionalLight(0x8899cc, 0.35);
  env.moonLight.position.set(-25, 40, -15);
  env.moonLight.castShadow = false;
  scene.add(env.moonLight);

  // Weather particle systems
  env.rainSystem = createWeatherParticles('rain', 800);
  env.rainSystem.visible = false;
  scene.add(env.rainSystem);

  env.snowSystem = createWeatherParticles('snow', 600);
  env.snowSystem.visible = false;
  scene.add(env.snowSystem);

  env.fireflies = createFireflies(40);
  scene.add(env.fireflies);

  return env;
}

function createWeatherParticles(type, count) {
  const positions = new Float32Array(count * 3);
  const velocities = [];
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 90;
    positions[i * 3 + 1] = Math.random() * 35 + 2;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 55;
    velocities.push({
      x: type === 'snow' ? (Math.random() - 0.5) * 0.03 : 0,
      y: type === 'rain' ? -(0.4 + Math.random() * 0.3) : -(0.05 + Math.random() * 0.08),
      z: type === 'snow' ? (Math.random() - 0.5) * 0.03 : 0
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: type === 'rain' ? 0x99bbdd : 0xffffff,
    size: type === 'rain' ? 0.15 : 0.35,
    transparent: true,
    opacity: type === 'rain' ? 0.5 : 0.85,
    depthWrite: false
  });
  const points = new THREE.Points(geo, mat);
  points.userData.velocities = velocities;
  points.userData.type = type;
  return points;
}

function createFireflies(count) {
  const positions = new Float32Array(count * 3);
  const phases = [];
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 70;
    positions[i * 3 + 1] = 0.5 + Math.random() * 2.5;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 45;
    phases.push(Math.random() * Math.PI * 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({ color: 0xaaff44, size: 0.4, transparent: true, opacity: 0 });
  const pts = new THREE.Points(geo, mat);
  pts.userData.phases = phases;
  return pts;
}

export function updateVisualEnvironment(env, dt, gameState) {
  if (!env || gameState.paused) return;

  const scale = dt / 16.6 * (gameState.timeScale || 1);
  env.timeOfDay = (env.timeOfDay + env.timeSpeed * dt * (gameState.timeScale || 1)) % 1;

  // Season shifts every 3 waves
  const targetSeason = Math.floor((gameState.wave - 1) / 3) % 2 === 0 ? 'summer' : 'winter';
  if (targetSeason !== env.season) {
    env.season = targetSeason;
    applySeasonToGround(env);
    if (env.propsGroup) updatePropsForSeason(env.propsGroup, env.season);
  }

  // Weather cycling
  env.weatherTimer += dt * (gameState.timeScale || 1);
  if (env.weatherTimer > 25000) {
    env.weatherTimer = 0;
    const options = env.season === 'winter'
      ? ['clear', 'snow', 'snow', 'clear']
      : ['clear', 'rain', 'clear', 'clear'];
    env.weather = options[Math.floor(Math.random() * options.length)];
    env.weatherIntensity = env.weather === 'clear' ? 0 : 0.6 + Math.random() * 0.4;
  }

  const t = env.timeOfDay;
  const sunAngle = (t - 0.25) * Math.PI * 2;
  const sunY = Math.sin(sunAngle);
  const sunX = Math.cos(sunAngle) * 0.8;
  const isNight = sunY < -0.05;
  const nightMix = THREE.MathUtils.smoothstep(-0.15, 0.1, -sunY);

  // Celestial positions
  const sunDist = 180;
  env.sunMesh.position.set(sunX * sunDist, sunY * sunDist, 40);
  env.sunMesh.visible = sunY > -0.1;

  const moonAngle = sunAngle + Math.PI;
  env.moonMesh.position.set(Math.cos(moonAngle) * 0.8 * sunDist, Math.sin(moonAngle) * sunDist, -30);
  env.moonMesh.visible = sunY < 0.2;

  // Sky colors by time & season
  const sky = env.skyMesh.material.uniforms;
  
  if (gameState.world === 2) {
    // World 2: Cyber purple dimension overrides
    sky.topColor.value.setHex(0x120321);
    sky.bottomColor.value.setHex(0x310552);
    sky.nightMix.value = 1.0;
    env.stars.material.opacity = 0.95;
    
    env.sunLight.intensity = 0.08;
    env.sunLight.color.setHex(0xff00ff); // magenta glow
    
    env.moonLight.intensity = 0.95;
    env.moonLight.color.setHex(0xbc13fe); // bright neon purple moon light
    env.moonLight.position.copy(env.moonMesh.position).normalize().multiplyScalar(50);
    
    env.ambientLight.intensity = 0.45;
    env.ambientLight.color.setHex(0x280540);
    
    env.hemisphereLight.intensity = 0.55;
    env.hemisphereLight.color.setHex(0xff00b0); // hot pink hemisphere glow
    env.hemisphereLight.groundColor.setHex(0x140224);
    
    if (env.fog) {
      env.fog.color.setHex(0x130221); // deep void purple fog
      env.fog.density = 0.015;
    }
  } else {
    // Standard World 1 lighting and atmospheric logic
    if (env.season === 'winter') {
      sky.topColor.value.setHSL(0.58, 0.35, isNight ? 0.08 : 0.45 + sunY * 0.2);
      sky.bottomColor.value.setHSL(0.58, 0.2, isNight ? 0.05 : 0.65 + sunY * 0.15);
    } else {
      sky.topColor.value.setHSL(0.58, 0.7, isNight ? 0.06 : 0.35 + sunY * 0.25);
      sky.bottomColor.value.setHSL(0.1, 0.6, isNight ? 0.04 : 0.55 + sunY * 0.2);
    }
    sky.nightMix.value = nightMix;
    sky.sunPos.value.copy(env.sunMesh.position).normalize();

    // Stars
    env.stars.material.opacity = nightMix * 0.9;

    // Lighting
    const sunIntensity = Math.max(0, sunY) * (env.season === 'winter' ? 0.85 : 1.1);
    env.sunLight.intensity = sunIntensity;
    env.sunLight.position.copy(env.sunMesh.position).normalize().multiplyScalar(60);
    env.sunLight.color.setHSL(0.12, 0.3, 0.5 + sunY * 0.3);

    env.moonLight.intensity = nightMix * 0.45;
    env.moonLight.position.copy(env.moonMesh.position).normalize().multiplyScalar(50);
    env.moonLight.color.setHex(0x8899cc); // default moon color

    env.ambientLight.intensity = 0.15 + (1 - nightMix) * 0.25;
    env.ambientLight.color.setHex(0x404060);
    
    env.hemisphereLight.intensity = 0.25 + (1 - nightMix) * 0.35;
    if (env.season === 'winter') {
      env.hemisphereLight.color.setHex(0xb8d4f0);
      env.hemisphereLight.groundColor.setHex(0xe8eef5);
    } else {
      env.hemisphereLight.color.setHex(0x87ceeb);
      env.hemisphereLight.groundColor.setHex(0x3d6b2e);
    }

    // Fog
    const fogColor = new THREE.Color();
    if (isNight) fogColor.setHSL(0.62, 0.4, 0.08 + nightMix * 0.05);
    else fogColor.setHSL(env.season === 'winter' ? 0.58 : 0.55, 0.3, 0.55 + sunY * 0.15);
    if (env.fog) env.fog.color.copy(fogColor);
    env.fog.density = (env.season === 'winter' ? 0.012 : 0.008) + env.weatherIntensity * 0.006 + nightMix * 0.004;
  }

  // Weather particles
  updateWeatherParticles(env.rainSystem, scale, env.weather === 'rain', env.weatherIntensity);
  updateWeatherParticles(env.snowSystem, scale, env.season === 'winter' && env.weather === 'snow', env.weatherIntensity);

  // Fireflies at summer dusk
  const duskFactor = env.season === 'summer' ? (1 - Math.abs(t - 0.75) * 8) : 0;
  env.fireflies.material.opacity = Math.max(0, duskFactor) * (1 - nightMix * 0.3);
  const ffPos = env.fireflies.geometry.attributes.position;
  const phases = env.fireflies.userData.phases;
  for (let i = 0; i < phases.length; i++) {
    phases[i] += 0.02 * scale;
    ffPos.array[i * 3 + 1] = 0.8 + Math.sin(phases[i]) * 0.5 + Math.sin(phases[i] * 2.3) * 0.3;
  }
  ffPos.needsUpdate = true;

  return { isNight, nightMix, season: env.season, weather: env.weather, timeLabel: getTimeLabel(t) };
}

function getTimeLabel(t) {
  if (t < 0.2 || t > 0.85) return 'Night';
  if (t < 0.3) return 'Dawn';
  if (t < 0.65) return 'Day';
  if (t < 0.78) return 'Dusk';
  return 'Night';
}

function updateWeatherParticles(system, scale, active, intensity) {
  system.visible = active && intensity > 0.1;
  if (!system.visible) return;
  const pos = system.geometry.attributes.position;
  const vels = system.userData.velocities;
  for (let i = 0; i < vels.length; i++) {
    pos.array[i * 3] += vels[i].x * scale * intensity;
    pos.array[i * 3 + 1] += vels[i].y * scale * intensity;
    pos.array[i * 3 + 2] += vels[i].z * scale * intensity;
    if (pos.array[i * 3 + 1] < 0) {
      pos.array[i * 3] = (Math.random() - 0.5) * 90;
      pos.array[i * 3 + 1] = 30 + Math.random() * 8;
      pos.array[i * 3 + 2] = (Math.random() - 0.5) * 55;
    }
  }
  pos.needsUpdate = true;
}

export function applySeasonToGround(env) {
  if (!env.groundMat) return;
  if (env.groundTex) env.groundTex.dispose();
  env.groundTex = createGroundTexture(env.season);
  env.groundTex.repeat.set(12, 12);
  env.groundMat.map = env.groundTex;
  env.groundMat.color.setHex(env.season === 'winter' ? 0xf0f4f8 : 0xffffff);
  env.groundMat.roughness = env.season === 'winter' ? 0.95 : 0.85;
  env.groundMat.needsUpdate = true;
}

export function createEnhancedFloor(scene, env) {
  const tex = createGroundTexture('summer');
  tex.repeat.set(12, 12);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.85,
    metalness: 0.02
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(100, 100, 32, 32), mat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  env.groundMesh = floor;
  env.groundMat = mat;
  env.groundTex = tex;
  return floor;
}

// ─── Environment Props ─────────────────────────────────────────────────────

export function scatterEnvironmentProps(scene, season, shops = [], castleX = 35, castleZ = 0) {
  const props = new THREE.Group();
  props.name = 'envProps';

  const treePositions = [
    [-42, 0, -20], [-38, 0, 18], [42, 0, -18], [44, 0, 22],
    [-20, 0, -25], [25, 0, 25], [-5, 0, -22], [28, 0, -12],
    [-44, 0, 5], [20, 0, -24]
  ];

  treePositions.forEach(([x, , z]) => {
    props.add(createTree(x, z, season));
  });

  // Rocks
  for (let i = 0; i < 15; i++) {
    const rx = (Math.random() - 0.5) * 80;
    const rz = (Math.random() - 0.5) * 48;
    
    // Avoid castle keep area
    const distToCastle = Math.sqrt((rx - castleX) ** 2 + (rz - castleZ) ** 2);
    if (distToCastle < 10) continue;
    
    // Avoid dynamic shop zones
    let tooCloseToShop = false;
    for (const shop of shops) {
      const dist = Math.sqrt((rx - shop.x) ** 2 + (rz - shop.z) ** 2);
      if (dist < 6) {
        tooCloseToShop = true;
        break;
      }
    }
    if (tooCloseToShop) continue;

    props.add(createRock(rx, rz));
  }

  // Path stones leading from the west wall (X = -40) straight east to the castle gate (X = 30)
  for (let i = 0; i < 56; i++) {
    const xPos = -40 + i * 1.25;
    props.add(createPathStone(xPos, 0.02, (Math.random() - 0.5) * 1.8));
  }

  // Small orange lanterns spread across the map so players can see well at night
  // Optimization: Only 4 central lanterns carry real-time PointLights (ZERO shadow cubemaps!),
  // while ALL 12 lanterns glow brightly via emissive glass + additive halo spheres for silky 60-120 FPS!
  const lanternPositions = [
    [-40, -14], [-40, 14],
    [-24, -18], [-24, 18],
    [-12, -8],  [-12, 8],
    [6, -6],    [6, 6],
    [-20, -25], [20, 25],
    [26, -8],   [26, 8]
  ];
  lanternPositions.forEach(([x, z], idx) => {
    const addPointLight = (idx === 4 || idx === 5 || idx === 10 || idx === 11);
    props.add(createLantern(x, z, addPointLight));
  });

  scene.add(props);
  return props;
}

function updatePropsForSeason(props, season) {
  props.traverse(child => {
    if (!child.isMesh || !child.geometry || child.geometry.type !== 'ConeGeometry') return;
    if (season === 'winter') {
      child.material.color.setHex(0xe8eef5);
    } else {
      child.material.color.setHex(0x2d6b2e + Math.floor(Math.random() * 0x001010));
    }
  });
}

export function registerEnvProps(env, props) {
  env.propsGroup = props;
}

function createTree(x, z, season) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  const scale = 0.8 + Math.random() * 0.6;
  group.scale.setScalar(scale);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3020, roughness: 0.95 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 2.5, 8), trunkMat);
  trunk.position.y = 1.25;
  trunk.castShadow = true;
  group.add(trunk);

  if (season === 'winter') {
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xe8eef5, roughness: 0.9 });
    const foliage = new THREE.Mesh(new THREE.ConeGeometry(1.8, 4.5, 8), snowMat);
    foliage.position.y = 4;
    foliage.castShadow = true;
    group.add(foliage);
    const snowCap = new THREE.Mesh(new THREE.SphereGeometry(1.9, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), snowMat);
    snowCap.position.y = 5.5;
    group.add(snowCap);
  } else {
    const leafColors = [0x2d6b2e, 0x3d8b3e, 0x256325];
    const foliage = new THREE.Mesh(
      new THREE.ConeGeometry(1.6, 3.5, 8),
      new THREE.MeshStandardMaterial({ color: leafColors[Math.floor(Math.random() * 3)], roughness: 0.85 })
    );
    foliage.position.y = 3.8;
    foliage.castShadow = true;
    group.add(foliage);
    const foliage2 = foliage.clone();
    foliage2.scale.set(0.75, 0.8, 0.75);
    foliage2.position.y = 5.2;
    group.add(foliage2);
  }
  return group;
}

function createRock(x, z) {
  const geo = new THREE.DodecahedronGeometry(0.3 + Math.random() * 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x6a6a72, roughness: 0.95, flatShading: true });
  const rock = new THREE.Mesh(geo, mat);
  rock.position.set(x, 0.2, z);
  rock.rotation.set(Math.random(), Math.random(), Math.random());
  rock.castShadow = true;
  rock.receiveShadow = true;
  return rock;
}

const SHARED_LANTERN_MATS = {
  post: new THREE.MeshStandardMaterial({ color: 0x4a3020, roughness: 0.9 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x1f1a17, roughness: 0.5, metalness: 0.8 }),
  glow: new THREE.MeshStandardMaterial({
    color: 0xff8811,
    emissive: 0xff5500,
    emissiveIntensity: 2.5,
    roughness: 0.2
  }),
  halo: new THREE.MeshBasicMaterial({
    color: 0xff8822,
    transparent: true,
    opacity: 0.22,
    depthWrite: false
  })
};

const SHARED_LANTERN_GEOS = {
  post: new THREE.CylinderGeometry(0.06, 0.08, 2.2, 8),
  arm: new THREE.BoxGeometry(0.4, 0.06, 0.06),
  cap: new THREE.ConeGeometry(0.18, 0.08, 8),
  glass: new THREE.CylinderGeometry(0.08, 0.1, 0.22, 8),
  halo: new THREE.SphereGeometry(0.55, 10, 8)
};

export function createLantern(x, z, addPointLight = false) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.name = 'lantern';

  const post = new THREE.Mesh(SHARED_LANTERN_GEOS.post, SHARED_LANTERN_MATS.post);
  post.position.y = 1.1;
  post.castShadow = true;
  group.add(post);

  const arm = new THREE.Mesh(SHARED_LANTERN_GEOS.arm, SHARED_LANTERN_MATS.post);
  arm.position.set(0.15, 2.05, 0);
  group.add(arm);

  const cap = new THREE.Mesh(SHARED_LANTERN_GEOS.cap, SHARED_LANTERN_MATS.metal);
  cap.position.set(0.3, 1.95, 0);
  group.add(cap);

  const glass = new THREE.Mesh(SHARED_LANTERN_GEOS.glass, SHARED_LANTERN_MATS.glow);
  glass.position.set(0.3, 1.8, 0);
  group.add(glass);

  const halo = new THREE.Mesh(SHARED_LANTERN_GEOS.halo, SHARED_LANTERN_MATS.halo);
  halo.position.set(0.3, 1.8, 0);
  group.add(halo);

  if (addPointLight) {
    const light = new THREE.PointLight(0xff8822, 1.6, 22);
    light.position.set(0.3, 1.9, 0);
    light.castShadow = false; // CRITICAL: Never render 6-face point-light shadow cubemaps!
    group.add(light);
  }

  return group;
}

function createPathStone(x, y, z) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 0.08, 0.6),
    new THREE.MeshStandardMaterial({ color: 0x7a7a82, roughness: 0.9 })
  );
  mesh.position.set(x, y, z);
  mesh.rotation.y = Math.random() * 0.3;
  mesh.receiveShadow = true;
  return mesh;
}

// ─── Walls & Castle ────────────────────────────────────────────────────────

export function createEnhancedBoundaries(scene) {
  const stoneTex = createStoneTexture();
  stoneTex.repeat.set(4, 1);
  const wallMat = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.85, color: 0x888890 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x6a6a70, roughness: 0.9 });

  const walls = new THREE.Group();
  const configs = [
    { geo: [100, 4, 1.5], pos: [0, 2, -28] },
    { geo: [100, 4, 1.5], pos: [0, 2, 28] },
    { geo: [1.5, 4, 60], pos: [48, 2, 0] },
    { geo: [1.5, 4, 60], pos: [-48, 2, 0] }
  ];
  configs.forEach(({ geo, pos }) => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(...geo), wallMat);
    wall.position.set(...pos);
    wall.castShadow = true;
    wall.receiveShadow = true;
    walls.add(wall);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(geo[0], 0.3, geo[2]), capMat);
    cap.position.set(pos[0], pos[1] + 2.1, pos[2]);
    walls.add(cap);
  });

  // Battlements
  for (let i = -46; i <= 46; i += 4) {
    [-28, 28].forEach(z => {
      const merlon = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.8, 1.5), capMat);
      merlon.position.set(i, 4.4, z);
      merlon.castShadow = true;
      walls.add(merlon);
    });
  }
  scene.add(walls);
}

export function createEnhancedCastle(CASTLE_X, CASTLE_Z, CASTLE_RADIUS) {
  const castleGroup = new THREE.Group();
  castleGroup.position.set(CASTLE_X, 0, CASTLE_Z);

  const stoneTex = createStoneTexture();
  stoneTex.repeat.set(3, 2);
  const stoneMat = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.9, color: 0x9e9e9e, metalness: 0.05 });
  const darkStone = new THREE.MeshStandardMaterial({ color: 0x757575, roughness: 0.92 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x616161, roughness: 0.88 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 0.85 });

  // Main keep - octagonal tower
  const keep = new THREE.Mesh(new THREE.CylinderGeometry(CASTLE_RADIUS - 0.3, CASTLE_RADIUS + 0.8, 14, 12), stoneMat);
  keep.position.y = 7;
  keep.castShadow = true;
  keep.receiveShadow = true;
  castleGroup.add(keep);

  // Conical roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(CASTLE_RADIUS + 1.2, 5, 12), roofMat);
  roof.position.y = 16.5;
  roof.castShadow = true;
  castleGroup.add(roof);

  // Corner towers
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const tx = Math.cos(angle) * (CASTLE_RADIUS - 1);
    const tz = Math.sin(angle) * (CASTLE_RADIUS - 1);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.4, 10, 8), stoneMat);
    tower.position.set(tx, 5, tz);
    tower.castShadow = true;
    castleGroup.add(tower);
    const tRoof = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.5, 8), roofMat);
    tRoof.position.set(tx, 11.2, tz);
    castleGroup.add(tRoof);
  }

  // Crenellations
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    const block = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), darkStone);
    block.position.set(Math.cos(angle) * (CASTLE_RADIUS - 0.2), 14.2, Math.sin(angle) * (CASTLE_RADIUS - 0.2));
    block.castShadow = true;
    castleGroup.add(block);
  }

  // Dark window slits
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.95 });
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.0, 0.5), windowMat);
    win.position.set(Math.cos(angle) * CASTLE_RADIUS, 5 + (i % 3) * 2.5, Math.sin(angle) * CASTLE_RADIUS);
    win.rotation.y = -angle;
    castleGroup.add(win);
  }

  // Grey stone base platform
  const platform = new THREE.Mesh(new THREE.CylinderGeometry(CASTLE_RADIUS + 2.5, CASTLE_RADIUS + 3, 0.6, 16), trimMat);
  platform.position.y = 0.3;
  platform.receiveShadow = true;
  castleGroup.add(platform);

  // Gate (placed on the West side, x = -CASTLE_RADIUS)
  const gate = new THREE.Mesh(new THREE.BoxGeometry(2.5, 3.5, 0.5), darkStone);
  gate.position.set(-CASTLE_RADIUS, 1.75, 0);
  castleGroup.add(gate);

  // Flagpole on top of keep roof (sitting on top of the roof at Y = 19.0)
  const flagPoleGeo = new THREE.CylinderGeometry(0.06, 0.06, 5, 8);
  const flagPoleMat = new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.8, roughness: 0.2 });
  const flagPole = new THREE.Mesh(flagPoleGeo, flagPoleMat);
  flagPole.position.set(0, 21.5, 0);
  flagPole.castShadow = true;
  castleGroup.add(flagPole);

  // Flag fabric plane mesh (2.2 wide, 1.2 high)
  const flagGeo = new THREE.PlaneGeometry(2.2, 1.2);
  // Shift plane geometry so that the left edge aligns with local X=0 (making the flag pivot/wave at the pole)
  flagGeo.translate(1.1, 0, 0);

  const flagMat = new THREE.MeshStandardMaterial({
    roughness: 0.6,
    metalness: 0.1,
    side: THREE.DoubleSide
  });

  // Render initial "HERO" flag texture
  const initCanvas = drawFlagCanvas("HERO");
  const initTex = new THREE.CanvasTexture(initCanvas);
  flagMat.map = initTex;

  const flagMesh = new THREE.Mesh(flagGeo, flagMat);
  flagMesh.position.set(0, 22.0, 0);
  flagMesh.castShadow = true;
  castleGroup.add(flagMesh);

  // Forcefield dome
  const shieldGeo = new THREE.SphereGeometry(CASTLE_RADIUS + 2.5, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2);
  const shieldMat = new THREE.MeshBasicMaterial({
    color: 0x44ddff,
    transparent: true,
    opacity: 0.08,
    side: THREE.DoubleSide
  });
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  castleGroup.add(shieldMesh);

  const shieldWire = new THREE.Mesh(shieldGeo, new THREE.MeshBasicMaterial({
    color: 0x00f2fe, wireframe: true, transparent: true, opacity: 0.12
  }));
  shieldWire.scale.set(1.002, 1.002, 1.002);
  castleGroup.add(shieldWire);

  return { group: castleGroup, shieldMesh, shieldWire, flagMat, flagMesh };
}

// ─── Player Character ──────────────────────────────────────────────────────

export function createDetailedPlayer() {
  const group = new THREE.Group();
  group.userData.weaponMount = new THREE.Group();
  group.userData.weaponMount.position.set(0.35, 0.15, 0.25);
  group.userData.legs = { left: null, right: null };
  group.userData.walkPhase = 0;

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd4a574, roughness: 0.75 });
  const suitMat = new THREE.MeshStandardMaterial({ color: 0x2a3a4a, roughness: 0.65, metalness: 0.1 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x3d5a3a, roughness: 0.7 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0x3a4a3a, roughness: 0.5, metalness: 0.3 });

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.85, 0.4), suitMat);
  torso.position.y = 0.55;
  torso.castShadow = true;
  torso.name = 'playerTorso';
  group.add(torso);

  // Vest
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.7, 0.42), vestMat);
  vest.position.y = 0.58;
  vest.name = 'playerVest';
  group.add(vest);

  // Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 12), skinMat);
  head.position.y = 1.15;
  head.castShadow = true;
  head.name = 'playerHead';
  group.add(head);

  // Helmet
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), helmetMat);
  helmet.position.y = 1.2;
  helmet.castShadow = true;
  helmet.name = 'playerHelmet';
  group.add(helmet);

  // Visor
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.12, 0.15),
    new THREE.MeshStandardMaterial({ color: 0x1a3a4a, roughness: 0.2, metalness: 0.6, emissive: 0x004455, emissiveIntensity: 0.3 })
  );
  visor.position.set(0, 1.12, 0.22);
  visor.name = 'playerVisor';
  group.add(visor);

  // Arms
  const armGeo = limbGeometry(0.1, 0.45);
  const leftArm = new THREE.Mesh(armGeo, suitMat);
  leftArm.position.set(-0.45, 0.55, 0);
  leftArm.castShadow = true;
  group.add(leftArm);

  const rightArm = new THREE.Mesh(armGeo, suitMat);
  rightArm.position.set(0.45, 0.55, 0.1);
  rightArm.rotation.x = -0.4;
  rightArm.castShadow = true;
  group.add(rightArm);
  rightArm.add(group.userData.weaponMount);

  // Legs
  const legGeo = limbGeometry(0.12, 0.5);
  const leftLeg = new THREE.Mesh(legGeo, bootMat);
  leftLeg.position.set(-0.18, 0.05, 0);
  leftLeg.castShadow = true;
  group.add(leftLeg);
  group.userData.legs.left = leftLeg;

  const rightLeg = new THREE.Mesh(legGeo, bootMat);
  rightLeg.position.set(0.18, 0.05, 0);
  rightLeg.castShadow = true;
  group.add(rightLeg);
  group.userData.legs.right = rightLeg;

  swapPlayerWeapon(group, 'pistol');
  return group;
}

export function swapPlayerWeapon(player, weaponKey) {
  const mount = player.userData.weaponMount;
  while (mount.children.length) mount.remove(mount.children[0]);

  const weapon = buildWeaponModel(weaponKey);
  mount.add(weapon);
  player.userData.currentWeaponKey = weaponKey;
  player.userData.barrelTip = weapon.userData.barrelTip || new THREE.Vector3(0, 0, 0.8);
}

function buildWeaponModel(type) {
  const group = new THREE.Group();
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.3, metalness: 0.9 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.2, metalness: 0.95 });

  if (type === 'pistol') {
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.12), new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.8 }));
    grip.position.set(0, -0.05, -0.05);
    group.add(grip);
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.35), metalMat);
    slide.position.set(0, 0.02, 0.1);
    group.add(slide);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.15, 8), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.04, 0.32);
    group.add(barrel);
    group.userData.barrelTip = new THREE.Vector3(0, 0.04, 0.42);
  } else if (type === 'smg') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.55), metalMat);
    group.add(body);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.1), darkMetal);
    mag.position.set(0, -0.12, -0.05);
    group.add(mag);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.25, 8), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, 0.42);
    group.add(barrel);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.2), new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.8 }));
    stock.position.set(0, 0, -0.35);
    group.add(stock);
    group.userData.barrelTip = new THREE.Vector3(0, 0.03, 0.58);
  } else if (type === 'rifle') {
    // Main receiver
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.65), darkMetal);
    group.add(body);
    
    // Barrel
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 8), metalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, 0.55);
    group.add(barrel);
    
    // Handguard
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.35), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8 }));
    handguard.position.set(0, 0.01, 0.25);
    group.add(handguard);

    // Curved banana magazine
    const magGroup = new THREE.Group();
    magGroup.position.set(0, -0.12, 0.05);
    const magUpper = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.12), darkMetal);
    magUpper.rotation.x = 0.25;
    magGroup.add(magUpper);
    const magLower = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.12), darkMetal);
    magLower.position.set(0, -0.12, 0.03);
    magLower.rotation.x = 0.5;
    magGroup.add(magLower);
    group.add(magGroup);
    
    // Tactical Stock
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.3), new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.85 }));
    stock.position.set(0, -0.02, -0.4);
    stock.rotation.x = 0.05;
    group.add(stock);
    
    // Red-dot scope
    const scopeBody = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.18, 8), metalMat);
    scopeBody.rotation.x = Math.PI / 2;
    scopeBody.position.set(0, 0.12, 0);
    group.add(scopeBody);
    const scopeMount = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.08), darkMetal);
    scopeMount.position.set(0, 0.08, 0);
    group.add(scopeMount);
    const scopeLens = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), new THREE.MeshBasicMaterial({ color: 0x00ffcc, transparent: true, opacity: 0.7 }));
    scopeLens.position.set(0, 0.12, 0.09);
    group.add(scopeLens);
    
    group.userData.barrelTip = new THREE.Vector3(0, 0.03, 0.8);
  } else if (type === 'shotgun') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.35), new THREE.MeshStandardMaterial({ color: 0x5a3a20, roughness: 0.85 }));
    stock.position.set(0, 0, -0.2);
    group.add(stock);
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.4), metalMat);
    group.add(receiver);
    const barrels = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.7, 8), darkMetal);
    barrels.rotation.x = Math.PI / 2;
    barrels.position.set(0, 0.05, 0.45);
    group.add(barrels);
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.15), woodMat());
    pump.position.set(0, -0.02, 0.15);
    group.add(pump);
    group.userData.barrelTip = new THREE.Vector3(0, 0.05, 0.85);
  } else if (type === 'plasma') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.7), metalMat);
    group.add(body);
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.02, 6, 12), new THREE.MeshStandardMaterial({ color: 0x00f2fe, emissive: 0x00aacc, emissiveIntensity: 0.6 }));
    coil.position.set(0, 0.05, 0.35);
    coil.rotation.y = Math.PI / 2;
    group.add(coil);
    const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.2, 8), new THREE.MeshStandardMaterial({ color: 0x00f2fe, emissive: 0x00f2fe, emissiveIntensity: 0.8 }));
    emitter.rotation.x = Math.PI / 2;
    emitter.position.set(0, 0.05, 0.5);
    group.add(emitter);
    group.userData.barrelTip = new THREE.Vector3(0, 0.05, 0.65);
  } else if (type === 'rpg') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 10), new THREE.MeshStandardMaterial({ color: 0x3a5a3a, roughness: 0.6, metalness: 0.4 }));
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.05, 0.2);
    group.add(tube);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.15), metalMat);
    sight.position.set(0, 0.15, 0);
    group.add(sight);
    const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.25, 8), new THREE.MeshStandardMaterial({ color: 0x8b2020, roughness: 0.5 }));
    warhead.rotation.x = -Math.PI / 2;
    warhead.position.set(0, 0.05, 0.65);
    group.add(warhead);
    group.userData.barrelTip = new THREE.Vector3(0, 0.05, 0.8);
  } else if (type === 'laser') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.5), metalMat);
    group.add(body);
    const cell = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.2), new THREE.MeshStandardMaterial({ color: 0x2244aa, emissive: 0x1133ff, emissiveIntensity: 0.4 }));
    cell.position.set(0, 0.05, -0.2);
    group.add(cell);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.15, 10), new THREE.MeshStandardMaterial({ color: 0xff2244, emissive: 0xff0044, emissiveIntensity: 0.7 }));
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0.05, 0.35);
    group.add(lens);
    group.userData.barrelTip = new THREE.Vector3(0, 0.05, 0.45);
  }

  group.traverse(c => { if (c.isMesh) c.castShadow = true; });
  return group;
}

function woodMat() {
  const tex = createWoodTexture();
  tex.repeat.set(1, 2);
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
}

export function getBarrelWorldPosition(player) {
  const mount = player.userData.weaponMount;
  const tip = player.userData.barrelTip || new THREE.Vector3(0, 0, 0.8);
  const worldPos = tip.clone();
  mount.updateWorldMatrix(true, false);
  worldPos.applyMatrix4(mount.matrixWorld);
  return worldPos;
}

export function animatePlayerWalk(player, isMoving, dt) {
  if (!player.userData.legs) return;
  if (isMoving) {
    player.userData.walkPhase += dt * 0.012;
    const swing = Math.sin(player.userData.walkPhase) * 0.35;
    player.userData.legs.left.rotation.x = swing;
    player.userData.legs.right.rotation.x = -swing;
  } else {
    player.userData.legs.left.rotation.x *= 0.9;
    player.userData.legs.right.rotation.x *= 0.9;
  }
}

// ─── Zombies (Shared Geometry & Palette Cache for Zero-Lag Spawning!) ──────

const ZOMBIE_GEOS = {
  foot: new THREE.BoxGeometry(0.18, 0.1, 0.28),
  calf: limbGeometry(0.09, 0.38, 8),
  thigh: limbGeometry(0.11, 0.36, 8),
  pelvis: new THREE.BoxGeometry(0.42, 0.22, 0.28),
  torso: new THREE.BoxGeometry(0.5, 0.55, 0.3),
  chest: new THREE.BoxGeometry(0.38, 0.28, 0.06),
  neck: limbGeometry(0.08, 0.12, 6),
  head: new THREE.SphereGeometry(0.22, 10, 10),
  brain: new THREE.BoxGeometry(0.15, 0.1, 0.18),
  hairTop: new THREE.BoxGeometry(0.24, 0.08, 0.22),
  hairSide: new THREE.BoxGeometry(0.08, 0.2, 0.24),
  jaw: new THREE.BoxGeometry(0.16, 0.09, 0.14),
  eye: new THREE.SphereGeometry(0.04, 6, 6),
  upperArm: limbGeometry(0.08, 0.32, 6),
  foreArm: limbGeometry(0.07, 0.34, 6),
  hand: new THREE.SphereGeometry(0.07, 6, 6),
  scrapL: new THREE.BoxGeometry(0.12, 0.35, 0.08),
  scrapR: new THREE.BoxGeometry(0.12, 0.3, 0.08),
  tankArmorTop: new THREE.BoxGeometry(0.62, 0.4, 0.38),
  tankArmorBelt: new THREE.BoxGeometry(0.7, 0.25, 0.35),
  bossArmorTop: new THREE.BoxGeometry(0.65, 0.45, 0.4),
  bossArmorBelt: new THREE.BoxGeometry(0.75, 0.28, 0.38),
  bag: new THREE.BoxGeometry(0.35, 0.42, 0.22),
  strap: new THREE.BoxGeometry(0.08, 0.65, 0.32)
};

const ZOMBIE_SHARED_MATS = {
  brain: new THREE.MeshStandardMaterial({ color: 0xff8da1, roughness: 0.6, emissive: 0xff4060, emissiveIntensity: 0.15 }),
  eye: new THREE.MeshStandardMaterial({ color: 0xff1100, emissive: 0xff0000, emissiveIntensity: 1.5 }),
  hair: new THREE.MeshStandardMaterial({ color: 0x1c1a17, roughness: 0.95 }),
  bag: new THREE.MeshStandardMaterial({ color: 0xd4a017, roughness: 0.45, metalness: 0.55, emissive: 0x553800, emissiveIntensity: 0.35 }),
  byType: {}
};

const ZOMBIE_PALETTES = {
  normal:     { skin: 0x557a46, skinLight: 0x6e8a60, pants: 0x2e4053, shirt: 0xc0392b },
  runner:     { skin: 0x7a9d54, skinLight: 0x98b87a, pants: 0x5d4037, shirt: 0xf1c40f },
  tank:       { skin: 0x2c3e2e, skinLight: 0x3d5c40, pants: 0x34495e, shirt: 0x7d3c98 },
  boss:       { skin: 0x8e24aa, skinLight: 0xab47bc, pants: 0x212121, shirt: 0x5e35b1 },
  bag_zombie: { skin: 0xd4af37, skinLight: 0xffecb3, pants: 0x3e2723, shirt: 0x01579b }
};

function getZombieSharedClothes(type) {
  const key = ZOMBIE_PALETTES[type] ? type : 'normal';
  if (!ZOMBIE_SHARED_MATS.byType[key]) {
    const pal = ZOMBIE_PALETTES[key];
    ZOMBIE_SHARED_MATS.byType[key] = {
      pants: new THREE.MeshStandardMaterial({ color: pal.pants, roughness: 0.9 }),
      shirt: new THREE.MeshStandardMaterial({ color: pal.shirt, roughness: 0.85 })
    };
  }
  return ZOMBIE_SHARED_MATS.byType[key];
}

export function createDetailedZombie(type) {
  const group = new THREE.Group();
  const pal = ZOMBIE_PALETTES[type] || ZOMBIE_PALETTES.normal;
  const clothes = getZombieSharedClothes(type);

  // Per-instance skin materials so poison/burn/hit-flash tints only affect THIS zombie!
  const skinMat = new THREE.MeshStandardMaterial({ color: pal.skin, roughness: 0.82 });
  const skinLightMat = new THREE.MeshStandardMaterial({ color: pal.skinLight, roughness: 0.8 });
  group.userData.disposableMats = [skinMat, skinLightMat];

  const pantsMat = clothes.pants;
  const shirtMat = clothes.shirt;
  const brainMat = ZOMBIE_SHARED_MATS.brain;
  const eyeMat = ZOMBIE_SHARED_MATS.eye;
  const hairMat = ZOMBIE_SHARED_MATS.hair;

  function part(geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, isSkin = false, castShadow = false) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = castShadow;
    if (isSkin) mesh.userData.isSkin = true;
    group.add(mesh);
    return mesh;
  }

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.14, 0.9, 0);
  group.add(leftLeg);
  group.userData.leftLeg = leftLeg;

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.14, 0.9, 0);
  group.add(rightLeg);
  group.userData.rightLeg = rightLeg;

  function partToLeg(parent, geo, mat, x, y, z, isSkin = false) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    if (isSkin) mesh.userData.isSkin = true;
    parent.add(mesh);
    return mesh;
  }

  partToLeg(leftLeg, ZOMBIE_GEOS.foot, skinMat, 0, -0.85, 0.04, true);
  partToLeg(leftLeg, ZOMBIE_GEOS.calf, pantsMat, 0, -0.56, 0, false);
  partToLeg(leftLeg, ZOMBIE_GEOS.thigh, pantsMat, 0, -0.18, -0.02, false);

  partToLeg(rightLeg, ZOMBIE_GEOS.foot, skinMat, 0, -0.85, 0.04, true);
  partToLeg(rightLeg, ZOMBIE_GEOS.calf, skinMat, 0, -0.56, 0, true);
  partToLeg(rightLeg, ZOMBIE_GEOS.thigh, pantsMat, 0, -0.18, -0.02, false);

  // Only major body/head cast shadow instead of 23 micro-parts per zombie!
  const pelvis = part(ZOMBIE_GEOS.pelvis, pantsMat, 0, 0.98, 0, 0, 0, 0, false, true);
  group.userData.bodyMesh = pelvis;

  part(ZOMBIE_GEOS.torso, shirtMat, 0, 1.32, 0.04, 0.18, 0, 0, false, true);
  part(ZOMBIE_GEOS.chest, skinLightMat, 0, 1.28, 0.2, 0.18, 0, 0, true);
  part(ZOMBIE_GEOS.neck, skinMat, 0.02, 1.62, 0.06, 0.25, 0, 0, true);

  const head = part(ZOMBIE_GEOS.head, skinMat, 0.03, 1.78, 0.1, 0.2, 0, type === 'runner' ? 0.12 : -0.08, true, true);
  group.userData.head = head;

  part(ZOMBIE_GEOS.brain, brainMat, 0.03, 1.9, 0.04, 0.2, 0, 0, false);
  part(ZOMBIE_GEOS.hairTop, hairMat, 0.03, 1.94, -0.02, 0.1, 0, 0, false);
  part(ZOMBIE_GEOS.hairSide, hairMat, -0.09, 1.85, 0.02, 0, 0, 0.1, false);
  part(ZOMBIE_GEOS.hairSide, hairMat, 0.15, 1.85, 0.02, 0, 0, -0.1, false);
  part(ZOMBIE_GEOS.jaw, skinLightMat, 0.03, 1.64, 0.24, 0.55, 0, 0, true);

  part(ZOMBIE_GEOS.eye, eyeMat, -0.07, 1.82, 0.26, 0, 0, 0, false);
  part(ZOMBIE_GEOS.eye, eyeMat, 0.11, 1.8, 0.26, 0, 0, 0, false);

  part(ZOMBIE_GEOS.upperArm, shirtMat, -0.34, 1.38, 0.1, -0.8, 0, 0.35, false);
  part(ZOMBIE_GEOS.upperArm, shirtMat, 0.34, 1.38, 0.1, -0.8, 0, -0.35, false);

  const leftFore = part(ZOMBIE_GEOS.foreArm, skinLightMat, -0.48, 1.12, 0.38, -1.35, 0.2, 0.4, true);
  const rightFore = part(ZOMBIE_GEOS.foreArm, skinLightMat, 0.48, 1.12, 0.38, -1.35, -0.2, -0.4, true);
  group.userData.leftArm = leftFore;
  group.userData.rightArm = rightFore;

  part(ZOMBIE_GEOS.hand, skinMat, -0.52, 0.92, 0.52, 0, 0, 0, true);
  part(ZOMBIE_GEOS.hand, skinMat, 0.52, 0.92, 0.52, 0, 0, 0, true);

  part(ZOMBIE_GEOS.scrapL, shirtMat, -0.28, 1.05, 0.08, 0, 0.3, 0, false);
  part(ZOMBIE_GEOS.scrapR, shirtMat, 0.26, 1.0, -0.06, 0, -0.2, 0, false);

  if (type === 'tank') {
    part(ZOMBIE_GEOS.tankArmorTop, shirtMat, 0, 1.25, 0.02, 0.15, 0, 0, false, true);
    part(ZOMBIE_GEOS.tankArmorBelt, pantsMat, 0, 1.05, 0, 0, 0, 0, false);
    group.scale.set(1.45, 1.5, 1.45);
  } else if (type === 'runner') {
    group.scale.set(0.88, 0.92, 0.88);
  } else if (type === 'boss') {
    part(ZOMBIE_GEOS.bossArmorTop, shirtMat, 0, 1.25, 0.02, 0.15, 0, 0, false, true);
    part(ZOMBIE_GEOS.bossArmorBelt, pantsMat, 0, 1.05, 0, 0, 0, 0, false);
    group.scale.set(4.2, 4.2, 4.2);
  } else if (type === 'bag_zombie') {
    part(ZOMBIE_GEOS.bag, ZOMBIE_SHARED_MATS.bag, 0.24, 1.22, -0.1, 0, 0.2, -0.25, false, true);
    part(ZOMBIE_GEOS.strap, ZOMBIE_SHARED_MATS.bag, 0.05, 1.32, 0.05, 0.5, 0, -0.6, false);
    group.scale.set(1.05, 1.05, 1.05);
  }

  group.userData.walkPhase = Math.random() * Math.PI * 2;
  group.userData.baseColor = pal.skin;
  group.userData.skinMat = skinMat;
  group.userData.skinLightMat = skinLightMat;
  group.userData.baseSkinLight = pal.skinLight;
  return group;
}

export function disposeZombieInstance(zombieMesh) {
  if (!zombieMesh || !zombieMesh.userData.disposableMats) return;
  for (const m of zombieMesh.userData.disposableMats) {
    if (m && m.dispose) m.dispose();
  }
  zombieMesh.userData.disposableMats = null;
}

function isZombieSkinMesh(mesh) {
  return mesh.isMesh && mesh.userData.isSkin === true;
}

export function tintZombieBody(zombieMesh, hexColor) {
  if (zombieMesh.userData.skinMat) {
    zombieMesh.userData.skinMat.color.setHex(hexColor);
    if (zombieMesh.userData.skinLightMat) zombieMesh.userData.skinLightMat.color.setHex(hexColor);
    return;
  }
  zombieMesh.traverse(child => {
    if (isZombieSkinMesh(child)) child.material.color.setHex(hexColor);
  });
}

export function resetZombieTint(zombieMesh, baseColor) {
  if (zombieMesh.userData.skinMat) {
    zombieMesh.userData.skinMat.color.setHex(baseColor);
    if (zombieMesh.userData.skinLightMat) {
      zombieMesh.userData.skinLightMat.color.setHex(zombieMesh.userData.baseSkinLight || baseColor);
    }
    return;
  }
  zombieMesh.traverse(child => {
    if (isZombieSkinMesh(child)) child.material.color.setHex(baseColor);
  });
}

export function animateZombieWalk(zombieMesh, speed, time) {
  const phase = time * 0.009 * (speed * 22) + zombieMesh.userData.walkPhase;
  
  // Limp animation: Left leg swings normal, right leg drags with small range and backward offset
  const swingLeft = Math.sin(phase) * 0.45;
  const swingRight = -Math.sin(phase) * 0.22 - 0.12;
  
  if (zombieMesh.userData.leftLeg) zombieMesh.userData.leftLeg.rotation.x = swingLeft;
  if (zombieMesh.userData.rightLeg) zombieMesh.userData.rightLeg.rotation.x = swingRight;
  
  // Asymmetrical crooked arms:
  // Left arm reaches straight forward and sways
  if (zombieMesh.userData.leftArm) {
    zombieMesh.userData.leftArm.rotation.x = -1.4 + Math.sin(phase) * 0.08;
    zombieMesh.userData.leftArm.rotation.y = 0.15 + Math.cos(phase * 0.5) * 0.04;
  }
  // Right arm hangs down broken and limp
  if (zombieMesh.userData.rightArm) {
    zombieMesh.userData.rightArm.rotation.x = -0.3 + Math.sin(phase) * 0.12;
    zombieMesh.userData.rightArm.rotation.z = -0.25 + Math.cos(phase) * 0.06;
  }
  
  // Crooked head tilt and wobble
  if (zombieMesh.userData.head) {
    zombieMesh.userData.head.rotation.x = 0.35 + Math.sin(phase * 0.5) * 0.06;
    zombieMesh.userData.head.rotation.z = 0.18 + Math.cos(phase * 0.25) * 0.04; // perm head tilt
  }

  // Clumsy body side-to-side roll
  zombieMesh.rotation.z = Math.sin(phase * 0.5) * 0.06;
}

// ─── Projectiles & Muzzle Flashes (Shared Geometries & Materials!) ─────────

const PROJ_GEOS = {
  smallSphere: new THREE.SphereGeometry(0.08, 6, 6),
  bulletSphere: new THREE.SphereGeometry(0.06, 6, 6),
  plasmaCore: new THREE.SphereGeometry(0.2, 8, 8),
  plasmaGlow: new THREE.SphereGeometry(0.35, 8, 8),
  disCore: new THREE.SphereGeometry(0.3, 8, 8),
  disGlow: new THREE.SphereGeometry(0.5, 8, 8),
  rocketBody: new THREE.CylinderGeometry(0.1, 0.1, 0.5, 8),
  rocketNose: new THREE.ConeGeometry(0.1, 0.2, 8),
  rocketFlame: new THREE.ConeGeometry(0.06, 0.2, 6),
  laser: new THREE.CylinderGeometry(0.03, 0.03, 0.85, 6),
  railgun: new THREE.CylinderGeometry(0.045, 0.045, 1.25, 6),
  flashSmall: new THREE.SphereGeometry(0.22, 6, 6),
  flashMed: new THREE.SphereGeometry(0.35, 6, 6),
  flashLarge: new THREE.SphereGeometry(0.5, 6, 6)
};

const PROJ_MATS = {
  incendiary: new THREE.MeshBasicMaterial({ color: 0xff6600 }),
  plasmaCore: new THREE.MeshBasicMaterial({ color: 0x00f2fe }),
  plasmaGlow: new THREE.MeshBasicMaterial({ color: 0x00f2fe, transparent: true, opacity: 0.28 }),
  rocketBody: new THREE.MeshStandardMaterial({ color: 0x4a5a4a, metalness: 0.7, roughness: 0.3 }),
  rocketNose: new THREE.MeshStandardMaterial({ color: 0xcc3333, roughness: 0.4 }),
  rocketFlame: new THREE.MeshBasicMaterial({ color: 0xff6600, transparent: true, opacity: 0.85 }),
  laser: new THREE.MeshBasicMaterial({ color: 0xff1155 }),
  railgun: new THREE.MeshBasicMaterial({ color: 0xbc13fe }),
  disCore: new THREE.MeshBasicMaterial({ color: 0xff00ff }),
  disGlow: new THREE.MeshBasicMaterial({ color: 0xff00ff, transparent: true, opacity: 0.3 }),
  shell: new THREE.MeshBasicMaterial({ color: 0xffcc44 }),
  bullet: new THREE.MeshBasicMaterial({ color: 0xffee88 }),
  flashes: {}
};

export function createProjectileMesh(type) {
  if (type === 'incendiary') {
    const mesh = new THREE.Mesh(PROJ_GEOS.smallSphere, PROJ_MATS.incendiary);
    mesh.userData.size = 0.12;
    return mesh;
  }
  if (type === 'plasma') {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(PROJ_GEOS.plasmaCore, PROJ_MATS.plasmaCore));
    group.add(new THREE.Mesh(PROJ_GEOS.plasmaGlow, PROJ_MATS.plasmaGlow));
    group.userData.size = 0.35;
    return group;
  }
  if (type === 'rocket') {
    const group = new THREE.Group();
    const body = new THREE.Mesh(PROJ_GEOS.rocketBody, PROJ_MATS.rocketBody);
    body.rotation.x = Math.PI / 2;
    group.add(body);
    const nose = new THREE.Mesh(PROJ_GEOS.rocketNose, PROJ_MATS.rocketNose);
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = 0.35;
    group.add(nose);
    const flame = new THREE.Mesh(PROJ_GEOS.rocketFlame, PROJ_MATS.rocketFlame);
    flame.rotation.x = Math.PI / 2;
    flame.position.z = -0.3;
    group.add(flame);
    group.userData.size = 0.4;
    return group;
  }
  if (type === 'laser') {
    const mesh = new THREE.Mesh(PROJ_GEOS.laser, PROJ_MATS.laser);
    mesh.rotation.x = Math.PI / 2;
    mesh.userData.size = 0.15;
    return mesh;
  }
  if (type === 'railgun_laser') {
    const mesh = new THREE.Mesh(PROJ_GEOS.railgun, PROJ_MATS.railgun);
    mesh.rotation.x = Math.PI / 2;
    mesh.userData.size = 0.15;
    return mesh;
  }
  if (type === 'disintegrator_core') {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(PROJ_GEOS.disCore, PROJ_MATS.disCore));
    group.add(new THREE.Mesh(PROJ_GEOS.disGlow, PROJ_MATS.disGlow));
    group.userData.size = 0.5;
    return group;
  }
  if (type === 'shell') {
    const mesh = new THREE.Mesh(PROJ_GEOS.smallSphere, PROJ_MATS.shell);
    mesh.userData.size = 0.12;
    return mesh;
  }
  const mesh = new THREE.Mesh(PROJ_GEOS.bulletSphere, PROJ_MATS.bullet);
  mesh.userData.trail = true;
  mesh.userData.size = 0.12;
  return mesh;
}

export function spawnMuzzleFlash(scene, pos, weaponKey) {
  const colors = {
    pistol: 0xffaa44, smg: 0xffcc66, shotgun: 0xff8833, rifle: 0xff6622,
    plasma: 0x00f2fe, rpg: 0xff4400, laser: 0xff2244, railgun: 0xbc13fe, disintegrator: 0xff00ff
  };
  const col = colors[weaponKey] || 0xffaa44;
  if (!PROJ_MATS.flashes[col]) {
    PROJ_MATS.flashes[col] = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.88 });
  }
  const geo = weaponKey === 'shotgun' ? PROJ_GEOS.flashMed : (weaponKey === 'rpg' ? PROJ_GEOS.flashLarge : PROJ_GEOS.flashSmall);
  const flash = new THREE.Mesh(geo, PROJ_MATS.flashes[col]);
  flash.position.copy(pos);
  scene.add(flash);
  return flash;
}

// ─── Enhanced Shop ─────────────────────────────────────────────────────────

export function createEnhancedShopModel(shop) {
  const shopGroup = new THREE.Group();
  shopGroup.position.set(shop.x, 0, shop.z);
  shopGroup.rotation.y = Math.PI / 2; // Rotate shops 90 degrees to face East

  const woodTex = createWoodTexture();
  woodTex.repeat.set(2, 2);
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.85 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x3a3a42, metalness: 0.8, roughness: 0.3 });

  // Wooden platform
  const platform = new THREE.Mesh(new THREE.BoxGeometry(4, 0.3, 4), woodMat);
  platform.position.y = 0.15;
  platform.receiveShadow = true;
  platform.castShadow = true;
  shopGroup.add(platform);

  // Stall frame
  const postGeo = new THREE.BoxGeometry(0.15, 2.8, 0.15);
  [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]].forEach(([px, pz]) => {
    const post = new THREE.Mesh(postGeo, woodMat);
    post.position.set(px, 1.55, pz);
    post.castShadow = true;
    shopGroup.add(post);
  });

  // Awning
  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(4.2, 0.08, 4.2),
    new THREE.MeshStandardMaterial({ color: shop.color, roughness: 0.6, emissive: shop.color, emissiveIntensity: 0.15 })
  );
  awning.position.y = 3.0;
  shopGroup.add(awning);

  // Counter
  const counter = new THREE.Mesh(new THREE.BoxGeometry(3, 0.8, 1), woodMat);
  counter.position.set(0, 1.0, 1.2);
  counter.castShadow = true;
  shopGroup.add(counter);

  // Shop-specific display
  if (shop.type === 'ammo') {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 0.8), metalMat);
    crate.position.set(0, 1.5, 0);
    shopGroup.add(crate);
    const bullets = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.4, 8), new THREE.MeshStandardMaterial({ color: 0xffcc00, metalness: 0.9 }));
    bullets.position.set(0.5, 1.6, -0.3);
    shopGroup.add(bullets);
  } else if (shop.type === 'armory') {
    const rack = new THREE.Mesh(new THREE.BoxGeometry(2, 1.5, 0.3), metalMat);
    rack.position.set(0, 1.8, -0.5);
    shopGroup.add(rack);
    for (let i = 0; i < 3; i++) {
      const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.6), metalMat);
      gun.position.set(-0.5 + i * 0.5, 1.8 + i * 0.15, -0.3);
      gun.rotation.x = -0.3;
      shopGroup.add(gun);
    }
  } else if (shop.type === 'health') {
    const firstAid = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.6, 0.6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
    firstAid.position.set(0, 1.3, 1.2);
    firstAid.castShadow = true;
    shopGroup.add(firstAid);
    const crossVert = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.62), new THREE.MeshStandardMaterial({ color: 0x39ff14, roughness: 0.4 }));
    crossVert.position.set(0, 1.3, 1.2);
    shopGroup.add(crossVert);
    const crossHoriz = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.62), new THREE.MeshStandardMaterial({ color: 0x39ff14, roughness: 0.4 }));
    crossHoriz.position.set(0, 1.3, 1.2);
    shopGroup.add(crossHoriz);
  } else {
    const blueprint = new THREE.Mesh(
      new THREE.TorusGeometry(0.5, 0.08, 8, 16),
      new THREE.MeshStandardMaterial({ color: 0xffd700, emissive: 0xffaa00, emissiveIntensity: 0.4 })
    );
    blueprint.position.set(0, 2.0, 0);
    blueprint.rotation.x = Math.PI / 2;
    shopGroup.add(blueprint);
  }

  // Floating hologram icon
  let iconGeo;
  if (shop.type === 'ammo') iconGeo = new THREE.OctahedronGeometry(0.4);
  else if (shop.type === 'armory') iconGeo = new THREE.BoxGeometry(0.3, 0.8, 0.3);
  else if (shop.type === 'health') iconGeo = new THREE.DodecahedronGeometry(0.45, 1);
  else iconGeo = new THREE.TorusGeometry(0.45, 0.1, 8, 20);

  const iconMat = new THREE.MeshStandardMaterial({
    color: shop.color, emissive: shop.color, emissiveIntensity: 0.8, transparent: true, opacity: 0.85
  });
  const floatingIcon = new THREE.Mesh(iconGeo, iconMat);
  floatingIcon.position.y = 4.0;
  floatingIcon.name = 'floatingIcon';
  shopGroup.add(floatingIcon);

  // 3D Text Sign Board above awning
  const signColorHex = '#' + shop.color.toString(16).padStart(6, '0');
  
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 512;
  signCanvas.height = 128;
  const signCtx = signCanvas.getContext('2d');
  
  signCtx.fillStyle = '#0f0a24';
  signCtx.fillRect(0, 0, 512, 128);
  
  signCtx.strokeStyle = signColorHex;
  signCtx.lineWidth = 10;
  signCtx.strokeRect(10, 10, 492, 108);
  signCtx.shadowColor = signColorHex;
  signCtx.shadowBlur = 20;
  signCtx.lineWidth = 4;
  signCtx.strokeRect(10, 10, 492, 108);
  
  signCtx.fillStyle = '#ffffff';
  signCtx.font = 'bold 50px Montserrat, Orbitron, Arial, sans-serif';
  signCtx.textAlign = 'center';
  signCtx.textBaseline = 'middle';
  signCtx.shadowColor = signColorHex;
  signCtx.shadowBlur = 12;
  signCtx.fillText(shop.name.toUpperCase(), 256, 64);
  
  const signTexture = new THREE.CanvasTexture(signCanvas);
  
  const signTextMat = new THREE.MeshStandardMaterial({
    map: signTexture,
    roughness: 0.3,
    metalness: 0.1
  });
  const signBorderMat = new THREE.MeshStandardMaterial({
    color: 0x24242e,
    roughness: 0.6,
    metalness: 0.3
  });
  
  const signMaterials = [
    signBorderMat, // right
    signBorderMat, // left
    signBorderMat, // top
    signBorderMat, // bottom
    signTextMat,   // front
    signTextMat    // back
  ];
  
  const signGeo = new THREE.BoxGeometry(2.8, 0.7, 0.12);
  const signMesh = new THREE.Mesh(signGeo, signMaterials);
  signMesh.position.set(0, 3.5, 1.6);
  signMesh.castShadow = true;
  shopGroup.add(signMesh);
  
  const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.5, 8);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x18181f, roughness: 0.7, metalness: 0.5 });
  
  const poleL = new THREE.Mesh(poleGeo, poleMat);
  poleL.position.set(-0.9, 3.25, 1.6);
  poleL.castShadow = true;
  shopGroup.add(poleL);
  
  const poleR = new THREE.Mesh(poleGeo, poleMat);
  poleR.position.set(0.9, 3.25, 1.6);
  poleR.castShadow = true;
  shopGroup.add(poleR);

  return shopGroup;
}

export function createShopGroundRing(shop) {
  const ringGeo = new THREE.RingGeometry(shop.radius - 0.3, shop.radius, 48);
  const ringMat = new THREE.MeshStandardMaterial({
    color: shop.color, emissive: shop.color, emissiveIntensity: 0.3,
    side: THREE.DoubleSide, transparent: true, opacity: 0.5
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(shop.x, 0.06, shop.z);
  return ring;
}

// ─── Defense Models ────────────────────────────────────────────────────────

export function createDefenseMesh(type) {
  if (type === 'barricade') {
    const group = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ map: createWoodTexture(), roughness: 0.9 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x555560, metalness: 0.85, roughness: 0.3 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.35, 0.6), woodMat);
    base.position.y = 0.18;
    base.castShadow = true;
    group.add(base);

    [-0.7, 0.7].forEach(x => {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.6, 0.12), woodMat);
      plank.position.set(x, 0.95, 0);
      plank.rotation.z = x > 0 ? -0.25 : 0.25;
      plank.castShadow = true;
      group.add(plank);
    });

    const bar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.2, 0.15), woodMat);
    bar.position.y = 1.3;
    group.add(bar);

    // Nails / metal bands
    [-0.8, 0, 0.8].forEach(x => {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.4, 0.55), metalMat);
      band.position.set(x, 0.9, 0);
      group.add(band);
    });
    return group;
  }

  if (type === 'soldier') {
    const group = new THREE.Group();
    const suitMat = new THREE.MeshStandardMaterial({ color: 0x4a5a6a, roughness: 0.65 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xc9a882, roughness: 0.75 });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.7, 0.32), suitMat);
    torso.position.y = 0.85;
    torso.castShadow = true;
    group.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), skinMat);
    head.position.y = 1.35;
    head.castShadow = true;
    group.add(head);

    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a4a3a, roughness: 0.5 }));
    helmet.position.y = 1.4;
    group.add(helmet);

    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.5), new THREE.MeshStandardMaterial({ color: 0x222, metalness: 0.9 }));
    gun.position.set(0.3, 0.9, 0.2);
    gun.rotation.y = 0.3;
    group.add(gun);

    const legGeo = limbGeometry(0.1, 0.4, 6);
    [-0.15, 0.15].forEach(x => {
      const leg = new THREE.Mesh(legGeo, suitMat);
      leg.position.set(x, 0.35, 0);
      leg.castShadow = true;
      group.add(leg);
    });
    return group;
  }

  if (type === 'turret') {
    const group = new THREE.Group();
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x3a3a42, metalness: 0.85, roughness: 0.25 });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 0.4, 8), metalMat);
    base.position.y = 0.2;
    base.castShadow = true;
    group.add(base);

    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.9, 6), metalMat);
    stand.position.y = 0.85;
    group.add(stand);

    const head = new THREE.Group();
    head.position.y = 1.35;
    head.name = 'turretHead';

    const headBody = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.5), metalMat);
    head.add(headBody);

    const barrel1 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 6), metalMat);
    barrel1.rotation.x = Math.PI / 2;
    barrel1.position.set(-0.12, 0.05, 0.4);
    head.add(barrel1);

    const barrel2 = barrel1.clone();
    barrel2.position.set(0.12, 0.05, 0.4);
    head.add(barrel2);

    const sensor = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xff0044, emissive: 0xff0044, emissiveIntensity: 0.8 })
    );
    sensor.position.y = 0.25;
    head.add(sensor);

    group.add(head);
    return group;
  }
  if (type === 'tesla') {
    const group = new THREE.Group();
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x221a30, metalness: 0.8, roughness: 0.2 });
    const crystalMat = new THREE.MeshStandardMaterial({ color: 0xbc13fe, emissive: 0xbc13fe, emissiveIntensity: 1.2 });
    
    // Pyramidal base
    const base = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.0, 4), metalMat);
    base.position.y = 0.5;
    base.rotation.y = Math.PI / 4;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);
    
    // Central rod
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 1.2, 8), metalMat);
    rod.position.y = 1.1;
    rod.castShadow = true;
    group.add(rod);
    
    // Swirling coils around rod
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.25 - i * 0.03, 0.04, 8, 16), metalMat);
      ring.position.y = 0.7 + i * 0.22;
      ring.rotation.x = Math.PI / 2;
      group.add(ring);
    }
    
    // Top glowing crystal sphere
    const crystal = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 12), crystalMat);
    crystal.position.y = 1.8;
    crystal.castShadow = true;
    group.add(crystal);
    
    return group;
  }
  return new THREE.Group();
}

// ─── Castle Flag Helpers ───────────────────────────────────────────────────

export function drawFlagCanvas(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  
  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, 256, 128);
  grad.addColorStop(0, '#1e3c72');
  grad.addColorStop(0.5, '#2a5298');
  grad.addColorStop(1, '#1e3c72');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);
  
  // Gold border
  ctx.strokeStyle = '#ffd700';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 122);
  
  // Shield / Crest in center back
  ctx.fillStyle = 'rgba(255, 215, 0, 0.18)';
  ctx.beginPath();
  ctx.moveTo(128, 20);
  ctx.lineTo(158, 40);
  ctx.lineTo(158, 80);
  ctx.quadraticCurveTo(128, 110, 128, 110);
  ctx.quadraticCurveTo(98, 80, 98, 80);
  ctx.lineTo(98, 40);
  ctx.closePath();
  ctx.fill();

  // Draw some simple crown graphic on the shield
  ctx.fillStyle = '#ffd700';
  ctx.beginPath();
  ctx.moveTo(116, 42);
  ctx.lineTo(110, 52);
  ctx.lineTo(122, 50);
  ctx.lineTo(128, 40);
  ctx.lineTo(134, 50);
  ctx.lineTo(146, 52);
  ctx.lineTo(140, 42);
  ctx.closePath();
  ctx.fill();

  // Name text
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px Montserrat, Orbitron, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#000000';
  ctx.shadowBlur = 8;
  ctx.fillText(name.toUpperCase(), 128, 76);
  
  return canvas;
}

export function updateCastleFlag(castle, name) {
  if (!castle || !castle.flagMat) return;
  const canvas = drawFlagCanvas(name);
  const tex = new THREE.CanvasTexture(canvas);
  
  // Dispose old texture to prevent memory leaks
  if (castle.flagMat.map) {
    castle.flagMat.map.dispose();
  }
  castle.flagMat.map = tex;
  castle.flagMat.needsUpdate = true;
}

export function create3DLeaderboardSign(category) {
  const group = new THREE.Group();
  group.name = `leaderboard_sign_${category}`;

  // Main board backing (no ground posts since it is wall-mounted)
  const boardGeo = new THREE.BoxGeometry(2.2, 1.6, 0.12);
  const boardMat = new THREE.MeshStandardMaterial({
    color: 0x221105,
    roughness: 0.95
  });
  const board = new THREE.Mesh(boardGeo, boardMat);
  board.position.set(0, 0, 0);
  board.castShadow = true;
  board.receiveShadow = true;
  group.add(board);

  // Decorative wooden frame border around the board
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x5c3d24, // nice wood brown
    roughness: 0.9
  });
  
  // Top frame bar
  const topFrame = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.12, 0.16), frameMat);
  topFrame.position.set(0, 0.86, 0);
  group.add(topFrame);
  
  // Bottom frame bar
  const botFrame = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.12, 0.16), frameMat);
  botFrame.position.set(0, -0.86, 0);
  group.add(botFrame);
  
  // Left frame bar
  const leftFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.84, 0.16), frameMat);
  leftFrame.position.set(-1.16, 0, 0);
  group.add(leftFrame);
  
  // Right frame bar
  const rightFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.84, 0.16), frameMat);
  rightFrame.position.set(1.16, 0, 0);
  group.add(rightFrame);

  // Board face displaying canvas text texture
  const faceGeo = new THREE.PlaneGeometry(2.0, 1.48);
  const faceMat = new THREE.MeshBasicMaterial({
    side: THREE.FrontSide
  });
  const face = new THREE.Mesh(faceGeo, faceMat);
  face.position.set(0, 0, 0.062); // offset to prevent z-fighting
  group.add(face);

  group.userData = {
    category: category,
    faceMat: faceMat
  };

  return group;
}

export function createDimensionPortal(scene) {
  const portalGroup = new THREE.Group();
  portalGroup.name = 'dimensionPortal';
  portalGroup.position.set(-47.2, 2.2, 0); // West wall center
  portalGroup.rotation.y = Math.PI / 2; // Face East (towards play area)
  
  // Glowing purple ring
  const ringGeo = new THREE.TorusGeometry(2.5, 0.25, 16, 100);
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xbc13fe,
    emissive: 0xbc13fe,
    emissiveIntensity: 1.5,
    roughness: 0.2
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.castShadow = true;
  portalGroup.add(ring);
  
  // Swirling inner portal disc
  const discGeo = new THREE.CylinderGeometry(2.4, 2.4, 0.05, 32);
  discGeo.rotateX(Math.PI / 2);
  const discMat = new THREE.MeshBasicMaterial({
    color: 0x7b1fa2,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.name = 'portalDisc';
  portalGroup.add(disc);
  
  // Swirling details (small rings / lines inside portal for dynamic swirl effect)
  for (let i = 0; i < 3; i++) {
    const detailRing = new THREE.Mesh(
      new THREE.RingGeometry(0.3 + i * 0.6, 0.4 + i * 0.6, 24),
      new THREE.MeshBasicMaterial({ color: 0xe0b0ff, transparent: true, opacity: 0.4, side: THREE.DoubleSide })
    );
    detailRing.position.z = 0.04 + i * 0.01;
    detailRing.name = `swirlDetail_${i}`;
    portalGroup.add(detailRing);
  }
  
  // Purple point light
  const light = new THREE.PointLight(0xbc13fe, 2.5, 15);
  light.position.set(0.5, 0, 0); // offset slightly east into arena
  portalGroup.add(light);
  
  // --- PORTAL SIGNBOARD ---
  const signGroup = new THREE.Group();
  signGroup.name = 'portalSign';
  signGroup.position.set(0, 3.2, 0); // above the portal ring

  // Board backing
  const boardGeo = new THREE.BoxGeometry(2.4, 0.8, 0.12);
  const boardMat = new THREE.MeshStandardMaterial({
    color: 0x1a052e, // dark purple-black
    roughness: 0.85
  });
  const board = new THREE.Mesh(boardGeo, boardMat);
  board.castShadow = true;
  signGroup.add(board);

  // Neon frame border
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xbc13fe,
    emissive: 0xbc13fe,
    emissiveIntensity: 1.0,
    roughness: 0.2
  });
  // Top/bottom frame
  const topF = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.06, 0.16), frameMat);
  topF.position.set(0, 0.43, 0);
  signGroup.add(topF);
  const botF = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.06, 0.16), frameMat);
  botF.position.set(0, -0.43, 0);
  signGroup.add(botF);
  // Left/right frame
  const leftF = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.92, 0.16), frameMat);
  leftF.position.set(-1.23, 0, 0);
  signGroup.add(leftF);
  const rightF = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.92, 0.16), frameMat);
  rightF.position.set(1.23, 0, 0);
  signGroup.add(rightF);

  // Plane face for CanvasTexture
  const faceGeo = new THREE.PlaneGeometry(2.36, 0.76);
  const faceMat = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide,
    transparent: true
  });
  const face = new THREE.Mesh(faceGeo, faceMat);
  face.position.set(0, 0, 0.065); // offset to prevent z-fighting
  signGroup.add(face);

  const initialCanvas = drawPortalSignCanvas("LOCKED: 20 WAVES", false);
  faceMat.map = new THREE.CanvasTexture(initialCanvas);

  portalGroup.add(signGroup);
  portalGroup.userData.signFaceMat = faceMat;
  portalGroup.userData.signFrameMat = frameMat;
  // -------------------------

  scene.add(portalGroup);
  return portalGroup;
}

export function drawPortalSignCanvas(text, isUnlocked) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  
  const neonColor = isUnlocked ? '#39ff14' : '#bc13fe'; // green for unlocked, purple for locked
  
  ctx.fillStyle = '#0f0a24';
  ctx.fillRect(0, 0, 512, 128);
  
  ctx.strokeStyle = neonColor;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 108);
  ctx.shadowColor = neonColor;
  ctx.shadowBlur = 20;
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 492, 108);
  
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 36px Montserrat, Orbitron, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = neonColor;
  ctx.shadowBlur = 10;
  ctx.fillText(text.toUpperCase(), 256, 64);
  
  return canvas;
}

export function createNuclearBombMesh() {
  const group = new THREE.Group();
  
  // Cylinder body
  const bodyGeo = new THREE.CylinderGeometry(0.45, 0.45, 1.8, 12);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xffff00, // yellow
    metalness: 0.5,
    roughness: 0.3
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.rotation.x = Math.PI / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);
  
  // Pointy cone nose
  const noseGeo = new THREE.ConeGeometry(0.45, 0.9, 12);
  const noseMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a1a, // black nose cone
    roughness: 0.5
  });
  const nose = new THREE.Mesh(noseGeo, noseMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = 1.35;
  nose.castShadow = true;
  group.add(nose);
  
  // Tail fins (4 red wings)
  const finGeo = new THREE.BoxGeometry(0.08, 0.6, 0.45);
  const finMat = new THREE.MeshStandardMaterial({ color: 0xcc3333, roughness: 0.4 });
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(finGeo, finMat);
    fin.position.set(0, 0, -0.9);
    fin.rotation.z = (i * Math.PI) / 2;
    fin.position.x = Math.cos((i * Math.PI) / 2) * 0.45;
    fin.position.y = Math.sin((i * Math.PI) / 2) * 0.45;
    fin.castShadow = true;
    group.add(fin);
  }
  
  // Hazard stripe details
  const stripe = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.06, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0x1a1a1a })
  );
  stripe.position.z = 0;
  stripe.rotation.x = Math.PI / 2;
  group.add(stripe);
  
  // Scale the entire nuke mesh to be massive
  group.scale.set(4.0, 4.0, 4.0);
  
  return group;
}

export function createLootBagMesh() {
  const group = new THREE.Group();
  const bagMat = new THREE.MeshStandardMaterial({ color: 0x5c3d24, roughness: 0.9 }); // brown bag
  const tieMat = new THREE.MeshStandardMaterial({ color: 0xffd700, roughness: 0.5 }); // gold tie
  
  // Main sack
  const sack = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 10), bagMat);
  sack.scale.set(1, 1.2, 1);
  sack.position.y = 0.35;
  sack.castShadow = true;
  sack.receiveShadow = true;
  group.add(sack);
  
  // Top tie
  const tie = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.04, 6, 12), tieMat);
  tie.position.set(0, 0.68, 0);
  tie.rotation.x = Math.PI / 2;
  tie.castShadow = true;
  group.add(tie);
  
  // Flared top
  const top = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.25, 8), bagMat);
  top.position.set(0, 0.8, 0);
  top.rotation.x = Math.PI;
  top.castShadow = true;
  group.add(top);
  
  return group;
}

