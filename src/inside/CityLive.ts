// Living 3D city & real-time RTS battle simulation: drives the player's villager or soldier while
// synchronizing nearby friendly/enemy armies, mounts, siege engines, falling corpses,
// live ballistic projectiles, explosions/smoke/burning buildings, and Turkish street life.
import type { DirectFpsActionResult, IGameEngine } from '../core/contracts';
import type { BuildingEntity, ProjectileEntity, UnitEntity, UnitTypeId, VisualEffectEvent } from '../core/types';
import { UNITS } from '../sim/GameData';
import { METRES_PER_TILE } from '../town/Town';
import { Actor, type Bubble } from './Live';
import { pick, workerPerson } from './Folk';
import { rgb, type Wardrobe } from './People';
import type { Stage } from './Stage';
import { B } from './Skeleton';
import { CHATS } from './Talk';
import { clamp, dice, I3, lerp, turn, type V3 } from './math';
import {
  CityTraffic,
  buildingCityAnchor,
  cityGroundZ,
  cityToTile,
  fillOutdoorProbe,
  findCityDoors,
  tileToCity,
  type CityDoor,
  type TownOrigin,
} from './cityMath';
import {
  buildCombatPerson,
  getUnitVisualSpec,
  playerColorHex,
  playerColorNum,
  projectilePose3D,
  type UnitVisualSpec,
} from './combatProfiles';
import {
  HAND_REST_L,
  HAND_REST_L_UP,
  HAND_REST_R,
  childTransform,
  makeCombatTransform,
  type CombatMeshId,
} from './CombatRenderer';
import type { TownAtmosphere, TownStage } from './TownStage';

/** Returns true if an RTS unit can be directly controlled in 3D FPS/TPS city mode (friendly human/mounted villager or soldier). */
export function isControllableFriendlyUnit(u: UnitEntity, humanPlayerId: number): boolean {
  if (u.ownerId !== humanPlayerId || u.hp <= 0 || u.garrisonedInId !== null || u.npc || u.type === 'civilian') {
    return false;
  }
  const spec = getUnitVisualSpec(u.type);
  return spec.kind === 'human' || spec.kind === 'mounted';
}

/** Returns true if an RTS unit is a directly controllable friendly combat soldier (non-villager). */
export function isFriendlySoldierUnit(u: UnitEntity, humanPlayerId: number): boolean {
  return isControllableFriendlyUnit(u, humanPlayerId) && u.type !== 'villager';
}

const STREET_CHATS: ReadonlyArray<readonly [string, string]> = [
  ['Selamünaleyküm, kolay gelsin!', 'Aleykümselam, sağ olasın usta.'],
  ['Hayırlı işler, nasıl gidiyor?', 'Çok şükür, koşturuyoruz işte.'],
  ['Hava da tam gezmelik bugün.', 'Aynen, meydan cıvıl cıvıl.'],
  ['Pazara uğradın mı?', 'Birazdan geçeceğim, taze domates gelmiş.'],
  ['Kahvede bir çay içelim mi sonra?', 'Olur vallahi, işim bitince gelirim.'],
  ['İyi günler komşu!', 'İyi günler, selamlar!'],
  ['Akşama halı saha var mı?', 'Saat sekizde toplanıyoruz, sen de gel!'],
  ['Fırından sıcak ekmek çıktı mı?', 'Yeni çıkmış, kokusu caddeye kadar geliyor.'],
];

const MAX_3D_HUMANS = 52;
const MAX_3D_SIEGE = 14;
const COMBAT_CULL_DIST = 118;
const CIVILIAN_CULL_DIST = 72;
const PROJ_CULL_DIST = 175;
const MAX_PARTICLES = 240;

interface SyncedUnit {
  unitId: number;
  ownerId: number;
  actor: Actor;
  spec: UnitVisualSpec;
  teamColor: V3;
  teamHex: string;
  isHostile: boolean;
  isFriendlyVillager: boolean;
  isFriendlyControllable: boolean;
  isCombat: boolean;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  lastHp: number;
  hitFlash: number;
  flinchUntil: number;
  lastAttackCount: number;
  attackAge: number;
  reloadDur: number;
  stridePhase: number;
  lastSeenX: number;
  lastSeenY: number;
  lastSeenZ: number;
  lastSeenYaw: number;
}

interface SyncedSiege {
  unitId: number;
  ownerId: number;
  spec: UnitVisualSpec;
  teamColor: V3;
  teamHex: string;
  isHostile: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  lastHp: number;
  hitFlash: number;
  lastAttackCount: number;
  attackAge: number;
}

interface CorpseRecord {
  actor: Actor;
  bornAt: number;
  ttl: number;
}

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size0: number;
  size1: number;
  color: V3;
  alpha: number;
  additive: boolean;
  gravity: number;
}

export interface CombatOverheadTag {
  id: number;
  x: number;
  y: number;
  z: number;
  name: string;
  hp: number;
  maxHp: number;
  isHostile: boolean;
  teamHex: string;
  attacking: boolean;
}

/** Returns the Turkish neighborhood name for the current (mx, my) position in the town. */
export function districtName(mx: number, my: number): string {
  if (mx >= 93 && mx <= 113 && my >= 13 && my <= 31) return 'Dere Köprüsü';
  if (mx >= 92) return 'Dere Kenarı';
  if (mx >= -39 && mx <= 27 && my >= -35 && my <= 16) return 'Cumhuriyet Meydanı';
  if (mx >= -40 && mx <= 25 && my >= -78 && my <= -43) return 'İlkokul ve Halı Saha';
  if (my <= -84) return 'Tren İstasyonu';
  if (mx >= 38 && mx <= 80 && my >= 31 && my <= 68) return 'Pazar Yeri';
  if (mx >= 6 && mx <= 26 && my >= 42 && my <= 56) return 'Çay Bahçesi';
  if (mx >= -30 && mx <= 6 && my >= 36 && my <= 67) return 'Cami Avlusu';
  if (mx >= -86 && mx <= -45 && my >= 28 && my <= 70) return 'Eski Mahalle';
  if (my >= 15 && my <= 29) return 'Atatürk Caddesi';
  if (mx >= 26 && mx <= 38) return 'İstasyon Caddesi';
  if (my >= 72) return 'Bahçeli Evler';
  if (mx >= 38 && mx <= 80 && my >= -35 && my <= 15) return 'Çarşı';
  if (mx <= -46 && mx >= -35 && my <= 15) return 'Batı Mahallesi';
  return 'Anadolu İlçesi';
}

function projMeshFor(type: ProjectileEntity['type']): CombatMeshId {
  switch (type) {
    case 'fire_arrow':
      return 'fire_arrow';
    case 'bolt':
      return 'bolt';
    case 'javelin':
      return 'proj_javelin';
    case 'boulder':
    case 'trebuchet_rock':
      return 'boulder';
    case 'cannonball':
      return 'cannonball';
    case 'bullet':
    case 'musket_ball':
      return 'bullet';
    case 'scimitar':
      return 'proj_scimitar';
    default:
      return 'arrow';
  }
}

export interface NearbyCityPerson {
  unitId: number;
  actor: Actor;
  isFriendlyVillager: boolean;
  isFriendlyControllable: boolean;
  isHostile: boolean;
  displayName: string;
}

export class CityLive {
  me: Actor;
  readonly npcs = new Map<number, SyncedUnit>();
  readonly sieges = new Map<number, SyncedSiege>();
  readonly corpses: CorpseRecord[] = [];
  readonly bubbles: Bubble[] = [];
  readonly traffic = new CityTraffic();
  readonly overheadTags: CombatOverheadTag[] = [];
  doors: CityDoor[] = [];

  /** Current player role: 'villager' or direct FPS combat 'soldier'. */
  controlRole: 'villager' | 'soldier' = 'villager';
  unitId: number | null;
  now = 0;

  // Controlled unit visual & combat specs
  meSpec: UnitVisualSpec = getUnitVisualSpec('villager');
  meUnitType: UnitTypeId = 'villager';
  meTeamColor: V3 = [0.85, 0.25, 0.22];
  meTeamHex = '#ef4444';
  meIsRanged = false;
  meIsMonk = false;
  meAttackStat = 3;
  meWeaponRangeM = 3.0;
  meCooldown = 0;
  meReloadDur = 1.0;
  meAttackAge = 9;
  meKills = 0;
  meMoveSpeed = 0;
  recoil = 0;
  hitMarker = 0;
  hitMarkerKill = false;

  // Player survival & combat HUD state
  myHp = 40;
  myMaxHp = 40;
  myDead = false;
  myDeathAt = -1;
  myHitVignette = 0;
  myHitWorldYaw = 0;
  cameraShake = 0;
  nearbyHostileCount = 0;
  lastCallHelpAt = -10;

  private readonly particles: Particle[] = [];
  private readonly later: Array<{ at: number; f: () => void }> = [];
  private readonly trackedMyProj = new Map<number, { x: number; y: number }>();
  private doorRefreshAt = -1;
  private lastBldgCount = -1;
  private lastEffectTick = -1;
  private buildingSmokeAccum = 0;
  private moving = false;
  private mySwingUntil = -1;
  private prevMyHp = 40;
  private meStridePhase = 0;

