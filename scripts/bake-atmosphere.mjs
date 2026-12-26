// Offline art build. Run with Node and sharp installed to regenerate the
// transparent animation atlas. The shipped game only reads the WebP.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const sharp = createRequire(import.meta.url)(process.env.SHARP_MODULE || 'sharp');

const N=160, C=8, W=N*C, H=N*12, TAU=Math.PI*2;
const atlas=Buffer.alloc(W*H*4);
const clamp=x=>Math.min(1,Math.max(0,x));
const smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
let seed=41751;
const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
function put(frame,x,y,r,g,b,a) {
  if(a<=0 || x<1 || y<1 || x>=N-1 || y>=N-1)return;
  const k=4*((Math.floor(frame/C)*N+y)*W+frame%C*N+x);
  atlas[k]=Math.round(clamp(r)*255);
  atlas[k+1]=Math.round(clamp(g)*255);
  atlas[k+2]=Math.round(clamp(b)*255);
  atlas[k+3]=Math.round(clamp(a)*255);
}

// Periodic lattice for a world-space turbulent density field.
const noise=Float32Array.from({length:64**3},()=>rand()*2-1);
function n(x,y,z){
  const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z);
  let a=x-i,b=y-j,c=z-k;
  a*=a*(3-2*a);b*=b*(3-2*b);c*=c*(3-2*c);
  const i0=i&63,i1=(i+1)&63,j0=(j&63)*64,j1=((j+1)&63)*64;
  const k0=(k&63)*4096,k1=((k+1)&63)*4096;
  const u=k0+j0,v=k0+j1,w=k1+j0,q=k1+j1;
  return ((noise[u+i0]*(1-a)+noise[u+i1]*a)*(1-b)+(noise[v+i0]*(1-a)+noise[v+i1]*a)*b)*(1-c)+
    ((noise[w+i0]*(1-a)+noise[w+i1]*a)*(1-b)+(noise[q+i0]*(1-a)+noise[q+i1]*a)*b)*c;
}

// Two evolving volumes. Integrate optical depth towards the viewer, and
// accumulate extinction from the top left so each curl shades the next.
function billow(frame,time,salt) {
  const plane=N*N, light=new Float32Array(plane), alpha=new Float32Array(plane);
  const radiance=new Float32Array(plane);
  const field=new Float32Array(plane);
  for(let iz=0;iz<28;iz++){
    const z=(iz-13.5)/16;
    for(let y=1;y<N-1;y++)for(let x=1;x<N-1;x++){
      const u=(x-N*.5)/80,v=(y-N*.5)/80,p=y*N+x;
      const d=u*u+v*v;
      if(d+z*z>1.05){field[p]=0;continue;}
      const wave=1.55*time;
      const a=u+.22*n(2.5*u+salt,2.4*v+wave,2*z+wave*.7);
      const b=v+.23*n(2.8*u+8,2.4*v+salt+wave,2*z+salt);
      const h=z+.17*n(3.3*u,2.6*v+wave,3*z+salt+wave);
      const swirl=n(4.2*a+salt,4.2*b+wave,3*h+time);
      const r=n(8.8*a+swirl*.9,8.8*b+salt+wave,6.4*h+wave);
      const f=n(18*a+r,18*b+wave,9*h+salt);
      const density=.43-(a*a+b*b+h*h)+.35*swirl+.17*r+.093*f+
        .053*n(38*a+f,38*b+salt+wave,15*h+wave);
      const edge=smooth((.99-d)*4.4)*smooth((1.04-d-z*z)*4);
      field[p]=smooth((density+.08-.13*time)/.55)*edge*(.18-.057*time);
    }
    for(let y=N-1;y>=0;y--)for(let x=N-1;x>=0;x--){
      const p=y*N+x;
      const sun=(x>3&&y>4)?light[p-N*5-4]*.69+light[p-N*4-3]*.31:0;
      const extinction=field[p];
      light[p]=sun+extinction;
      if(extinction<=0)continue;
      const trans=(1-alpha[p])*extinction;
      radiance[p]+=trans*(.47+.61*Math.exp(-2.1*sun));
      alpha[p]+=trans;
    }
  }
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const k=y*N+x;
    const value=radiance[k]/Math.max(.001,alpha[k]);
    put(frame,x,y,value,value,value,alpha[k]);
  }
}
for(let i=0;i<24;i++){
  billow(i,i/23,13.4);
  billow(24+i,i/23,28.2);
}

