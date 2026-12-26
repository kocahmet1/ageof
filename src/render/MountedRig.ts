import type { ActorPose } from './ActorPose';

// Dimensions in miniature space. f is forward, r is the animal's right,
// h is height after foreshortening. A hoof's travel during stance is linear.
const TAU = 2 * Math.PI;
const iron = ['#28202a', '#474852', '#98a6b1', '#f2f7f4'];
const gold = ['#422519', '#8d532b', '#db9b46', '#fff0ac'];
const hide = ['#231516', '#502b1d', '#925634', '#dda26b'];
const black = ['#130e13', '#271a1a', '#4a322c', '#836051'];
const ivory = ['#46322a', '#99795a', '#dfcca1', '#fff3d4'];
const skin = ['#472321', '#99522d', '#da9462', '#ffdeb0'];
const coatBay = ['#301815', '#71331c', '#b55b29', '#efac63'];
const coatSeal = ['#170f15', '#382024', '#674030', '#b47950'];
const coatGrey = ['#291e1c', '#544844', '#988a7d', '#e3d6b7'];
const coatDune = ['#4b2c20', '#94613d', '#cea162', '#ffdf94'];
const outline = '#281b18';
type Pt = [x: number, y: number];
type Color = string | CanvasGradient;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - x * 2));
const shift = ([x, y]: Pt, dx: number, dy: number): Pt => [x + dx, y + dy];

function dyed(rgb: number): string[] {
  const tint = (brightness: number, white: number) => {
    const channel = (n: number) => Math.min(255, Math.round((n & 255) * brightness + white));
    return 'rgb(' + channel(rgb >> 16) + ',' + channel(rgb >> 8) + ',' + channel(rgb) + ')';
  };
  return [tint(.21, 9), tint(.62, 2), tint(1, 0), tint(.78, 65)];
}

