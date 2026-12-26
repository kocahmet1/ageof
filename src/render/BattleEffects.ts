// Positions are world pixels, times are seconds on the simulation clock.
// Normal alpha preserves the dark folds in smoke. Only hot light is additive.
export type Stamp = (layer: 'ground' | 'air' | 'light', frame: number,
  x: number, y: number, w: number, h: number, alpha: number,
  tint?: number, angle?: number, ax?: number, ay?: number) => void;

const tau = Math.PI * 2;
const fract = (n: number) => n - Math.floor(n);
const variation = (n: number) => fract(Math.sin(n * 13.147) * 17939.31);
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x*x*(3-2*x));

export function billow(draw: Stamp, seed: number, age: number, x: number, y: number,
  w: number, h: number, opacity: number, tint: number, angle = 0) {
  if (opacity < .009) return;
  const frame = (seed < .5 ? 0 : 24) + Math.min(23, Math.floor(23.99 * Math.max(0,age)));
  draw('air', frame, x, y, w, h, opacity, tint, angle);
}

export function flame(draw: Stamp, x: number, y: number, size: number, t: number, opacity: number, angle = .1) {
  const pulse = .9 + .07*Math.sin(t*21) + .055*Math.sin(t*36);
  draw('light',80,x,y-size*.19,size*1.5,size*1.35,opacity*.55*pulse,0xff701a);
  draw('air',48+Math.floor(fract(t*.85)*32),x,y,size*1.16,size*pulse,opacity,0xffffff,angle,.5,.9);
}

// Continuous sources are sampled analytically. A chimney or fire revealed
// by a camera pan already has a plume, without a warm-up or saved particles.
function plume(draw: Stamp, x: number, y: number, height: number, t: number, seed: number,
  smoke: number, soot: boolean, cooling = 0, burningFor = 3) {
  const n = soot ? 12 : 8;
  const clock = t * (soot ? .4 : .28) + seed;
  for (let i = n-1; i >= 0; --i) {
    const a = (i+fract(clock*n))/n;
    // Once the source goes out, let the existing smoke rise away.
    const residual = (1-smooth((cooling - a*2.5)/.36))*smooth((burningFor-a*2.5)/.34);
    if (residual === 0) continue;
    const k = variation(Math.floor(clock*n)-i+seed);
    const eddy = Math.sin(a*10-t*2+seed)*.059 + (k-.5)*.11;
    const s = height*((soot?.25:.15)+(.55+.29*k)*a);
    const wind = .34*a*a + eddy*a + .08*a;
    const alpha = smooth(a*16)*(1-smooth((a-.17)/.83))*smoke*residual;
    billow(draw,k,a,x+wind*height,y-height*a,s,s*1.13,alpha,
      soot ? 0x49413e + 0x010101*Math.round(40*smooth((a-.13)/.54)) : 0xede2ce, (k-.5)*1.8 + a*.55);
  }
}

export function chimney(draw: Stamp, x: number, y: number, t: number, seed: number, smith: boolean) {
  plume(draw,x,y,smith?81:63,t,seed,smith?.45:.32,false);
}

export function burn(draw: Stamp, x: number, y: number, width: number, height: number,
  t: number, seed: number, severity: number, cooling = 0, burningFor = 3) {
  const scale = Math.min(165, Math.max(45,height));
  const count = width < 75 ? 1 : width < 140 ? 2 : 4;
  for (let i=0; i<count; i++) {
    const k = variation(seed+i*131);
    const strength = smooth((severity-i*.19)*5);
    if (!strength) continue;
    const u = t + 6*k;
    const opacity = (1-smooth((cooling-.055)/(.31+k*.25)))*smooth(burningFor/.21);
    const px = x + width * (count===1 ? 0 : [-.095,.182,-.268,.035][i]);
    const py = y + height * ([0,.14,-.096,.236][i] + (k-.5)*.1);
    const h = (17 + scale*(.09+.27*severity)) * (1-.09*i) * (.52+.48*strength);
    if (i<2) plume(draw,px,py-h*.27,h*2.85,t,seed+i,strength*.82,true,cooling,burningFor);
    if (opacity<=0) continue;
    const base = py + height*.65*cooling*cooling;
    const bend = .12 + .105*Math.sin(u*6) + .049*Math.sin(19*u);
    const reach = h*(.77+.21*k+.115*Math.sin(u*8))*(.7+.3*opacity);
    draw('air',80,px,base,h*.85,h*.47,.67*opacity*strength,0x561b09);
    draw('light',80,px,base-h*.04,h*1.86,h*.95,opacity*strength*(.41+.12*Math.sin(u*23)),0xff681a);
    flame(draw,px,base,reach,u,opacity*strength,bend);
    flame(draw,px+h*.16,base-h*.029,h*(.48+.25*k),u*1.12+1.6,opacity*strength*.94,bend*.46);
    if (severity>.46) flame(draw,px-h*.17,base+h*.033,h*.41,u*1.32,opacity*strength*.83,.33);
    for (let j=0; j<5; j++) {
      const a=fract(u*.72 + j*.2), v=variation(j+seed+i);
      const ex=px+h*((v-.5)*.68 + .4*a*a + .083*Math.sin(12*a+v*tau));
      const ey=base-h*(.23+a*(1.2+.68*v));
      draw('light',81,ex,ey,5,8,opacity*strength*(1-a*a),0xffac32,.25);
    }
  }
}

