// Pure unit visual profiles, team-colored Look builders, and 3D ballistic projectile kinematics
// for rendering live RTS battles inside the 3D city view. Zero DOM/WebGL dependencies.
import {
  PLAYER_COLORS,
  type CivId,
  type PlayerState,
  type ProjectileEntity,
  type UnitEntity,
  type UnitTypeId,
} from '../core/types';
import { METRES_PER_TILE } from '../town/Town';
import { passerBy, person, workerPerson, type Person } from './Folk';
import { soldierLook } from './SoldierLook';
import { clamp, lerp } from './math';
import { cityGroundZ, tileToCity, type TownOrigin } from './cityMath';

export type CombatUnitKind = 'human' | 'mounted' | 'siege' | 'cart';

export type WeaponRMeshId =
  | 'none'
  | 'club'
  | 'sword'
  | 'greatsword'
  | 'scimitar'
  | 'spear'
  | 'halberd'
  | 'crossbow'
  | 'javelin'
  | 'rifle'
  | 'mg'
  | 'hand_cannon'
  | 'staff'
  | 'pickaxe';
export type WeaponLMeshId = 'none' | 'bow' | 'longbow' | 'round_shield' | 'kite_shield' | 'buckler';
export type BackPropMeshId = 'none' | 'quiver' | 'backpack';

export type MountMeshId = 'none' | 'horse' | 'armored_horse' | 'camel';
export type SiegeMeshId = 'none' | 'ram' | 'capped_ram' | 'mangonel' | 'scorpion' | 'cannon' | 'trebuchet' | 'cart';
export type CombatAttackMotion =
  | 'slash'
  | 'thrust'
  | 'bowDraw'
  | 'crossbowAim'
  | 'javelinThrow'
  | 'rifleFire'
  | 'mgFire'
  | 'staffCast'
  | 'toolSwing'
  | 'rideSlash'
  | 'rideBow'
  | 'slapStrike';

export interface UnitVisualSpec {
  kind: CombatUnitKind;
  displayName: string;
  weaponR: WeaponRMeshId;
  weaponL: WeaponLMeshId;
  backProp: BackPropMeshId;
  mount: MountMeshId;
  siege: SiegeMeshId;
  attackMotion: CombatAttackMotion;
  /** Approximate visual radius for culling & UI tag height. */
  tagHeight: number;
}

const DEFAULT_SPEC: UnitVisualSpec = {
  kind: 'human',
  displayName: 'Asker',
  weaponR: 'sword',
  weaponL: 'round_shield',
  backProp: 'none',
  mount: 'none',
  siege: 'none',
  attackMotion: 'slash',
  tagHeight: 2.05,
};