  constructor(
    private readonly townStage: TownStage,
    private readonly stage: Stage,
    private readonly wardrobe: Wardrobe,
    readonly engine: IGameEngine,
    readonly origin: TownOrigin,
    startX: number,
    startY: number,
    startYaw: number,
    unitId: number | null,
  ) {
    this.unitId = null;
    const who = workerPerson(unitId ?? 1001);
    this.me = new Actor(who, wardrobe, false);
    this.me.own = true;
    const [wx, wy] = townStage.collider.findWalkableNear(startX, startY, engine, origin);
    this.me.x = wx;
    this.me.y = wy;
    this.me.z = cityGroundZ(wx, wy, townStage.header.stream);
    this.me.yaw = startYaw;
    this.me.set('idle');
    this.me.snap();
    this.lastEffectTick = engine.tick;

    if (unitId !== null) {
      this.bindUnit(unitId, false);
    }
    this.refreshDoors();
  }

  get isSoldier(): boolean {
    return this.controlRole === 'soldier';
  }

  get isMounted(): boolean {
    return this.meSpec.kind === 'mounted';
  }

  get meEyeHeight(): number {
    if (this.meSpec.kind === 'mounted') {
      return this.meSpec.mount === 'camel' ? 2.42 : 2.24;
    }
    return this.me.height;
  }

  /** Releases direct engine AI pause for the currently controlled unit (called on exit/close/switch). */
  releaseControl(): void {
    if (this.unitId !== null && this.engine.directControlUnitId === this.unitId) {
      this.engine.directControlUnitId = null;
    }
    this.trackedMyProj.clear();
  }

  private unitActor(u: UnitEntity, spec: UnitVisualSpec): Actor {
    const actor = new Actor(buildCombatPerson(u, this.engine.players[u.ownerId]), this.wardrobe, false);
    switch (spec.attackMotion) {
      case 'rifleFire': case 'mgFire': case 'crossbowAim': actor.carry = 'longarm'; break;
      case 'staffCast': case 'thrust': actor.carry = 'pole'; break;
      case 'bowDraw': actor.carry = 'bow'; break;
      case 'slash': actor.carry = 'blade'; break;
      case 'javelinThrow': actor.carry = 'javelin'; break;
    }
    return actor;
  }

  /** Binds direct FPS/TPS control to ANY living friendly villager or soldier (human or mounted). */
  bindUnit(id: number | null, snapToUnit = false): void {
    this.releaseControl();
    this.unitId = null;
    this.myDead = false;
    this.myDeathAt = -1;
    this.mySwingUntil = -1;
    this.meAttackAge = 9;
    this.recoil = 0;
    this.hitMarker = 0;
    this.hitMarkerKill = false;

    if (id === null) {
      this.controlRole = 'villager';
      this.meSpec = getUnitVisualSpec('villager');
      this.meUnitType = 'villager';
      this.meIsRanged = false;
      this.meIsMonk = false;
      this.meAttackStat = 3;
      this.meWeaponRangeM = 3.0;
      this.meCooldown = 0;
      this.meReloadDur = 1.0;
      this.meKills = 0;
      return;
    }

    const u = this.engine.units.get(id);
    if (!u || !isControllableFriendlyUnit(u, this.engine.humanPlayerId)) {
      return;
    }

    this.unitId = id;
    this.engine.directControlUnitId = id;
    this.equipControlledUnit(u, snapToUnit);
    this.npcs.delete(id);

    // Release any prior RTS movement/combat order so the player drives this unit directly
    u.order = { type: 'idle' };
    u.path = [];
    u.pathIndex = 0;
    u.visit = undefined;
  }

  private equipControlledUnit(u: UnitEntity, snapToUnit: boolean): void {
    const owner = this.engine.players[u.ownerId];
    const spec = getUnitVisualSpec(u.type, owner?.civ);
    const resolved = this.engine.getResolvedUnitStats(u.ownerId, u.type);
    const def = UNITS[u.type];
    this.controlRole = u.type === 'villager' ? 'villager' : 'soldier';
    this.meSpec = spec;
    this.meUnitType = u.type;
    this.meTeamColor = rgb(playerColorNum(owner, u.ownerId));
    this.meTeamHex = playerColorHex(owner, u.ownerId);
    this.meIsRanged = Boolean(def.projectileType && def.projectileType !== 'none');
    this.meIsMonk = u.type === 'monk';
    this.meAttackStat = resolved.attack;
    this.meWeaponRangeM = Math.max(2.6, resolved.range * METRES_PER_TILE);
    this.meReloadDur = Math.max(0.18, resolved.reloadTime);
    this.meCooldown = u.attackCooldown;
    this.meKills = u.kills ?? 0;
    this.myHp = u.hp;
    this.myMaxHp = u.maxHp;
    this.prevMyHp = u.hp;

    // Rebuild the 3D Actor with this exact soldier/villager's uniform & appearance
    const prevX = this.me.x;
    const prevY = this.me.y;
    const prevYaw = this.me.yaw;
    const actor = this.unitActor(u, spec);
    actor.own = true;

    if (snapToUnit && u.garrisonedInId === null) {
      const [mx, my] = tileToCity(u.x, u.y, this.origin);
      const [wx, wy] = this.townStage.collider.findWalkableNear(mx, my, this.engine, this.origin);
      actor.x = wx;
      actor.y = wy;
      actor.yaw = Number.isFinite(u.facing) ? u.facing : prevYaw;
    } else {
      actor.x = prevX;
      actor.y = prevY;
      actor.yaw = prevYaw;
    }
    actor.z = cityGroundZ(actor.x, actor.y, this.townStage.header.stream);
    if (spec.kind === 'mounted') {
      const mountZ = spec.mount === 'camel' ? 1.72 : 1.48;
      actor.set('rideIdle', { speed: 0, mountZ }, 0.08);
    } else {
      actor.set('idle', {}, 0.08);
    }
    actor.snap();
    this.me = actor;
  }

  /** Cycles direct FPS control to the next alive friendly soldier (Tab) — or villager if no soldiers exist. */
  cycleFriendlyUnit(preferSoldier = true): boolean {
    const humanId = this.engine.humanPlayerId;
    const soldiers: UnitEntity[] = [];
    const villagers: UnitEntity[] = [];
    for (const u of this.engine.units.values()) {
      if (!isControllableFriendlyUnit(u, humanId) || u.visit?.inside) continue;
      if (u.type === 'villager') villagers.push(u);
      else soldiers.push(u);
    }
    const pool = preferSoldier && soldiers.length > 0 ? soldiers : soldiers.length > 0 ? soldiers : villagers;
    if (pool.length === 0) return false;
    if (pool.length === 1 && pool[0].id === this.unitId) return false;

    // If currently a villager jumping into military, pick the nearest soldier; otherwise cycle deterministically by ID
    let next: UnitEntity;
    if (!this.isSoldier && preferSoldier && soldiers.length > 0) {
      const [curTx, curTy] = this.workerTile();
      next = soldiers.reduce((a, b) =>
        Math.hypot(a.x - curTx, a.y - curTy) <= Math.hypot(b.x - curTx, b.y - curTy) ? a : b,
      );
    } else {
      pool.sort((a, b) => a.id - b.id);
      const curIdx = pool.findIndex((u) => u.id === this.unitId);
      next = pool[(curIdx + 1) % pool.length];
    }

    this.bindUnit(next.id, true);
    this.say(this.me, this.isSoldier ? `${this.meSpec.displayName} hazır!` : 'Buradayım!', this.now, 1.8);
    return true;
  }

  /** Finds and switches control to the nearest surviving friendly unit (preferring soldiers when previously a soldier). */
  switchToNearestAliveFriendly(preferSoldier = this.isSoldier): boolean {
    const [curTx, curTy] = this.workerTile();
    const humanId = this.engine.humanPlayerId;
    let bestPreferred: UnitEntity | null = null;
    let bestPrefD = Infinity;
    let bestAny: UnitEntity | null = null;
    let bestAnyD = Infinity;

    for (const u of this.engine.units.values()) {
      if (!isControllableFriendlyUnit(u, humanId) || u.visit?.inside || u.id === this.unitId) continue;
      const d = Math.hypot(u.x - curTx, u.y - curTy);
      const isSol = u.type !== 'villager';
      if (isSol === preferSoldier && d < bestPrefD) {
        bestPrefD = d;
        bestPreferred = u;
      }
      if (d < bestAnyD) {
        bestAnyD = d;
        bestAny = u;
      }
    }
    const pickU = bestPreferred ?? bestAny;
    if (!pickU) return false;
    this.bindUnit(pickU.id, true);
    this.say(this.me, this.isSoldier ? 'Komuta bende!' : 'Buradayım!', this.now, 1.8);
    return true;
  }

  /** Backward-compatible helper for switching to the nearest surviving friendly villager. */
  switchToNearestAliveVillager(): boolean {
    return this.switchToNearestAliveFriendly(false);
  }

