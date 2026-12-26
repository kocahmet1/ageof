// Interactive Age of Empires II Civilization & Technology Tree Modal

import type { IGameEngine, ISoundEngine } from '../core/contracts';
import type {
  AgeId,
  BuildingTypeId,
  CivId,
  ResourceCost,
  TechId,
  UnitTypeId,
} from '../core/types';
import { AGE_NAMES } from '../core/types';
import {
  BUILDINGS,
  CIVS,
  TECHS,
  UNITS,
  getBuildingDisplayName,
  isBuildingAvailableToCiv,
  isPostImperialConfig,
  isTechAvailableToCiv,
  isUnitAvailableToCiv,
} from '../sim/GameData';
import { BUILDING_SPRITE_MANIFEST, UNIT_SPRITE_MANIFEST } from '../assets/SpriteManifest';

type NodeStatus = 'researched' | 'available' | 'locked' | 'unavailable';

interface TechTreeItem {
  kind: 'unit' | 'building' | 'tech';
  id: string;
  age: AgeId;
  name: string;
  description: string;
  cost: ResourceCost;
  statsLine?: string;
  requiresLine?: string;
  iconImg?: string;
  iconSvg?: string;
  status: NodeStatus;
}

interface TechTreeGroupSpec {
  id: string;
  title: string;
  buildingIcon: BuildingTypeId;
  buildings?: BuildingTypeId[];
  units?: UnitTypeId[];
  techs?: TechId[];
}

const GROUP_SPECS: TechTreeGroupSpec[] = [
  {
    id: 'town_center',
    title: 'Town Center',
    buildingIcon: 'town_center',
    buildings: ['town_center'],
    units: ['villager', 'poyraz_alp', 'tokatci'],
    techs: ['feudal_age', 'castle_age', 'imperial_age', 'loom', 'wheelbarrow', 'hand_cart', 'town_watch', 'town_patrol'],
  },
  {
    id: 'economy',
    title: 'Economy & Trade',
    buildingIcon: 'mill',
    buildings: ['house', 'mill', 'farm', 'lumber_camp', 'mining_camp', 'market'],
    units: ['trade_cart'],
    techs: [
      'horse_collar',
      'heavy_plow',
      'crop_rotation',
      'double_bit_axe',
      'bow_saw',
      'two_man_saw',
      'gold_mining',
      'gold_shaft_mining',
      'stone_mining',
      'stone_shaft_mining',
    ],
  },
  {
    id: 'barracks',
    title: 'Barracks',
    buildingIcon: 'barracks',
    buildings: ['barracks'],
    units: [
      'militia',
      'man_at_arms',
      'long_swordsman',
      'two_handed_swordsman',
      'champion',
      'spearman',
      'pikeman',
      'halberdier',
    ],
    techs: ['supplies', 'squires', 'arson'],
  },
  {
    id: 'archery_range',
    title: 'Archery Range',
    buildingIcon: 'archery_range',
    buildings: ['archery_range'],
    units: [
      'archer',
      'crossbowman',
      'arbalester',
      'skirmisher',
      'elite_skirmisher',
      'cavalry_archer',
      'heavy_cavalry_archer',
      'hand_cannoneer',
    ],
    techs: ['thumb_ring'],
  },
  {
    id: 'stable',
    title: 'Stable',
    buildingIcon: 'stable',
    buildings: ['stable'],
    units: [
      'scout_cavalry',
      'light_cavalry',
      'knight',
      'cavalier',
      'camel_rider',
      'heavy_camel_rider',
    ],
    techs: ['bloodlines', 'husbandry'],
  },
  {
    id: 'blacksmith',
    title: 'Blacksmith',
    buildingIcon: 'blacksmith',
    buildings: ['blacksmith'],
    techs: [
      'forging',
      'iron_casting',
      'blast_furnace',
      'scale_mail_armor',
      'chain_mail_armor',
      'plate_mail_armor',
      'scale_barding_armor',
      'chain_barding_armor',
      'plate_barding_armor',
      'fletching',
      'bodkin_arrow',
      'bracer',
      'padded_archer_armor',
      'leather_archer_armor',
      'ring_archer_armor',
    ],
  },
  {
    id: 'siege_workshop',
    title: 'Siege Workshop',
    buildingIcon: 'siege_workshop',
    buildings: ['siege_workshop'],
    units: ['battering_ram', 'capped_ram', 'mangonel', 'onager', 'scorpion', 'bombard_cannon'],
    techs: ['capped_ram_upgrade', 'onager_upgrade'],
  },
  {
    id: 'monastery',
    title: 'Monastery',
    buildingIcon: 'monastery',
    buildings: ['monastery'],
    units: ['monk'],
    techs: ['sanctity', 'fervor', 'redemption', 'illumination'],
  },
  {
    id: 'university',
    title: 'University',
    buildingIcon: 'university',
    buildings: ['university'],
    techs: [
      'masonry',
      'architecture',
      'murder_holes',
      'ballistics',
      'chemistry',
      'guard_tower_upgrade',
      'keep_upgrade',
      'bombard_tower_tech',
      'siege_engineers',
    ],
  },
  {
    id: 'castle',
    title: 'Castle & Defenses',
    buildingIcon: 'castle',
    buildings: [
      'outpost',
      'palisade_wall',
      'watch_tower',
      'stone_wall',
      'gate',
      'castle',
      'guard_tower',
      'keep',
      'bombard_tower',
      'wonder',
    ],
    units: ['longbowman', 'elite_longbowman', 'mameluke', 'elite_mameluke', 'trebuchet'],
    techs: ['yeomen', 'warwolf', 'zealotry', 'counterweights', 'conscription', 'hoardings'],
  },
];

