import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadForest3D } from './monsters3d';
import { VfxSystem } from './vfx';
import { PALETTES, toColor } from './slime/palettes';
import {
  BATTLE_SLIME_SCALE,
  FOREST_POS,
  FOREST_WIDTH,
  INTRO_FOREST,
  INTRO_MONSTER,
  INTRO_MONSTER_DELAY,
  INTRO_SLIME,
  INTRO_SLIME_DELAY,
  INTRO_TOTAL,
  LOOK_HOME,
  LOOK_TMP,
  MONSTER_X,
  SLEEP_AFTER,
  SLIME_BATTLE_X
} from './slime/constants';
import { easeOutBack, easeOutCubic } from './slime/math';
import { PIXEL_SPRITES, makePixelTexture } from './slime/sprites';
import { drawFace } from './slime/face';
import { buildSlimeBody } from './slime/builders/body';
import { buildSlimeInterior } from './slime/builders/interior';
import { buildMeadowParts, buildRing, buildAura, buildWarp, createRingUniforms } from './slime/builders/stage';
import { buildFoodGroups } from './slime/builders/foods';
import { buildDummy } from './slime/builders/dummy';
import { buildCosmetics } from './slime/builders/cosmetics';
import type {
  BattleState,
  BodyUniforms,
  BubbleState,
  CamKickState,
  CamRig,
  Cosmetics,
  Fidget,
  FoodFx,
  IdleEvent,
  IntroState,
  Particle,
  PixelSprite,
  Practice,
  RingUniforms,
  RpgPrefs,
  SetStateOptions,
  ShaderMesh,
  SkillFx
} from '../types/scene.types';

import { emitParticles as emitParticles$fn, _updateParticles as _updateParticles$fn } from './slime/particles';
import { _camKick as _camKick$fn, _updateCamera as _updateCamera$fn } from './slime/camera-rig';
import {
  forceFidget as forceFidget$fn,
  _startFidget as _startFidget$fn,
  _startPractice as _startPractice$fn,
  _endPractice as _endPractice$fn,
  _updatePractice as _updatePractice$fn,
  castIdleMagic as castIdleMagic$fn,
  setIdleSkills as setIdleSkills$fn,
  eat as eat$fn,
  _spawnFood as _spawnFood$fn,
  dropFood as dropFood$fn,
  _eatFood as _eatFood$fn
} from './slime/idle';
import {
  startBattle as startBattle$fn,
  _skillPool as _skillPool$fn,
  _pickSkill as _pickSkill$fn,
  _spawnSkillFx as _spawnSkillFx$fn,
  _castKick as _castKick$fn,
  _castAt as _castAt$fn,
  finishBattle as finishBattle$fn,
  _monsterModel as _monsterModel$fn
} from './slime/battle';
import {
  _updateBattle as _updateBattle$fn,
  _updateSkillFx as _updateSkillFx$fn,
  _updateBattleOrbs as _updateBattleOrbs$fn
} from './slime/battle-update';
import { _updateMeadow as _updateMeadow$fn } from './slime/meadow-update';

/* helper: the parameters of a moved function without the scene */
type SceneArgs<F> = F extends (s: SlimeScene, ...r: infer R) => unknown ? R : never;
// Colours are authored in plain sRGB and written straight to the canvas, so
// colour management is switched off (what you pick is what you get).
THREE.ColorManagement.enabled = false;

export class SlimeScene {
  canvas: HTMLCanvasElement;
  state = 'idle';
  effort = 'medium';
  stateTimer = 0;
  isSpeaking = false;

  lookTarget = new THREE.Vector2(0, 0);
  lookCurrent = new THREE.Vector2(0, 0);

  blinkTimer = 3.0;
  blinkAmount = 0;

  squashY = 1.0;
  sizeMul = 1.0;
  camKickState: CamKickState = { x: 0, y: 0, z: 0, roll: 0, shake: 0 };
  camTarget: CamRig = { px: 0, py: 1.12, pz: 7.2, lx: 0, ly: 0.1, roll: 0, fov: 30 };
  camCur: CamRig = { px: 0, py: 1.12, pz: 7.2, lx: 0, ly: 0.1, roll: 0, fov: 30 };
  squashVel = 0.0;
  hopY = 0.0;
  hopVel = 0.0;
  dragTilt = new THREE.Vector2(0, 0);
  dragTiltTarget = new THREE.Vector2(0, 0);

  // Idle life: small fidgets and a nap when nobody has moved the mouse for
  // a while.
  idleFor = 0;
  sleeping = false;
  cursorStill = 0;
  rawCursor = new THREE.Vector2(0, 0);
  fidget: Fidget | null = null;
  fidgetTimer = 6 + Math.random() * 5;
  yawnAmt = 0;
  mode = 'edit';
  eatT = -1;
  eatGulped = false;
  eatOpen = 0;

  runePulse = 0;
  particles: Particle[] = [];
  sprites: Record<string, PixelSprite> = {};
  ambientAccum = 0;

  // Meadow stroll, Hipokute herb, cosmetics & RPG battle state
  meadowEnabled = true;
  battleEnabled = true;
  cosmetics: Cosmetics = { darkAura: false, magicRing: false, halo: false, crown: false, prism: false };
  strollX = 0;
  strollTarget = 0;
  strollTimer = 3.0;
  hopCooldown = 0;
  crawlPhase = 0;
  crawlAmt = 0;
  crawlDir = 1;
  magicShowT = -1;
  // Soft-body secondary motion (spring-damper inertia + surface-tension ripple)
  prevStrollX = 0;
  prevHopY = 0;
  inertia = new THREE.Vector2(0, 0);
  inertiaVel = new THREE.Vector2(0, 0);
  rippleAmp = 0;
  grazingTuft: THREE.Mesh | null = null;
  herbVisible = false;
  herbX = 0.68;
  herbTimer = 10;
  onHerbEaten: (() => unknown) | null = null;
  onSkillCast: ((skill: string) => void) | null = null;
  // Idle life: foods, skill practice and what the app wants to hear about.
  onFoodEaten: ((kind: string) => void) | null = null;
  onIdleEvent: ((event: IdleEvent) => void) | null = null;
  foods: Record<string, THREE.Group> = {};
  foodKind = 'herb';
  pendingFood: string | null = null;
  foodFx: FoodFx | null = null;
  idleSkills: string[] = ['water_blade'];
  practice: Practice | null = null;
  forcePractice = false;
  dummyS = 0;
  dummyHit = 0;

  // Secondary motion for worn items + smoothed accessory fades (no popping).
  paused = false;
  accY = 0;
  accVel = 0;
  crownAmt = 0;
  haloAmt = 0;
  haloAngle = 0;
  auraAmt = 0;
  auraT = 0;
  orbAmt = 0;
  orbAngle = 0;
  orbFast = 1.3;
  orbRad = 0.98;
  hopWindup = 0;

