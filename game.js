import * as THREE from 'https://unpkg.com/three@0.128.0/build/three.module.js';
import { generateQuestion } from './math.js?v=3';
import {
  getLastHeroName, setLastHeroName, getStoredHeroUserId,
  fetchGlobalLeaderboards, submitGlobalScores,
  checkHeroNameAvailability, claimHeroName,
  getLocalSavedRun, savePlayerRunProgress, syncCloudSavedRun, clearPlayerRunProgress
} from './cloud.js?v=3';
import {
  createVisualEnvironment, updateVisualEnvironment, createEnhancedFloor,
  scatterEnvironmentProps, registerEnvProps, createEnhancedBoundaries, createEnhancedCastle,
  createDetailedPlayer, swapPlayerWeapon, getBarrelWorldPosition, animatePlayerWalk,
  createDetailedZombie, disposeZombieInstance, tintZombieBody, resetZombieTint, animateZombieWalk,
  createProjectileMesh, createEnhancedShopModel, createShopGroundRing,
  createDefenseMesh, spawnMuzzleFlash, updateCastleFlag, create3DLeaderboardSign,
  createDimensionPortal, createNuclearBombMesh, drawPortalSignCanvas,
  createLootBagMesh
} from './visuals.js?v=3';

// --- GAME STATE ---
const state = {
  // Game Flow
  started: false,
  gameOver: false,
  paused: false,
  wave: 1,
  world: 1,
  killCount: 0,
  mathSuccessCount: 0,
  mathTokens: 3,
  killsSinceToken: 0,
  wavesSurvived: 0,
  timeScale: 1.0, // Used for slow-mo inside shop menu
  nextWaveCountdown: 0,
  musicMuted: false,
  playerName: 'Hero',
  castle: null,
  
  // Entities lists
  player: null,
  zombies: [],
  bullets: [],
  defenses: [],
  particles: [],
  lootBags: [],
  activeLootBag: null,
  tempWeaponKey: null,
  tempWeaponWavesLeft: 0,
  
  // Player Stats
  playerSpeed: 0.12,
  playerYVelocity: 0,
  gravity: 0.007,
  jumpForce: 0.18,
  groundY: 0.2,
  
  // Weapons System
  weapons: {
    pistol: { name: 'Pistol', damage: 6, fireRate: 350, ammo: 100, maxAmmo: 100, type: 'bullet', lastFired: 0, unlocked: true },
    smg: { name: 'Rapid SMG', damage: 4, fireRate: 110, ammo: 0, maxAmmo: 120, type: 'bullet', lastFired: 0, unlocked: false },
    shotgun: { name: 'Spread Shotgun', damage: 7, fireRate: 700, ammo: 0, maxAmmo: 24, type: 'shell', lastFired: 0, unlocked: false },
    rifle: { name: 'Assault Rifle', damage: 10, fireRate: 180, ammo: 0, maxAmmo: 90, type: 'incendiary', lastFired: 0, unlocked: false },
    plasma: { name: 'Plasma Rifle', damage: 14, fireRate: 220, ammo: 0, maxAmmo: 40, type: 'plasma', lastFired: 0, unlocked: false },
    rpg: { name: 'RPG Launcher', damage: 75, fireRate: 1200, ammo: 0, maxAmmo: 5, type: 'rocket', lastFired: 0, unlocked: false },
    laser: { name: 'Laser Cannon', damage: 2, fireRate: 35, ammo: 0, maxAmmo: 180, type: 'laser', lastFired: 0, unlocked: false },
    railgun: { name: 'Hyper Railgun', damage: 45, fireRate: 600, ammo: 0, maxAmmo: 30, type: 'railgun_laser', lastFired: 0, unlocked: false },
    disintegrator: { name: 'Quantum Core', damage: 160, fireRate: 1800, ammo: 0, maxAmmo: 3, type: 'disintegrator_core', lastFired: 0, unlocked: false }
  },
  currentWeapon: 'pistol',
  ammoModifiers: {
    piercing: false,   // Bullets pierce 3 enemies
    poison: false,     // Deals damage over time
    explosive: false   // Small explosion on bullet hit
  },
  
  // Defense Placing Mode
  placingDefense: null, // Type of defense currently placing
  hologramMesh: null,
  hologramValid: false,
  
  // Castle Health
  castleMaxHealth: 100,
  castleHealth: 100,
  
  // Interactive Shop Zones
  shops: [
    { name: 'Ammo Depot', type: 'ammo', x: -6, z: -15, color: 0x00f2fe, radius: 4.5 },
    { name: 'The Armory', type: 'armory', x: 0, z: 15, color: 0xff007f, radius: 4.5 },
    { name: 'Castle Defenses', type: 'defenses', x: 10, z: -15, color: 0xffd700, radius: 4.5 },
    { name: 'Castle Health', type: 'health', x: 12, z: 15, color: 0x39ff14, radius: 4.5 }
  ],
  activeShopZone: null,
  
  // Math Challenge Temp
  mathPendingItem: null,
  mathCurrentAnswer: null,
  mathTimerDuration: 15000, // ms
  mathTimerStart: 0,
  mathTimerInterval: null,
  mathOperator: 'add',
  mathChallengeResolved: false,
  mathQuestionsAnswered: 0,
  mathTotalQuestionsNeeded: 5
};

// --- WEB AUDIO SYNTHESIZER ---
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playSound(type) {
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  
  const osc = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();
  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  
  const now = audioCtx.currentTime;
  
  switch(type) {
    case 'shoot':
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(800, now);
      osc.frequency.exponentialRampToValueAtTime(100, now + 0.15);
      gainNode.gain.setValueAtTime(0.08, now);
      gainNode.gain.linearRampToValueAtTime(0.01, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.15);
      break;
    case 'plasma':
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(400, now);
      osc.frequency.exponentialRampToValueAtTime(1000, now + 0.12);
      gainNode.gain.setValueAtTime(0.12, now);
      gainNode.gain.linearRampToValueAtTime(0.01, now + 0.12);
      osc.start(now);
      osc.stop(now + 0.12);
      break;
    case 'rocket':
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(50, now + 0.4);
      gainNode.gain.setValueAtTime(0.15, now);
      gainNode.gain.linearRampToValueAtTime(0.01, now + 0.4);
      osc.start(now);
      osc.stop(now + 0.4);
      break;
    case 'explosion':
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(100, now);
      osc.frequency.linearRampToValueAtTime(10, now + 0.5);
      gainNode.gain.setValueAtTime(0.3, now);
      gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.5);
      osc.start(now);
      osc.stop(now + 0.5);
      break;
    case 'laser':
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1200, now);
      gainNode.gain.setValueAtTime(0.03, now);
      gainNode.gain.linearRampToValueAtTime(0.001, now + 0.05);
      osc.start(now);
      osc.stop(now + 0.05);
      break;
    case 'jump':
      osc.type = 'sine';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(600, now + 0.15);
      gainNode.gain.setValueAtTime(0.06, now);
      gainNode.gain.linearRampToValueAtTime(0.01, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.15);
      break;
    case 'success':
      // double beep chord
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.setValueAtTime(659.25, now + 0.1); // E5
      gainNode.gain.setValueAtTime(0.1, now);
      gainNode.gain.setValueAtTime(0.1, now + 0.1);
      gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.35);
      break;
    case 'fail':
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(130.81, now); // C3
      osc.frequency.linearRampToValueAtTime(85, now + 0.45);
      gainNode.gain.setValueAtTime(0.2, now);
      gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.45);
      osc.start(now);
      osc.stop(now + 0.45);
      break;
    case 'damage':
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(90, now);
      osc.frequency.setValueAtTime(60, now + 0.1);
      gainNode.gain.setValueAtTime(0.15, now);
      gainNode.gain.linearRampToValueAtTime(0.01, now + 0.25);
      osc.start(now);
      osc.stop(now + 0.25);
      break;
  }
}

// --- BACKGROUND MUSIC SYNTHESIZER ---
let musicInterval = null;
let musicStep = 0;

const BASS_NOTES = [
  55.00, 110.00, 55.00, 110.00, 55.00, 110.00, 55.00, 110.00, // Am
  43.65, 87.31, 43.65, 87.31, 43.65, 87.31, 43.65, 87.31,     // F
  65.41, 130.81, 65.41, 130.81, 65.41, 130.81, 65.41, 130.81, // C
  49.00, 98.00, 49.00, 98.00, 49.00, 98.00, 49.00, 98.00      // G
];

const MELODY_NOTES = [
  440.00, 0, 523.25, 0, 659.25, 0, 523.25, 0, // Am
  349.23, 0, 440.00, 0, 523.25, 0, 440.00, 0, // F
  329.63, 0, 392.00, 0, 523.25, 0, 392.00, 0, // C
  293.66, 0, 392.00, 0, 493.88, 0, 392.00, 0  // G
];

function startBackgroundMusic() {
  if (musicInterval) return;
  
  musicStep = 0;
  musicInterval = setInterval(() => {
    if (!state.started || state.gameOver || state.paused || state.musicMuted) return;
    
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    
    const now = audioCtx.currentTime;
    
    // Play deep rhythmic bass notes
    const bassFreq = BASS_NOTES[musicStep % BASS_NOTES.length];
    const bassOsc = audioCtx.createOscillator();
    const bassGain = audioCtx.createGain();
    
    bassOsc.connect(bassGain);
    bassGain.connect(audioCtx.destination);
    
    bassOsc.type = 'triangle';
    bassOsc.frequency.setValueAtTime(bassFreq, now);
    bassGain.gain.setValueAtTime(0.04, now);
    bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    
    bassOsc.start(now);
    bassOsc.stop(now + 0.24);
    
    // Play high melody chime on alternate steps
    if (musicStep % 2 === 0) {
      const melodyFreq = MELODY_NOTES[musicStep % MELODY_NOTES.length];
      if (melodyFreq > 0) {
        const melOsc = audioCtx.createOscillator();
        const melGain = audioCtx.createGain();
        
        melOsc.connect(melGain);
        melGain.connect(audioCtx.destination);
        
        melOsc.type = 'sine';
        melOsc.frequency.setValueAtTime(melodyFreq, now);
        melGain.gain.setValueAtTime(0.015, now);
        melGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        
        melOsc.start(now);
        melOsc.stop(now + 0.42);
      }
    }

    // Play synthetic drum beats (Kick on downbeats, Hi-hat on backbeats)
    if (musicStep % 4 === 0) {
      const kickOsc = audioCtx.createOscillator();
      const kickGain = audioCtx.createGain();
      kickOsc.connect(kickGain);
      kickGain.connect(audioCtx.destination);
      
      kickOsc.type = 'sine';
      kickOsc.frequency.setValueAtTime(130, now);
      kickOsc.frequency.exponentialRampToValueAtTime(30, now + 0.12);
      kickGain.gain.setValueAtTime(0.06, now);
      kickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      
      kickOsc.start(now);
      kickOsc.stop(now + 0.14);
    } else if (musicStep % 4 === 2) {
      const hatOsc = audioCtx.createOscillator();
      const hatGain = audioCtx.createGain();
      hatOsc.connect(hatGain);
      hatGain.connect(audioCtx.destination);
      
      hatOsc.type = 'triangle';
      hatOsc.frequency.setValueAtTime(9000, now);
      hatGain.gain.setValueAtTime(0.015, now);
      hatGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      
      hatOsc.start(now);
      hatOsc.stop(now + 0.06);
    }
    
    musicStep++;
  }, 220);
}

function toggleMusic() {
  state.musicMuted = !state.musicMuted;
  const btn = document.getElementById('musicToggleBtn');
  if (btn) {
    if (state.musicMuted) {
      btn.innerHTML = `<ion-icon name="volume-mute-outline"></ion-icon> MUSIC OFF`;
      btn.classList.add('muted');
    } else {
      btn.innerHTML = `<ion-icon name="volume-medium-outline"></ion-icon> MUSIC ON`;
      btn.classList.remove('muted');
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
    }
  }
}

// --- THREE.JS GRAPHICS SETUP ---
let scene, camera, renderer, visualEnv;
let laserLine, laserPositionsArray, targetDot;
let cachedFloatingIcons = [];
let cachedPortalNode = null;
let cachedPortalDisc = null;
let cachedPortalSwirls = [];
let cachedPortalLight = null;
let activeNuke = null;
let shakeTime = 0;
let shakeIntensity = 0;
let isMouseFireHeld = false;
let isPauseMenuOpen = false;
let smoothedFps = 60;
let fpsDomTimer = 0;

// Touch Twin-Stick State
const touchState = {
  enabled: ('ontouchstart' in window) || (navigator.maxTouchPoints > 0),
  forced: false,
  moveX: 0,
  moveZ: 0,
  aimX: 0,
  aimZ: 0,
  firing: false
};

const WEAPON_ORDER = [
  { key: 'pistol', short: '1:PST' },
  { key: 'smg', short: '2:SMG' },
  { key: 'shotgun', short: '3:SHT' },
  { key: 'rifle', short: '4:RFL' },
  { key: 'plasma', short: '5:PLS' },
  { key: 'rpg', short: '6:RPG' },
  { key: 'laser', short: '7:LSR' },
  { key: 'railgun', short: '8:RLG' },
  { key: 'disintegrator', short: '9:QNT' }
];
const keys = {
  w: false, a: false, s: false, d: false,
  keyW: false, keyA: false, keyS: false, keyD: false,
  arrowUp: false, arrowDown: false, arrowLeft: false, arrowRight: false,
  space: false, shift: false, n: false, b: false, l: false, v: false, u: false
};
let fpsMouseDeltaX = 0;
let lastInputDevice = 'mouse'; // 'mouse' | 'gamepad' | 'touch'

const gamepadState = {
  moveX: 0,
  moveUp: 0,
  aimX: 0,
  aimUp: 0,
  firing: false
};
const gamepadCalibration = new Map();

const mouse = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
let groundRaycastTarget = new THREE.Vector3();

// Castle Position
const CASTLE_X = 35;
const CASTLE_Z = 0;
const CASTLE_RADIUS = 4.5;

const CAMERA_MODES = {
  iso:    { label: 'Iso',    position: new THREE.Vector3(20, 38, 42),   lookAt: new THREE.Vector3(8, 1, 0), follow: false },
  top:    { label: 'Top',    position: new THREE.Vector3(10, 52, 0.01), lookAt: new THREE.Vector3(10, 0, 0), follow: false },
  wide:   { label: 'Wide',   position: new THREE.Vector3(10, 28, 48),   lookAt: new THREE.Vector3(10, 0, 0), follow: false },
  hero:   { label: 'Follow', position: new THREE.Vector3(0, 14, 26),    lookAt: null, follow: true, offset: new THREE.Vector3(0, 12, 16) },
  fps:    { label: 'FPS',    position: null,  lookAt: null, follow: true, offset: new THREE.Vector3(0, 1.3, 0.25) }
};
let activeCameraMode = 'iso';

// DOM Elements
const startScreen = document.getElementById('startScreen');
const gameOverScreen = document.getElementById('gameOverScreen');
const hud = document.getElementById('hud');
const shopModal = document.getElementById('shopModal');
const mathModal = document.getElementById('mathModal');
const closeShopBtn = document.getElementById('closeShopBtn');
const opButtons = document.querySelectorAll('.op-btn');
const shopItemsGrid = document.getElementById('shopItemsGrid');
const mathEquation = document.getElementById('mathEquation');
const mathAnswerInput = document.getElementById('mathAnswerInput');
const mathForm = document.getElementById('mathForm');
const mathTimer = document.getElementById('mathTimer');
const mathFeedback = document.getElementById('mathFeedback');
const mathPendingItemName = document.getElementById('mathPendingItemName');
const proximityIndicator = document.getElementById('proximityIndicator');
const nearbyShopName = document.getElementById('nearbyShopName');
const waveSkipModal = document.getElementById('waveSkipModal');
const waveSkipForm = document.getElementById('waveSkipForm');
const waveSkipInput = document.getElementById('waveSkipInput');
const closeWaveSkipBtn = document.getElementById('closeWaveSkipBtn');
let rightClickedButton = null;
let typedCheatSequence = '';

// --- GLOBAL CLOUD LEADERBOARDS & AUTO-SAVE PERSISTENCE ---
let currentLeaderboardTab = 'waves';
let liveLeaderboardsCache = {
  online: false,
  loading: true,
  waves: [],
  kills: [],
  math: []
};

function setCloudBadgeState(status) {
  const badges = [
    document.getElementById('lbCloudBadgeStart'),
    document.getElementById('lbCloudBadgeEnd')
  ];
  for (const b of badges) {
    if (!b) continue;
    b.classList.remove('online', 'offline');
    if (status === 'online') {
      b.classList.add('online');
      b.textContent = '🌐 GLOBAL LIVE';
    } else if (status === 'offline') {
      b.classList.add('offline');
      b.textContent = '💾 LOCAL MODE';
    } else {
      b.textContent = '🌐 SYNCING...';
    }
  }
}

async function refreshGlobalLeaderboardData() {
  setCloudBadgeState('syncing');
  const result = await fetchGlobalLeaderboards();
  liveLeaderboardsCache = {
    online: result.online,
    loading: false,
    waves: result.waves || [],
    kills: result.kills || [],
    math: result.math || []
  };
  setCloudBadgeState(result.online ? 'online' : 'offline');
  renderLeaderboards();
  const heroInput = document.getElementById('playerNameInput');
  if (heroInput && (!state.started || state.gameOver)) {
    validateHeroNameUI(heroInput.value, false);
  }
}

async function updateLeaderboards(playerName, waves, kills, math) {
  setCloudBadgeState('syncing');
  const result = await submitGlobalScores(playerName, waves, kills, math);
  liveLeaderboardsCache = {
    online: result.online,
    loading: false,
    waves: result.waves || [],
    kills: result.kills || [],
    math: result.math || []
  };
  setCloudBadgeState(result.online ? 'online' : 'offline');
  renderLeaderboards();
}

function buildRunSaveSnapshot() {
  const weaponsSnap = {};
  for (const k of Object.keys(state.weapons)) {
    weaponsSnap[k] = {
      unlocked: Boolean(state.weapons[k].unlocked),
      ammo: state.weapons[k].ammo
    };
  }
  const defensesSnap = state.defenses.map(d => ({
    type: d.type,
    health: d.health,
    x: d.type === 'soldier' ? d.originX : d.mesh.position.x,
    z: d.type === 'soldier' ? d.originZ : d.mesh.position.z
  }));
  return {
    wave: state.wave,
    wavesSurvived: state.wavesSurvived,
    world: state.world,
    killCount: state.killCount,
    killsSinceToken: state.killsSinceToken,
    mathSuccessCount: state.mathSuccessCount,
    mathTokens: state.mathTokens,
    castleMaxHealth: state.castleMaxHealth,
    castleHealth: state.castleHealth,
    currentWeapon: state.currentWeapon,
    tempWeaponKey: state.tempWeaponKey,
    tempWeaponWavesLeft: state.tempWeaponWavesLeft,
    ammoModifiers: { ...state.ammoModifiers },
    weapons: weaponsSnap,
    defenses: defensesSnap
  };
}

function autoSaveCurrentRun(syncLeaderboardToo = false) {
  if (!state.started || state.gameOver) return;
  const snap = buildRunSaveSnapshot();
  savePlayerRunProgress(state.playerName, snap);
  if (syncLeaderboardToo && (state.wavesSurvived > 0 || state.killCount > 0 || state.mathSuccessCount > 0)) {
    updateLeaderboards(state.playerName, state.wavesSurvived, state.killCount, state.mathSuccessCount);
  }
}

function restoreRunFromSnapshot(snap) {
  resetEngine();
  state.wave = Math.max(1, Number(snap.wave) || 1);
  state.wavesSurvived = Math.max(0, Number(snap.wavesSurvived) || (state.wave - 1));
  state.killCount = Math.max(0, Number(snap.killCount) || 0);
  state.killsSinceToken = Math.max(0, Number(snap.killsSinceToken) || 0);
  state.mathSuccessCount = Math.max(0, Number(snap.mathSuccessCount) || 0);
  state.mathTokens = Math.max(0, Number(snap.mathTokens) ?? 3);
  state.castleMaxHealth = Math.max(100, Number(snap.castleMaxHealth) || 100);
  state.castleHealth = Math.max(1, Math.min(state.castleMaxHealth, Number(snap.castleHealth) || 100));
  state.tempWeaponKey = snap.tempWeaponKey || null;
  state.tempWeaponWavesLeft = Number(snap.tempWeaponWavesLeft) || 0;

  if (snap.ammoModifiers) {
    state.ammoModifiers.piercing = Boolean(snap.ammoModifiers.piercing);
    state.ammoModifiers.poison = Boolean(snap.ammoModifiers.poison);
    state.ammoModifiers.explosive = Boolean(snap.ammoModifiers.explosive);
  }

  if (snap.weapons) {
    for (const k of Object.keys(snap.weapons)) {
      if (state.weapons[k]) {
        state.weapons[k].unlocked = Boolean(snap.weapons[k].unlocked);
        state.weapons[k].ammo = Number(snap.weapons[k].ammo) || 0;
      }
    }
  }
  state.weapons.pistol.unlocked = true;
  if (state.weapons.pistol.ammo <= 0) state.weapons.pistol.ammo = 25;

  if (snap.currentWeapon && state.weapons[snap.currentWeapon]?.unlocked && state.weapons[snap.currentWeapon].ammo > 0) {
    state.currentWeapon = snap.currentWeapon;
  } else {
    state.currentWeapon = 'pistol';
  }

  if (Number(snap.world) === 2) {
    transitionToWorld2();
  }

  if (Array.isArray(snap.defenses)) {
    for (const d of snap.defenses) {
      if (!d || !d.type || d.health <= 0) continue;
      const mesh = createDefenseMesh(d.type);
      mesh.position.set(Number(d.x) || 20, 0, Number(d.z) || 0);
      scene.add(mesh);
      state.defenses.push({
        mesh,
        type: d.type,
        health: Number(d.health) || 50,
        originX: Number(d.x) || 20,
        originZ: Number(d.z) || 0,
        angle: Math.random() * Math.PI * 2,
        lastShoot: 0
      });
    }
  }

  updatePortalSign();
  updateHUD();
  updateStartWaveButton();
  showNotification(`Resumed saved run at Wave ${state.wave}!`);
}

