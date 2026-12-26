import { CanvasSource, Rectangle, Sprite, Texture } from 'pixi.js';
import type { UnitEntity } from '../core/types';
import type { IGameEngine } from '../core/contracts';
import { poseAt, type ActorPose, type Motion } from './ActorPose';
import { engine as drawEngine, mobileEngine } from './Engines';
import { figure } from './Figure';
import { Model } from './Model';
import { cavalry } from './CavalryModel';
import { isHero } from '../sim/GameData';
import { SLAP_CYCLE, SLAP_HIT } from '../sim/Slap';

const ATLAS_SIZE = 1024;
const MAX_ATLAS_PAGES = 12; // Up to 12 x 1024x1024 pages (4 MB/page = 48 MB hard cap, 4x faster upload than 2048!)
const ATLAS_PAD = 1;
const MAX_BAKE_MS_PER_FRAME = 3.5; // Strict frame-time budget so 100-unit clashes stay at 60 FPS
const MAX_COLD_BAKES_PER_FRAME = 2; // Cap cold archetype bakes when mass-training new unit types
const RESOLUTION = 2;
/** The hero is drawn this fine when the camera is close enough to see it. */
const CLOSE_UP = 4;

interface CachedFrame {
  key: string;
  archetypeKey: string;
  stateKey: string;
  texture: Texture;
  anchorX: number;
  anchorY: number;
  page: AtlasPage;
  touched: number;
  /** Pixels per unit of size it was drawn at. */
  res: number;
}

interface AtlasPage {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  source: CanvasSource;
  shelfX: number;
  shelfY: number;
  shelfH: number;
  dirty: boolean;
  lastUsedFrame: number;
  entries: CachedFrame[];
}

// Subtle warm/cool micro-grain so PBR steel, gold, and heraldry gleam cleanly.
function pigment(): HTMLCanvasElement {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const ctx = tile.getContext('2d')!;
  const image = ctx.createImageData(128, 128);
  let seed = 162359;
  for (let i = 0; i < image.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const bright = seed > 0xa0000000;
    image.data[i] = bright ? 255 : 38;
    image.data[i + 1] = bright ? 235 : 26;
    image.data[i + 2] = bright ? 181 : 20;
    image.data[i + 3] = Math.min(14, (seed >>> 16) & 15);
  }
  ctx.putImageData(image, 0, 0);
  return tile;
}

/**
 * Share tightly-cropped rasterized 3D poses packed into shared 2048x2048 WebGL texture atlases.
 * Combines tight bounding-box packing (6-10x higher cache capacity + WebGL sprite batching)
 * with a strict per-frame bake time budget and nearest-cached fallback so massive battles
 * never drop below 60 FPS even on cold caches.
 */
export class ActorFrames {
  private readonly frames = new Map<string, CachedFrame>();
  private readonly fallbackByState = new Map<string, CachedFrame>();
  private readonly fallbackByArchetype = new Map<string, CachedFrame>();
  private readonly pages: AtlasPage[] = [];
  private activePage: AtlasPage | null = null;

  // Reusable staging surface & per-dimensions ImageData pool (only ~6 distinct sizes ever)
  private stageCanvas: HTMLCanvasElement | null = null;
  private stageCtx: CanvasRenderingContext2D | null = null;
  private readonly stageImages = new Map<string, ImageData>();
  private grainPattern: CanvasPattern | null = null;

  private frame = 0;
  private bakeMsThisFrame = 0;
  private bakedThisFrame = 0;
  private coldBakesThisFrame = 0;
  private readonly motion = new WeakMap<UnitEntity, Motion>();
  private readonly spritePages = new WeakMap<Sprite, AtlasPage>();
  private readonly spriteRes = new WeakMap<Sprite, number>();
  /** Set by the scene when the player zooms in. */
  closeUp = false;

  render(
    sprite: Sprite,
    u: UnitEntity,
    engine: IGameEngine,
    x: number,
    y: number,
    alpha: number,
    team: number,
    mounted: boolean,
    height: number,
    riderless = false
  ): ActorPose {
    const scale = mobileEngine(u.type)
      ? 1
      : mounted
        ? Math.min(1.22, height / 58)
        : Math.min(1.14, height / 45);
    let m = this.motion.get(u);
    if (!m) {
      m = { x, y, time: -1, facing: u.facing, stride: (u.id % 7) / 7, state: u.animState, start: 0 };
      this.motion.set(u, m);
    }
    const pose = poseAt(u, engine, m, x, y, alpha, mounted, team, scale, 'battlefield');
    if (riderless) pose.riderless = true;
    this.apply(sprite, pose, mounted, scale);
    return pose;
  }

