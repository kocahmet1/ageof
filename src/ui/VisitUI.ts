// Sending a worker into a shop, a café, home: the little cards on the map, the walk there, the way in and out.
import type { IGameEngine, ISoundEngine } from '../core/contracts';
import type { UnitEntity } from '../core/types';
import type { IPixiRenderer } from '../render/RendererContract';
import { findPlace, placesOf, type PlaceKind, type TownPlace } from '../town/Places';
import type { InsideView } from '../inside/Inside';
import { workerPerson } from '../inside/Folk';
import { getUnitVisualSpec } from '../inside/combatProfiles';
import { graphics } from '../render/GraphicsSettings';
import { hourAt, nightAt } from '../sim/DayCycle';

const ICON: Record<PlaceKind, string> = { ev: '🏠', kahve: '☕', kafe: '🧁', bakkal: '🛒', firin: '🥖', manav: '🍅', bahce: '🌳', pazar: '🧺', saha: '🏀', halisaha: '⚽' };
const TO: Record<PlaceKind, string> = { ev: 'eve', kahve: 'kıraathaneye', kafe: 'kafeye', bakkal: 'bakkala', firin: 'fırına', manav: 'manava', bahce: 'çay bahçesine', pazar: 'pazara', saha: 'basketbol sahasına', halisaha: 'halı sahaya' };
/** Close enough to see his face on the way. */
const FOLLOW_ZOOM = 2.4;

function isControllableFpsUnit(u: UnitEntity, humanId: number): boolean {
  if (u.ownerId !== humanId || u.hp <= 0 || u.garrisonedInId !== null || u.npc || u.type === 'civilian' || u.visit?.inside) {
    return false;
  }
  const spec = getUnitVisualSpec(u.type);
  return spec.kind === 'human' || spec.kind === 'mounted';
}

export class VisitUI {
  private readonly card = document.createElement('div');
  private readonly chip = document.createElement('div');
  private readonly streetBtn = document.createElement('button');
  private view: InsideView | null = null;
  private loading: Promise<InsideView | null> | null = null;
  /** The worker the camera is with, or whose arrival opens the door for the player too. */
  private watching: number | null = null;
  private following = false;
  private state = '';
  private chipState = '';
  private popup: { places: readonly TownPlace[]; worker: number | null; x: number; y: number } | null = null;
  private picking: TownPlace | null = null;
  private timer = 0;

