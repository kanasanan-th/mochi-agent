import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ROSTER, buildMonster3D, pickMonster, loadForest3D } from './monsters3d';
import { VfxSystem } from './vfx';
import { PALETTES, toColor } from './slime/palettes';
import {
  BATTLE_SLIME_SCALE,
  BOSS_X,
  FIDGET_DURATIONS,
  FOREST_POS,
  FOREST_WIDTH,
  HEAVY_CAST_SKILLS,
  INTRO_FOREST,
  INTRO_MONSTER,
  INTRO_MONSTER_DELAY,
  INTRO_SLIME,
  INTRO_SLIME_DELAY,
  INTRO_TOTAL,
  LOOK_HOME,
  LOOK_TMP,
  MONSTER_X,
  SKILLS_BY_EFFORT,
  SKILL_HIT_DELAY,
  SLEEP_AFTER,
  SLIME_BATTLE_X
} from './slime/constants';
import { easeOutBack, easeOutCubic } from './slime/math';
import { PIXEL_SPRITES, makePixelTexture } from './slime/sprites';
import { makeFlameMaterial, makeFxMaterial, setFxOpacity } from './slime/materials';
import { drawFace } from './slime/face';
import { computeCameraShot } from './slime/camera';
import { buildSlimeBody } from './slime/builders/body';
import { buildSlimeInterior } from './slime/builders/interior';
import { buildMeadowParts, buildRing, buildAura, buildWarp, createRingUniforms } from './slime/builders/stage';
import { buildFoodGroups } from './slime/builders/foods';
import { buildDummy } from './slime/builders/dummy';
import { buildCosmetics } from './slime/builders/cosmetics';
import type {
  ImpactSpec,
  BattleState,
  BodyUniforms,
  BubbleState,
  CamKickDelta,
  CamKickState,
  CamRig,
  CastTarget,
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
  SkillFx,
  StartBattleOptions
} from '../types/scene.types';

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
  _spawnFood(kind: string) {
    if (!this.foods[kind]) kind = 'herb';
    this.pendingFood = null;
    this.foodKind = kind;
    for (const [k, g] of Object.entries(this.foods)) g.visible = k === kind;
    this.herb = this.foods[kind];
    this.herbVisible = true;
    this.grazingTuft = null;
    this.herbX = Math.random() < 0.5 ? -0.96 : 0.96;
    this.herb.position.x = this.herbX;
    this.herb.visible = true;
    this.strollTarget = this.herbX * 0.68;
    if (kind === 'crystal') this.emitParticles('sparkles', 4);
  }

  // Puts a treat on the grass (e.g. a data crystal after a finished job). If the
  // slime is busy or asleep it appears as soon as it is free.
  dropFood(kind = 'crystal') {
    if (!this.foods[kind]) return;
    this.pendingFood = kind;
    this.herbTimer = 0;
    if (this.herbVisible && kind === 'crystal') this._spawnFood(kind);
  }

  _eatFood(kind: string) {
    switch (kind) {
      case 'berry':
        this.eat('bubbles');
        this.emitParticles('sparkles', 4);
        this._bounce(0.3, 1.4);
        this.foodFx = { color: '#c58cff', amt: 0.5, t: 1.6, dur: 1.6 };
        break;
      case 'mushroom':
        this.eat('exclaim');
        this._bounce(0.55, 3.1);
        this.foodFx = { color: '#ffb27a', amt: 0.35, t: 1.2, dur: 1.2 };
        break;
      case 'crystal':
        this.eat('sparkles');
        this.emitParticles('lightning', 3);
        this.runePulse = 1;
        this._camKick({ z: -0.6, shake: 0.25 });
        this.foodFx = { color: '#8ff3ff', amt: 0.9, t: 2.2, dur: 2.2 };
        // A burst of power: it wants to try a skill right away.
        this.forcePractice = true;
        this.fidgetTimer = 1.4;
        break;
      default:
        this.eat('sparkles');
    }
    this.onFoodEaten?.(kind);
    if (kind === 'herb') this.onHerbEaten?.();
  }

  // Which skills the slime may practise on its own (the ones it has unlocked).
  setIdleSkills(list: string[] | null | undefined) {
    this.idleSkills = Array.isArray(list) && list.length ? list.slice() : ['water_blade'];
  }

  // Plays a named fidget now (used by the sandbox and for testing).
  forceFidget(type: string, opts: { skill?: string } = {}) {
    this.finishBattle(false, true);
    this.setState('idle');
    this.sleeping = false;
    this.practice = null;
    if (type === 'practice') {
      this._startPractice(opts.skill);
      return;
    }
    if (type === 'magic') {
      this.castIdleMagic();
      return;
    }
    this._startFidget(type);
  }

  _startPractice(skill?: string): boolean {
    if (this.battle.active || !this.idleSkills.length) return false;
    const pick = skill || this.idleSkills[Math.floor(Math.random() * this.idleSkills.length)];
    const heavy = pick === 'black_hole' || pick === 'megiddo';
    this.practice = { skill: pick, phase: 'walk', t: 0, casts: 0, maxCasts: heavy ? 1 : 2, wait: 1 };
    this.herbVisible = false;
    for (const g of Object.values(this.foods)) g.visible = false;
    this.strollTimer = 99;
    this.onIdleEvent?.({ type: 'practice', skill: pick });
    return true;
  }

  _endPractice() {
    this.practice = null;
    this.strollTimer = 2 + Math.random() * 2;
  }

  _updatePractice(dt: number, t: number) {
    const pr = this.practice;
    // Dummy grows in and out like the arena does.
    const want = pr ? 1 : 0;
    this.dummyS += (want - this.dummyS) * Math.min(1, dt * 7);
    const sc = Math.max(0.001, easeOutBack(this.dummyS));
    this.dummy.visible = this.dummyS > 0.02;
    this.dummy.scale.setScalar(sc);
    this.dummyHit = Math.max(0, this.dummyHit - dt * 1.8);
    this.dummy.rotation.z = Math.sin(t * 34) * 0.16 * this.dummyHit;
    this.dummy.userData.board.scale.setScalar(1 + this.dummyHit * 0.12);
    if (!pr) return;
    if (this.state !== 'idle' || this.battle.active || this.sleeping) {
      this._endPractice();
      return;
    }
    pr.t += dt;
    this.strollTimer = 99;
    const homeX = -0.55;
    if (pr.phase === 'walk') {
      this.strollTarget = homeX;
      if (Math.abs(this.strollX - homeX) < 0.12 && this.hopY < 0.01) {
        pr.phase = 'aim';
        pr.t = 0;
        this.runePulse = 1;
        this.emitParticles('sparkles', 3);
      } else if (pr.t > 9) {
        this._endPractice();
      }
    } else if (pr.phase === 'aim') {
      this.strollTarget = this.strollX;
      if (pr.t > 0.6) {
        const from = new THREE.Vector3(this.strollX + 0.25, -0.3, 0.14);
        const to = new THREE.Vector3(0.88, -0.1, 0.12);
        const hits = this._castAt(pr.skill, { from, to, groundY: -0.5 });
        this.vfx.schedule(hits[0] ?? 0.3, () => {
          this.dummyHit = 1;
        });
        this._castKick(pr.skill);
        pr.wait = (hits[hits.length - 1] ?? 0.4) + (pr.skill === 'black_hole' ? 0.6 : 0.8);
        pr.phase = 'watch';
        pr.t = 0;
      }
    } else if (pr.phase === 'watch') {
      if (pr.t > pr.wait) {
        pr.casts += 1;
        if (pr.casts < pr.maxCasts) {
          pr.phase = 'aim';
          pr.t = 0;
        } else {
          pr.phase = 'cheer';
          pr.t = 0;
          this._bounce(0.4, 2.8);
          this.emitParticles('sparkles', 6);
        }
      }
    } else if (pr.phase === 'cheer' && pr.t > 1.1) {
      this._endPractice();
    }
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
  castIdleMagic() {
    this._poke();
    if (this.magicShowT >= 0) return; // already mid-cast: don't snap the lift back to 0
    this.magicShowT = 0;
    this.runePulse = 1;
    this.rippleAmp = Math.max(this.rippleAmp, 0.7);
    this.onSkillCast?.('megiddo');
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
  _monsterModel(id: string): THREE.Group {
    if (!this.monsters[id]) {
      const g = buildMonster3D(id);
      g.visible = false;
      this.monster.add(g);
      this.monsters[id] = g;
    }
    return this.monsters[id];
  }

  startBattle({
    mode = 'ask',
    effort = 'medium',
    unlockedSkills = ['water_blade'],
    monster,
    skill
  }: StartBattleOptions = {}) {
    if (!this.battleEnabled) return;
    const pool = skill ? [skill] : this._skillPool(unlockedSkills, mode, effort);
    const firstSkill = pool[Math.floor(Math.random() * pool.length)];

    const id = monster && ROSTER[monster] ? monster : pickMonster({ mode, effort });
    const isBoss = ROSTER[id].tier === 'boss';
    for (const g of Object.values(this.monsters)) g.visible = false;
    this.monsterId = id;
    this._monsterModel(id).visible = true;
    this.battle.isBoss = isBoss;

    this.monsterX = ROSTER[id].x ?? (isBoss ? BOSS_X : MONSTER_X);
    // Stand on the forest floor wherever this monster is placed.
    this.groundY = this.forest ? this._sampleGround(this.monsterX, 0.06) : 0;
    const scale = 1;
    this.monster.scale.setScalar(scale);
    this.monster.position.set(this.monsterX ?? MONSTER_X, 0, 0.06);
    this.monster.visible = true;
    this.battle.baseScale = scale;
    this.battle.hits.length = 0;
    this.battle.recoil = 0;
    this.battle.charged = false;

    // Warp the slime straight onto its spot; arena and monster grow in.
    this.intro = { t: 0 };
    this.introW = { forest: 0, monster: 0 };
    this.strollX = SLIME_BATTLE_X;
    this.prevStrollX = SLIME_BATTLE_X;
    this.strollTarget = SLIME_BATTLE_X;
    this.sizeMul = BATTLE_SLIME_SCALE;
    this.hopY = 0;
    this.hopVel = 0;
    this.runePulse = 1;
    this.warpSparked = false;

    this.battle.active = true;
    this.battle.skill = firstSkill;
    this.battle.pool = pool;
    this.battle.lastSkill = null;
    this.battle.castTimer = 0.5;
    this.battle.hitFlash = 0;
  }

  // Skills the slime can cast, by tier of work.
  _skillPool(unlocked: string[], mode: string, effort: string): string[] {
    const kind = effort === 'high' ? 'high' : mode === 'edit' ? 'edit' : 'default';
    const pool = SKILLS_BY_EFFORT[kind].filter((id) => unlocked.includes(id));
    return pool.length ? pool : ['water_blade'];
  }

  _pickSkill() {
    const pool = this.battle.pool;
    if (!pool || pool.length <= 1) return this.battle.skill;
    let id: string;
    do {
      id = pool[Math.floor(Math.random() * pool.length)];
    } while (id === this.battle.lastSkill);
    return id;
  }

  _spawnSkillFx(skill: string) {
    this.battle.lastSkill = skill;
    const spec = ROSTER[this.monsterId];
    const gy = this.groundY ?? 0;
    const targetX = this.monster.position.x;
    const targetY = gy + Math.max(0.34, (spec?.height ?? 1.2) * 0.45);
    const hits = this._castAt(skill, {
      from: new THREE.Vector3(this.strollX + 0.25, (this.groundSlimeY ?? 0) + 0.2, 0.14),
      to: new THREE.Vector3(targetX - 0.1, targetY, 0.12),
      groundY: gy
    });
    // The hit lands when the projectile arrives, not when it is cast.
    for (const d of hits) this.battle.hits.push(d);
    this.battle.charged = false;
    this._castKick(skill);
  }

  // Slime's recoil and camera nudge when a skill leaves it.
  _castKick(skill: string) {
    this.squashVel += 3.0; // release of the wind-up
    const heavy = HEAVY_CAST_SKILLS.includes(skill);
    this._camKick({ z: 0.35, x: -0.2, shake: heavy ? 0.5 : 0.15 });
    this.inertiaVel.x -= 2.4;
    this.rippleAmp = Math.max(this.rippleAmp, 0.85);
    this.onSkillCast?.(skill);
  }

  // Plays one skill from `from` to `to` (battle or practice) and returns the
  // delays, in seconds, at which each hit lands.
  _castAt(skill: string, { from, to, groundY }: CastTarget): number[] {
    const startX = from.x;
    const targetX = to.x + 0.1;
    const targetY = to.y;
    const gy = groundY;
    const hitAt = (delay: number, fn: () => void) => this.vfx.schedule(delay, fn);
    const HIT_DELAY = SKILL_HIT_DELAY;
    if (skill === 'fireball') {
      this.vfx.fireball(from, to);
      return [0.6];
    }
    if (skill === 'slime_bullet') {
      this.vfx.slimeBullet(from, to);
      return [0.5];
    }
    if (skill === 'black_hole') {
      this.vfx.blackHole(new THREE.Vector3(targetX - 0.15, targetY, 0.25));
      return [0.8, 1.1, 1.4, 1.75];
    }
    if (skill === 'lightning') {
      this.vfx.lightning(to);
      return [0.12, 0.2];
    }
    if (skill === 'ice_shards') {
      this.vfx.iceShards(from, to);
      return [0.4, 0.52, 0.64];
    }
    // The older skills keep their sprite and now land with a shared impact burst.
    const IMPACT: Record<string, ImpactSpec> = {
      water_blade: { color: 0x4fc3ff, color2: 0xe8fbff, power: 0.9, sparks: 20, drops: true },
      steel_thread: { color: 0xbfdcff, color2: 0xffffff, power: 0.8, sparks: 18 },
      megiddo: { color: 0x7fe6ff, color2: 0xffffff, power: 1.6, sparks: 30, ground: true, groundY: gy },
      black_flame: { color: 0x8a4dff, color2: 0xd9c2ff, power: 1.3, sparks: 24, smoke: true }
    };
    if (IMPACT[skill]) {
      hitAt(HIT_DELAY[skill] ?? 0.2, () => this.vfx.impact(to, IMPACT[skill]));
    }
    if (skill === 'megiddo') {
      for (let i = 0; i < 3; i++) {
        const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.7), makeFxMaterial(1, 0x7fe6ff, 0xffffff, i * 2.3));
        beam.position.set(targetX + (i - 1) * 0.14, 1.05, 0.08);
        this.scene.add(beam);
        this.skillFx.push({ mesh: beam, kind: 'megiddo', age: 0, maxAge: 0.42 });
      }
    } else if (skill === 'black_flame') {
      const orb = new THREE.Mesh(
        new THREE.PlaneGeometry(0.62, 0.9),
        makeFlameMaterial(Math.random() * 10, 0x0b0716, 0x8a4dff, { opacity: 1 })
      );
      orb.position.set(targetX, targetY + 0.22, 0.14);
      this.scene.add(orb);
      this.skillFx.push({ mesh: orb, kind: 'flame', age: 0, maxAge: 0.55 });
    } else if (skill === 'steel_thread') {
      const len = Math.max(0.4, targetX - startX);
      const thread = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.12), makeFxMaterial(2, 0xbfdcff, 0xffffff, 0));
      thread.position.set((startX + targetX) / 2, targetY, 0.12);
      this.scene.add(thread);
      this.skillFx.push({ mesh: thread, kind: 'thread', age: 0, maxAge: 0.35 });
    } else {
      const blade = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.8), makeFxMaterial(0, 0x4fc3ff, 0xe8fbff, 0));
      blade.position.set(startX, targetY, 0.12);
      this.scene.add(blade);
      this.skillFx.push({ mesh: blade, kind: 'blade', startX, targetX, age: 0, maxAge: 0.34 });
    }
    return [HIT_DELAY[skill] ?? 0.2];
  }

  finishBattle(won = true, silent = false) {
    if (!this.battle.active) return;
    this.battle.active = false;
    this.battle.hits.length = 0;
    this.battle.recoil = 0;
    this.monster.visible = false;
    this.monster.rotation.z = 0;
    if (won && !silent) {
      for (let i = 0; i < 6; i++) {
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.055, 10, 10),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x9fe3ff : 0xffe49e, transparent: true, opacity: 0.95 })
        );
        orb.position.set(0.88 + (Math.random() - 0.5) * 0.25, 0.3 + Math.random() * 0.25, 0.1);
        this.scene.add(orb);
        this.battle.orbs.push({ mesh: orb, age: 0, maxAge: 0.55 + i * 0.06, sx: orb.position.x, sy: orb.position.y });
      }
      this._bounce(0.32, 2.2);
      this._camKick({ z: -1.0, y: -0.1 });
    }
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
  eat(particle = 'file') {
    this._poke();
    this.eatT = 0;
    this.eatGulped = false;
    this.rippleAmp = Math.max(this.rippleAmp, 0.75);
    if (particle) this.emitParticles(particle, particle === 'file' ? 1 : 3);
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

  _startFidget(forced?: string) {
    const pool = ['stretch', 'bubbles', 'magic', 'wiggle', 'peek', 'hop2', 'sneeze'];
    if (this.cursorStill > 2.5) pool.push('look', 'look');
    if (this.idleFor > 20) pool.push('yawn', 'yawn');
    if (this.meadowEnabled && !this.battle.active && this.idleSkills.length) pool.push('practice', 'practice');
    let type = forced || pool[Math.floor(Math.random() * pool.length)];
    if (!forced && this.forcePractice && pool.includes('practice')) type = 'practice';
    if (type === 'practice') {
      this.forcePractice = false;
      if (!this._startPractice()) type = 'wiggle';
      else return;
    }
    if (type === 'magic') {
      this.castIdleMagic();
      return;
    }
    const dur = FIDGET_DURATIONS[type] ?? 1.5;
    this.fidget = { type, age: 0, dur, flag: false, flag2: false };
    if (type === 'bubbles') this.emitParticles('bubbles', 3);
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

  emitParticles(type = 'sparkles', count = 6) {
    if (!type || type === 'none') return;

    if (type === 'runes') {
      this.runePulse = 1;
      return;
    }

    const sprite = this.sprites[type];
    if (!sprite) return;
    if (this.particles.length > 48) return;

    const isSign = type === 'exclaim' || type === 'question';

    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({ map: sprite.tex, transparent: true, depthTest: false });
      const s = new THREE.Sprite(mat);

      let size = 0.034 * sprite.pixels;
      let x;
      let y;
      let vx;
      let vy;
      let maxAge;
      let gravity;

      if (type === 'zzz') {
        size = 0.04 * sprite.pixels * (0.8 + Math.random() * 0.4);
        x = 0.42 + Math.random() * 0.12;
        y = 0.85;
        vx = 0.16;
        vy = 0.2;
        maxAge = 2.4;
        gravity = 0;
      } else if (type === 'file') {
        // A file flying into the mouth.
        size = 0.05 * sprite.pixels;
        x = 1.1;
        y = 1.05;
        vx = -2.4;
        vy = -1.55;
        maxAge = 0.46;
        gravity = 0;
      } else if (isSign) {
        size = 0.05 * sprite.pixels;
        x = (Math.random() - 0.5) * 0.2;
        y = 1.15;
        vx = 0;
        vy = 0.25;
        maxAge = 1.5;
        gravity = 0;
      } else {
        const ang = Math.PI * (0.12 + Math.random() * 0.76);
        const r = 0.7 + Math.random() * 0.5;
        x = Math.cos(ang) * r;
        y = 0.1 + Math.sin(ang) * r * 0.75;
        vx = Math.cos(ang) * (0.15 + Math.random() * 0.3);
        vy = 0.25 + Math.random() * 0.45;
        maxAge = 0.9 + Math.random() * 0.7;
        gravity = type === 'bubbles' ? 0.05 : -0.18;
        size *= 0.8 + Math.random() * 0.5;
      }

      s.position.set(x + this.strollX, y, 0.8);
      s.scale.set(size * sprite.aspect, size, 1);
      s.renderOrder = 6;
      this.scene.add(s);
      this.particles.push({
        sprite: s,
        vx,
        vy,
        gravity,
        age: 0,
        maxAge,
        baseW: size * sprite.aspect,
        baseH: size,
        sign: isSign
      });
    }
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
  _camKick({ z = 0, x = 0, y = 0, roll = 0, shake = 0 }: CamKickDelta = {}) {
    const k = this.camKickState;
    k.z += z;
    k.x += x;
    k.y += y;
    k.roll += roll;
    k.shake = Math.min(1.2, k.shake + shake);
  }

  _updateCamera(dt: number, t: number) {
    const k = this.camKickState;
    const T = this.camTarget;
    const shot = computeCameraShot(
      {
        strollX: this.strollX,
        effort: this.effort,
        state: this.state,
        sleeping: this.sleeping,
        isSpeaking: this.isSpeaking,
        eatT: this.eatT,
        magicShowT: this.magicShowT,
        battle: this.battle,
        monsterVisible: this.monster.visible,
        monsterX: this.monsterX,
        skillFxCount: this.skillFx.length
      },
      t
    );
    const { rate, jitter } = shot;
    T.px = shot.px;
    T.py = shot.py;
    T.pz = shot.pz;
    T.lx = shot.lx;
    T.ly = shot.ly;
    T.roll = shot.roll;
    T.fov = shot.fov;
    const a = 1 - Math.exp(-rate * dt);
    const c = this.camCur;
    c.px += (T.px - c.px) * a;
    c.py += (T.py - c.py) * a;
    c.pz += (T.pz - c.pz) * a;
    c.lx += (T.lx - c.lx) * a;
    c.ly += (T.ly - c.ly) * a;
    c.roll += (T.roll - c.roll) * a;
    c.fov += (T.fov - c.fov) * a;

    // Kicks decay quickly; shake is a sum of incommensurate sines (handheld feel).
    const decay = Math.exp(-6.5 * dt);
    k.z *= decay;
    k.x *= decay;
    k.y *= decay;
    k.roll *= decay;
    k.shake *= Math.exp(-4.2 * dt);
    const sh = Math.max(k.shake, jitter);
    const shx = (Math.sin(t * 43) + Math.sin(t * 27.3 + 1.7)) * 0.5 * 0.05 * sh;
    const shy = (Math.sin(t * 37 + 0.6) + Math.sin(t * 21.1)) * 0.5 * 0.05 * sh;

    this.camera.position.set(c.px + k.x + shx, c.py + k.y + shy, c.pz + k.z);
    this.camera.lookAt(c.lx, c.ly, 0);
    this.camera.rotateZ(c.roll + k.roll + shx * 0.1);
    if (Math.abs(this.camera.fov - c.fov) > 0.01) {
      this.camera.fov = c.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  _updateParticles(dt: number) {
    // Particles -------------------------------------------------------------------
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const q = this.particles[i];
      q.age += dt;
      if (q.age >= q.maxAge) {
        this.scene.remove(q.sprite);
        q.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      q.vy += q.gravity * dt;
      q.sprite.position.x += q.vx * dt;
      q.sprite.position.y += q.vy * dt;

      const life = 1 - q.age / q.maxAge;
      let alpha = Math.min(1, life * 2.2);
      if (q.sign) alpha = Math.min(1, q.age * 8, life * 2.5);
      // Fade out before reaching the edge of the canvas.
      const ex = Math.max(0, 1 - Math.max(0, Math.abs(q.sprite.position.x) - 1.1) / 0.4);
      const ey = Math.max(0, 1 - Math.max(0, q.sprite.position.y - 1.15) / 0.4);
      q.sprite.material.opacity = alpha * ex * ey;
      const pop = q.sign ? Math.min(1, q.age * 6) : 0.7 + life * 0.3;
      q.sprite.scale.set(q.baseW * pop, q.baseH * pop, 1);
    }
  }

  _updateMeadow(dt: number, t: number) {
    // Meadow sway, grass-eating tufts, Hipokute herb & idle strolling --------
    if (this.meadow) {
      this.meadow.visible = this.meadowEnabled;
      if (this.meadowEnabled) {
        if (this.meadowBackdrop) {
          this.meadowBackdrop.rotation.z = Math.sin(t * 1.3) * 0.015;
        }
        // Regrow any nibbled grass tufts smoothly
        for (const tuft of this.edibleTufts || []) {
          if (tuft.userData.regrow < 1) {
            tuft.userData.regrow = Math.min(1, tuft.userData.regrow + dt * 0.12);
          }
          const s = 0.22 + tuft.userData.regrow * 0.78;
          tuft.scale.set(1, s, 1);
          tuft.position.y = 0.22 * s;
          tuft.rotation.z = Math.sin(t * 2.0 + tuft.userData.phase) * 0.06;
        }
        if (this.state === 'idle' && !this.sleeping && !this.battle.active) {
          this.herbTimer -= dt;
          if (!this.herbVisible && !this.practice && this.herbTimer <= 0) {
            const r = Math.random();
            this._spawnFood(this.pendingFood || (r < 0.5 ? 'herb' : r < 0.78 ? 'berry' : 'mushroom'));
          }
          if (this.herbVisible) {
            this.herb.scale.setScalar((this.herb.userData.base ?? 1) * (1 + Math.sin(t * 4) * 0.07));
            if (this.foodKind === 'crystal') {
              this.herb.position.y = 0.1 + Math.sin(t * 3) * 0.05;
              if (this.herb.userData.spin) this.herb.userData.spin.rotation.y = t * 2.2;
            } else {
              this.herb.position.y = 0.02;
            }
          }
          this.strollTimer -= dt;
          if (!this.herbVisible && !this.practice && this.strollTimer <= 0) {
            // 55% chance to ooze over and munch a fresh grass tuft, 45% free stroll
            const readyTufts = (this.edibleTufts || []).filter((tf) => tf.userData.regrow > 0.92);
            if (readyTufts.length && Math.random() < 0.55) {
              this.grazingTuft = readyTufts[Math.floor(Math.random() * readyTufts.length)];
              this.strollTarget = THREE.MathUtils.clamp(this.grazingTuft.userData.x * 0.65, -0.76, 0.76);
            } else {
              this.grazingTuft = null;
              this.strollTarget = (Math.random() - 0.5) * 1.25;
            }
            this.strollTimer = 3.8 + Math.random() * 4.2;
          }
          const dx = this.strollTarget - this.strollX;
          const wantsHop = Math.abs(dx) > 0.04 && this.magicShowT < 0;
          this.hopCooldown = Math.max(0, this.hopCooldown - dt);
          this.crawlAmt = Math.max(0, this.crawlAmt - dt * 6);
          if (this.hopWindup > 0) {
            this.hopWindup -= dt;
            if (this.hopWindup <= 0) {
              this.hopWindup = 0;
              if (wantsHop) {
                // Release the crouch: stretch upward and launch.
                this.hopVel = 2.1;
                this.squashVel += 3.4;
                this.rippleAmp = Math.max(this.rippleAmp, 0.45);
                this.hopCooldown = 0.36;
              }
            }
          }
          if (wantsHop) {
            // Crisp elastic slime hopping (moves along X while airborne!)
            this.crawlDir = Math.sign(dx);
            if (this.hopY === 0 && this.hopVel === 0 && this.hopCooldown <= 0 && this.hopWindup <= 0) {
              this.hopWindup = 0.14; // crouch first, then jump
              this.rippleAmp = Math.max(this.rippleAmp, 0.3);
            }
            if (this.hopY > 0.01) {
              this.strollX += this.crawlDir * Math.min(Math.abs(dx), dt * 0.95);
            }
          } else {
            if (this.magicShowT >= 0) {
              // Hovering mid-spell: no snacking.
            } else if (this.herbVisible && Math.abs(this.strollX - this.herbX * 0.68) < 0.1) {
              const eaten = this.foodKind;
              this.herbVisible = false;
              this.herb.visible = false;
              this.herbTimer = 28 + Math.random() * 18;
              this._eatFood(eaten);
            } else if (this.grazingTuft && this.grazingTuft.userData.regrow > 0.9) {
              this.grazingTuft.userData.regrow = 0.05;
              this.grazingTuft = null;
              this.eat('grass');
            }
          }
        } else {
          this.grazingTuft = null;
          const goalX = this.battle.active ? SLIME_BATTLE_X : 0;
          const dx = goalX - this.strollX;
          if (Math.abs(dx) > 0.03) {
            this.crawlDir = Math.sign(dx);
            this.crawlPhase += dt * 9.0;
            this.crawlAmt += (0.85 - this.crawlAmt) * Math.min(1, dt * 8);
          } else {
            this.crawlAmt = Math.max(0, this.crawlAmt - dt * 6);
          }
          this.strollX += dx * Math.min(1, dt * 5);
        }
      } else {
        const goalX = this.battle.active ? SLIME_BATTLE_X : 0;
        this.crawlAmt = Math.max(0, this.crawlAmt - dt * 6);
        this.strollX += (goalX - this.strollX) * Math.min(1, dt * 5);
      }
    }
  }

  _updateBattle(dt: number, t: number) {
    if (this.forest) {
      this.forest.visible = this.battle.active && this.monster.visible;
      this.forest.scale.setScalar(Math.max(0.001, this.introW.forest));
    }
    // 3D RPG Battle animation (Swee minion / animated Dragon boss + hit recoil)
    if (this.battle.active && this.monster.visible) {
      // The .glb models arrive asynchronously, so their joints are read each frame.
      const bounce = this.battle.recoil;
      // They stay put, facing the slime; a skill hit makes them flinch back and shake.
      const gY = this.groundY ?? 0;
      const active = this.monsters[this.monsterId];
      this.monster.position.y = gY;
      this.monster.rotation.z = -bounce * 0.22; // lean away from the slime (+x)
      const u = active?.userData || {};
      if (u.mixer) {
        u.mixer.timeScale = 0.4 + bounce * 1.6; // calm breathing, thrashes when hurt
        u.mixer.update(dt);
      } else if (u.body) {
        const breathe = Math.sin(t * 2.2) * 0.02;
        u.body.scale.set(1 + breathe + bounce * 0.1, 1 - breathe - bounce * 0.16, 1 + breathe + bounce * 0.1);
        u.body.rotation.z = Math.sin(t * 40) * 0.08 * bounce;
      }
      for (let i = this.battle.hits.length - 1; i >= 0; i--) {
        this.battle.hits[i] -= dt;
        if (this.battle.hits[i] <= 0) {
          this.battle.hits.splice(i, 1);
          this.battle.hitFlash = 0.25;
          this.battle.recoil = 1;
          this._camKick({ z: -0.55, x: 0.35, shake: 0.7 });
        }
      }
      this.battle.castTimer -= dt;
      if (this.battle.castTimer <= 0) {
        const sk = this._pickSkill();
        this._spawnSkillFx(sk);
        const slow = sk === 'black_hole' ? 1.6 : sk === 'ice_shards' || sk === 'lightning' ? 0.5 : 0;
        this.battle.castTimer = (this.effort === 'high' ? 1.15 : 1.75) + slow;
      }
      const mats = active?.userData?.materials || [];
      // Knock-back + squash on impact, then it settles back.
      const rc = this.battle.recoil;
      this.battle.recoil = Math.max(0, rc - dt * 3.2);
      const bs = this.battle.baseScale;
      const mi = Math.max(0.001, this.introW.monster);
      this.monster.scale.set(bs * mi * (1 + rc * 0.05), bs * mi * (1 - rc * 0.08), bs * mi * (1 + rc * 0.05));
      if (this.battle.hitFlash > 0) {
        this.battle.hitFlash = Math.max(0, this.battle.hitFlash - dt);
        this.monster.position.x =
          (this.monsterX ?? MONSTER_X) + rc * 0.1 + Math.sin(this.battle.hitFlash * 55) * 0.05 * rc;
        const flashOn = this.battle.hitFlash > 0.12;
        for (const m of mats) m.emissive?.setHex(flashOn ? 0x662222 : 0x000000);
      } else {
        this.monster.position.x = (this.monsterX ?? MONSTER_X) + rc * 0.1;
        for (const m of mats) m.emissive?.setHex(0x000000);
      }
    }
  }

  _updateSkillFx(dt: number) {
    for (let i = this.skillFx.length - 1; i >= 0; i--) {
      const fx = this.skillFx[i];
      fx.age += dt;
      // Skills burst out of the gel, so they must draw over the slime body.
      fx.mesh.renderOrder = 5;
      const p = fx.age / fx.maxAge;
      if (p >= 1) {
        this.scene.remove(fx.mesh);
        fx.mesh.geometry.dispose();
        fx.mesh.material.dispose();
        this.skillFx.splice(i, 1);
        continue;
      }
      if (fx.kind === 'blade') {
        const e = Math.pow(p, 1.5); // accelerates toward the target
        const { startX = 0, targetX = 0 } = fx;
        fx.mesh.position.x = startX + (targetX - startX) * e;
        // Crescent stays edge-on to the flight path and stretches with speed.
        fx.mesh.scale.set(0.8 + e * 0.5, 1, 1);
        setFxOpacity(fx.mesh, 1 - p * 0.4);
      } else if (fx.kind === 'megiddo') {
        const w = 1 + Math.sin(p * Math.PI) * 0.7;
        fx.mesh.scale.set(w, 1, 1);
        setFxOpacity(fx.mesh, (1 - p) * (p < 0.1 ? p * 10 : 1));
      } else if (fx.kind === 'flame') {
        fx.mesh.scale.setScalar(1 + p * 0.9);
        setFxOpacity(fx.mesh, 1 - p * p);
      } else {
        setFxOpacity(fx.mesh, 1 - p);
      }
      if (fx.mesh.material.uniforms) fx.mesh.material.uniforms.uTime.value = fx.age;
    }
  }

  _updateBattleOrbs(dt: number) {
    for (let i = this.battle.orbs.length - 1; i >= 0; i--) {
      const o = this.battle.orbs[i];
      o.age += dt;
      const p = Math.min(1, o.age / o.maxAge);
      if (p >= 1) {
        this.scene.remove(o.mesh);
        o.mesh.geometry.dispose();
        o.mesh.material.dispose();
        this.battle.orbs.splice(i, 1);
        continue;
      }
      const ease = p * p;
      o.mesh.position.x = o.sx + (this.strollX - o.sx) * ease;
      o.mesh.position.y = o.sy + (0.28 - o.sy) * ease + Math.sin(p * Math.PI) * 0.25;
      o.mesh.scale.setScalar(1 - p * 0.6);
    }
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