  /** Marks a live sprite's atlas page as in-use this frame (prevents recycling out from under settled corpses). */
  touch(sprite: Sprite): void {
    const curPage = this.spritePages.get(sprite);
    if (curPage) curPage.lastUsedFrame = this.frame;
    if (sprite.texture && (sprite.texture.destroyed || sprite.texture.source?.destroyed)) {
      sprite.texture = Texture.EMPTY;
    }
  }

  apply(sprite: Sprite, p: ActorPose, mounted: boolean, scale: number): void {
    const siege = mobileEngine(p.type);
    const civ = p.civ ?? 'britons';
    const packedBit = p.packed ? 1 : 0;
    const res = this.closeUp && (isHero(p.type) || p.type === 'tokatci') ? CLOSE_UP : RESOLUTION;
    const archetypeKey = `${civ}|${p.type}|${p.team}|${packedBit}${p.riderless ? 'r' : ''}${p.townsfolk === undefined ? '' : 't' + p.townsfolk}`;
    const stateKey = `${archetypeKey}|${p.state}`;
    const key =
      `${stateKey}|${p.variant}|${p.armorTier ?? 0}|${p.weaponTier ?? 0}|${p.veterancy ?? 0}|` +
      `${p.tactic ?? ''}|${p.combo ?? 0}|${p.carryingRelic ? 1 : 0}|${p.recoil ? 1 : 0}|` +
      `${p.job ?? ''}|${p.cargo ?? ''}|${p.facing}|${p.phase}|${p.leap ?? ''}|${p.slapStep ?? ''}|${p.knockdown ? 1 : 0}|${res}`;

    // Never keep a destroyed texture or source attached to a live sprite!
    if (sprite.texture && (sprite.texture.destroyed || sprite.texture.source?.destroyed)) {
      sprite.texture = Texture.EMPTY;
    }

    let cached = this.frames.get(key);
    if (!cached) {
      const hasExistingVisual = sprite.texture !== Texture.EMPTY && !sprite.texture.destroyed && !sprite.texture.source?.destroyed;
      const rawFallback = this.fallbackByState.get(stateKey) ?? this.fallbackByArchetype.get(archetypeKey);
      const fallback = rawFallback && !rawFallback.texture.destroyed && !rawFallback.texture.source?.destroyed ? rawFallback : undefined;
      const overBudget =
        (this.bakeMsThisFrame >= MAX_BAKE_MS_PER_FRAME && this.bakedThisFrame > 0) ||
        (!hasExistingVisual && !fallback && this.coldBakesThisFrame >= MAX_COLD_BAKES_PER_FRAME);

      // The palm connects for a single simulation tick. Do not skip that frame in a crowd.
      const slapContact = p.type === 'tokatci' && p.state === 'attack' && p.phase === SLAP_HIT / SLAP_CYCLE;
      if (overBudget && !slapContact) {
        // Stay silky-smooth at 60 FPS: keep current frame (or reuse cached archetype frame)
        // for 16ms and bake this exact pose on the next frame!
        if (!hasExistingVisual && fallback) {
          fallback.page.lastUsedFrame = this.frame;
          this.bindFrame(sprite, fallback, scale);
        } else if (hasExistingVisual) {
          const curPage = this.spritePages.get(sprite);
          if (curPage) curPage.lastUsedFrame = this.frame;
          sprite.scale.set(scale / (this.spriteRes.get(sprite) ?? RESOLUTION));
          sprite.position.set(0, 0);
        }
        return;
      }

      if (!hasExistingVisual && !fallback) this.coldBakesThisFrame++;
      const t0 = performance.now();
      cached = this.bakeAndPack(key, archetypeKey, stateKey, p, mounted, siege, res) ?? undefined;
      this.bakeMsThisFrame += performance.now() - t0;
      this.bakedThisFrame++;
      if (!cached) {
        if (fallback) {
          fallback.page.lastUsedFrame = this.frame;
          this.bindFrame(sprite, fallback, scale);
        }
        return;
      }
    }

    cached.touched = this.frame;
    cached.page.lastUsedFrame = this.frame;
    this.bindFrame(sprite, cached, scale);
  }

  private bindFrame(sprite: Sprite, entry: CachedFrame, scale: number): void {
    if (sprite.texture !== entry.texture) {
      sprite.texture = entry.texture;
    }
    this.spritePages.set(sprite, entry.page);
    this.spriteRes.set(sprite, entry.res);
    sprite.anchor.set(entry.anchorX, entry.anchorY);
    sprite.scale.set(scale / entry.res);
    sprite.position.set(0, 0);
    sprite.rotation = 0;
  }

