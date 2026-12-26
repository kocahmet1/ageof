// The human head: origin between the eyes' height and the ears, face toward +x.
#pragma once
#include "sdf.h"
struct Head{
 F female=0,child=0,age=0,fat=0;           // 0..1
 F noseL=1,noseW=1,hump=0,jaw=1,chin=1,lips=1,brow=1,ear=1,eyeS=1,eyeGap=1,cheek=0;
 F k=1;                                     // overall size
 V eyeC(F s)const{return{.0655f+.002f*child,s*(.0318f*eyeGap),0.f};}
 F eyeR()const{return .0125f*(1+.06f*child);}
 // aperture: height of lids over the eye centre as a function of position across the eye (-1 inner .. 1 outer)
 F upper(F u)const{F a=(.0039f+.0009f*female+.0014f*child)*eyeS*(1-.20f*age);return a*std::max(0.f,1-powf(std::fabs(u+.12f),2.3f))+.0010f*u;}
 F lower(F u)const{return -(.0040f+.0008f*child)*eyeS*std::max(0.f,1-powf(std::fabs(u-.10f),2.2f))+.0010f*u;}
  /** Children: a short, round lower face under a big skull. Women: a little shorter too. */
 V warp(V p)const{F lo=ss(.004f,-.035f,p.z);F a=.17f*child+.035f*female;p.z*=1+a*lo;F lw=ss(.0f,-.06f,p.z);p.x+=(.0075f*child)*lw;p.y*=1-.05f*child*lw;return p;}
 F skin(V p0,bool fine=true)const{V p=warp(p0);
  V q=p;q.y=std::fabs(q.y);
  F fj=female*.08f+child*.14f; F jw=jaw*(1-fj*.7f);
  F d=ell(q,{-.018f,0,.036f+.002f*child},{.0960f,.0755f+.002f*child,.0800f});
  d=smin(d,ell(q,{-.045f,0,.012f},{.062f,.064f,.062f}),.03f);
  d=smin(d,ell(q,{.026f,0,.030f},{.057f,.0615f,.050f}),.03f);                                    // forehead
  d=smin(d,ell(q,{.018f,0,-.028f},{.0610f,.0620f+.004f*fat+.002f*child,.062f}),.03f);                         // mid face
  F cz=-.1035f+.012f*child+.004f*female-.004f*(chin-1)*10*.4f;
  d=smin(d,ell(q,{.024f,0,-.068f+.01f*child},{.048f+.003f*fat,(.0440f+.007f*fat)*jw,.040f}),.028f);    // lower face
  d=smin(d,cone(q,{-.012f,.0545f*jw,-.040f},{.030f,.036f*jw,-.083f+.01f*child},.0125f,.0135f),.026f);     // jaw line
  d=smin(d,cone(q,{.030f,.036f*jw,-.083f+.01f*child},{.062f,.010f,cz},.0135f,.0150f),.024f);
  d=smin(d,ell(q,{.0655f+.004f*(chin-1)*5,0,cz+.003f},{.0165f,.0185f,.0145f}),.018f);                   // chin
  d=smin(d,ell(q,{.044f,.0415f,-.0225f},{.022f,.019f,.016f}),.022f);                              // cheekbone
  d=smin(d,ell(q,{.0465f,.0315f,-.043f},{.0225f+.002f*child,.0215f+.004f*fat,.0235f+.006f*(fat+child*.8f+cheek)}),.024f);           // cheek
  d=smin(d,ell(q,{.0575f,0,-.062f},{.0225f,.0290f,.0225f}),.020f);                                  // muzzle
  F br=(.0056f+.0034f*(1-female)*(1-child))*brow;
  d=smin(d,cone(q,{.0790f-.002f*child,.012f,.0195f+.002f*(female+child)},{.0650f,.044f,.0225f},br*.90f,br*.8f),.016f);                     // brow
  if(fat>.3f)d=smin(d,ell(q,{.020f,0,-.112f},{.045f,.040f,.020f*fat}),.03f);
  // eye socket, eyeball and lids
  V e=eyeC(1);F R=eyeR();
  d=smax(d,-ell(q,{.0885f,.0305f*eyeGap,.0015f},{.0165f,.0200f,.0135f}),.016f);
  d=smax(d,-ell(q,{.0850f,.0155f,.0035f},{.0100f,.0065f,.0100f}),.012f);                                      // inner corner
  {V o=q-e;F u=(o.y)/(R*1.18f);F lz=o.z;
   F lid=len(o)-(R+.0016f);                                          // soft skin over the eye
   F up=upper(u),lo=lower(u);
   F puff=.0011f*expf(-powf((lz-.0085f)/.0032f,2));                     // fold above the lid
   F lidu=smax(lid-puff*(1-.6f*child),-(lz-up),.0012f),lidl=smax(lid+.0002f-.0006f*age*expf(-powf((lz+.0095f)/.003f,2)),(lz-lo),.0012f);
   F ends=ell(q,{e.x-.001f,e.y,0},{R*1.05f,R*1.25f,R*1.2f});(void)ends;
   F open=std::max(std::max(-(up-lz),0.f),0.f);(void)open;
   F hole=smax(smax(lz-up,lo-lz,.001f),len(o)-(R+.006f),.001f);      // the opening itself, cut through any skin in front
   d=smin(d,smin(lidu,lidl,.0006f),.0055f);
   d=smax(d,-hole,.0011f);}
  // nose
  F nl=noseL*(1-.22f*child-.05f*female),nw=noseW*(1-.10f*female-.05f*child);
  F tipx=.0735f+.0275f*nl,tipz=-.0355f-.002f*(nl-1)*4+.002f*female;
  V br0{.0715f,0,.010f},br1{.0835f+.0062f*nl+.0035f*hump,0,-.0100f},tip{tipx,0,tipz};
  F n=cone(q,br0,br1,.0072f*nw,.0070f*nw);n=smin(n,cone(q,br1,tip,.0068f*nw,.0082f*nw),.006f);
  n=smin(n,sph(q,{tipx-.0012f,0,tipz-.0005f},.0100f*nw),.006f);
  n=smin(n,ell(q,{tipx-.0135f,.0122f*nw,tipz-.0048f},{.0098f,.0062f*nw,.0072f}),.0065f);            // wings
  n=smin(n,cone(q,{tipx-.004f,0,tipz-.0075f},{.0745f,0,-.0475f},.0040f,.0045f),.004f);               // septum
  d=smin(d,cone(q,{.0615f,0,.010f},{.0665f+.004f*nl,0,-.0360f},.0125f,.0185f*nw),.012f);              // behind the nose
  d=smin(d,n,.0115f);
  d=smax(d,-ell(q,{tipx-.0095f,.0062f*nw,tipz-.0118f},{.0058f,.0031f*nw,.0055f}),.0022f);          // nostrils
  d=smax(d,-cone(q,{tipx-.0150f,.0205f*nw,tipz-.0055f},{tipx-.0190f,.0190f*nw,tipz+.006f},.0008f,.0004f),.0050f); // crease round the wing
  // mouth
  F lt=lips*(1+.24f*female+.10f*child)*(1-.30f*age);F mz=-.0675f+.006f*child;F mw=(.0245f)*(1-.05f*female);
  V c{.0662f,mw,mz+.0024f};
  F fx=.0810f;
  F ul=cone(q,{fx-.0004f,0,mz+.0030f},{fx-.0002f,.0058f,mz+.0042f},.0036f*lt,.0036f*lt);ul=smin(ul,cone(q,{fx-.0002f,.0058f,mz+.0042f},c,.0036f*lt,.0012f),.002f);
  F ll=cone(q,{fx-.0008f,0,mz-.0050f},{fx-.0026f,.0090f,mz-.0043f},.0050f*lt,.0044f*lt);ll=smin(ll,cone(q,{fx-.0026f,.0090f,mz-.0043f},c,.0044f*lt,.0011f),.002f);
  d=smin(d,ul,.0052f);d=smin(d,ll,.0050f);
  F slit=cone(q,{fx+.0035f,0,mz-.0004f},{fx+.0002f,.0095f,mz+.0002f},.0010f,.0010f);slit=std::min(slit,cone(q,{fx+.0002f,.0095f,mz+.0002f},{c.x+.0035f,c.y+.001f,c.z},.0010f,.0008f));
  d=smax(d,-slit,.0030f);
  d=smax(d,-cone(q,{.0880f,0,mz+.0115f},{.0905f,0,mz+.0195f},.0022f,.0018f),.0050f);                  // philtrum
  d=smax(d,-ell(q,{.0880f,0,mz-.0160f},{.0075f,.0150f,.0042f}),.0100f);                            // under the lip
  // folds of age
  if(fine){F a=age*.9f+.10f*(1-child);
   d+=a*.0016f*expf(-powf(cone(q,{.0760f,.0195f,-.0400f},{.0635f,.0345f,-.0720f},0,0)/.0024f,2));
   d+=a*.0010f*expf(-powf(cone(q,{.0740f,.0205f,-.0150f},{.0640f,.0380f,-.0205f},0,0)/.0020f,2));
   if(age>.2f){for(int i=0;i<4;i++){F z=.042f+i*.0085f+.0018f*sinf(p.y*90+i);if(q.x>.02f&&q.y<.045f)d+=age*.0008f*expf(-powf((p.z-z)/.0013f,2))*ss(.045f,.025f,q.y);}
    for(int i=0;i<3;i++)d+=age*.0007f*expf(-powf(cone(q,{.0560f,.0490f,-.001f+(i-1)*.0015f},{.0440f,.0600f,(i-1)*.0085f-.001f},0,0)/.0012f,2));
    d+=age*.0010f*expf(-powf(cone(q,{.084f,.0045f,.012f},{.083f,.0055f,.026f},0,0)/.0014f,2));}
  }
  // ear
  {V o=q-V{-.0085f,.0672f+.002f*fat+.0015f*child,-.0110f};o=rotz(o,-.42f);o=roty(o,-.14f);F E=ear*(1+.06f*child);o=o*(1/E);
   F disc=ell(o,{0,.0052f,0},{.0172f,.0052f,.0305f});
   V r=o-V(0,.0085f,.003f);F ang=atan2f(r.z,r.x);(void)ang;F rr=sqrtf(powf(r.x/.0135f,2)+powf(r.z/.0225f,2))-1;F helix=sqrtf(powf(rr*.0145f,2)+r.y*r.y)-.0030f;helix=smax(helix,-(o.z+.018f),.004f);
   F lobe=ell(o,{.0030f,.0060f,-.0255f},{.0068f,.0040f,.0070f});
   disc=smax(disc,-ell(o,{.0012f,.0115f,-.0015f},{.0092f,.0072f,.0165f}),.004f);
   F anti=cone(o,{-.0055f,.0080f,-.014f},{-.0050f,.0088f,.010f},.0022f,.0020f);
   F tr=sph(o,{.0125f,.0062f,-.0060f},.0042f);
   F ea=smin(smin(smin(disc,helix,.003f),lobe,.005f),smin(anti,tr,.002f),.003f);
   ea*=E;d=smin(d,ea,.007f);}
  // neck
  F nr=.0525f*(1-.16f*female-.24f*child)+.007f*fat;
  F nk=cone(q,{-.030f,0,-.055f},{-.040f,0,-.200f},nr*.98f,nr*1.02f);if(!child)nk=smin(nk,cone(q,{-.030f,.047f,-.050f},{.000f,.016f,-.185f},.0085f,.0100f),.03f);
  if(!female&&!child)nk=smin(nk,ell(q,{.0125f,0,-.139f},{.0095f,.0090f,.0120f}),.018f);
  d=smin(d,nk,.022f);
  return d;}
 F eyes(V p)const{V q=p;q.y=std::fabs(q.y);return sph(q,eyeC(1),eyeR());}
};