let activeCandidateSave = null;
let heroValidationSeq = 0;

async function validateHeroNameUI(rawName, forceRefresh = false) {
  const seq = ++heroValidationSeq;
  const inputEl = document.getElementById('playerNameInput');
  const statusEl = document.getElementById('heroNameStatus');
  const startBtn = document.getElementById('startGameBtn');
  const contBtn = document.getElementById('continueGameBtn');

  const clean = (rawName || '').trim();
  if (!clean || clean.length < 2) {
    if (inputEl) inputEl.classList.remove('input-available', 'input-taken');
    if (statusEl) {
      statusEl.className = 'name-status-hint';
      statusEl.textContent = 'Enter a unique Hero Name (2–16 characters)';
    }
    if (startBtn) startBtn.classList.add('btn-blocked');
    if (contBtn) contBtn.style.display = 'none';
    activeCandidateSave = null;
    return { available: false, status: 'too_short' };
  }

  if (statusEl && forceRefresh) {
    statusEl.className = 'name-status-hint';
    statusEl.textContent = `Checking "${clean}"...`;
  }

  const check = await checkHeroNameAvailability(clean, { forceRefresh });
  if (seq !== heroValidationSeq) return check;

  if (inputEl) {
    inputEl.classList.toggle('input-available', check.available);
    inputEl.classList.toggle('input-taken', check.status === 'taken');
  }
  if (statusEl) {
    statusEl.className = 'name-status-hint ' + (
      check.status === 'owned_by_me' ? 'owned'
        : (check.available ? 'available' : (check.status === 'taken' ? 'taken' : ''))
    );
    statusEl.textContent = check.message;
  }
  if (startBtn) {
    startBtn.classList.toggle('btn-blocked', !check.available);
  }

  if (check.available) {
    await refreshContinueButtonForHero(clean);
  } else {
    activeCandidateSave = null;
    if (contBtn) contBtn.style.display = 'none';
  }

  return check;
}

async function refreshContinueButtonForHero(heroName) {
  const btn = document.getElementById('continueGameBtn');
  const lbl = document.getElementById('continueGameLabel');
  if (!btn || !lbl) return;

  const clean = (heroName || '').trim();
  if (clean.length < 2) {
    activeCandidateSave = null;
    btn.style.display = 'none';
    return;
  }

  // Only show Continue if this browser actually has a local save or stored session for this Hero Name
  const hasOwnedSession = Boolean(getStoredHeroUserId(clean));
  let saved = getLocalSavedRun(clean);
  if (saved && saved.wave >= 1) {
    activeCandidateSave = saved;
    lbl.textContent = `CONTINUE WAVE ${saved.wave} (${clean.toUpperCase()})`;
    btn.style.display = 'inline-flex';
  } else {
    activeCandidateSave = null;
    btn.style.display = 'none';
  }

  if (!hasOwnedSession) return;

  const cloudSaved = await syncCloudSavedRun(clean);
  const currentInput = (document.getElementById('playerNameInput')?.value || '').trim();
  if (currentInput.toLowerCase() !== clean.toLowerCase()) return;

  if (cloudSaved && cloudSaved.wave >= 1) {
    activeCandidateSave = cloudSaved;
    lbl.textContent = `CONTINUE WAVE ${cloudSaved.wave} (${clean.toUpperCase()})`;
    btn.style.display = 'inline-flex';
  }
}

function renderLeaderboards() {
  const wavesData = liveLeaderboardsCache.waves || [];
  const killsData = liveLeaderboardsCache.kills || [];
  const mathData = liveLeaderboardsCache.math || [];

  const startList = document.getElementById('startLeaderboardList');
  const gameOverList = document.getElementById('gameOverLeaderboardList');

  const buildHTML = (data, category) => {
    if (liveLeaderboardsCache.loading) {
      return '<div class="leaderboard-empty">Connecting to Global Hall of Fame...</div>';
    }
    if (!data || data.length === 0) {
      return '<div class="leaderboard-empty">No global scores yet — be the first Commander on the board!</div>';
    }

    let html = '<table class="leaderboard-table">';
    html += `
      <thead>
        <tr>
          <th style="width: 18%; text-align: center;">Rank</th>
          <th style="width: 50%; text-align: left;">Hero</th>
          <th style="width: 32%; text-align: right;">Score</th>
        </tr>
      </thead>
      <tbody>
    `;

    const myActiveName = (state.playerName || document.getElementById('playerNameInput')?.value || '').trim();
    const myUserId = getStoredHeroUserId(myActiveName);
    const myNameLower = myActiveName.toLowerCase();

    data.forEach((entry, index) => {
      const rank = index + 1;
      let rankClass = '';
      let rankDisplay = rank;

      if (rank === 1) { rankClass = 'rank-1'; rankDisplay = '🏆'; }
      else if (rank === 2) { rankClass = 'rank-2'; rankDisplay = '🥈'; }
      else if (rank === 3) { rankClass = 'rank-3'; rankDisplay = '🥉'; }

      let scoreColorClass = 'text-cyan';
      if (category === 'kills') scoreColorClass = 'text-red';
      else if (category === 'math') scoreColorClass = 'text-green';

      let suffix = category === 'waves' ? (entry.score === 1 ? ' wave' : ' waves')
        : (category === 'kills' ? (entry.score === 1 ? ' kill' : ' kills') : ' math');

      const isMe = entry.playerId
        ? Boolean(myUserId && entry.playerId === myUserId)
        : Boolean(myNameLower && entry.name.trim().toLowerCase() === myNameLower);
      const rowStyle = isMe ? ' style="background: rgba(0, 242, 254, 0.12);"' : '';

      html += `
        <tr class="leaderboard-row"${rowStyle}>
          <td class="leaderboard-rank ${rankClass}">${rankDisplay}</td>
          <td class="leaderboard-name">
            <span class="hero-name">${escapeHTML(entry.name)}${isMe ? ' ★' : ''}</span>
            <span class="hero-date">${escapeHTML(entry.date || 'Global')}</span>
          </td>
          <td class="leaderboard-score ${scoreColorClass}">${entry.score}${suffix}</td>
        </tr>
      `;
    });

    html += '</tbody></table>';
    return html;
  };

  const activeData = currentLeaderboardTab === 'waves' ? wavesData : (currentLeaderboardTab === 'kills' ? killsData : mathData);

  if (startList) startList.innerHTML = buildHTML(activeData, currentLeaderboardTab);
  if (gameOverList) gameOverList.innerHTML = buildHTML(activeData, currentLeaderboardTab);
  update3DLeaderboards();
}

function drawLeaderboardCanvas(category, data) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Background - slate wood board
  ctx.fillStyle = '#1e140d'; // dark wood background
  ctx.fillRect(0, 0, 512, 512);

  // Wooden inner borders
  ctx.strokeStyle = '#5c3d24'; // brown board border
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 498, 498);

  ctx.strokeStyle = '#ffd700'; // thin gold interior border for premium look
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, 476, 476);

  // Title
  ctx.textAlign = 'center';
  ctx.font = 'bold 16px "Orbitron", sans-serif';
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillText('HALL OF FAME', 258, 36);
  ctx.fillStyle = '#bfa38a'; // gold wood trim color
  ctx.fillText('HALL OF FAME', 256, 34);

  // Category Title
  ctx.font = 'bold 28px "Orbitron", sans-serif';
  
  let title = 'TOP SURVIVORS';
  let color = '#00f2fe'; // cyan
  if (category === 'kills') {
    title = 'ZOMBIE SLAYERS';
    color = '#ff007f'; // pink
  } else if (category === 'math') {
    title = 'MATH MASTERS';
    color = '#39ff14'; // green
  }

  // Draw Title shadow & text
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillText(title, 258, 72);
  ctx.fillStyle = color;
  ctx.fillText(title, 256, 70);

  // Headers
  ctx.font = 'bold 20px "Montserrat", sans-serif';
  ctx.fillStyle = '#bfa38a';
  ctx.textAlign = 'left';
  ctx.fillText('RK', 35, 110);
  ctx.fillText('HERO', 110, 110);
  ctx.textAlign = 'right';
  ctx.fillText('SCORE', 475, 110);

  // Header Divider
  ctx.strokeStyle = '#4a2c11';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(35, 122);
  ctx.lineTo(475, 122);
  ctx.stroke();

  // Top 10 data rows
  ctx.font = 'bold 20px "Montserrat", sans-serif';
  let y = 160;
  for (let i = 0; i < 10; i++) {
    const entry = data[i];
    
    // Draw rank
    ctx.textAlign = 'center';
    let rankText = (i + 1).toString();
    if (i === 0) { ctx.fillStyle = '#ffd700'; rankText = '🏆'; }
    else if (i === 1) { ctx.fillStyle = '#c0c0c0'; rankText = '🥈'; }
    else if (i === 2) { ctx.fillStyle = '#cd7f32'; rankText = '🥉'; }
    else { ctx.fillStyle = '#a08070'; }
    ctx.fillText(rankText, 50, y);

    if (entry) {
      // Name
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      // Truncate name if it's too long
      const displayName = entry.name.length > 12 ? entry.name.substring(0, 10) + '..' : entry.name;
      ctx.fillText(displayName, 110, y);

      // Score
      ctx.textAlign = 'right';
      ctx.fillStyle = color;
      ctx.fillText(entry.score.toString(), 475, y);
    } else {
      // Empty slot placeholder
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillText('---', 110, y);
      ctx.textAlign = 'right';
      ctx.fillText('-', 475, y);
    }
    
    y += 33; // row height spacing
  }

  return canvas;
}

function update3DLeaderboards() {
  if (!state.leaderboardSigns) return;

  const wavesData = liveLeaderboardsCache.waves || [];
  const killsData = liveLeaderboardsCache.kills || [];
  const mathData = liveLeaderboardsCache.math || [];

  state.leaderboardSigns.forEach(sign => {
    const category = sign.userData.category;
    const data = category === 'waves' ? wavesData : (category === 'kills' ? killsData : mathData);
    const canvas = drawLeaderboardCanvas(category, data);
    const tex = new THREE.CanvasTexture(canvas);

    if (sign.userData.faceMat.map) {
      sign.userData.faceMat.map.dispose();
    }

    sign.userData.faceMat.map = tex;
    sign.userData.faceMat.needsUpdate = true;
  });
}

function escapeHTML(str) {
  return str.replace(/[&<>'"]/g, 
    tag => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    }[tag] || tag)
  );
}

function setupLeaderboardTabs() {
  document.body.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('.tab-btn');
    if (!tabBtn) return;

    const tab = tabBtn.dataset.tab;
    if (!tab) return;

    currentLeaderboardTab = tab;

    // Update active class on all buttons matching this tab on both screens
    const allTabBtns = document.querySelectorAll('.tab-btn');
    allTabBtns.forEach(btn => {
      if (btn.dataset.tab === tab) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    renderLeaderboards();
  });
}

// WebGL Initialization
function initEngine() {
  const container = document.getElementById('gameCanvas');
  setupLeaderboardTabs();

  // Restore last Hero Name (if owned on this device) & kick off live global leaderboard check
  const playerNameInput = document.getElementById('playerNameInput');
  const savedHero = getLastHeroName();
  if (playerNameInput && savedHero) {
    playerNameInput.value = savedHero;
  }
  state.playerName = (playerNameInput?.value || savedHero || '').trim();

  renderLeaderboards();
  refreshGlobalLeaderboardData();
  validateHeroNameUI(state.playerName, false);

  // Auto-refresh Global Hall of Fame every 30s while on Main Menu or Game Over screen
  setInterval(() => {
    if (!state.started || state.gameOver) {
      refreshGlobalLeaderboardData();
    }
  }, 30000);

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x4a6a8a, 0.01);

  // Spawn 3D wooden signboards mounted on the sides (West and East walls)
  state.leaderboardSigns = [];
  const signboardCategories = ['waves', 'kills', 'math'];
  signboardCategories.forEach((cat) => {
    const sign = create3DLeaderboardSign(cat);
    if (cat === 'waves') {
      // West wall
      sign.position.set(-47.18, 2.2, -8);
      sign.rotation.y = Math.PI / 2; // face East
    } else if (cat === 'kills') {
      // East wall - North-ish
      sign.position.set(47.18, 2.2, -8);
      sign.rotation.y = -Math.PI / 2; // face West
    } else {
      // East wall - South-ish
      sign.position.set(47.18, 2.2, 8);
      sign.rotation.y = -Math.PI / 2; // face West
    }
    scene.add(sign);
    state.leaderboardSigns.push(sign);
  });

  camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 800);
  applyCameraMode('iso', true);

  renderer = new THREE.WebGLRenderer({ canvas: container, antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // Fast, crisp hardware PCF shadows (2.5x faster than PCFSoftShadowMap!)

  visualEnv = createVisualEnvironment(scene, renderer);
  createEnhancedFloor(scene, visualEnv);
  registerEnvProps(visualEnv, scatterEnvironmentProps(scene, 'summer', state.shops, CASTLE_X, CASTLE_Z));
  createEnhancedBoundaries(scene);
  cachedPortalNode = createDimensionPortal(scene);
  cachedPortalDisc = cachedPortalNode.getObjectByName('portalDisc');
  cachedPortalSwirls = [0, 1, 2].map(i => cachedPortalNode.getObjectByName(`swirlDetail_${i}`));
  cachedPortalLight = cachedPortalNode.children.find(c => c.isPointLight);

  cachedFloatingIcons = [];
  state.shops.forEach((shop, idx) => {
    // Only add real-time PointLights on 2 diagonal shops so total fragment PointLights stays ultra-lean!
    if (idx % 2 === 0) {
      const light = new THREE.PointLight(shop.color, 1.1, 18);
      light.position.set(shop.x, 4, shop.z);
      scene.add(light);
    }
    const shopModel = createEnhancedShopModel(shop);
    const icon = shopModel.getObjectByName('floatingIcon');
    if (icon) cachedFloatingIcons.push(icon);
    scene.add(shopModel);
    scene.add(createShopGroundRing(shop));
  });

  state.castle = createEnhancedCastle(CASTLE_X, CASTLE_Z, CASTLE_RADIUS);
  castleShieldMesh = state.castle.shieldMesh;
  scene.add(state.castle.group);

  // Create zero-allocation laser sight line (pre-allocated Float32Array updated in-place!)
  laserPositionsArray = new Float32Array(6);
  const laserGeo = new THREE.BufferGeometry();
  laserGeo.setAttribute('position', new THREE.BufferAttribute(laserPositionsArray, 3));
  const laserMat = new THREE.LineBasicMaterial({ color: 0x00f2fe, transparent: true, opacity: 0.48 });
  laserLine = new THREE.Line(laserGeo, laserMat);
  laserLine.frustumCulled = false;
  scene.add(laserLine);

  // Create target dot indicator on floor
  const dotGeo = new THREE.RingGeometry(0.1, 0.2, 16);
  const dotMat = new THREE.MeshBasicMaterial({ color: 0xff0055, side: THREE.DoubleSide, transparent: true, opacity: 0.8 });
  targetDot = new THREE.Mesh(dotGeo, dotMat);
  targetDot.rotation.x = -Math.PI / 2;
  targetDot.position.y = 0.05;
  scene.add(targetDot);

  createPlayer();
  updatePortalSign();

  window.addEventListener('resize', onWindowResize);
  
  // Safeguard: redraw leaderboards after 1 second to ensure custom fonts are loaded and texture renders perfectly
  setTimeout(() => {
    renderLeaderboards();
  }, 1000);
}

let castleShieldMesh;

function createPlayer() {
  const playerGroup = createDetailedPlayer();
  playerGroup.position.set(28, state.groundY, 0);
  scene.add(playerGroup);
  state.player = playerGroup;
  updatePlayerVisibility();
}

function updatePlayerVisibility() {
  if (!state.player) return;
  const isFPS = (activeCameraMode === 'fps');
  state.player.traverse(child => {
    if (
      child.name === 'playerHead' ||
      child.name === 'playerHelmet' ||
      child.name === 'playerVisor' ||
      child.name === 'playerTorso' ||
      child.name === 'playerVest'
    ) {
      child.visible = !isFPS;
    }
  });
}

function syncPlayerWeaponModel() {
  if (!state.player) return;
  if (state.player.userData.currentWeaponKey !== state.currentWeapon) {
    swapPlayerWeapon(state.player, state.currentWeapon);
  }
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function updateCursorState() {
  const isPlaying = state.started && !state.gameOver && !state.paused && 
                    !shopModal.classList.contains('active') && 
                    !mathModal.classList.contains('active');
  document.body.classList.toggle('game-active', isPlaying);
  const crosshair = document.getElementById('fpsCrosshair');
  if (crosshair) {
    crosshair.style.display = isPlaying ? 'block' : 'none';
  }
}

function applyCameraMode(modeKey, instant = false) {
  const mode = CAMERA_MODES[modeKey];
  if (!mode || !camera) return;
  activeCameraMode = modeKey;
  if (!mode.follow) {
    camera.position.copy(mode.position);
    camera.lookAt(mode.lookAt);
  }
  document.querySelectorAll('.cam-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.cam === modeKey);
  });

  // Update cursor state and crosshair visibility
  updateCursorState();

  // Update player parts visibility (hide head/torso in FPS mode to prevent camera clipping)
  updatePlayerVisibility();
}

function updateCamera(dt) {
  const mode = CAMERA_MODES[activeCameraMode];
  if (!mode) return;
  
  if (activeCameraMode === 'fps' && state.player) {
    // Put camera at player head
    const headPos = state.player.position.clone().add(new THREE.Vector3(0, 1.3, 0));
    // Offset slightly forward in player's forward direction
    const forward = new THREE.Vector3(0, 0, 0.25).applyAxisAngle(new THREE.Vector3(0, 1, 0), state.player.rotation.y);
    camera.position.copy(headPos).add(forward);
    // Look towards the ground target but at chest height (0.9) to keep view horizontal
    camera.lookAt(groundRaycastTarget.x, 0.9, groundRaycastTarget.z);
  } else if (mode.follow && state.player) {
    const target = state.player.position.clone();
    const offset = mode.offset.clone();
    // Keep 'hero' follow camera stable by NOT applying yaw rotation
    if (activeCameraMode !== 'hero') {
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), state.player.rotation.y);
    }
    const desired = target.clone().add(offset);
    camera.position.lerp(desired, Math.min(1, dt * 0.004));
    camera.lookAt(target.x, target.y + 1, target.z);
  }

  // Apply camera shake if active
  if (shakeTime > 0) {
    shakeTime -= dt;
    // Decay shake intensity over time (linear decay based on 3.0s duration)
    const factor = Math.max(0, shakeTime / 3000);
    const dx = (Math.random() - 0.5) * shakeIntensity * factor;
    const dy = (Math.random() - 0.5) * shakeIntensity * factor;
    const dz = (Math.random() - 0.5) * shakeIntensity * factor;
    camera.position.x += dx;
    camera.position.y += dy;
    camera.position.z += dz;
  }
}

function updateStartWaveButton() {
  const btn = document.getElementById('startWaveBtn');
  if (!btn) return;
  const show = state.started && !state.gameOver && !state.paused && !waveInProgress && !state.placingDefense;
  btn.classList.toggle('visible', show);
  
  // Hide the controls hint when start wave button is active, avoiding overlay clutter
  const controlsHint = document.querySelector('.hud-controls-hint');
  if (controlsHint) {
    controlsHint.style.display = show ? 'none' : 'block';
  }

  if (state.nextWaveCountdown > 0) {
    btn.innerHTML = `<ion-icon name="skull-outline"></ion-icon> START WAVE ${state.wave} (${Math.ceil(state.nextWaveCountdown / 1000)}s)`;
  } else {
    btn.innerHTML = `<ion-icon name="skull-outline"></ion-icon> START WAVE ${state.wave}`;
  }
}