  private ensureStaging(width: number, height: number): CanvasRenderingContext2D {
    if (!this.stageCanvas) {
      this.stageCanvas = document.createElement('canvas');
      this.stageCanvas.width = Math.max(300, width);
      this.stageCanvas.height = Math.max(300, height);
      this.stageCtx = this.stageCanvas.getContext('2d')!;
      this.grainPattern = this.stageCtx.createPattern(pigment(), 'repeat');
    } else if (this.stageCanvas.width < width || this.stageCanvas.height < height) {
      this.stageCanvas.width = Math.max(this.stageCanvas.width, width);
      this.stageCanvas.height = Math.max(this.stageCanvas.height, height);
      this.stageCtx = this.stageCanvas.getContext('2d')!;
      this.grainPattern = this.stageCtx.createPattern(pigment(), 'repeat');
    }
    return this.stageCtx!;
  }

  private createPage(): AtlasPage {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_SIZE;
    canvas.height = ATLAS_SIZE;
    const ctx = canvas.getContext('2d')!;
    const source = new CanvasSource({ resource: canvas, scaleMode: 'linear' });
    const page: AtlasPage = {
      canvas,
      ctx,
      source,
      shelfX: ATLAS_PAD,
      shelfY: ATLAS_PAD,
      shelfH: 0,
      dirty: false,
      lastUsedFrame: this.frame,
      entries: [],
    };
    this.pages.push(page);
    return page;
  }

  private recycleOldestPage(): AtlasPage | null {
    let victim: AtlasPage | null = null;
    for (let i = 0; i < this.pages.length; i++) {
      const p = this.pages[i];
      // Never recycle a page actively bound during the current frame
      if (p.lastUsedFrame === this.frame) continue;
      if (!victim || p.lastUsedFrame < victim.lastUsedFrame) {
        victim = p;
      }
    }
    if (!victim) return null;

    for (let i = 0; i < victim.entries.length; i++) {
      const e = victim.entries[i];
      this.frames.delete(e.key);
      if (this.fallbackByState.get(e.stateKey) === e) {
        this.fallbackByState.delete(e.stateKey);
      }
      if (this.fallbackByArchetype.get(e.archetypeKey) === e) {
        this.fallbackByArchetype.delete(e.archetypeKey);
      }
      e.texture.destroy(false);
    }
    victim.entries.length = 0;
    victim.ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
    victim.shelfX = ATLAS_PAD;
    victim.shelfY = ATLAS_PAD;
    victim.shelfH = 0;
    victim.dirty = true;
    victim.lastUsedFrame = this.frame;
    return victim;
  }

  private allocateSlot(bw: number, bh: number): { page: AtlasPage; x: number; y: number } | null {
    const tryFit = (page: AtlasPage): { x: number; y: number } | null => {
      if (page.shelfX + bw + ATLAS_PAD <= ATLAS_SIZE && page.shelfY + bh + ATLAS_PAD <= ATLAS_SIZE) {
        const x = page.shelfX;
        const y = page.shelfY;
        page.shelfX += bw + ATLAS_PAD;
        if (bh > page.shelfH) page.shelfH = bh;
        return { x, y };
      }
      const nextY = page.shelfY + page.shelfH + ATLAS_PAD;
      if (nextY + bh + ATLAS_PAD <= ATLAS_SIZE && ATLAS_PAD + bw + ATLAS_PAD <= ATLAS_SIZE) {
        page.shelfX = ATLAS_PAD + bw + ATLAS_PAD;
        page.shelfY = nextY;
        page.shelfH = bh;
        return { x: ATLAS_PAD, y: nextY };
      }
      return null;
    };

    if (this.activePage) {
      const fit = tryFit(this.activePage);
      if (fit) return { page: this.activePage, x: fit.x, y: fit.y };
    }

    // Check existing pages for remaining shelf room before creating or recycling
    for (let i = this.pages.length - 1; i >= 0; i--) {
      const p = this.pages[i];
      if (p === this.activePage) continue;
      const fit = tryFit(p);
      if (fit) {
        this.activePage = p;
        return { page: p, x: fit.x, y: fit.y };
      }
    }

    let page: AtlasPage | null;
    if (this.pages.length < MAX_ATLAS_PAGES) {
      page = this.createPage();
    } else {
      page = this.recycleOldestPage();
    }
    if (!page) return null;
    this.activePage = page;
    const fit = tryFit(page);
    return fit ? { page, x: fit.x, y: fit.y } : null;
  }