export function muzzle(draw: Stamp, x: number, y: number, angle: number,
  age: number, size: number, small: boolean, seed: number) {
  const scale = (small ? .44 : 1) * (.78+.22*size);
  const c = Math.cos(angle), s = Math.sin(angle);
  const t = age/(small?1.16:2.25);
  const flash = 1-smooth(age/(small?.092:.149));
  if (t>=1) return;
  const count = small ? 6 : 15;
  for (let i=0; i<count; i++) {
    const k = variation(seed+i*9), q = variation(seed+i*3.5+9);
    const u = t - (i/count)*.047;
    if (u<0) continue;
    const expand = 1-Math.exp(-u*15);
    const reach = (6+expand*(67-63*i/count) + u*18)*scale;
    const lateral = ((q-.5)*(31+u*55) + Math.sin(6*u+tau*k)*u*13)*expand*scale;
    const px = x + c*reach - s*lateral + (u*u*45 + 11*u)*scale;
    const py = y + s*reach + c*lateral - (u*28 + u*u*(39+31*k))*scale;
    const w = scale * (13+expand*(23+22*q)+u*(36+k*52));
    const alpha = (.47+.34*q)*(1-smooth((u-.09)/.86));
    billow(draw,k,u,px,py,w,w*(.94+.21*k),alpha,i%4===2?0xc6beb3:0xfff9ef, (k-.5)*2+(q-.5)*u*2);
  }
  // Wisps of residual powder leak from the vent after the jet breaks up.
  for (let i=0;i<(small?2:5);i++) {
    const u=t*1.61-i*.069;
    if (u<=0 || u>=1) continue;
    const q=variation(seed+i+7);
    const drift=scale*((7+23*q)*(1-Math.exp(-u*7)));
    const w=scale*(9+36*u+12*q);
    billow(draw,q,u,x+c*drift+scale*u*15,y+s*drift-scale*u*(25+13*q),
      w,w*1.25,.5*(1-u)*smooth(u*15),0xd8d1c2,q+u*.5);
  }
  if (flash>.001) {
    const len = (89-34*flash)*scale;
    draw('light',80,x+c*14,y+s*14,134*scale,113*scale,flash*.87,0xff8d21);
    draw('air',83,x,y,len,63*scale,flash,0xffffff,angle,.083,.5);
    draw('light',83,x,y,len*.87,45*scale,flash,0xffdb87,angle,.083,.5);
  }
}

// A ground-hugging cloud rolls outwards from the pressure front, then lifts.
export function dustWave(draw: Stamp, x: number, y: number, radius: number, t: number, seed: number, opacity=1) {
  if(t<0 || t>=1) return;
  const n = radius>60?18:10;
  for(let i=0;i<n;i++){
    const k=variation(seed+i), q=variation(seed+2*i+3);
    const u=t-.099*k;
    if (u<0) continue;
    const a=(i+.52*q)*tau/n, r=radius*(.16+.84*(1-Math.exp(-6*u)))*(.75+.35*k);
    const size=radius*(.26+.36*q+.92*u);
    const alpha=opacity*.86*smooth(u*19)*(1-smooth((u-.12)/.77));
    billow(draw,k,u,x+Math.cos(a)*r+radius*.33*u*u,y+Math.sin(a)*r*.38-radius*u*(.19+.32*q),
      size*1.29,size*.93,alpha, i%3 ? 0xe5cfaf : 0xbea88d, .5-k+u*.2);
  }
}

export function impact(draw: Stamp, x: number, y: number, age: number, size: number, stone = false) {
  const h=29+17*size;
  const hot=1-smooth(age/.24);
  if(hot>0 && !stone){
    flame(draw,x,y,h*1.3,age*2,hot,-.22);
    flame(draw,x+3,y,h,age*2+.81,hot,.5);
    draw('light',80,x,y-6,h*2.4,h*1.84,hot,0xffb355);
  }
  dustWave(draw,x,y,h,age/1.36,x+y);
}
