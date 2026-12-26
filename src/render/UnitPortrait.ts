import { isHero } from '../sim/GameData';
import { SIM_DT, type UnitEntity } from '../core/types';
import type { IGameEngine } from '../core/contracts';
import { poseAt, type ActorPose, type Motion } from './ActorPose';
import { mobileEngine, engine as drawEngine } from './Engines';
import { cavalry } from './CavalryModel';
import { figure } from './Figure';
import { Model } from './Model';
import { UNIT_SPRITE_MANIFEST } from '../assets/SpriteManifest';

const scratchCanvas =
  typeof document !== 'undefined' ? document.createElement('canvas') : null;
const backdropCanvas =
  typeof document !== 'undefined' ? document.createElement('canvas') : null;
let cachedBackdropKey = '';
let scratchImageData: ImageData | null = null;
const PORTRAIT_LIVE_MIN_INTERVAL_MS = 180;

function paintMeadowBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  groundY: number,
  mounted: boolean,
  siege: boolean
): void {
  // Rich warm sunlit AoE IV olive-green meadow gradient
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#4f5f35');
  bg.addColorStop(0.42, '#5c6f38');
  bg.addColorStop(0.68, '#46582a');
  bg.addColorStop(1, '#222b15');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle warm golden sun glow behind upper shoulders
  const sun = ctx.createRadialGradient(w * 0.34, h * 0.26, w * 0.03, w * 0.38, h * 0.32, w * 0.65);
  sun.addColorStop(0, 'rgba(255, 232, 162, 0.28)');
  sun.addColorStop(0.45, 'rgba(218, 198, 126, 0.1)');
  sun.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h);

  // Soft sunlit meadow horizon turf band below feet
  const turf = ctx.createLinearGradient(0, groundY - h * 0.16, 0, h);
  turf.addColorStop(0, 'rgba(98, 118, 52, 0)');
  turf.addColorStop(0.35, 'rgba(110, 126, 56, 0.22)');
  turf.addColorStop(1, 'rgba(24, 30, 14, 0.55)');
  ctx.fillStyle = turf;
  ctx.fillRect(0, groundY - h * 0.16, w, h - (groundY - h * 0.16));

  // Soft dark atmospheric vignette
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.46, w * 0.26, w * 0.5, h * 0.5, w * 0.72);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(12, 14, 8, 0.58)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Realistic elliptical ground cast shadow right beneath feet/wheels
  const shadowRx = w * (siege ? 0.3 : mounted ? 0.26 : 0.17);
  const shadowRy = shadowRx * 0.34;
  ctx.save();
  const penumbra = ctx.createRadialGradient(
    w * 0.5 + w * 0.03,
    groundY + h * 0.012,
    shadowRx * 0.08,
    w * 0.5 + w * 0.03,
    groundY + h * 0.012,
    shadowRx * 1.18
  );
  penumbra.addColorStop(0, 'rgba(12, 14, 8, 0.54)');
  penumbra.addColorStop(0.58, 'rgba(14, 16, 10, 0.28)');
  penumbra.addColorStop(1, 'rgba(14, 16, 10, 0)');
  ctx.fillStyle = penumbra;
  ctx.translate(w * 0.5 + w * 0.03, groundY + h * 0.012);
  ctx.scale(1, shadowRy / shadowRx);
  ctx.beginPath();
  ctx.arc(0, 0, shadowRx * 1.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Render an ultra-crisp 2x2 SSAA 3D character frame on an atmospheric sunlit
 * AoE IV meadow backdrop. Used by both the HUD portrait and Close-Up Showcase modal.
 */
export function renderShowcaseFrame(
  canvas: HTMLCanvasElement,
  pose: ActorPose,
  mounted: boolean,
  siege: boolean,
  zoom = 1,
  useSSAA = true
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const hero = isHero(pose.type) || pose.type === 'tokatci';
  const tall = pose.type === 'trebuchet' && !pose.packed;
  const groundFrac = siege ? (tall ? 0.85 : 0.72) : mounted ? 0.84 : 0.85;
  const scaleDiv = hero ? (mounted ? 76 : 62) : siege ? (tall ? 138 : 104) : mounted ? 102 : 70;
  const groundY = h * groundFrac;
  const scale = (Math.min(w, h) / scaleDiv) * zoom;
  // Leaning in brings the face to the middle of the picture.
  const near = Math.max(0, Math.min(1, (zoom - 1) / 1.3));
  const initialElevation = mounted ? 0.22 : 0.11;
  const elevation = initialElevation - 0.09 * near;
  // Hold the top of his head steady while the shot tightens around his face.
  const crown = mounted ? 53 : 49;
  const eyes = h * 0.5 + (siege ? 24 : mounted ? 52 : 42) * 0.866 * scale;
  const origin = hero
    ? groundY + crown * scale * (Math.cos(elevation) - Math.cos(initialElevation) / zoom)
    : groundY + (eyes - groundY) * near;

  const bgKey = `${w}x${h}|${Math.round(groundY)}|${mounted ? 1 : 0}|${siege ? 1 : 0}`;
  if (backdropCanvas) {
    if (cachedBackdropKey !== bgKey) {
      backdropCanvas.width = w;
      backdropCanvas.height = h;
      const bctx = backdropCanvas.getContext('2d');
      if (bctx) {
        paintMeadowBackdrop(bctx, w, h, groundY, mounted, siege);
        cachedBackdropKey = bgKey;
      }
    }
    ctx.drawImage(backdropCanvas, 0, 0);
  } else {
    paintMeadowBackdrop(ctx, w, h, groundY, mounted, siege);
  }

  const drawModel = (model: Model): void => {
    if (hero) model.setElevation(elevation);
    if (mounted) cavalry(model, pose);
    else if (siege) drawEngine(model, pose);
    else figure(model, pose);
  };

  if (scratchCanvas) {
    if (scratchCanvas.width !== w || scratchCanvas.height !== h) {
      scratchCanvas.width = w;
      scratchCanvas.height = h;
      scratchImageData = null;
    }
    const sctx = scratchCanvas.getContext('2d');
    if (sctx) {
      if (!scratchImageData) {
        scratchImageData = sctx.createImageData(w, h);
      }
      if (useSSAA) {
        scratchImageData.data.fill(0);
        Model.renderSSAA(w, h, origin, scale, pose.facing, drawModel, scratchImageData.data);
      } else {
        const res = Model.renderDirect(w, h, origin, scale, pose.facing, drawModel, 0.92);
        scratchImageData.data.set(res.pixels);
      }
      sctx.putImageData(scratchImageData, 0, 0);
      ctx.drawImage(scratchCanvas, 0, 0);
      return;
    }
  }
  const pixels = useSSAA
    ? Model.renderSSAA(w, h, origin, scale, pose.facing, drawModel)
    : Model.renderDirect(w, h, origin, scale, pose.facing, drawModel, 0.92).pixels;
  const fallback = ctx.createImageData(w, h);
  fallback.data.set(pixels);
  ctx.putImageData(fallback, 0, 0);
}

export type PortraitPreviewMode = 'live' | 'idle' | 'walk' | 'attack' | 'ability';

/** The inspector follows the selected unit's animation but has its own
 * viewing angle. Turning the portrait never issues a facing order. */
export class UnitPortrait {
  private motion?: Motion;
  private angle = 0.16;
  private key = '';
  private staticKey = '';
  private lastDrawMs = 0;
  private dragging = false;
  private target?: HTMLCanvasElement;

  getAngle(): number {
    return this.angle;
  }

  setAngle(angle: number): void {
    this.angle = angle;
    this.key = '';
    this.lastDrawMs = 0;
  }

  update(
    canvas: HTMLCanvasElement,
    game: IGameEngine,
    u: UnitEntity,
    team: number,
    previewMode: PortraitPreviewMode = 'live',
    previewPhase?: number
  ): void {
    if (this.target !== canvas) {
      this.target = canvas;
      this.key = '';
      this.staticKey = '';
      this.lastDrawMs = 0;
      this.angle = 0.16;
      this.motion = {
        x: u.x,
        y: u.y,
        time: -1,
        facing: u.facing,
        stride: 0,
        state: u.animState,
        start: game.tick * SIM_DT,
      };
      let x = 0;
      canvas.onpointerdown = (e) => {
        canvas.setPointerCapture(e.pointerId);
        this.dragging = true;
        x = e.clientX;
        e.stopPropagation();
      };
      canvas.onpointermove = (e) => {
        if (!canvas.hasPointerCapture(e.pointerId)) return;
        this.angle += (e.clientX - x) * 0.044;
        x = e.clientX;
      };
      canvas.onpointerup = () => {
        this.dragging = false;
      };
      canvas.onpointercancel = () => {
        this.dragging = false;
      };
      canvas.ondblclick = () => {
        this.angle = 0.16;
        this.lastDrawMs = 0;
      };
    }
    const spec = UNIT_SPRITE_MANIFEST[u.type];
    const rider = spec.proceduralStyle === 'cavalry';
    const siege = mobileEngine(u.type);
    const scale = siege
      ? 1
      : rider
        ? Math.min(1.22, spec.displayHeight / 58)
        : Math.min(1.14, spec.displayHeight / 45);
    const p = poseAt(u, game, this.motion!, u.x, u.y, 0, rider, team, scale, 'portrait');
    p.facing = this.angle;
    if (previewMode !== 'live') {
      if (previewMode === 'ability') {
        p.state = 'attack';
        p.tactic = rider ? 'charge' : /spear|pike|halberd/.test(u.type) ? 'brace' : 'shield_wall';
      } else {
        p.state = previewMode;
      }
      if (previewPhase !== undefined) {
        p.phase = ((previewPhase % 1) + 1) % 1;
      }
    }
    const baseKey = [
      p.civ ?? 'britons',
      team,
      p.type,
      p.townsfolk ?? '',
      p.state,
      p.job ?? '',
      p.cargo ?? '',
      p.tactic ?? '',
      p.armorTier ?? 0,
      p.weaponTier ?? 0,
      p.veterancy ?? 0,
      p.combo ?? 0,
      p.carryingRelic ? 1 : 0,
      p.recoil ? 1 : 0,
      p.packed ? 1 : 0,
      p.leap ?? '',
      p.slapStep ?? '',
      p.knockdown ? 1 : 0,
      this.angle.toFixed(3),
    ].join('|');
    const key = `${baseKey}|${p.phase.toFixed(2)}`;
    if (this.key === key) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (
      previewMode === 'live' &&
      !this.dragging &&
      baseKey === this.staticKey &&
      now - this.lastDrawMs < PORTRAIT_LIVE_MIN_INTERVAL_MS
    ) {
      return;
    }
    this.staticKey = baseKey;
    this.key = key;
    this.lastDrawMs = now;
    renderShowcaseFrame(canvas, p, rider, siege, 1, false);
  }
}