// --- PLAYER CONTROLS / INPUTS ---
window.addEventListener('keydown', e => {
  if (!state.started || state.gameOver) return;
  
  // Pause override / Close active modals
  if (e.key === 'Escape') {
    if (waveSkipModal && waveSkipModal.classList.contains('active')) {
      closeWaveSkipModal();
      return;
    }
    if (shopModal.classList.contains('active')) {
      closeShop();
      return;
    }
    if (mathModal.classList.contains('active')) {
      closeMathChallenge();
      return;
    }
    if (state.placingDefense) {
      cancelDefensePlacement(true);
      return;
    }
    togglePauseMenu();
    return;
  }

  // Bypass other gameplay key binds if typing in an input
  if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) {
    return;
  }

  // Check shop right-click cheat sequence
  if (rightClickedButton) {
    if (['3', '6', '0'].includes(e.key)) {
      typedCheatSequence += e.key;
      if (typedCheatSequence === '360') {
        triggerInstantBuy(rightClickedButton);
        rightClickedButton = null;
        typedCheatSequence = '';
      }
      e.preventDefault();
      return;
    } else {
      typedCheatSequence = '';
    }
  }

  const key = e.key.toLowerCase();
  
  // Track keys pressed
  keys[key] = true;
  if (key === 'l') keys.l = true;
  if (key === 'v') keys.v = true;
  if (key === 'u') keys.u = true;

  // L + V + U Warp Cheat
  if (keys.l && keys.v && keys.u) {
    keys.l = false;
    keys.v = false;
    keys.u = false;
    openWaveSkipModal();
    return;
  }

  if (key === 'w') keys.keyW = true;
  if (key === 'a') keys.keyA = true;
  if (key === 's') keys.keyS = true;
  if (key === 'd') keys.keyD = true;
  if (key === 'arrowup' || key === 'up') keys.arrowUp = true;
  if (key === 'arrowdown' || key === 'down') keys.arrowDown = true;
  if (key === 'arrowleft' || key === 'left') keys.arrowLeft = true;
  if (key === 'arrowright' || key === 'right') keys.arrowRight = true;

  if (key === 'w' || key === 'arrowup' || key === 'up') {
    keys.w = true;
    e.preventDefault();
  }
  if (key === 'a' || key === 'arrowleft' || key === 'left') {
    keys.a = true;
    e.preventDefault();
  }
  if (key === 's' || key === 'arrowdown' || key === 'down') {
    keys.s = true;
    e.preventDefault();
  }
  if (key === 'd' || key === 'arrowright' || key === 'right') {
    keys.d = true;
    e.preventDefault();
  }
  
  // Shift key to Jump
  if (e.key === 'Shift') {
    keys.shift = true;
    if (state.player && state.player.position.y <= state.groundY + 0.05) {
      state.playerYVelocity = state.jumpForce;
      playSound('jump');
    }
    e.preventDefault();
  }

  // Spacebar to Shoot
  if (key === ' ' || key === 'spacebar') {
    keys.space = true;
    e.preventDefault();
    attemptFire();
  }
  
  // Number keys 1-9 for manual weapon switching
  if (['1', '2', '3', '4', '5', '6', '7', '8', '9'].includes(e.key)) {
    const wpnKeys = ['pistol', 'smg', 'shotgun', 'rifle', 'plasma', 'rpg', 'laser', 'railgun', 'disintegrator'];
    const idx = parseInt(e.key) - 1;
    if (idx >= 0 && idx < wpnKeys.length) {
      const wName = wpnKeys[idx];
      const w = state.weapons[wName];
      if (w) {
        if (w.unlocked && w.ammo > 0) {
          state.currentWeapon = wName;
          updateHUD();
          showNotification(`Equipped ${w.name}`);
        } else if (!w.unlocked) {
          showNotification(`${w.name} is locked! Unlock it in the shop first.`);
        } else if (w.ammo <= 0) {
          showNotification(`${w.name} is out of ammo! Purchase a refill in the shop.`);
        }
      }
    }
  }
  
  if (key === 'e') {
    if (state.activeLootBag) {
      openLootBag(state.activeLootBag);
    } else if (state.activeShopZone && !shopModal.classList.contains('active' ) && !mathModal.classList.contains('active')) {
      openShop(state.activeShopZone);
    } else if (shopModal.classList.contains('active')) {
      closeShop();
    }
  }
  
  if (key === 'm') {
    toggleMusic();
  }

  if (key === 'p') {
    if (!shopModal.classList.contains('active') && !mathModal.classList.contains('active')) {
      togglePauseMenu();
    }
  }

  if (key === 'q') {
    cycleUnlockedWeapon();
  }

  if (key === 'v' && !keys.l && !keys.u) {
    const camOrder = ['iso', 'top', 'wide', 'hero', 'fps'];
    const nextCam = camOrder[(camOrder.indexOf(activeCameraMode) + 1) % camOrder.length];
    applyCameraMode(nextCam, true);
  }

  if (key === 'n') {
    keys.n = true;
    checkNuclearCheat();
  }
  if (key === 'b') {
    keys.b = true;
    checkNuclearCheat();
  }
});

window.addEventListener('keyup', e => {
  const key = e.key.toLowerCase();
  keys[key] = false;
  if (key === 'w') keys.keyW = false;
  if (key === 'a') keys.keyA = false;
  if (key === 's') keys.keyS = false;
  if (key === 'd') keys.keyD = false;
  if (key === 'arrowup' || key === 'up') keys.arrowUp = false;
  if (key === 'arrowdown' || key === 'down') keys.arrowDown = false;
  if (key === 'arrowleft' || key === 'left') keys.arrowLeft = false;
  if (key === 'arrowright' || key === 'right') keys.arrowRight = false;

  keys.w = Boolean(keys.keyW || keys.arrowUp);
  keys.s = Boolean(keys.keyS || keys.arrowDown);
  keys.a = Boolean(keys.keyA || keys.arrowLeft);
  keys.d = Boolean(keys.keyD || keys.arrowRight);

  if (key === ' ' || key === 'spacebar') keys.space = false;
  if (e.key === 'Shift') keys.shift = false;
  if (key === 'n') keys.n = false;
  if (key === 'b') keys.b = false;
  if (key === 'l') keys.l = false;
  if (key === 'v') keys.v = false;
  if (key === 'u') keys.u = false;
});

// Update pointer vector for raycasting and position aiming crosshair
window.addEventListener('mousemove', e => {
  const dx = e.movementX || 0;
  const dy = e.movementY || 0;
  if (Math.abs(dx) + Math.abs(dy) > 1) {
    lastInputDevice = 'mouse';
  }
  fpsMouseDeltaX += dx;

  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;

  const crosshair = document.getElementById('fpsCrosshair');
  if (crosshair) {
    crosshair.style.left = e.clientX + 'px';
    crosshair.style.top = e.clientY + 'px';
  }
});

// Firing Weapon & Hold-to-Fire on Canvas (ignores clicks on HUD buttons/modals!)
window.addEventListener('mousedown', e => {
  if (!state.started || state.gameOver || state.paused) return;
  if (e.button === 0) {
    // Ignore clicks on UI buttons, cards, or inputs
    if (e.target && e.target.id !== 'gameCanvas') return;

    if (state.placingDefense) {
      if (state.hologramValid) {
        deployPlacedDefense();
      }
      return;
    }

    isMouseFireHeld = true;
    attemptFire();
  }
});

window.addEventListener('mouseup', e => {
  if (e.button === 0) {
    isMouseFireHeld = false;
  }
});
window.addEventListener('blur', () => {
  isMouseFireHeld = false;
  for (const k in keys) keys[k] = false;
});

function attemptFire() {
  if (!state.started || state.gameOver || state.paused) return;

  const now = Date.now();
  const weapon = state.weapons[state.currentWeapon];
  
  // Rate of fire check
  if (now - weapon.lastFired < weapon.fireRate) return;
  
  // Ammo check
  if (weapon.ammo <= 0) {
    // Equip basic pistol automatically if out of ammo
    state.currentWeapon = 'pistol';
    updateHUD();
    return;
  }
  
  weapon.lastFired = now;
  
  // Consume ammo
  if (weapon.ammo !== Infinity) {
    weapon.ammo--;
    updateHUD();
  }
  
  syncPlayerWeaponModel();
  state.player.updateMatrixWorld(true);
  const barrelWorldPos = getBarrelWorldPosition(state.player);
  const flash = spawnMuzzleFlash(scene, barrelWorldPos, state.currentWeapon);
  state.particles.push({ mesh: flash, velocity: new THREE.Vector3(), life: 80 });
  
  // Shooting vector (towards mouse raycast floor intersection from the gun barrel tip)
  const dir = new THREE.Vector3().subVectors(groundRaycastTarget, barrelWorldPos);
  dir.y = 0; // lock to horizontal plane
  dir.normalize();

  // Bullet properties
  const dmg = weapon.damage;
  const speed = 0.5;

  if (state.currentWeapon === 'shotgun') {
    // Spread shot: 5 pellets in a 30-degree cone
    playSound('shoot');
    const spreadAngle = 0.12; // radians
    for (let i = -2; i <= 2; i++) {
      const angle = i * spreadAngle;
      const bulletDir = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
      spawnBullet(barrelWorldPos, bulletDir, dmg, speed * 0.8, 'shell');
    }
  } else if (state.currentWeapon === 'plasma') {
    playSound('plasma');
    spawnBullet(barrelWorldPos, dir, dmg, speed * 0.7, 'plasma');
  } else if (state.currentWeapon === 'rpg') {
    playSound('rocket');
    spawnBullet(barrelWorldPos, dir, dmg, speed * 0.4, 'rocket');
  } else if (state.currentWeapon === 'laser') {
    playSound('laser');
    spawnBullet(barrelWorldPos, dir, dmg, speed * 1.5, 'laser');
  } else if (state.currentWeapon === 'railgun') {
    playSound('plasma');
    spawnBullet(barrelWorldPos, dir, dmg, speed * 2.2, 'railgun_laser');
  } else if (state.currentWeapon === 'disintegrator') {
    playSound('rocket');
    spawnBullet(barrelWorldPos, dir, dmg, speed * 0.45, 'disintegrator_core');
  } else if (state.currentWeapon === 'rifle') {
    playSound('shoot');
    spawnBullet(barrelWorldPos, dir, dmg, speed * 1.25, 'incendiary');
  } else {
    // SMG / Pistol
    playSound('shoot');
    spawnBullet(barrelWorldPos, dir, dmg, speed, 'bullet');
  }
}

// Bullets spawner (zero shadow-caster overhead on tiny projectiles + universal ammo mod support!)
function spawnBullet(pos, dir, damage, speed, type, isAlly = false) {
  const mesh = createProjectileMesh(type);
  mesh.position.copy(pos);
  if (type === 'laser' || type === 'railgun_laser' || type === 'rocket') {
    mesh.rotation.y = Math.atan2(dir.x, dir.z);
    if (type === 'laser' || type === 'railgun_laser') mesh.rotation.x = Math.PI / 2;
  }
  scene.add(mesh);

  state.bullets.push({
    mesh: mesh,
    dir: dir,
    speed: speed,
    damage: damage,
    type: type,
    range: type === 'laser' ? 28 : type === 'railgun_laser' ? 44 : 36,
    distanceTraveled: 0,
    hitCount: 0,
    hits: [],
    poison: !isAlly && state.ammoModifiers.poison,
    piercing: (type === 'railgun_laser' || type === 'laser') || (!isAlly && state.ammoModifiers.piercing),
    explosive: (type === 'disintegrator_core') || (!isAlly && state.ammoModifiers.explosive && type !== 'rocket')
  });
}

// --- GAME LOOP & UPDATES ---
let lastTime = 0;
function gameLoop(time) {
  requestAnimationFrame(gameLoop);
  
  let dt = time - lastTime;
  if (!lastTime) lastTime = time;
  lastTime = time;
  
  // Cap delta time to prevent massive jumps during browser background tab freezes
  if (dt > 100) dt = 100;
  
  // Calculate scaled tick
  const tickTime = dt;
  
  updateEngine(tickTime);
  renderer.render(scene, camera);
}

// Zero-drift, zero-latching wireless controller polling (NEVER mutates keyboard keys.*)
let lastGamepadButtonState = {};

function applyRadialDeadzone(rawX, rawY, deadzone = 0.24) {
  const x = Number.isFinite(rawX) ? rawX : 0;
  const y = Number.isFinite(rawY) ? rawY : 0;
  const mag = Math.hypot(x, y);
  if (mag <= deadzone) {
    return { x: 0, y: 0, mag: 0 };
  }
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
  return {
    x: (x / mag) * scaled,
    y: (y / mag) * scaled,
    mag: scaled
  };
}

function selectActiveGamepad() {
  if (!navigator.getGamepads) return null;
  const list = Array.from(navigator.getGamepads()).filter(
    g => g && g.connected && g.axes && g.axes.length >= 2 && g.buttons && g.buttons.length >= 4
  );
  if (list.length === 0) return null;
  // Prefer W3C standard-mapped controllers over raw wireless receiver HID sub-devices
  const standard = list.find(g => g.mapping === 'standard');
  return standard || list[0];
}

function pollGamepad() {
  // Always reset gamepad frame state to 0 every frame so sticks/triggers NEVER latch on!
  gamepadState.moveX = 0;
  gamepadState.moveUp = 0;
  gamepadState.aimX = 0;
  gamepadState.aimUp = 0;
  gamepadState.firing = false;

  const gp = selectActiveGamepad();
  if (!gp) return;

  const calibKey = `${gp.index}:${gp.id}`;
  let calib = gamepadCalibration.get(calibKey);
  if (!calib) {
    calib = {
      awake: false,
      baseAxes: gp.axes.slice(0, 4).map(v => (Number.isFinite(v) ? v : 0))
    };
    gamepadCalibration.set(calibKey, calib);
  }

  // Wake-on-input guard: prevents idle wireless dongles or unpressed -1/+1 HID axes from moving the hero untouched
  if (!calib.awake) {
    let anyButtonPressed = false;
    const btnCheckCount = Math.min(16, gp.buttons.length);
    for (let i = 0; i < btnCheckCount; i++) {
      // Skip analog triggers (6, 7) on initial wake check in case an uncalibrated HID reports resting pressure
      if (i === 6 || i === 7) continue;
      if (gp.buttons[i]?.pressed) {
        anyButtonPressed = true;
        break;
      }
    }
    let stickMovedFromRest = false;
    for (let a = 0; a < Math.min(4, gp.axes.length); a++) {
      const cur = Number.isFinite(gp.axes[a]) ? gp.axes[a] : 0;
      const base = calib.baseAxes[a] || 0;
      if (Math.abs(cur - base) > 0.30) {
        stickMovedFromRest = true;
        break;
      }
    }
    if (!anyButtonPressed && !stickMovedFromRest) {
      return;
    }
    calib.awake = true;
  }

  // Left Stick: axes[0] (Left=-1, Right=+1), axes[1] (Up/Forward=-1, Down/Back=+1)
  const leftStick = applyRadialDeadzone(gp.axes[0], gp.axes[1], 0.24);
  let moveX = leftStick.x;
  let moveUp = -leftStick.y; // Pushing stick forward (-Y) => +1 screen-up / forward

  // D-Pad overrides/adds crisp cardinal input
  if (gp.buttons[12]?.pressed) moveUp = 1;
  if (gp.buttons[13]?.pressed) moveUp = -1;
  if (gp.buttons[14]?.pressed) moveX = -1;
  if (gp.buttons[15]?.pressed) moveX = 1;

  const moveLen = Math.hypot(moveX, moveUp);
  if (moveLen > 1) {
    moveX /= moveLen;
    moveUp /= moveLen;
  }
  gamepadState.moveX = moveX;
  gamepadState.moveUp = moveUp;

  // Right Stick (standard mapping axes[2], axes[3]) for 360° aiming / FPS look
  if (gp.axes.length >= 4 && (gp.mapping === 'standard' || gp.axes.length === 4)) {
    const rightStick = applyRadialDeadzone(gp.axes[2], gp.axes[3], 0.24);
    gamepadState.aimX = rightStick.x;
    gamepadState.aimUp = -rightStick.y;
  }

  // Triggers / Action buttons
  const rtVal = gp.buttons[7]?.value ?? (gp.buttons[7]?.pressed ? 1 : 0);
  const rbPressed = Boolean(gp.buttons[5]?.pressed);
  const bPressed = Boolean(gp.buttons[1]?.pressed);
  gamepadState.firing = (rtVal > 0.35) || rbPressed || bPressed;

  if (moveLen > 0.05 || Math.hypot(gamepadState.aimX, gamepadState.aimUp) > 0.05 || gamepadState.firing) {
    lastInputDevice = 'gamepad';
  }

  if (state.started && !state.gameOver) {
    // A / Cross (0) or LB (4) -> Jump
    const jumpPressed = Boolean(gp.buttons[0]?.pressed || gp.buttons[4]?.pressed);
    const prevJump = Boolean(lastGamepadButtonState[0] || lastGamepadButtonState[4]);
    if (jumpPressed && !prevJump && !state.paused && state.player && state.player.position.y <= state.groundY + 0.05) {
      state.playerYVelocity = state.jumpForce;
      playSound('jump');
    }

    // X / Square (2) -> Interact (Shop / Loot Bag / Deploy Defense)
    if (gp.buttons[2]?.pressed && !lastGamepadButtonState[2]) {
      if (state.placingDefense && state.hologramValid) {
        deployPlacedDefense();
      } else if (state.activeLootBag) {
        openLootBag(state.activeLootBag);
      } else if (state.activeShopZone && !shopModal.classList.contains('active') && !mathModal.classList.contains('active')) {
        openShop(state.activeShopZone);
      } else if (shopModal.classList.contains('active')) {
        closeShop();
      }
    }

    // Y / Triangle (3) -> Switch Weapon
    if (gp.buttons[3]?.pressed && !lastGamepadButtonState[3] && !state.paused) {
      cycleUnlockedWeapon();
    }

    // Select / Back (8) -> Cycle Camera Mode
    if (gp.buttons[8]?.pressed && !lastGamepadButtonState[8] && !state.paused) {
      const camOrder = ['iso', 'top', 'wide', 'hero', 'fps'];
      const nextCam = camOrder[(camOrder.indexOf(activeCameraMode) + 1) % camOrder.length];
      applyCameraMode(nextCam, true);
    }

    // Start / Options (9) -> Pause Menu
    if (gp.buttons[9]?.pressed && !lastGamepadButtonState[9]) {
      if (shopModal.classList.contains('active')) closeShop();
      else if (mathModal.classList.contains('active')) closeMathChallenge();
      else togglePauseMenu();
    }
  }

  const nextButtons = {};
  for (let i = 0; i < gp.buttons.length; i++) {
    nextButtons[i] = Boolean(gp.buttons[i]?.pressed);
  }
  lastGamepadButtonState = nextButtons;
}

const _rayIntersectTmp = new THREE.Vector3();
const _camFwdTmp = new THREE.Vector3();
const _camRightTmp = new THREE.Vector3();
const _moveDirTmp = new THREE.Vector3();

/**
 * Extracts exact Screen-Right and Screen-Up/Forward unit vectors on the horizontal XZ ground plane
 * directly from camera.matrixWorld. Works identically with zero singularity in Iso, Top, Wide, Follow, and FPS!
 */
function getCameraGroundAxes(outRight, outUp) {
  if (!camera) {
    outRight.set(1, 0, 0);
    outUp.set(0, 0, -1);
    return;
  }
  camera.updateMatrixWorld();
  const e = camera.matrixWorld.elements;
  // Column 0 of matrixWorld is always exact Screen-Right in world space
  outRight.set(e[0], 0, e[2]);
  if (outRight.lengthSq() < 0.0001) {
    outRight.set(1, 0, 0);
  } else {
    outRight.normalize();
  }
  // Perpendicular horizontal vector pointing strictly UP / FORWARD into the screen
  outUp.set(outRight.z, 0, -outRight.x).normalize();
}

