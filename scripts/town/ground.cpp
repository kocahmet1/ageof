// Paints the terrain texture from a zone map
#include <cstdint>
#include <cmath>
#include <algorithm>
#include <thread>
#include <atomic>
using namespace std;typedef uint32_t u32;
static inline u32 hsh(u32 x,u32 y,u32 s){u32 h=x*0x8da6b343u ^ (y*0xd8163841u+0x9e3779b9u) ^ s*0xcb1ab31fu;h^=h>>13;h*=0x5bd1e995u;h^=h>>15;h*=0x27d4eb2du;h^=h>>14;return h;}
static inline float h01(int x,int y,u32 s){return (hsh((u32)x,(u32)y,s)>>8)*(1.f/16777216.f);}
static inline float vn(float x,float y,u32 s=0){float fx=floorf(x),fy=floorf(y);int ix=(int)fx,iy=(int)fy;float u=x-fx,v=y-fy;u=u*u*(3-2*u);v=v*v*(3-2*v);float a=h01(ix,iy,s),b=h01(ix+1,iy,s),c=h01(ix,iy+1,s),d=h01(ix+1,iy+1,s);return (a+(b-a)*u)*(1-v)+(c+(d-c)*u)*v;}
static inline float fbm(float x,float y,int o,u32 s=0){float a=.5f,r=0,n=0;for(int i=0;i<o;i++){r+=a*vn(x,y,s+i*17);n+=a;a*=.5f;x=x*2.03f+1.7f;y=y*2.03f+9.2f;}return r/n;}
static inline float c01(float x){return x<0?0:x>1?1:x;} static inline float sst(float a,float b,float x){float t=c01((x-a)/(b-a));return t*t*(3-2*t);}
struct C{float r,g,b;};static inline C mix(C a,C b,float t){return{a.r+(b.r-a.r)*t,a.g+(b.g-a.g)*t,a.b+(b.b-a.b)*t};}static inline C mul(C a,float k){return{a.r*k,a.g*k,a.b*k};}
static inline float fr(float x){return x-floorf(x);}
static C dirt(float x,float y,float n2,float g){C c=mix({158,134,102},{186,164,130},n2);c=mul(c,.88f+.24f*g);float hx=x/.17f,hy=y/.17f;int ix=(int)floorf(hx),iy=(int)floorf(hy);float h=h01(ix,iy,77);if(h>.93f){float dx=fr(hx)-.5f,dy=fr(hy)-.5f;if(dx*dx+dy*dy<.12f)c=mix(c,h>.965f?C{206,196,178}:C{118,102,82},.7f);}return c;}
extern "C" void paint(const uint8_t*Z,const uint8_t*M,int W,int H,float x0,float y0,float ppm,uint8_t*out){
  atomic<int> row(0);auto wk=[&]{for(;;){int j0=row.fetch_add(16);if(j0>=H)break;for(int j=j0;j<min(j0+16,H);j++)for(int i=0;i<W;i++){
    float x=x0+(i+.5f)/ppm,y=y0+(j+.5f)/ppm;int z=Z[(size_t)j*W+i];int m=M[(size_t)j*W+i];
    auto nat=[](int q){return q==0||q==1||q==6||q==7||q==8||q==9||q==14||q==15||q==16;};
    if(nat(z)){float wx=x+(fbm(x*.8f,y*.8f,3,40)-.5f)*2.0f+(vn(x*5,y*5,41)-.5f)*.30f,wy=y+(fbm(x*.8f+50,y*.8f,3,42)-.5f)*2.0f+(vn(x*5+9,y*5,43)-.5f)*.30f;int a=(int)((wx-x0)*ppm),b=(int)((wy-y0)*ppm);if(a>=0&&b>=0&&a<W&&b<H){int q=Z[(size_t)b*W+a];if(nat(q))z=q;}}
    float n2=fbm(x*.33f,y*.33f,4,1),g=vn(x*11,y*11,2)*.6f+vn(x*19,y*19,3)*.4f;C c{128,128,128};
    switch(z){
    case 0:{float n1=fbm(x*.050f,y*.050f,4,5);float d=sst(.34f,.66f,n1*.62f+n2*.38f);C a=mix({112,128,62},{172,158,98},d);a=mix(a,{92,110,52},sst(.55f,.75f,fbm(x*.21f+4,y*.21f,3,6))*.45f);float k=vn(x*5.5f,y*5.5f,7);a=mul(a,.80f+.22f*g+.20f*k);float b=sst(.60f,.70f,fbm(x*.17f+7,y*.17f+3,4,8));c=mix(a,dirt(x,y,n2,g),b*.85f);}break;
    case 1:{c=dirt(x,y,n2,g);float t=sst(.60f,.72f,fbm(x*.42f+11,y*.42f+5,4,9));c=mix(c,mul({132,136,76},.8f+.4f*g),t*.72f);}break;
    case 14:{c=mix({182,160,126},{198,178,146},n2);c=mul(c,.90f+.18f*g);float t=sst(.66f,.78f,fbm(x*.6f,y*.6f,3,12));c=mix(c,{144,140,86},t*.6f);}break;
    case 2:{float k=.90f+.20f*n2;c={100*k,97*k,94*k};c=mul(c,.93f+.14f*g);float r2=fabsf(fbm(x*.62f+31,y*.62f+2,4,14)-.5f);float msk=sst(.56f,.66f,fbm(x*.09f+2,y*.09f+44,3,19));float cr=r2<.0042f?msk:0.f;c=mul(c,1-.34f*cr);float ln=vn(x*.5f,y*.5f,20);c=mul(c,.95f+.10f*ln);float du=sst(.55f,.78f,fbm(x*.13f+60,y*.13f,4,15));c=mix(c,{150,138,120},du*.42f);float oil=sst(.74f,.84f,fbm(x*.8f+17,y*.8f+4,3,16));c=mul(c,1-.35f*oil);}break;
    case 3:{float T=.42f;int pa=(int)(h01((int)floorf(x/31.f),(int)floorf(y/27.f),21)*3);float a=x/T,b=y/T;int ia=(int)floorf(a),ib=(int)floorf(b);float h=h01(ia,ib,22);C b0=pa==0?C{190,182,170}:pa==1?C{196,178,158}:C{182,178,172};C b1=pa==0?C{178,170,158}:pa==1?C{178,132,112}:C{204,190,150};bool alt=pa==0?((ia+ib)&1):pa==1?((ia%4)==0||(ib%4)==0):(((ia/2)+(ib/2))&1);c=mul(alt?b1:b0,.90f+.18f*h);if(fr(a)<.07f||fr(b)<.07f)c=mul(c,.74f);c=mul(c,.86f+.24f*n2+.06f*g);if(h>.988f)c=dirt(x,y,n2,g);float s=sst(.62f,.8f,fbm(x*.5f+9,y*.5f,4,23));c=mix(c,{122,110,94},s*.45f);}break;
    case 4:{float a=x/.25f,b=y/.125f;int ib=(int)floorf(b);a+=.5f*(ib&1);int ia=(int)floorf(a);float h=h01(ia,ib,24);c=mul({160,153,142},.80f+.34f*h);if(fr(a)<.09f||fr(b)<.16f)c=mul(c,.68f);c=mul(c,.80f+.34f*n2);float s=sst(.60f,.76f,fbm(x*.23f+9,y*.23f+70,4,25));c=mix(c,dirt(x,y,n2,g),s*.60f);}break;
    case 5:{float T=.6f;float a=x/T,b=y/T;int ia=(int)floorf(a),ib=(int)floorf(b);float h=h01(ia,ib,26);bool bd=((ia%9)+9)%9==0||((ib%9)+9)%9==0;bool in=(((ia%9)+9)%9==4||((ib%9)+9)%9==4||((ia%9)+9)%9==5||((ib%9)+9)%9==5);c=bd?C{178,128,108}:in?C{198,186,164}:C{214,204,184};c=mul(c,.92f+.13f*h);if(fr(a)<.05f||fr(b)<.05f)c=mul(c,.78f);c=mul(c,.88f+.20f*n2+.05f*g);}break;
    case 13:{float T=.55f;float a=x/T,b=y/T;int ia=(int)floorf(a),ib=(int)floorf(b);float h=h01(ia,ib,27);c=mul(((ia+ib)&1)?C{212,202,180}:C{200,190,168},.92f+.13f*h);if(fr(a)<.06f||fr(b)<.06f)c=mul(c,.76f);c=mul(c,.86f+.24f*n2);}break;
    case 6:{c=mix({182,158,108},{202,180,126},n2);c=mul(c,.82f+.3f*g);}break;
    case 16:{float s=.5f+.5f*sinf(6.2831853f*x/.34f);c=mix({186,160,108},{222,202,150},s*.6f+.4f*g);c=mul(c,.90f+.16f*n2);}break;
    case 7:case 15:{float t=z==7?y:x,u=z==7?x:y;float s=.5f+.5f*sinf(6.2831853f*(t+.10f*(vn(u*.7f,t*.7f,28)-.5f))/.70f);c=mix({104,76,54},{154,120,88},s*.8f+.2f*n2);c=mul(c,.80f+.36f*g*(.6f+.4f*vn(x*4,y*4,29)));}break;
    case 8:{float s=.5f+.5f*sinf(6.2831853f*(y+.08f*(vn(x*.8f,y*.8f,30)-.5f))/.95f);c=mix({116,88,64},{160,128,96},s);c=mul(c,.82f+.34f*g);}break;
    case 9:{float k=.70f+.55f*(vn(x*15,y*15,31)*.6f+vn(x*8,y*8,32)*.4f);c=mul({176,168,154},k);c=mix(c,{140,112,86},sst(.5f,.8f,n2)*.3f);}break;
    case 10:{c=mul({190,184,172},.86f+.22f*n2+.06f*g);float a=fr(x/3.f),b=fr(y/3.f);if(a<.012f||b<.012f)c=mul(c,.70f);float s=sst(.6f,.8f,fbm(x*.35f+2,y*.35f+8,4,34));c=mix(c,{140,130,114},s*.5f);}break;
    case 11:{int k=((int)floorf((x+y*0)/2.5f))&1;c=k?C{98,140,82}:C{88,128,74};c=mul(c,.88f+.12f*n2+.14f*g);}break;
    case 12:{c=mul({112,100,78},.8f+.4f*g);}break;
    default:c={200,0,200};}
    if(m&1){int k=(int)floorf((x+y)/1.0f);float h=h01(k,(int)floorf((x-y)/1.4f),35);c=mul({206,200,188},.88f+.16f*h);if(fr((x+y)/1.0f)<.06f)c=mul(c,.7f);if(m&4)c=(((int)floorf((x-y)/1.6f))&1)?C{226,196,60}:C{66,64,62};}
    if(m&2){c=mix(c,{66,60,54},.55f);}
    if(m&8){c=mix(c,{94,78,58},.35f*(.6f+.8f*n2));}
    uint8_t*o=out+((size_t)j*W+i)*3;o[0]=(uint8_t)min(max(c.r,0.f),255.f);o[1]=(uint8_t)min(max(c.g,0.f),255.f);o[2]=(uint8_t)min(max(c.b,0.f),255.f);}}};
  thread t(wk);wk();t.join();}