/** Draws one pose into an already positioned sprite cell. No frame history needed. */
export function drawMounted(ctx: CanvasRenderingContext2D, pose: ActorPose): void {
  const { type, phase, state } = pose;
  const scout = type === 'scout_cavalry' || type === 'light_cavalry';
  const knight = type === 'knight' || type === 'cavalier';
  const archer = type === 'cavalry_archer' || type === 'heavy_cavalry_archer';
  const camel = !(scout || knight || archer);
  const mameluke = type === 'mameluke' || type === 'elite_mameluke';
  const noble = type === 'cavalier' || type === 'elite_mameluke';
  const heavy = knight || mameluke || type.startsWith('heavy_');
  const travelling = state === 'walk';
  const charging = pose.tactic === 'charge';
  const attacking = state === 'attack';
  const t = TAU * phase;
  const fall = state === 'die' ? ease(phase * 1.3) : 0;
  const thrust = attacking ? ease((phase - .19) / .17) * (1 - ease((phase - .39) / .39)) : 0;
  const wind = attacking ? ease(phase / .15) * (1 - ease((phase - .2) / .16)) : 0;
  const release = attacking ? ease(phase / .28) * (1 - ease((phase - .34) / .055)) : 0;
  const beat = Math.cos(2 * t - 2.16);
  const bounce = travelling ? (charging ? -Math.cos(t - .63)*1.77 : -beat * (camel ? .76 : 1.17)) : Math.sin(t) * .38;
  const sway = travelling ? Math.sin(t) * (camel ? 1.35 : .43) : .4 * Math.sin(t);
  const h = (camel ? 24.6 : 23.4) + bounce + wind * 1.4 - fall * 16;
  const a = pose.facing + Math.PI / 4;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const near = c < -1e-6 ? -1 : 1;
  const front = s > 1e-6;
  const coat = camel ? coatDune : knight ? coatGrey : archer ? coatSeal : coatBay;
  const team = dyed(pose.team);
  const trim = heavy || camel ? gold : ivory;
  const tack = camel ? hide : black;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Project the same set of articulated joints into each heading. Lateral
  // displacement remains visible even when a limb points straight at the camera.
  function p(f: number, r: number, z: number): Pt {
    return [f * c - r * s, (f * s + r * c) * .5 - z];
  }
  function fill(color: Color, edge: Color | null = null, width = .8) {
    ctx.fillStyle = color;
    ctx.fill();
    if (edge) {
      ctx.lineWidth = width * .79;
      ctx.strokeStyle = edge;
      ctx.stroke();
    }
  }
  function shape(pts: Pt[], color: Color, edge: Color | null = null, width = .8) {
    ctx.beginPath();
    ctx.moveTo(...pts[0]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(...pts[i]);
    ctx.closePath();
    fill(color, edge, width);
  }
  function line(pts: Pt[], color: Color, width: number) {
    ctx.beginPath();
    ctx.moveTo(...pts[0]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(...pts[i]);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function curve(from: Pt, ctrl: Pt, to: Pt, color: Color, width: number) {
    ctx.beginPath();
    ctx.moveTo(...from);
    ctx.quadraticCurveTo(...ctrl, ...to);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function oval(at: Pt, rx: number, ry: number, color: Color, edge: Color | null = null, width = .75, angle = 0) {
    ctx.beginPath();
    ctx.ellipse(...at, rx, ry, angle, 0, TAU);
    fill(color, edge, width);
  }
  function lit([x, y]: Pt, rx: number, ry: number, palette: string[]) {
    const g = ctx.createLinearGradient(x - .33 * rx, y - ry, x + .33 * rx, y + ry);
    g.addColorStop(0, palette[3]);
    g.addColorStop(.22, palette[2]);
    g.addColorStop(.66, palette[1]);
    g.addColorStop(1, palette[0]);
    return g;
  }
  function bulb(at: Pt, rx: number, ry: number, palette: string[], edge: Color | null = null, angle = 0) {
    oval(at, rx, ry, lit(at, rx, ry, palette), edge, .78, angle);
  }
  // Taper a limb or piece of tack between its two projected joints.
  function link(from: Pt, to: Pt, r0: number, r1: number, palette: string[], edge: Color | null = null) {
    const dx = to[0] - from[0], dy = to[1] - from[1];
    const d = Math.max(.01, Math.hypot(dx, dy));
    const nx = -dy / d, ny = dx / d;
    const col = lit(shift(from, dx / 2, dy / 2), Math.abs(dx) / 2 + r0, Math.abs(dy) / 2 + r1, palette);
    ctx.beginPath();
    ctx.moveTo(...shift(from, nx * r0, ny * r0));
    ctx.lineTo(...shift(to, nx * r1, ny * r1));
    ctx.quadraticCurveTo(...shift(to, -ny * r1, nx * r1), ...shift(to, -nx * r1, -ny * r1));
    ctx.lineTo(...shift(from, -nx * r0, -ny * r0));
    ctx.quadraticCurveTo(...shift(from, ny * r0, -nx * r0), ...shift(from, nx * r0, ny * r0));
    ctx.closePath();
    fill(col, edge, .62);
  }

  function leg(fore: boolean, side: number) {
    // Diagonal pairs trot together. Camels pace with the two feet on one side.
    const offset = charging ? (fore ? .36 : 0) + (side > 0 ? .14 : 0) : (side > 0 ? .5 : 0) + (fore ? 0 : camel ? .08 : .47);
    const u = (phase + offset) % 1;
    const stance = charging ? .29 : camel ? .33 : .35;
    const stride = camel ? 74.7 : 66.5;
    const reach = stance * stride / 2;
    const swing = Math.max(0, (u - stance) / (1 - stance));
    const lift = Math.sin(swing * Math.PI) ** 2;
    // The return starts and ends with matching ground speed, so the hoof
    // rolls through contact instead of stopping at the end of its arc.
    const travel = reach - stride * u + stride * ease(swing);
    const root = fore ? 10.7 : -10.9;
    const f = root + (travelling ? travel : (fore ? 1.6 : -1.7) * side - 1.4 * Number(!fore));
    const footZ = (travelling ? lift * (fore ? 8.5 : 7.6) : 0) + .65;
    const r = side * 3.6;
    const hoof = p(f, r, footZ);
    const fetlock = p(f - .82, r, footZ + 2.95);
    const tuck = travelling ? lift : 0;
    const flex = fore ? 1 : -1;
    const knee = p(mix(root, f, .62) + flex * (1.1 + tuck * 4.6 + fall * 6),
      r, mix(h, footZ, .57) + tuck * 3.1);
    const elbow = p(mix(root, f, .28) - flex * (fore ? 1.7 : 2.7), r, h - 6.2 + tuck * 1.8);
    const thigh = p(root, r + sway, h + .45);
    const far = side !== near;
    const below = camel ? coat : fore === (side === 1) && !knight ? ivory : black;
    const limb = far && !camel ? coatSeal : coat;
    link(thigh, elbow, camel ? 2.2 : 3.35, camel ? 1.48 : 2.32, limb, outline);
    link(elbow, knee, camel ? 1.45 : 1.91, 1.03, limb, outline);
    link(knee, fetlock, 1.13, .81, below, outline);
    link(fetlock, hoof, .84, 1.18, below, outline);
    bulb(knee, 1.28, 1.35, camel ? hide : below);
    bulb(hoof, camel ? 2.05 : 1.69, 1.22, camel ? hide : black, outline);
    line([shift(hoof, -1.4, .7), shift(hoof, 1.38, .7)], '#170e12', .9);
    if (!far) {
      line([shift(elbow, -.74, .7), shift(knee, -.6, -.2)], limb[2], .65);
      line([shift(knee, -.53, .7), shift(fetlock, -.32, -.15)], below[2], .52);
    }
  }

  function tail() {
    const curl = travelling ? Math.sin(t - .8) : Math.sin(t) * .6 + Math.sin(t * 2) * .35;
    const x = travelling ? -25 : -20;
    const root = p(-14.4, sway, h + 3.9);
    const mid = p(-21.2, 3.4 * curl, h + (travelling ? 4 : 1));
    const tip = p(x - 1.5 * curl, curl * 6.5, h - (travelling ? 5 : 13) + 2 * curl);
    if (camel) {
      curve(root, mid, tip, coat[1], 1.55);
      bulb(tip, 1.12, 2.2, hide);
      return;
    }
    curve(root, mid, tip, outline, 4.1);
    curve(shift(root, 0, -1.2), shift(mid, 0, -1), shift(tip, 0, -1), black[2], 2.1);
    for (let i = -2; i <= 2; i++) {
      curve(shift(root, i * .42, -.5), shift(mid, i * 1.35, -i * 1.05),
        shift(tip, i * 1.13 + curl * 1.4, 1.5 + i * curl), i === 1 ? black[3] : black[1], .85);
    }
  }

  function barrel() {
    // Three overlapping volumes form the rib cage, haunch and shoulder.
    const belly = p(.25, sway, h);
    const bodyWidth = Math.hypot(c * 16.85, s * 7.15);
    const bellyHeight = camel ? 6 : 7.23;
    const tilt = Math.atan2(s * c * 108, c * c * 185 + 17) * .78;
    const length = Math.hypot(bodyWidth, 6.75 * s);
    bulb(belly, length, bellyHeight, coat, coat[0], tilt);
    const hind = p(-10.15, sway, h + .7);
    const shoulder = p(10.1, sway, h + .55);
    for (const joint of front ? [hind, shoulder] : [shoulder, hind]) {
      const rear = joint === hind;
      const width = (rear ? 6.95 : 6.66) - Number(camel) * 1.2;
      bulb(joint, width, width + .59, coat);
      curve(shift(joint, -width * .87, 0), shift(joint, -width * .6, -width * 1.15),
        shift(joint, 2.3, -width * .86), coat[3], .82);
      curve(shift(joint, width * .62, 2), shift(joint, width * .45, 4),
        shift(joint, -1, width), coat[1], 1.25);
    }
    if (camel) bulb(p(-1, sway, h + 5.3), 6.35, 5.65, coat);
    if (front) {
      const chest = p(16.5, sway, h);
      curve(p(11.7, -5.75, h + 3), shift(chest, 0, 3.45), p(11.7, 5.75, h + 3), tack[0], 2.1);
      curve(p(11.7, -5.75, h + 3.4), shift(chest, 0, 3), p(11.7, 5.75, h + 3.4), tack[2], .66);
      bulb(shift(chest, 0, 1.25), 1.45, 1.62, gold, outline);
    }
  }

  function saddle() {
    for (const side of [-near, near]) {
      const q = (x: number, z: number, width = 6.6) => p(x, sway + side * width, h + z);
      const hem = heavy ? -6.4 : -3.9;
      const rear = heavy ? -14.7 : -10.3;
      const top = q(-2, 6.95, 2.1);
      const edges = [q(rear, 1.8, 5.8), q(rear + 1.1, hem + 1), q(-5.3, hem - .7),
        q(5.1, hem + .4), q(7.65, 2.8, 5.5)];
      const upper = [q(rear + 3, 6.7, 1.1), top, q(6.8, 6.9, 1.35)];
      shape([...upper, ...edges.slice().reverse()], lit(q(-3, 1), 2, 6, team), outline, .86);
      line(edges, trim[2], 1.2);
      line(edges.map(([x, y]): Pt => [x, y - 1.5]), team[3], .56);
      for (let x = rear + 2.9; x < 5.1; x += 3) {
        line([q(x, 3.8, 5.9), q(x - .78, hem + 1.7)], team[1], .67);
        if (camel) line([q(x, hem), q(x - .5, hem - 2.35)], gold[2], 1.03);
      }
      if (heavy) {
        // The scalloped edge trails behind the saddle on each stride.
        for(let j=0;j<5;j++){
          const f=rear+2+j*3.44;
          const wave=Math.sin(t*2+j*.7)*(travelling?1.42:.41);
          const a=q(f,hem+.5), b=q(f+3.28,hem+.5);
          const end=q(f+1.55-(travelling?1.41:0),hem-2.86+wave,7.15);
          shape([a,b,end],team[j%2?2:1],trim[2],.49);
          oval(end,.49,.6,trim[3]);
        }
      }
      const emblem = heavy ? -10.5 : -7.15;
      shape([q(emblem, 2.7), q(emblem + 1.65, .35), q(emblem, -1.85), q(emblem - 1.65, .35)], trim[3]);
      line([q(-3.3, 6.1, 3.2), q(-2.3, hem + .18)], hide[0], 1.9);
      line([q(-3.65, 6.2, 3.2), q(-2.68, hem + .18)], hide[2], .67);
    }
    const seat = p(0, sway, h + 7.3);
    bulb(seat, 7.4, 2.86, hide, outline, .51 * s * c);
    if (scout) {
      link(p(-7.5, sway - 4.1, h + 7.4), p(-7.5, sway + 4.1, h + 7.4), 1.96, 1.96, ivory, outline);
      const roll = p(-7.5, sway + near * 4.1, h + 7.4);
      bulb(roll, 1.94, 1.95, hide, hide[0]);
      oval(roll, .99, .89, hide[1], ivory[1], .48);
    }
  }

  const neckBob = travelling ? Math.sin(2 * t - 1) * 1.55 : Math.sin(t + .36) * 1.18;
  const look = sway + (travelling ? .38 * Math.sin(t) : 1.8 * Math.sin(t + .57));
  const pollX = (camel ? 24 : 18.6) + thrust * 1.84 + Number(travelling);
  const pollZ = h + (camel ? 8.4 : 11) + neckBob + wind * 2 - thrust;
  const noseX = pollX + (camel ? 6.4 : 5.64);
  const noseZ = pollZ - (camel ? 2.83 : 6.72) + neckBob * .38;
  function bit(side: number) { return p(noseX - .68, look + side * 2.1, noseZ - .6); }
  function neck() {
    const nape = p(pollX, look, pollZ);
    const muzzle = p(noseX, look, noseZ);
    const base = p(11.5, sway, h + 2);
    if (camel) {
      const throat = p(18.1, sway, h + .6);
      link(base, throat, 4.2, 2.77, coat);
      link(throat, nape, 2.91, 2.56, coat, coat[1]);
      curve(shift(base, 0, 2.9), shift(throat, 0, 5.72), shift(nape, 0, 1.6), coat[1], 1.1);
      curve(shift(base, 0, -3.5), shift(throat, 0, -1.4), shift(nape, 0, -2.6), coat[3], .8);
      bulb(throat, 2.96, 2.84, coat);
      bulb(shift(throat, 0, 3.3), 1.1, 1.5, gold);
    } else {
      const crest = p(13.74, sway, h + 8.32 + neckBob * .53);
      link(base, nape, 5.5, 3.96, coat);
      bulb(crest, 4, 3.33, coat);
      const start = p(7.4, sway, h + 6.32);
      const end = shift(nape, 0, -2.58);
      curve(start, shift(crest, 0, -5.25), end, black[0], 3.12);
      curve(shift(start, 0, -.94), shift(crest, 0, -6.53), end, black[2], 1.4);
      for (let i = 1; i < 8; i++) {
        const v = i / 8;
        const edge = p(mix(8, pollX, v), mix(sway, look, v),
          mix(h + 6.83, pollZ + 2.66, v) + 2.45 * Math.sin(v * Math.PI));
        const tip = shift(edge, -c * (travelling ? 3.35 : 1.73) - s * near, 2.13 - s);
        line([edge, tip], i % 2 ? black[0] : black[1], 1.14);
      }
      if (knight) {
        for (let i = 0; i < 4; i++) {
          const back = p(10.3 + 1.8 * i, sway, h + 7.1 + i * 1.41 + neckBob * .5);
          const front = p(13 + 1.8 * i, sway + near * 3.9, h + 3.4 + i * 1.27 + neckBob * .5);
          link(back, front, 1.8, 1.44, iron, outline);
          line([shift(back, -.43, -.64), shift(front, -.4, -.3)], iron[3], .59);
        }
      }
    }
    const face = knight ? iron : coat;
    for (const side of [-1, 1]) {
      const ear = p(pollX - 1.06, look + side * 1.97, pollZ + 2.55);
      const tip = p(pollX - 1.15 + .76 * Math.cos(t + side), look + side * 2.83, pollZ + (camel ? 4.3 : 6.22));
      link(ear, tip, 1.04, .26, camel ? coat : black, outline);
    }
    bulb(nape, 3.9, 3.62, face, face[0]);
    link(nape, muzzle, 3.67, 2.26, face, face[0]);
    bulb(muzzle, 2.64, 2.04, camel ? hide : black, outline);
    if (!knight && !camel && (front || Math.abs(c) > .65)) {
      line([p(pollX + 2, look, pollZ + 1.32), p(noseX, look, noseZ + 1.4)], ivory[3], 1.18);
    }
    if (front || Math.abs(c) > .65) {
      const brow = p(pollX + 2, look, pollZ + 1.72);
      curve(p(pollX, look - 3, pollZ + 1.72), shift(brow, 0, 1.08), p(pollX, look + 3, pollZ + 1.72), tack[0], 1.1);
      bulb(brow, .89, .84, gold);
      for (const side of [-1, 1]) {
        if (side !== near && Math.abs(c) > .55) continue;
        const eye = p(pollX + 1.45, look + side * 2.65, pollZ + .04);
        const cheek = p(pollX - .82, look + side * 3.3, pollZ + 1.55);
        line([cheek, bit(side)], tack[0], 1.38);
        line([shift(cheek, 0, -.32), shift(bit(side), 0, -.32)], tack[3], .55);
        bulb(bit(side), .9, .92, gold, outline);
        oval(eye, .92, .74, '#130e0c');
        oval(shift(eye, -.28, -.22), .3, .26, '#fff9d7');
        oval(p(noseX + .53, look + side * 1.49, noseZ + .41), .54, .41, '#170e0e');
      }
    }
  }

  const ride = h + (camel ? 9.22 : 8.2) + (travelling ? -.65 * Math.cos(2 * t - .78) : 0);
  const lean = (charging ? 5.1 : travelling ? 2.08 : .28) + thrust * 4.6 - wind * 1.82 + bounce * .22;
  const pelvis = p(-.4, sway, ride);
  const rider = (f: number, r: number, z: number) =>
    p(f + lean * Math.min(1, Math.max(0, z / 10)), sway + r, ride + z - fall * (z + 4) * .67);
  function boot(side: number) {
    const knee = rider(3.26, side * 7, -6.33);
    const ankle = rider(.53, side * 7.35, -13.43 + bounce * -.36);
    const toe = rider(3.6, side * 7.35, -13.82 + bounce * -.36);
    const armor = heavy ? iron : hide;
    link(rider(-1.75, side * 2.7, .2), knee, 2.33, 1.89, armor, outline);
    link(knee, ankle, 1.86, 1.16, heavy ? iron : black, outline);
    bulb(knee, 1.84, 1.73, armor, outline);
    link(ankle, toe, 1.34, 1.06, black, outline);
    line([rider(2.7, side * 6, 0), shift(toe, -.4, 1.02), shift(ankle, 0, .96)], gold[2], .87);
  }
  function torso() {
    const chest = rider(0, 0, 8.48);
    const armor = knight ? iron : heavy || archer ? gold : camel ? ivory : hide;
    const mantle = rider(-3, 0, 11.2);
    const hem = rider(-8.8 - 3.9 * Number(travelling), 1.14 * Math.sin(t), 1.2 + (travelling ? 3 : 1) * Math.sin(t));
    shape([rider(-2, -4, 11.5), rider(-2, 4, 11.5), shift(hem, 4.2, .69), hem,
      shift(hem, -3.46, -.7)], lit(mantle, 5, 9, team), team[0]);
    line([mantle, shift(hem, -.48, -1)], team[3], .79);
    link(pelvis, chest, 3.83, 5.23, armor, outline);
    bulb(chest, 5, 4, armor);
    for (let i = 0; i < (heavy ? 4 : 2); i++) {
      const z = 4.3 + 1.48 * i;
      curve(rider(0, -4.5, z), rider(front ? 5 : -5, 0, z - .64), rider(0, 4.5, z), armor[1], .68);
    }
    link(rider(-.1, 0, .1), rider(.08, 0, 2.12), 4.55, 4.12, team, team[0]);
    line([rider(0, -4.45, 2.2), rider(0, 4.45, 2.2)], trim[2], .76);
    if (archer) {
      const quiver = rider(-4.16, 3, 11.3);
      link(rider(-3.9, 2.7, .35), quiver, 1.5, 1.91, hide, outline);
      for (let i = 0; i < 4; i++) {
        const tip = shift(quiver, -3 + i * 1.3, -4.65 + i % 2);
        line([quiver, tip], ivory[2], .8);
        line([shift(tip, .43, 1.4), tip], team[2], 1.25);
      }
    }
    if (!front) {
      link(rider(-3.72, 0, 10.45), rider(-4.76, 0, 2), 4.24, 3.56, team);
      line([rider(-3.78, 0, 9.3), rider(-4.88, 0, 3.7)], trim[2], 1.01);
    }
  }
  function head() {
    const center = rider(.58, 0, 15.7);
    const helm = rider(.46, 0, 17.24);
    const cap = camel && !mameluke ? ivory : iron;
    const face = rider(2.36, 0, 15.22);
    bulb(rider(0, 0, 12.7), 4.05, 2.35, team, team[0]);
    bulb(center, 3.62, 4.46, black, outline);
    if (front || Math.abs(c) > .75) {
      bulb(face, 2.65, 3.42, knight ? iron : skin);
      const eyes = rider(3.98, 0, 15.68);
      line([shift(eyes, -1.76, -.16), shift(eyes, 1.78, .1)], outline, .85);
      line([eyes, rider(4.48, 0, 14.12)], knight ? iron[2] : skin[3], .79);
      if (camel || knight) bulb(rider(2.53, 0, 13.41), 2.59, 1.52, knight ? iron : team);
    }
    bulb(helm, 3.99, 3.68, cap, outline);
    const left = shift(helm, -4.25, .76), right = shift(helm, 4.21, .76);
    curve(left, shift(helm, 0, 2.5), right, cap[0], 1.84);
    curve(shift(left, 0, -.53), shift(helm, 0, 1.95), shift(right, 0, -.53), camel || noble ? gold[2] : iron[3], .75);
    curve(shift(helm, -.35, -3.48), shift(helm, -1.5, -1.4), shift(helm, -1.08, .92), cap[3], .78);
    if (knight || noble || type === 'light_cavalry') {
      const plume = rider(-5.21, 1.81 * Math.sin(t), 22.8 + Math.sin(t));
      const bend = rider(-1.66, 0, noble ? 28 : 25);
      curve(shift(helm, 0, -3.47), bend, plume, team[0], 2.87);
      curve(shift(helm, 0, -3.6), shift(bend, 0, -.56), plume, team[2], 1.9);
      curve(shift(helm, 0, -3.87), shift(bend, 0, -1.95), plume, team[3], .71);
      if(knight){
        const socket=shift(helm,0,-3.3);
        bulb(socket,1.18,.97,gold,outline);
        for(let i=0;i<4;i++){
          const tail=rider(-6.1-i*1.25,1.67*Math.sin(t+i*.25),22.3-i*.58+Math.sin(t+i*.36)+(travelling?2:0));
          curve(socket,shift(bend,-i*.84,-i*.3),tail,team[i%2?3:2],1.45-i*.24);
        }
      }
    } else if (archer) {
      link(shift(helm, 0, -2.54), shift(helm, 0, -5.66), 2.04, .31, iron, outline);
    }
  }

  function arm(side: number) {
    const right = side === 1;
    const shoulder = rider(0, side * 4.21, 10.14);
    const extended = archer ? release : thrust;
    const hand = archer
      ? right ? rider(6.45 - release * 4.46, 2.95, 7.45 + release * 4.83)
        : rider(9.32 + 3 * release, -2.58, 8.12 + 4 * release)
      : right ? rider(6.58 + extended * 5.2 - wind * 3.94, 7.32 + extended * 1.4, 5.91 + wind * 7.63 - thrust * 1.89)
        : rider(6.88, -3.84, 5.62);
    const elbow = archer && right
      ? rider(-1.9 - release * 3.5, 6.6, 6.22 + release * 5.66)
      : rider(.49 + extended * 4.97, side * 6.55, 4.73 + (right ? wind * 4.47 : 0) + (archer ? 4 * release : 0));
    if (!right) {
      for (const sign of [-1, 1]) {
        if (sign !== near && !front) continue;
        const sag = p(14, sign * 4.5, h + 2.85);
        curve(hand, sag, bit(sign), tack[0], .99);
        curve(shift(hand, 0, -.41), shift(sag, 0, -.47), shift(bit(sign), 0, -.34), hide[3], .45);
      }
    }
    link(shoulder, elbow, 2.24, 1.58, heavy ? iron : camel ? ivory : team, outline);
    link(elbow, hand, 1.62, 1.07, heavy ? iron : hide, outline);
    bulb(shoulder, 2.71, 2.56, heavy ? iron : team, outline);
    bulb(elbow, 1.59, 1.48, heavy ? iron : hide);
    if (archer && !right) {
      const arc = (f: number, z: number) => shift(hand, f * c, f * s * .5 - z);
      const top = arc(-2.1, 12.3), bottom = arc(-2.1, -11.93);
      const string = arc(-2.45 - release * 7.8, .11);
      line([top, string, bottom], ivory[3], .57);
      for (const sign of [-1, 1]) {
        const tip = sign > 0 ? top : bottom;
        curve(tip, arc(5.1, sign * 6.75), hand, outline, 1.88);
        curve(tip, arc(5.1, sign * 6.75), hand, gold[2], .94);
      }
      if (phase < .36 || phase > .88 || !attacking) line([string, arc(6.34, .08)], ivory[2], .89);
    } else if (!archer && !right) {
      const center = rider(3.24, -7.43, 7.84);
      const w = 3.94 + Math.abs(c) * 2;
      const rim = knight || mameluke ? gold : iron;
      bulb(center, w, 6.62, rim, outline);
      bulb(center, w - .86, 5.77, team, team[0]);
      shape([shift(center, 0, -4.83), shift(center, w * .48, -.18), shift(center, 0, 4.78),
        shift(center, -w * .48, -.18)], trim[2]);
      bulb(center, 1.84, 1.95, rim, outline);
      for (const sign of [-1, 1]) oval(shift(center, (w - 1.36) * sign, 0), .54, .59, trim[3]);
    } else if (!archer) {
      const angle = charging ? -.14 - thrust*.15 + bounce*.023 : scout ? -.23 - thrust * .16 + wind * .43 + bounce * .025
        : .96 + wind * .88 - thrust * 1.35 + bounce * .04;
      const reach = (len: number, lateral = 0, bend = 0) => {
        const df = Math.cos(angle) * len;
        return shift(hand, df * c - lateral * s, (df * s + lateral * c) * .5 - Math.sin(angle) * len - bend);
      };
      if (scout || charging) {
        line([reach(-17), reach(29)], outline, 2.13);
        line([reach(-17), reach(29)], hide[3], .94);
        if (charging) {
          shape([reach(19,0,0),reach(10,1,3.5+bounce),reach(13,0,0),reach(8,0,-1.6),reach(20)],team[2],team[0],.4);
          line([reach(14,0,.6),reach(19)],gold[2],.54);
        }
        const tip = reach(36);
        shape([reach(27), reach(30, 1, 1.44), tip, reach(30, -1, -1.44)], iron[2], outline);
        line([reach(28), tip], iron[3], .78);
        line([reach(24), reach(26)], team[2], 1.77);
      } else {
        const length = camel ? 21.22 : 19.63;
        const tip = reach(length, 0, camel ? 3.55 : 0);
        const side = (v: number, k: number) => shift(reach(v), Math.sin(angle) * k, Math.cos(angle) * k);
        line([reach(-3.5), reach(3.28)], outline, 2.34);
        line([reach(-3.5), reach(3.28)], gold[2], 1.21);
        line([side(2.35, -3.44), side(2.35, 3.44)], gold[3], 1.3);
        shape([side(2.5, -1.3), side(length * .78, -1.22), tip, side(length * .78, 1.24),
          side(2.5, 1.3)], iron[2], outline);
        line([side(2.7, -.59), side(length * .78, -.96), tip], iron[3], .98);
      }
    }
    bulb(hand, 1.49, 1.48, heavy ? iron : skin, outline);
  }

  // A side view reveals the nearer stirrup. In a head-on pose the neck
  // hides the saddle, and in a rear view the tail crosses the haunch.
  if (front) tail();
  leg(!front, -near);
  leg(front, -near);
  boot(-near);
  if (!front) neck();
  leg(!front, near);
  leg(front, near);
  barrel();
  saddle();
  boot(near);
  if (!front) tail();
  if (front && Math.abs(c) > .49) neck();
  arm(-near);
  torso();
  head();
  if (front && Math.abs(c) <= .49) neck();
  arm(near);
  ctx.restore();
}
