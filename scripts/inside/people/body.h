// Bodies and clothes around one skeleton. Rest pose: arms 40 degrees out from the sides.
#pragma once
#include "head.h"
enum Bone{HIPS,SPINE,CHEST,NECK,HEAD,CLA_L,UAR_L,FAR_L,HAN_L,FI1_L,FI2_L,THU_L,CLA_R,UAR_R,FAR_R,HAN_R,FI1_R,FI2_R,THU_R,THI_L,SHI_L,FOO_L,TOE_L,THI_R,SHI_R,FOO_R,TOE_R,NB};
enum Mat{M_SKIN,M_FACE,M_EYE,M_LID,M_HAIR,M_TOP,M_TOP2,M_BOTTOM,M_SHOE,M_SOLE,M_SCARF,M_CAP,M_EXTRA,M_TRIM,M_BROWN,M_BEARD};
const F AA=40*3.14159265f/180;
struct Body{
 std::string id;F hip=.93f,knee=.50f,ank=.085f,hy=.092f,sz=1.430f,sy=.168f,ua=.285f,fa=.258f,nz=1.495f,eye=1.632f,hs=1,g=1; // g: girth
 F shW=.165f,waW=.143f,hiW=.166f,chD=.112f,waD=.096f,hiD=.108f,belly=0,bust=0,child=0,fem=0;
 V up()const{return{0,sinf(AA),-cosf(AA)};}
 V J(int b)const{bool R=(b>=CLA_R&&b<=THU_R)||b>=THI_R;F s=R?-1:1;int k=b;if(b>=CLA_R&&b<=THU_R)k=b-7;if(b>=THI_R)k=b-4;V d=up();d.y*=s;V S{-.014f,sy*s,sz-jd()};
  switch(k){case HIPS:return{-.010f,0,hip+.035f};case SPINE:return{-.012f,0,mix(hip,sz,.30f)};case CHEST:return{-.014f,0,mix(hip,sz,.62f)};case NECK:return{-.030f,0,nz};case HEAD:return{-.018f,0,eye-.060f*hs};
   case CLA_L:return{-.012f,.030f*s,sz+.010f};case UAR_L:return S;case FAR_L:return S+d*ua;case HAN_L:return S+d*(ua+fa);
   case FI1_L:return S+d*(ua+fa+.092f*hs*(1-.12f*fem-.22f*child))+V(.002f,0,0);case FI2_L:return S+d*(ua+fa+.130f*hs*(1-.12f*fem-.22f*child))+V(.008f,0,0);case THU_L:return S+d*(ua+fa+.030f)+V(.026f,0,0);
   case THI_L:return{-.004f,hy*s,hip-.005f};case SHI_L:return{.004f,(hy+.004f)*s,knee};case FOO_L:return{-.016f,(hy+.006f)*s,ank};case TOE_L:return{.105f*footS(),(hy+.012f)*s,.024f};}return{};}
  F footS()const{return hip/.93f;}
 F jd()const{return .054f*hip/.93f;}
 // --- bare forms -------------------------------------------------------
 F torsoT(F z)const{return (z-hip)/(sz-hip);}
 void sec(F z,F&a,F&b,F&c)const{F t=torsoT(z);
  static const Cur W{{-.22f,.93f},{-.05f,1.f},{.08f,1.f},{.30f,0},{.66f,0},{.88f,0},{1.f,0},{1.10f,0},{1.2f,0}};(void)W;
  Cur w{{-.25f,hiW*.94f},{-.04f,hiW},{.10f,hiW*.985f},{.32f,waW},{.66f,shW*.995f},{.82f,shW*1.01f},{.93f,shW*.93f},{1.f,shW*.74f},{1.07f,shW*.50f},{1.16f,shW*.36f}};
  Cur d{{-.25f,hiD*.92f},{-.04f,hiD},{.10f,hiD*.99f+belly*.35f},{.32f,waD+belly*.62f},{.50f,mix(waD,chD,.6f)+belly*.45f},{.68f,chD},{.86f,chD*.95f},{.98f,chD*.80f},{1.08f,chD*.60f},{1.16f,chD*.5f}};
  Cur x{{-.25f,-.018f},{-.04f,-.016f},{.10f,-.008f+belly*.38f},{.32f,.000f+belly*.64f},{.50f,.000f+belly*.45f},{.68f,-.004f},{.86f,-.014f},{1.f,-.022f},{1.16f,-.030f}};
  b=w(t)*g;a=d(t)*g;c=x(t);}
 F torso(V p,F cl_=0)const{F a,b,c;sec(p.z,a,b,c);a+=cl_;b+=cl_;F n=2.35f;F k=powf(powf(std::fabs(p.x-c)/a,n)+powf(std::fabs(p.y)/b,n),1/n);F d=(k-1)*std::min(a,b)*.92f;
  if(bust>0){V q=p;q.y=std::fabs(q.y);F z=mix(hip,sz,.70f);d=smin(d,ell(q,{chD*.62f,.070f,z},{.058f+bust*.012f+cl_,.066f+cl_,.066f+cl_}),.05f);}
  return d;}
 F armR(F s)const{static Cur r{{-.05f,.051f},{.04f,.0515f},{.14f,.0475f},{.27f,.040f},{.33f,.0405f},{.42f,.036f},{.54f,.0275f},{.60f,.0265f}};F k=.543f/(ua+fa);return r(s*k)*g*(1-.13f*fem-.24f*child);}
 /** along the arm from the shoulder, distance from its axis */
 void armC(V p,F&s,F&r,F&ang)const{V S=J(UAR_L);V q=p;q.y=std::fabs(q.y);q=q-S;V d=up();s=dot(q,d);V o=q-d*s;r=len(o);V e2{0,cosf(AA),sinf(AA)};ang=atan2f(dot(o,e2),o.x);}
 F arm(V p,F c0,F c1)const{F s,r,a;armC(p,s,r,a);F L=ua+fa;F t=cl(s,0,L);F R=armR(t)+mix(c0,c1,cl(s/L));F e=std::max(0.f,s-L),e0=std::max(0.f,-s);return sqrtf(r*r+e*e+e0*e0)-R;}
 F legR(F z)const{F t=(z-ank)/(hip-ank);static Cur r{{0.f,.0420f},{.10f,.0455f},{.30f,.0590f},{.40f,.0575f},{.50f,.0580f},{.62f,.0680f},{.82f,.0830f},{1.f,.0900f}};return r(t)*g*(1+.02f*fem-.23f*child);}
 void legC(V p,F&r,F&ang,V&c)const{F y=std::fabs(p.y);F t=(p.z-ank)/(hip-ank);c=V(mix(-.016f,-.004f,cl(t))+.008f*sinf(cl(t)*3.14f),mix(hy+.006f,hy,cl(t)),p.z);V o=V(p.x,y,p.z)-c;r=len(o);ang=atan2f(o.y,o.x);}
};
/** Creases along a limb: s metres along it, a the angle round it. */
inline F crease(F s,F a,F seed,F f=20){V q(s*f+1.1f*sinf(a+seed),cosf(a)*1.25f+seed,sinf(a)*1.25f);F n=noise(q)*.75f+noise(q*2.1f+V(5,1,2))*.35f;F r=1-std::fabs(n)*1.6f;return r*r*r-.35f;}
inline void put(F w[NB],int b,F v){w[b]+=v;}
struct Skin{F w[NB];Skin(){memset(w,0,sizeof w);}};
inline Skin skinTorsoArm(const Body&B,V p,bool sleeves=true){Skin k;int o=p.y<0?7:0;F t=B.torsoT(p.z);
 F h=1-ss(.10f,.30f,t),c=ss(.44f,.66f,t),s=std::max(0.f,1-h-c);F n=ss(1.05f,1.16f,t);
 F S,r,a;B.armC(p,S,r,a);F arm=0;
 if(sleeves){V q=p;q.y=std::fabs(q.y);V rel=q-B.J(UAR_L);F side=dot(rel,V(0,.94f,-.34f));arm=ss(-.050f,.035f,side)*ss(-.24f,-.10f,rel.z+ (q.y-B.sy)*1.2f+.0f);if(S>.10f&&r<B.armR(S)+.05f)arm=1;}
 F cla=ss(.05f,.13f,std::fabs(p.y))*ss(.74f,.95f,t)*(1-arm)*.6f;
 put(k.w,HIPS,h*(1-arm));put(k.w,SPINE,s*(1-arm));put(k.w,CHEST,c*(1-arm-cla)*(1-n));put(k.w,NECK,n*(1-arm-cla));put(k.w,CLA_L+o,cla);
 F e=ss(-.045f,.045f,S-B.ua),wr=ss(-.028f,.028f,S-B.ua-B.fa);
 put(k.w,UAR_L+o,arm*(1-e));put(k.w,FAR_L+o,arm*e*(1-wr));put(k.w,HAN_L+o,arm*e*wr);return k;}