  constructor(
    private readonly ui: HTMLElement, private readonly host: HTMLElement, private readonly sound: ISoundEngine,
    private readonly now: () => { engine: IGameEngine | null; renderer: IPixiRenderer | null }, private readonly showHud: (on: boolean) => void,
  ) {
    this.card.className = 'visit-card'; this.chip.className = 'visit-chip';
    this.streetBtn.type = 'button';
    this.streetBtn.className = 'visit-street';
    this.streetBtn.textContent = '🚶 3D Sokak / FPS (Z)';
    this.streetBtn.title = 'Şehri 3D FPS/sokak görünümünde gez veya seçili askeri doğrudan kontrol et (WASD + Fare)';
    this.streetBtn.addEventListener('click', () => { this.sound.play({ sound: 'ui_click' }); this.enterCityAtCamera(); });
    ui.append(this.card, this.chip, this.streetBtn);
    for (const el of [this.card, this.chip, this.streetBtn]) for (const e of ['pointerdown', 'pointerup', 'click', 'contextmenu', 'wheel'] as const) el.addEventListener(e, (ev) => { ev.stopPropagation(); if (e === 'contextmenu') ev.preventDefault(); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.inside && (this.popup || this.picking)) { e.stopImmediatePropagation(); this.dismiss(); } }, true);
  }

  /** The player is looking into a place or walking in the 3D city: the map need not be drawn. */
  get covering(): boolean { return this.view?.covering ?? false; }
  get inside(): boolean { return this.view?.isOpen ?? false; }
  get inCity(): boolean { return this.view?.inCity ?? false; }
  get insideView(): InsideView | null { return this.view; }
  listenerTile(): [number, number] | null { return this.view?.listenerTile() ?? null; }

  private who(id: number): string { return workerPerson(id).name; }

  private load(): Promise<InsideView | null> {
    return (this.loading ??= import('../inside/Inside').then(({ InsideView }) => {
      const v = new InsideView(this.host, {
        onLeft: (id) => {
          const { engine, renderer } = this.now();
          if (!engine) return;
          engine.issueCommand({ type: 'leave_place', playerId: engine.humanPlayerId, unitId: id });
          if (!this.inside) {
            const u = engine.units.get(id);
            if (u && renderer) { renderer.setSelection([id]); renderer.centerCameraOnTile(u.x, u.y); }
          }
        },
        onEntered: (place, id) => {
          const { engine } = this.now();
          if (!engine) return;
          this.last = place.id;
          engine.issueCommand({ type: 'visit', playerId: engine.humanPlayerId, unitId: id, place: place.id, hurry: true });
        },
        onClosed: (at) => {
          this.showHud(true);
          this.watching = null;
          this.chipState = '?';
          this.state = '?';
          const { engine, renderer } = this.now();
          if (at && renderer) {
            renderer.centerCameraOnTile(at.tileX, at.tileY);
            if (at.fromZoomOut) renderer.setZoom(3.1);
            if (at.unitId !== null) renderer.setSelection([at.unitId]);
          } else {
            const p = this.last && engine ? findPlace(engine.buildings, this.last) : undefined;
            if (p && renderer) renderer.centerCameraOnTile(p.cx, p.cy);
          }
        },
        daylight: () => this.now().engine?.config.daylight ?? 'cycle',
        volume: () => graphics.current.volume,
      });
      this.view = v;
      return v;
    }).catch((e) => { console.error('Close-up view could not be loaded:', e); return null; }));
  }
  private last: string | null = null;

  /** Clicked on the map: a place, perhaps with a worker who is to go there. */
  places(list: readonly TownPlace[], worker: number | null, x: number, y: number): void {
    if (worker !== null && list.length === 1) { this.send(worker, list[0].id); return; }
    this.popup = { places: list, worker, x, y };
    this.state = '?';
  }
  private dismiss(): void { this.popup = null; if (this.picking) { this.picking = null; this.now().renderer?.pickWorker(null); } this.state = '?'; }

  send(worker: number, place: string, hurry = false): void {
    const { engine, renderer } = this.now(); if (!engine || !renderer) return;
    const u = engine.units.get(worker), ok = engine.issueCommand({ type: 'visit', playerId: engine.humanPlayerId, unitId: worker, place, hurry });
    this.dismiss();
    if (!ok || !u) { this.sound.play({ sound: 'error' }); return; }
    this.sound.play({ sound: 'move_order', x: u.x, y: u.y });
    this.watching = worker; this.following = true;
    renderer.setSelection([worker]); renderer.follow(worker, FOLLOW_ZOOM);
    void this.load().then(v => v?.prepare());
  }
  /** The player moved the camera himself. */
  released(): void { this.following = false; this.chipState = '?'; }

  async street(x: number, y: number): Promise<void> {
    const { engine, renderer } = this.now();
    if (!engine || !renderer || this.inside || this.entering) return;
    this.entering = true;
    this.dismiss();
    this.watching = null; this.following = false; this.last = null;
    renderer.follow(null);
    try {
      const view = await this.load();
      if (!view || this.now().engine !== engine) return;
      this.showHud(false);
      this.streetBtn.classList.remove('on');
      if (!await view.openStreet(engine, x, y)) this.showHud(true);
    } finally {
      this.entering = false; this.chipState = '?'; this.state = '?';
    }
  }

  /** Drops directly into the continuous 3D city at (tileX, tileY), driving a selected villager or soldier. */
  async enterCity(tileX: number, tileY: number, unitId: number | null, fromIso = true): Promise<boolean> {
    const { engine, renderer } = this.now();
    if (!engine || !renderer || !engine.config.townOrigin || this.inside || this.entering) return false;
    this.entering = true;
    this.dismiss();
    try {
      const v = await this.load();
      if (!v || this.now().engine !== engine) return false;
      renderer.follow(null);
      this.showHud(false);
      this.streetBtn.classList.remove('on');
      const ok = await v.openCity(engine, tileX, tileY, unitId, { fromIso });
      if (!ok) this.showHud(true);
      return ok;
    } finally {
      this.entering = false; this.chipState = '?'; this.state = '?';
    }
  }

  private enterCityAtCamera(): void {
    const { engine, renderer } = this.now();
    if (!engine || !renderer || !engine.config.townOrigin) return;
    const origin = engine.config.townOrigin;
    const ids = renderer.getSelectedIds();
    let unitId: number | null = null;
    let tx = origin.x + 68;
    let ty = origin.y + 68;
    for (const id of ids) {
      const u = engine.units.get(id);
      if (u && isControllableFpsUnit(u, engine.humanPlayerId)) {
        unitId = u.id;
        tx = u.x;
        ty = u.y;
        break;
      }
    }
    if (unitId === null) {
      const vp = renderer.getViewport();
      const inCity =
        vp.centerTileX >= origin.x - 6 &&
        vp.centerTileY >= origin.y - 6 &&
        vp.centerTileX <= origin.x + 142 &&
        vp.centerTileY <= origin.y + 142;
      if (inCity) {
        tx = vp.centerTileX;
        ty = vp.centerTileY;
      }
      // Bind to a nearby living controllable soldier or villager near the camera center
      let bestDist = 7.5;
      for (const u of engine.units.values()) {
        if (!isControllableFpsUnit(u, engine.humanPlayerId)) continue;
        const d = Math.hypot(u.x - tx, u.y - ty);
        if (d < bestDist) {
          bestDist = d;
          unitId = u.id;
          tx = u.x;
          ty = u.y;
        }
      }
    }
    void this.enterCity(tx, ty, unitId, true);
  }

  private async enter(place: TownPlace, worker: number | null): Promise<void> {
    const { engine, renderer } = this.now(); if (!engine || !renderer || this.inside || this.entering) return;
    this.entering = true; this.last = place.id;
    try {
      const view = await this.load();
      if (!view || this.now().engine !== engine) return;
      renderer.follow(null);
      this.showHud(false);
      this.streetBtn.classList.remove('on');
      if (!await view.open(engine, place, worker)) this.showHud(true);
    } finally {
      this.entering = false; this.chipState = '?'; this.state = '?';
    }
  }
  private entering = false;

  /** A new match, or back to the title. */
  reset(): void { this.view?.close(); this.watching = null; this.following = false; this.dismiss(); this.card.classList.remove('on'); this.chip.classList.remove('on'); this.streetBtn.classList.remove('on'); }

  update(dt: number): void {
    const { engine, renderer } = this.now(); if (!engine || !renderer) return;
    if (this.view?.isOpen) { const hour = hourAt(engine.tick, engine.config.daylight ?? 'cycle'); this.view.update(dt, { hour, night: nightAt(hour) }, engine.paused); return; }
    const w = this.watching === null ? undefined : engine.units.get(this.watching);
    if (this.watching !== null) {
      if (!w || !w.visit) { this.watching = null; this.following = false; renderer.follow(null); this.chipState = '?'; }
      else if (w.visit.inside && this.following && !this.entering) { const p = findPlace(engine.buildings, w.visit.place); if (p) void this.enter(p, w.id); }
    }
    this.timer += dt; if (this.timer < 0.12) return; this.timer = 0;
    this.drawCard(engine, renderer); this.drawChip(engine, renderer);
  }

  private button(text: string, run: () => void, cls = ''): HTMLButtonElement { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.className = cls; b.addEventListener('click', () => { this.sound.play({ sound: 'ui_click' }); run(); }); return b; }

  /** What the selection or the last click offers. */
  private drawCard(engine: IGameEngine, renderer: IPixiRenderer): void {
    this.streetBtn.classList.toggle('on', Boolean(engine.config.townOrigin) && !this.inside);
    const ids = renderer.getSelectedIds(), me = engine.humanPlayerId, turkish = engine.players[me]?.civ === 'turkiye', only = ids.length === 1 ? ids[0] : -1;
    const b = only >= 0 ? engine.buildings.get(only) : undefined, u = only >= 0 ? engine.units.get(only) : undefined;
    if (this.popup && this.popup.worker === null && ids.length) { this.popup = null; }
    const own = b && b.ownerId === me ? placesOf(b) : [];
    const worker = u && u.ownerId === me && u.type === 'villager' && turkish ? u : undefined;
    const soldier =
      u && !worker && engine.config.townOrigin && isControllableFpsUnit(u, me)
        ? u
        : undefined;
    const mode = renderer.getMode().kind === 'normal';
    const state = this.picking
      ? `pick${this.picking.id}`
      : this.popup
        ? `pop${this.popup.places.map((p) => p.id).join()}|${this.popup.worker}|${this.popup.x}`
        : !mode
          ? ''
          : own.length
            ? `b${b!.id}`
            : worker
              ? `w${worker.id}|${worker.visit?.place}|${worker.visit?.inside}`
              : soldier
                ? `s${soldier.id}|${soldier.type}`
                : '';
    if (state === this.state) return;
    this.state = state; this.card.replaceChildren(); this.card.classList.toggle('on', state !== ''); this.card.classList.toggle('at', false); this.card.style.left = this.card.style.top = '';
    if (!state) return;
    const head = (t: string) => { const h = document.createElement('b'); h.textContent = t; this.card.append(h); };
    const row = (p: TownPlace, id: number | null) => {
      const r = document.createElement('div'); r.className = 'visit-row'; const n = document.createElement('span'); n.textContent = `${ICON[p.kind]} ${p.name}`; r.append(n);
      if (id !== null) r.append(this.button('Gönder', () => this.send(id, p.id), 'go'));
      else r.append(this.button('İşçi gönder', () => { this.popup = null; this.picking = p; this.state = '?'; renderer.pickWorker((w) => { this.picking = null; this.state = '?'; if (w !== null) this.send(w, p.id); }); }, 'go'), this.button('İçeri bak', () => { this.popup = null; void this.enter(p, null); }));
      this.card.append(r);
    };
    if (this.picking) {
      const p = this.picking; head(`${ICON[p.kind]} ${p.name}`); const t = document.createElement('p'); t.textContent = 'Hangi işçi gitsin? Haritada bir işçiye tıklayın.'; this.card.append(t);
      const near = [...engine.units.values()].filter((q) => q.ownerId === me && q.type === 'villager' && q.garrisonedInId === null).sort((q, r) => Math.hypot(q.x - p.x, q.y - p.y) - (q.order.type === 'idle' ? 15 : 0) - Math.hypot(r.x - p.x, r.y - p.y) + (r.order.type === 'idle' ? 15 : 0))[0];
      const r = document.createElement('div'); r.className = 'visit-row'; if (near) r.append(this.button('En yakın işçi', () => this.send(near.id, p.id), 'go')); r.append(this.button('Vazgeç', () => this.dismiss())); this.card.append(r); return;
    }
    if (this.popup) {
      const q = this.popup; head(q.worker === null ? 'Kimi gönderelim?' : 'Nereye girsin?'); for (const p of q.places) row(p, q.worker);
      const r = document.createElement('div'); r.className = 'visit-row'; r.append(this.button('Kapat', () => this.dismiss())); this.card.append(r);
      this.card.classList.add('at'); this.card.style.left = `${Math.max(12, Math.min(innerWidth - 410, q.x + 14))}px`; this.card.style.top = `${Math.max(60, Math.min(innerHeight - 330, q.y - 30))}px`; return;
    }
    if (own.length) { head(own.length > 1 ? 'İçerisi' : `${ICON[own[0].kind]} ${own[0].name}`); for (const p of own) row(p, null); return; }
    if (worker) {
      const r = document.createElement('div'); r.className = 'visit-row';
      const p = worker.visit && findPlace(engine.buildings, worker.visit.place);
      if (p && worker.visit!.inside) { head(`${this.who(worker.id)}: ${p.name}`); r.append(this.button('Yanına git', () => { this.watching = worker.id; this.following = true; }, 'go')); } else {
        head(`İşçi ${this.who(worker.id)}`);
        if (engine.config.townOrigin) r.append(this.button('🚶 Sokakta gez', () => { void this.enterCity(worker.x, worker.y, worker.id, true); }, 'go'));
        r.append(this.button('🏠 Eve git', () => this.send(worker.id, 'home'), engine.config.townOrigin ? '' : 'go'));
      }
      const t = document.createElement('p'); t.textContent = engine.config.townOrigin ? 'Tekerlekle iyice yakınlaşın ya da "Sokakta gez"e tıklayın: işçiyi WASD ile tüm şehirde kontrol edin.' : 'Bir dükkâna, kahveye, eve ya da sahaya sağ tıklayın: işçi oraya girer.'; this.card.append(r, t);
      return;
    }
    if (soldier) {
      const spec = getUnitVisualSpec(soldier.type);
      const icon = soldier.type === 'monk' ? '⛑️' : spec.kind === 'mounted' ? '🐎' : '🪖';
      head(`${icon} ${spec.displayName}`);
      const r = document.createElement('div'); r.className = 'visit-row';
      r.append(this.button('🎯 FPS Kontrol Et (Z)', () => { void this.enterCity(soldier.x, soldier.y, soldier.id, true); }, 'go'));
      const t = document.createElement('p');
      t.textContent = 'Birinci şahıs (FPS) görünümünde doğrudan nişan alın, ateş edin ve savaşın. Tab ile diğer askerlere geçebilirsiniz.';
      this.card.append(r, t);
    }
  }

  /** On his way; or arrived while the player was looking elsewhere. */
  private drawChip(engine: IGameEngine, renderer: IPixiRenderer): void {
    const list: UnitEntity[] = []; for (const u of engine.units.values()) if (u.visit && u.ownerId === engine.humanPlayerId) list.push(u);
    const key = list.map((u) => `${u.id}:${u.visit!.place}:${u.visit!.inside}`).join() + (this.following ? `f${this.watching}` : '');
    if (key === this.chipState) return;
    this.chipState = key; this.chip.replaceChildren(); this.chip.classList.toggle('on', list.length > 0);
    // those already inside, as small buttons in one row
    const inside = list.filter((u) => u.visit!.inside);
    if (inside.length) {
      const r = document.createElement('div'); r.className = 'visit-in';
      for (const u of inside.slice(0, 8)) {
        const p = findPlace(engine.buildings, u.visit!.place); if (!p) continue;
        const go = this.button(`${ICON[p.kind]} ${this.who(u.id)}`, () => { this.watching = u.id; this.following = true; }, 'go'), out = this.button('✕', () => { engine.issueCommand({ type: 'leave_place', playerId: engine.humanPlayerId, unitId: u.id }); this.chipState = '?'; });
        go.title = `${this.who(u.id)} içeride: ${p.name}. Yanına gitmek için tıklayın.`; out.title = 'Dışarı çağır'; out.setAttribute('aria-label', `${this.who(u.id)}: dışarı çağır`);
        const pair = document.createElement('span'); pair.append(go, out); r.append(pair);
      }
      this.chip.append(r);
    }
    for (const u of list.filter((q) => !q.visit!.inside).slice(0, 3)) {
      const p = findPlace(engine.buildings, u.visit!.place); if (!p) continue;
      const r = document.createElement('div'); r.className = 'visit-row'; const n = document.createElement('span'); n.textContent = `${ICON[p.kind]} ${this.who(u.id)} ${TO[p.kind]} gidiyor`; r.append(n);
      if (!(this.following && this.watching === u.id)) r.append(this.button('Takip et', () => { this.watching = u.id; this.following = true; renderer.follow(u.id, FOLLOW_ZOOM); this.chipState = '?'; })); r.append(this.button('Beklemeden gir', () => { engine.issueCommand({ type: 'visit', playerId: engine.humanPlayerId, unitId: u.id, place: u.visit!.place, hurry: true }); this.watching = u.id; this.following = true; this.chipState = '?'; }, 'go'));
      this.chip.append(r);
    }
  }
}