  /** Executes a direct player-aimed ranged shot, melee strike, or monk heal in the live RTS simulation. */
  fireDirect(
    aimCityX: number,
    aimCityY: number,
    aimCityZ: number,
    targetId: number | null,
    targetKind: 'unit' | 'building' | 'ground',
    aimYaw: number,
  ): DirectFpsActionResult {
    const noRes: DirectFpsActionResult = {
      fired: false,
      kind: 'none',
      hit: false,
      killed: false,
      damage: 0,
      cooldown: this.meCooldown,
      targetId: null,
    };
    if (this.myDead || this.unitId === null) return noRes;

    const [aimTileX, aimTileY] = cityToTile(aimCityX, aimCityY, this.origin);
    const res = this.engine.performDirectFpsAttack(this.unitId, aimTileX, aimTileY, targetId, targetKind);
    if (!res.fired) {
      this.meCooldown = res.cooldown;
      return res;
    }

    this.me.yaw = aimYaw;
    this.meAttackAge = 0;
    this.meReloadDur = Math.max(0.18, res.cooldown);
    this.meCooldown = res.cooldown;
    if (!this.isSoldier) {
      this.mySwingUntil = this.now + 0.68;
    }

    const spec = this.meSpec;
    this.recoil = spec.weaponR === 'mg' ? 0.62 : this.meIsRanged ? 1.0 : 0.88;
    this.cameraShake = Math.max(
      this.cameraShake,
      spec.weaponR === 'hand_cannon'
        ? 0.26
        : spec.weaponR === 'rifle' || spec.weaponR === 'mg'
          ? 0.12
          : res.hit
            ? 0.1
            : 0.05,
    );

    // Immediate world-space muzzle flash / melee sparks
    const fwdX = Math.cos(aimYaw);
    const fwdY = Math.sin(aimYaw);
    const muzZ = this.me.z + (spec.kind === 'mounted' ? 1.95 : 1.38);
    if (spec.weaponR === 'rifle' || spec.weaponR === 'mg' || spec.weaponR === 'hand_cannon') {
      this.spawnMuzzleFlash(
        this.me.x + fwdX * 0.92,
        this.me.y + fwdY * 0.92,
        muzZ,
        spec.weaponR === 'hand_cannon' ? 1.35 : spec.weaponR === 'mg' ? 0.95 : 0.82,
      );
    } else if (res.kind === 'melee') {
      if (res.hit) {
        this.spawnSparks(aimCityX, aimCityY, Math.max(this.me.z + 0.9, aimCityZ), 5, [1.0, 0.9, 0.45]);
      } else {
        this.spawnSparks(this.me.x + fwdX * 0.9, this.me.y + fwdY * 0.9, muzZ - 0.1, 2, [0.9, 0.92, 1.0]);
      }
    } else if (res.kind === 'heal' && res.hit) {
      this.spawnSparks(aimCityX, aimCityY, aimCityZ + 0.5, 6, [0.35, 1.0, 0.55]);
    }

    // Immediate hitmarker on melee / heal hits
    if ((res.kind === 'melee' || res.kind === 'heal') && res.hit) {
      this.hitMarker = 1.0;
      this.hitMarkerKill = res.killed;
    }

    // Track freshly spawned ranged projectiles from our controlled soldier for ballistic impact hitmarkers
    if (res.kind === 'ranged') {
      for (const proj of this.engine.projectiles.values()) {
        if (proj.sourceId === this.unitId && !this.trackedMyProj.has(proj.id)) {
          const [px, py] = tileToCity(proj.x, proj.y, this.origin);
          this.trackedMyProj.set(proj.id, { x: px, y: py });
        }
      }
    }

    return res;
  }

  /** Direct WASD / Arrow movement in city metres with collision sliding, strafing aim, and walk/run/ride animation. */
  drive(moveX: number, moveY: number, sprint: boolean, dt: number, aimYaw?: number): void {
    if (this.myDead) {
      this.moving = false;
      this.meMoveSpeed = 0;
      return;
    }
    const controlled = this.unitId !== null && this.engine.units.get(this.unitId);
    if (controlled && controlled.type !== this.meUnitType) this.equipControlledUnit(controlled, false);
    this.meAttackAge += dt;
    const spec = this.meSpec;
    const isMounted = spec.kind === 'mounted';
    const mountZ = spec.mount === 'camel' ? 1.72 : 1.48;
    const activeAtkDur = Math.min(0.75, Math.max(0.32, this.meReloadDur * 0.82));
    const isAttacking = this.meAttackAge < activeAtkDur;
    const atkPhase = clamp(this.meAttackAge / activeAtkDur, 0, 1);

    const mag = Math.hypot(moveX, moveY);
    let actualSpeed = 0;
    if (mag > 1e-3) {
      const nx = moveX / mag;
      const ny = moveY / mag;
      const speed = isMounted
        ? sprint
          ? 8.2
          : 5.0
        : this.isSoldier
          ? sprint
            ? 5.8
            : 3.1
          : sprint
            ? 5.4
            : 2.65;
      const dx = nx * speed * dt;
      const dy = ny * speed * dt;
      const prevX = this.me.x;
      const prevY = this.me.y;
      const radius = isMounted ? 0.42 : 0.34;
      const [cx, cy] = this.townStage.collider.moveWithSlide(prevX, prevY, dx, dy, radius, this.engine, this.origin);
      this.me.x = cx;
      this.me.y = cy;
      this.me.z = cityGroundZ(cx, cy, this.townStage.header.stream);
      const moved = Math.hypot(cx - prevX, cy - prevY);
      actualSpeed = dt > 1e-4 ? moved / dt : 0;
      const wantYaw =
        (this.isSoldier && aimYaw !== undefined) || isAttacking
          ? (aimYaw ?? this.me.yaw)
          : Math.atan2(ny, nx);
      this.me.yaw += turn(this.me.yaw, wantYaw) * (1 - Math.exp(-dt * (this.isSoldier ? 16 : 12)));
      this.moving = actualSpeed > 0.2;
    } else {
      if (this.isSoldier && aimYaw !== undefined) {
        this.me.yaw += turn(this.me.yaw, aimYaw) * (1 - Math.exp(-dt * 14));
      }
      this.moving = false;
    }
    this.meMoveSpeed = actualSpeed;

    // Pick crisp locomotion / mounted / combat animation for our controlled character
    if (isMounted) {
      this.meStridePhase += dt * (2.5 + actualSpeed * 2.1);
      if (isAttacking) {
        const mName = spec.attackMotion === 'rideBow' ? 'rideBow' : 'rideSlash';
        this.me.set(mName, { speed: actualSpeed, phase: atkPhase, mountZ }, 0.12);
        this.me.extra.speed = actualSpeed;
        this.me.extra.phase = atkPhase;
        this.me.extra.mountZ = mountZ;
      } else {
        this.me.set('rideIdle', { speed: actualSpeed, mountZ }, 0.2);
        this.me.extra.speed = actualSpeed;
        this.me.extra.mountZ = mountZ;
      }
    } else if (isAttacking) {
      this.me.set(spec.attackMotion, { phase: atkPhase }, 0.1);
      this.me.extra.phase = atkPhase;
    } else if (this.moving) {
      const gait = clamp(actualSpeed, 0.9, 4.4);
      this.me.set('walk', { speed: gait }, 0.18);
      this.me.extra.speed = gait;
    } else if (this.now < this.mySwingUntil) {
      this.me.set('toolSwing', {}, 0.12);
    } else if (this.me.motion !== 'idle') {
      this.me.set('idle', {}, 0.22);
    }

    // Keep bound RTS UnitEntity synchronized with live street coordinates & track combat damage/kills/death!
    if (this.unitId !== null) {
      const u = this.engine.units.get(this.unitId);
      if (!u || u.hp <= 0) {
        this.triggerPlayerDeath();
      } else if (u.garrisonedInId !== null) {
        this.releaseControl();
        this.unitId = null;
      } else {
        this.myHp = u.hp;
        this.myMaxHp = u.maxHp;
        this.meCooldown = u.attackCooldown;
        const kills = u.kills ?? 0;
        if (kills > this.meKills) {
          this.meKills = kills;
          this.hitMarker = 1.0;
          this.hitMarkerKill = true;
        }
        if (u.hp < this.prevMyHp - 0.1) {
          const dmg = this.prevMyHp - u.hp;
          this.myHitVignette = Math.min(1, this.myHitVignette + clamp((dmg / Math.max(10, u.maxHp)) * 2.2, 0.35, 0.95));
          this.cameraShake = Math.max(this.cameraShake, 0.28);
          this.myHitWorldYaw = this.findNearestThreatAngle();
          this.spawnBlood(this.me.x, this.me.y, this.me.z + (isMounted ? 1.85 : 1.15), 5);
        }
        this.prevMyHp = u.hp;

        const [tx, ty] = cityToTile(this.me.x, this.me.y, this.origin);
        u.prevX = u.x;
        u.prevY = u.y;
        u.x = clamp(tx, 1.5, this.engine.mapWidth - 1.5);
        u.y = clamp(ty, 1.5, this.engine.mapHeight - 1.5);
        u.facing = this.me.yaw;
        u.animState = isAttacking ? 'attack' : this.moving ? 'walk' : 'idle';
        u.vx = 0;
        u.vy = 0;
        if (u.order.type !== 'idle') {
          u.order = { type: 'idle' };
          u.path = [];
        }
      }
    }
  }