inline Skin skinLeg(const Body&B,V p,F spread=0){Skin k;F t=ss(B.hip+.055f,B.hip-.095f,p.z);F side=ss(-.016f-spread,.016f+spread,p.y);F kn=ss(B.knee+.055f,B.knee-.055f,p.z),an=ss(B.ank+.02f,B.ank-.03f,p.z);
 F cr=1-ss(.0f,.05f,std::fabs(p.y))*1.f;cr*=ss(B.hip-.13f,B.hip-.05f,p.z)*.35f;t*=1-cr;
 F up=ss(.0f,.13f,B.torsoT(p.z)-.10f);put(k.w,HIPS,(1-t)*(1-up*.5f));put(k.w,SPINE,(1-t)*up*.5f);
 for(int i=0;i<2;i++){F q=i?1-side:side;int o=i*4;put(k.w,THI_L+o,t*q*(1-kn));put(k.w,SHI_L+o,t*q*kn*(1-an));put(k.w,FOO_L+o,t*q*kn*an);}return k;}
// --- hands: local frame, d along the arm, +x is the thumb side (forward), palm toward the thigh -------
struct HandF{const Body&B;V O,d,n;F s;HandF(const Body&b):B(b){O=b.J(HAN_L);d=b.up();n=V(0,-cosf(AA),-sinf(AA));s=b.hs*(1-.10f*b.fem-.20f*b.child);}
 V L(V p)const{V q=p;q.y=std::fabs(q.y);q=q-O;return V(q.x,dot(q,n),dot(q,d))*(1/s);} // x: thumb side, y: toward palm, z: toward the fingertips
 F f(V p)const{V q=L(p);F r=1-.08f*B.fem;
  F w=cone(q,{0,0,-.05f},{0,0,.012f},.0262f*r,.0245f*r);{V e=q;e.y*=1.28f;w=cone(e,{0,0,-.05f},{0,.0,.010f},.0290f*r,.0265f*r)*.85f;}
  F pal=ell(q,{.001f,.001f,.050f},{.0415f*r,.0150f,.0520f});pal=smin(pal,cone(q,{-.026f,.002f,.030f},{-.027f,0,.080f},.0125f*r,.0105f*r),.014f);pal=smin(pal,cone(q,{.022f,.0f,.030f},{.028f,-.001f,.084f},.0125f*r,.0110f*r),.014f);
  pal=smin(pal,ell(q,{.026f,.008f,.032f},{.0165f,.0150f,.0280f}),.014f);
  F d_=smin(w,pal,.018f);F fing=1;
  static const F X[4]={.0290f,.0100f,-.0090f,-.0265f},Ln[4]={.074f,.082f,.076f,.060f},Z0[4]={.086f,.090f,.087f,.080f},R[4]={.0098f,.0100f,.0095f,.0084f};
  for(int i=0;i<4;i++){F sp=(1.5f-i)*.0032f;V a{X[i]*r,-.001f,Z0[i]},b{X[i]*r+sp*.6f,.007f,Z0[i]+Ln[i]*.46f},c{X[i]*r+sp*.9f,.021f,Z0[i]+Ln[i]*.80f},e{X[i]*r+sp,.034f,Z0[i]+Ln[i]*.98f};
   F k=cone(q,a,b,R[i]*r,R[i]*.93f*r);k=smin(k,cone(q,b,c,R[i]*.93f*r,R[i]*.84f*r),.003f);k=smin(k,cone(q,c,e,R[i]*.84f*r,R[i]*.70f*r),.003f);fing=std::min(fing,k);}
  d_=smin(d_,fing,.007f);
  V t0{.030f,.010f,.026f},t1{.047f,.017f,.054f},t2{.050f,.026f,.080f},t3{.047f,.034f,.100f};
  F th=cone(q,t0,t1,.0140f*r,.0115f*r);th=smin(th,cone(q,t1,t2,.0115f*r,.0100f*r),.004f);th=smin(th,cone(q,t2,t3,.0100f*r,.0080f*r),.003f);
  d_=smin(d_,th,.009f);return d_*s;}
 Skin w(V p)const{Skin k;int o=p.y<0?7:0;V q=L(p);F wr=ss(-.022f,.022f,q.z);F th=ss(.034f,.050f,q.x+.25f*(q.z-.05f)*(q.z<.08f))*ss(.028f,.055f,q.z)*(q.z<.108f?1.f:0.f)*(q.y>.004f||q.x>.044f?1.f:0.f);
  F f1=ss(.080f,.100f,q.z)*(1-th),f2=ss(.120f,.138f,q.z);put(k.w,FAR_L+o,1-wr);put(k.w,HAN_L+o,wr*(1-std::max(f1,th)));put(k.w,THU_L+o,wr*th);put(k.w,FI1_L+o,wr*f1*(1-f2));put(k.w,FI2_L+o,wr*f1*f2);return k;}
};
