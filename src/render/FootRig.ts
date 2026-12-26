import type { ActorPose } from './ActorPose';

type P = [x: number, y: number];
type Paint = string | CanvasGradient;
type Cloth = string[];
const TAU = Math.PI * 2;
const dark = '#34241e';
const skin = ['#623520','#a76542','#d99a66','#f5cc91'];
const boot = ['#211716','#513021','#8d5536','#ce935e'];
const linen = ['#504033','#907459','#c5a778','#eadbb0'];
const wool = ['#492e22','#74492e','#ae7442','#dca66b'];
const iron = ['#1d2127','#47515b','#91a1ae','#edf3ed'];
const gilt = ['#5b3518','#a66924','#dcab47','#ffea9b'];
const white = ['#72604e','#a1937b','#e1d3ad','#f7eac7'];
const offset = (p:P,x:number,y:number): P => [p[0]+x,p[1]+y];
const ease = (x:number) => x <= 0 ? 0 : x >= 1 ? 1 : x*x*(3-2*x);

function dye(rgb:number) {
  return [0.28,0.62,1,1.3].map(k => {
    const tint = (v:number) => Math.min(255,Math.round((v&255)*k + (k>1 ? 48 : 5)));
    return 'rgb('+tint(rgb>>16)+','+tint(rgb>>8)+','+tint(rgb)+')';
  });
}

/**
 * Joint coordinates are forward, lateral, height. Articulation precedes
 * projection, including the tool's arc and both halves of the gait.
 */