  battle: BattleState = {
    active: false,
    skill: 'water_blade',
    castTimer: 0,
    hitFlash: 0,
    orbs: [],
    hits: [],
    recoil: 0,
    baseScale: 1,
    charged: false
  };
  skillFx: SkillFx[] = [];

  // Built by the _init/_build steps in the constructor.
  renderer!: THREE.WebGLRenderer;
  scene!: THREE.Scene;
  camera!: THREE.PerspectiveCamera;
  slimeRoot!: THREE.Group;
  faceCanvas!: HTMLCanvasElement;
  faceCtx!: CanvasRenderingContext2D;
  faceTexture!: THREE.CanvasTexture;
  uniforms!: BodyUniforms;
  backMesh!: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  frontMesh!: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  inner!: THREE.Group;
  core!: ShaderMesh;
  coreHalo!: ShaderMesh;
  bubbles!: BubbleState[];
  shadow!: ShaderMesh;
  caustic!: ShaderMesh;
  meadow!: THREE.Group;
  meadowBackdrop!: THREE.Mesh;
  edibleTufts!: THREE.Mesh[];
  herb!: THREE.Group;
  dummy!: THREE.Group;
  halo!: THREE.Group;
  haloOuter!: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  haloInner!: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  haloShards!: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>[];
  darkAura!: THREE.Group;
  darkWisps!: ShaderMesh[];
  manaOrbs!: THREE.Group;
  manaOrbList!: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>[];
  crown!: THREE.Group;
  monster!: THREE.Group;
  monsters!: Record<string, THREE.Group>;
  monsterId!: string;
  intro!: IntroState | null;
  introW!: { forest: number; monster: number };
  warp!: ShaderMesh;
  warpSparked = false;
  forest?: THREE.Group;
  groundSlimeY?: number;
  groundY?: number;
  monsterX?: number;
  ringUniforms!: RingUniforms;
  ring!: ShaderMesh;
  aura!: THREE.Sprite;
  vfx!: VfxSystem;
  clock!: THREE.Clock;
  animFrameId: number | null = null;
  disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    this._initRenderer();
    this._initScene();
    this._buildMeadow();
    this._buildSlime();
    this._buildCosmetics();
    this._buildRing();
    this._buildAura();
    this._buildBattle();
    this.vfx = new VfxSystem(this.scene);
    for (const [name, def] of Object.entries(PIXEL_SPRITES)) {
      this.sprites[name] = makePixelTexture(def);
    }