const UNIT_SPECS: Record<UnitTypeId, UnitVisualSpec> = {
  villager: {
    kind: 'human', displayName: 'İşçi', weaponR: 'none', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'toolSwing', tagHeight: 2.0,
  },
  civilian: {
    kind: 'human', displayName: 'Vatandaş', weaponR: 'none', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'toolSwing', tagHeight: 1.95,
  },
  monk: {
    kind: 'human', displayName: 'Keşiş', weaponR: 'staff', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'staffCast', tagHeight: 2.05,
  },
  trade_cart: {
    kind: 'cart', displayName: 'Ticaret Arabası', weaponR: 'none', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'cart', attackMotion: 'toolSwing', tagHeight: 2.2,
  },
  militia: {
    kind: 'human', displayName: 'Milis', weaponR: 'club', weaponL: 'buckler',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'slash', tagHeight: 2.05,
  },
  man_at_arms: {
    kind: 'human', displayName: 'Kılıçlı Asker', weaponR: 'sword', weaponL: 'kite_shield',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'slash', tagHeight: 2.1,
  },
  long_swordsman: {
    kind: 'human', displayName: 'Uzun Kılıçlı', weaponR: 'sword', weaponL: 'kite_shield',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'slash', tagHeight: 2.12,
  },
  two_handed_swordsman: {
    kind: 'human', displayName: 'Çift Elli Kılıçlı', weaponR: 'greatsword', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'slash', tagHeight: 2.15,
  },
  champion: {
    kind: 'human', displayName: 'Şampiyon', weaponR: 'sword', weaponL: 'kite_shield',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'slash', tagHeight: 2.2,
  },
  spearman: {
    kind: 'human', displayName: 'Mızraklı', weaponR: 'spear', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'thrust', tagHeight: 2.1,
  },
  pikeman: {
    kind: 'human', displayName: 'Kargıcı', weaponR: 'spear', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'thrust', tagHeight: 2.12,
  },
  halberdier: {
    kind: 'human', displayName: 'Baltalı Kargıcı', weaponR: 'halberd', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'thrust', tagHeight: 2.18,
  },
  archer: {
    kind: 'human', displayName: 'Okçu', weaponR: 'none', weaponL: 'bow',
    backProp: 'quiver', mount: 'none', siege: 'none', attackMotion: 'bowDraw', tagHeight: 2.05,
  },
  crossbowman: {
    kind: 'human', displayName: 'Arbaletçi', weaponR: 'crossbow', weaponL: 'none',
    backProp: 'quiver', mount: 'none', siege: 'none', attackMotion: 'crossbowAim', tagHeight: 2.1,
  },
  arbalester: {
    kind: 'human', displayName: 'Ağır Arbaletçi', weaponR: 'crossbow', weaponL: 'none',
    backProp: 'quiver', mount: 'none', siege: 'none', attackMotion: 'crossbowAim', tagHeight: 2.12,
  },
  skirmisher: {
    kind: 'human', displayName: 'Ciritçi', weaponR: 'javelin', weaponL: 'buckler',
    backProp: 'quiver', mount: 'none', siege: 'none', attackMotion: 'javelinThrow', tagHeight: 2.08,
  },
  elite_skirmisher: {
    kind: 'human', displayName: 'Seçkin Ciritçi', weaponR: 'javelin', weaponL: 'kite_shield',
    backProp: 'quiver', mount: 'none', siege: 'none', attackMotion: 'javelinThrow', tagHeight: 2.1,
  },
  longbowman: {
    kind: 'human', displayName: 'Uzun Yaylı Okçu', weaponR: 'none', weaponL: 'longbow',
    backProp: 'quiver', mount: 'none', siege: 'none', attackMotion: 'bowDraw', tagHeight: 2.12,
  },
  elite_longbowman: {
    kind: 'human', displayName: 'Seçkin Uzun Yaylı', weaponR: 'none', weaponL: 'longbow',
    backProp: 'quiver', mount: 'none', siege: 'none', attackMotion: 'bowDraw', tagHeight: 2.15,
  },
  hand_cannoneer: {
    kind: 'human', displayName: 'Tüfekçi', weaponR: 'hand_cannon', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'rifleFire', tagHeight: 2.1,
  },
  scout_cavalry: {
    kind: 'mounted', displayName: 'Keşif Süvarisi', weaponR: 'spear', weaponL: 'buckler',
    backProp: 'none', mount: 'horse', siege: 'none', attackMotion: 'rideSlash', tagHeight: 2.65,
  },
  light_cavalry: {
    kind: 'mounted', displayName: 'Hafif Süvari', weaponR: 'sword', weaponL: 'kite_shield',
    backProp: 'none', mount: 'horse', siege: 'none', attackMotion: 'rideSlash', tagHeight: 2.68,
  },
  knight: {
    kind: 'mounted', displayName: 'Şövalye', weaponR: 'sword', weaponL: 'kite_shield',
    backProp: 'none', mount: 'armored_horse', siege: 'none', attackMotion: 'rideSlash', tagHeight: 2.78,
  },
  cavalier: {
    kind: 'mounted', displayName: 'Ağır Şövalye', weaponR: 'sword', weaponL: 'kite_shield',
    backProp: 'none', mount: 'armored_horse', siege: 'none', attackMotion: 'rideSlash', tagHeight: 2.82,
  },
  cavalry_archer: {
    kind: 'mounted', displayName: 'Atlı Okçu', weaponR: 'none', weaponL: 'bow',
    backProp: 'quiver', mount: 'horse', siege: 'none', attackMotion: 'rideBow', tagHeight: 2.65,
  },
  heavy_cavalry_archer: {
    kind: 'mounted', displayName: 'Ağır Atlı Okçu', weaponR: 'none', weaponL: 'bow',
    backProp: 'quiver', mount: 'armored_horse', siege: 'none', attackMotion: 'rideBow', tagHeight: 2.72,
  },
  camel_rider: {
    kind: 'mounted', displayName: 'Develi Süvari', weaponR: 'spear', weaponL: 'round_shield',
    backProp: 'none', mount: 'camel', siege: 'none', attackMotion: 'rideSlash', tagHeight: 2.82,
  },
  heavy_camel_rider: {
    kind: 'mounted', displayName: 'Ağır Develi Süvari', weaponR: 'scimitar', weaponL: 'round_shield',
    backProp: 'none', mount: 'camel', siege: 'none', attackMotion: 'rideSlash', tagHeight: 2.86,
  },
  mameluke: {
    kind: 'mounted', displayName: 'Memlük', weaponR: 'scimitar', weaponL: 'round_shield',
    backProp: 'none', mount: 'camel', siege: 'none', attackMotion: 'rideSlash', tagHeight: 2.86,
  },
  elite_mameluke: {
    kind: 'mounted', displayName: 'Seçkin Memlük', weaponR: 'scimitar', weaponL: 'round_shield',
    backProp: 'none', mount: 'camel', siege: 'none', attackMotion: 'rideSlash', tagHeight: 2.9,
  },
  battering_ram: {
    kind: 'siege', displayName: 'Koçbaşı', weaponR: 'none', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'ram', attackMotion: 'thrust', tagHeight: 2.6,
  },
  capped_ram: {
    kind: 'siege', displayName: 'Zırhlı Koçbaşı', weaponR: 'none', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'capped_ram', attackMotion: 'thrust', tagHeight: 2.7,
  },
  mangonel: {
    kind: 'siege', displayName: 'Mancınık', weaponR: 'none', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'mangonel', attackMotion: 'slash', tagHeight: 2.8,
  },
  onager: {
    kind: 'siege', displayName: 'Ağır Mancınık', weaponR: 'none', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'mangonel', attackMotion: 'slash', tagHeight: 2.9,
  },
  scorpion: {
    kind: 'siege', displayName: 'Akrep Ballista', weaponR: 'none', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'scorpion', attackMotion: 'crossbowAim', tagHeight: 2.3,
  },
  bombard_cannon: {
    kind: 'siege', displayName: 'Şahi Topu', weaponR: 'none', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'cannon', attackMotion: 'rifleFire', tagHeight: 2.4,
  },
  trebuchet: {
    kind: 'siege', displayName: 'Trabüşe', weaponR: 'none', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'trebuchet', attackMotion: 'slash', tagHeight: 5.6,
  },
  poyraz_alp: {
    kind: 'mounted', displayName: 'Poyraz Alp', weaponR: 'none', weaponL: 'bow',
    backProp: 'quiver', mount: 'armored_horse', siege: 'none', attackMotion: 'rideBow', tagHeight: 2.88,
  },
  poyraz_alp_foot: {
    kind: 'human', displayName: 'Poyraz Alp', weaponR: 'sword', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'slash', tagHeight: 2.25,
  },
  tokatci: {
    kind: 'human', displayName: 'Tokatçı', weaponR: 'none', weaponL: 'none',
    backProp: 'none', mount: 'none', siege: 'none', attackMotion: 'slapStrike', tagHeight: 2.15,
  },
  piyade: {
    kind: 'human', displayName: 'Piyade', weaponR: 'rifle', weaponL: 'none',
    backProp: 'backpack', mount: 'none', siege: 'none', attackMotion: 'rifleFire', tagHeight: 2.12,
  },
  makineli_tufekci: {
    kind: 'human', displayName: 'Makineli Tüfekçi', weaponR: 'mg', weaponL: 'none',
    backProp: 'backpack', mount: 'none', siege: 'none', attackMotion: 'mgFire', tagHeight: 2.14,
  },
};