const AGES: AgeId[] = [0, 1, 2, 3];

export class TechTreeModal {
  private host: HTMLElement;
  private sound: ISoundEngine;
  private onCloseCallback?: () => void;

  private backdropEl: HTMLElement;
  private tooltipEl: HTMLElement;
  private civBannerEl: HTMLElement;
  private gridBodyEl: HTMLElement;
  private tabButtons = new Map<CivId, HTMLButtonElement>();

  private currentCiv: CivId = 'britons';
  private engine: IGameEngine | null = null;
  private openState = false;

  constructor(host: HTMLElement, sound: ISoundEngine, onClose?: () => void) {
    this.host = host;
    this.sound = sound;
    this.onCloseCallback = onClose;

    this.backdropEl = document.createElement('div');
    this.backdropEl.className = 'aoe-modal-backdrop aoe-hidden';
    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) {
        this.close();
      }
    });

    const modal = document.createElement('div');
    modal.className = 'aoe-ttree-modal aoe-wood-panel';
    this.backdropEl.appendChild(modal);

    // Header
    const header = document.createElement('div');
    header.className = 'aoe-modal-header';

    const title = document.createElement('h2');
    title.className = 'aoe-modal-title';
    title.textContent = 'Technology Tree';

    const tabsWrap = document.createElement('div');
    tabsWrap.className = 'aoe-civ-tabs';

    for (const civId of ['turkiye', 'britons', 'saracens'] as CivId[]) {
      const civ = CIVS[civId];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'aoe-civ-tab';
      btn.innerHTML = `<span class="aoe-color-dot" style="background:${civ.emblemColor}"></span><span>${civ.name}</span>`;
      btn.addEventListener('click', () => {
        this.selectCiv(civId);
        this.sound.play({ sound: 'ui_click' });
      });
      this.tabButtons.set(civId, btn);
      tabsWrap.appendChild(btn);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'aoe-btn';
    closeBtn.textContent = 'Close (Esc)';
    closeBtn.addEventListener('click', () => {
      this.sound.play({ sound: 'ui_click' });
      this.close();
    });

    header.appendChild(title);
    header.appendChild(tabsWrap);
    header.appendChild(closeBtn);
    modal.appendChild(header);

    // Civ Summary Banner
    this.civBannerEl = document.createElement('div');
    this.civBannerEl.className = 'aoe-ttree-civ-banner';
    modal.appendChild(this.civBannerEl);

    // Main Scrollable Grid Body
    this.gridBodyEl = document.createElement('div');
    this.gridBodyEl.className = 'aoe-ttree-body aoe-scroll';
    modal.appendChild(this.gridBodyEl);

    // Floating Tooltip
    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'aoe-tooltip aoe-hidden';

    this.host.appendChild(this.backdropEl);
    this.host.appendChild(this.tooltipEl);
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(civ?: CivId, engine?: IGameEngine | null): void {
    this.engine = engine ?? null;
    if (civ) {
      this.currentCiv = civ;
    } else if (this.engine) {
      const human = this.engine.players[this.engine.humanPlayerId];
      if (human) this.currentCiv = human.civ;
    }
    this.openState = true;
    this.backdropEl.classList.remove('aoe-hidden');
    this.render();
  }

  public close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.backdropEl.classList.add('aoe-hidden');
    this.hideTooltip();
    this.onCloseCallback?.();
  }

  public selectCiv(civ: CivId): void {
    this.currentCiv = civ;
    this.render();
  }

  public destroy(): void {
    this.backdropEl.remove();
    this.tooltipEl.remove();
  }

  private getBuildingSprite(buildingId: BuildingTypeId, civ: CivId): string {
    const entry = BUILDING_SPRITE_MANIFEST[buildingId];
    const arch = CIVS[civ].architecture;
    return entry.archVariants?.[arch] ?? entry.baseUrl;
  }

  private render(): void {
    for (const [cid, btn] of this.tabButtons.entries()) {
      btn.classList.toggle('is-active', cid === this.currentCiv);
    }

    const civ = CIVS[this.currentCiv];
    const uniqueUnit = UNITS[civ.uniqueUnit];
    const castleUT = TECHS[civ.castleUniqueTech];
    const impUT = TECHS[civ.imperialUniqueTech];

    // Check if we are inspecting the live human player's civ
    const humanPlayer =
      this.engine && this.engine.players[this.engine.humanPlayerId]?.civ === this.currentCiv
        ? this.engine.players[this.engine.humanPlayerId]
        : null;

    const archLabel =
      civ.architecture === 'west_europe'
        ? 'Western European'
        : civ.architecture === 'middle_east'
          ? 'Middle Eastern'
          : 'Contemporary Anatolian';
    this.civBannerEl.innerHTML = `
      <div class="aoe-ttree-civ-id">
        <h3>${civ.name}</h3>
        <div class="aoe-ttree-civ-sub">${civ.subtitle} · ${archLabel}</div>
        <div class="aoe-ttree-legend">
          ${humanPlayer ? '<span class="aoe-legend-chip st-researched">Researched</span>' : ''}
          <span class="aoe-legend-chip st-available">Available</span>
          ${humanPlayer ? '<span class="aoe-legend-chip st-locked">Age Locked</span>' : ''}
          <span class="aoe-legend-chip st-unavailable">Unavailable ✕</span>
        </div>
      </div>
      <div class="aoe-ttree-bonuses">
        <ul>
          ${civ.bonuses.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
        </ul>
        <div class="aoe-ttree-team">Team Bonus: ${escapeHtml(civ.teamBonus)}</div>
      </div>
      <div class="aoe-ttree-uniques">
        <div class="aoe-ttree-unique-row">
          <img src="${UNIT_SPRITE_MANIFEST[civ.uniqueUnit].baseUrl}" alt="${uniqueUnit.name}" />
          <div>
            <div style="font-weight:700;color:var(--gold-pale);">Unique Unit: ${uniqueUnit.name}</div>
            <div style="font-size:11.5px;color:var(--parchment-aged);">${
              civ.id === 'turkiye'
                ? 'Trained at Karakol'
                : `Trained at Castle · Upgrades to ${UNITS[civ.eliteUniqueUnit].name}`
            }</div>
          </div>
        </div>
        <div style="font-size:12px;color:var(--parchment-light);">
          <strong style="color:var(--gold-bright);">Castle Tech:</strong> ${castleUT.name} — ${escapeHtml(castleUT.description)}
        </div>
        <div style="font-size:12px;color:var(--parchment-light);">
          <strong style="color:var(--gold-bright);">Imperial Tech:</strong> ${impUT.name} — ${escapeHtml(impUT.description)}
        </div>
      </div>
    `;

    // Build Age Column Header + Groups
    this.gridBodyEl.innerHTML = '';

    const ageHeader = document.createElement('div');
    ageHeader.className = 'aoe-ttree-age-header';
    ageHeader.innerHTML = `
      <div class="aoe-ttree-age-col-title">Structure</div>
      <div class="aoe-ttree-age-col-title">I · Dark Age</div>
      <div class="aoe-ttree-age-col-title">II · Feudal Age</div>
      <div class="aoe-ttree-age-col-title">III · Castle Age</div>
      <div class="aoe-ttree-age-col-title">IV · Imperial Age</div>
    `;
    this.gridBodyEl.appendChild(ageHeader);

    const allTechs = this.engine ? isPostImperialConfig(this.engine.config) : false;

    const activeGroups: TechTreeGroupSpec[] =
      this.currentCiv === 'turkiye'
        ? [
            {
              id: 'tr_belediye',
              title: 'Belediye & Konut',
              buildingIcon: 'town_center',
              buildings: [
                'town_center',
                'mustakil_ev',
                'konak_ev',
                'apartman_eski',
                'apartman_carsi',
                'apartman_orta',
                'apartman_modern',
                'insaat_binasi',
              ],
              units: ['villager'],
              techs: ['loom', 'wheelbarrow', 'hand_cart', 'town_watch', 'town_patrol'],
            },
            {
              id: 'tr_kamu',
              title: 'Meydan, Kamu & Altyapı',
              buildingIcon: 'hukumet_konagi',
              buildings: [
                'hukumet_konagi',
                'ilkokul',
                'mahalle_camii',
                'saat_kulesi',
                'meydan_havuzu',
                'su_deposu',
                'tren_istasyonu',
                'tmo_silo',
              ],
              techs: ['masonry', 'architecture', 'sanctity', 'fervor', 'illumination'],
            },
            {
              id: 'tr_ticaret',
              title: 'Esnaf, Pazar & Sanayi',
              buildingIcon: 'pazar_yeri',
              buildings: ['esnaf_dukkani', 'pazar_yeri', 'is_merkezi', 'avm', 'cay_bahcesi', 'sanayi_atolyesi'],
              techs: ['horse_collar', 'heavy_plow', 'crop_rotation', 'double_bit_axe', 'bow_saw', 'two_man_saw', 'gold_mining', 'gold_shaft_mining', 'stone_mining', 'stone_shaft_mining'],
            },
            {
              id: 'tr_guvenlik',
              title: 'Karakol & Savunma',
              buildingIcon: 'karakol',
              buildings: ['karakol', 'nobet_kulesi', 'stone_wall', 'gate'],
              units: ['piyade', 'makineli_tufekci'],
              techs: ['fletching', 'bodkin_arrow', 'bracer', 'padded_archer_armor', 'leather_archer_armor', 'ring_archer_armor', 'ballistics', 'conscription'],
            },
          ]
        : GROUP_SPECS;

    for (const group of activeGroups) {
      const itemsByAge: Record<AgeId, TechTreeItem[]> = { 0: [], 1: [], 2: [], 3: [] };

      // 1. Buildings
      for (const bId of group.buildings ?? []) {
        const b = BUILDINGS[bId];
        if (!b || !isBuildingAvailableToCiv(this.currentCiv, bId)) continue;
        let status: NodeStatus = 'available';
        if (b.requiredTech && !isTechAvailableToCiv(this.currentCiv, b.requiredTech, allTechs)) {
          status = 'unavailable';
        } else if (humanPlayer) {
          const hasUpgrade = !b.requiredTech || humanPlayer.researchedTechs.includes(b.requiredTech);
          if (b.requiredTech && humanPlayer.researchedTechs.includes(b.requiredTech)) {
            status = 'researched';
          } else if (humanPlayer.age < b.age || !hasUpgrade) {
            status = 'locked';
          } else {
            status = 'available';
          }
        }
        const stats: string[] = [`HP ${b.hp}`, `Armor ${b.meleeArmor}/${b.pierceArmor}`];
        if (b.attack) stats.push(`Atk ${b.attack}`, `Rng ${b.range ?? 0}`);
        if (b.popProvided) stats.push(`+${b.popProvided} Pop`);

        const bReqs: string[] = [];
        if (!allTechs && b.requiresBuilding && BUILDINGS[b.requiresBuilding]) {
          bReqs.push(BUILDINGS[b.requiresBuilding].name);
        }
        if (b.requiredTech && TECHS[b.requiredTech]) {
          bReqs.push(TECHS[b.requiredTech].name);
        }

        itemsByAge[b.age].push({
          kind: 'building',
          id: bId,
          age: b.age,
          name: getBuildingDisplayName(bId, this.currentCiv),
          description: b.description,
          cost: b.cost,
          statsLine: stats.join(' · '),
          requiresLine: bReqs.length > 0 ? `Requires ${bReqs.join(' & ')}` : undefined,
          iconImg: this.getBuildingSprite(bId, this.currentCiv),
          status,
        });
      }

      // 2. Units
      for (const uId of group.units ?? []) {
        const u = UNITS[uId];
        if (!u) continue;
        // Hide the OTHER civilization's exclusive unique units (keep shared disabled units so Red X is educational!)
        if (u.isUniqueTo && u.isUniqueTo !== this.currentCiv) continue;

        const avail = isUnitAvailableToCiv(this.currentCiv, uId, allTechs);
        let status: NodeStatus;
        if (!avail) {
          status = 'unavailable';
        } else if (humanPlayer) {
          if (u.requiredTech && humanPlayer.researchedTechs.includes(u.requiredTech)) {
            status = 'researched';
          } else if (humanPlayer.age < u.age || (u.requiredTech && !humanPlayer.researchedTechs.includes(u.requiredTech))) {
            status = 'locked';
          } else {
            status = 'available';
          }
        } else {
          status = 'available';
        }

        const stats: string[] = [
          `HP ${u.hp}`,
          `Atk ${u.attack}`,
          `Arm ${u.meleeArmor}/${u.pierceArmor}`,
        ];
        if (u.range > 1.2) stats.push(`Rng ${u.range}`);
        stats.push(`Spd ${u.speed.toFixed(1)}`);

        itemsByAge[u.age].push({
          kind: 'unit',
          id: uId,
          age: u.age,
          name: u.name,
          description: u.description,
          cost: u.cost,
          statsLine: stats.join(' · '),
          requiresLine: u.requiredTech ? `Requires ${TECHS[u.requiredTech].name} upgrade` : undefined,
          iconImg: UNIT_SPRITE_MANIFEST[uId].baseUrl,
          status,
        });
      }

      // 3. Technologies
      for (const tId of group.techs ?? []) {
        const t = TECHS[tId];
        if (!t) continue;
        // Hide the other civ's exclusive unique techs
        if (t.exclusiveTo && t.exclusiveTo !== this.currentCiv) continue;

        const avail = isTechAvailableToCiv(this.currentCiv, tId, allTechs);
        let status: NodeStatus;
        if (!avail) {
          status = 'unavailable';
        } else if (humanPlayer) {
          if (humanPlayer.researchedTechs.includes(tId)) {
            status = 'researched';
          } else if (humanPlayer.age < t.age || (t.requiresTech && !humanPlayer.researchedTechs.includes(t.requiresTech))) {
            status = 'locked';
          } else {
            status = 'available';
          }
        } else {
          status = 'available';
        }

        const iconImg = t.upgradesUnitTo
          ? UNIT_SPRITE_MANIFEST[t.upgradesUnitTo].baseUrl
          : t.upgradesBuildingTo
            ? this.getBuildingSprite(t.upgradesBuildingTo, this.currentCiv)
            : tId === 'bombard_tower_tech'
              ? this.getBuildingSprite('bombard_tower', this.currentCiv)
              : undefined;

        itemsByAge[t.age].push({
          kind: 'tech',
          id: tId,
          age: t.age,
          name: t.name,
          description: t.description,
          cost: t.cost,
          statsLine: `Research time: ${t.researchTime}s`,
          requiresLine: t.requiresTech ? `Requires ${TECHS[t.requiresTech].name}` : undefined,
          iconImg,
          iconSvg: iconImg ? undefined : getTechGlyphSvg(tId),
          status,
        });
      }

      // Render group row
      const groupEl = document.createElement('div');
      groupEl.className = 'aoe-ttree-group';

      const labelEl = document.createElement('div');
      labelEl.className = 'aoe-ttree-group-label';
      labelEl.innerHTML = `
        <img src="${this.getBuildingSprite(group.buildingIcon, this.currentCiv)}" alt="${group.title}" />
        <div class="aoe-ttree-group-name">${group.title}</div>
      `;
      groupEl.appendChild(labelEl);

      for (const age of AGES) {
        const cell = document.createElement('div');
        cell.className = 'aoe-ttree-age-cell';

        for (const item of itemsByAge[age]) {
          const nodeEl = document.createElement('div');
          nodeEl.className = `aoe-ttree-node kind-${item.kind} st-${item.status}`;
          const iconHtml = item.iconImg
            ? `<img src="${item.iconImg}" alt="${escapeHtml(item.name)}" />`
            : item.iconSvg ?? '';

          nodeEl.innerHTML = `
            <div class="aoe-ttree-node-icon">${iconHtml}</div>
            <div class="aoe-ttree-node-info">
              <div class="aoe-ttree-node-name">${escapeHtml(item.name)}</div>
              <div class="aoe-ttree-node-type">${item.kind}</div>
            </div>
            ${item.status === 'researched' ? '<span class="aoe-ttree-check" title="Researched">✓</span>' : ''}
            ${item.status === 'unavailable' ? '<div class="aoe-ttree-x"></div>' : ''}
          `;

          nodeEl.addEventListener('pointerenter', (e) => this.showTooltip(item, e));
          nodeEl.addEventListener('pointermove', (e) => this.positionTooltip(e.clientX, e.clientY));
          nodeEl.addEventListener('pointerleave', () => this.hideTooltip());

          cell.appendChild(nodeEl);
        }

        groupEl.appendChild(cell);
      }

      this.gridBodyEl.appendChild(groupEl);
    }
  }

  private showTooltip(item: TechTreeItem, e: PointerEvent): void {
    const costParts: string[] = [];
    if (item.cost.wood) costParts.push(`<span class="aoe-tt-cost">Wood: ${item.cost.wood}</span>`);
    if (item.cost.food) costParts.push(`<span class="aoe-tt-cost">Food: ${item.cost.food}</span>`);
    if (item.cost.gold) costParts.push(`<span class="aoe-tt-cost">Gold: ${item.cost.gold}</span>`);
    if (item.cost.stone) costParts.push(`<span class="aoe-tt-cost">Stone: ${item.cost.stone}</span>`);

    let statusHtml = '';
    if (item.status === 'researched') {
      statusHtml = `<div class="aoe-tt-status is-researched">Researched / Unlocked</div>`;
    } else if (item.status === 'unavailable') {
      statusHtml = `<div class="aoe-tt-status is-unavailable">Unavailable to ${CIVS[this.currentCiv].name}</div>`;
    } else if (item.status === 'locked') {
      statusHtml = `<div class="aoe-tt-req">Locked · Available in ${AGE_NAMES[item.age]}${item.requiresLine ? ` · ${item.requiresLine}` : ''}</div>`;
    }

    this.tooltipEl.innerHTML = `
      <div class="aoe-tt-head">
        <span class="aoe-tt-title">${escapeHtml(item.name)}</span>
        <span class="aoe-tt-hotkey">${AGE_NAMES[item.age]}</span>
      </div>
      ${costParts.length > 0 ? `<div class="aoe-tt-costs">${costParts.join('')}</div>` : ''}
      <div class="aoe-tt-desc">${escapeHtml(item.description)}</div>
      ${item.statsLine ? `<div class="aoe-tt-stats">${escapeHtml(item.statsLine)}</div>` : ''}
      ${item.requiresLine && item.status !== 'locked' ? `<div style="margin-top:4px;font-size:11.5px;color:#5b462b;">${escapeHtml(item.requiresLine)}</div>` : ''}
      ${statusHtml}
    `;
    this.tooltipEl.classList.remove('aoe-hidden');
    this.positionTooltip(e.clientX, e.clientY);
  }

  private positionTooltip(clientX: number, clientY: number): void {
    const pad = 14;
    const rect = this.tooltipEl.getBoundingClientRect();
    let left = clientX + 16;
    let top = clientY + 14;
    if (left + rect.width + pad > window.innerWidth) {
      left = Math.max(pad, clientX - rect.width - 16);
    }
    if (top + rect.height + pad > window.innerHeight) {
      top = Math.max(pad, clientY - rect.height - 14);
    }
    this.tooltipEl.style.left = `${left}px`;
    this.tooltipEl.style.top = `${top}px`;
  }

  private hideTooltip(): void {
    this.tooltipEl.classList.add('aoe-hidden');
  }
}