// Hot gas: transport heat and fuel separately. A pressure solve redistributes
// the velocity of the jets, then curl confinement retains fine rolling edges.
function flames(){
  const size=N*N, field=()=>new Float32Array(size);
  let u=field(),v=field(),heat=field(),fuel=field();
  let nu=field(),nv=field(),th=field(),tf=field(),curl=field(),pressure=field(),div=field();
  const seq=[];
  for(let step=0;step<196;step++){
    for(let y=2;y<N-2;y++)for(let x=2;x<N-2;x++){
      const k=y*N+x;
      curl[k]=.5*(v[k+1]-v[k-1]-u[k+N]+u[k-N]);
    }
    for(let y=2;y<N-2;y++)for(let x=2;x<N-2;x++){
      const k=y*N+x,h=heat[k];
      const a=Math.abs(curl[k+1])-Math.abs(curl[k-1]), b=Math.abs(curl[k+N])-Math.abs(curl[k-N]);
      const w=.28*curl[k]/Math.sqrt(.00001+a*a+b*b);
      u[k]=.964*u[k]+b*w+.084*h*Math.sin(y*.091+.17*step);
      v[k]=.971*v[k]-a*w-.38*h-.022;
    }
    for(let j=0;j<8;j++){
      const ox=80+Math.sin(step*.092+j*5.25)*24+j-4;
      const oy=137+5*Math.sin(j+step*.22);
      const burst=.57+.34*Math.sin(step*.38+j*3.14);
      for(let y=123;y<151;y++)for(let x=38;x<122;x++){
        const k=y*N+x;
        const f=clamp(1-((x-ox)**2+(y-oy)**2)/145);
        if(!f)continue;
        fuel[k]=Math.max(fuel[k],f*(.42+burst));
        heat[k]=Math.max(heat[k],f*(.8+.7*burst));
        v[k]-=.39*f;u[k]+=f*.43*Math.sin(step*.33+j*2);
      }
    }
    for(let k=N+1;k<size-N-1;k++)div[k]=.5*(u[k+1]-u[k-1]+v[k+N]-v[k-N]);
    for(let pass=0;pass<10;pass++)for(let k=N+1;k<size-N-1;k++)
      pressure[k]=.25*(pressure[k-1]+pressure[k+1]+pressure[k-N]+pressure[k+N]-div[k]);
    for(let y=2;y<N-2;y++)for(let x=2;x<N-2;x++){
      const k=y*N+x;
      u[k]-=.5*(pressure[k+1]-pressure[k-1]);
      v[k]-=.5*(pressure[k+N]-pressure[k-N]);
    }
    for(let y=2;y<N-2;y++)for(let x=2;x<N-2;x++){
      const k=y*N+x;
      const X=Math.max(1,Math.min(N-2,x-u[k])),Y=Math.max(1,Math.min(N-2,y-v[k]));
      const a=X|0,b=Y|0,i=a+b*N, s=X-a,t=Y-b;
      const sample=A=>(A[i]*(1-s)+A[i+1]*s)*(1-t)+(A[i+N]*(1-s)+A[i+N+1]*s)*t;
      nu[k]=sample(u);nv[k]=sample(v);
      tf[k]=Math.max(0,sample(fuel)*.926-.009);
      th[k]=Math.max(0,sample(heat)*.955-.011+tf[k]*.048);
    }
    [u,nu]=[nu,u];[v,nv]=[nv,v];[heat,th]=[th,heat];[fuel,tf]=[tf,fuel];
    if(step<116||step%2)continue;
    const picture=field();
    for(let y=1;y<N-1;y++)for(let x=1;x<N-1;x++){
      const k=y*N+x;
      const dx=n(x*.08,y*.064+step*.24,3.4+step*.02);
      const dy=n(x*.13,y*.1+step*.46,9);
      const offset=Math.round(3.6*dx+dy)+N*Math.round(3*dy+1.4*dx);
      const a=heat[k+offset]||0;
      const fine=n(x*.34+dx,y*.22+step*.62,7);
      picture[k]=clamp((a+.115*dx+.073*dy+.055*fine-.09)*.94 - Math.pow((155-y)/151,1.38)*(.44+.17*Math.abs(x-80)/35))*
        smooth((77-Math.abs(x-80))/22)*smooth((154-y)/16)*smooth((y-6+9*dx+4*dy)/56);
    }
    seq.push(picture);
  }
  // Blend two adjacent stretches into a seamless loop, never reverse time.
  for(let frame=0;frame<32;frame++)for(let k=0;k<size;k++){
    const t=frame<8?smooth(frame/8):1;
    const a=frame<8?seq[32+frame][k]*(1-t)+seq[frame][k]*t:seq[frame][k];
    const alpha=smooth((a-.032)/.41);
    put(48+frame,k%N,k/N|0,.88+1.8*a,.045+.95*smooth((a-.09)/.82),.018+.85*smooth((a-.48)/.62),alpha);
  }
}
flames();

