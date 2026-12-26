// Offline light bake. Retain the original building art and alpha silhouettes.
// Regenerate with node scripts/bake-architecture.mjs (requires sharp and esbuild).
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
const sharp=createRequire(import.meta.url)(process.env.SHARP_MODULE || 'sharp');
const source='public/assets/sprites/buildings/';
const dest='public/assets/architecture/';
mkdirSync(dest,{recursive:true});
const sat=x=>Math.max(0,Math.min(1,x));
const smooth=x=>(x=sat(x), x*x*(3-2*x));

// Work in linear combinations of the image's coarse planes, medium relief
// (cornices and roof ridges) and fine texture. Use alpha-normalised samples
// so the roof edge picks up sunlight, never the black from empty texels.
async function daylight(file, name) {
  const {data,info:{width:w,height:h}}=await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const opts={raw:{width:w,height:h,channels:4}};
  const out=Buffer.from(data);
  const lum=(a,i)=>a[i]*.259+a[i+1]*.636+a[i+2]*.105;
  const [fine,medium,wide]=await Promise.all([1.35,5.4,21].map(d=>sharp(data,opts).blur(d).raw().toBuffer()));
  const stone=/castle|tower|gate|monastery|wall/.test(name);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(x+y*w)*4;
    if(!data[i+3]) continue;
    const l=lum(data,i), plane=lum(wide,i), mid=lum(medium,i), edge=l-lum(fine,i);
    const u=x/w,v=y/h;
    const sky=smooth((.86-v)/.78);
    const side=smooth((u-.29)*2.4);
    const exposure=.59*smooth((plane-49)/94)+.41*smooth((mid-45)/103);
    const rim=1-(fine[i+3]/255);
    const nx=x+2<w?lum(medium,i+8):mid, ny=y>=2?lum(medium,i-8*w):mid;
    const bevel=Math.max(-12,Math.min(14,(nx+ny-mid*2)*.31));
    const lift=sky*13+side*6-6 + (exposure-.35)*26;
    const ao=smooth((plane-mid-7)/44)*.19+smooth((v-.76)*4)*.16;
    const face=(.89+.21*sky+.17*side+.17*exposure-ao);
    const spec=(edge*.18+(l-mid)*.078+bevel+lift+rim*(14+54*sky)) * (.4+.6*smooth(l/78));
    const shadow=1-exposure;
    const warmth=(side*.41+sky*.34+exposure*.48)*.115;
    const blueSlate=(1-smooth((data[i]-data[i+2]-2)/18))*sky;
    const tone=[1+warmth-.072*shadow,1+.25*warmth,1-.74*warmth+.124*shadow];
    for(let c=0;c<3;c++){
      const channel=l+(data[i+c]-l)*(stone?1.12:1.18);
      const bounce=c===2 ? 8*shadow+blueSlate*16 : c===1 ? 3.7*shadow+blueSlate*4 : -blueSlate*4;
      const lit=channel*face*tone[c]+spec+bounce;
      let value=Math.max(0,lit+(data[i+c]-lit)*(.07+.26*smooth((l-85)/106)));
      if (value>212) value=212+43*(1-Math.exp(-(value-212)/52));
      out[i+c]=Math.round(value);
    }
  }
  await sharp(out,opts).webp({quality:96,alphaQuality:100,smartSubsample:true,effort:3}).toFile(dest+name+'.webp');
}
if(!process.argv.includes('--kit')){
  for(const file of readdirSync(source).filter(f=>f.endsWith('.png')&&!/^(rubble|farm)/.test(f))){
    await daylight(source+file,file.slice(0,-4));
  }
  for(let k=0;k<2;k++)await daylight('public/assets/countryside/tower'+k+'.webp','tower'+k);
  console.log('Daylight pass complete');
}

// Orthographic modular worksite. A bay spans 28 x 14 projected pixels.
// Each member has a physical thickness, including the braces, rungs and rope.
const model={exports:{}};
new Function('module','exports',transformSync(readFileSync('src/render/Model.ts','utf8'),
  {loader:'ts',format:'cjs',target:'es2022'}).code)(model,model.exports);