export function getTechGlyphSvg(techId: TechId): string {
  if (techId === 'feudal_age' || techId === 'castle_age' || techId === 'imperial_age') {
    return `<svg viewBox="0 0 24 24" fill="none"><path d="M4 17h16l-1.5-9-4.5 3.5L12 5l-2 6.5L5.5 8 4 17z" fill="#e5c15d" stroke="#fff3c4" stroke-width="1.3"/><rect x="4" y="18.5" width="16" height="2.2" rx="1" fill="#c8962e"/></svg>`;
  }
  if (techId === 'yeomen' || techId === 'warwolf' || techId === 'zealotry' || techId === 'counterweights') {
    return `<svg viewBox="0 0 24 24" fill="none"><path d="M12 2.5L15 8.5L21.5 9.5L16.8 14L18 20.5L12 17.3L6 20.5L7.2 14L2.5 9.5L9 8.5L12 2.5Z" fill="#e5c15d" stroke="#fef3c7" stroke-width="1.2"/></svg>`;
  }
  if (techId.includes('armor') || techId.includes('barding') || techId === 'loom' || techId === 'hoardings') {
    return `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3l7 3v6c0 4.6-3 7.8-7 9-4-1.2-7-4.4-7-9V6l7-3z" fill="#94a3b8" stroke="#e2e8f0" stroke-width="1.4"/><path d="M12 5v14" stroke="#475569" stroke-width="1.4"/></svg>`;
  }
  if (techId.includes('forging') || techId.includes('iron_casting') || techId.includes('blast_furnace') || techId === 'arson') {
    return `<svg viewBox="0 0 24 24" fill="none"><path d="M18.5 3.5l2 2-10 10-3 1 1-3 10-10z" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1.2"/><path d="M6.5 14.5l3 3M4 20l3.5-3.5" stroke="#e5c15d" stroke-width="2" stroke-linecap="round"/></svg>`;
  }
  if (techId.includes('fletching') || techId.includes('bodkin') || techId.includes('bracer') || techId === 'thumb_ring' || techId === 'ballistics') {
    return `<svg viewBox="0 0 24 24" fill="none"><path d="M5 19L19 5M19 5h-5.5M19 5v5.5" stroke="#f6e2a1" stroke-width="1.9" stroke-linecap="round"/><path d="M4 16l4 4" stroke="#ef4444" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  }
  if (techId.includes('axe') || techId.includes('saw')) {
    return `<svg viewBox="0 0 24 24" fill="none"><path d="M6 19L17 8" stroke="#b47b3e" stroke-width="2.4" stroke-linecap="round"/><path d="M13 5c3.5 0 6 2.5 6 6l-5-1-1-5z" fill="#cbd5e1" stroke="#64748b" stroke-width="1.2"/></svg>`;
  }
  if (techId.includes('mining')) {
    return `<svg viewBox="0 0 24 24" fill="none"><path d="M6 19l9-9" stroke="#b47b3e" stroke-width="2.3" stroke-linecap="round"/><path d="M9 5c4-1 8 1 10 5l-3 1c-1.5-2.5-4-3.5-7-3V5z" fill="#e5c15d" stroke="#7a5c22" stroke-width="1.1"/></svg>`;
  }
  if (techId.includes('horse_collar') || techId.includes('plow') || techId.includes('crop')) {
    return `<svg viewBox="0 0 24 24" fill="none"><path d="M12 20V6M12 10c-3-2-6-1.5-7 1 2.5 1.5 5 1 7-1zm0 3c3-2 6-1.5 7 1-2.5 1.5-5 1-7-1zM12 6c-2-2.5 0-4 0-4s2 1.5 0 4z" fill="#eab308" stroke="#fef08a" stroke-width="1"/></svg>`;
  }
  if (techId.includes('sanctity') || techId.includes('fervor') || techId.includes('redemption') || techId.includes('illumination')) {
    return `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3v18M7 8h10" stroke="#f6e2a1" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="8" r="3" stroke="#e5c15d" stroke-width="1.2"/></svg>`;
  }
  if (techId === 'chemistry') {
    return `<svg viewBox="0 0 24 24" fill="none"><path d="M9 3h6M10 3v5l-5 9a2 2 0 001.7 3h10.6a2 2 0 001.7-3l-5-9V3" stroke="#f6e2a1" stroke-width="1.6" fill="rgba(239,68,68,0.4)"/></svg>`;
  }
  if (techId === 'bombard_tower_tech') {
    return `<svg viewBox="0 0 24 24" fill="none"><path d="M7 20V9h10v11H7z" fill="#78716c" stroke="#e7e5e4" stroke-width="1.3"/><path d="M6 9V6h3v2h2V6h2v2h2V6h3v3H6z" fill="#a8a29e" stroke="#e7e5e4" stroke-width="1.1"/><circle cx="12" cy="14" r="2.2" fill="#f97316" stroke="#fef08a" stroke-width="1"/></svg>`;
  }
  if (techId === 'masonry' || techId === 'architecture' || techId === 'murder_holes' || techId === 'siege_engineers') {
    return `<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="6" width="18" height="14" rx="1" fill="#78716c" stroke="#e7e5e4" stroke-width="1.2"/><path d="M3 11h18M3 15.5h18M9 6v5M15 6v5M12 11v4.5M8 15.5V20M16 15.5V20" stroke="#292524" stroke-width="1.2"/></svg>`;
  }
  // Default scroll/cog tech glyph
  return `<svg viewBox="0 0 24 24" fill="none"><rect x="5" y="4" width="14" height="16" rx="2" fill="#e8d8b4" stroke="#c8a24b" stroke-width="1.4"/><path d="M8 9h8M8 12.5h8M8 16h5" stroke="#5b462b" stroke-width="1.5" stroke-linecap="round"/></svg>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