// Soft ember cores, charred earth and the feathered tip of the muzzle jet.
for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const u=(x-80)/79,v=(y-80)/79,r=Math.sqrt(u*u+v*v);
  const a=n(u*4,v*4,11), b=n(11*u+a,11*v+a,3.5), f=n(26*u+b,26*v+a,5);
  const d=r+a*.125+.085*b+.05*f;
  put(80,x,y,1,1,1,Math.exp(-r*r*5.1)*smooth(4-4*r));
  put(81,x,y,1,1,1,Math.exp(-r*6.7)*smooth(5-5*r));
  const char=.145+Math.abs(d-.53)*.19+.042*b+.069*f;
  put(82,x,y,char*1.12,char,char*.84,smooth(2.6-2.98*d)*smooth(10-10*r));
  const ax=(x-13)/140;
  const width=.03+.51*ax;
  const jet=1-ax*.92-Math.abs(v+a*.16*ax)/width+.22*b+.13*f+.25*a;
  put(83,x,y,1,.21+jet*1.2,.024+.92*smooth((jet-.22)*1.63),smooth(jet*2.15)*smooth(ax*15)*smooth((1-ax)*6));
}

// Chipped limestone and rough-split timbers. Carve a lit bevel on the exposed faces.
for(let i=0;i<6;i++){
  const facets=Array.from({length:7},(_,j)=>{
    const phi=(j+rand()*.46)*TAU/7;
    return [Math.cos(phi),Math.sin(phi),.52+rand()*.25,.2+rand()*.27];
  });
  for(let y=1;y<N-1;y++)for(let x=1;x<N-1;x++){
    const u=(x-80)/79,v=(y-80)/79;
    const a=n(u*4,v*4,i), b=n(11*u+a,11*v+a,i), f=n(36*u+b,36*v+a,i);
    let z=1,lum=.85;
    for(const [nx,ny,off,slope] of facets){
      const h=(off-u*nx-v*ny)/slope;
      if(h<z){z=h;lum=.48-.18*nx-.27*ny+.07*slope;}
    }
    const c=lum+.13*b+.08*a+.1*f+.12*(rand()-.5);
    put(84+i,x,y,c*1.12,c*1.02,c*.87,smooth(18*(z+.1*a+.062*b+.05*f))*smooth((.99-Math.max(Math.abs(u),Math.abs(v)))*14));
    const g=n(u*1.5,v*29+a,i+4),h=n(u*3,v*70,i);
    const t=v+.18*u*u+.05*a+.17*u;
    const edge=Math.min(.79-Math.abs(u)+.145*g+.08*h,.5+.12*b-.19*u-Math.abs(t));
    const l=(t<-.27?.8:t<.2?.55:.28)+.12*g+.12*h+.1*a+.09*f;
    put(90+i,x,y,l,l*.665,l*.39,smooth(22*edge)*smooth((.99-Math.max(Math.abs(u),Math.abs(v)))*24));
  }
}

mkdirSync('public/assets/effects',{recursive:true});
await sharp(atlas,{raw:{width:W,height:H,channels:4}}).webp({quality:92,alphaQuality:98,effort:3}).toFile('public/assets/effects/atmosphere.webp');
if(process.argv[2]){
  const chosen=[0,6,12,18,23,24,29,35,41,47,48,51,54,57,60,64,68,71,75,79,80,81,82,83,84,85,87,89,90,91,93,95];
  const images=await Promise.all(chosen.map(async (frame,i)=>({
    input:await sharp(atlas,{raw:{width:W,height:H,channels:4}}).extract({left:frame%8*N,top:(frame>>3)*N,width:N,height:N}).png().toBuffer(),
    top:Math.floor(i/5)*N,left:i%5*N
  })));
  await sharp({create:{width:5*N,height:7*N,channels:3,background:'#302e2b'}}).composite(images).png().toFile(process.argv[2]);
}