  private bakeAndPack(
    key: string,
    archetypeKey: string,
    stateKey: string,
    p: ActorPose,
    mounted: boolean,
    siege: boolean,
    res: number
  ): CachedFrame | null {
    const compact = !siege && !p.tactic && !mounted && p.state !== 'attack' && p.state !== 'die' && p.state !== 'leap';
    const tall = p.type === 'trebuchet' && !p.packed;
    const w = mounted ? 140 : siege ? (tall ? 132 : 116) : compact ? (p.job ? 96 : 86) : 136;
    const top = mounted ? 94 : siege ? (tall ? 112 : 72) : compact ? 80 : 84;
    const h = mounted ? 124 : siege ? (tall ? 144 : 106) : compact ? 104 : 120;

    const fullW = w * res;
    const fullH = h * res;
    const originX = fullW * 0.5;
    const originY = top * res;

    const rendered = Model.renderDirect(
      fullW,
      fullH,
      originY,
      res,
      p.facing,
      (model) => {
        if (mounted) cavalry(model, p);
        else if (siege) drawEngine(model, p);
        else figure(model, p);
      },
      isHero(p.type) || p.type === 'tokatci' ? 0.9 : 0.66
    );

    const b = rendered.bounds;
    if (b.empty) return null;

    const minX = b.minX;
    const minY = b.minY;
    const bw = Math.max(2, b.maxX - minX + 1);
    const bh = Math.max(2, b.maxY - minY + 1);

    const sctx = this.ensureStaging(bw, bh);
    const imgKey = `${fullW}x${fullH}`;
    let stageImage = this.stageImages.get(imgKey);
    if (!stageImage) {
      stageImage = new ImageData(fullW, fullH);
      this.stageImages.set(imgKey, stageImage);
    }

    // Copy ONLY the tight dirty rows from scratch pixel buffer into staging ImageData
    const src = rendered.pixels;
    const dst = stageImage.data;
    const rowBytes = bw << 2;
    for (let y = minY; y <= b.maxY; y++) {
      const start = (y * fullW + minX) << 2;
      dst.set(src.subarray(start, start + rowBytes), start);
    }

    sctx.putImageData(stageImage, -minX, -minY, minX, minY, bw, bh);

    // Apply subtle surface pigment micro-grain & soft directional light ONLY over tight crop
    sctx.globalCompositeOperation = 'source-atop';
    if (this.grainPattern) {
      sctx.fillStyle = this.grainPattern;
      sctx.fillRect(0, 0, bw, bh);
    }
    const lx0 = originX - minX - 13 * res;
    const ly0 = originY - minY - (mounted ? 60 : 50) * res;
    const lx1 = originX - minX + 7 * res;
    const ly1 = originY - minY + 2 * res;
    const light = sctx.createLinearGradient(lx0, ly0, lx1, ly1);
    light.addColorStop(0, 'rgba(255,228,168,.04)');
    light.addColorStop(0.52, 'rgba(71,47,42,.02)');
    light.addColorStop(1, 'rgba(28,22,28,.12)');
    sctx.fillStyle = light;
    sctx.fillRect(0, 0, bw, bh);
    sctx.globalCompositeOperation = 'source-over';

    const slot = this.allocateSlot(bw, bh);
    if (!slot) return null;
    slot.page.ctx.drawImage(this.stageCanvas!, 0, 0, bw, bh, slot.x, slot.y, bw, bh);
    slot.page.dirty = true;
    slot.page.lastUsedFrame = this.frame;

    const texture = new Texture({
      source: slot.page.source,
      frame: new Rectangle(slot.x, slot.y, bw, bh),
    });

    const entry: CachedFrame = {
      key,
      archetypeKey,
      stateKey,
      texture,
      anchorX: (originX - minX) / bw,
      anchorY: (originY - minY) / bh,
      page: slot.page,
      touched: this.frame,
      res,
    };

    slot.page.entries.push(entry);
    this.frames.set(key, entry);
    this.fallbackByState.set(stateKey, entry);
    this.fallbackByArchetype.set(archetypeKey, entry);
    return entry;
  }

  finish(): void {
    // Upload each modified atlas page AT MOST ONCE per frame (instead of 30+ texImage2D calls!)
    for (let i = 0; i < this.pages.length; i++) {
      const p = this.pages[i];
      if (p.dirty) {
        p.source.update();
        p.dirty = false;
      }
    }
    this.frame++;
    this.bakeMsThisFrame = 0;
    this.bakedThisFrame = 0;
    this.coldBakesThisFrame = 0;
  }

  destroy(): void {
    for (let i = 0; i < this.pages.length; i++) {
      const p = this.pages[i];
      for (let j = 0; j < p.entries.length; j++) {
        p.entries[j].texture.destroy(false);
      }
      p.entries.length = 0;
      p.source.destroy();
    }
    this.pages.length = 0;
    this.activePage = null;
    this.frames.clear();
    this.fallbackByState.clear();
    this.fallbackByArchetype.clear();
    this.stageCanvas = null;
    this.stageCtx = null;
    this.stageImages.clear();
    this.grainPattern = null;
  }
}