// Keep stable references so a change of unit type or allegiance can invalidate a live actor.
const SARACEN_GEAR: Partial<Record<UnitTypeId, UnitVisualSpec>> = {
  militia: { ...UNIT_SPECS.militia, weaponR: 'sword' },
  two_handed_swordsman: { ...UNIT_SPECS.two_handed_swordsman, weaponR: 'scimitar' },
  scout_cavalry: { ...UNIT_SPECS.scout_cavalry, weaponL: 'round_shield' },
  elite_skirmisher: { ...UNIT_SPECS.elite_skirmisher, weaponL: 'round_shield' },
};
for (const type of ['man_at_arms', 'long_swordsman', 'champion', 'light_cavalry', 'knight', 'cavalier'] as const) {
  SARACEN_GEAR[type] = { ...UNIT_SPECS[type], weaponR: 'scimitar', weaponL: 'round_shield' };
}

export function getUnitVisualSpec(type: UnitTypeId, civ?: CivId): UnitVisualSpec {
  if (civ === 'saracens') return SARACEN_GEAR[type] ?? UNIT_SPECS[type];
  return UNIT_SPECS[type] ?? DEFAULT_SPEC;
}

/** Returns the 0xRRGGBB player color for a unit's owner. */
export function playerColorNum(player: PlayerState | undefined, ownerId: number): number {
  const idx = player?.colorIndex ?? ownerId;
  return PLAYER_COLORS[((idx % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length].num;
}

/** Returns the CSS hex player color for HUD badges. */
export function playerColorHex(player: PlayerState | undefined, ownerId: number): string {
  const idx = player?.colorIndex ?? ownerId;
  return PLAYER_COLORS[((idx % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length].hex;
}

/** Blends two 0xRRGGBB colors by factor t in [0, 1]. */
export function mixHex(a: number, b: number, t: number): number {
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t));
  const bl = Math.round(lerp(a & 255, b & 255, t));
  return (r << 16) | (g << 8) | bl;
}

/** Builds a rich, team-colored People.ts Person descriptor for any RTS unit. */
export function buildCombatPerson(u: UnitEntity, player: PlayerState | undefined): Person {
  const teamCol = playerColorNum(player, u.ownerId);

  // Turkish villagers keep their iconic hardhat + hi-vis vest; non-Turkish villagers wear team tunic
  if (u.type === 'villager') {
    const base = workerPerson(u.id);
    if (player && player.civ !== 'turkiye') {
      return {
        ...base,
        look: {
          ...base.look,
          outfit: 'm_shirt',
          wear: (base.look.wear ?? []).filter((w) => w !== 'cap_helmet'),
          top: { color: mixHex(teamCol, 0xc8b89a, 0.45), pattern: 0, gloss: 0.08 },
          bottom: { color: 0x42382e, pattern: 0, gloss: 0.06 },
          shoes: { color: 0x3b2a1e, gloss: 0.18 },
        },
      };
    }
    return base;
  }

  // Townsfolk civilians (schoolyard kids, halı saha footballers, strollers)
  if (u.npc?.role === 'yard') return passerBy('okul', u.id, 'kids');
  if (u.npc?.role === 'pitch') {
    const p = passerBy('saha', u.id, 'players');
    const kit = u.npc.style % 2 === 0 ? 0xcc2b30 : 0x2258b8;
    return { ...p, look: { ...p.look, top: { ...p.look.top, color: kit, pattern: 0 } } };
  }
  if (u.npc?.role === 'stroller' || u.type === 'civilian') return passerBy('cadde', u.id, 'mixed');

  const spec = getUnitVisualSpec(u.type, player?.civ);
  const base = person(`unit_${u.id}`, false, u.type === 'monk' ? 60 : 24 + (u.id % 19), 'citizen', spec.displayName);
  if (spec.kind === 'siege' || spec.kind === 'cart') return base;
  return { ...base, look: soldierLook(base.look, u, player, teamCol, spec.kind === 'mounted') };
}

export interface ProjectilePose3D {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** Normalized 3D velocity unit vector along flight direction. */
  dx: number;
  dy: number;
  dz: number;
}

/** Computes exact 3D position and parabolic velocity orientation for a live RTS projectile. */
export function projectilePose3D(
  proj: ProjectileEntity,
  origin: TownOrigin,
  stream: ReadonlyArray<readonly [number, number]>,
  sourceHeight = 1.45,
): ProjectilePose3D {
  const [sx, sy] = tileToCity(proj.startX, proj.startY, origin);
  const [tx, ty] = tileToCity(proj.targetX, proj.targetY, origin);
  const p = clamp(proj.progress, 0, 1);
  const x = lerp(sx, tx, p);
  const y = lerp(sy, ty, p);
  const gzStart = cityGroundZ(sx, sy, stream);
  const gzEnd = cityGroundZ(tx, ty, stream);

  const z0 = gzStart + sourceHeight;
  const z1 = gzEnd + (proj.targetEntityId !== null ? 1.05 : 1.1);
  // Flat bullets & cannonballs stay low; arrows/bolts/trebuchet rocks arc cleanly in metres
  const arcScale =
    proj.type === 'bullet' || proj.type === 'musket_ball'
      ? 0.22
      : proj.type === 'cannonball'
        ? 0.45
        : proj.type === 'bolt'
          ? 0.65
          : 0.85;
  const arcM = proj.arcHeight * METRES_PER_TILE * arcScale;
  const z = lerp(z0, z1, p) + 4 * arcM * p * (1 - p);

  const dxdp = tx - sx;
  const dydp = ty - sy;
  const dzdp = (z1 - z0) + 4 * arcM * (1 - 2 * p);
  const horiz = Math.hypot(dxdp, dydp);
  const len3 = Math.max(1e-4, Math.hypot(horiz, dzdp));
  const yaw = horiz > 1e-4 ? Math.atan2(dydp, dxdp) : 0;
  const pitch = Math.atan2(dzdp, Math.max(1e-4, horiz));
  return {
    x,
    y,
    z,
    yaw,
    pitch,
    dx: dxdp / len3,
    dy: dydp / len3,
    dz: dzdp / len3,
  };
}