const {Model,oak,walnut,ashWood,darkWood,flax,iron,brass,darkIron,mat,tint,MAT_WOOD}=model.exports;
const D=3,W=1024,H=576,frames={},raw=Buffer.alloc(W*H*4);
let left=2,top=2,row=0;
const axis=Math.SQRT2, rise=2/Math.sqrt(3);
let seed=184;
function random(){return (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296}
function piece(name,paint,swap=false) {
  const width=138*D,height=166*D,ground=118*D;
  const img=Model.renderSSAA(width,height,ground,D,0,m=>{
    function pt([x,y,z]){return swap?[y*axis,x*axis,z*rise]:[x*axis,y*axis,z*rise]}
    const box=(x,y,z,a,b,c,col)=>m.box(pt([x,y,z]),(swap?b:a)*axis,(swap?a:b)*axis,c*rise,col);
    const rod=(a,b,r,ink,r2=r,n=7)=>m.rod(pt(a),pt(b),r,ink,r2,n);
    const dot=(v,r,ink)=>m.orb(pt(v),r,r,r,ink,6);
    function beam(a,b,r,ink){
      const p=pt(a),q=pt(b),dir=p.map((v,i)=>q[i]-v);
      const len=Math.hypot(...dir),mid=p.map((v,i)=>(q[i]+v)*.5);
      const side=dir[0]||dir[1]?[-dir[1],dir[0],0]:[1,0,0];
      const up=model.exports.cross(dir,side);
      m.orientedBox(mid,dir,side,up,len,r,r,ink);
    }
    const band=(x,y,z,r=1.44)=>{for(let i=0;i<3;i++)rod([x,y,z+i*.5],[x,y,z+i*.5+.39],r,flax,r,9);};
    paint({pt,box,rod,beam,band,dot,m});
  });
  let l=width,t=height,r=-1,b=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(img[(y*width+x)*4+3]){
    l=Math.min(x,l);r=Math.max(x,r);t=Math.min(y,t);b=Math.max(y,b);
  }
  if(l<1||t<1||r>=width-1||b>=height-1||r<l)throw Error('Invalid silhouette '+name);
  const w=r-l+1,h=b-t+1;
  if(left+w+2>=W){left=2;top+=row+5;row=0;}
  if(top+h+2>=H)throw Error('atlas capacity '+name);
  frames[name]=[left,top,w,h,width/2-l,ground-t];
  for(let i=0;i<h;i++){
    const offset=((i+t)*width+l)*4;
    raw.set(img.subarray(offset,offset+w*4),((top+i)*W+left)*4);
  }
  left+=w+5;row=Math.max(row,h);
}
function pair(name,paint) {piece(name+'R',paint);piece(name+'L',paint,true);}
const sap=mat(0xd0a36a,MAT_WOOD), pale=mat(0xe0b676,MAT_WOOD);
const rocks=[0xbfac90,0xaca899,0xe3d4b8,0x8d8677,0xd8c2a4,0xb9b09d];
const stone=()=>rocks[(random()*rocks.length)|0];

piece('derrick',({box,beam,rod,band,dot})=>{
  // Tripod and timber king post. The hoist falls from the tip at x=31, y=-64.
  box(0,0,1.6,6,15,3,walnut);
  box(0,0,40.5,3.3,3.4,80,oak);
  for(const d of [-1,1]){
    box(0,d*5,2,20,2.5,3,walnut);
    beam([0,d*7,1],[0,0,31],2.7,ashWood);
    beam([d*9,d*5,2],[0,0,20],2.7,oak);
  }
  beam([-9,0,61],[33,0,81],4.4,ashWood);
  beam([0,0,32],[24,0,76],3.8,oak);
  rod([-8,0,61],[0,0,80],.6,flax);
  rod([0,0,80],[30,0,80],.58,flax);
  rod([1,1,12],[1,1,67],.42,flax);
  rod([1,1,67],[31,1,81],.42,flax);
  for(const h of [19,33,64,78])band(0,0,h,3.26);
  for(const x of [0,31]){
    const z=x?80:66;
    rod([x,-1.9,z],[x,1.9,z],3.16,walnut);
    rod([x,-2,z],[x,2,z],1.08,brass);
  }
  box(-7,0,57,5,6,7,0x989383);
  for(const x of [-9,-5])box(x,0,57,1,6.3,7.3,darkIron);
  rod([0,-5,14],[0,6,14],2.8,walnut);
  rod([0,-3,14],[0,3,14],3.36,flax);
});
piece('drum',({rod,beam})=>{
  for(let i=0;i<12;i++){
    const p=t=>[Math.cos(t)*6,0,Math.sin(t)*7];
    const a=i*Math.PI/6;
    beam(p(a),p(a+Math.PI/6),1.85,walnut);
    if(i%2===0)rod([0,0,0],p(a),.72,sap);
  }
  rod([0,-1,0],[0,1.6,0],1.93,iron);
});
piece('sling',({rod,box})=>{
  for(const i of [-1,1])for(const j of [-1,1]){
    rod([0,0,0],[i*5,j*3,-10],.54,flax);
  }
  box(0,0,-10,12,7,1.2,walnut);
  for(let i=0;i<4;i++)box(i*2.53-3.9,0,-7.5,2.45,4.8,3.6,stone());
  rod([0,0,-.8],[0,0,.7],1.2,iron);
});
pair('frame',({beam,rod,box,band})=>{
  for(const a of [-13.6,13.6]){
    box(a,0,15,1.5,1.65,30,oak);
    beam([a,0,16],[a*.35,0,27.5],1.95,ashWood);
    band(a,0,25,1.59);
    rod([a,-1,26.5],[a,1,26.5],.42,darkIron);
  }
  box(0,0,1.4,28,1.8,2,walnut);
  box(0,0,28,29,2,2,ashWood);
  box(0,0,11,27,1.25,1.85,oak);
});
pair('deck',({box,rod,band,beam})=>{
  for(const a of [-13.8,13.8]){
    rod([a,0,0],[a,0,33],1.14,walnut,.93);
    beam([a,0,14],[a,6,22],1.5,walnut);
    box(a,2.1,22,1.5,10,1.3,oak);
    band(a,0,21,1.42);
  }
  for(let k=0;k<3;k++)box(0,1.25+k*2,23,28.35,1.94,.82,k===1?sap:ashWood);
  rod([-14,0,31],[14,0,31],.72,sap);
  beam([-14,.25,2],[14,.25,22],1.82,ashWood);
});
pair('truss',({beam,box,rod})=>{
  for(const a of [-16,16]){
    beam([a,0,0],[0,0,19],2.62,sap);
    beam([0,0,0],[a*.44,0,10],1.76,oak);
    rod([a*.45,-1,10],[a*.45,1,10],.42,darkIron);
  }
  box(0,0,0,30,1.55,1.95,walnut);
  box(0,0,10,1.57,1.6,20,ashWood);
});
pair('ladder',({rod,beam})=>{
  for (const x of [-3.3,3.3])beam([x,0,0],[x,-9,50],1.75,sap);
  for(let i=1;i<=13;i++){
    const y=-.655*i;
    rod([-3.6,y,i*3.6],[3.6,y,i*3.6],.68,pale);
  }
});
pair('rope',({rod,band})=>{
  rod([-14,0,0],[-14,0,14],1.39,oak,.94);
  rod([14,0,0],[14,0,14],1.39,oak,.94);
  for(const a of [-14,14])band(a,0,10,1.37);
  const knot=t=>[-14+28*t,0,11-2.1*Math.sin(t*Math.PI)];
  for(let i=0;i<8;i++)rod(knot(i/8),knot((i+1)/8),.46,flax);
});

pair('course',({box})=>{
  for(let i=0;i<3;i++){
    let x=-14;
    while(x<13.99){
      const len=Math.min(14-x,(x===-14&&i===1)?3:5+random()*4.7);
      const ext=random()*.74;
      box(x+len/2,0,1.49+i*3,len-.08,5+ext,2.9,stone());
      box(x+len/2,.1,2.83+i*3,len-.49,4.64+ext,.56,0xdac7a9);
      x+=len;
    }
  }
});
pair('logs',({rod})=>{
  for(let j=0;j<3;j++)for(let i=0;i<4-j;i++){
    const x=random()*3-1.5,y=(i-1.5+j*.5)*3.24,z=1.85+j*3.04;
    rod([x-14,y,z],[x+14,y,z],2.16,tint(walnut,.88+random()*.4),2.1,9);
    rod([x+14,y,z],[x+14.19,y,z],1.89,pale,1.79,10);
    rod([x+14.19,y,z],[x+14.28,y,z],.93,ashWood);
  }
});
piece('pile',({box})=>{
  for(let i=0;i<11;i++){
    box((i%3-1)*5+random(),(Math.floor(i/3)%2-.5)*6+random(),2+4*Math.floor(i/6),4.95,5.8,3.95,stone());
  }
  box(-1,0,10,6,5,4,stone());
});
piece('cart',({rod,box,beam})=>{
  for(let i=0;i<4;i++)box(0,(i-1.5)*2.6,6,17,2.53,.86,sap);
  rod([0,-8,5],[0,8,5],1,walnut);
  for (const d of [-1,1]) {
    beam([7,d*4,5],[-22,d*4,3],1.67,walnut);
    for(let i=0;i<3;i++)box(0,d*5,7+i*1.6,18,.62,1.42,i===1?oak:sap);
    for(const a of [-7,7])box(a,d*5.42,8,.69,.66,6,walnut);
    for(let j=0;j<12;j++){
      const p=t=>[Math.cos(t)*4,d*6,5+Math.sin(t)*4.84];
      const a=j*Math.PI/6;
      rod(p(a),p(a+Math.PI/6),1.18,darkWood);
      if(j%2===0) rod([0,d*6,5],p(a),.5,ashWood);
    }
    rod([0,d*5.5,5],[0,d*7.73,5],1.62,iron);
  }
  for(let i=0;i<8;i++)box(i%4*4-6,(i%2-.5)*3,10+random(),3.96,4,3.8,stone());
});
piece('cask',({rod})=>{
  rod([0,0,0],[0,0,6],5,oak,6,12);
  rod([0,0,6],[0,0,12],6,ashWood,5,12);
  for (const z of [1,4.6,8,10.2])rod([0,0,z],[0,0,z+.78],6.22-Math.abs(z-6)*.16,darkIron,6.22-Math.abs(z-6)*.16,12);
  rod([0,0,12],[0,0,12.3],4.42,walnut,4.4,12);
});
piece('paver',({box})=>{
  for(let j=0;j<6;j++)for(let i=0;i<4;i++)box((i-1.5)*7,(j-2.5)*4.67,-.5,6.96,4.56,1.3,tint(stone(),.75));
});
piece('planks',({box})=>{
  for(let i=0;i<7;i++)box(0,(i-3)*4,-.5,28,3.89,1.25,tint(ashWood,.68+random()*.38));
});
piece('boards',({box})=>{
  for(let i=0;i<6;i++)box(0,0,i*1.3,23+random()*2,7.5,1.17,i%2?sap:oak);
  for(let i=-1;i<=1;i+=2)box(i*7,0,3.52,.78,7.69,8.5,darkWood);
});
console.log('Kit packed',top+row);
await sharp(raw,{raw:{width:W,height:H,channels:4}}).webp({quality:96,alphaQuality:100,effort:4}).toFile(dest+'workshop.webp');
writeFileSync('src/render/WorkshopAtlas.ts','// Generated by scripts/bake-architecture.mjs. Rect and pivot in texels.\nexport const workshopAtlas = {\n'+Object.entries(frames).map(([key,rect])=>'  '+key+': ['+rect.join(', ')+'],').join('\n')+'\n} as const;\n');
