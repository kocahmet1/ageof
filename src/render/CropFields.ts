import { CanvasSource, Graphics, Texture } from 'pixi.js';
import type { IGameEngine } from '../core/contracts';
import type { BuildingEntity } from '../core/types';
import { SeededRNG } from '../core/rng';
import { getFarmMaxFood } from '../sim/EconomySystem';

const ROWS = 14;
const VARIANTS = 3;
const CUT_ROWS = [0, 0, 0, 0, 4, 8, 12];
const enum Stage { Ploughed, Sown, Green, Ripe, FirstCut, HalfCut, LastCut }

/** The art is baked only when a new combination of plot layout and growth stage is seen.
 * Each texture includes an apron outside its 288 x 144 footprint for the grass and stakes. */
export class CropFields {
  private readonly plots = new Map<number, Texture>();
  private readonly seasons = new WeakMap<BuildingEntity, { capacity: number; left: number }>();

  get(b: BuildingEntity, engine: IGameEngine): Texture {
    const variant = (b.tileX * 7 + b.tileY * 11 + b.id) % VARIANTS;
    const stage = this.stage(b, engine);
    const key = variant + VARIANTS * stage;
    const cached = this.plots.get(key);
    if (cached) return cached;

    const canvas = document.createElement('canvas');
    canvas.width = 634;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    if (!ctx) return Texture.EMPTY;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(canvas.width / 316.8, 2);
    paintPlot(ctx, variant, stage);
    const texture = new Texture({ source: new CanvasSource({ resource: canvas, scaleMode: 'linear' }) });
    this.plots.set(key, texture);
    return texture;
  }

  private stage(b: BuildingEntity, engine: IGameEngine): Stage {
    if (!b.constructed) return b.buildProgress < 0.55 ? Stage.Ploughed : Stage.Sown;
    const left = b.farmFoodRemaining ?? 0;
    let season = this.seasons.get(b);
    // Mill upgrades change the next seed batch. Don't suddenly cut a swath from
    // every standing crop on the tick research finishes.
    if (!season || left > season.left) {
      season = { capacity: getFarmMaxFood(engine.players[b.ownerId]), left };
      this.seasons.set(b, season);
    }
    season.left = left;
    const ratio = left / season.capacity;
    if (ratio > 0.96) return Stage.Green;
    if (ratio > 0.65) return Stage.Ripe;
    if (ratio > 0.4) return Stage.FirstCut;
    if (ratio > 0.17) return Stage.HalfCut;
    return Stage.LastCut;
  }

  /** Topmost ears move with a travelling gust. The earth, seed and cut
   * stalks remain fixed to the plot. Keep every tuft on its original row. */
  wind(g:Graphics,b:BuildingEntity,engine:IGameEngine,time:number) {
    const stage=this.stage(b,engine);
    if (stage<Stage.Green) return;
    const dir=(b.tileX*7+b.tileY*11+b.id)%VARIANTS===1?-1:1;
    const green=stage===Stage.Green;
    const t=time*2.67-b.tileX*.8+b.tileY*.45;
    for(let r=CUT_ROWS[stage];r<ROWS;r++){
      const v=12+r*(120/(ROWS-1));
      for(let i=0;i<7;i++){
        const u=17+i*18+Math.sin(r*87+i*12)*6;
        const x=(u-v)*dir, y=(u+v)*.5-72;
        const wave=Math.sin(t-x*.041-y*.035)+.55*Math.sin(t*1.8-y*.092);
        const h=(green?8.4:11.3)-Math.abs(wave)*1.1;
        const lean=2.3+wave*2;
        g.moveTo(x,y-h*.52).lineTo(x+lean,y-h)
          .stroke({color:green?0xcbd161:0xf7c763,width:1.3,alpha:.83});
        g.moveTo(x+lean,y-h).lineTo(x+lean*1.33,y-h-2)
          .stroke({color:green?0xf2ee91:0xfff4bd,width:1.65,alpha:.75+.15*wave});
      }
    }
  }

  destroy(): void {
    for (const texture of this.plots.values()) texture.destroy(true);
    this.plots.clear();
  }
}

type Point = [number, number];

/** Local coordinates run along and across the rows. Both axes cover 144 units.
 * Seeds are split by layer so a harvest never changes the soil or the fence. */