  private triggerPlayerDeath(): void {
    if (this.myDead) return;
    this.releaseControl();
    this.myDead = true;
    this.myDeathAt = this.now;
    this.myHp = 0;
    this.unitId = null;
    this.myHitVignette = 1.0;
    this.cameraShake = 0.55;
    this.me.set('dieFall', {}, 0.1);
    this.me.restartMotion();
    this.spawnBlood(this.me.x, this.me.y, this.me.z + 1.0, 9);
    this.say(this.me, this.isSoldier ? 'Şehit düştüm... devam edin!' : 'Ah... yetişin!', this.now, 2.4);
  }

  private findNearestThreatAngle(): number {
    let bestD = Infinity;
    let bestYaw = this.me.yaw;
    for (const rec of this.npcs.values()) {
      if (!rec.isHostile) continue;
      const d = Math.hypot(rec.actor.x - this.me.x, rec.actor.y - this.me.y);
      if (d < bestD) {
        bestD = d;
        bestYaw = Math.atan2(rec.actor.y - this.me.y, rec.actor.x - this.me.x);
      }
    }
    for (const s of this.sieges.values()) {
      if (!s.isHostile) continue;
      const d = Math.hypot(s.x - this.me.x, s.y - this.me.y);
      if (d < bestD) {
        bestD = d;
        bestYaw = Math.atan2(s.y - this.me.y, s.x - this.me.x);
      }
    }
    return bestYaw;
  }

  /** Rallies nearby friendly military troops toward the player's current street location via a genuine RTS attack-move order. */
  callHelp(): number {
    if (this.myDead) return 0;
    const [tx, ty] = this.workerTile();
    const humanId = this.engine.humanPlayerId;
    const defenders: number[] = [];
    for (const u of this.engine.units.values()) {
      if (
        u.id === this.unitId ||
        u.ownerId !== humanId ||
        u.hp <= 0 ||
        u.garrisonedInId !== null ||
        u.type === 'villager' ||
        u.type === 'civilian' ||
        u.type === 'trade_cart' ||
        u.npc
      ) {
        continue;
      }
      if (Math.hypot(u.x - tx, u.y - ty) <= 34) {
        defenders.push(u.id);
      }
    }
    this.lastCallHelpAt = this.now;
    if (!this.isMounted) {
      this.me.gesture = { motion: 'wave', until: this.now + 1.4 };
    }
    if (defenders.length > 0) {
      this.engine.issueCommand({
        type: 'move',
        playerId: humanId,
        unitIds: defenders,
        x: tx,
        y: ty,
        attackMove: true,
      });
      this.say(
        this.me,
        this.isSoldier ? `Birlikler buraya! (${defenders.length})` : `Yetişin askerler! (${defenders.length})`,
        this.now,
        2.4,
      );
    } else {
      this.say(this.me, 'Yakında asker yok, dikkat!', this.now, 2.4);
    }
    return defenders.length;
  }

  /** Villager swings tool in self-defense at the closest hostile unit within close melee reach. */
  selfDefend(preferredId?: number): boolean {
    if (this.myDead || this.unitId === null) return false;
    let target: SyncedUnit | null = null;
    if (preferredId !== undefined) {
      const cand = this.npcs.get(preferredId);
      if (cand && cand.isHostile && Math.hypot(cand.actor.x - this.me.x, cand.actor.y - this.me.y) <= 4.5) {
        target = cand;
      }
    }
    if (!target) {
      let bestD = 4.2;
      for (const rec of this.npcs.values()) {
        if (!rec.isHostile) continue;
        const d = Math.hypot(rec.actor.x - this.me.x, rec.actor.y - this.me.y);
        if (d < bestD) {
          bestD = d;
          target = rec;
        }
      }
    }
    if (!target) return false;
    const yaw = Math.atan2(target.actor.y - this.me.y, target.actor.x - this.me.x);
    const res = this.fireDirect(target.actor.x, target.actor.y, target.actor.z + 1.1, target.unitId, 'unit', yaw);
    if (res.fired) {
      this.me.set('toolSwing', {}, 0.1);
      this.me.restartMotion();
      this.mySwingUntil = this.now + 0.72;
    }
    return res.fired;
  }

  /** Returns the current RTS tile coordinates of the player unit. */
  workerTile(): [number, number] {
    return cityToTile(this.me.x, this.me.y, this.origin);
  }

  /** Exchanges a brief Turkish street greeting with a nearby friendly townsfolk/villager actor. */
  chatWith(other: Actor): void {
    const t = this.now;
    const pool = dice(Math.floor(t * 2), other.who.seed) > 0.45 ? STREET_CHATS : CHATS.kahve;
    const [q, r] = pick(pool, Math.floor(t * 3), other.who.seed);
    this.lookAt(this.me, other.head(), t, 5);
    this.lookAt(other, this.me.head(), t, 5);
    this.say(this.me, q, t);
    this.after(1.6 + q.length * 0.04, () => {
      this.say(other, r, this.now);
      this.lookAt(other, this.me.head(), this.now, 3.5);
      other.gesture = { motion: 'wave', until: this.now + 1.5 };
    });
  }

  say(a: Actor, text: string, t: number, secs = 1.6 + text.length * 0.052): void {
    const old = this.bubbles.findIndex((b) => b.who === a);
    if (old >= 0) this.bubbles.splice(old, 1);
    this.bubbles.push({ who: a, text, since: t, until: t + secs });
    a.talkUntil = Math.max(a.talkUntil, t + secs * 0.85);
  }

  lookAt(a: Actor, at: V3, t: number, secs = 2.5): void {
    a.gaze = at;
    a.gazeUntil = t + secs;
  }

  after(secs: number, f: () => void): void {
    this.later.push({ at: this.now + secs, f });
  }

  refreshDoors(): void {
    this.doors = findCityDoors(this.engine, this.origin);
    this.lastBldgCount = this.engine.buildings.size;
  }