export function drawFoot(ctx:CanvasRenderingContext2D, p:ActorPose):void {
  const {type,phase,state,job,cargo} = p;
  const villager = type === 'villager', monk = type === 'monk';
  const bow = /archer|longbow/.test(type) || (villager && job === 'hunt');
  const cross = type === 'crossbowman' || type === 'arbalester';
  const gun = type === 'hand_cannoneer';
  const pike = /spear|pike|halberd/.test(type);
  const javelin = type.includes('skirmisher');
  const cloth = dye(p.team);
  const female = villager && p.variant === 1;
  const armored = !villager && !monk && !bow && type !== 'militia';
  const elite = /champion|elite|halberd|arbalester|two_handed/.test(type);
  const coat = monk ? white : villager ? (female ? white : p.variant === 2 ? wool : linen) : armored ? iron : boot;
  const angle = p.facing+Math.PI/4, c=Math.cos(angle), s=Math.sin(angle);
  const proj = (f:number,r:number,h:number):P => [f*c-r*s, (f*s+r*c)*0.5-h];
  const near = c < -1e-5 ? -1 : 1;
  const front = s > -0.1;
  const tick = TAU*phase, walking=state==='walk', attack=state==='attack';
  const work = state==='gather' || state==='build';
  const reap = job==='farm' || job==='food';
  const exert = work || (attack && villager && !bow);
  const fall = state === 'die' ? ease(phase*1.3) : 0;
  const swing = exert ? ease((phase-.23)/.27)*(1-ease((phase-.56)/.43)) : 0;
  const high = exert ? ease(phase/.24)*(1-ease((phase-.24)/.2)) : 0;
  const strike = attack ? ease((phase-.18)/.18)*(1-ease((phase-.39)/.45)) : 0;
  const wind = attack ? ease(phase/.19)*(1-ease((phase-.19)/.17)) : 0;
  const aim = attack ? ease(phase/.3)*(1-ease((phase-.40)/.44)) : 0;
  const tense = attack ? ease(phase/.3)*(1-ease((phase-.33)/.055)) : 0;
  const stride = walking ? Math.cos(tick) : 0;
  const breath = Math.sin(tick);
  const rest = state === 'idle' ? 1 : 0;
  const weight = walking ? -1.07*breath : rest*.86*Math.sin(tick-.61);
  const twist = walking ? -1.9*stride : swing*2.15 - high*2.4 + strike*2.28 - wind*2.72;
  // Let both grips follow one shaft through the backswing and follow-through.
  const pitch = exert ? 1.25+high*.92-swing*(reap?2.16:1.91) : 1.98-.18*stride+.14*rest*breath;
  const lift = (walking ? -1.1*Math.cos(tick*2) : 0.49*breath) - swing*(reap?4.7:2.3) - strike*1.3;
  const setPike = p.tactic === 'brace' && pike;
  const hip = 19.1 - (setPike?3.4:0) + lift - fall*16;
  const lean = (setPike ? 3.6 : walking ? 1.5 : 0.25) + swing*(reap?7:5) - high*1.5 + strike*3 - wind*1.7 + (cargo?2:0);
  const chest = hip+12.2 - swing*(reap?4.7:1.8) - fall*11;
  const hipF = strike*2.8 + swing*1.12 - high*1.32 - fall*11 + rest*.46*breath;
  const upperF = hipF + lean - fall*11;

  ctx.save();
  ctx.lineCap='round';
  ctx.lineJoin='round';
  function path(points:P[],color:Paint,width:number) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  function face(points:P[],color:Paint,rim=0.46) {
    ctx.beginPath();ctx.moveTo(...points[0]);
    for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);
    ctx.closePath();ctx.fillStyle=color;ctx.fill();
    if(rim){ctx.strokeStyle=dark;ctx.lineWidth=rim;ctx.stroke();}
  }
  function oval(q:P,x:number,y:number,color:Paint,rim=0.38,rot=0) {
    ctx.beginPath();ctx.ellipse(...q,x,y,rot,0,TAU);ctx.fillStyle=color;ctx.fill();
    if(rim){ctx.strokeStyle=dark;ctx.lineWidth=rim;ctx.stroke();}
  }
  function light(q:P,rx:number,d:Cloth) {
    const g=ctx.createLinearGradient(q[0]-rx,q[1]-rx*.25,q[0]+rx,q[1]+rx*.25);
    g.addColorStop(0,d[1]);g.addColorStop(.23,d[3]);g.addColorStop(.46,d[2]);g.addColorStop(.8,d[1]);g.addColorStop(1,d[0]);
    return g;
  }
  function limb(a:P,b:P,r1:number,r2:number,d:Cloth) {
    const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)||1;
    const nx=-dy/len,ny=dx/len;
    const at=(q:P,r:number):P=>offset(q,nx*r,ny*r);
    const r=Math.max(r1,r2);
    const g=ctx.createLinearGradient(...at(a,-r),...at(a,r));
    const lit=nx+ny*.65>0;
    g.addColorStop(0,d[lit?1:0]);g.addColorStop(lit?.28:.72,d[3]);
    g.addColorStop(.5,d[2]);g.addColorStop(1,d[lit?0:1]);
    ctx.beginPath();ctx.moveTo(...at(a,r1));ctx.lineTo(...at(b,r2));
    ctx.quadraticCurveTo(...offset(b,ny*r2,-nx*r2),...at(b,-r2));
    ctx.lineTo(...at(a,-r1));ctx.quadraticCurveTo(...offset(a,-ny*r1,nx*r1),...at(a,r1));
    ctx.closePath();ctx.fillStyle=g;ctx.fill();ctx.strokeStyle=dark;ctx.lineWidth=.35;ctx.stroke();
  }
  function rod(a:P,b:P,r=1.6,d=boot) {
    path([a,b],dark,r+.68);path([a,b],d[2],r);path([offset(a,-.18,-.25),offset(b,-.18,-.25)],d[3],r*.28);
  }
  function leg(side:number) {
    const u=(phase+(side===1?0:.5))%1;
    const stance=u<.5;
    // Half of the 34.6-unit stride is spent planted. Recover the foot above ground.
    const travel=walking ? (stance ? 8.65-34.6*u : -8.65+17.3*ease((u-.5)*2)) : side*(setPike ? 6.4 : attack||work ? 4.1 : 2.37);
    const raise=walking&&!stance ? Math.sin(TAU*(u-.5))*5 : 0;
    const y=side*(walking?2.17:3.15);
    const knee=proj(travel*.53+2.3+raise*.77+2*swing, y, 10+lift*.5+raise*.46-fall*7);
    const foot=proj(travel+fall*7, y, 2.6+raise);
    const toe=proj(travel+3.1+fall*7,y+side*.39,1.2+raise*.81);
    limb(proj(hipF,side*2.15+weight,hip),knee,2.95,2.1,armored?iron:boot);
    limb(knee,foot,2.13,1.48,elite?iron:boot);
    limb(foot,toe,1.8,1.42,boot);
    path([offset(foot,0,1.65),offset(toe,0,1.1)],dark,1.1);
    if(armored) oval(knee,2.16,1.19,light(knee,2.28,iron),.42);
    // Turned leather cuffs and stitching articulate the foot at contact.
    const cuff=proj(travel*.56+2.18+raise*.62,y,8.2+raise*.52-fall*6);
    path([offset(cuff,-2,-.38),offset(cuff,0,.32),offset(cuff,1.99,-.58)],boot[0],1.23);
    path([offset(cuff,-2,-.65),offset(cuff,-.25,.06),offset(cuff,1.12,-.22)],wool[2],.59);
  }

  const belt=proj(hipF+lean*.22,weight,hip+2.4);
  const neck=proj(upperF,weight*.86,chest+1.8);
  const hem=proj(hipF-.25-stride*.59,weight*.68,monk ? 3.85+lift*.3 : hip-(female ? 9.4 : 3.9));
  function body() {
    const drape=monk||female?cloth:coat;
    const width=(monk||female?8.46:6.37) + Math.abs(stride*c)*(female||monk?1.94:1.17);
    face([offset(belt,-4.85,-1),offset(hem,-width,-.74),offset(hem,-3,1.2),offset(hem,2,1.45),
      offset(hem,width,-.8),offset(belt,4.85,-1)],light(hem,width,drape));
    for(let i=-2;i<=2;i++){
      const fold = offset(hem,i*width*.38+stride*1.14,.4-Math.abs(i)*.42);
      face([offset(belt,i*1.65,0),offset(fold,-.6,-.61),fold],drape[i%2?1:0],0);
      path([offset(belt,i*1.65,0),offset(fold,.39,-.47)],drape[i%2?2:3],.41);
    }
    path([offset(hem,-width+.6,-.95),offset(hem,0,.68),offset(hem,width-.6,-.98)],elite?gilt[3]:drape[3],.78);
    if(female) {
      face([offset(belt,-3.25,0),offset(belt,2.8,0),offset(hem,4.34,-2.1),offset(hem,-2.9,-1.69)],light(hem,4,linen),.31);
      path([offset(hem,-2.89,-3.8),offset(hem,3.82,-4.18)],white[3],.48);
    }
    const middle=proj(upperF,weight*.89,chest-2);
    limb(middle,belt,5.93,4.51,coat);
    oval(middle,5.92,4.47,light(middle,6,coat),0);
    // A tabard and a belted shoulder strap read from behind as well.
    const sash = villager ? 2.9 : 4.5;
    face([offset(middle,-sash,-1.95),offset(middle,sash,-1.95),offset(belt,sash*.8,.4),
      offset(belt,-sash*.74,.34)],light(middle,sash,cloth),.38);
    path([offset(middle,-4.3,-1.7),offset(belt,3,.34)],boot[0],1.85);
    path([offset(middle,-4.4,-1.72),offset(belt,2.67,.32)],wool[2],.74);
    path([offset(belt,-4.84,-.48),offset(belt,0,.63),offset(belt,4.82,-.4)],dark,2.25);
    path([offset(belt,-4.63,-.58),offset(belt,0,.3),offset(belt,4.66,-.5)],boot[2],.85);
    oval(offset(belt,c*2,0),1.04,.86,gilt[2],.42);
    oval(offset(belt,-3.8,1.5),1.7,2.1,light(offset(belt,-3.8,1.5),2,boot));
    oval(neck,4.78,2.22,light(neck,4,cloth),.52);
    path([offset(neck,-3.8,.1),offset(neck,-.5,1.6),offset(neck,3.4,.46)],elite?gilt[2]:cloth[3],.7);
  }

  function head() {
    const look = rest*.54*(ease((phase-.24)/.19)-ease((phase-.64)/.24));
    const c = Math.cos(angle+look), s = Math.sin(angle+look);
    const q=proj(upperF+1+1.82*swing-fall*4,weight*.94+look,chest+6.13-fall*7-swing*.84);
    ctx.save();
    ctx.translate(...q);
    ctx.rotate(.15*high*c+.12*weight*s-.29*swing*c);
    ctx.scale(.87,.89);
    ctx.translate(-q[0],-q[1]);
    const hood=monk||bow||(villager&&p.variant!==2);
    const cap=hood?(villager?linen:monk?cloth:boot):armored?iron:boot;
    const r=armored||hood?4.66:4.16;
    oval(q,r,5.05,light(q,r,cap));
    if(s>-.12||Math.abs(c)>.64) {
      const cheek=offset(q,c*1.8,1.25);
      oval(cheek,2.4+Math.max(0,s)*.98,3.43,light(cheek,3.2,skin),.4);
      oval(offset(cheek,c*2.51,.18),.83,1.19,skin[2],.25);
      if(!female) oval(offset(cheek,.35*c,2.42),2.39,monk?3.4:1.72,monk?white[1]:boot[0],.25);
      path([offset(cheek,c*1.88,-.9),offset(cheek,c*.25,-1.13)],dark,.92);
      if(s>.62) oval(offset(cheek,-1.5,-1),.62,.43,dark,0);
      path([offset(cheek,.85*c,-.35),offset(cheek,c*1.21,.64)],skin[3],.67);
    }
    if(armored) {
      oval(offset(q,0,-1.81),4.9,3.79,light(q,5,iron));
      oval(offset(q,0,-.62),5.5,1.34,light(q,5.5,elite?gilt:iron));
      path([offset(q,-2.31,-4.84),offset(q,-3.38,-2.37)],iron[3],.72);
      if(front) rod(offset(q,c*3,-.65),offset(q,c*3,2.14),.72,iron);
      if(elite) limb(offset(q,-.5,-5),offset(q,-5.82-1.4*breath,-7.26),1.95,.38,cloth);
    } else if(hood) {
      path([offset(q,-4,-.2),offset(q,-3.3,-3.06),offset(q,-1.1,-4.4)],cap[3],.8);
      if(female) limb(offset(q,-c*3,2.2),offset(q,-c*6+breath,8.7),1.6,.65,boot);
    } else {
      oval(offset(q,0,-2.63),4.43,2.74,light(q,4,boot),.31);
      path([offset(q,-4,-1.65),offset(q,0,-.86),offset(q,4,-1.66)],cloth[2],1.67);
    }
    ctx.restore();
  }

  function arm(side:number) {
    const right=side===1;
    const shoulder=proj(upperF+side*twist,side*5.12+weight*.91,chest-.48+side*.32*breath);
    let f=1-side*stride*6, h=chest-12.42+Math.max(0,f)*.5, lateral=side*6.25;
    const ranged=bow||gun||cross;
    if(cargo) {f=7;h=chest-5;lateral=side*5.1;}
    else if(exert) {
      const grip = right ? 0 : 5.36 - swing*1.7;
      f=4.83+3.38*swing-3.8*high+grip*Math.cos(pitch);
      lateral=1.03;
      h=chest-5+high*9.4-swing*(reap?6:2.5)+grip*Math.sin(pitch);
    } else if(ranged) {
      f=right ? 5.5-4*tense : 9.8+5.7*aim;
      h=chest-7+8*aim+(right?0:1.2);
      lateral=right?2.54:-1.8;
    } else if(setPike) {
      f=(right ? 1 : 10)+strike*4;
      h=chest-10+f*.19;
      lateral=1.2;
    } else if(villager && right) {
      f=4.37-5.1*stride+.75*rest*breath;
      h=chest-9.2+2.94*Math.max(-stride,0)+rest*.67*breath;
    } else if(villager && !walking) {
      f=2.6+weight; h=chest-10.6+.68*breath; lateral=-5.61;
    } else if(right) {
      f=5-stride*2 + strike*9 - wind*6;
      h=chest-7+strike*6+wind*10;
      if(monk)h+=4+3*aim;
    } else if(!villager) {
      f=5+2*wind+stride*1.7;
      h=chest-8+4*wind;
    }
    lateral+=weight*.87;
    const hand=proj(upperF+f,lateral,h);
    const elbow=proj(upperF+f*.5-2+strike*2+side*twist*.52,side*(6.86+high*1.29)+weight,(chest+h)*.5-3.4+.18*f);
    limb(shoulder,elbow,2.72,1.92,coat);
    oval(shoulder,2.78,2.34,light(shoulder,3,armored?iron:coat),armored?.34:0);
    if(villager) {
      path([offset(elbow,-1.87,-1.08),offset(elbow,1.92,-.81)],coat[0],1.6);
      path([offset(elbow,-1.74,-1.52),offset(elbow,1.86,-1.18)],coat[3],.95);
    }
    path([offset(shoulder,-2.44,.12),offset(shoulder,-.72,1.58),offset(shoulder,2.44,1.13)],elite?gilt[2]:cloth[2],1.13);
    limb(elbow,hand,1.88,1.39,villager?skin:monk?white:boot);
    if(!cargo && right && (exert || (villager&&!bow))) {
      const tip=(a:number,b=0)=>proj(upperF+f+a*Math.cos(pitch)+b*Math.sin(pitch),lateral,h+a*Math.sin(pitch)-b*Math.cos(pitch));
      const l = job==='build'||job==='repair' ? 9 : 14;
      rod(tip(-4),tip(l),1.43,wool);
      if(job==='gold'||job==='stone'){
        face([tip(l-2,-6),tip(l+.8,-1),tip(l+.8,2),tip(l-2,6),tip(l-1.16,0)],iron[2]);
        path([tip(l-2,-6),tip(l+.7,0),tip(l-2,6)],iron[3],.77);
      }else if(reap){
        path([tip(l-2),tip(l+1,2),tip(l+1,5),tip(l-1,6),tip(l-4,6)],iron[0],1.94);
        path([tip(l-2),tip(l+1,2),tip(l+1,5),tip(l-1,6),tip(l-4,6)],iron[3],.86);
      }else{
        face([tip(l,-2),tip(l+1,4),tip(l-1,5),tip(l-3,4.62),tip(l-2,-2)],iron[1]);
        path([tip(l+1,4),tip(l-1,5),tip(l-3,4.62)],iron[3],.99);
      }
    } else if(!right && bow && !exert && !cargo) {
      const y=type.includes('longbow')?19:14;
      const arc=(height:number,bend:number)=>proj(upperF+f-bend,lateral,h+height);
      const ends=[arc(y,5),arc(y*.63,1),hand,arc(-y*.63,1),arc(-y,5)];
      path([ends[0],proj(upperF+5.5-4*tense,2.54,chest-7+8*aim),ends[4]],linen[3],.62);
      path(ends,dark,2.12);path(ends,wool[2],1.14);
      if(attack && phase<.37)rod(proj(upperF+5.5-4*tense,2.54,chest-7+8*aim),arc(0,-4.5),.74,linen);
    } else if(right && !villager && !cargo){
      if(monk){
        const top=offset(hand,1,-17);
        rod(offset(hand,0,19),top,1.63);
        oval(top,2.38,2.93,gilt[2]);oval(top,1.24,1.74,cloth[1]);
        rod(offset(top,-3.3,3.4),offset(top,3.3,3.4),1,gilt);
      } else if(gun||cross){
        const muzzle=proj(upperF+25-strike*2,-3,h+1);
        rod(proj(upperF,-1,h+1),hand,3.66);
        rod(hand,muzzle,gun?2.81:2.12,gun?iron:wool);
        if(cross)path([proj(upperF+16,-12,h),muzzle,proj(upperF+16,7,h)],iron[0],1.8);
      } else if(!bow) {
        const long=pike||javelin, len=long?30:elite?22:17;
        const rad=setPike?.19:long?1.19-1.22*strike:1.01+wind*1.21-strike*1.53;
        const tip=(l:number,b=0)=>proj(upperF+f+l*Math.cos(rad)+b*Math.sin(rad),lateral,h+l*Math.sin(rad)-b*Math.cos(rad));
        rod(tip(long?-16:-3),tip(long?len-4:2),1.65);
        if(!long)rod(tip(2,-3.4),tip(2,3.4),1.23,gilt);
        const bottom=long?len-6:2;
        face([tip(bottom,-1.23),tip(len-4,-1.21),tip(len),tip(len-3,1.29),tip(bottom,1.23)],iron[2]);
        path([tip(bottom,-.68),tip(len-3,-.49),tip(len)],iron[3],.97);
        if(type==='halberdier')face([tip(len-8),tip(len-4,5),tip(len-10,4)],iron[2]);
      }
    }
    oval(hand,1.52,1.59,light(hand,1.7,armored?boot:skin),.28);
    if(!right && (javelin||(!monk&&!villager&&!pike&&!ranged&&type!=='two_handed_swordsman'))){
      const w=3.2+Math.abs(s)*3.6;
      oval(hand,w,7.8,light(hand,w,gilt));
      oval(hand,w*.86,6.8,light(hand,w,cloth));
      path([offset(hand,0,-6.4),offset(hand,0,6.1)],gilt[3],1.3);
      oval(hand,1.83,2.18,light(hand,2,iron));
    }
  }
  function bundle() {
    const q=proj(upperF+7.4,0,chest-4.5);
    if(cargo==='wood'){
      for(let i=0;i<3;i++) {
        const a=proj(upperF+6+(i%2)*2,-10,chest-7+i*2.33);
        const b=proj(upperF+6+(i%2)*2,10,chest-7+i*2.33);
        rod(a,b,2.76,wool);oval(near===1?b:a,1.52,1.59,linen[2]);
      }
    }else{
      oval(q,6.89,4.46,light(q,7,wool));
      for(let j=0;j<3;j++)path([offset(q,-5,-1+j*1.39),offset(q,0,j*1.4),offset(q,5,-1+j*1.4)],linen[1],.68);
      const fill=cargo==='gold'?gilt:cargo==='stone'?iron:wool;
      for(let i=-2;i<=2;i++)oval(offset(q,i*2.08,-5+i*i*.38),2.15,1.9,cargo==='food'?(i%2?'#b53d1e':'#de923c'):light(q,5,fill));
    }
  }
  leg(-near);leg(near);
  if(!front && cargo)bundle();
  if(!front)arm(-near);
  body();
  if(front)arm(-near);
  head();
  arm(near);
  if(front && cargo)bundle();
  ctx.restore();
}