function paintPlot(ctx: CanvasRenderingContext2D, variant: number, stage: Stage): void {
  const seed = 1867 + variant * 7919;
  const dir = variant === 1 ? -1 : 1;
  const project = (u: number, v: number): Point => [(u - v) * dir, (u + v) * 0.5 - 72];
  const line = (x: number, y: number, endX: number, endY: number, width: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
  };
  const oval = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  const atEdge = (side: number, t: number, inset: number): Point => {
    if (side === 0) return project(t, inset);
    if (side === 1) return project(144 - inset, t);
    if (side === 2) return project(144 - t, 144 - inset);
    return project(inset, 144 - t);
  };
  const rng = new SeededRNG(seed);
  ctx.lineCap = 'round';

  // A shallow bank around the plot, irregular and worn on the approaches.
  const soil = ctx.createLinearGradient(-65, -62, 56, 60);
  soil.addColorStop(0, '#b38b54');
  soil.addColorStop(0.5, '#89603c');
  soil.addColorStop(1, '#a07848');
  ctx.beginPath();
  for (let s = 0; s < 4; s++) {
    for (let i = 0; i < 144; i += 2) ctx.lineTo(...atEdge(s, i, rng.range(0.5, 3)));
  }
  ctx.closePath();
  ctx.strokeStyle = '#32241775';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.fillStyle = soil;
  ctx.fill();

  const rowAt = (r: number, u: number): number =>
    12 + r * (120 / (ROWS - 1)) + 0.82 * Math.sin(u * 0.053 + r * 0.35 + variant) +
    0.46 * Math.sin(u * 0.132 + r);

  // Shaded furrows, ridges and the cast shadow of the uncut rows.
  const cut = CUT_ROWS[stage];
  for (let r = 0; r < ROWS; r++) {
    const ridge = (offset: number, width: number, color: string) => {
      ctx.beginPath();
      for (let u = 9; u <= 135; u += 6) ctx.lineTo(...project(u, rowAt(r, u) + offset));
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    ridge(0, 8.1, '#634126');
    ridge(0.5, 6, '#482e20');
    ridge(1.2, 4.6, '#7b5031');
    ridge(2.7, 2.1, '#a77543');
    ridge(3.4, 0.7, '#d8a65d');
    if (stage >= Stage.Green && r >= cut) ridge(-2 * dir, 7.5, '#25180ce0');
  }
  for (let i = 0; i < 2400; i++) {
    const [x, y] = project(rng.range(2, 142), rng.range(2, 142));
    ctx.fillStyle = rng.next() < 0.53 ? '#2e211553' : '#f5cf833b';
    ctx.fillRect(x, y, rng.range(0.45, 2.25), rng.range(0.45, 1.2));
  }

  // Verge grasses, chips of flint, cornflowers and poppies.
  for (let s = 0; s < 4; s++) {
    for (let i = 0; i < 94; i++) {
      const t = rng.range(1, 143);
      const [x, y] = atEdge(s, t, rng.range(-1, 5));
      if (i % 5 === 0) {
        const w = rng.range(0.7, 2);
        oval(x + 0.6, y + 0.4, w + 0.4, w * 0.62, '#4e3929');
        oval(x, y, w, w * 0.58, '#9c8469');
        line(x - 0.68 * w, y - 0.3 * w, x, y - 0.4 * w, 0.65, '#e1cda0');
      } else if (Math.sin(t * 0.13 + s * 2 + variant) + rng.next() > 0.28) {
        const h = rng.range(1.6, 5);
        oval(x + 1, y + 0.2, 2.6, 0.94, '#3428128a');
        line(x, y, x + 2, y - h * 0.65, 1.5, '#495222');
        line(x, y, x - 1, y - h, 1.25, '#7c8830');
        line(x - 1, y, x - 2.5, y - h * 0.76, 0.83, '#bac454');
        if (i % 8 === 0) {
          oval(x - 1, y - h, 1.4, 1, i % 16 === 0 ? '#bb3b24' : '#6a85ac');
          oval(x - 1.4, y - h - 0.55, 0.66, 0.44, '#ffe3a1');
        }
      }
    }
  }

  // Short lengths of split rail leave open approaches on all four sides.
  function fence(s: number, start: number, count: number): void {
    const posts: Point[] = [];
    for (let i = 0; i < count; i++) {
      const [x, y] = atEdge(s, start + 15 * i, 3);
      const h = rng.range(8, 11);
      line(x, y, x + h * 0.73, y + h * 0.23, 2.6, '#241b117b');
      line(x, y, x, y - h, 3, '#392616');
      line(x - 0.48, y - 1, x - 0.48, y - h, 1.65, '#8b5b31');
      line(x - 1, y - 1.3, x - 1, y - h, 0.6, '#c79253');
      oval(x, y - h, 1.4, 0.8, '#dbb678');
      posts.push([x, y - h + 2.6]);
    }
    for (let i = 1; i < count; i++) {
      const [x, y] = posts[i - 1];
      const [a, b] = posts[i];
      line(x, y, a, b, 2.45, '#422718');
      line(x, y - 0.3, a, b - 0.3, 1.5, '#9c6532');
      line(x, y - 0.88, a, b - 0.88, 0.65, '#e6bd76');
      oval(a, b, 0.52, 0.56, '#342413');
    }
  }
  fence(variant === 2 ? 3 : 0, 20 + variant * 12, 4);

  // Paint each row back to front. Smaller clumps interrupt the crest, opening
  // occasional patches of the furrow. Only the heads catch the brightest light.
  for (let r = 0; r < ROWS && stage > Stage.Ploughed; r++) {
    const row = new SeededRNG(seed + 617 * r);
    const stubble = r < cut;
    const ripe = stage >= Stage.Ripe;
    const height = stubble ? 2.4 : stage === Stage.Sown ? 3.1 : ripe ? 11.7 : 8.7;
    for (let i = 0; i < 88; i++) {
      const u = 9 + i * 1.44 + row.range(-0.68, 0.68);
      const [x, y] = project(u, rowAt(r, u) + row.range(-1.6, 1.6));
      const wave = Math.sin(u * 0.18 + r * 0.55) * 0.07 + Math.sin(u * 0.04 - r) * 0.08;
      const h = height * (row.range(0.76, 1.05) + wave);
      const lean = 1.2 + wave * 5;
      if (stubble) {
        line(x, y, x - 0.55, y - h, 1.2, '#b68138');
        line(x, y - h * 0.8, x + 0.68, y - h * 1.4, 0.86, '#ffda78');
        line(x + 1, y, x + row.range(2, 6), y + row.range(-1.5, 1.5), 0.7, '#d4a351');
        continue;
      }
      line(x + 0.55, y, x + lean, y - h * 0.86, 3, ripe ? '#755020' : '#3a4d1a');
      line(x, y - 0.6, x - 1.3, y - h * 0.75, 1.6, ripe ? '#b3812d' : '#718222');
      line(x + 0.5, y - 0.4, x + 2.9, y - h * 0.61, 1.05, ripe ? '#d39e3d' : '#98a633');
      const lit = row.next() + wave > 0.52;
      const stem = ripe ? (lit ? '#ecc253' : '#c8912f') : (lit ? '#c1c348' : '#97a32f');
      const tip = ripe ? (lit ? '#fff09b' : '#f7c658') : (lit ? '#f4dc69' : '#cbd04d');
      line(x, y - h * 0.36, x + lean, y - h, 1.15, stem);
      line(x - 0.25, y - h * 0.36, x - 1.96, y - h * 0.83, 0.72, stem);
      if (stage === Stage.Sown) continue;
      line(x + lean, y - h + 1, x + lean + 1, y - h - 1.5, 1.9, stem);
      line(x + lean - 0.5, y - h, x + lean + 0.9, y - h - 1.65, 0.93, tip);
      line(x - 1.7, y - h * 0.8, x - 1.2, y - h * 0.98, 1.03, tip);
    }
  }

  // Tied shocks sit only where grain has already been reaped.
  for (let r = 1; r < cut; r += 4) {
    const [x, y] = project(19 + ((variant * 19 + r * 17) % 103), rowAt(r, 70));
    oval(x + 3.5, y + 0.7, 9, 3.3, '#291b0e8f');
    oval(x, y, 5.6, 2.3, '#402917');
    for (let i = 0; i < 24; i++) {
      const offset = rng.range(-4.8, 4.8);
      const h = rng.range(11, 15);
      const color = offset < 1 ? (i % 3 ? '#eabc58' : '#ffe794') : '#a8702c';
      line(x + offset, y - Math.abs(offset) * 0.19, x + offset * 0.36, y - 7.5, 1.2, color);
      line(x + offset * 0.36, y - 7.5, x + offset * 0.95, y - h, 1.38, color);
    }
    line(x - 2, y - 7, x + 2, y - 7.3, 2.3, '#532e17');
    line(x - 1.7, y - 7.4, x + 1.4, y - 7.6, 0.68, '#d2964e');
  }
  fence(variant === 0 ? 1 : 2, 12 + variant * 26, 3);
}