  /** Returns the closest enterable building door within maxDist metres. */
  nearestDoor(yaw: number, maxDist = 4.6): CityDoor | null {
    if (this.myDead) return null;
    let best: CityDoor | null = null;
    let bestScore = Infinity;
    const fx = Math.cos(yaw);
    const fy = Math.sin(yaw);
    for (const d of this.doors) {
      const dx = d.x - this.me.x;
      const dy = d.y - this.me.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxDist) continue;
      const align = dist > 0.25 ? (dx * fx + dy * fy) / dist : 1;
      const score = dist - align * 0.9;
      if (score < bestScore) {
        bestScore = score;
        best = d;
      }
    }
    return best;
  }

  /** Returns the closest nearby living person (friendly or hostile) within maxDist metres. */
  nearestPerson(yaw: number, maxDist = 4.5): NearbyCityPerson | null {
    if (this.myDead) return null;
    let best: NearbyCityPerson | null = null;
    let bestScore = Infinity;
    const fx = Math.cos(yaw);
    const fy = Math.sin(yaw);
    for (const rec of this.npcs.values()) {
      const dx = rec.actor.x - this.me.x;
      const dy = rec.actor.y - this.me.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxDist) continue;
      const align = dist > 0.25 ? (dx * fx + dy * fy) / dist : 1;
      const score = dist - align * 0.7;
      if (score < bestScore) {
        bestScore = score;
        best = {
          unitId: rec.unitId,
          actor: rec.actor,
          isFriendlyVillager: rec.isFriendlyVillager,
          isFriendlyControllable: rec.isFriendlyControllable,
          isHostile: rec.isHostile,
          displayName: rec.spec.displayName,
        };
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ Particle / VFX helpers
  private pushParticle(p: Particle): void {
    if (this.particles.length >= MAX_PARTICLES) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  private spawnMuzzleFlash(x: number, y: number, z: number, scale = 1.0): void {
    this.pushParticle({
      x, y, z, vx: 0, vy: 0, vz: 0.2, age: 0, life: 0.14,
      size0: 0.45 * scale, size1: 0.95 * scale, color: [1.0, 0.85, 0.35], alpha: 0.95, additive: true, gravity: 0,
    });
    this.pushParticle({
      x, y, z, vx: (Math.random() - 0.5) * 0.8, vy: (Math.random() - 0.5) * 0.8, vz: 0.8 + Math.random() * 0.5,
      age: 0, life: 0.55, size0: 0.32 * scale, size1: 1.05 * scale, color: [0.8, 0.78, 0.75], alpha: 0.42, additive: false, gravity: -0.3,
    });
  }

  private spawnSparks(x: number, y: number, z: number, count = 4, color: V3 = [1.0, 0.9, 0.45]): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.2 + Math.random() * 2.4;
      this.pushParticle({
        x, y, z, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: 1.0 + Math.random() * 1.8,
        age: 0, life: 0.28 + Math.random() * 0.16, size0: 0.24, size1: 0.05, color, alpha: 0.95, additive: true, gravity: 7.5,
      });
    }
  }

  private spawnBlood(x: number, y: number, z: number, count = 5): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.6 + Math.random() * 1.5;
      this.pushParticle({
        x, y, z, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: 0.6 + Math.random() * 1.2,
        age: 0, life: 0.35 + Math.random() * 0.2, size0: 0.22, size1: 0.38, color: [0.75, 0.07, 0.06], alpha: 0.75, additive: false, gravity: 6.5,
      });
    }
  }

  private spawnExplosion(x: number, y: number, z: number, big = false): void {
    const sc = big ? 1.7 : 1.0;
    // Bright fireball core
    for (let i = 0; i < (big ? 5 : 3); i++) {
      this.pushParticle({
        x: x + (Math.random() - 0.5) * 0.8 * sc,
        y: y + (Math.random() - 0.5) * 0.8 * sc,
        z: z + 0.3 + Math.random() * 0.6 * sc,
        vx: (Math.random() - 0.5) * 2.2 * sc,
        vy: (Math.random() - 0.5) * 2.2 * sc,
        vz: 1.4 + Math.random() * 2.2 * sc,
        age: 0, life: 0.42 + Math.random() * 0.25,
        size0: 0.9 * sc, size1: 2.6 * sc, color: [1.0, 0.48, 0.1], alpha: 0.95, additive: true, gravity: -0.5,
      });
    }
    // Rising dark smoke cloud
    for (let i = 0; i < (big ? 7 : 4); i++) {
      this.pushParticle({
        x: x + (Math.random() - 0.5) * 1.2 * sc,
        y: y + (Math.random() - 0.5) * 1.2 * sc,
        z: z + 0.4 + Math.random() * 0.8,
        vx: (Math.random() - 0.5) * 1.5 * sc,
        vy: (Math.random() - 0.5) * 1.5 * sc,
        vz: 1.8 + Math.random() * 2.0 * sc,
        age: 0, life: 1.3 + Math.random() * 0.8,
        size0: 0.9 * sc, size1: 3.4 * sc, color: [0.18, 0.17, 0.16], alpha: 0.62, additive: false, gravity: -0.4,
      });
    }
    const dist = Math.hypot(x - this.me.x, y - this.me.y);
    if (dist < 48) {
      this.cameraShake = Math.max(this.cameraShake, (1 - dist / 48) * (big ? 0.65 : 0.36));
    }
  }

  private consumeEngineEffects(stream: ReadonlyArray<readonly [number, number]>): void {
    const effects = this.engine.effects;
    let maxTick = this.lastEffectTick;
    for (let i = 0; i < effects.length; i++) {
      const e: VisualEffectEvent = effects[i];
      if (e.createdTick <= this.lastEffectTick) continue;
      if (e.createdTick > maxTick) maxTick = e.createdTick;
      const [ex, ey] = tileToCity(e.x, e.y, this.origin);
      if ((ex - this.me.x) ** 2 + (ey - this.me.y) ** 2 > 145 * 145) continue;
      const ez = cityGroundZ(ex, ey, stream);
      switch (e.type) {
        case 'musket_flash':
          this.spawnMuzzleFlash(ex, ey, ez + 1.35, 0.9);
          break;
        case 'cannon_blast':
          this.spawnMuzzleFlash(ex, ey, ez + 1.15, 2.2);
          break;
        case 'cannon_impact':
        case 'explosion':
          this.spawnExplosion(ex, ey, ez + 0.3, false);
          break;
        case 'building_collapse':
          this.spawnExplosion(ex, ey, ez + 1.2, true);
          break;
        case 'ram_smash':
          this.spawnSparks(ex, ey, ez + 1.1, 6, [0.9, 0.72, 0.45]);
          this.spawnExplosion(ex, ey, ez + 0.4, false);
          break;
        case 'melee_slash':
        case 'hit_spark':
        case 'shield_block':
        case 'cleave':
        case 'kick_impact':
          this.spawnSparks(ex, ey, ez + 1.2, e.type === 'cleave' ? 7 : 4, e.type === 'shield_block' ? [0.75, 0.88, 1.0] : [1.0, 0.88, 0.42]);
          break;
        case 'blood':
          this.spawnBlood(ex, ey, ez + 1.1, 4);
          break;
        case 'heal_spark':
        case 'convert_flash':
        case 'inspire':
          this.spawnSparks(ex, ey, ez + 1.5, 5, e.type === 'heal_spark' ? [0.35, 1.0, 0.55] : [0.95, 0.78, 1.0]);
          break;
      }
    }
    this.lastEffectTick = maxTick;
  }

  private emitBuildingFires(dt: number, stream: ReadonlyArray<readonly [number, number]>): void {
    this.buildingSmokeAccum += dt;
    if (this.buildingSmokeAccum < 0.24) return;
    this.buildingSmokeAccum = 0;

    for (const b of this.engine.buildings.values() as Iterable<BuildingEntity>) {
      if (!b.constructed || b.hp <= 0 || b.maxHp <= 0) continue;
      const ratio = b.hp / b.maxHp;
      if (ratio >= 0.68) continue;
      const [bx, by] = buildingCityAnchor(b, this.origin);
      if ((bx - this.me.x) ** 2 + (by - this.me.y) ** 2 > 115 * 115) continue;
      const bz = cityGroundZ(bx, by, stream) + 2.6 + Math.random() * 2.2;
      const spread = Math.max(1.2, b.size * 0.75);
      const px = bx + (Math.random() - 0.5) * spread;
      const py = by + (Math.random() - 0.5) * spread;
      // Dark rising smoke column
      this.pushParticle({
        x: px, y: py, z: bz, vx: (Math.random() - 0.5) * 0.6, vy: (Math.random() - 0.5) * 0.6, vz: 1.8 + Math.random() * 1.1,
        age: 0, life: 2.0 + Math.random() * 1.0, size0: 1.1, size1: 3.6, color: [0.16, 0.15, 0.15], alpha: 0.48, additive: false, gravity: -0.25,
      });
      // Flickering flame tongue when heavily damaged (< 45% HP)
      if (ratio < 0.48) {
        this.pushParticle({
          x: px, y: py, z: bz - 0.4, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3, vz: 1.3 + Math.random() * 0.9,
          age: 0, life: 0.45 + Math.random() * 0.25, size0: 0.95, size1: 1.75, color: [1.0, 0.45, 0.08], alpha: 0.85, additive: true, gravity: -0.3,
        });
      }
    }
  }

  // ------------------------------------------------------------------ Attach 3D Gear, Mounts, Siege & Projectiles
  private pushUnitGear(
    actor: Actor,
    spec: UnitVisualSpec,
    teamColor: V3,
    flash: number,
    isWorkingOrFighting: boolean,
    isDrawingBow: boolean,
    stridePhase: number,
    speed: number,
  ): void {
    const combat = this.townStage.combat;
    const skel = actor.body.skeleton;
    const pos = actor.body.pos;
    const yaw = actor.yaw;
    if (actor.body.look.uniform) actor.body.armorFlash = flash;

    // Rigid equipment only. Clothing and armor follow the actor's skinned pose.
    if (spec.backProp !== 'none') {
      combat.items.push({
        mesh: spec.backProp,
        model: skel.hold(B.CHEST, [-0.03, 0, 0], I3, pos, yaw, skel.size),
        teamColor,
        flash,
      });
    }

    // Right-hand weapon (or pickaxe when a villager is working/fighting)
    const weaponR: CombatMeshId | 'none' =
      spec.weaponR !== 'none' ? spec.weaponR : isWorkingOrFighting ? 'pickaxe' : 'none';
    if (weaponR !== 'none') {
      combat.items.push({
        mesh: weaponR,
        model: skel.hold(B.HAN_R, [0.035, 0, 0], HAND_REST_R, pos, yaw, 1),
        teamColor,
        flash,
      });
    }

    // Left-hand bow or shield
    if (spec.weaponL === 'bow' || spec.weaponL === 'longbow') {
      combat.items.push({
        mesh: spec.weaponL,
        model: skel.hold(B.HAN_L, [0.04, 0, 0], HAND_REST_L_UP, pos, yaw, 1),
        teamColor,
        flash,
      });
      if (isDrawingBow) {
        combat.items.push({
          mesh: 'arrow',
          model: skel.hold(B.HAN_L, [0.16, 0, 0.02], HAND_REST_L_UP, pos, yaw, 0.9),
          teamColor,
          flash,
          castShadow: false,
        });
      }
    } else if (spec.weaponL !== 'none') {
      combat.items.push({
        mesh: spec.weaponL,
        model: skel.hold(B.HAN_L, [0.02, -0.04, 0], HAND_REST_L, pos, yaw, 1),
        teamColor,
        flash,
      });
    }

    // Articulated 3D Horse or Camel underneath mounted riders!
    if (spec.kind === 'mounted' && spec.mount !== 'none') {
      this.pushMountMeshes(pos, yaw, spec, teamColor, flash, stridePhase, speed);
    }
  }

  private pushMountMeshes(
    pos: V3,
    yaw: number,
    spec: UnitVisualSpec,
    teamColor: V3,
    flash: number,
    stridePhase: number,
    speed: number,
  ): void {
    const combat = this.townStage.combat;
    const isCamel = spec.mount === 'camel';
    const bodyMesh: CombatMeshId =
      spec.mount === 'armored_horse' ? 'horse_barded_body' : isCamel ? 'camel_body' : 'horse_body';
    const legMesh: CombatMeshId = isCamel ? 'camel_leg' : 'horse_leg';
    const gallop = clamp(speed / 4.5, 0, 1);
    const bounce = gallop > 0.08 ? Math.sin(stridePhase * 2) * 0.045 * gallop : 0;
    const pitchTilt = gallop > 0.08 ? Math.cos(stridePhase * 2) * 0.06 * gallop : 0;
    const bodyMat = makeCombatTransform(pos[0], pos[1], pos[2] + bounce, yaw, pitchTilt);
    combat.items.push({ mesh: bodyMesh, model: bodyMat, teamColor, flash });

    const hipZ = isCamel ? 1.06 : 0.94;
    const swingAmp = 0.55 * gallop;
    const legs: Array<[number, number, number]> = [
      [0.48, 0.21, 0],
      [0.48, -0.21, Math.PI * 0.85],
      [-0.50, 0.21, Math.PI],
      [-0.50, -0.21, Math.PI * 1.85],
    ];
    for (let i = 0; i < legs.length; i++) {
      const [lx, ly, ph] = legs[i];
      const ang = Math.sin(stridePhase + ph) * swingAmp;
      combat.items.push({
        mesh: legMesh,
        model: childTransform(bodyMat, lx, ly, hipZ, ang),
        teamColor,
        flash,
      });
    }
  }

  private pushSiegeMeshes(s: SyncedSiege): void {
    const combat = this.townStage.combat;
    const base = makeCombatTransform(s.x, s.y, s.z, s.yaw);
    const atkF = clamp(s.attackAge / 0.85, 0, 1);
    const kick = Math.sin(atkF * Math.PI) * (s.attackAge < 0.85 ? 1 : 0);

    switch (s.spec.siege) {
      case 'ram':
      case 'capped_ram': {
        combat.items.push({
          mesh: s.spec.siege === 'capped_ram' ? 'capped_ram_body' : 'ram_body',
          model: base,
          teamColor: s.teamColor,
          flash: s.hitFlash,
        });
        const thrust = kick * 0.72;
        combat.items.push({
          mesh: 'ram_log',
          model: childTransform(base, thrust, 0, 0),
          teamColor: s.teamColor,
          flash: s.hitFlash,
        });
        break;
      }
      case 'mangonel': {
        combat.items.push({ mesh: 'mangonel_body', model: base, teamColor: s.teamColor, flash: s.hitFlash });
        const armPitch = -0.15 + kick * 1.15;
        combat.items.push({
          mesh: 'mangonel_arm',
          model: childTransform(base, 0.2, 0, 0.72, armPitch),
          teamColor: s.teamColor,
          flash: s.hitFlash,
        });
        break;
      }
      case 'scorpion':
        combat.items.push({ mesh: 'scorpion_body', model: base, teamColor: s.teamColor, flash: s.hitFlash });
        break;
      case 'cannon': {
        const recoil = -kick * 0.45;
        const carriage = childTransform(base, recoil, 0, 0);
        combat.items.push({ mesh: 'cannon_carriage', model: carriage, teamColor: s.teamColor, flash: s.hitFlash });
        combat.items.push({
          mesh: 'cannon_barrel',
          model: childTransform(carriage, 0, 0, 0, 0.08 + kick * 0.14),
          teamColor: s.teamColor,
          flash: s.hitFlash,
        });
        break;
      }
      case 'trebuchet': {
        combat.items.push({ mesh: 'trebuchet_frame', model: base, teamColor: s.teamColor, flash: s.hitFlash });
        const swing = -0.52 + kick * 1.65;
        combat.items.push({
          mesh: 'trebuchet_arm',
          model: childTransform(base, 0, 0, 3.72, swing),
          teamColor: s.teamColor,
          flash: s.hitFlash,
        });
        combat.items.push({
          mesh: 'trebuchet_weight',
          model: childTransform(base, Math.cos(swing) * 1.4, 0, 3.72 - Math.sin(swing) * 1.4),
          teamColor: s.teamColor,
          flash: s.hitFlash,
        });
        break;
      }
      case 'cart':
        combat.items.push({ mesh: 'cart_body', model: base, teamColor: s.teamColor, flash: s.hitFlash });
        break;
    }
  }

  private pushLiveProjectiles(stream: ReadonlyArray<readonly [number, number]>, timeSec: number): void {
    const combat = this.townStage.combat;
    const maxD2 = PROJ_CULL_DIST * PROJ_CULL_DIST;

    for (const proj of this.engine.projectiles.values()) {
      const [px, py] = tileToCity(proj.x, proj.y, this.origin);
      if ((px - this.me.x) ** 2 + (py - this.me.y) ** 2 > maxD2) continue;

      const srcUnit = this.engine.units.get(proj.sourceId);
      const srcHeight =
        proj.type === 'trebuchet_rock'
          ? 4.6
          : proj.type === 'boulder'
            ? 2.2
            : srcUnit
              ? getUnitVisualSpec(srcUnit.type).kind === 'mounted'
                ? 2.15
                : 1.45
              : 3.4; // tower / castle / TC arrow

      const pose = projectilePose3D(proj, this.origin, stream, srcHeight);
      const owner = this.engine.players[proj.ownerId];
      const teamColor = rgb(playerColorNum(owner, proj.ownerId));
      const mesh = projMeshFor(proj.type);
      const roll = proj.type === 'scimitar' || proj.type === 'boulder' || proj.type === 'trebuchet_rock' ? timeSec * 14 : 0;
      const scale = proj.type === 'trebuchet_rock' ? 1.55 : proj.type === 'boulder' ? 1.0 : 1.05;

      combat.items.push({
        mesh,
        model: makeCombatTransform(pose.x, pose.y, pose.z, pose.yaw, pose.pitch, roll, scale),
        teamColor,
        castShadow: proj.type === 'boulder' || proj.type === 'trebuchet_rock',
      });

      // Sleek 3D motion trail behind every flying projectile so arrows & bullets pop against the sky/streets!
      const trailLen =
        proj.type === 'bullet' || proj.type === 'musket_ball'
          ? 3.8
          : proj.type === 'trebuchet_rock' || proj.type === 'boulder'
            ? 2.6
            : proj.type === 'cannonball'
              ? 2.2
              : 1.5;
      const trailWidth =
        proj.type === 'trebuchet_rock' || proj.type === 'boulder'
          ? 0.42
          : proj.type === 'cannonball'
            ? 0.24
            : proj.type === 'fire_arrow'
              ? 0.18
              : proj.type === 'bullet'
                ? 0.08
                : 0.09;
      const trailCol: V3 =
        proj.type === 'fire_arrow' || proj.type === 'trebuchet_rock'
          ? [1.0, 0.58, 0.14]
          : proj.type === 'bullet' || proj.type === 'musket_ball'
            ? [1.0, 0.92, 0.5]
            : proj.type === 'cannonball'
              ? [0.7, 0.68, 0.64]
              : [0.96, 0.94, 0.86];

      combat.vfx.push({
        kind: 'streak',
        x: pose.x - pose.dx * trailLen,
        y: pose.y - pose.dy * trailLen,
        z: pose.z - pose.dz * trailLen,
        x2: pose.x,
        y2: pose.y,
        z2: pose.z,
        size: trailWidth,
        color: trailCol,
        alpha: proj.type === 'fire_arrow' || proj.type === 'bullet' ? 0.85 : 0.48,
        additive: proj.type === 'fire_arrow' || proj.type === 'bullet' || proj.type === 'musket_ball',
      });

      if (proj.type === 'fire_arrow' || proj.type === 'trebuchet_rock') {
        combat.vfx.push({
          kind: 'billboard',
          x: pose.x,
          y: pose.y,
          z: pose.z,
          size: proj.type === 'trebuchet_rock' ? 1.15 : 0.34,
          color: [1.0, 0.56, 0.12],
          alpha: 0.9,
          additive: true,
        });
      }
    }
  }

  // ------------------------------------------------------------------ Main Frame Update
  update(t: number, dt: number, atmo: TownAtmosphere, hideMe: boolean): void {
    this.now = t;
    this.myHitVignette = Math.max(0, this.myHitVignette - dt * 1.8);
    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.4);
    this.recoil = Math.max(0, this.recoil - dt * 6.5);
    this.hitMarker = Math.max(0, this.hitMarker - dt * 3.8);

    for (let i = this.later.length - 1; i >= 0; i--) {
      if (t >= this.later[i].at) {
        const f = this.later[i].f;
        this.later.splice(i, 1);
        f();
      }
    }
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      if (t > this.bubbles[i].until) this.bubbles.splice(i, 1);
    }
    if (this.engine.buildings.size !== this.lastBldgCount || t - this.doorRefreshAt > 1.5) {
      this.refreshDoors();
      this.doorRefreshAt = t;
    }

    const stream = this.townStage.header.stream;
    const lamps = this.townStage.header.lamps;
    const humanTeam = this.engine.players[this.engine.humanPlayerId]?.team ?? 0;

    // Reset per-frame combat geometry & VFX queues
    this.townStage.combat.clearFrame();
    this.overheadTags.length = 0;

    // 1. Collect & prioritize all nearby RTS units (hostiles & combat fighters prioritized over distant idle strollers!)
    const humanCands: Array<{ u: UnitEntity; spec: UnitVisualSpec; mx: number; my: number; d2: number; prio: number; isHostile: boolean }> = [];
    const siegeCands: Array<{ u: UnitEntity; spec: UnitVisualSpec; mx: number; my: number; d2: number; isHostile: boolean }> = [];
    const pedCoords: Array<[number, number]> = [[this.me.x, this.me.y]];
    const combatMaxD2 = COMBAT_CULL_DIST * COMBAT_CULL_DIST;
    const civMaxD2 = CIVILIAN_CULL_DIST * CIVILIAN_CULL_DIST;
    let hostileCount = 0;

    for (const u of this.engine.units.values()) {
      if (u.hp <= 0 || u.garrisonedInId !== null || u.id === this.unitId) continue;
      const [mx, my] = tileToCity(u.x, u.y, this.origin);
      if (u.npc?.role !== 'yard' && u.npc?.role !== 'pitch') {
        pedCoords.push([mx, my]);
      }
      const d2 = (mx - this.me.x) ** 2 + (my - this.me.y) ** 2;
      const owner = this.engine.players[u.ownerId];
      const isHostile = Boolean(owner && owner.team !== humanTeam);
      if (isHostile && d2 <= 95 * 95) hostileCount++;

      const spec = getUnitVisualSpec(u.type, owner?.civ);
      const isCombat = isHostile || (u.type !== 'civilian' && u.type !== 'villager' && !u.npc);
      const limit2 = isCombat ? combatMaxD2 : civMaxD2;
      if (d2 > limit2) continue;

      if (spec.kind === 'siege' || spec.kind === 'cart') {
        siegeCands.push({ u, spec, mx, my, d2, isHostile });
      } else {
        // Prioritize hostiles and actively attacking units ahead of distant peaceful pedestrians
        const prio = d2 * (isHostile ? 0.22 : u.animState === 'attack' ? 0.35 : isCombat ? 0.55 : 1.0);
        humanCands.push({ u, spec, mx, my, d2, prio, isHostile });
      }
    }
    this.nearbyHostileCount = hostileCount;

    humanCands.sort((a, b) => a.prio - b.prio);
    siegeCands.sort((a, b) => a.d2 - b.d2);

    const activeHumanIds = new Set<number>();
    const smoothK = 1 - Math.exp(-dt * 12);
    const damagedHostilePos: Array<[number, number]> = [];

    for (let i = 0; i < Math.min(MAX_3D_HUMANS, humanCands.length); i++) {
      const { u, spec, mx, my, d2, isHostile } = humanCands[i];
      activeHumanIds.add(u.id);
      let rec = this.npcs.get(u.id);
      // Promotions, dismounting and conversions can all keep the same entity ID.
      if (!rec || rec.spec !== spec || rec.ownerId !== u.ownerId) {
        const owner = this.engine.players[u.ownerId];
        const actor = this.unitActor(u, spec);
        actor.x = mx;
        actor.y = my;
        actor.z = cityGroundZ(mx, my, stream);
        actor.yaw = u.facing;
        actor.set(spec.kind === 'mounted' ? 'rideIdle' : 'idle');
        actor.snap();
        rec = {
          unitId: u.id,
          ownerId: u.ownerId,
          actor,
          spec,
          teamColor: rgb(playerColorNum(owner, u.ownerId)),
          teamHex: playerColorHex(owner, u.ownerId),
          isHostile,
          isFriendlyVillager: u.ownerId === this.engine.humanPlayerId && u.type === 'villager',
          isFriendlyControllable: isControllableFriendlyUnit(u, this.engine.humanPlayerId),
          isCombat: isHostile || (u.type !== 'civilian' && u.type !== 'villager' && !u.npc),
          vx: 0,
          vy: 0,
          hp: u.hp,
          maxHp: u.maxHp,
          lastHp: u.hp,
          hitFlash: 0,
          flinchUntil: -1,
          lastAttackCount: u.attackCount ?? 0,
          attackAge: 9,
          reloadDur: 1.5,
          stridePhase: dice(u.id, 3) * Math.PI * 2,
          lastSeenX: mx,
          lastSeenY: my,
          lastSeenZ: actor.z,
          lastSeenYaw: u.facing,
        };
        this.npcs.set(u.id, rec);
      }

      const a = rec.actor;
      const ox = a.x;
      const oy = a.y;
      a.x = lerp(a.x, mx, smoothK);
      a.y = lerp(a.y, my, smoothK);
      a.z = cityGroundZ(a.x, a.y, stream);
      rec.lastSeenX = a.x;
      rec.lastSeenY = a.y;
      rec.lastSeenZ = a.z;

      const stepVx = dt > 1e-4 ? (a.x - ox) / dt : 0;
      const stepVy = dt > 1e-4 ? (a.y - oy) / dt : 0;
      rec.vx = lerp(rec.vx, stepVx, 0.28);
      rec.vy = lerp(rec.vy, stepVy, 0.28);
      const spd = Math.hypot(rec.vx, rec.vy);

      // Detect fresh damage taken
      rec.hp = u.hp;
      rec.maxHp = u.maxHp;
      if (u.hp < rec.lastHp - 0.1) {
        rec.hitFlash = 1.0;
        if (isHostile) damagedHostilePos.push([a.x, a.y]);
        if (spec.kind !== 'mounted' && u.animState !== 'attack') rec.flinchUntil = t + 0.34;
        this.spawnBlood(a.x, a.y, a.z + (spec.kind === 'mounted' ? 1.85 : 1.25), 3);
      }
      rec.lastHp = u.hp;
      rec.hitFlash = Math.max(0, rec.hitFlash - dt * 4.5);

      // Detect fresh RTS attack fired (increments u.attackCount)
      const atkCount = u.attackCount ?? 0;
      rec.attackAge += dt;
      if (atkCount > rec.lastAttackCount) {
        rec.lastAttackCount = atkCount;
        rec.attackAge = 0;
        rec.reloadDur = clamp(u.attackCooldown > 0.2 ? u.attackCooldown : 1.4, 0.45, 2.8);
        // Immediate muzzle flash / clash visual right at weapon tip
        if (spec.weaponR === 'rifle' || spec.weaponR === 'mg' || spec.weaponR === 'hand_cannon') {
          this.spawnMuzzleFlash(a.x + Math.cos(a.yaw) * 0.85, a.y + Math.sin(a.yaw) * 0.85, a.z + 1.38, spec.weaponR === 'hand_cannon' ? 1.3 : 0.85);
        } else if (spec.attackMotion === 'slash' || spec.attackMotion === 'thrust' || spec.attackMotion === 'rideSlash') {
          this.spawnSparks(a.x + Math.cos(a.yaw) * 0.9, a.y + Math.sin(a.yaw) * 0.9, a.z + 1.25, 3);
        }
      }

      const mountZ = spec.mount === 'camel' ? 1.72 : 1.48;
      const isAttacking = u.animState === 'attack' || rec.attackAge < Math.min(0.85, rec.reloadDur * 0.72);
      const isWorking = u.animState === 'gather' || u.animState === 'build';
      const atkPhase = clamp(rec.attackAge / Math.max(0.55, Math.min(1.1, rec.reloadDur)), 0, 1);

      if (spec.kind === 'mounted') {
        rec.stridePhase += dt * (2.5 + spd * 2.1);
        const wantYaw = isAttacking ? u.facing : spd > 0.3 ? Math.atan2(rec.vy, rec.vx) : u.facing;
        a.yaw += turn(a.yaw, wantYaw) * (1 - Math.exp(-dt * 9));
        if (isAttacking) {
          const mName = spec.attackMotion === 'rideBow' ? 'rideBow' : 'rideSlash';
          a.set(mName, { speed: spd, phase: atkPhase, mountZ }, 0.16);
          a.extra.speed = spd;
          a.extra.phase = atkPhase;
          a.extra.mountZ = mountZ;
        } else {
          a.set('rideIdle', { speed: spd, mountZ }, 0.24);
          a.extra.speed = spd;
          a.extra.mountZ = mountZ;
        }
      } else if (a.gesture && t < a.gesture.until) {
        a.set(a.gesture.motion, {}, 0.22);
      } else if (t < rec.flinchUntil) {
        a.set('hitFlinch', {}, 0.1);
      } else if (isAttacking) {
        a.yaw += turn(a.yaw, u.facing) * (1 - Math.exp(-dt * 12));
        a.set(spec.attackMotion, { phase: atkPhase }, 0.14);
        a.extra.phase = atkPhase;
      } else if (isWorking) {
        a.yaw += turn(a.yaw, u.facing) * (1 - Math.exp(-dt * 8));
        a.set('toolSwing', {}, 0.2);
      } else if (spd > 0.22) {
        const wantYaw = Math.atan2(rec.vy, rec.vx);
        a.yaw += turn(a.yaw, wantYaw) * (1 - Math.exp(-dt * 9));
        const gait = clamp(spd * 1.15, 0.85, 4.2);
        a.set('walk', { speed: gait }, 0.22);
        a.extra.speed = gait;
      } else {
        a.yaw += turn(a.yaw, u.facing) * (1 - Math.exp(-dt * 4));
        const rest =
          a.child || rec.isCombat
            ? 'idle'
            : pick(['idle', 'behindBack', 'armsCrossed', 'idle'] as const, a.who.seed, Math.floor(t / 31));
        a.set(rest, {}, 0.35);
      }
      rec.lastSeenYaw = a.yaw;
      a.act(t, dt);
      fillOutdoorProbe(a.body.probe, atmo.skyTop, atmo.skyHor, atmo.groundAmb, atmo.night, a.x, a.y, lamps);

      // Attach weapons, shields and mounts to the posed soldier.
      const drawingBow = isAttacking && (spec.attackMotion === 'bowDraw' || spec.attackMotion === 'rideBow') && atkPhase < 0.62;
      this.pushUnitGear(a, spec, rec.teamColor, rec.hitFlash, isWorking || (isAttacking && u.type === 'villager'), drawingBow, rec.stridePhase, spd);

      // Floating overhead combat plate for nearby enemies or wounded/actively fighting allies
      if ((isHostile && d2 < 46 * 46) || ((isAttacking || u.hp < u.maxHp) && rec.isCombat && d2 < 38 * 38)) {
        this.overheadTags.push({
          id: u.id,
          x: a.x,
          y: a.y,
          z: a.z + spec.tagHeight,
          name: spec.displayName,
          hp: u.hp,
          maxHp: u.maxHp,
          isHostile,
          teamHex: rec.teamHex,
          attacking: isAttacking,
        });
      }
    }

    // 2. Convert slain nearby units into dramatic falling 3D corpses (and drop distant ones)
    for (const [id, rec] of this.npcs) {
      if (activeHumanIds.has(id)) continue;
      const liveU = this.engine.units.get(id);
      if ((!liveU || liveU.hp <= 0) && this.corpses.length < 18) {
        const d2 = (rec.lastSeenX - this.me.x) ** 2 + (rec.lastSeenY - this.me.y) ** 2;
        if (d2 < 85 * 85) {
          rec.actor.x = rec.lastSeenX;
          rec.actor.y = rec.lastSeenY;
          rec.actor.z = rec.lastSeenZ;
          rec.actor.yaw = rec.lastSeenYaw;
          rec.actor.set('dieFall', {}, 0.12);
          rec.actor.restartMotion();
          this.corpses.push({ actor: rec.actor, bornAt: t, ttl: 7.5 });
        }
      }
      this.npcs.delete(id);
    }

    // Update falling corpses
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i];
      const age = t - c.bornAt;
      if (age >= c.ttl) {
        this.corpses.splice(i, 1);
        continue;
      }
      c.actor.act(t, dt);
      c.actor.body.fade = age > c.ttl - 1.5 ? clamp((c.ttl - age) / 1.5, 0, 1) : 1;
      fillOutdoorProbe(c.actor.body.probe, atmo.skyTop, atmo.skyHor, atmo.groundAmb, atmo.night, c.actor.x, c.actor.y, lamps);
    }

    // 3. Sync animated 3D Siege Engines & Trade Carts
    const activeSiegeIds = new Set<number>();
    for (let i = 0; i < Math.min(MAX_3D_SIEGE, siegeCands.length); i++) {
      const { u, spec, mx, my, d2, isHostile } = siegeCands[i];
      activeSiegeIds.add(u.id);
      let s = this.sieges.get(u.id);
      const owner = this.engine.players[u.ownerId];
      if (!s) {
        s = {
          unitId: u.id,
          ownerId: u.ownerId,
          spec,
          teamColor: rgb(playerColorNum(owner, u.ownerId)),
          teamHex: playerColorHex(owner, u.ownerId),
          isHostile,
          x: mx,
          y: my,
          z: cityGroundZ(mx, my, stream),
          yaw: u.facing,
          hp: u.hp,
          maxHp: u.maxHp,
          lastHp: u.hp,
          hitFlash: 0,
          lastAttackCount: u.attackCount ?? 0,
          attackAge: 9,
        };
        this.sieges.set(u.id, s);
      }
      s.x = lerp(s.x, mx, smoothK);
      s.y = lerp(s.y, my, smoothK);
      s.z = cityGroundZ(s.x, s.y, stream);
      s.yaw += turn(s.yaw, u.facing) * (1 - Math.exp(-dt * 6));
      s.hp = u.hp;
      s.maxHp = u.maxHp;
      if (u.hp < s.lastHp - 0.1) {
        s.hitFlash = 1.0;
        if (isHostile) damagedHostilePos.push([s.x, s.y]);
      }
      s.lastHp = u.hp;
      s.hitFlash = Math.max(0, s.hitFlash - dt * 4);
      s.attackAge += dt;
      const ac = u.attackCount ?? 0;
      if (ac > s.lastAttackCount) {
        s.lastAttackCount = ac;
        s.attackAge = 0;
        if (spec.siege === 'cannon') {
          this.spawnMuzzleFlash(s.x + Math.cos(s.yaw) * 1.6, s.y + Math.sin(s.yaw) * 1.6, s.z + 1.15, 2.2);
        }
      }
      this.pushSiegeMeshes(s);

      if ((isHostile && d2 < 65 * 65) || (u.hp < u.maxHp && d2 < 55 * 55)) {
        this.overheadTags.push({
          id: u.id,
          x: s.x,
          y: s.y,
          z: s.z + spec.tagHeight,
          name: spec.displayName,
          hp: u.hp,
          maxHp: u.maxHp,
          isHostile,
          teamHex: s.teamHex,
          attacking: u.animState === 'attack' || s.attackAge < 0.9,
        });
      }
    }
    for (const id of this.sieges.keys()) {
      if (!activeSiegeIds.has(id)) this.sieges.delete(id);
    }

    // 3b. Detect ballistic projectile hits from our player-controlled soldier for crisp hitmarker feedback!
    if (this.trackedMyProj.size > 0) {
      for (const [pid, lastPos] of this.trackedMyProj) {
        const liveP = this.engine.projectiles.get(pid);
        if (liveP) {
          const [px, py] = tileToCity(liveP.x, liveP.y, this.origin);
          lastPos.x = px;
          lastPos.y = py;
        } else {
          // Projectile impacted! Check if any hostile unit near its impact spot took damage on this frame
          for (let di = 0; di < damagedHostilePos.length; di++) {
            const [hx, hy] = damagedHostilePos[di];
            if ((hx - lastPos.x) ** 2 + (hy - lastPos.y) ** 2 <= 5.5 * 5.5) {
              if (this.hitMarker < 0.85) {
                this.hitMarker = 1.0;
                this.hitMarkerKill = false;
              }
              break;
            }
          }
          this.trackedMyProj.delete(pid);
        }
      }
    }

    // 4. Live 3D Projectiles, Engine Battle Effects & Burning Damaged Buildings
    this.pushLiveProjectiles(stream, t);
    this.consumeEngineEffects(stream);
    this.emitBuildingFires(dt, stream);

    // Step particles & submit to CombatRenderer VFX queue
    const vfx = this.townStage.combat.vfx;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vz -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const u = p.age / p.life;
      vfx.push({
        kind: 'billboard',
        x: p.x,
        y: p.y,
        z: p.z,
        size: lerp(p.size0, p.size1, u),
        color: p.color,
        alpha: p.alpha * (1 - u * u),
        additive: p.additive,
      });
    }

    // 5. Update live 3D road traffic & passing freight train
    this.traffic.update(dt, pedCoords);

    // 6. Animate player villager or soldier (+ full 3D armor, weapons, shield & mount!)
    this.me.act(t, dt);
    fillOutdoorProbe(this.me.body.probe, atmo.skyTop, atmo.skyHor, atmo.groundAmb, atmo.night, this.me.x, this.me.y, lamps);
    if (!this.myDead) {
      if (!hideMe) {
        const activeAtkDur = Math.min(0.75, Math.max(0.32, this.meReloadDur * 0.82));
        const isAttacking = this.meAttackAge < activeAtkDur;
        const atkPhase = clamp(this.meAttackAge / activeAtkDur, 0, 1);
        const drawingBow =
          isAttacking &&
          (this.meSpec.attackMotion === 'bowDraw' || this.meSpec.attackMotion === 'rideBow') &&
          atkPhase < 0.62;
        this.pushUnitGear(
          this.me,
          this.meSpec,
          this.meTeamColor,
          this.myHitVignette * 0.45,
          t < this.mySwingUntil,
          drawingBow,
          this.meStridePhase,
          this.meMoveSpeed,
        );
      } else if (this.isMounted && this.meSpec.mount !== 'none') {
        // In 1st-person on horseback/camel, render the 3D mount underneath the player!
        this.pushMountMeshes(
          this.me.body.pos,
          this.me.yaw,
          this.meSpec,
          this.meTeamColor,
          this.myHitVignette * 0.35,
          this.meStridePhase,
          this.meMoveSpeed,
        );
      }
    }

    // 7. Populate Stage.people list for skeletal draw pass
    this.stage.people.length = 0;
    if (!hideMe || this.myDead) this.stage.people.push(this.me.body);
    for (const rec of this.npcs.values()) {
      this.stage.people.push(rec.actor.body);
    }
    for (const c of this.corpses) {
      this.stage.people.push(c.actor.body);
    }
  }
}