function updateEngine(dt) {
  // Live smoothed FPS monitor
  if (dt > 0.5) {
    const instFps = 1000 / dt;
    smoothedFps = smoothedFps * 0.92 + instFps * 0.08;
    fpsDomTimer += dt;
    if (fpsDomTimer >= 250) {
      fpsDomTimer = 0;
      const fpsEl = document.getElementById('fpsCounter');
      if (fpsEl) fpsEl.innerText = `${Math.min(240, Math.max(1, Math.round(smoothedFps)))} FPS`;
    }
  }

  pollGamepad();
  if (visualEnv) {
    const envState = state.started && !state.gameOver ? state : { paused: false, timeScale: 0.15, wave: 1 };
    const envInfo = updateVisualEnvironment(visualEnv, dt, envState);
    if (envInfo && state.started && !state.gameOver) updateAtmosphereHUD(envInfo);
  }

  // Wave the castle flag
  if (state.castle && state.castle.flagMesh) {
    const nowMs = Date.now();
    state.castle.flagMesh.rotation.y = Math.sin(nowMs * 0.005) * 0.2;
    state.castle.flagMesh.rotation.z = Math.sin(nowMs * 0.003) * 0.05;
  }

  if (!state.started || state.gameOver) return;

  if (state.paused && isPauseMenuOpen) {
    return;
  }

  // Next wave countdown ticker
  if (state.nextWaveCountdown > 0) {
    state.nextWaveCountdown -= dt * state.timeScale;
    updateStartWaveButton();
    if (state.nextWaveCountdown <= 0) {
      state.nextWaveCountdown = 0;
      startNextWave();
    }
  }

  // 1. Aiming (Mouse, FPS, Wireless Controller Twin-Stick / Smart Auto-Aim, or Mobile Touch)
  const useTouch = touchState.enabled || touchState.forced;
  const gpRightMag = Math.hypot(gamepadState.aimX, gamepadState.aimUp);

  if (activeCameraMode === 'fps') {
    const dtScale = (dt / 16.6) * state.timeScale;
    let yawTurn = 0;
    // Smooth turning via Left/Right Arrow keys, Wireless Controller Right Stick, Touch Stick, or active Mouse movement delta (never spins when mouse sits still!)
    if (keys.arrowLeft) yawTurn += 0.048 * dtScale;
    if (keys.arrowRight) yawTurn -= 0.048 * dtScale;
    if (gpRightMag > 0.05) yawTurn -= gamepadState.aimX * 0.055 * dtScale;
    if (useTouch && Math.abs(touchState.aimX) > 0.05) yawTurn -= touchState.aimX * 0.05 * dtScale;
    if (Math.abs(fpsMouseDeltaX) > 0.2) {
      yawTurn -= fpsMouseDeltaX * 0.0032 * state.timeScale;
    }
    fpsMouseDeltaX = 0;
    state.player.rotation.y += yawTurn;

    const forwardDir = new THREE.Vector3(0, 0, 20).applyAxisAngle(new THREE.Vector3(0, 1, 0), state.player.rotation.y);
    groundRaycastTarget.copy(state.player.position).add(forwardDir);
  } else if (useTouch && (touchState.firing || Math.abs(touchState.aimX) > 0.1 || Math.abs(touchState.aimZ) > 0.1)) {
    lastInputDevice = 'touch';
    fpsMouseDeltaX = 0;
    getCameraGroundAxes(_camRightTmp, _camFwdTmp);
    if (Math.hypot(touchState.aimX, touchState.aimZ) > 0.18) {
      _moveDirTmp.set(0, 0, 0)
        .addScaledVector(_camRightTmp, touchState.aimX)
        .addScaledVector(_camFwdTmp, -touchState.aimZ)
        .normalize();
      groundRaycastTarget.copy(state.player.position).addScaledVector(_moveDirTmp, 14);
    } else {
      const nearest = getClosestZombie(state.player.position, 28);
      if (nearest) {
        groundRaycastTarget.copy(nearest.mesh.position);
      } else {
        const fwd = new THREE.Vector3(0, 0, 12).applyAxisAngle(new THREE.Vector3(0, 1, 0), state.player.rotation.y);
        groundRaycastTarget.copy(state.player.position).add(fwd);
      }
    }
  } else if (lastInputDevice === 'gamepad') {
    fpsMouseDeltaX = 0;
    getCameraGroundAxes(_camRightTmp, _camFwdTmp);
    if (gpRightMag > 0.08) {
      // Twin-stick manual 360-degree screen-aligned aim
      _moveDirTmp.set(0, 0, 0)
        .addScaledVector(_camRightTmp, gamepadState.aimX)
        .addScaledVector(_camFwdTmp, gamepadState.aimUp)
        .normalize();
      groundRaycastTarget.copy(state.player.position).addScaledVector(_moveDirTmp, 15);
    } else if (gamepadState.firing) {
      // Smart auto-aim nearest zombie within range when firing without tilting Right Stick
      const nearest = getClosestZombie(state.player.position, 28);
      if (nearest) {
        groundRaycastTarget.copy(nearest.mesh.position);
      } else if (Math.hypot(gamepadState.moveX, gamepadState.moveUp) > 0.08) {
        _moveDirTmp.set(0, 0, 0)
          .addScaledVector(_camRightTmp, gamepadState.moveX)
          .addScaledVector(_camFwdTmp, gamepadState.moveUp)
          .normalize();
        groundRaycastTarget.copy(state.player.position).addScaledVector(_moveDirTmp, 14);
      }
    } else if (Math.hypot(gamepadState.moveX, gamepadState.moveUp) > 0.08) {
      // Face walking direction smoothly when roaming with Left Stick
      _moveDirTmp.set(0, 0, 0)
        .addScaledVector(_camRightTmp, gamepadState.moveX)
        .addScaledVector(_camFwdTmp, gamepadState.moveUp)
        .normalize();
      groundRaycastTarget.copy(state.player.position).addScaledVector(_moveDirTmp, 12);
    }
  } else {
    fpsMouseDeltaX = 0;
    raycaster.setFromCamera(mouse, camera);
    if (raycaster.ray.intersectPlane(floorPlane, _rayIntersectTmp)) {
      groundRaycastTarget.copy(_rayIntersectTmp);
    } else {
      groundRaycastTarget.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 20);
      groundRaycastTarget.y = 0;
    }
  }

  // Zero-allocation laser sight and target dot update
  if (state.player && laserLine && targetDot) {
    const hideLaser = (activeCameraMode === 'fps') || Boolean(state.placingDefense);
    laserLine.visible = !hideLaser;
    targetDot.visible = !hideLaser;
    if (!hideLaser) {
      const barrelPos = getBarrelWorldPosition(state.player);
      laserPositionsArray[0] = barrelPos.x;
      laserPositionsArray[1] = barrelPos.y;
      laserPositionsArray[2] = barrelPos.z;
      laserPositionsArray[3] = groundRaycastTarget.x;
      laserPositionsArray[4] = 0.06;
      laserPositionsArray[5] = groundRaycastTarget.z;
      laserLine.geometry.attributes.position.needsUpdate = true;

      targetDot.position.set(groundRaycastTarget.x, 0.05, groundRaycastTarget.z);
    }
  }

  // Continuous hold-to-fire for ALL weapons (Space, Left Mouse held on canvas, Wireless Controller RT/RB/B, or Touch FIRE pad!)
  if (!state.paused && !state.placingDefense && (keys.space || isMouseFireHeld || gamepadState.firing || touchState.firing)) {
    attemptFire();
  }

  // 2. Update Player Movement & Jump Physics
  updatePlayerPhysics(dt);

  // 3. Update Projectiles
  updateProjectiles(dt);

  // 4. Update Autonomous Defenses
  updateDefenses(dt);

  // 5. Update Zombie AI & Spawning
  updateZombies(dt);

  // 6. Update Particle VFX
  updateParticles(dt);

  // 7. Check Shop Proximity triggers
  checkShopProximity();

  // 8. Update Hologram Preview (Placing Mode)
  updateHologramPreview();

  // Check Dimension Shift portal trigger
  if (state.wave >= 21 && state.world === 1 && state.player) {
    const dx = state.player.position.x - (-47.2);
    const dz = state.player.position.z;
    if (dx * dx + dz * dz < 3.2 * 3.2) {
      transitionToWorld2();
    }
  }

  // Direct O(1) animation of cached shop icons (replaces full-scene traverse every frame!)
  const nowTime = Date.now();
  const iconBob = 4.0 + Math.sin(nowTime * 0.003) * 0.15;
  for (let i = 0; i < cachedFloatingIcons.length; i++) {
    const icon = cachedFloatingIcons[i];
    icon.rotation.y += 0.015 * state.timeScale;
    icon.position.y = iconBob;
  }

  // Direct O(1) animation of cached dimension portal (replaces full-scene traverse every frame!)
  if (cachedPortalDisc) cachedPortalDisc.rotation.y += 0.02 * state.timeScale;
  for (let i = 0; i < cachedPortalSwirls.length; i++) {
    const det = cachedPortalSwirls[i];
    if (det) det.rotation.z += (0.015 + i * 0.01) * state.timeScale * (i % 2 === 0 ? 1 : -1);
  }
  if (cachedPortalLight) {
    cachedPortalLight.intensity = (state.wave >= 21 ? 4.2 : 2.0) + Math.sin(nowTime * 0.008) * 0.5;
    cachedPortalLight.color.setHex((state.wave >= 21 && state.world === 1) ? 0x39ff14 : 0xbc13fe);
  }

  // Update falling nuke bomb physics
  if (activeNuke) {
    const scale = dt / 16.6 * state.timeScale;
    activeNuke.mesh.position.y -= activeNuke.speed * scale;
    activeNuke.mesh.rotation.y += 0.04 * scale;

    if (activeNuke.mesh.position.y <= state.groundY + 7.2) {
      detonateNuke(activeNuke.mesh.position);
      scene.remove(activeNuke.mesh);
      activeNuke = null;
    }
  }

  // Pulse shield
  if (castleShieldMesh) {
    castleShieldMesh.rotation.y += 0.002;
    castleShieldMesh.material.opacity = 0.06 + Math.sin(nowTime * 0.004) * 0.04;
  }

  updateBossHealthBar();
  updateWorldEnemyHealthBars();
}

function updateAtmosphereHUD(envInfo) {
  const el = document.getElementById('atmosphereText') || document.getElementById('atmosphereDisplay');
  if (!el) return;
  if (state.world === 2) {
    el.innerText = '⚡ CYBER VOID · Storm';
    return;
  }
  const seasonIcon = envInfo.season === 'winter' ? '❄' : '☀';
  const weatherIcon = envInfo.weather === 'rain' ? ' 🌧' : envInfo.weather === 'snow' ? ' 🌨' : '';
  el.innerText = `${seasonIcon} ${envInfo.season.toUpperCase()} · ${envInfo.timeLabel}${weatherIcon}`;
}

// Player positioning, exact screen-true movement across ALL camera modes, boundaries, and jumping physics
function updatePlayerPhysics(dt) {
  if (!state.player) return;

  // Screen-space movement intent: inputRight (+1 = Right, -1 = Left), inputUp (+1 = Up/Forward, -1 = Down/Back)
  let inputRight = 0;
  let inputUp = 0;

  if (activeCameraMode === 'fps') {
    // In FPS mode: W / Up Arrow moves Forward, S / Down Arrow moves Back, A / D strafes Left / Right (Left/Right Arrows turn view)
    if (keys.keyW || keys.arrowUp) inputUp += 1;
    if (keys.keyS || keys.arrowDown) inputUp -= 1;
    if (keys.keyA) inputRight -= 1;
    if (keys.keyD) inputRight += 1;
  } else {
    // In Iso, Top, Wide, Follow: W / Up Arrow = Screen Up, S / Down Arrow = Screen Down, A / Left Arrow = Screen Left, D / Right Arrow = Screen Right
    if (keys.w) inputUp += 1;
    if (keys.s) inputUp -= 1;
    if (keys.a) inputRight -= 1;
    if (keys.d) inputRight += 1;
  }

  // Layer Wireless Controller analog stick / D-Pad input (with analog speed control!)
  if (Math.hypot(gamepadState.moveX, gamepadState.moveUp) > 0.05) {
    inputRight += gamepadState.moveX;
    inputUp += gamepadState.moveUp;
  }

  // Layer Touch virtual joystick input
  if (Math.hypot(touchState.moveX, touchState.moveZ) > 0.06) {
    inputRight = touchState.moveX;
    inputUp = -touchState.moveZ;
  }

  const rawLen = Math.hypot(inputRight, inputUp);
  const isMoving = rawLen > 0.06;

  if (isMoving) {
    // Preserve smooth analog slow-walk speed (< 1) on controller/touch while capping diagonal speed at 1.0
    const clampedLen = Math.min(1, rawLen);
    const normRight = (inputRight / rawLen) * clampedLen;
    const normUp = (inputUp / rawLen) * clampedLen;

    // Update camera first in FPS so matrixWorld reflects this frame's yaw rotation
    if (activeCameraMode === 'fps') {
      updateCamera(0);
    }

    // Exact screen-right and screen-up/forward vectors on the floor (works identically in Iso, Top, Wide, Follow, AND FPS!)
    getCameraGroundAxes(_camRightTmp, _camFwdTmp);
    _moveDirTmp.set(0, 0, 0)
      .addScaledVector(_camRightTmp, normRight)
      .addScaledVector(_camFwdTmp, normUp);

    state.player.position.addScaledVector(_moveDirTmp, state.playerSpeed * (dt / 16.6) * state.timeScale);

    // On touch when not actively aiming with right stick, face movement direction
    if ((touchState.enabled || touchState.forced) && !touchState.firing && Math.hypot(touchState.aimX, touchState.aimZ) < 0.1 && _moveDirTmp.lengthSq() > 0.01) {
      groundRaycastTarget.copy(state.player.position).addScaledVector(_moveDirTmp, 10);
    }
  }

  // Jump physics
  if (state.player.position.y > state.groundY || state.playerYVelocity !== 0) {
    state.player.position.y += state.playerYVelocity * (dt / 16.6) * state.timeScale;
    state.playerYVelocity -= state.gravity * (dt / 16.6) * state.timeScale;

    if (state.player.position.y <= state.groundY) {
      state.player.position.y = state.groundY;
      state.playerYVelocity = 0;
    }
  }

  // Constrain inside bounds
  state.player.position.x = Math.max(-46, Math.min(46, state.player.position.x));
  state.player.position.z = Math.max(-26, Math.min(26, state.player.position.z));

  // Castle Collision (radial shield block)
  const cdx = state.player.position.x - CASTLE_X;
  const cdz = state.player.position.z - CASTLE_Z;
  const distToCastle = Math.hypot(cdx, cdz);
  if (distToCastle < CASTLE_RADIUS + 0.8 && distToCastle > 0.001) {
    const inv = (CASTLE_RADIUS + 0.8) / distToCastle;
    state.player.position.x = CASTLE_X + cdx * inv;
    state.player.position.z = CASTLE_Z + cdz * inv;
  }

  if (activeCameraMode !== 'fps') {
    const dx = groundRaycastTarget.x - state.player.position.x;
    const dz = groundRaycastTarget.z - state.player.position.z;
    if (dx * dx + dz * dz > 0.02) {
      state.player.rotation.y = Math.atan2(dx, dz);
    }
  }

  animatePlayerWalk(state.player, isMoving, dt);
  updateCamera(dt);
}

// Update active bullets
function updateProjectiles(dt) {
  const scale = dt / 16.6 * state.timeScale;
  
  for (let i = state.bullets.length - 1; i >= 0; i--) {
    const bullet = state.bullets[i];
    const step = bullet.speed * scale;
    bullet.mesh.position.addScaledVector(bullet.dir, step);
    bullet.distanceTraveled += step;

    if (bullet.type === 'rocket' || bullet.type === 'laser') {
      bullet.mesh.rotation.y = Math.atan2(bullet.dir.x, bullet.dir.z);
    }
    
    // Check range expiration
    if (bullet.distanceTraveled > bullet.range) {
      scene.remove(bullet.mesh);
      state.bullets.splice(i, 1);
      continue;
    }

    // Check hit collision against Zombies
    let hitSomething = false;
    for (let j = state.zombies.length - 1; j >= 0; j--) {
      const z = state.zombies[j];
      
      // Avoid double hits on same zombie with piercing rounds
      if (bullet.hits.includes(z.mesh.uuid)) continue;

      let zRadius = z.type === 'tank' ? 2.0 : z.type === 'runner' ? 0.7 : 0.9;
      if (z.type === 'boss') {
        zRadius = 0.9 * z.mesh.scale.x;
      }
      
      // Calculate 2D distance on XZ plane since zombie pivot is on ground (y=0) and bullets fly at weapon height (y≈0.94)
      const dist = Math.sqrt(
        (bullet.mesh.position.x - z.mesh.position.x) ** 2 +
        (bullet.mesh.position.z - z.mesh.position.z) ** 2
      );
      
      if (dist < zRadius) {
        z.health -= bullet.damage;
        bullet.hits.push(z.mesh.uuid);
        
        // Brief white-warm hit flash + sparks
        tintZombieBody(z.mesh, 0xffe8d6);
        z.hitFlashTimer = 65;
        spawnSparkBurst(bullet.mesh.position, z.color, 4);

        // Apply Poison Modifier state
        if (bullet.poison) {
          z.poisoned = true;
          z.poisonTimer = 5000;
        }

        // Apply Incendiary (burn) effect
        if (bullet.type === 'incendiary') {
          z.burning = true;
          z.burnTimer = 4000;
        }

        // Apply Explosive/Splash damage
        if (bullet.explosive || bullet.type === 'rocket' || bullet.type === 'disintegrator_core') {
          triggerExplosion(bullet.mesh.position, bullet.type === 'rocket' ? 6.0 : bullet.type === 'disintegrator_core' ? 8.5 : 2.5, bullet.type === 'rocket' ? 50 : bullet.type === 'disintegrator_core' ? 180 : 12);
        }

        // Mass-scaled knockback clamped inside arena (prevents Laser pushing Bosses out of the map!)
        const kb = z.type === 'boss' ? 0 : (z.type === 'tank' ? 0.08 : (z.type === 'bag_zombie' ? 0.16 : (bullet.type === 'laser' ? 0.10 : 0.30)));
        if (kb > 0) {
          z.mesh.position.addScaledVector(bullet.dir, kb);
          z.mesh.position.x = Math.max(-46, Math.min(46, z.mesh.position.x));
          z.mesh.position.z = Math.max(-26, Math.min(26, z.mesh.position.z));
        }

        if (!bullet.piercing && bullet.type !== 'rocket' && bullet.type !== 'disintegrator_core') {
          scene.remove(bullet.mesh);
          state.bullets.splice(i, 1);
          hitSomething = true;
          break;
        } else if (bullet.piercing) {
          bullet.hitCount++;
          const maxPierce = bullet.type === 'railgun_laser' ? 5 : (bullet.type === 'laser' && !state.ammoModifiers.piercing ? 2 : 3);
          if (bullet.hitCount >= maxPierce) {
            scene.remove(bullet.mesh);
            state.bullets.splice(i, 1);
            hitSomething = true;
            break;
          }
        }
      }
    }
    
    if (hitSomething) continue;

    // Bullets hitting placing defenses
    for (let d of state.defenses) {
      if (d.type === 'barricade') {
        const dist = bullet.mesh.position.distanceTo(d.mesh.position);
        if (dist < 1.3 && bullet.type === 'rocket') {
          triggerExplosion(bullet.mesh.position, 6.0, 50);
          scene.remove(bullet.mesh);
          state.bullets.splice(i, 1);
          break;
        }
      }
    }
  }
}

// Particle System updates
function updateParticles(dt) {
  const scale = dt / 16.6 * state.timeScale;
  
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.mesh.position.addScaledVector(p.velocity, scale);
    if (p.mesh.name === 'nukeDome') {
      p.mesh.scale.addScalar(0.065 * scale);
      p.mesh.material.opacity = Math.max(0, p.life / 1000);
    } else if (p.mesh.name === 'nukeMushroom') {
      // Mushroom cloud grows and fades
      const progress = (p.maxLife - p.life) / p.maxLife; // 0 to 1
      const scaleX = 1 + progress * 5; // grows to 6x
      const scaleY = 1 + progress * 8; // grows to 9x
      p.mesh.scale.set(scaleX, scaleY, scaleX);
      p.mesh.traverse(child => {
        if (child.isMesh && child.material) {
          const baseOpacity = child.material.userData.baseOpacity || 0.8;
          child.material.opacity = Math.max(0, (p.life / p.maxLife) * baseOpacity);
        }
      });
    } else if (p.mesh.name === 'nukeSonicBoom') {
      // Sonic boom expands flat on ground
      const progress = (p.maxLife - p.life) / p.maxLife; // 0 to 1
      const scaleVal = 1 + progress * 15; // grows to 16x
      p.mesh.scale.set(scaleVal, 1, scaleVal);
      if (p.mesh.material) {
        p.mesh.material.opacity = Math.max(0, (p.life / p.maxLife) * 0.9);
      }
    } else {
      p.mesh.scale.multiplyScalar(0.92);
    }
    p.life -= dt * state.timeScale;

    if (p.life <= 0 || (p.mesh.name !== 'nukeMushroom' && p.mesh.name !== 'nukeSonicBoom' && p.mesh.scale.x < 0.05)) {
      scene.remove(p.mesh);
      if (p.mesh.userData && p.mesh.userData.disposeGeoMat) {
        if (p.mesh.geometry) p.mesh.geometry.dispose();
        if (p.mesh.material) p.mesh.material.dispose();
      }
      state.particles.splice(i, 1);
    }
  }
}

// Shared geometry & cached color materials for zero-leak spark bursts!
const SHARED_SPARK_GEO = new THREE.BoxGeometry(0.12, 0.12, 0.12);
const SHARED_FIRE_GEO = new THREE.BoxGeometry(0.2, 0.2, 0.2);
const SHARED_SPARK_MATS = {};
function getSharedSparkMat(color) {
  if (!SHARED_SPARK_MATS[color]) {
    SHARED_SPARK_MATS[color] = new THREE.MeshBasicMaterial({ color });
  }
  return SHARED_SPARK_MATS[color];
}

function spawnSparkBurst(pos, color, count) {
  if (state.particles.length > 160) return; // Cap concurrent particle count for rock-solid FPS!
  const pMat = getSharedSparkMat(color);

  for (let i = 0; i < count; i++) {
    const pMesh = new THREE.Mesh(SHARED_SPARK_GEO, pMat);
    pMesh.position.copy(pos);
    scene.add(pMesh);

    state.particles.push({
      mesh: pMesh,
      velocity: new THREE.Vector3(
        (Math.random() - 0.5) * 0.18,
        (Math.random() - 0.5) * 0.18 + 0.05,
        (Math.random() - 0.5) * 0.18
      ),
      life: 480 + Math.random() * 280
    });
  }
}

// Trigger rocket / explosive bullet area damage
function triggerExplosion(pos, radius, damage) {
  playSound('explosion');

  const sphereGeo = new THREE.SphereGeometry(radius * 0.5, 10, 10);
  const sphereMat = new THREE.MeshBasicMaterial({
    color: 0xff007f,
    wireframe: true,
    transparent: true,
    opacity: 0.8
  });
  const shockwave = new THREE.Mesh(sphereGeo, sphereMat);
  shockwave.position.copy(pos);
  shockwave.userData.disposeGeoMat = true;
  scene.add(shockwave);

  state.particles.push({
    mesh: shockwave,
    velocity: new THREE.Vector3(0, 0, 0),
    life: 280
  });

  const fMat = getSharedSparkMat(0xffa500);
  for (let i = 0; i < 12; i++) {
    const fMesh = new THREE.Mesh(SHARED_FIRE_GEO, fMat);
    fMesh.position.copy(pos);
    scene.add(fMesh);

    state.particles.push({
      mesh: fMesh,
      velocity: new THREE.Vector3(
        (Math.random() - 0.5) * 0.3,
        Math.random() * 0.2 + 0.1,
        (Math.random() - 0.5) * 0.3
      ),
      life: 450 + Math.random() * 350
    });
  }

  // Inflict damage to all nearby zombies in range
  for (let i = state.zombies.length - 1; i >= 0; i--) {
    const z = state.zombies[i];
    const dist = z.mesh.position.distanceTo(pos);
    if (dist <= radius) {
      // Linear damage falloff based on proximity
      const ratio = 1 - (dist / radius);
      z.health -= Math.floor(damage * ratio);
      spawnSparkBurst(z.mesh.position, z.color, 4);
    }
  }
}

function spawnBossZombie() {
  let startX = -45;
  let startZ = (Math.random() - 0.5) * 48;
  const type = 'boss';
  const color = 0x8e24aa; // Purple
  const health = 150 + state.wave * 50; // Loads of health!
  const speed = 0.025; // Slow
  const baseHeight = 0;

  const zGroup = createDetailedZombie(type);
  zGroup.position.set(startX, baseHeight, startZ);
  scene.add(zGroup);

  const skinColor = zGroup.userData.baseColor;

  state.zombies.push({
    mesh: zGroup,
    type: type,
    color: color,
    baseColor: skinColor,
    health: health,
    maxHealth: health,
    speed: speed,
    baseHeight: baseHeight,
    poisoned: false,
    poisonTimer: 0,
    burning: false,
    burnTimer: 0,
    attackCooldown: 0
  });

  // Show the boss health bar container
  const bossHealthContainer = document.getElementById('bossHealthContainer');
  if (bossHealthContainer) {
    bossHealthContainer.classList.add('active');
  }
  updateBossHealthBar();
}

