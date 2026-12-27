// Pure unit visual profiles, team-colored Look builders, and 3D ballistic projectile kinematics
// for rendering live RTS battles inside the 3D city view. Zero DOM/WebGL dependencies.
import {
  PLAYER_COLORS,
  type PlayerState,
  type ProjectileEntity,
  type UnitEntity,
  type UnitTypeId,
} from '../core/types';
import { METRES_PER_TILE } from '../town/Town';
import { passerBy, workerPerson, type Person } from './Folk';
import type { Cloth } from './People';
import { clamp, lerp } from './math';
import { cityGroundZ, tileToCity, type TownOrigin } from './cityMath';

export type CombatUnitKind = 'human' | 'mounted' | 'siege' | 'cart';
export type HelmetMeshId = 'none' | 'kettle' | 'great_helm' | 'spiked_helm' | 'turban' | 'modern_helm' | 'kalpak';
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
export type BackPropMeshId = 'none' | 'quiver' | 'cape' | 'backpack';
export type ChestArmorMeshId = 'none' | 'plate' | 'mail' | 'tactical';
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
  helmet: HelmetMeshId;
  weaponR: WeaponRMeshId;
  weaponL: WeaponLMeshId;
  backProp: BackPropMeshId;
  chestArmor: ChestArmorMeshId;
  mount: MountMeshId;
  siege: SiegeMeshId;
  attackMotion: CombatAttackMotion;
  /** True for modern olive/camo Turkish infantry instead of medieval surcoats. */
  modernMilitary?: boolean;
  /** True for high-gloss metal limbs/torso look. */
  armoredTier?: 0 | 1 | 2 | 3;
  /** Approximate visual radius for culling & UI tag height. */
  tagHeight: number;
}

const DEFAULT_SPEC: UnitVisualSpec = {
  kind: 'human',
  displayName: 'Asker',
  helmet: 'kettle',
  weaponR: 'sword',
  weaponL: 'round_shield',
  backProp: 'none',
  chestArmor: 'mail',
  mount: 'none',
  siege: 'none',
  attackMotion: 'slash',
  armoredTier: 1,
  tagHeight: 2.05,
};