    this.clock = new THREE.Clock();
    this.animFrameId = null;
    this._animate = this._animate.bind(this);
    this._animate();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.canvas.clientWidth || 250, this.canvas.clientHeight || 250, false);
    this.renderer.setClearColor(0x000000, 0);
  }

  _initScene() {
    this.scene = new THREE.Scene();
    // 3-point studio lighting for true 3D depth on the monsters and arena
    // (does not alter the slime's custom ShaderMaterial).
    const hemi = new THREE.HemisphereLight(0xdff2ff, 0x2a3832, 1.15);
    const key = new THREE.DirectionalLight(0xfff5e4, 1.9);
    key.position.set(-2.2, 4.2, 3.4);
    const rim = new THREE.DirectionalLight(0x7cc4f2, 1.0);
    rim.position.set(2.8, 1.8, -2.2);
    this.scene.add(hemi, key, rim);

    // Image-based lighting: without an environment the PBR monsters have nothing
    // to reflect, which is the main reason they read as flat matte clay. The
    // slime uses its own shader, so this only affects the standard materials.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();

    // The camera frames far more than the slime itself so squash, hops and
    // particles never reach the canvas border (that would look like a frame).
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.camera.position.set(0, 1.12, 7.2);
    this.camera.lookAt(0, 0.1, 0);
  }

  _buildSlime() {
    const body = buildSlimeBody();
    this.slimeRoot = body.root;
    this.scene.add(this.slimeRoot);
    this.faceCanvas = body.faceCanvas;
    this.faceCtx = body.faceCtx;
    this.faceTexture = body.faceTexture;
    this.uniforms = body.uniforms;
    this.backMesh = body.backMesh;
    this.frontMesh = body.frontMesh;
    this._buildSlimeInterior();
  }

  // Real objects inside the gel (seen through the clear front wall): a glowing
  // nucleus, suspended bubbles, and a soft shadow + caustic on the ground.
  _buildSlimeInterior() {
    const interior = buildSlimeInterior(this.uniforms.uGlow, this.slimeRoot, this.scene);
    this.inner = interior.inner;
    this.core = interior.core;
    this.coreHalo = interior.coreHalo;
    this.bubbles = interior.bubbles;
    this.shadow = interior.shadow;
    this.caustic = interior.caustic;
  }

  // Wide sunlit painterly anime meadow strictly BEHIND the slime (spread along X-axis).
  _buildMeadow() {
    const parts = buildMeadowParts(this.herbX);
    this.meadow = parts.meadow;
    this.meadowBackdrop = parts.backdrop;
    this.edibleTufts = parts.tufts;
    this.herb = parts.herb;
    this.foods.herb = this.herb;
    this._buildFoods();
    this._buildDummy();

    this.scene.add(this.meadow);
  }

  // Extra treats that turn up in the meadow: each one is eaten differently.
  _buildFoods() {
    for (const [kind, g] of Object.entries(buildFoodGroups())) {
      this.meadow.add(g);
      this.foods[kind] = g;
    }
  }

  // A straw-and-wood training target the slime practises on when idle.
  _buildDummy() {
    this.dummy = buildDummy();
    this.scene.add(this.dummy);
  }

  // The thing on the grass right now; reuses the herb slot and its stroll logic.
  _spawnFood(...args: SceneArgs<typeof _spawnFood$fn>) {
    return _spawnFood$fn(this, ...args);
  }

  // Puts a treat on the grass (e.g. a data crystal after a finished job). If the
  // slime is busy or asleep it appears as soon as it is free.
  dropFood(...args: SceneArgs<typeof dropFood$fn>) {
    return dropFood$fn(this, ...args);
  }

  _eatFood(...args: SceneArgs<typeof _eatFood$fn>) {
    return _eatFood$fn(this, ...args);
  }

  // Which skills the slime may practise on its own (the ones it has unlocked).
  setIdleSkills(...args: SceneArgs<typeof setIdleSkills$fn>) {
    return setIdleSkills$fn(this, ...args);
  }

  // Plays a named fidget now (used by the sandbox and for testing).
  forceFidget(...args: SceneArgs<typeof forceFidget$fn>) {
    return forceFidget$fn(this, ...args);
  }

  _startPractice(...args: SceneArgs<typeof _startPractice$fn>) {
    return _startPractice$fn(this, ...args);
  }

  _endPractice(...args: SceneArgs<typeof _endPractice$fn>) {
    return _endPractice$fn(this, ...args);
  }

  _updatePractice(...args: SceneArgs<typeof _updatePractice$fn>) {
    return _updatePractice$fn(this, ...args);
  }

  // Unlockable 3D accessories: Dual Radiant Halo, Demon Lord Dark Aura, Orbiting Mana Orbs & Mini Crown.
  _buildCosmetics() {
    const c = buildCosmetics(this.slimeRoot, this.scene);
    this.halo = c.halo;
    this.haloOuter = c.haloOuter;
    this.haloInner = c.haloInner;
    this.haloShards = c.haloShards;
    this.darkAura = c.darkAura;
    this.darkWisps = c.darkWisps;
    this.manaOrbs = c.manaOrbs;
    this.manaOrbList = c.manaOrbList;
    this.crown = c.crown;
  }

  // Special idle behavior: Mochi levitates, spins arcane orbs & unleashes a magic pulse!
  castIdleMagic(...args: SceneArgs<typeof castIdleMagic$fn>) {
    return castIdleMagic$fn(this, ...args);
  }

  // 3D battle stage: a roster of monsters (built on first use) on a forest arena.
  _buildBattle() {
    this.monster = new THREE.Group();
    this.monsters = {};
    this.monsterId = 'swee';
    this.intro = null;
    this.introW = { forest: 1, monster: 1 };

    this.warp = buildWarp();
    this.scene.add(this.warp);
    this.monster.position.set(MONSTER_X, 0, 0.06);
    this.monster.visible = false;
    this.scene.add(this.monster);

    // Forest arena under the fighters (loads in the background; shown only in battle).
    loadForest3D(FOREST_WIDTH).then((forest) => {
      if (!forest || this.disposed) return;
      forest.position.set(FOREST_POS.x, FOREST_POS.y, FOREST_POS.z);
      forest.visible = false;
      this.forest = forest;
      this.scene.add(forest);
      forest.updateMatrixWorld(true);
      this.groundSlimeY = this._sampleGround(SLIME_BATTLE_X, 0);
      if (this.monsterX != null) this.groundY = this._sampleGround(this.monsterX, 0.06);
    });
  }

  // Height of the forest floor at (x, z), so fighters stand on it instead of floating or sinking.
  _sampleGround(x: number, z: number): number {
    if (!this.forest) return 0;
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0));
    const hits = ray.intersectObject(this.forest, true);
    return hits.length ? hits[hits.length - 1].point.y : this.forest.position.y;
  }

  setRpgPrefs({ meadow, battle, cosmetics }: RpgPrefs = {}) {
    if (typeof meadow === 'boolean') {
      this.meadowEnabled = meadow;
      if (this.meadow) this.meadow.visible = meadow;
      if (!meadow) {
        this.herbVisible = false;
        if (this.herb) this.herb.visible = false;
      }
    }
    if (typeof battle === 'boolean') {
      this.battleEnabled = battle;
      if (!battle && this.battle.active) this.finishBattle(false, true);
    }
    if (cosmetics && typeof cosmetics === 'object') {
      this.cosmetics = { ...this.cosmetics, ...cosmetics };
    }
  }

  // The monster model for `id`, built the first time it is needed.
  _monsterModel(...args: SceneArgs<typeof _monsterModel$fn>) {
    return _monsterModel$fn(this, ...args);
  }

  startBattle(...args: SceneArgs<typeof startBattle$fn>) {
    return startBattle$fn(this, ...args);
  }

  // Skills the slime can cast, by tier of work.
  _skillPool(...args: SceneArgs<typeof _skillPool$fn>) {
    return _skillPool$fn(this, ...args);
  }

  _pickSkill(...args: SceneArgs<typeof _pickSkill$fn>) {
    return _pickSkill$fn(this, ...args);
  }

  _spawnSkillFx(...args: SceneArgs<typeof _spawnSkillFx$fn>) {
    return _spawnSkillFx$fn(this, ...args);
  }

  // Slime's recoil and camera nudge when a skill leaves it.
  _castKick(...args: SceneArgs<typeof _castKick$fn>) {
    return _castKick$fn(this, ...args);
  }

  // Plays one skill from `from` to `to` (battle or practice) and returns the
  // delays, in seconds, at which each hit lands.
  _castAt(...args: SceneArgs<typeof _castAt$fn>) {
    return _castAt$fn(this, ...args);
  }

  finishBattle(...args: SceneArgs<typeof finishBattle$fn>) {
    return finishBattle$fn(this, ...args);
  }

  _buildRing() {
    this.ringUniforms = createRingUniforms();
    this.ring = buildRing(this.ringUniforms);
    this.scene.add(this.ring);
  }

  _buildAura() {
    this.aura = buildAura();
    this.scene.add(this.aura);
  }

  // -------------------------------------------------------------------------
  // Face
  // -------------------------------------------------------------------------
  _drawFace(t: number) {
    drawFace(this.faceCtx, this, t);
    this.faceTexture.needsUpdate = true;
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------
  // Remembers Ask vs Edit mode.
  setMode(mode: string) {
    this.mode = mode === 'ask' ? 'ask' : 'edit';
  }

  // Swallow a file, herb, or grass tuft: mouth opens, gulp, body bulges.
  eat(...args: SceneArgs<typeof eat$fn>) {
    return eat$fn(this, ...args);
  }

  setSpeaking(speaking: unknown) {
    this.isSpeaking = Boolean(speaking);
  }

  updateCursor(normX: number, normY: number) {
    // Any real mouse movement, anywhere on screen, counts as the user being here.
    if (Math.abs(normX - this.rawCursor.x) + Math.abs(normY - this.rawCursor.y) > 0.004) {
      this.cursorStill = 0;
      this._poke();
    }
    this.rawCursor.set(normX, normY);
    this.lookTarget.set(THREE.MathUtils.clamp(normX, -1, 1), THREE.MathUtils.clamp(normY, -1, 1));
  }

  // Resets the nap timer and wakes the slime up with a little start.
  _poke() {
    this.idleFor = 0;
    if (this.sleeping) {
      this.sleeping = false;
      this._bounce(0.32, 1.6);
      this.emitParticles('exclaim', 1);
    }
  }

  /* The slime reacts to the chat: a hop as the panel springs out, a gulp when it swallows the panel again. */
  chatReact(opening: boolean) {
    this._poke();
    if (opening) {
      this._bounce(0.3, 1.4);
      this.emitParticles('sparkles', 2);
    } else {
      this._bounce(-0.22, 0);
    }
  }

  _bounce(strength: number, hop: number) {
    this.squashVel -= strength * 12;
    this.rippleAmp = Math.max(this.rippleAmp, Math.min(1, strength * 2.2));
    if (hop > 0) this.hopVel = Math.max(this.hopVel, Math.min(hop, 3.4));
  }

  _startFidget(...args: SceneArgs<typeof _startFidget$fn>) {
    return _startFidget$fn(this, ...args);
  }

  setDragVelocity(vx: number, vy: number) {
    this.dragTiltTarget.set(
      THREE.MathUtils.clamp(vx * 0.025, -0.38, 0.38),
      THREE.MathUtils.clamp(vy * 0.02, -0.25, 0.25)
    );
  }

  triggerBounce(strength = 0.28, hop = 0.0) {
    this._poke();
    this._bounce(strength, hop);
  }

  setState(newState: string, { effort = this.effort, effect = null, duration = 0 }: SetStateOptions = {}) {
    this._poke();
    this.fidget = null;
    if (this.practice && newState !== 'idle') this._endPractice();
    this.state = newState;
    this.effort = effort;
    this.stateTimer = duration;

    if (newState === 'happy') {
      this.triggerBounce(0.3, 2.6);
      this._camKick({ z: -0.55, roll: 0.02 });
      this.emitParticles(effect || 'sparkles', 7);
    } else if (newState === 'excited') {
      this.triggerBounce(0.42, 3.2);
      this._camKick({ z: -0.9, shake: 0.35 });
      this.emitParticles(effect || 'exclaim', 5);
      this.runePulse = 1;
    } else if (newState === 'error') {
      this.squashVel -= 7;
      this._camKick({ y: -0.18, shake: 0.8, roll: -0.04 });
    } else if (newState === 'confused') {
      this.triggerBounce(0.2, 1.2);
      this.emitParticles(effect || 'question', 1);
    } else if (newState === 'dragging') {
      this.triggerBounce(0.22, 0);
    } else if (newState === 'thinking') {
      this.runePulse = 1;
    } else if (effect && effect !== 'none') {
      this.emitParticles(effect, 4);
    }
  }

  emitParticles(...args: SceneArgs<typeof emitParticles$fn>) {
    return emitParticles$fn(this, ...args);
  }

  _targetPalette() {
    if (this.state === 'thinking') return PALETTES[`thinking_${this.effort}`] || PALETTES.thinking_medium;
    if (this.state === 'idle' && this.sleeping) return PALETTES.sleeping;
    return PALETTES[this.state] || PALETTES.idle;
  }

  // -------------------------------------------------------------------------
  // Frame loop
  // -------------------------------------------------------------------------
  _animate() {
    this.animFrameId = requestAnimationFrame(this._animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    const high = this.effort === 'high';

    if (this.stateTimer > 0) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0 && !['dragging', 'thinking'].includes(this.state)) {
        // Pulling itself back together after a failure.
        if (this.state === 'error') this._bounce(0.3, 1.4);
        this.state = 'idle';
      }
    }

    // Idle life -------------------------------------------------------------
    let eatOpen = 0;
    if (this.eatT >= 0) {
      this.eatT += dt;
      const e = this.eatT;
      eatOpen = e < 0.45 ? Math.min(1, e / 0.3) : Math.max(0, 1 - (e - 0.45) / 0.28);
      if (e >= 0.45 && !this.eatGulped) {
        this.eatGulped = true;
        this.squashVel += 2.6;
      }
      if (e > 1.4) this.eatT = -1;
    }
    this.eatOpen = eatOpen;
    const idleish = this.state === 'idle' && !this.isSpeaking && this.eatT < 0;
    this.cursorStill += dt;
    if (idleish) {
      this.idleFor += dt;
      if (!this.sleeping && this.idleFor > SLEEP_AFTER) {
        this.sleeping = true;
        this.fidget = null;
        this.ambientAccum = 0;
      }
    } else {
      this.idleFor = 0;
      this.sleeping = false;
      this.fidget = null;
    }

    if (idleish && !this.sleeping) {
      if (this.fidget) {
        this.fidget.age += dt;
        if (this.fidget.age >= this.fidget.dur) this.fidget = null;
      } else if ((this.fidgetTimer -= dt) <= 0) {
        this._startFidget();
        this.fidgetTimer = 7 + Math.random() * 7;
      }
    }

    const fid = this.fidget;
    const fp = fid ? fid.age / fid.dur : 0;
    const env = fid ? Math.sin(Math.PI * Math.min(1, fp)) : 0;
    if (fid) {
      if (fid.type === 'hop2') {
        if (!fid.flag && this.hopY === 0) {
          fid.flag = true;
          this.hopVel = 2.3;
          this.squashVel += 3;
        } else if (fid.flag && !fid.flag2 && fid.age > 0.62 && this.hopY === 0) {
          fid.flag2 = true;
          this.hopVel = 2.7;
          this.squashVel += 3.4;
          this.emitParticles('sparkles', 2);
        }
      } else if (fid.type === 'wiggle') {
        this.squashVel += Math.sin(fid.age * 34) * 0.35;
        this.rippleAmp = Math.max(this.rippleAmp, 0.45 * env);
        if (!fid.flag) {
          fid.flag = true;
          this.emitParticles('sparkles', 2);
        }
      } else if (fid.type === 'sneeze' && !fid.flag && fp > 0.55) {
        fid.flag = true;
        this.emitParticles('bubbles', 6);
        this.emitParticles('exclaim', 1);
        this._bounce(0.55, 0.9);
        this.rippleAmp = 1;
        this._camKick({ z: 0.2, shake: 0.2 });
      }
    }
    this._updatePractice(dt, t);
    this.yawnAmt = fid?.type === 'yawn' ? env : Math.max(0, this.yawnAmt - dt * 4);

    // Colours ---------------------------------------------------------------
    const p = this._targetPalette();
    const k = Math.min(1, dt * 5);
    this.uniforms.uTop.value.lerp(toColor(p.top), k);
    this.uniforms.uBottom.value.lerp(toColor(p.bottom), k);
    this.uniforms.uDeep.value.lerp(toColor(p.deep), k);
    this.uniforms.uGlow.value.lerp(toColor(p.glow), k);

    let glow = p.glowAmt;
    if (this.foodFx) {
      const fx = this.foodFx;
      fx.t -= dt;
      this.uniforms.uGlow.value.lerp(toColor(fx.color), Math.min(1, dt * 8));
      glow = Math.max(glow, fx.amt * Math.max(0, fx.t / fx.dur));
      if (fx.t <= 0) this.foodFx = null;
    }
    let auraTarget = 0;
    let ringTarget = 0;
    if (this.state === 'thinking') {
      const pulse = high ? 0.22 : this.effort === 'medium' ? 0.08 : 0.03;
      glow += Math.sin(t * (high ? 12 : 5)) * pulse;
      auraTarget = high ? 0.55 + Math.sin(t * 12) * 0.15 : this.effort === 'medium' ? 0.12 : 0;
      ringTarget = high ? 0.95 : this.effort === 'medium' ? 0.55 : 0.3;
    } else if (this.state === 'excited') {
      auraTarget = 0.25;
      ringTarget = 0.55;
    }
    if (this.cosmetics.magicRing && this.state === 'idle' && !this.sleeping) {
      ringTarget = Math.max(ringTarget, 0.34);
    }
    if (this.cosmetics.prism && this.state === 'idle' && !this.sleeping) {
      glow = Math.max(glow, 0.14 + Math.sin(t * 2.4) * 0.04);
    }
    if (this.magicShowT >= 0) {
      ringTarget = Math.max(ringTarget, 0.85);
      auraTarget = Math.max(auraTarget, 0.32);
      glow = Math.max(glow, 0.26);
    }
    ringTarget = Math.max(ringTarget, this.runePulse * 0.8);
    this.runePulse = Math.max(0, this.runePulse - dt * 0.7);

    // Soft-body spring-damper inertia lag (upper gel trails motion & wobbles on stop)
    const velX = (this.strollX - this.prevStrollX) / Math.max(dt, 0.008);
    const velY = (this.hopY - this.prevHopY) / Math.max(dt, 0.008);
    this.prevStrollX = this.strollX;
    this.prevHopY = this.hopY;
    const targetInX = THREE.MathUtils.clamp(-velX * 0.26 - this.dragTilt.x * 1.1, -0.65, 0.65);
    const targetInY = THREE.MathUtils.clamp(-velY * 0.14, -0.55, 0.55);
    this.inertiaVel.x += (targetInX - this.inertia.x) * 115 * dt;
    this.inertiaVel.y += (targetInY - this.inertia.y) * 115 * dt;
    const damp = Math.exp(-7.8 * dt);
    this.inertiaVel.multiplyScalar(damp);
    this.inertia.x += this.inertiaVel.x * dt;
    this.inertia.y += this.inertiaVel.y * dt;
    this.rippleAmp = Math.max(0, this.rippleAmp - dt * 1.9);

    const set = (m: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>, key: string, v: number) => {
      m.material.uniforms[key].value = v;
    };
    for (const mesh of [this.backMesh, this.frontMesh]) {
      mesh.material.uniforms.uTop.value.copy(this.uniforms.uTop.value);
      mesh.material.uniforms.uBottom.value.copy(this.uniforms.uBottom.value);
      mesh.material.uniforms.uDeep.value.copy(this.uniforms.uDeep.value);
      mesh.material.uniforms.uGlow.value.copy(this.uniforms.uGlow.value);
      set(mesh, 'uGlowAmt', Math.max(0, glow));
      set(mesh, 'uCrawlPhase', this.crawlPhase);
      set(mesh, 'uCrawlAmt', this.crawlAmt);
      set(mesh, 'uCrawlDir', this.crawlDir);
      mesh.material.uniforms.uInertia.value.copy(this.inertia);
      set(mesh, 'uRipple', this.rippleAmp);
      set(mesh, 'uTime', t);
    }
    this.aura.material.opacity += (auraTarget - this.aura.material.opacity) * Math.min(1, dt * 6);
    // Slow turning rays + gentle breathing keep the glow alive.
    this.aura.material.rotation = t * 0.25;
    this.aura.scale.setScalar(3.0 * (1 + Math.sin(t * 1.6) * 0.04));
    this.ringUniforms.uAlpha.value += (ringTarget - this.ringUniforms.uAlpha.value) * Math.min(1, dt * 5);
    this.ringUniforms.uTime.value = t;
    this.ringUniforms.uColor.value.set(high && this.state === 'thinking' ? '#ffcf6a' : '#6fd3ff');

    // Squash & stretch: stay calm/poised when still, bouncy jello ONLY when moving or reacting
    let rest = 1.0 + Math.sin(t * 1.4) * 0.008;
    if (this.isSpeaking) rest += Math.sin(t * 15) * 0.025;
    if (this.state === 'dragging') rest = 1.12 + Math.sin(t * 10) * 0.03;
    else if (this.state === 'thinking') {
      const f = high ? 14 : this.effort === 'medium' ? 7 : 3.5;
      const a = high ? 0.065 : this.effort === 'medium' ? 0.035 : 0.018;
      rest = 1.0 + Math.sin(t * f) * a;
    } else if (this.state === 'excited') rest = 1.0 + Math.sin(t * 11) * 0.07;
    else if (this.state === 'error') rest = 0.58 + Math.sin(t * 3) * 0.01;
    else if (this.eatT >= 0) rest = this.eatT < 0.45 ? 1.0 : 1.0 + 0.14 * Math.max(0, 1 - (this.eatT - 0.45) / 0.9);
    else if (this.sleeping) rest = 1.0 + Math.sin(t * 1.2) * 0.03 - 0.03;
    else if (fid?.type === 'stretch') rest = 1.0 + env * 0.13;
    else if (fid?.type === 'yawn') rest = 1.0 + env * 0.06;
    else if (fid?.type === 'sneeze') rest = fp < 0.55 ? 1.0 + (fp / 0.55) * 0.14 : 1.0 - env * 0.05;
    if (this.crawlAmt > 0.02) {
      // Distinct bouncy jello squash & stretch while inching forward
      rest = 1.0 - Math.sin(this.crawlPhase) * 0.15 * this.crawlAmt;
    }

    if (this.hopY > 0.004 && this.state !== 'dragging') {
      // Stretch along the travel direction while moving fast, rounder at the apex.
      rest += THREE.MathUtils.clamp(Math.abs(this.hopVel), 0, 3.2) * 0.035;
    }
    if (this.hopWindup > 0) rest = 0.8; // crouch before the jump (anticipation)
    if (this.battle.active && this.battle.castTimer > 0 && this.battle.castTimer < 0.16 && !this.battle.charged) {
      this.battle.charged = true;
      this.squashVel -= 2.6; // gather power just before casting
    }

    this.squashVel += (rest - this.squashY) * 140 * dt;
    this.squashVel *= Math.exp(-10.5 * dt);
    this.squashY += this.squashVel * dt;
    const sy = THREE.MathUtils.clamp(this.squashY, this.state === 'error' ? 0.42 : 0.72, 1.2);
    const sxz = 1 / Math.sqrt(sy);

    if (this.hopY > 0 || this.hopVel !== 0) {
      this.hopVel -= 13.5 * dt;
      this.hopY += this.hopVel * dt;
      if (this.hopY <= 0) {
        this.hopY = 0;
        if (Math.abs(this.hopVel) > 1.1) {
          this.squashVel -= Math.abs(this.hopVel) * 2.0;
          this.rippleAmp = Math.max(this.rippleAmp, Math.min(0.7, Math.abs(this.hopVel) * 0.18));
        }
        this.hopVel = 0;
      }
    }
    if (this.state === 'excited' && this.hopY === 0 && Math.sin(t * 7) > 0.88) this.hopVel = 2.2;

    // Battle: shrink toward BATTLE_SLIME_SCALE so the monsters read as large.
    this.sizeMul += ((this.battle.active ? BATTLE_SLIME_SCALE : 1) - this.sizeMul) * Math.min(1, dt * 4);
    // Intro: forest + monster pop in, slime materialises inside the warp column.
    let warpXZ = 1;
    let warpY = 1;
    if (this.intro && this.battle.active) {
      const it = (this.intro.t += dt);
      this.introW.forest = easeOutBack(it / INTRO_FOREST);
      this.introW.monster = easeOutBack((it - INTRO_MONSTER_DELAY) / INTRO_MONSTER);
      const w = easeOutCubic((it - INTRO_SLIME_DELAY) / INTRO_SLIME);
      warpXZ = Math.max(0.001, w);
      warpY = THREE.MathUtils.lerp(2.6, 1, w);
      if (!this.warpSparked && it >= INTRO_SLIME_DELAY) {
        this.warpSparked = true;
        this.emitParticles('sparkles', 12);
      }
      if (it >= INTRO_TOTAL) {
        this.intro = null;
        this.introW = { forest: 1, monster: 1 };
      }
    } else if (!this.battle.active) {
      this.intro = null;
    }
    this.slimeRoot.scale.set(sxz * this.sizeMul * warpXZ, sy * this.sizeMul * warpY, sxz * this.sizeMul * warpXZ);
    if (this.warp) {
      const it = this.intro?.t ?? 99;
      const u = (it - INTRO_SLIME_DELAY + 0.2) / 0.95;
      const on = this.battle.active && u > 0 && u < 1;
      this.warp.visible = on;
      if (on) {
        const pulse = Math.sin(Math.PI * u);
        this.warp.material.uniforms.uOpacity.value = Math.pow(pulse, 0.7) * 1.1;
        this.warp.material.uniforms.uTime.value = it;
        const r = 0.25 + 0.75 * (1 - u) + 0.25 * pulse;
        this.warp.scale.set(r * (this.sizeMul / BATTLE_SLIME_SCALE), 1, r * (this.sizeMul / BATTLE_SLIME_SCALE));
        this.warp.position.set(this.strollX, (this.groundSlimeY ?? 0) + 0.85, 0);
      }
    }

    // Special Idle Magic Practice animation (levitate -> arcane burst -> land)
    let magicLift = 0;
    if (this.magicShowT >= 0) {
      const prevM = this.magicShowT;
      this.magicShowT += dt;
      magicLift = Math.sin(Math.min(1, this.magicShowT / 2.2) * Math.PI) * 0.38;
      if (prevM < 1.0 && this.magicShowT >= 1.0) {
        this._camKick({ z: 0.9, shake: 0.9, roll: 0.03 }); // arcane burst: recoil back
        this.emitParticles(this.cosmetics.darkAura ? 'lightning' : 'stars', 6);
        this.rippleAmp = 0.9;
        this.squashVel -= 4.5;
      }
      if (this.magicShowT >= 2.2) {
        this.magicShowT = -1;
        this.squashVel -= 4.0;
        this.rippleAmp = 0.65;
      }
    }
    const casting = this.magicShowT >= 0;
    const floatLift = (this.state === 'dragging' ? 0.16 : 0) + magicLift;

    this._updateCosmetics(dt, t, { sxz, sy, casting, floatLift });

    if (!(this.state === 'idle' && !this.sleeping && !this.battle.active && this.meadowEnabled)) {
      this.hopWindup = 0; // never stay crouched when the stroll logic is not running
    }

    this._updateMeadow(dt, t);

    this._updateBattle(dt, t);
    this._updateSkillFx(dt);
    this._updateBattleOrbs(dt);

    // Shake while thinking hard ---------------------------------------------
    let shakeX = 0;
    let shakeY = 0;
    if (this.state === 'thinking') {
      const amp = high ? 0.06 : this.effort === 'medium' ? 0.016 : 0.004;
      const spd = high ? 46 : 24;
      shakeX = Math.sin(t * spd) * amp;
      shakeY = Math.cos(t * spd * 1.3) * amp * 0.6;

      this.ambientAccum += dt;
      const every = high ? 0.22 : this.effort === 'medium' ? 0.6 : 1.4;
      if (this.ambientAccum >= every) {
        this.ambientAccum = 0;
        this.emitParticles(high ? 'lightning' : this.effort === 'medium' ? 'sparkles' : 'bubbles', 1);
      }
    } else if (this.state === 'idle') {
      this.ambientAccum += dt;
      if (this.sleeping && this.ambientAccum >= 1.9) {
        this.ambientAccum = 0;
        this.emitParticles('zzz', 1);
      } else if (!this.sleeping && this.ambientAccum >= 4) {
        this.ambientAccum = 0;
        this.emitParticles('bubbles', 1);
      }
    }

    const lift = (this.state === 'dragging' ? 0.16 : 0) + magicLift;
    // Scaling about the origin would lift the belly off the ground; compensate.
    const groundComp = 0.5 * (this.slimeRoot.scale.y / this.sizeMul) * (1 - this.sizeMul);
    // In battle the belly rests on the forest floor; blend from the meadow height as it shrinks.
    const bw = THREE.MathUtils.clamp((1 - this.sizeMul) / (1 - BATTLE_SLIME_SCALE), 0, 1);
    const meadowY = -0.02 + groundComp;
    const floorY = (this.groundSlimeY ?? 0) + 0.5 * this.slimeRoot.scale.y - 0.01;
    const baseY = this.forest ? THREE.MathUtils.lerp(meadowY, floorY, bw) : meadowY;
    this.slimeRoot.position.set(this.strollX + shakeX, baseY + lift + this.hopY + shakeY, 0);
    this.aura.position.set(this.strollX, 0.25 + (this.hopY + magicLift) * 0.5, -0.2);
    if (this.ring) {
      // The rune circle lies on the same floor as the slime and shrinks with it.
      this.ring.position.x = this.strollX;
      const floor = this.forest ? THREE.MathUtils.lerp(-0.5, (this.groundSlimeY ?? 0) + 0.06, bw) : -0.5;
      this.ring.position.y = floor;
      const rs = THREE.MathUtils.lerp(1, this.sizeMul * 2.3, bw);
      this.ring.scale.setScalar(rs);
      this.ringUniforms.uLine.value = 1 / rs; // keep the lines a readable width when shrunk
    }

    // Dusk tone follows the battle blend; the nucleus pulses with the state's glow.
    this.uniforms.uDusk.value = this.forest ? bw : 0;
    if (this.core) {
      const pulse = 0.78 + 0.22 * Math.sin(t * 2.1) + Math.max(0, glow) * 0.9;
      this.core.position.set(0.04 * Math.sin(t * 0.7), -0.12 + 0.05 * Math.sin(t * 1.1), 0.04);
      this.coreHalo.position.copy(this.core.position);
      this.core.scale.setScalar(0.9 + 0.12 * pulse);
      this.core.material.uniforms.uOpacity.value = Math.min(1, 0.4 + pulse * 0.35);
      this.coreHalo.material.uniforms.uOpacity.value = 0.22 + pulse * 0.2;
      for (const b of this.bubbles) {
        const life = (t * b.speed + b.off) % 1;
        const fade = Math.sin(Math.PI * life);
        b.mesh.position.set(b.bx + 0.05 * Math.sin(t * 0.8 + b.off * 6), -0.3 + life * 0.85, b.bz);
        b.mesh.scale.setScalar(b.r * Math.pow(fade, 0.5) + 0.0001);
      }
    }
    if (this.shadow) {
      const lift = THREE.MathUtils.clamp(this.hopY, 0, 1);
      const fl = (this.ring ? this.ring.position.y : -0.5) - 0.003;
      const size = 2.6 * this.sizeMul * warpXZ * (1 - lift * 0.35);
      for (const m of [this.shadow, this.caustic]) {
        m.position.set(this.strollX, fl, 0);
        m.scale.set(size, size * 0.62, 1);
      }
      this.shadow.material.uniforms.uOpacity.value = 0.42 * (1 - lift * 0.7);
      this.caustic.material.uniforms.uOpacity.value = (0.16 + Math.max(0, glow) * 0.3) * (1 - lift * 0.7);
    }

    // Look + tilt: face the travel direction while hopping, or face monster in battle!
    let lookGoal = this.lookTarget;
    let lookSpeed = 9;
    if (this.sleeping) {
      lookGoal = LOOK_HOME;
      lookSpeed = 2;
    } else if (this.battle.active) {
      LOOK_TMP.set(0.85, 0.05);
      lookGoal = LOOK_TMP;
      lookSpeed = 10;
    } else if (this.hopY > 0.02 && Math.abs(this.strollTarget - this.strollX) > 0.04) {
      LOOK_TMP.set(this.crawlDir * 0.85, 0.08);
      lookGoal = LOOK_TMP;
      lookSpeed = 10;
    } else if (this.practice && this.practice.phase !== 'walk' && this.practice.phase !== 'cheer') {
      LOOK_TMP.set(0.9, 0.05); // watching the target
      lookGoal = LOOK_TMP;
      lookSpeed = 8;
    } else if (fid?.type === 'peek') {
      LOOK_TMP.set(Math.sin(fid.age * 2.2) * 0.9, 0.1 + Math.sin(fid.age * 1.3) * 0.08);
      lookGoal = LOOK_TMP;
      lookSpeed = 5;
    } else if (fid?.type === 'look' && fp < 0.75) {
      LOOK_TMP.set(fp < 0.38 ? -0.8 : 0.8, 0.12);
      lookGoal = LOOK_TMP;
      lookSpeed = 6;
    }
    this.lookCurrent.lerp(lookGoal, Math.min(1, dt * lookSpeed));
    this.dragTilt.lerp(this.dragTiltTarget, Math.min(1, dt * 10));
    this.dragTiltTarget.multiplyScalar(Math.exp(-6 * dt));

    let idleTilt = 0;
    if (this.sleeping) idleTilt = 0.05 + Math.sin(t * 0.5) * 0.03;
    const hopTravel = Math.min(1, Math.abs(velX) / 0.9);
    const hopLean =
      this.hopY > 0.004 ? -this.crawlDir * THREE.MathUtils.clamp(this.hopVel, -2.5, 2.5) * 0.05 * hopTravel : 0;
    const crawlLean = this.crawlAmt > 0.02 ? -this.crawlDir * Math.sin(this.crawlPhase) * 0.09 * this.crawlAmt : 0;

    const confusedTilt = this.state === 'confused' ? 0.14 + Math.sin(t * 3.2) * 0.04 : 0;
    this.slimeRoot.rotation.y = this.lookCurrent.x * 0.42;
    this.slimeRoot.rotation.x = -this.lookCurrent.y * 0.12 + this.dragTilt.y;
    this.slimeRoot.rotation.z = -this.dragTilt.x + confusedTilt + idleTilt + crawlLean + hopLean;

    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkAmount = 1;
      this.blinkTimer = 2.8 + Math.random() * 3.5;
    }
    if (this.blinkAmount > 0) this.blinkAmount = Math.max(0, this.blinkAmount - dt * 7);

    this._drawFace(t);

    this._updateParticles(dt);

    this._updateCamera(dt, t);
    this.vfx.setView(this.camera, this.renderer.domElement.height);
    this.vfx.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  // Stop rendering while the window is hidden (tray/background mode).
  // -------------------------------------------------------------------------
  // Camera work: every behaviour gets its own framing, and moments of impact
  // add kicks. The rig eases toward a target each frame, so cuts never snap.
  // -------------------------------------------------------------------------
  _camKick(...args: SceneArgs<typeof _camKick$fn>) {
    return _camKick$fn(this, ...args);
  }

  _updateCamera(...args: SceneArgs<typeof _updateCamera$fn>) {
    return _updateCamera$fn(this, ...args);
  }

  _updateParticles(...args: SceneArgs<typeof _updateParticles$fn>) {
    return _updateParticles$fn(this, ...args);
  }

  _updateMeadow(...args: SceneArgs<typeof _updateMeadow$fn>) {
    return _updateMeadow$fn(this, ...args);
  }

  _updateBattle(...args: SceneArgs<typeof _updateBattle$fn>) {
    return _updateBattle$fn(this, ...args);
  }

  _updateSkillFx(...args: SceneArgs<typeof _updateSkillFx$fn>) {
    return _updateSkillFx$fn(this, ...args);
  }

  _updateBattleOrbs(...args: SceneArgs<typeof _updateBattleOrbs$fn>) {
    return _updateBattleOrbs$fn(this, ...args);
  }

  _updateCosmetics(
    dt: number,
    t: number,
    { sxz, sy, casting, floatLift }: { sxz: number; sy: number; casting: boolean; floatLift: number }
  ) {
    const high = this.effort === 'high';
    const fade = (cur: number, on: boolean, rate = 7) => cur + ((on ? 1 : 0) - cur) * Math.min(1, dt * rate);
    // Props & cosmetics worn by Mochi ----------------------------------------
    // Worn items are loosely attached: they lag behind the gel's squash and sway
    // with its inertia (damped spring kicked by the body).
    this.accVel += (-this.accY * 230 - this.accVel * 12 - this.squashVel * 16) * dt;
    this.accY = THREE.MathUtils.clamp(this.accY + this.accVel * dt, -0.09, 0.09);
    const swayZ = THREE.MathUtils.clamp(-this.inertia.x * 0.55, -0.35, 0.35);
    const swayX = THREE.MathUtils.clamp(this.inertia.y * 0.4, -0.25, 0.25);

    if (this.halo) {
      this.haloAmt = fade(this.haloAmt, Boolean(this.cosmetics.halo));
      this.halo.visible = this.haloAmt > 0.03;
      if (this.halo.visible) {
        const spin = this.sleeping ? 0.35 : 0.9 + (this.state === 'thinking' ? (high ? 2.2 : 0.8) : 0);
        this.haloAngle += dt * spin;
        this.halo.position.y = 1.18 + Math.sin(t * 2.5) * 0.04 + this.accY * 1.8;
        this.halo.rotation.x = swayX * 1.5 + Math.sin(t * 1.7) * 0.05;
        this.halo.rotation.z = swayZ * 1.5 + Math.cos(t * 1.3) * 0.05;
        this.halo.rotation.y = this.haloAngle;
        const hs = this.haloAmt * (this.sleeping ? 0.92 : 1);
        this.halo.scale.set(hs / sxz, hs / sy, hs / sxz);
        this.haloOuter.material.opacity = 0.84 + Math.sin(t * 3) * 0.06;
        this.haloInner.material.opacity = 0.76 + Math.sin(t * 3 + 1.4) * 0.07;
        this.haloShards.forEach((shard, i) => {
          shard.rotation.y += dt * 3;
          shard.position.y = Math.sin(t * 2.2 + i * 1.7) * 0.05;
          shard.material.opacity = 0.65 + 0.3 * Math.sin(t * 3 + i * 1.7);
        });
      }
    }
    if (this.darkAura) {
      this.auraAmt = fade(this.auraAmt, Boolean(this.cosmetics.darkAura), 4);
      this.darkAura.visible = this.auraAmt > 0.02;
      if (this.darkAura.visible) {
        // The flames flare up when Mochi works hard or casts.
        this.auraT += dt * (1 + (this.state === 'thinking' ? (high ? 1.2 : 0.4) : 0) + (casting ? 0.8 : 0));
        const at = this.auraT;
        this.darkAura.position.set(this.strollX - this.inertia.x * 0.25, this.hopY * 0.5 + floatLift, 0);
        for (const w of this.darkWisps) {
          const a = w.userData.angle + at * 0.85;
          const rise = (at * w.userData.speed + w.userData.phase) % 1.0;
          w.position.set(
            Math.cos(a) * w.userData.rad * (1 - rise * 0.28),
            -0.05 + rise * 1.15,
            Math.sin(a) * w.userData.rad * 0.55 - 0.15
          );
          // Flames flicker and lean with the body's motion.
          w.rotation.z = Math.sin(at * 3 + w.userData.phase) * 0.18 + swayZ * 0.8 * rise;
          w.scale.set(1 - rise * 0.55, 0.7 + Math.sin(rise * Math.PI) * 0.7, 1 - rise * 0.55);
          w.material.uniforms.uOpacity.value = Math.sin(rise * Math.PI) * 0.9 * this.auraAmt;
          w.material.uniforms.uTime.value = at;
        }
      }
    }
    if (this.manaOrbs) {
      this.orbAmt = fade(this.orbAmt, Boolean(this.cosmetics.magicRing) || casting, 5);
      this.manaOrbs.visible = this.orbAmt > 0.02;
      if (this.manaOrbs.visible) {
        // Speed/radius ease between calm and casting; the angle is integrated so
        // the orbs never teleport when the speed changes.
        const fastTarget = casting ? 3.8 : this.sleeping ? 0.7 : 1.3;
        this.orbFast += (fastTarget - this.orbFast) * Math.min(1, dt * 3);
        this.orbRad += ((casting ? 1.12 : 0.98) - this.orbRad) * Math.min(1, dt * 3);
        this.orbAngle += this.orbFast * dt;
        this.manaOrbs.position.set(
          this.strollX - this.inertia.x * 0.3,
          0.35 + this.hopY * 0.6 + floatLift + this.accY * 0.8,
          0
        );
        for (const orb of this.manaOrbList) {
          const a = this.orbAngle + orb.userData.offset;
          orb.position.set(Math.cos(a) * this.orbRad, Math.sin(a * 2) * 0.16, Math.sin(a) * this.orbRad * 0.55);
          orb.scale.setScalar(this.orbAmt * (0.92 + 0.14 * Math.sin(t * 4 + orb.userData.offset * 3)));
          orb.rotation.y = t * 2.4;
          orb.rotation.x = t * 1.6;
        }
      }
    }
    if (this.crown) {
      this.crownAmt = fade(this.crownAmt, Boolean(this.cosmetics.crown), 9);
      this.crown.visible = this.crownAmt > 0.03;
      if (this.crown.visible) {
        const cs = this.crownAmt;
        this.crown.scale.set(cs / sxz, cs / sy, cs / sxz);
        this.crown.position.y = 0.94 + this.accY * 1.3;
        this.crown.rotation.set(0.08 + swayX * 1.2, 0, swayZ * 1.2);
      }
    }
  }

  pause() {
    this.paused = true;
    if (this.animFrameId) cancelAnimationFrame(this.animFrameId);
    this.animFrameId = null;
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.clock.getDelta(); // discard the time spent hidden
    this._animate();
  }

  dispose() {
    if (this.animFrameId) cancelAnimationFrame(this.animFrameId);
    this.scene.traverse((o) => {
      if ('geometry' in o && o.geometry instanceof THREE.BufferGeometry) o.geometry.dispose();
      if (!('material' in o)) return;
      const mats: unknown[] = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) if (m instanceof THREE.Material) m.dispose();
    });
    this.vfx?.dispose();
    this.faceTexture?.dispose();
    this.renderer.dispose();
  }
}