function spawnBagZombie() {
  let startX = -45;
  let startZ = (Math.random() - 0.5) * 48;
  const type = 'bag_zombie';
  const color = 0xd4af37; // Golden
  const health = 30 + state.wave * 5;
  const speed = 0.035;
  const baseHeight = 0;

  const zGroup = createDetailedZombie(type);
  zGroup.position.set(startX, baseHeight, startZ);
  scene.add(zGroup);

  const skinColor = zGroup.userData.baseColor;

  state.zombies.push({
    mesh: zGroup,
    type: type,
    color: color,
    baseColor: skinColor,
    health: health,
    maxHealth: health,
    speed: speed,
    originalSpeed: speed,
    baseHeight: baseHeight,
    poisoned: false,
    poisonTimer: 0,
    burning: false,
    burnTimer: 0,
    attackCooldown: 0
  });
}

function updateBossHealthBar() {
  const boss = state.zombies.find(z => z.type === 'boss');
  const container = document.getElementById('bossHealthContainer');
  if (!container) return;

  if (boss) {
    container.classList.add('active');
    const healthPercent = Math.max(0, (boss.health / boss.maxHealth) * 100);
    const bar = document.getElementById('bossHealthBar');
    const text = document.getElementById('bossHealthText');
    
    if (bar) {
      bar.style.width = `${healthPercent}%`;
      // Color-shifting: green -> yellow -> orange -> red -> dark red
      let color = '#39ff14'; // green
      let glow = 'rgba(57, 255, 20, 0.5)';
      if (healthPercent < 20) {
        color = '#8b0000'; // dark red
        glow = 'rgba(139, 0, 0, 0.6)';
      } else if (healthPercent < 40) {
        color = '#ff3333'; // red
        glow = 'rgba(255, 51, 51, 0.6)';
      } else if (healthPercent < 60) {
        color = '#ffa500'; // orange
        glow = 'rgba(255, 165, 0, 0.5)';
      } else if (healthPercent < 80) {
        color = '#ffd700'; // yellow
        glow = 'rgba(255, 215, 0, 0.5)';
      }
      bar.style.backgroundColor = color;
      bar.style.boxShadow = `0 0 10px ${glow}`;
    }
    if (text) {
      text.innerText = `${Math.ceil(healthPercent)}%`;
    }
  } else {
    container.classList.remove('active');
  }
}

function dropLootBag(pos) {
  const bagMesh = createLootBagMesh();
  bagMesh.position.copy(pos);
  bagMesh.position.y = 0.05; // rest on ground
  scene.add(bagMesh);
  
  state.lootBags.push({
    mesh: bagMesh,
    position: pos.clone()
  });
  showNotification('The Loot Zombie dropped a bag! Press E to open it.');
}

function openLootBag(bag) {
  // Remove bag mesh from scene
  scene.remove(bag.mesh);
  
  // Remove bag from list
  state.lootBags = state.lootBags.filter(b => b.mesh.uuid !== bag.mesh.uuid);
  state.activeLootBag = null;
  proximityIndicator.classList.remove('active');
  
  // Choose a random weapon (excluding pistol)
  const weaponKeys = ['smg', 'shotgun', 'rifle', 'plasma', 'laser', 'rpg', 'railgun', 'disintegrator'];
  const randomKey = weaponKeys[Math.floor(Math.random() * weaponKeys.length)];
  const weapon = state.weapons[randomKey];
  
  // Check if player already permanently owns this weapon
  const wasAlreadyUnlocked = weapon.unlocked && state.tempWeaponKey !== randomKey;
  
  // Relock any previous temporary weapon if we are getting a new one
  if (state.tempWeaponKey && state.tempWeaponKey !== randomKey) {
    const oldWpn = state.weapons[state.tempWeaponKey];
    if (oldWpn) {
      oldWpn.unlocked = false;
      oldWpn.ammo = 0;
    }
  }
  
  // Unlock and equip
  weapon.unlocked = true;
  weapon.ammo = weapon.maxAmmo;
  state.currentWeapon = randomKey;
  
  playSound('success');
  
  if (wasAlreadyUnlocked) {
    showNotification(`Loot Bag: Refilled ${weapon.name} Ammo! (Permanently Owned)`);
    state.tempWeaponKey = null;
    state.tempWeaponWavesLeft = 0;
  } else {
    // Mark as temporary weapon
    state.tempWeaponKey = randomKey;
    state.tempWeaponWavesLeft = 2; // Kept for the next 2 waves
    showNotification(`Loot Bag: Received ${weapon.name} for the next 2 waves!`);
  }
  
  updateHUD();
  autoSaveCurrentRun(false);
}

// --- ZOMBIE AI & WAVES ---
let spawnInterval = 3000; // ms
let spawnTimer = 0;
let zombiesToSpawn = 0;
let waveInProgress = false;
let nextWaveTimeout = null;

function startNextWave() {
  state.nextWaveCountdown = 0; // Reset countdown
  if (state.wave === 1) {
    zombiesToSpawn = 6;
    spawnInterval = 3000;
  } else if (state.wave === 2) {
    zombiesToSpawn = 12;
    spawnInterval = 2500;
  } else {
    zombiesToSpawn = 8 + state.wave * 4;
    spawnInterval = Math.max(800, 3000 - state.wave * 200);
  }
  
  // Spawn Boss and Bag Zombie on specific waves
  if (state.wave % 5 === 0) {
    spawnBossZombie();
  }
  if (state.wave % 2 === 0) {
    spawnBagZombie();
  }
  
  spawnTimer = spawnInterval;
  waveInProgress = true;
  if (nextWaveTimeout) {
    clearTimeout(nextWaveTimeout);
    nextWaveTimeout = null;
  }
  // Resupply fail-safe: if the player has 0 total ammo in all unlocked weapons, give them 20 pistol bullets so they aren't softlocked
  let totalAmmo = 0;
  for (let key in state.weapons) {
    if (state.weapons[key].unlocked) {
      totalAmmo += state.weapons[key].ammo;
    }
  }
  if (totalAmmo === 0) {
    state.weapons.pistol.ammo = 20;
    showNotification('Resupply: +20 Pistol Bullets awarded for the wave!');
  }

  showWaveSplash(`WAVE ${state.wave} INCOMING`);
  updateHUD();
  updateStartWaveButton();
}

function updateZombies(dt) {
  const scale = dt / 16.6 * state.timeScale;

  // Spawner Logic
  spawnTimer += dt * state.timeScale;
  if (waveInProgress && zombiesToSpawn > 0 && spawnTimer >= spawnInterval) {
    spawnZombie();
    spawnTimer = 0;
    zombiesToSpawn--;
    updateHUD();
  }

  // Iterate over active zombies
  for (let i = state.zombies.length - 1; i >= 0; i--) {
    const z = state.zombies[i];

    // Boss Zombie scaling based on health
    if (z.type === 'boss') {
      const ratio = Math.max(0, Math.min(1, z.health / z.maxHealth));
      const scaleVal = 1.0 + ratio * 3.5;
      z.mesh.scale.set(scaleVal, scaleVal, scaleVal);
    }

    // Hit flash recovery
    if (z.hitFlashTimer && z.hitFlashTimer > 0) {
      z.hitFlashTimer -= dt * state.timeScale;
      if (z.hitFlashTimer <= 0) {
        if (z.burning) tintZombieBody(z.mesh, 0xff5500);
        else if (z.poisoned) tintZombieBody(z.mesh, 0x39ff14);
        else resetZombieTint(z.mesh, state.world === 2 ? z.color : z.baseColor);
      }
    }

    // Apply poison damage over time
    if (z.poisoned) {
      z.poisonTimer -= dt * state.timeScale;
      z.health -= 0.05 * scale;

      if (Math.random() < 0.06) {
        spawnSparkBurst(z.mesh.position, 0x39ff14, 1);
      }

      if (z.poisonTimer <= 0) {
        z.poisoned = false;
        resetZombieTint(z.mesh, state.world === 2 ? z.color : z.baseColor);
      } else if (!z.hitFlashTimer || z.hitFlashTimer <= 0) {
        if (!z.burning) tintZombieBody(z.mesh, 0x39ff14);
      }
    }

    // Apply burning damage over time
    if (z.burning) {
      z.burnTimer -= dt * state.timeScale;
      z.health -= 0.12 * scale;

      if (Math.random() < 0.12) {
        spawnSparkBurst(z.mesh.position, 0xff6600, 1);
      }

      if (z.burnTimer <= 0) {
        z.burning = false;
        resetZombieTint(z.mesh, state.world === 2 ? z.color : z.baseColor);
      } else if (!z.hitFlashTimer || z.hitFlashTimer <= 0) {
        tintZombieBody(z.mesh, 0xff5500);
      }
    }

    // Check Death
    if (z.health <= 0) {
      spawnSparkBurst(z.mesh.position, z.color, 10);
      if (z.hpEl) { z.hpEl.remove(); z.hpEl = null; }
      disposeZombieInstance(z.mesh);
      scene.remove(z.mesh);
      if (z.type === 'bag_zombie') {
        dropLootBag(z.mesh.position);
      }
      state.zombies.splice(i, 1);
      state.killCount++;
      state.killsSinceToken++;
      if (state.killsSinceToken >= 5) {
        state.killsSinceToken -= 5;
        awardMathTokens(1, '+1 Math Token earned from zombie kills');
      }
      updateHUD();
      
      // Auto-trigger next wave if all dead
      checkWaveCompletion();
      continue;
    }

    // Pathfinding: move towards Castle Center (35, 0), or center (0,0) for Bag Zombie
    const targetPos = z.type === 'bag_zombie' ? new THREE.Vector3(0, z.mesh.position.y, 0) : new THREE.Vector3(CASTLE_X, z.mesh.position.y, CASTLE_Z);
    let movementDir = new THREE.Vector3().subVectors(targetPos, z.mesh.position);
    
    // Simple obstacle avoidance: steer around Barricades
    let blockedByBarricade = null;
    for (let d of state.defenses) {
      if (d.type === 'barricade') {
        const dist = z.mesh.position.distanceTo(d.mesh.position);
        if (dist < 1.6) {
          blockedByBarricade = d;
          break;
        }
      }
    }

    if (blockedByBarricade) {
      // Stop moving and hit the barricade
      z.mesh.position.addScaledVector(movementDir.clone().negate().normalize(), 0.02 * scale); // rebound slightly
      z.attackCooldown -= dt * state.timeScale;
      if (z.attackCooldown <= 0) {
        blockedByBarricade.health -= z.type === 'tank' ? 15 : 5;
        z.attackCooldown = z.type === 'runner' ? 650 : 1000;
        spawnSparkBurst(blockedByBarricade.mesh.position, 0x8b5a2b, 4);
      }
    } else {
      // Normal pathing towards Castle or Center
      movementDir.y = 0;
      movementDir.normalize();
      
      let currentSpeed = z.speed;
      if (z.type === 'bag_zombie') {
        const distToCenter = z.mesh.position.distanceTo(new THREE.Vector3(0, z.mesh.position.y, 0));
        if (distToCenter < 1.5) {
          currentSpeed = 0;
        }
      }
      
      // Proper vertical bobbing for walking look (remains on or above the ground, doesn't hover/sink)
      z.mesh.position.addScaledVector(movementDir, currentSpeed * scale);
      z.mesh.position.y = z.baseHeight + Math.abs(Math.sin(Date.now() * 0.015 * currentSpeed)) * 0.08;
      
      z.mesh.rotation.y = Math.atan2(movementDir.x, movementDir.z);
      animateZombieWalk(z.mesh, currentSpeed, Date.now());
    }

    // Hit Castle fortress dome boundary
    const distToCastle = z.mesh.position.distanceTo(new THREE.Vector3(CASTLE_X, z.mesh.position.y, CASTLE_Z));
    if (distToCastle < CASTLE_RADIUS + 0.5) {
      damageCastle(z.type === 'tank' ? 20 : z.type === 'runner' ? 5 : 10);
      spawnSparkBurst(z.mesh.position, z.color, 12);
      if (z.hpEl) { z.hpEl.remove(); z.hpEl = null; }
      disposeZombieInstance(z.mesh);
      scene.remove(z.mesh);
      state.zombies.splice(i, 1);

      checkWaveCompletion();
    }
  }
}

// Spawn individual zombie
function spawnZombie() {
  // Spawn locations along the western wall (X = -45) and spread vertically (Z in [-24, 24])
  let startX = -45;
  let startZ = (Math.random() - 0.5) * 48;

  // Type ratio
  const rand = Math.random();
  let type = 'normal';
  let color = 0x48b848;
  let health = 12 + state.wave * 3;
  let speed = 0.045 + Math.min(0.05, state.wave * 0.003);
  const baseHeight = 0;

  // Wave specific overrides
  if (state.world === 2) {
    if (rand < 0.25) {
      type = 'runner'; // Cyber Glitcher
      color = 0x00ffff;
      health = 40 + state.wave * 5;
      speed = 0.09 + Math.min(0.06, state.wave * 0.004);
    } else if (rand > 0.75) {
      type = 'tank'; // Void Behemoth
      color = 0xff00ff;
      health = 180 + state.wave * 25;
      speed = 0.025 + Math.min(0.03, state.wave * 0.002);
    } else {
      type = 'normal'; // Cyber Walker
      color = 0xbc13fe;
      health = 75 + state.wave * 8;
      speed = 0.055 + Math.min(0.05, state.wave * 0.003);
    }
  } else if (state.wave === 1) {
    type = 'normal';
    health = 8;
    speed = 0.02; // Very slow walking speed
  } else if (state.wave === 2) {
    if (rand < 0.15) {
      type = 'runner';
      color = 0x5fd35f;
      health = 8;
      speed = 0.05;
    } else {
      type = 'normal';
      health = 12;
      speed = 0.03;
    }
  } else {
    // Wave 3+
    if (rand < 0.22) {
      type = 'runner';
      color = 0x5fd35f;
      health = 6 + state.wave * 1.5;
      speed = 0.07 + Math.min(0.05, state.wave * 0.003);
    } else if (rand > 0.82) {
      type = 'tank';
      color = 0x2e7d32;
      health = 45 + state.wave * 12;
      speed = 0.015 + Math.min(0.02, state.wave * 0.001);
    } else {
      type = 'normal';
      health = 12 + state.wave * 3;
      speed = 0.035 + Math.min(0.045, state.wave * 0.003);
    }
  }

  const zGroup = createDetailedZombie(type);
  zGroup.position.set(startX, baseHeight, startZ);
  scene.add(zGroup);
  
  if (state.world === 2) {
    tintZombieBody(zGroup, color);
  }

  const skinColor = zGroup.userData.baseColor;

  state.zombies.push({
    mesh: zGroup,
    type: type,
    color: color,
    baseColor: skinColor,
    health: health,
    maxHealth: health,
    speed: speed,
    baseHeight: baseHeight,
    poisoned: false,
    poisonTimer: 0,
    burning: false,
    burnTimer: 0,
    attackCooldown: 0
  });
}

function checkWaveCompletion() {
  if (zombiesToSpawn === 0 && state.zombies.length === 0 && waveInProgress) {
    waveInProgress = false;
    state.wavesSurvived = Math.max(state.wavesSurvived, state.wave);
    awardMathTokens(2, 'Wave cleared: +2 Math Tokens');
    showWaveSplash(`WAVE ${state.wave} SURVIVED  +2 TOKENS`);
    
    // Decrement temporary weapon waves
    if (state.tempWeaponKey) {
      state.tempWeaponWavesLeft--;
      if (state.tempWeaponWavesLeft <= 0) {
        const tempWpn = state.weapons[state.tempWeaponKey];
        if (tempWpn) {
          tempWpn.unlocked = false;
          tempWpn.ammo = 0;
          showNotification(`Temporary weapon ${tempWpn.name} expired!`);
          if (state.currentWeapon === state.tempWeaponKey) {
            state.currentWeapon = 'pistol';
          }
        }
        state.tempWeaponKey = null;
        state.tempWeaponWavesLeft = 0;
      } else {
        showNotification(`Temporary weapon ${state.weapons[state.tempWeaponKey].name}: ${state.tempWeaponWavesLeft} wave(s) remaining.`);
      }
    }
    
    state.wave++;
    state.nextWaveCountdown = 15000; // 15 seconds break countdown
    updatePortalSign();
    updateHUD();
    updateStartWaveButton();
    autoSaveCurrentRun(true);
  }
}

function showWaveSplash(msg) {
  const div = document.createElement('div');
  div.style.position = 'absolute';
  div.style.top = '30%';
  div.style.left = '50%';
  div.style.transform = 'translate(-50%, -50%)';
  div.style.fontFamily = 'var(--font-hud)';
  div.style.fontSize = '2.5rem';
  div.style.fontWeight = '900';
  div.style.color = 'var(--cyan)';
  div.style.textShadow = '0 0 15px var(--cyan)';
  div.style.zIndex = '50';
  div.style.pointerEvents = 'none';
  div.innerText = msg;
  div.style.animation = 'floatUp 2.5s forwards';
  document.body.appendChild(div);
  
  setTimeout(() => div.remove(), 2500);
}

// --- CASTLE DAMAGE MECHANICS ---
function damageCastle(amt) {
  playSound('damage');
  state.castleHealth = Math.max(0, state.castleHealth - amt);
  updateHUD();
  
  // visual color shake for shield
  if (castleShieldMesh) {
    castleShieldMesh.material.color.setHex(0xff007f);
    setTimeout(() => {
      if (castleShieldMesh) castleShieldMesh.material.color.setHex(0x00f2fe);
    }, 150);
  }

  // Castle destroyed Check
  if (state.castleHealth <= 0) {
    triggerGameOver();
  }
}

function awardMathTokens(amount, message = '') {
  state.mathTokens += amount;
  updateHUD();
  if (message) {
    showNotification(message);
  }
}

// --- DEFENSE MECHANISM (BARRICADES, SOLDIERS, TURRETS) ---
function updateDefenses(dt) {
  const scale = dt / 16.6 * state.timeScale;
  const now = Date.now();

  for (let i = state.defenses.length - 1; i >= 0; i--) {
    const d = state.defenses[i];

    // Check destruction
    if (d.health <= 0) {
      spawnSparkBurst(d.mesh.position, 0x8b5a2b, 10);
      scene.remove(d.mesh);
      state.defenses.splice(i, 1);
      continue;
    }

    if (d.type === 'soldier') {
      // Patrol behavior: circular walking route
      d.angle += 0.012 * scale;
      const originX = d.originX;
      const originZ = d.originZ;
      d.mesh.position.set(
        originX + Math.cos(d.angle) * 3.5,
        state.groundY,
        originZ + Math.sin(d.angle) * 3.5
      );

      // Target selection & aiming
      const target = getClosestZombie(d.mesh.position, 13);
      if (target) {
        // Face zombie
        d.mesh.rotation.y = Math.atan2(
          target.mesh.position.x - d.mesh.position.x,
          target.mesh.position.z - d.mesh.position.z
        );
        // Shoot
        if (now - d.lastShoot > 850) {
          playSound('shoot');
          const shootDir = new THREE.Vector3().subVectors(target.mesh.position, d.mesh.position);
          shootDir.y = 0;
          shootDir.normalize();
          spawnBullet(d.mesh.position.clone().add(new THREE.Vector3(0, 0.4, 0)), shootDir, 5, 0.35, 'bullet', true);
          d.lastShoot = now;
        }
      }
    } else if (d.type === 'turret') {
      // Standing behavior
      const target = getClosestZombie(d.mesh.position, 17);
      if (target) {
        // Rotate turret head (second child in group)
        const head = d.mesh.getObjectByName('turretHead');
        if (head) {
          const relativeTarget = target.mesh.position.clone().sub(d.mesh.position);
          head.rotation.y = Math.atan2(relativeTarget.x, relativeTarget.z);
        }
        
        // Shoot lasers
        if (now - d.lastShoot > 450) {
          playSound('laser');
          const shootDir = new THREE.Vector3().subVectors(target.mesh.position, d.mesh.position);
          shootDir.y = 0;
          shootDir.normalize();
          spawnBullet(d.mesh.position.clone().add(new THREE.Vector3(0, 1.2, 0)), shootDir, 7, 0.5, 'laser', true);
          d.lastShoot = now;
        }
      }
    } else if (d.type === 'tesla') {
      const target = getClosestZombie(d.mesh.position, 15);
      if (target) {
        if (now - d.lastShoot > 1100) {
          playSound('laser');
          
          target.health -= 25;
          spawnSparkBurst(target.mesh.position, 0xbc13fe, 5);
          
          // Chain link lightning strike
          const pos = target.mesh.position;
          let secondaryTarget = null;
          let minSecondDist = 6;
          for (let z of state.zombies) {
            if (z.mesh.uuid === target.mesh.uuid) continue;
            const dist = pos.distanceTo(z.mesh.position);
            if (dist < minSecondDist) {
              minSecondDist = dist;
              secondaryTarget = z;
            }
          }
          if (secondaryTarget) {
            secondaryTarget.health -= 15;
            spawnSparkBurst(secondaryTarget.mesh.position, 0xbc13fe, 3);
            drawLightningBeam(d.mesh.position.clone().add(new THREE.Vector3(0, 1.8, 0)), pos, secondaryTarget.mesh.position);
          } else {
            drawLightningBeam(d.mesh.position.clone().add(new THREE.Vector3(0, 1.8, 0)), pos, null);
          }
          
          d.lastShoot = now;
        }
      }
    }
  }
}