const UNIT_SPECS: Record<UnitTypeId, UnitVisualSpec> = {
  villager: {
    kind: 'human', displayName: 'İşçi', helmet: 'none', weaponR: 'none', weaponL: 'none',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'none', attackMotion: 'toolSwing', tagHeight: 2.0,
  },
  civilian: {
    kind: 'human', displayName: 'Vatandaş', helmet: 'none', weaponR: 'none', weaponL: 'none',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'none', attackMotion: 'toolSwing', tagHeight: 1.95,
  },
  monk: {
    kind: 'human', displayName: 'Keşiş', helmet: 'none', weaponR: 'staff', weaponL: 'none',
    backProp: 'cape', chestArmor: 'none', mount: 'none', siege: 'none', attackMotion: 'staffCast', tagHeight: 2.05,
  },
  trade_cart: {
    kind: 'cart', displayName: 'Ticaret Arabası', helmet: 'none', weaponR: 'none', weaponL: 'none',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'cart', attackMotion: 'toolSwing', tagHeight: 2.2,
  },
  militia: {
    kind: 'human', displayName: 'Milis', helmet: 'none', weaponR: 'club', weaponL: 'buckler',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'none', attackMotion: 'slash', armoredTier: 0, tagHeight: 2.05,
  },
  man_at_arms: {
    kind: 'human', displayName: 'Kılıçlı Asker', helmet: 'kettle', weaponR: 'sword', weaponL: 'round_shield',
    backProp: 'none', chestArmor: 'mail', mount: 'none', siege: 'none', attackMotion: 'slash', armoredTier: 1, tagHeight: 2.1,
  },
  long_swordsman: {
    kind: 'human', displayName: 'Uzun Kılıçlı', helmet: 'kettle', weaponR: 'sword', weaponL: 'kite_shield',
    backProp: 'none', chestArmor: 'plate', mount: 'none', siege: 'none', attackMotion: 'slash', armoredTier: 2, tagHeight: 2.12,
  },
  two_handed_swordsman: {
    kind: 'human', displayName: 'Çift Elli Kılıçlı', helmet: 'great_helm', weaponR: 'greatsword', weaponL: 'none',
    backProp: 'cape', chestArmor: 'plate', mount: 'none', siege: 'none', attackMotion: 'slash', armoredTier: 2, tagHeight: 2.15,
  },
  champion: {
    kind: 'human', displayName: 'Şampiyon', helmet: 'great_helm', weaponR: 'greatsword', weaponL: 'kite_shield',
    backProp: 'cape', chestArmor: 'plate', mount: 'none', siege: 'none', attackMotion: 'slash', armoredTier: 3, tagHeight: 2.2,
  },
  spearman: {
    kind: 'human', displayName: 'Mızraklı', helmet: 'kettle', weaponR: 'spear', weaponL: 'none',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'none', attackMotion: 'thrust', armoredTier: 0, tagHeight: 2.1,
  },
  pikeman: {
    kind: 'human', displayName: 'Kargıcı', helmet: 'kettle', weaponR: 'spear', weaponL: 'buckler',
    backProp: 'none', chestArmor: 'mail', mount: 'none', siege: 'none', attackMotion: 'thrust', armoredTier: 1, tagHeight: 2.12,
  },
  halberdier: {
    kind: 'human', displayName: 'Baltalı Kargıcı', helmet: 'great_helm', weaponR: 'halberd', weaponL: 'none',
    backProp: 'cape', chestArmor: 'plate', mount: 'none', siege: 'none', attackMotion: 'thrust', armoredTier: 2, tagHeight: 2.18,
  },
  archer: {
    kind: 'human', displayName: 'Okçu', helmet: 'none', weaponR: 'none', weaponL: 'bow',
    backProp: 'quiver', chestArmor: 'none', mount: 'none', siege: 'none', attackMotion: 'bowDraw', armoredTier: 0, tagHeight: 2.05,
  },
  crossbowman: {
    kind: 'human', displayName: 'Arbaletçi', helmet: 'kettle', weaponR: 'crossbow', weaponL: 'none',
    backProp: 'quiver', chestArmor: 'mail', mount: 'none', siege: 'none', attackMotion: 'crossbowAim', armoredTier: 1, tagHeight: 2.1,
  },
  arbalester: {
    kind: 'human', displayName: 'Ağır Arbaletçi', helmet: 'kettle', weaponR: 'crossbow', weaponL: 'none',
    backProp: 'quiver', chestArmor: 'plate', mount: 'none', siege: 'none', attackMotion: 'crossbowAim', armoredTier: 2, tagHeight: 2.12,
  },
  skirmisher: {
    kind: 'human', displayName: 'Ciritçi', helmet: 'kettle', weaponR: 'javelin', weaponL: 'round_shield',
    backProp: 'quiver', chestArmor: 'none', mount: 'none', siege: 'none', attackMotion: 'javelinThrow', armoredTier: 0, tagHeight: 2.08,
  },
  elite_skirmisher: {
    kind: 'human', displayName: 'Seçkin Ciritçi', helmet: 'kettle', weaponR: 'javelin', weaponL: 'kite_shield',
    backProp: 'quiver', chestArmor: 'mail', mount: 'none', siege: 'none', attackMotion: 'javelinThrow', armoredTier: 1, tagHeight: 2.1,
  },
  longbowman: {
    kind: 'human', displayName: 'Uzun Yaylı Okçu', helmet: 'none', weaponR: 'none', weaponL: 'longbow',
    backProp: 'quiver', chestArmor: 'mail', mount: 'none', siege: 'none', attackMotion: 'bowDraw', armoredTier: 1, tagHeight: 2.12,
  },
  elite_longbowman: {
    kind: 'human', displayName: 'Seçkin Uzun Yaylı', helmet: 'kettle', weaponR: 'none', weaponL: 'longbow',
    backProp: 'quiver', chestArmor: 'mail', mount: 'none', siege: 'none', attackMotion: 'bowDraw', armoredTier: 2, tagHeight: 2.15,
  },
  hand_cannoneer: {
    kind: 'human', displayName: 'Tüfekçi', helmet: 'kettle', weaponR: 'hand_cannon', weaponL: 'none',
    backProp: 'backpack', chestArmor: 'mail', mount: 'none', siege: 'none', attackMotion: 'rifleFire', armoredTier: 1, tagHeight: 2.1,
  },
  scout_cavalry: {
    kind: 'mounted', displayName: 'Keşif Süvarisi', helmet: 'kettle', weaponR: 'sword', weaponL: 'buckler',
    backProp: 'none', chestArmor: 'mail', mount: 'horse', siege: 'none', attackMotion: 'rideSlash', armoredTier: 1, tagHeight: 2.65,
  },
  light_cavalry: {
    kind: 'mounted', displayName: 'Hafif Süvari', helmet: 'spiked_helm', weaponR: 'scimitar', weaponL: 'round_shield',
    backProp: 'cape', chestArmor: 'mail', mount: 'horse', siege: 'none', attackMotion: 'rideSlash', armoredTier: 1, tagHeight: 2.68,
  },
  knight: {
    kind: 'mounted', displayName: 'Şövalye', helmet: 'great_helm', weaponR: 'sword', weaponL: 'kite_shield',
    backProp: 'cape', chestArmor: 'plate', mount: 'armored_horse', siege: 'none', attackMotion: 'rideSlash', armoredTier: 2, tagHeight: 2.78,
  },
  cavalier: {
    kind: 'mounted', displayName: 'Ağır Şövalye', helmet: 'great_helm', weaponR: 'greatsword', weaponL: 'kite_shield',
    backProp: 'cape', chestArmor: 'plate', mount: 'armored_horse', siege: 'none', attackMotion: 'rideSlash', armoredTier: 3, tagHeight: 2.82,
  },
  cavalry_archer: {
    kind: 'mounted', displayName: 'Atlı Okçu', helmet: 'spiked_helm', weaponR: 'none', weaponL: 'bow',
    backProp: 'quiver', chestArmor: 'mail', mount: 'horse', siege: 'none', attackMotion: 'rideBow', armoredTier: 1, tagHeight: 2.65,
  },
  heavy_cavalry_archer: {
    kind: 'mounted', displayName: 'Ağır Atlı Okçu', helmet: 'spiked_helm', weaponR: 'none', weaponL: 'bow',
    backProp: 'quiver', chestArmor: 'plate', mount: 'armored_horse', siege: 'none', attackMotion: 'rideBow', armoredTier: 2, tagHeight: 2.72,
  },
  camel_rider: {
    kind: 'mounted', displayName: 'Develi Süvari', helmet: 'turban', weaponR: 'scimitar', weaponL: 'round_shield',
    backProp: 'none', chestArmor: 'mail', mount: 'camel', siege: 'none', attackMotion: 'rideSlash', armoredTier: 1, tagHeight: 2.82,
  },
  heavy_camel_rider: {
    kind: 'mounted', displayName: 'Ağır Develi Süvari', helmet: 'turban', weaponR: 'scimitar', weaponL: 'round_shield',
    backProp: 'cape', chestArmor: 'plate', mount: 'camel', siege: 'none', attackMotion: 'rideSlash', armoredTier: 2, tagHeight: 2.86,
  },
  mameluke: {
    kind: 'mounted', displayName: 'Memlük', helmet: 'turban', weaponR: 'scimitar', weaponL: 'round_shield',
    backProp: 'cape', chestArmor: 'plate', mount: 'camel', siege: 'none', attackMotion: 'rideSlash', armoredTier: 2, tagHeight: 2.86,
  },
  elite_mameluke: {
    kind: 'mounted', displayName: 'Seçkin Memlük', helmet: 'turban', weaponR: 'scimitar', weaponL: 'round_shield',
    backProp: 'cape', chestArmor: 'plate', mount: 'camel', siege: 'none', attackMotion: 'rideSlash', armoredTier: 3, tagHeight: 2.9,
  },
  battering_ram: {
    kind: 'siege', displayName: 'Koçbaşı', helmet: 'none', weaponR: 'none', weaponL: 'none',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'ram', attackMotion: 'thrust', tagHeight: 2.6,
  },
  capped_ram: {
    kind: 'siege', displayName: 'Zırhlı Koçbaşı', helmet: 'none', weaponR: 'none', weaponL: 'none',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'capped_ram', attackMotion: 'thrust', tagHeight: 2.7,
  },
  mangonel: {
    kind: 'siege', displayName: 'Mancınık', helmet: 'none', weaponR: 'none', weaponL: 'none',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'mangonel', attackMotion: 'slash', tagHeight: 2.8,
  },
  onager: {
    kind: 'siege', displayName: 'Ağır Mancınık', helmet: 'none', weaponR: 'none', weaponL: 'none',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'mangonel', attackMotion: 'slash', tagHeight: 2.9,
  },
  scorpion: {
    kind: 'siege', displayName: 'Akrep Ballista', helmet: 'none', weaponR: 'none', weaponL: 'none',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'scorpion', attackMotion: 'crossbowAim', tagHeight: 2.3,
  },
  bombard_cannon: {
    kind: 'siege', displayName: 'Şahi Topu', helmet: 'none', weaponR: 'none', weaponL: 'none',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'cannon', attackMotion: 'rifleFire', tagHeight: 2.4,
  },
  trebuchet: {
    kind: 'siege', displayName: 'Trabüşe', helmet: 'none', weaponR: 'none', weaponL: 'none',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'trebuchet', attackMotion: 'slash', tagHeight: 5.6,
  },
  poyraz_alp: {
    kind: 'mounted', displayName: 'Poyraz Alp', helmet: 'kalpak', weaponR: 'scimitar', weaponL: 'bow',
    backProp: 'cape', chestArmor: 'plate', mount: 'armored_horse', siege: 'none', attackMotion: 'rideBow', armoredTier: 3, tagHeight: 2.88,
  },
  poyraz_alp_foot: {
    kind: 'human', displayName: 'Poyraz Alp', helmet: 'kalpak', weaponR: 'scimitar', weaponL: 'bow',
    backProp: 'cape', chestArmor: 'plate', mount: 'none', siege: 'none', attackMotion: 'bowDraw', armoredTier: 3, tagHeight: 2.25,
  },
  tokatci: {
    kind: 'human', displayName: 'Tokatçı', helmet: 'none', weaponR: 'none', weaponL: 'none',
    backProp: 'none', chestArmor: 'none', mount: 'none', siege: 'none', attackMotion: 'slapStrike', armoredTier: 0, tagHeight: 2.15,
  },
  piyade: {
    kind: 'human', displayName: 'Piyade', helmet: 'modern_helm', weaponR: 'rifle', weaponL: 'none',
    backProp: 'backpack', chestArmor: 'tactical', mount: 'none', siege: 'none', attackMotion: 'rifleFire', modernMilitary: true, tagHeight: 2.12,
  },
  makineli_tufekci: {
    kind: 'human', displayName: 'Makineli Tüfekçi', helmet: 'modern_helm', weaponR: 'mg', weaponL: 'none',
    backProp: 'backpack', chestArmor: 'tactical', mount: 'none', siege: 'none', attackMotion: 'mgFire', modernMilitary: true, tagHeight: 2.14,
  },
};