// Find closest zombie within search radius
function getClosestZombie(pos, radius) {
  let closest = null;
  let minDist = radius;
  for (let z of state.zombies) {
    const d = pos.distanceTo(z.mesh.position);
    if (d < minDist) {
      minDist = d;
      closest = z;
    }
  }
  return closest;
}

// --- SHOP TRIGGERS & PROXIMITY ---
function checkShopProximity() {
  if (state.placingDefense) return; // ignore shop during placement mode
  
  let nearShop = null;
  let nearBag = null;
  
  if (state.player) {
    // Check for loot bags first
    for (let bag of state.lootBags) {
      const dist = state.player.position.distanceTo(bag.mesh.position);
      if (dist < 3.0) {
        nearBag = bag;
        break;
      }
    }
    
    if (!nearBag) {
      for (let shop of state.shops) {
        const shopPos = new THREE.Vector3(shop.x, state.groundY, shop.z);
        const dist = state.player.position.distanceTo(shopPos);
        if (dist < shop.radius) {
          nearShop = shop;
          break;
        }
      }
    }
  }

  if (nearBag) {
    state.activeLootBag = nearBag;
    state.activeShopZone = null;
    nearbyShopName.innerText = 'Loot Bag';
    proximityIndicator.classList.add('active');
  } else if (nearShop) {
    state.activeLootBag = null;
    state.activeShopZone = nearShop;
    nearbyShopName.innerText = nearShop.name;
    proximityIndicator.classList.add('active');
  } else {
    state.activeLootBag = null;
    state.activeShopZone = null;
    proximityIndicator.classList.remove('active');
  }
}