export function getUnitVisualSpec(type: UnitTypeId): UnitVisualSpec {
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

  const spec = getUnitVisualSpec(u.type);
  const base = passerBy(`unit_${u.type}`, u.id, 'men');
  const wear = (base.look.wear ?? []).filter((w) => !w.startsWith('cap_') && !w.endsWith('glasses'));

  // Modern Turkish infantry (Piyade / Makineli Tüfekçi)
  if (spec.modernMilitary) {
    const olive = mixHex(0x3a4a36, teamCol, 0.14);
    const darkOlive = 0x2a3428;
    return {
      ...base,
      name: spec.displayName,
      look: {
        ...base.look,
        outfit: 'm_jacket',
        hair: 'm_crop',
        wear,
        top: { color: olive, pattern: 4, scale: 1.6, second: darkOlive, strength: 0.45, gloss: 0.06 },
        top2: { color: 0x2c342a, gloss: 0.06 },
        bottom: { color: darkOlive, pattern: 4, scale: 1.8, second: 0x3f4a38, strength: 0.35, gloss: 0.06 },
        shoes: { color: 0x1b1a18, gloss: 0.25 },
        extra: { color: teamCol, gloss: 0.12 },
      },
    };
  }

  // Monk: long team-colored robe
  if (u.type === 'monk') {
    return {
      ...base,
      name: spec.displayName,
      look: {
        ...base.look,
        outfit: 'h_jacket',
        hair: 'm_bald',
        wear: [...wear, 'be_full'],
        top: { color: mixHex(teamCol, 0x3b2c20, 0.45), pattern: 0, gloss: 0.08 },
        top2: { color: 0xe8d5a8, gloss: 0.1 },
        bottom: { color: mixHex(teamCol, 0x261c14, 0.55), gloss: 0.06 },
        shoes: { color: 0x322218, gloss: 0.2 },
      },
    };
  }

  // Tokatçı: brawny leather-vested Anatolian brawler
  if (u.type === 'tokatci') {
    return {
      ...base,
      name: spec.displayName,
      look: {
        ...base.look,
        size: 1.12,
        outfit: 'h_vest',
        wear: [...wear, 'mo_full'],
        top: { color: mixHex(0x6b3a24, teamCol, 0.35), pattern: 11, gloss: 0.24 },
        top2: { color: 0xebe3d2, gloss: 0.06 },
        bottom: { color: 0x2b2926, gloss: 0.08 },
        shoes: { color: 0x281a12, gloss: 0.3 },
      },
    };
  }

  // Poyraz Alp: ornate Turkish warrior hero
  if (u.type === 'poyraz_alp' || u.type === 'poyraz_alp_foot') {
    return {
      ...base,
      name: spec.displayName,
      look: {
        ...base.look,
        size: 1.08,
        outfit: 'm_jacket',
        hair: 'm_short',
        wear: [...wear, 'mo_full'],
        top: { color: mixHex(0x9e1f24, teamCol, 0.35), pattern: 0, gloss: 0.32 },
        top2: { color: 0xd4af37, gloss: 0.72 },
        bottom: { color: 0x292522, gloss: 0.14 },
        shoes: { color: 0x2c1a10, gloss: 0.45 },
      },
    };
  }

  // Medieval military units: scale outfit & steel sheen by armorTier + vivid player team color!
  const tier = spec.armoredTier ?? 1;
  const steelCol = tier >= 3 ? 0xcad2dc : tier === 2 ? 0x9aa4b0 : 0x6f7882;
  let outfit = 'm_jacket';
  let top: Cloth;
  let top2: Cloth;
  let bottom: Cloth;
  let shoes: Cloth;

  if (tier === 0) {
    // Light levy / archer / skirmisher: team tunic + leather/cloth trousers
    outfit = spec.weaponL === 'bow' || spec.weaponL === 'longbow' ? 'm_hoodie' : 'm_vest';
    top = { color: mixHex(teamCol, 0x5c4a38, 0.22), pattern: 0, gloss: 0.1 };
    top2 = { color: 0xd8ccb4, gloss: 0.08 };
    bottom = { color: 0x3b352e, pattern: 0, gloss: 0.08 };
    shoes = { color: 0x3a2618, gloss: 0.25 };
  } else if (tier === 1) {
    // Chainmail + team surcoat
    outfit = 'm_vest';
    top = { color: teamCol, pattern: 1, scale: 2.2, second: steelCol, strength: 0.35, gloss: 0.25 };
    top2 = { color: steelCol, pattern: 1, gloss: 0.55 };
    bottom = { color: 0x3a3e46, gloss: 0.18 };
    shoes = { color: 0x2a1f18, gloss: 0.35 };
  } else if (tier === 2) {
    // Heavy steel plate + team tabard
    outfit = 'm_jacket';
    top = { color: mixHex(steelCol, teamCol, 0.48), pattern: 0, gloss: 0.62 };
    top2 = { color: teamCol, gloss: 0.22 };
    bottom = { color: mixHex(steelCol, 0x2a2f36, 0.35), gloss: 0.52 };
    shoes = { color: 0x454c54, gloss: 0.65 };
  } else {
    // Elite champion / heavy knight / elite mameluke: bright polished steel + rich team color + gold trim
    outfit = 'm_jacket';
    top = { color: mixHex(steelCol, teamCol, 0.42), pattern: 0, gloss: 0.78 };
    top2 = { color: 0xd9b648, gloss: 0.8 };
    bottom = { color: mixHex(steelCol, 0x242830, 0.28), gloss: 0.68 };
    shoes = { color: 0x525a64, gloss: 0.78 };
  }

  // Hide hair under closed helmets so hair never pokes through steel
  const hasHelm = spec.helmet !== 'none';
  return {
    ...base,
    name: spec.displayName,
    look: {
      ...base.look,
      outfit,
      hair: hasHelm ? 'm_bald' : base.look.hair,
      wear,
      top,
      top2,
      bottom,
      shoes,
      extra: { color: teamCol, gloss: 0.25 },
    },
  };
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