// Helper to draw an epic blueprint-style SVG for shop items
function getItemImageSVG(itemId) {
  let path = '';
  let color = '#00f2fe'; // cyan default
  
  if (itemId.includes('basic') || itemId.includes('smg')) color = '#00f2fe'; // tier 1
  else if (itemId.includes('poison') || itemId.includes('piercing') || itemId.includes('shotgun') || itemId.includes('plasma') || itemId.includes('rifle') || itemId.includes('soldier')) color = '#ff007f'; // tier 2
  else color = '#ffd700'; // tier 3 (laser, rpg, defenses, explosive, turret)

  switch (itemId) {
    case 'ammo_basic':
      path = `<rect x="70" y="35" width="60" height="50" rx="4" fill="none" stroke="${color}" stroke-width="3"/>
              <line x1="70" y1="52" x2="130" y2="52" stroke="${color}" stroke-width="2"/>
              <circle cx="85" cy="68" r="4" fill="${color}"/>
              <circle cx="100" cy="68" r="4" fill="${color}"/>
              <circle cx="115" cy="68" r="4" fill="${color}"/>`;
      break;
    case 'ammo_poison':
      path = `<path d="M100 25 C115 25 125 35 120 50 C130 60 120 85 100 85 C80 85 70 60 80 50 C75 35 85 25 100 25 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <circle cx="93" cy="50" r="3" fill="${color}"/>
              <circle cx="107" cy="50" r="3" fill="${color}"/>
              <path d="M93 68 Q100 62 107 68" fill="none" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'ammo_piercing':
      path = `<path d="M60 60 L100 45 L140 60 L100 75 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <line x1="50" y1="60" x2="150" y2="60" stroke="${color}" stroke-width="2" stroke-dasharray="4,4"/>
              <path d="M100 35 L120 60 L100 85" fill="none" stroke="${color}" stroke-dasharray="2,2"/>`;
      break;
    case 'ammo_explosive':
      path = `<path d="M100 25 L112 48 L137 52 L119 70 L123 95 L100 83 L77 95 L81 70 L63 52 L88 48 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <circle cx="100" cy="60" r="10" fill="none" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'ammo_rpg':
      path = `<path d="M60 60 L75 50 L115 50 L135 60 L115 70 L75 70 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <path d="M135 60 L145 60" stroke="${color}" stroke-width="3"/>
              <path d="M60 50 L60 70 M55 52 L55 68" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'ammo_rifle':
      path = `<rect x="85" y="35" width="30" height="50" rx="3" fill="none" stroke="${color}" stroke-width="3"/>
              <path d="M85 55 L115 55 M85 70 L115 70" stroke="${color}" stroke-width="2"/>
              <path d="M100 35 L100 20 L105 20 L100 35" fill="none" stroke="${color}" stroke-width="2"/>`;
      break;
      
    case 'wpn_smg':
      path = `<path d="M50 70 L130 70 L130 55 L90 55 L90 45 L50 45 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <rect x="75" y="70" width="10" height="25" fill="none" stroke="${color}" stroke-width="2"/>
              <rect x="110" y="70" width="10" height="15" fill="none" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'wpn_shotgun':
      path = `<path d="M40 70 L150 62 L150 50 L70 50 L50 60 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <rect x="75" y="60" width="35" height="8" fill="none" stroke="${color}" stroke-width="2"/>
              <path d="M50 60 L40 80" stroke="${color}" stroke-width="3"/>`;
      break;
    case 'wpn_plasma':
      path = `<path d="M50 65 L130 65 L140 50 L80 50 L70 55 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <circle cx="110" cy="58" r="12" fill="none" stroke="${color}" stroke-width="2"/>
              <circle cx="110" cy="58" r="6" fill="${color}"/>`;
      break;
    case 'wpn_laser':
      path = `<path d="M50 65 L140 65 L145 50 L90 50 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <line x1="145" y1="58" x2="190" y2="58" stroke="${color}" stroke-width="3"/>
              <circle cx="70" cy="58" r="10" fill="none" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'wpn_rpg':
      path = `<rect x="50" y="45" width="90" height="20" rx="3" fill="none" stroke="${color}" stroke-width="3"/>
              <path d="M140 40 L160 55 L140 70 Z" fill="none" stroke="${color}" stroke-width="2"/>
              <rect x="75" y="65" width="12" height="20" fill="none" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'wpn_rifle':
      path = `<path d="M40 68 L50 55 L145 55 L150 63 L65 63 L60 68 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <path d="M145 58 L155 58" stroke="${color}" stroke-width="2"/>
              <path d="M78 63 Q82 78 88 88" fill="none" stroke="${color}" stroke-width="2.5"/>
              <rect x="95" y="47" width="22" height="8" fill="none" stroke="${color}" stroke-width="2"/>
              <path d="M40 68 L30 68 L25 58 L45 58 Z" fill="none" stroke="${color}" stroke-width="2"/>`;
      break;
      
    case 'def_barricade':
      path = `<line x1="50" y1="80" x2="150" y2="80" stroke="${color}" stroke-width="4"/>
              <line x1="60" y1="80" x2="75" y2="40" stroke="${color}" stroke-width="3"/>
              <line x1="140" y1="80" x2="125" y2="40" stroke="${color}" stroke-width="3"/>
              <line x1="75" y1="45" x2="125" y2="45" stroke="${color}" stroke-width="3"/>
              <line x1="65" y1="75" x2="135" y2="45" stroke="${color}" stroke-width="2"/>
              <line x1="135" y1="75" x2="65" y2="45" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'def_soldier':
      path = `<circle cx="100" cy="45" r="16" fill="none" stroke="${color}" stroke-width="3"/>
              <path d="M70 90 C70 70 80 65 100 65 C120 65 130 70 130 90 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <path d="M85 45 L115 45 M100 30 L100 45" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'def_turret':
      path = `<path d="M70 85 L130 85 L115 55 L85 55 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <circle cx="100" cy="45" r="12" fill="none" stroke="${color}" stroke-width="3"/>
              <line x1="110" y1="45" x2="150" y2="45" stroke="${color}" stroke-width="3"/>
              <line x1="110" y1="50" x2="145" y2="50" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'def_tesla':
      path = `<path d="M80 85 L120 85 L108 50 L92 50 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <circle cx="100" cy="40" r="10" fill="none" stroke="${color}" stroke-width="3"/>
              <line x1="80" y1="85" x2="120" y2="85" stroke="${color}" stroke-width="4"/>`;
      break;
    case 'heal_basic':
      path = `<rect x="75" y="40" width="50" height="40" rx="4" fill="none" stroke="${color}" stroke-width="3"/>
              <line x1="100" y1="48" x2="100" y2="72" stroke="${color}" stroke-width="4"/>
              <line x1="88" y1="60" x2="112" y2="60" stroke="${color}" stroke-width="4"/>`;
      break;
    case 'heal_full':
      path = `<rect x="70" y="35" width="60" height="50" rx="6" fill="none" stroke="${color}" stroke-width="3"/>
              <circle cx="100" cy="60" r="14" fill="none" stroke="${color}" stroke-width="2"/>
              <line x1="100" y1="52" x2="100" y2="68" stroke="${color}" stroke-width="3"/>
              <line x1="92" y1="60" x2="108" y2="60" stroke="${color}" stroke-width="3"/>`;
      break;
    case 'upgrade_max_health':
      path = `<path d="M100 20 L135 32 L135 68 L100 95 L65 68 L65 32 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <line x1="100" y1="40" x2="100" y2="70" stroke="${color}" stroke-width="4"/>
              <line x1="85" y1="55" x2="115" y2="55" stroke="${color}" stroke-width="4"/>`;
      break;
    case 'wpn_railgun':
      path = `<path d="M40 65 L160 65 L160 55 L90 55 L90 45 L40 45 Z" fill="none" stroke="${color}" stroke-width="3"/>
              <line x1="100" y1="55" x2="150" y2="55" stroke="${color}" stroke-width="2"/>
              <rect x="70" y="65" width="12" height="18" fill="none" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'wpn_disintegrator':
      path = `<circle cx="100" cy="58" r="18" fill="none" stroke="${color}" stroke-width="3"/>
              <circle cx="100" cy="58" r="8" fill="none" stroke="${color}" stroke-width="2"/>
              <path d="M45 58 L82 58 M118 58 L155 58" stroke="${color}" stroke-width="2.5"/>`;
      break;
    case 'ammo_railgun':
      path = `<rect x="80" y="35" width="40" height="50" rx="3" fill="none" stroke="${color}" stroke-width="3"/>
              <line x1="80" y1="50" x2="120" y2="50" stroke="${color}" stroke-width="2"/>
              <line x1="80" y1="70" x2="120" y2="70" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'ammo_disintegrator':
      path = `<circle cx="100" cy="60" r="16" fill="none" stroke="${color}" stroke-width="3"/>
              <circle cx="100" cy="60" r="6" fill="${color}"/>`;
      break;
    default:
      path = `<circle cx="100" cy="60" r="25" fill="none" stroke="${color}" stroke-width="3"/>`;
  }

  return `
    <div class="shop-item-pic-container">
      <svg width="100%" height="100%" viewBox="0 0 200 120" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="grid_${itemId}" width="15" height="15" patternUnits="userSpaceOnUse">
            <path d="M 15 0 L 0 0 0 15" fill="none" stroke="${color}15" stroke-width="1"/>
          </pattern>
          <filter id="glow_${itemId}">
            <feGaussianBlur stdDeviation="3" result="coloredBlur"/>
            <feMerge>
              <feMergeNode in="coloredBlur"/>
              <feMergeNode in="SourceGraphic"/>
            </feMerge>
          </filter>
        </defs>
        <rect width="100%" height="100%" fill="var(--bg-color)" />
        <rect width="100%" height="100%" fill="url(#grid_${itemId})" />
        <rect x="5" y="5" width="190" height="110" rx="6" fill="none" stroke="${color}30" stroke-width="1.5" />
        <g filter="url(#glow_${itemId})">
          ${path}
        </g>
      </svg>
    </div>
  `;
}

// --- SHOP MENUS INTERACTION ---
function openShop(shop) {
  state.paused = true;
  state.timeScale = 0.12;
  isMouseFireHeld = false;
  
  // Sync operator buttons active state with actual state.mathOperator
  opButtons.forEach(btn => {
    if (btn.getAttribute('data-op') === state.mathOperator) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });
  
  document.getElementById('shopTitle').innerHTML = `<ion-icon name="cart-outline"></ion-icon> ${shop.name}`;
  
  // Populate dynamically
  let items = [];
  if (shop.type === 'ammo') items = SHOP_ITEMS.ammo;
  else if (shop.type === 'armory') items = SHOP_ITEMS.armory;
  else if (shop.type === 'defenses') items = SHOP_ITEMS.defenses;
  else if (shop.type === 'health') items = SHOP_ITEMS.health;

  shopItemsGrid.innerHTML = '';
  items.forEach(item => {
    let tierText = 'Easy';
    let tierClass = 'tier-easy';
    if (item.tier === 2) { tierText = 'Medium'; tierClass = 'tier-medium'; }
    if (item.tier === 3) { tierText = 'Hard'; tierClass = 'tier-hard'; }

    const unlockKey = item.action.startsWith('unlock_') ? item.action.replace('unlock_', '') : null;
    const isWeaponOwned = Boolean(unlockKey && state.weapons[unlockKey]?.unlocked);
    const outOfTokens = state.mathTokens <= 0;
    const buttonLabel = outOfTokens ? 'No Tokens' : isWeaponOwned ? 'Refill Challenge' : 'Challenge';
    const ownedBadge = isWeaponOwned ? '<span class="owned-badge">Owned</span>' : '';

    const card = document.createElement('div');
    card.className = 'shop-card';
    card.innerHTML = `
      <span class="card-tier ${tierClass}">${tierText} Math</span>
      ${ownedBadge}
      ${getItemImageSVG(item.id)}
      <h3 class="card-title">${item.name}</h3>
      <p class="card-desc">${item.desc}</p>
      <button class="buy-button ${outOfTokens ? 'disabled-btn' : ''}" data-shop-type="${shop.type}" data-item-id="${item.id}" onclick="triggerChallenge('${shop.type}', '${item.id}')">
        <ion-icon name="${outOfTokens ? 'lock-closed-outline' : 'checkbox-outline'}"></ion-icon> ${buttonLabel}
      </button>
    `;
    shopItemsGrid.appendChild(card);
  });

  shopModal.classList.add('active');
  updateCursorState();
}

function closeShop() {
  state.paused = false;
  state.timeScale = 1.0;
  shopModal.classList.remove('active');
  updateCursorState();
}

// Bind custom functions to window namespace so inline onclick handlers in HTML string work
window.triggerChallenge = function(shopType, itemId) {
  if (state.mathTokens <= 0) {
    showNotification('No Math Tokens. Defeat zombies or survive a wave to earn more.');
    return;
  }

  // Find item configurations (FIXED: added Castle Health shop lookup!)
  let items = [];
  if (shopType === 'ammo') items = SHOP_ITEMS.ammo;
  else if (shopType === 'armory') items = SHOP_ITEMS.armory;
  else if (shopType === 'defenses') items = SHOP_ITEMS.defenses;
  else if (shopType === 'health') items = SHOP_ITEMS.health;

  const item = items.find(i => i.id === itemId);
  if (!item) return;

  state.mathPendingItem = item;
  state.mathTokens--;
  state.mathChallengeResolved = false;
  state.mathQuestionsAnswered = 0;
  updateHUD();
  
  // Close shop menu, open math challenge modal
  shopModal.classList.remove('active');
  
  // Generate equation
  const equation = generateQuestion(item.tier, state.mathOperator);
  state.mathCurrentAnswer = equation.answer;
  
  mathPendingItemName.innerText = item.name;
  mathEquation.innerText = equation.question;
  mathAnswerInput.value = '';
  
  // Set progress text
  const progressEl = document.getElementById('mathProgress');
  if (progressEl) {
    progressEl.innerText = `Question 1 of ${state.mathTotalQuestionsNeeded}`;
  }
  
  mathModal.classList.add('active');
  mathAnswerInput.focus();

  // Reset visual state
  mathFeedback.className = 'math-feedback';
  
  // Timer setup
  const baseTime = item.tier === 1 ? 16000 : item.tier === 2 ? 12000 : 9000;
  state.mathTimerDuration = baseTime;
  state.mathTimerStart = Date.now();
  
  if (state.mathTimerInterval) clearInterval(state.mathTimerInterval);
  state.mathTimerInterval = setInterval(updateMathTimer, 50);
};

function updateMathTimer() {
  const elapsed = Date.now() - state.mathTimerStart;
  const ratio = Math.max(0, 1 - (elapsed / state.mathTimerDuration));
  
  mathTimer.style.transform = `scaleX(${ratio})`;
  
  if (ratio <= 0) {
    clearInterval(state.mathTimerInterval);
    handleMathAnswer(null); // Timeout is wrong answer
  }
}

function closeMathChallenge() {
  if (state.mathTimerInterval) clearInterval(state.mathTimerInterval);
  if (!state.mathChallengeResolved) {
    state.mathChallengeResolved = true;
    showNotification('Challenge abandoned: Math Token lost');
  }
  mathModal.classList.remove('active');
  mathFeedback.className = 'math-feedback'; // reset feedback overlay to prevent mouse blocking
  // Re-open shop menu to allow selection
  if (state.activeShopZone) {
    openShop(state.activeShopZone);
  } else {
    closeShop();
  }
}

// --- MATH FORM SUBMISSION ---
mathForm.addEventListener('submit', e => {
  e.preventDefault();
  const rawInput = parseInt(mathAnswerInput.value);
  handleMathAnswer(rawInput);
});

function handleMathAnswer(userAnswer) {
  if (state.mathChallengeResolved) return;

  if (state.mathTimerInterval) clearInterval(state.mathTimerInterval);
  
  const isCorrect = (userAnswer === state.mathCurrentAnswer);
  
  if (isCorrect) {
    state.mathQuestionsAnswered++;
    state.mathSuccessCount++;
    
    // Check if they completed all questions
    if (state.mathQuestionsAnswered >= state.mathTotalQuestionsNeeded) {
      state.mathChallengeResolved = true;
      playSound('success');
      mathFeedback.className = 'math-feedback active success';
      mathFeedback.querySelector('.feedback-icon').innerHTML = '<ion-icon name="checkmark-circle"></ion-icon>';
      mathFeedback.querySelector('.feedback-text').innerText = 'ALL CORRECT! SYSTEM UNLOCKED';
      
      // Delay slightly to show feedback before closing modals and rewarding
      setTimeout(() => {
        mathModal.classList.remove('active');
        mathFeedback.className = 'math-feedback'; // reset feedback overlay to prevent mouse blocking
        grantShopItem(state.mathPendingItem);
      }, 1200);
    } else {
      // Progress to next question
      playSound('success');
      mathFeedback.className = 'math-feedback active success';
      mathFeedback.querySelector('.feedback-icon').innerHTML = '<ion-icon name="checkmark-circle"></ion-icon>';
      mathFeedback.querySelector('.feedback-text').innerText = `CORRECT! (${state.mathQuestionsAnswered}/${state.mathTotalQuestionsNeeded})`;
      
      setTimeout(() => {
        // Hide feedback
        mathFeedback.className = 'math-feedback';
        
        // Generate new equation
        const equation = generateQuestion(state.mathPendingItem.tier, state.mathOperator);
        state.mathCurrentAnswer = equation.answer;
        
        // Update display
        mathEquation.innerText = equation.question;
        mathAnswerInput.value = '';
        const progressEl = document.getElementById('mathProgress');
        if (progressEl) {
          progressEl.innerText = `Question ${state.mathQuestionsAnswered + 1} of ${state.mathTotalQuestionsNeeded}`;
        }
        
        mathAnswerInput.focus();
        
        // Reset timer
        state.mathTimerStart = Date.now();
        if (state.mathTimerInterval) clearInterval(state.mathTimerInterval);
        state.mathTimerInterval = setInterval(updateMathTimer, 50);
      }, 800);
    }
  } else {
    state.mathChallengeResolved = true;
    playSound('fail');
    mathFeedback.className = 'math-feedback active error';
    mathFeedback.querySelector('.feedback-icon').innerHTML = '<ion-icon name="alert-circle"></ion-icon>';
    mathFeedback.querySelector('.feedback-text').innerText = `ERROR! Answer was: ${state.mathCurrentAnswer}`;
    
    setTimeout(() => {
      mathModal.classList.remove('active');
      mathFeedback.className = 'math-feedback'; // reset feedback overlay to prevent mouse blocking
      // Reopen shop base menu
      if (state.activeShopZone) {
        openShop(state.activeShopZone);
      } else {
        closeShop();
      }
    }, 2000);
  }
}

function grantShopItem(item) {
  // 1. Refills / modifications of ammo
  if (item.action.startsWith('refill_')) {
    const wpnKey = item.action.replace('refill_', '');
    state.weapons[wpnKey].unlocked = true;
    state.weapons[wpnKey].ammo = state.weapons[wpnKey].maxAmmo;
    state.currentWeapon = wpnKey;
    
    // Custom refill logic: basic ammo refill also refills the pistol
    if (wpnKey === 'smg') {
      state.weapons.pistol.ammo = state.weapons.pistol.maxAmmo;
    }
    
    showNotification(`Equipped ${state.weapons[wpnKey].name} with Full Ammo!`);
  } 
  else if (item.action.startsWith('mod_')) {
    const modKey = item.action.replace('mod_', '');
    state.ammoModifiers[modKey] = true;
    showNotification(`Unlocked ${item.name} Modifications!`);
  }
  // 2. Unlocking weapons
  else if (item.action.startsWith('unlock_')) {
    const wpnKey = item.action.replace('unlock_', '');
    state.weapons[wpnKey].unlocked = true;
    state.weapons[wpnKey].ammo = state.weapons[wpnKey].maxAmmo;
    state.currentWeapon = wpnKey;
    showNotification(`Unlocked & Equipped ${state.weapons[wpnKey].name}!`);
  }
  // 3. Castle defenses placements
  else if (item.action.startsWith('place_')) {
    const defKey = item.action.replace('place_', '');
    state.placingDefense = defKey;
    closeShop();
    showNotification(`PLACEMENT ACTIVE: Click anywhere to deploy!`);
    createHologramPreviewMesh(defKey);
    return; // Don't close standard states
  }
  // 4. Castle HP / repairs
  else if (item.action.startsWith('heal_')) {
    const healAmt = item.action.replace('heal_', '');
    if (healAmt === 'full') {
      state.castleHealth = state.castleMaxHealth;
      showNotification('Castle health fully restored!');
    } else {
      const amt = parseInt(healAmt);
      state.castleHealth = Math.min(state.castleMaxHealth, state.castleHealth + amt);
      showNotification(`Restored Castle health by +${amt} HP!`);
    }
  }
  else if (item.action.startsWith('upgrade_max_hp_')) {
    const amt = parseInt(item.action.replace('upgrade_max_hp_', ''));
    state.castleMaxHealth += amt;
    state.castleHealth += amt; // heal by same amount
    showNotification(`Upgraded Castle Fortifications: +${amt} Max HP!`);
  }

  // Resume game
  closeShop();
  updateHUD();
  autoSaveCurrentRun(true);
}

function checkNuclearCheat() {
  if (keys.n && keys.b) {
    keys.n = false;
    keys.b = false;
    triggerNuclearCheat();
  }
}

function openWaveSkipModal() {
  state.paused = true;
  state.timeScale = 0.0;
  if (waveSkipModal) {
    waveSkipModal.classList.add('active');
    if (waveSkipInput) {
      waveSkipInput.value = '';
      waveSkipInput.focus();
    }
  }
}

function closeWaveSkipModal() {
  state.paused = false;
  state.timeScale = 1.0;
  if (waveSkipModal) {
    waveSkipModal.classList.remove('active');
  }
}

function skipToWave(targetWave) {
  if (targetWave < 1) return;
  
  // Clear existing zombies
  state.zombies.forEach(z => {
    if (z.hpEl) { z.hpEl.remove(); z.hpEl = null; }
    disposeZombieInstance(z.mesh);
    scene.remove(z.mesh);
  });
  state.zombies = [];
  
  // Clear bullets
  state.bullets.forEach(b => scene.remove(b.mesh));
  state.bullets = [];
  
  // Reset wave states
  waveInProgress = false;
  state.wave = targetWave;
  state.wavesSurvived = Math.max(0, targetWave - 1);
  zombiesToSpawn = 0;
  state.nextWaveCountdown = 0;
  
  if (nextWaveTimeout) {
    clearTimeout(nextWaveTimeout);
    nextWaveTimeout = null;
  }
  
  showWaveSplash(`WARPED TO WAVE ${targetWave}`);
  updatePortalSign();
  updateHUD();
  updateStartWaveButton();
  showNotification(`Cheat activated: skipped to Wave ${targetWave}`);
  autoSaveCurrentRun(false);
}

function triggerInstantBuy(btn) {
  const shopType = btn.dataset.shopType;
  const itemId = btn.dataset.itemId;
  
  if (!shopType || !itemId) return;
  
  let items = [];
  if (shopType === 'ammo') items = SHOP_ITEMS.ammo;
  else if (shopType === 'armory') items = SHOP_ITEMS.armory;
  else if (shopType === 'defenses') items = SHOP_ITEMS.defenses;
  else if (shopType === 'health') items = SHOP_ITEMS.health;
  
  const item = items.find(i => i.id === itemId);
  if (!item) return;
  
  playSound('success');
  grantShopItem(item);
  showNotification(`Cheat activated: instantly acquired ${item.name}!`);
}

function triggerNuclearCheat() {
  if (activeNuke) return; // Allow only one active strike at a time
  
  showWaveSplash('NUCLEAR STRIKE AUTHORIZED');
  showNotification('Cheat Code Activated: Pointy Nuclear Bomb Incoming!');
  
  // Create nuke model mesh
  const mesh = createNuclearBombMesh();
  
  // Drop it in the center of the arena (X = 0, Z = 0) from high up (Y = 45)
  mesh.position.set(0, 45, 0);
  mesh.rotation.x = Math.PI / 2; // point nose downwards
  scene.add(mesh);
  
  activeNuke = {
    mesh: mesh,
    speed: 0.65
  };
}

function detonateNuke(pos) {
  // Play large explosion sound
  playSound('explosion');
  
  // Spawn a massive expanding dome (increased radius to 50 for extra impact)
  const domeGeo = new THREE.SphereGeometry(50, 32, 24, 0, Math.PI * 2, 0, Math.PI / 2);
  const domeMat = new THREE.MeshBasicMaterial({
    color: 0xff3300,
    wireframe: true,
    transparent: true,
    opacity: 0.75
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.position.copy(pos);
  dome.position.y = 0.05;
  dome.name = 'nukeDome';
  scene.add(dome);
  
  // Add as particle to expand and fade over 1.2 seconds (1200ms)
  state.particles.push({
    mesh: dome,
    velocity: new THREE.Vector3(0, 0, 0),
    life: 1200
  });
  
  // --- SONIC BOOM RING ---
  const sonicGeo = new THREE.RingGeometry(1, 1.5, 48);
  sonicGeo.rotateX(-Math.PI / 2);
  const sonicMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const sonicBoom = new THREE.Mesh(sonicGeo, sonicMat);
  sonicBoom.position.copy(pos);
  sonicBoom.position.y = 0.2; // slightly above ground
  sonicBoom.name = 'nukeSonicBoom';
  scene.add(sonicBoom);
  
  state.particles.push({
    mesh: sonicBoom,
    velocity: new THREE.Vector3(0, 0, 0),
    life: 1500,
    maxLife: 1500
  });

  // --- MUSHROOM CLOUD ---
  const mushroomGroup = new THREE.Group();
  mushroomGroup.name = 'nukeMushroom';
  mushroomGroup.position.copy(pos);
  mushroomGroup.position.y = 0.05; // start at ground level
  
  // Stem geometry (grows from ground up)
  const stemGeo = new THREE.CylinderGeometry(0.3, 1.8, 10, 16);
  stemGeo.translate(0, 5, 0); // shift origin to bottom
  const stemMat = new THREE.MeshBasicMaterial({
    color: 0xff8800, // orange-red glow
    transparent: true,
    opacity: 0.8,
    depthWrite: false
  });
  stemMat.userData = { baseOpacity: 0.8 };
  const stem = new THREE.Mesh(stemGeo, stemMat);
  mushroomGroup.add(stem);
  
  // Cap Group
  const capGroup = new THREE.Group();
  capGroup.position.y = 10; // top of stem
  
  // Create a billowing cluster of spheres
  const puffMatRed = new THREE.MeshBasicMaterial({ color: 0xff3300, transparent: true, opacity: 0.85, depthWrite: false });
  puffMatRed.userData = { baseOpacity: 0.85 };
  
  const puffMatDark = new THREE.MeshBasicMaterial({ color: 0x3a3530, transparent: true, opacity: 0.75, depthWrite: false });
  puffMatDark.userData = { baseOpacity: 0.75 };
  
  const puffMatOrange = new THREE.MeshBasicMaterial({ color: 0xff6600, transparent: true, opacity: 0.8, depthWrite: false });
  puffMatOrange.userData = { baseOpacity: 0.8 };
  
  // Center main puff
  const mainPuff = new THREE.Mesh(new THREE.SphereGeometry(3.5, 12, 12), puffMatOrange);
  capGroup.add(mainPuff);
  
  // Ring of lower red puffs
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const puff = new THREE.Mesh(new THREE.SphereGeometry(2.5, 8, 8), puffMatRed);
    puff.position.set(Math.cos(angle) * 2.5, -0.8, Math.sin(angle) * 2.5);
    capGroup.add(puff);
  }
  
  // Ring of upper dark smoke puffs
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + 0.5;
    const puff = new THREE.Mesh(new THREE.SphereGeometry(2.2, 8, 8), puffMatDark);
    puff.position.set(Math.cos(angle) * 2.0, 1.2, Math.sin(angle) * 2.0);
    capGroup.add(puff);
  }
  
  mushroomGroup.add(capGroup);
  scene.add(mushroomGroup);
  
  state.particles.push({
    mesh: mushroomGroup,
    velocity: new THREE.Vector3(0, 0, 0),
    life: 2500, // lasts longer to show the smoke clearing
    maxLife: 2500
  });
  
  // Spawn massive fire bursts from ground impact
  const fGeo = new THREE.BoxGeometry(0.8, 0.8, 0.8);
  const fMat = new THREE.MeshBasicMaterial({ color: 0xffaa00 });
  for (let i = 0; i < 60; i++) {
    const fMesh = new THREE.Mesh(fGeo, fMat);
    fMesh.position.copy(pos);
    scene.add(fMesh);
    
    state.particles.push({
      mesh: fMesh,
      velocity: new THREE.Vector3(
        (Math.random() - 0.5) * 1.5,
        Math.random() * 0.8 + 0.2,
        (Math.random() - 0.5) * 1.5
      ),
      life: 1000 + Math.random() * 1000
    });
  }
  
  // Trigger extremely intense camera shake
  shakeTime = 3000; // 3.0s duration
  shakeIntensity = 6.0; // 6.0 intensity (very violent shake)
  
  // Wipe out all zombies
  state.zombies.forEach(z => {
    z.health = 0;
    spawnSparkBurst(z.mesh.position, z.color, 8);
  });
  zombiesToSpawn = 0;
  
  // Advance to next wave
  setTimeout(() => {
    checkWaveCompletion();
  }, 100);
}

function transitionToWorld2() {
  state.world = 2;
  playSound('success');
  showWaveSplash('ENTERING DIMENSION 2: THE VOID');
  showNotification('Dimension Shift Active: Elite weapons and defenses unlocked!');
  
  // Dynamically inject World 2 items into SHOP_ITEMS if not already present
  if (!SHOP_ITEMS.ammo.some(i => i.id === 'ammo_railgun')) {
    SHOP_ITEMS.ammo.push(
      { id: 'ammo_railgun', name: 'Railgun Slugs', desc: 'Refills Railgun hyper-beam ammunition (+30 slugs).', tier: 2, action: 'refill_railgun' },
      { id: 'ammo_disintegrator', name: 'Singularity Core', desc: 'Refills Disintegrator core ammunition (+3 cores).', tier: 3, action: 'refill_disintegrator' }
    );
    SHOP_ITEMS.armory.push(
      { id: 'wpn_railgun', name: 'Hyper Railgun', desc: 'Fires high-velocity penetrative purple laser beams. Pierce: 5.', tier: 3, action: 'unlock_railgun' },
      { id: 'wpn_disintegrator', name: 'Quantum Core', desc: 'Fires heavy plasma singularity shells dealing massive splash damage.', tier: 3, action: 'unlock_disintegrator' }
    );
    SHOP_ITEMS.defenses.push(
      { id: 'def_tesla', name: 'Tesla Coil', desc: 'Deploys a defensive tower that shock-zaps nearby zombies with purple lightning.', tier: 3, action: 'place_tesla' }
    );
  }
  
  // Flash portal light briefly
  scene.traverse(node => {
    if (node.name === 'dimensionPortal') {
      const light = node.children.find(c => c.isPointLight);
      if (light) {
        light.intensity = 18.0;
        setTimeout(() => { if (light) light.intensity = 4.5; }, 400);
      }
    }
  });
  
  // Burst particles around player
  if (state.player) {
    spawnSparkBurst(state.player.position, 0xbc13fe, 35);
  }
  autoSaveCurrentRun(false);
}

function updatePortalSign() {
  const portalNode = scene.getObjectByName('dimensionPortal');
  if (!portalNode || !portalNode.userData.signFaceMat) return;

  const isUnlocked = state.wave >= 21; // Portal unlocks at Wave 21
  const wavesRemaining = Math.max(0, 21 - state.wave);

  let text = '';
  if (isUnlocked || state.world === 2) {
    text = 'PORTAL ACTIVE';
  } else {
    text = `LOCKED: ${wavesRemaining} WAVES`;
  }

  const canvas = drawPortalSignCanvas(text, isUnlocked || state.world === 2);
  const tex = new THREE.CanvasTexture(canvas);

  const mat = portalNode.userData.signFaceMat;
  if (mat.map) mat.map.dispose();
  mat.map = tex;
  mat.needsUpdate = true;

  const frameMat = portalNode.userData.signFrameMat;
  if (frameMat) {
    if (isUnlocked || state.world === 2) {
      frameMat.color.setHex(0x39ff14);
      frameMat.emissive.setHex(0x39ff14);
    } else {
      frameMat.color.setHex(0xbc13fe);
      frameMat.emissive.setHex(0xbc13fe);
    }
    frameMat.needsUpdate = true;
  }
}

function drawLightningBeam(start, mid, end) {
  const points = [start, mid];
  if (end) points.push(end);
  
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const mat = new THREE.LineBasicMaterial({ color: 0xbc13fe, linewidth: 3 });
  const line = new THREE.Line(geo, mat);
  scene.add(line);
  
  // Spawns purple spark bursts along lightning strike points
  spawnSparkBurst(mid, 0xe0b0ff, 4);
  if (end) spawnSparkBurst(end, 0xe0b0ff, 4);
  
  setTimeout(() => {
    scene.remove(line);
    geo.dispose();
    mat.dispose();
  }, 120);
}

function showNotification(text) {
  const notice = document.createElement('div');
  notice.style.position = 'absolute';
  notice.style.bottom = '120px';
  notice.style.left = '50%';
  notice.style.transform = 'translateX(-50%)';
  notice.style.background = 'rgba(0, 242, 254, 0.2)';
  notice.style.border = '1px solid var(--cyan)';
  notice.style.padding = '10px 20px';
  notice.style.borderRadius = '10px';
  notice.style.color = '#fff';
  notice.style.fontFamily = 'var(--font-hud)';
  notice.style.fontSize = '0.9rem';
  notice.style.zIndex = '50';
  notice.style.pointerEvents = 'none';
  notice.style.boxShadow = '0 0 10px rgba(0, 242, 254, 0.4)';
  notice.innerText = text;
  document.body.appendChild(notice);
  
  setTimeout(() => notice.remove(), 3000);
}

// --- DEFENSE PLACEMENT Holograms ---
function createHologramPreviewMesh(type) {
  if (state.hologramMesh) scene.remove(state.hologramMesh);

  const group = createDefenseMesh(type);
  group.traverse(child => {
    if (child.isMesh) {
      child.material = new THREE.MeshBasicMaterial({
        color: 0x00ff14, wireframe: true, transparent: true, opacity: 0.55
      });
    }
  });

  scene.add(group);
  state.hologramMesh = group;
}

function updateHologramPreview() {
  if (!state.placingDefense || !state.hologramMesh) return;
  
  // Set hologram position to mouse ray intersection
  state.hologramMesh.position.copy(groundRaycastTarget);
  state.hologramMesh.position.y = 0; // lock flat to ground
  
  // Check validation rules:
  // 1. Not too close to castle keep center (-32, 0)
  // 2. Not too close to player (let them place inside a reasonable distance, e.g. distance < 18)
  // 3. Not too close to shop pedestals
  const pos = state.hologramMesh.position;
  const distToCastle = pos.distanceTo(new THREE.Vector3(CASTLE_X, 0, CASTLE_Z));
  const distToPlayer = state.player ? pos.distanceTo(state.player.position) : 999;
  
  let tooCloseToShop = false;
  state.shops.forEach(s => {
    if (pos.distanceTo(new THREE.Vector3(s.x, 0, s.z)) < s.radius) {
      tooCloseToShop = true;
    }
  });

  const isValid = (distToCastle > CASTLE_RADIUS + 0.5) && (distToPlayer < 18) && !tooCloseToShop;
  
  state.hologramValid = isValid;

  // Change hologram material color to represent state
  state.hologramMesh.traverse(child => {
    if (child.isMesh) {
      child.material.color.setHex(isValid ? 0x00ff14 : 0xff0055);
    }
  });
}

function deployPlacedDefense() {
  const type = state.placingDefense;
  const pos = groundRaycastTarget.clone();
  pos.y = 0;

  const mesh = createDefenseMesh(type);
  mesh.position.copy(pos);
  scene.add(mesh);

  const maxHealth = type === 'barricade' ? 80 : type === 'soldier' ? 40 : type === 'tesla' ? 90 : 60;

  playSound('success');

  state.defenses.push({
    mesh: mesh,
    type: type,
    health: maxHealth,
    // Patrol guard positions
    originX: pos.x,
    originZ: pos.z,
    angle: Math.random() * Math.PI * 2,
    lastShoot: 0
  });

  // Clean hologram preview
  scene.remove(state.hologramMesh);
  state.hologramMesh = null;
  state.placingDefense = null;
  
  updateHUD();
  autoSaveCurrentRun(false);
}

// --- HUD DRAWER ---
function renderWeaponHotbar() {
  const bar = document.getElementById('weaponHotbar');
  if (!bar) return;
  bar.innerHTML = '';
  for (const entry of WEAPON_ORDER) {
    const w = state.weapons[entry.key];
    if (!w) continue;
    const usable = w.unlocked && w.ammo > 0;
    const equipped = state.currentWeapon === entry.key;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wpn-pill' + (usable ? ' unlocked' : '') + (equipped ? ' equipped' : '');
    btn.textContent = entry.short;
    btn.title = usable ? `${w.name} (${w.ammo} ammo)` : `${w.name} (Locked / Empty)`;
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (usable) {
        state.currentWeapon = entry.key;
        updateHUD();
        showNotification(`Equipped ${w.name}`);
      }
    });
    bar.appendChild(btn);
  }
}

function cycleUnlockedWeapon() {
  const idx = WEAPON_ORDER.findIndex(e => e.key === state.currentWeapon);
  for (let off = 1; off <= WEAPON_ORDER.length; off++) {
    const cand = WEAPON_ORDER[(Math.max(0, idx) + off) % WEAPON_ORDER.length];
    const w = state.weapons[cand.key];
    if (w && w.unlocked && w.ammo > 0) {
      if (cand.key !== state.currentWeapon) {
        state.currentWeapon = cand.key;
        updateHUD();
        showNotification(`Equipped ${w.name}`);
      }
      return;
    }
  }
}

const _projVec = new THREE.Vector3();
function updateWorldEnemyHealthBars() {
  const layer = document.getElementById('enemyBarsLayer');
  if (!layer || !camera) return;

  const w = window.innerWidth;
  const h = window.innerHeight;

  for (let i = 0; i < state.zombies.length; i++) {
    const z = state.zombies[i];
    if (z.type === 'boss') continue; // Boss has dedicated top HUD bar
    const maxHp = z.maxHealth || z.health;
    const show = (z.health < maxHp - 0.1) || z.type === 'tank' || z.type === 'bag_zombie';
    if (!show) {
      if (z.hpEl) z.hpEl.style.display = 'none';
      continue;
    }

    const yOff = z.type === 'tank' ? 3.2 : 2.3;
    _projVec.set(z.mesh.position.x, z.mesh.position.y + yOff, z.mesh.position.z);
    _projVec.project(camera);

    if (_projVec.z > 1 || _projVec.x < -1.05 || _projVec.x > 1.05 || _projVec.y < -1.05 || _projVec.y > 1.05) {
      if (z.hpEl) z.hpEl.style.display = 'none';
      continue;
    }

    if (!z.hpEl) {
      const el = document.createElement('div');
      el.className = 'enemy-hp-bar' + (z.type === 'tank' ? ' tank' : '');
      const fill = document.createElement('div');
      fill.className = 'enemy-hp-fill';
      el.appendChild(fill);
      layer.appendChild(el);
      z.hpEl = el;
      z.hpFillEl = fill;
    }

    const sx = (_projVec.x * 0.5 + 0.5) * w;
    const sy = (-_projVec.y * 0.5 + 0.5) * h;
    const ratio = Math.max(0, Math.min(1, z.health / Math.max(1, maxHp)));

    z.hpEl.style.display = 'block';
    z.hpEl.style.left = `${sx}px`;
    z.hpEl.style.top = `${sy}px`;
    z.hpFillEl.style.width = `${ratio * 100}%`;
    z.hpFillEl.style.background = z.type === 'bag_zombie'
      ? '#ffd700'
      : (ratio > 0.5 ? '#39ff14' : (ratio > 0.25 ? '#ffd700' : '#ff3333'));
  }
}

function cancelDefensePlacement(refund = true) {
  if (!state.placingDefense) return;
  if (state.hologramMesh) {
    scene.remove(state.hologramMesh);
    state.hologramMesh = null;
  }
  state.placingDefense = null;
  if (refund) {
    state.mathTokens += 1;
    showNotification('Placement cancelled — +1 Math Token refunded!');
  }
  updateHUD();
}

function togglePauseMenu(forceState = null) {
  if (!state.started || state.gameOver) return;
  const pauseModal = document.getElementById('pauseModal');
  isPauseMenuOpen = forceState !== null ? forceState : !isPauseMenuOpen;
  state.paused = isPauseMenuOpen;
  state.timeScale = isPauseMenuOpen ? 0.0 : 1.0;
  isMouseFireHeld = false;
  if (pauseModal) pauseModal.classList.toggle('active', isPauseMenuOpen);
  updateCursorState();
}

function updateHUD() {
  // Castle Health
  const hpPercent = Math.max(0, (state.castleHealth / state.castleMaxHealth) * 100);
  document.getElementById('castleHealthBar').style.width = `${hpPercent}%`;
  document.getElementById('castleHealthText').innerText = `${state.castleHealth} / ${state.castleMaxHealth} HP`;

  const killProgEl = document.getElementById('killTokenProgress');
  if (killProgEl) killProgEl.innerText = `${state.killsSinceToken} / 5 Kills`;

  // Wave
  document.getElementById('waveNumber').innerText = state.wave;

  // Stats
  document.getElementById('zombieCount').innerText = state.zombies.length + zombiesToSpawn;
  document.getElementById('killCount').innerText = state.killCount;
  document.getElementById('tokenCount').innerText = state.mathTokens;

  // Weapon
  const currentWpn = state.weapons[state.currentWeapon];
  document.getElementById('equippedWeapon').innerText = currentWpn.name;
  document.getElementById('ammoCount').innerText = currentWpn.ammo === Infinity ? '∞' : currentWpn.ammo;

  let ammoLbl = 'Bullets';
  if (state.currentWeapon === 'shotgun') ammoLbl = 'Shotgun Shells';
  else if (state.currentWeapon === 'rifle') ammoLbl = 'Incendiary Rounds';
  else if (state.currentWeapon === 'plasma') ammoLbl = 'Plasma Cells';
  else if (state.currentWeapon === 'rpg') ammoLbl = 'Rockets';
  else if (state.currentWeapon === 'laser') ammoLbl = 'Laser Cells';
  else if (state.currentWeapon === 'railgun') ammoLbl = 'Railgun Slugs';
  else if (state.currentWeapon === 'disintegrator') ammoLbl = 'Quantum Cores';

  let modStr = '';
  if (state.ammoModifiers.piercing) modStr += ' [PIERCE]';
  if (state.ammoModifiers.poison) modStr += ' [POISON]';
  if (state.ammoModifiers.explosive) modStr += ' [BLAST]';

  document.getElementById('ammoType').innerText = ammoLbl + modStr;

  renderWeaponHotbar();
  syncPlayerWeaponModel();
  updateStartWaveButton();
}

// Close and clear all modals/screens on restart
function resetEngine() {
  state.zombies.forEach(z => {
    if (z.hpEl) { z.hpEl.remove(); z.hpEl = null; }
    disposeZombieInstance(z.mesh);
    scene.remove(z.mesh);
  });
  const enemyLayer = document.getElementById('enemyBarsLayer');
  if (enemyLayer) enemyLayer.innerHTML = '';

  state.bullets.forEach(b => scene.remove(b.mesh));
  state.defenses.forEach(d => scene.remove(d.mesh));
  state.particles.forEach(p => scene.remove(p.mesh));
  state.lootBags.forEach(b => scene.remove(b.mesh));
  if (state.hologramMesh) scene.remove(state.hologramMesh);

  state.zombies = [];
  state.bullets = [];
  state.defenses = [];
  state.particles = [];
  state.lootBags = [];
  state.activeLootBag = null;
  state.tempWeaponKey = null;
  state.tempWeaponWavesLeft = 0;
  state.hologramMesh = null;
  state.placingDefense = null;

  const bossHealthContainer = document.getElementById('bossHealthContainer');
  if (bossHealthContainer) {
    bossHealthContainer.classList.remove('active');
  }

  // Reset stats
  state.wave = 1;
  state.world = 1;
  state.killCount = 0;
  state.mathSuccessCount = 0;
  state.mathTokens = 3;
  state.killsSinceToken = 0;
  state.wavesSurvived = 0;
  state.castleMaxHealth = 100;
  state.castleHealth = 100;

  // Reset weapon ammo pools
  state.weapons.pistol.ammo = 100;
  state.weapons.pistol.unlocked = true;
  state.weapons.smg.ammo = 0;
  state.weapons.smg.unlocked = false;
  state.weapons.shotgun.ammo = 0;
  state.weapons.shotgun.unlocked = false;
  state.weapons.rifle.ammo = 0;
  state.weapons.rifle.unlocked = false;
  state.weapons.plasma.ammo = 0;
  state.weapons.plasma.unlocked = false;
  state.weapons.rpg.ammo = 0;
  state.weapons.rpg.unlocked = false;
  state.weapons.laser.ammo = 0;
  state.weapons.laser.unlocked = false;
  state.weapons.railgun.ammo = 0;
  state.weapons.railgun.unlocked = false;
  state.weapons.disintegrator.ammo = 0;
  state.weapons.disintegrator.unlocked = false;
  state.currentWeapon = 'pistol';

  // Restore original SHOP_ITEMS lists by removing World 2 dynamic extensions
  SHOP_ITEMS.ammo = SHOP_ITEMS.ammo.filter(i => i.id !== 'ammo_railgun' && i.id !== 'ammo_disintegrator');
  SHOP_ITEMS.armory = SHOP_ITEMS.armory.filter(i => i.id !== 'wpn_railgun' && i.id !== 'wpn_disintegrator');
  SHOP_ITEMS.defenses = SHOP_ITEMS.defenses.filter(i => i.id !== 'def_tesla');

  // Reset modifiers
  state.ammoModifiers.piercing = false;
  state.ammoModifiers.poison = false;
  state.ammoModifiers.explosive = false;

  // Reposition player
  if (state.player) {
    state.player.position.set(28, state.groundY, 0);
    state.playerYVelocity = 0;
  }

  // Update flag on castle with player name
  if (state.castle) {
    updateCastleFlag(state.castle, state.playerName || 'Hero');
  }

  state.gameOver = false;
  state.paused = false;
  isPauseMenuOpen = false;
  const pauseModal = document.getElementById('pauseModal');
  if (pauseModal) pauseModal.classList.remove('active');
  state.timeScale = 1.0;
  state.mathChallengeResolved = false;
  isMouseFireHeld = false;
  spawnTimer = 0;
  zombiesToSpawn = 0;
  waveInProgress = false;
  
  if (activeNuke) {
    scene.remove(activeNuke.mesh);
    activeNuke = null;
  }
  shakeTime = 0;
  shakeIntensity = 0;
  if (nextWaveTimeout) {
    clearTimeout(nextWaveTimeout);
    nextWaveTimeout = null;
  }
  if (state.mathTimerInterval) {
    clearInterval(state.mathTimerInterval);
    state.mathTimerInterval = null;
  }
  if (state.player) {
    swapPlayerWeapon(state.player, 'pistol');
    updatePlayerVisibility();
  }

  updateHUD();
  updateCursorState();
  updatePortalSign();
}

function triggerGameOver() {
  state.gameOver = true;
  state.paused = true;
  isMouseFireHeld = false;
  if (nextWaveTimeout) {
    clearTimeout(nextWaveTimeout);
    nextWaveTimeout = null;
  }
  
  // Active run finished — clear saved mid-run snapshot & post final scores to Global Leaderboard
  clearPlayerRunProgress(state.playerName);
  updateLeaderboards(state.playerName, state.wavesSurvived, state.killCount, state.mathSuccessCount);
  
  // Update stats on game over panel
  document.getElementById('finalWaves').innerText = state.wavesSurvived;
  document.getElementById('finalKills').innerText = state.killCount;
  document.getElementById('finalMathSuccess').innerText = state.mathSuccessCount;

  gameOverScreen.classList.add('active');
  hud.style.opacity = '0';
  updateStartWaveButton();
  updateCursorState();
}

// Hero Name live input sync + unique-name check + Continue button lookup
const heroNameInputEl = document.getElementById('playerNameInput');
let heroInputDebounce = null;
if (heroNameInputEl) {
  const onHeroInputChanged = () => {
    const clean = heroNameInputEl.value.trim();
    renderLeaderboards();
    if (heroInputDebounce) clearTimeout(heroInputDebounce);
    heroInputDebounce = setTimeout(() => {
      validateHeroNameUI(clean, false);
    }, 250);
  };
  heroNameInputEl.addEventListener('input', onHeroInputChanged);
  heroNameInputEl.addEventListener('change', onHeroInputChanged);
}

// Continue Saved Run button
const continueGameBtn = document.getElementById('continueGameBtn');
if (continueGameBtn) {
  continueGameBtn.addEventListener('click', async () => {
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    const inputEl = document.getElementById('playerNameInput');
    const inputName = (inputEl?.value || getLastHeroName() || '').trim();
    const check = await validateHeroNameUI(inputName, true);
    if (!check.available) {
      playSound('fail');
      if (inputEl) inputEl.focus();
      showNotification(check.message || 'Choose a unique Hero Name first!');
      return;
    }

    state.playerName = inputName;
    setLastHeroName(inputName);

    const snap = activeCandidateSave || getLocalSavedRun(inputName) || await syncCloudSavedRun(inputName);

    state.started = true;
    startScreen.classList.remove('active');
    hud.style.opacity = '1';

    if (snap && snap.wave >= 1) {
      restoreRunFromSnapshot(snap);
    } else {
      resetEngine();
      updateStartWaveButton();
    }
    startBackgroundMusic();
  });
}

// Manual Leaderboard Refresh buttons
const refreshLbStartBtn = document.getElementById('refreshLbStartBtn');
if (refreshLbStartBtn) refreshLbStartBtn.addEventListener('click', () => refreshGlobalLeaderboardData());
const refreshLbEndBtn = document.getElementById('refreshLbEndBtn');
if (refreshLbEndBtn) refreshLbEndBtn.addEventListener('click', () => refreshGlobalLeaderboardData());

// Auto-save active run if player closes tab, refreshes, or backgrounds mobile browser
window.addEventListener('pagehide', () => autoSaveCurrentRun(false));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    autoSaveCurrentRun(false);
  }
});

// Start screen triggering (NEW MISSION — enforces globally unique Hero Name!)
let isClaimingHeroName = false;
document.getElementById('startGameBtn').addEventListener('click', async () => {
  if (isClaimingHeroName) return;

  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }

  const inputEl = document.getElementById('playerNameInput');
  const inputName = (inputEl?.value || '').trim();

  if (inputName.length < 2) {
    playSound('fail');
    if (inputEl) {
      inputEl.classList.add('input-taken');
      inputEl.focus();
    }
    showNotification('Please enter a unique Hero Name (2–16 characters)!');
    return;
  }

  isClaimingHeroName = true;
  const startBtn = document.getElementById('startGameBtn');
  const startBtnSpan = startBtn?.querySelector('span');
  const origBtnLabel = startBtnSpan ? startBtnSpan.textContent : 'NEW MISSION';
  if (startBtnSpan) startBtnSpan.textContent = 'VERIFYING NAME...';

  const claim = await claimHeroName(inputName);
  if (startBtnSpan) startBtnSpan.textContent = origBtnLabel;
  isClaimingHeroName = false;

  if (!claim.available) {
    playSound('fail');
    await validateHeroNameUI(inputName, false);
    if (inputEl) {
      inputEl.focus();
      inputEl.select();
    }
    showNotification(claim.message || `"${inputName}" is already taken! Pick a different Hero Name.`);
    return;
  }

  state.playerName = inputName;
  clearPlayerRunProgress(inputName);

  state.started = true;
  startScreen.classList.remove('active');
  hud.style.opacity = '1';

  resetEngine();
  updateStartWaveButton();
  autoSaveCurrentRun(false);
  startBackgroundMusic(); // Start synthesized background music loop
});

document.getElementById('restartGameBtn').addEventListener('click', () => {
  gameOverScreen.classList.remove('active');
  hud.style.opacity = '1';
  
  clearPlayerRunProgress(state.playerName);
  resetEngine();
  updateStartWaveButton();
  autoSaveCurrentRun(false);
  startBackgroundMusic(); // Start synthesized background music loop
});

document.getElementById('startWaveBtn').addEventListener('click', () => {
  if (!state.started || state.gameOver || waveInProgress) return;
  startNextWave();
});

document.querySelectorAll('.cam-btn[data-cam]').forEach(btn => {
  btn.addEventListener('click', () => applyCameraMode(btn.dataset.cam, true));
});

const musicToggle = document.getElementById('musicToggleBtn');
if (musicToggle) {
  musicToggle.addEventListener('click', () => toggleMusic());
}

// Pause Menu, Cancel Math, Game Over Menu, and Virtual Touch Controls Setup
const pauseGameBtn = document.getElementById('pauseGameBtn');
if (pauseGameBtn) pauseGameBtn.addEventListener('click', () => togglePauseMenu());
const resumeGameBtn = document.getElementById('resumeGameBtn');
if (resumeGameBtn) resumeGameBtn.addEventListener('click', () => togglePauseMenu(false));
const pauseRestartBtn = document.getElementById('pauseRestartBtn');
if (pauseRestartBtn) {
  pauseRestartBtn.addEventListener('click', () => {
    togglePauseMenu(false);
    clearPlayerRunProgress(state.playerName);
    resetEngine();
    updateStartWaveButton();
    autoSaveCurrentRun(false);
  });
}
const returnToMenuHandler = () => {
  const wasActiveRun = state.started && !state.gameOver;
  if (wasActiveRun) {
    autoSaveCurrentRun(true);
  }
  const activeHero = state.playerName || 'Hero';
  togglePauseMenu(false);
  gameOverScreen.classList.remove('active');
  shopModal.classList.remove('active');
  mathModal.classList.remove('active');
  resetEngine();
  state.playerName = activeHero;
  state.started = false;
  hud.style.opacity = '0';
  startScreen.classList.add('active');
  validateHeroNameUI(activeHero, false);
  refreshGlobalLeaderboardData();
  updateCursorState();
};
const pauseMainMenuBtn = document.getElementById('pauseMainMenuBtn');
if (pauseMainMenuBtn) pauseMainMenuBtn.addEventListener('click', returnToMenuHandler);
const gameOverMenuBtn = document.getElementById('gameOverMenuBtn');
if (gameOverMenuBtn) gameOverMenuBtn.addEventListener('click', returnToMenuHandler);

const cancelMathBtn = document.getElementById('cancelMathBtn');
if (cancelMathBtn) cancelMathBtn.addEventListener('click', () => closeMathChallenge());

function syncTouchControlsVisibility() {
  const el = document.getElementById('touchControls');
  const btn = document.getElementById('touchToggleBtn');
  const active = touchState.enabled || touchState.forced;
  if (el) el.classList.toggle('active', active);
  if (btn) btn.classList.toggle('active', active);
}
const touchToggleBtn = document.getElementById('touchToggleBtn');
if (touchToggleBtn) {
  touchToggleBtn.addEventListener('click', () => {
    touchState.forced = !(touchState.enabled || touchState.forced);
    if (!touchState.forced) touchState.enabled = false;
    syncTouchControlsVisibility();
  });
}
syncTouchControlsVisibility();

function bindVirtualStick(zoneId, knobId, onMove, onEnd) {
  const zone = document.getElementById(zoneId);
  const knob = document.getElementById(knobId);
  if (!zone || !knob) return;
  let activePointerId = null;
  const maxR = 44;

  const updateStick = (clientX, clientY) => {
    const rect = zone.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    onMove(dx / maxR, dy / maxR);
  };

  zone.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    activePointerId = ev.pointerId;
    zone.setPointerCapture(ev.pointerId);
    updateStick(ev.clientX, ev.clientY);
  });
  zone.addEventListener('pointermove', (ev) => {
    if (ev.pointerId !== activePointerId) return;
    ev.preventDefault();
    updateStick(ev.clientX, ev.clientY);
  });
  const resetStick = (ev) => {
    if (ev.pointerId !== activePointerId) return;
    activePointerId = null;
    knob.style.transform = 'translate(0px, 0px)';
    onEnd();
  };
  zone.addEventListener('pointerup', resetStick);
  zone.addEventListener('pointercancel', resetStick);
}

bindVirtualStick(
  'moveJoystickZone',
  'moveJoystickKnob',
  (nx, ny) => { touchState.moveX = nx; touchState.moveZ = ny; },
  () => { touchState.moveX = 0; touchState.moveZ = 0; }
);

bindVirtualStick(
  'fireJoystickZone',
  'fireJoystickKnob',
  (nx, ny) => {
    if (state.placingDefense) {
      deployPlacedDefense();
      return;
    }
    touchState.firing = true;
    touchState.aimX = nx;
    touchState.aimZ = ny;
  },
  () => { touchState.firing = false; touchState.aimX = 0; touchState.aimZ = 0; }
);

const touchJumpBtn = document.getElementById('touchJumpBtn');
if (touchJumpBtn) {
  touchJumpBtn.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (state.placingDefense) {
      cancelDefensePlacement(true);
      return;
    }
    if (state.player && state.player.position.y <= state.groundY + 0.05) {
      state.playerYVelocity = state.jumpForce;
      playSound('jump');
    }
  });
}

// Setup operator buttons listeners
opButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    opButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.mathOperator = btn.getAttribute('data-op');
  });
});

closeShopBtn.addEventListener('click', () => {
  closeShop();
});

// Proximity banner click to open shop/lootbag (mobile-friendly)
proximityIndicator.addEventListener('click', () => {
  if (state.activeLootBag) {
    openLootBag(state.activeLootBag);
  } else if (state.activeShopZone && !shopModal.classList.contains('active') && !mathModal.classList.contains('active')) {
    openShop(state.activeShopZone);
  }
});

// Numeric keypad event listeners for touch screen and controller inputs
document.querySelectorAll('.keypad-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const val = btn.getAttribute('data-val');
    if (val === 'C') {
      mathAnswerInput.value = '';
      playSound('damage');
    } else if (val === 'back') {
      mathAnswerInput.value = mathAnswerInput.value.slice(0, -1);
      playSound('damage');
    } else {
      if (mathAnswerInput.value.length < 10) {
        mathAnswerInput.value += val;
      }
      playSound('success');
    }
    mathAnswerInput.focus();
  });
});

// --- CHEAT CODES EVENT LISTENERS ---

// Wave Skip Form Submit
if (waveSkipForm) {
  waveSkipForm.addEventListener('submit', e => {
    e.preventDefault();
    const val = parseInt(waveSkipInput.value);
    if (!isNaN(val) && val >= 1) {
      skipToWave(val);
      closeWaveSkipModal();
    }
  });
}

// Close Wave Skip Modal
if (closeWaveSkipBtn) {
  closeWaveSkipBtn.addEventListener('click', () => {
    closeWaveSkipModal();
  });
}

// Right Click cheat handler variables and event listeners
window.addEventListener('contextmenu', e => {
  // Prevent default context menu globally to allow right-click cheats
  if (e.target.closest('.buy-button')) {
    e.preventDefault();
  }
});

window.addEventListener('mousedown', e => {
  const btn = e.target.closest('.buy-button');
  if (btn && e.button === 2) { // Right click
    rightClickedButton = btn;
    typedCheatSequence = '';
  }
});

window.addEventListener('mouseup', e => {
  if (e.button === 2) { // Right click
    rightClickedButton = null;
    typedCheatSequence = '';
  }
});

// Track if mouse leaves the button
window.addEventListener('mouseout', e => {
  const btn = e.target.closest('.buy-button');
  if (btn && btn === rightClickedButton) {
    rightClickedButton = null;
    typedCheatSequence = '';
  }
});

// --- EXECUTE ON LOAD ---
initEngine();
requestAnimationFrame(gameLoop);

// --- STATIC DATA SCHEMA ---
const SHOP_ITEMS = {
  ammo: [
    { id: 'ammo_basic', name: 'Basic Bullets', desc: 'Refills basic rapid-fire ammunition (+120 rounds).', tier: 1, action: 'refill_smg' },
    { id: 'ammo_poison', name: 'Poison Bullets', desc: 'Converts bullet fire to deal damage over time to targets.', tier: 2, action: 'mod_poison' },
    { id: 'ammo_piercing', name: 'Piercing Rounds', desc: 'Enables bullets to pass through up to 3 zombies.', tier: 2, action: 'mod_piercing' },
    { id: 'ammo_rifle', name: 'Incendiary Mag', desc: 'Refills Assault Rifle incendiary ammunition (+90 rounds).', tier: 2, action: 'refill_rifle' },
    { id: 'ammo_explosive', name: 'Explosive Ammo', desc: 'Enables bullets to explode on contact, dealing splash damage.', tier: 3, action: 'mod_explosive' },
    { id: 'ammo_rpg', name: 'RPG Rockets', desc: 'Refills RPG launcher ammo (+5 rockets).', tier: 3, action: 'refill_rpg' }
  ],
  armory: [
    { id: 'wpn_smg', name: 'Rapid-fire SMG', desc: 'A fast-firing submachine gun. High rate of fire, low damage.', tier: 1, action: 'unlock_smg' },
    { id: 'wpn_shotgun', name: 'Spread Shotgun', desc: 'Fires a cone of 5 heavy pellets. Devastating at close range.', tier: 2, action: 'unlock_shotgun' },
    { id: 'wpn_rifle', name: 'Assault Rifle', desc: 'Tactical automatic rifle firing high-precision Incendiary rounds.', tier: 2, action: 'unlock_rifle' },
    { id: 'wpn_plasma', name: 'Plasma Rifle', desc: 'Fires high-energy plasma spheres with enhanced damage.', tier: 2, action: 'unlock_plasma' },
    { id: 'wpn_laser', name: 'Laser Cannon', desc: 'Fires a continuous high-energy beam of heat. Drains ammo quickly.', tier: 3, action: 'unlock_laser' },
    { id: 'wpn_rpg', name: 'RPG Launcher', desc: 'Fires slow-moving rockets that explode in a massive area.', tier: 3, action: 'unlock_rpg' }
  ],
  defenses: [
    { id: 'def_barricade', name: 'Wooden Barricade', desc: 'Deploys a sturdy barrier to block and slow down zombies.', tier: 1, action: 'place_barricade' },
    { id: 'def_soldier', name: 'Patrol Soldier', desc: 'Deploys an NPC soldier who walks around the area and shoots zombies.', tier: 2, action: 'place_soldier' },
    { id: 'def_turret', name: 'Auto Turret', desc: 'Deploys an auto-aiming turret that fires high-tech lasers at targets.', tier: 3, action: 'place_turret' }
  ],
  health: [
    { id: 'heal_basic', name: 'Repair Fortifications', desc: 'Restores 25 Castle HP immediately.', tier: 1, action: 'heal_25' },
    { id: 'heal_full', name: 'Structural Restore', desc: 'Restores Castle HP to its maximum value.', tier: 2, action: 'heal_full' },
    { id: 'upgrade_max_health', name: 'Reinforce Walls', desc: 'Increases Castle Max HP by +50 and heals by +50.', tier: 2, action: 'upgrade_max_hp_50' }
  ]
};
