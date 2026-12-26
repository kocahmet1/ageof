// Small CPU path tracer for the town scene: orthographic 2:1 view, sun + sky, 8-wide BVH (AVX2)
#include <cstdio>
#include <cstdlib>
#include <cstdint>
#include <cmath>
#include <vector>
#include <thread>
#include <atomic>
#include <algorithm>
#include <cstring>
#include <string>
#include <chrono>
#include <immintrin.h>
using namespace std;
typedef uint32_t u32;
struct V3{ float x,y,z; V3(){} V3(float a,float b,float c):x(a),y(b),z(c){} explicit V3(float a):x(a),y(a),z(a){} };
static inline V3 operator+(V3 a,V3 b){return V3(a.x+b.x,a.y+b.y,a.z+b.z);} static inline V3 operator-(V3 a,V3 b){return V3(a.x-b.x,a.y-b.y,a.z-b.z);}
static inline V3 operator*(V3 a,V3 b){return V3(a.x*b.x,a.y*b.y,a.z*b.z);} static inline V3 operator*(V3 a,float b){return V3(a.x*b,a.y*b,a.z*b);}
static inline V3 operator*(float b,V3 a){return V3(a.x*b,a.y*b,a.z*b);} static inline V3 operator-(V3 a){return V3(-a.x,-a.y,-a.z);}
static inline V3& operator+=(V3&a,V3 b){a.x+=b.x;a.y+=b.y;a.z+=b.z;return a;} static inline V3& operator*=(V3&a,V3 b){a.x*=b.x;a.y*=b.y;a.z*=b.z;return a;}
static inline V3& operator*=(V3&a,float b){a.x*=b;a.y*=b;a.z*=b;return a;}
static inline float dot(V3 a,V3 b){return a.x*b.x+a.y*b.y+a.z*b.z;}
static inline V3 cross(V3 a,V3 b){return V3(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);}
static inline V3 norm(V3 a){float l=dot(a,a);return l>1e-20f?a*(1.f/sqrtf(l)):V3(0,0,1);}
static inline V3 mix(V3 a,V3 b,float t){return a*(1-t)+b*t;} static inline float mixf(float a,float b,float t){return a+(b-a)*t;}
static inline float clamp01(float x){return x<0?0:(x>1?1:x);} static inline float sst(float a,float b,float x){float t=clamp01((x-a)/(b-a));return t*t*(3-2*t);}
static inline float fractf(float x){return x-floorf(x);}

// ---------- noise ----------
static inline u32 hsh(u32 x,u32 y,u32 s){u32 h=x*0x8da6b343u ^ (y*0xd8163841u+0x9e3779b9u) ^ s*0xcb1ab31fu;h^=h>>13;h*=0x5bd1e995u;h^=h>>15;h*=0x27d4eb2du;h^=h>>14;return h;}
static inline float h01(int x,int y,u32 s){return (hsh((u32)x,(u32)y,s)>>8)*(1.f/16777216.f);}
static inline float vn2(float x,float y,u32 s=0){float fx=floorf(x),fy=floorf(y);int ix=(int)fx,iy=(int)fy;float u=x-fx,v=y-fy;u=u*u*(3-2*u);v=v*v*(3-2*v);
  float a=h01(ix,iy,s),b=h01(ix+1,iy,s),c=h01(ix,iy+1,s),d=h01(ix+1,iy+1,s);return (a+(b-a)*u)*(1-v)+(c+(d-c)*u)*v;}
static inline float fbm(float x,float y,int o,u32 s=0){float a=.5f,r=0,n=0;for(int i=0;i<o;i++){r+=a*vn2(x,y,s+i*17);n+=a;a*=.5f;x=x*2.03f+1.7f;y=y*2.03f+9.2f;}return r/n;}

struct RNG{u32 s[4];void seed(uint64_t z){for(int i=0;i<4;i++){z+=0x9e3779b97f4a7c15ull;uint64_t t=z;t=(t^(t>>30))*0xbf58476d1ce4e5b9ull;t=(t^(t>>27))*0x94d049bb133111ebull;s[i]=(u32)(t^(t>>31));}}
  inline u32 next(){u32 r=s[0]+s[3];u32 t=s[1]<<9;s[2]^=s[0];s[3]^=s[1];s[1]^=s[2];s[0]^=s[3];s[2]^=t;s[3]=(s[3]<<11)|(s[3]>>21);return r;}
  inline float f(){return (next()>>8)*(1.f/16777216.f);}};

// ---------- scene ----------
static int NT,NN; static vector<float> P,UV,SEED,PAR,NR; static vector<uint8_t> COL; static vector<int> NI;
static float S2L[256];
struct Tex{int w=0,h=0;float x0,y0,ppm;vector<uint8_t> d;int ch=3;} GT,AT;

// ---------- BVH ----------
struct BN{float mn[3],mx[3];int l,r,first,cnt;};
struct alignas(32) Node8{float b[6][8];int ch[8];};         // b: minx,miny,minz,maxx,maxy,maxz ; ch>=0 node, <0 leaf pack ~ch
struct alignas(32) Pack{float a[9][8];int id[8];};
static vector<BN> bn; static vector<Node8> N8; static vector<Pack> PK; static vector<int> ord; static vector<float> CB; // CB: tri bounds 6
static atomic<int> bnc;
static void bnd(int f,int c,float*mn,float*mx,float*cmn,float*cmx){for(int k=0;k<3;k++){mn[k]=cmn[k]=1e30f;mx[k]=cmx[k]=-1e30f;}
  for(int i=f;i<f+c;i++){const float*b=&CB[ord[i]*6];for(int k=0;k<3;k++){mn[k]=min(mn[k],b[k]);mx[k]=max(mx[k],b[k+3]);float ce=.5f*(b[k]+b[k+3]);cmn[k]=min(cmn[k],ce);cmx[k]=max(cmx[k],ce);}}}
static inline float area(const float*mn,const float*mx){float a=mx[0]-mn[0],b=mx[1]-mn[1],c=mx[2]-mn[2];return a*b+b*c+c*a;}
static void build(int ni,int f,int c,int depth){
  BN&n=bn[ni];float cmn[3],cmx[3];bnd(f,c,n.mn,n.mx,cmn,cmx);n.first=f;n.cnt=c;n.l=n.r=-1;
  if(c<=3)return;
  const int B=16;float best=1e30f;int ba=-1,bb=-1;float A=area(n.mn,n.mx)+1e-12f;
  for(int k=0;k<3;k++){float ex=cmx[k]-cmn[k];if(ex<1e-7f)continue;float sc=B/ex;
    float bmn[B][3],bmx[B][3];int bc[B];for(int i=0;i<B;i++){bc[i]=0;for(int j=0;j<3;j++){bmn[i][j]=1e30f;bmx[i][j]=-1e30f;}}
    for(int i=f;i<f+c;i++){const float*b=&CB[ord[i]*6];int q=(int)((.5f*(b[k]+b[k+3])-cmn[k])*sc);if(q>=B)q=B-1;if(q<0)q=0;bc[q]++;for(int j=0;j<3;j++){bmn[q][j]=min(bmn[q][j],b[j]);bmx[q][j]=max(bmx[q][j],b[j+3]);}}
    float ra[B];int rc[B];float mn[3]={1e30f,1e30f,1e30f},mx[3]={-1e30f,-1e30f,-1e30f};int cc=0;
    for(int i=B-1;i>0;i--){cc+=bc[i];for(int j=0;j<3;j++){mn[j]=min(mn[j],bmn[i][j]);mx[j]=max(mx[j],bmx[i][j]);}ra[i]=cc?area(mn,mx):0;rc[i]=cc;}
    for(int j=0;j<3;j++){mn[j]=1e30f;mx[j]=-1e30f;}cc=0;
    for(int i=0;i<B-1;i++){cc+=bc[i];for(int j=0;j<3;j++){mn[j]=min(mn[j],bmn[i][j]);mx[j]=max(mx[j],bmx[i][j]);}if(!cc||!rc[i+1])continue;
      float co=area(mn,mx)*cc+ra[i+1]*rc[i+1];if(co<best){best=co;ba=k;bb=i;}}}
  int m;
  if(ba<0){if(c<=8)return;m=f+c/2;}
  else{float cs=1.2f+0.35f*best/A,cl=0.35f*c;if(c<=8&&cl<=cs)return;
    float ex=cmx[ba]-cmn[ba],sc=B/ex,lo=cmn[ba];int k=ba,bbb=bb;
    auto it=partition(ord.begin()+f,ord.begin()+f+c,[&](int t){const float*b=&CB[t*6];int q=(int)((.5f*(b[k]+b[k+3])-lo)*sc);if(q>=B)q=B-1;if(q<0)q=0;return q<=bbb;});
    m=(int)(it-ord.begin());if(m==f||m==f+c)m=f+c/2;}
  int l=bnc.fetch_add(2);n.l=l;n.r=l+1;int nl=l,nr=l+1;
  if(depth<2){thread t([&]{build(nl,f,m-f,depth+1);});build(nr,m,f+c-m,depth+1);t.join();}
  else{build(nl,f,m-f,depth+1);build(nr,m,f+c-m,depth+1);}
}
static int mkpack(const BN&n){Pack p;memset(&p,0,sizeof p);for(int i=0;i<8;i++)p.id[i]=-1;for(int i=0;i<n.cnt&&i<8;i++){int t=ord[n.first+i];const float*v=&P[t*9];
    for(int k=0;k<3;k++){p.a[k][i]=v[k];p.a[3+k][i]=v[3+k]-v[k];p.a[6+k][i]=v[6+k]-v[k];}p.id[i]=t;}PK.push_back(p);return (int)PK.size()-1;}
static int collapse(int ni){ // returns node8 idx
  int me=(int)N8.size();N8.emplace_back();int ch[8];int nc=0;
  if(bn[ni].l<0){ch[nc++]=ni;}else{ch[nc++]=bn[ni].l;ch[nc++]=bn[ni].r;}
  while(nc<8){int bi=-1;float ba=-1;for(int i=0;i<nc;i++)if(bn[ch[i]].l>=0){float a=area(bn[ch[i]].mn,bn[ch[i]].mx);if(a>ba){ba=a;bi=i;}}if(bi<0)break;int q=ch[bi];ch[bi]=bn[q].l;ch[nc++]=bn[q].r;}
  Node8 nd;for(int i=0;i<8;i++){for(int k=0;k<3;k++){nd.b[k][i]=1e30f;nd.b[3+k][i]=-1e30f;}nd.ch[i]=0;}
  for(int i=0;i<nc;i++){const BN&c=bn[ch[i]];for(int k=0;k<3;k++){nd.b[k][i]=c.mn[k]-1e-5f;nd.b[3+k][i]=c.mx[k]+1e-5f;}
    if(c.l<0)nd.ch[i]=~mkpack(c);else nd.ch[i]=collapse(ch[i]);}
  N8[me]=nd;return me;}

struct Hit{float t,u,v;int id;};
struct RayP{V3 o,d;};
template<bool ANY> static inline bool isect(const RayP&r,Hit&h){
  float dx=fabsf(r.d.x)<1e-9f?1e-9f:r.d.x,dy=fabsf(r.d.y)<1e-9f?1e-9f:r.d.y,dz=fabsf(r.d.z)<1e-9f?1e-9f:r.d.z;
  float ix=1/dx,iy=1/dy,iz=1/dz;
  const __m256 IX=_mm256_set1_ps(ix),IY=_mm256_set1_ps(iy),IZ=_mm256_set1_ps(iz),OX=_mm256_set1_ps(r.o.x*ix),OY=_mm256_set1_ps(r.o.y*iy),OZ=_mm256_set1_ps(r.o.z*iz);
  const int nx=ix<0?3:0,ny=iy<0?4:1,nz=iz<0?5:2,fx=3-nx,fy=5-ny,fz=7-nz;
  const __m256 ox=_mm256_set1_ps(r.o.x),oy=_mm256_set1_ps(r.o.y),oz=_mm256_set1_ps(r.o.z),DX=_mm256_set1_ps(dx),DY=_mm256_set1_ps(dy),DZ=_mm256_set1_ps(dz);
  const __m256 Z=_mm256_setzero_ps(),ONE=_mm256_set1_ps(1.f);
  struct SE{int n;float t;}st[160];int sp=0;int cur=0;bool any=false;
  for(;;){
    if(cur>=0){
      const Node8&n=N8[cur];
      __m256 tn=_mm256_max_ps(_mm256_max_ps(_mm256_fmsub_ps(_mm256_load_ps(n.b[nx]),IX,OX),_mm256_fmsub_ps(_mm256_load_ps(n.b[ny]),IY,OY)),_mm256_max_ps(_mm256_fmsub_ps(_mm256_load_ps(n.b[nz]),IZ,OZ),Z));
      __m256 tf=_mm256_min_ps(_mm256_min_ps(_mm256_fmsub_ps(_mm256_load_ps(n.b[fx]),IX,OX),_mm256_fmsub_ps(_mm256_load_ps(n.b[fy]),IY,OY)),_mm256_min_ps(_mm256_fmsub_ps(_mm256_load_ps(n.b[fz]),IZ,OZ),_mm256_set1_ps(h.t)));
      int m=_mm256_movemask_ps(_mm256_cmp_ps(tn,tf,_CMP_LE_OQ));
      if(m){
        if(ANY){int first=__builtin_ctz(m);m&=m-1;while(m){int i=__builtin_ctz(m);m&=m-1;st[sp++]={n.ch[i],0};}cur=n.ch[first];continue;}
        alignas(32) float t[8];_mm256_store_ps(t,tn);
        int i=__builtin_ctz(m);m&=m-1;
        if(!m){cur=n.ch[i];continue;}
        SE tmp[8];int c=0;tmp[c++]={n.ch[i],t[i]};
        while(m){int j=__builtin_ctz(m);m&=m-1;SE e={n.ch[j],t[j]};int k=c++;while(k>0&&tmp[k-1].t<e.t){tmp[k]=tmp[k-1];k--;}tmp[k]=e;}
        for(int k=0;k<c-1;k++)st[sp++]=tmp[k];
        cur=tmp[c-1].n;continue;
      }
    }else{
      const Pack&p=PK[~cur];
      __m256 e1x=_mm256_load_ps(p.a[3]),e1y=_mm256_load_ps(p.a[4]),e1z=_mm256_load_ps(p.a[5]),e2x=_mm256_load_ps(p.a[6]),e2y=_mm256_load_ps(p.a[7]),e2z=_mm256_load_ps(p.a[8]);
      __m256 px=_mm256_fmsub_ps(DY,e2z,_mm256_mul_ps(DZ,e2y)),py=_mm256_fmsub_ps(DZ,e2x,_mm256_mul_ps(DX,e2z)),pz=_mm256_fmsub_ps(DX,e2y,_mm256_mul_ps(DY,e2x));
      __m256 det=_mm256_fmadd_ps(e1x,px,_mm256_fmadd_ps(e1y,py,_mm256_mul_ps(e1z,pz)));
      __m256 inv=_mm256_div_ps(ONE,det);
      __m256 tx=_mm256_sub_ps(ox,_mm256_load_ps(p.a[0])),ty=_mm256_sub_ps(oy,_mm256_load_ps(p.a[1])),tz=_mm256_sub_ps(oz,_mm256_load_ps(p.a[2]));
      __m256 u=_mm256_mul_ps(_mm256_fmadd_ps(tx,px,_mm256_fmadd_ps(ty,py,_mm256_mul_ps(tz,pz))),inv);
      __m256 qx=_mm256_fmsub_ps(ty,e1z,_mm256_mul_ps(tz,e1y)),qy=_mm256_fmsub_ps(tz,e1x,_mm256_mul_ps(tx,e1z)),qz=_mm256_fmsub_ps(tx,e1y,_mm256_mul_ps(ty,e1x));
      __m256 v=_mm256_mul_ps(_mm256_fmadd_ps(DX,qx,_mm256_fmadd_ps(DY,qy,_mm256_mul_ps(DZ,qz))),inv);
      __m256 t=_mm256_mul_ps(_mm256_fmadd_ps(e2x,qx,_mm256_fmadd_ps(e2y,qy,_mm256_mul_ps(e2z,qz))),inv);
      __m256 mk=_mm256_and_ps(_mm256_and_ps(_mm256_cmp_ps(u,Z,_CMP_GE_OQ),_mm256_cmp_ps(v,Z,_CMP_GE_OQ)),_mm256_and_ps(_mm256_cmp_ps(_mm256_add_ps(u,v),ONE,_CMP_LE_OQ),_mm256_and_ps(_mm256_cmp_ps(t,Z,_CMP_GT_OQ),_mm256_cmp_ps(t,_mm256_set1_ps(h.t),_CMP_LT_OQ))));
      int m=_mm256_movemask_ps(mk);
      if(m){alignas(32) float T[8],U[8],W[8];_mm256_store_ps(T,t);_mm256_store_ps(U,u);_mm256_store_ps(W,v);
        while(m){int i=__builtin_ctz(m);m&=m-1;if(p.id[i]>=0&&T[i]<h.t){h.t=T[i];h.u=U[i];h.v=W[i];h.id=p.id[i];any=true;if(ANY)return true;}}}
    }
    // pop
    for(;;){if(!sp)return any;SE e=st[--sp];if(ANY||e.t<=h.t){cur=e.n;break;}}
  }
}

// ---------- materials ----------
enum{DIFF,PLASTER,BRICK,TILE,CONC,GROUND,GLASS,PAINT,LEAF,WOOD,CORR,STONE,TEX,RUBBLE,WATER,FABRIC,LEAD,BRIQ,SOLAR,GRASS,METAL,BARK,HEAP,STRAW,SMOOTHPL,FLAGM};
struct Surf{V3 alb,n,ng;float F0,rough,trans;};
static inline V3 texl(const Tex&t,float fx,float fy){ // bilinear in pixel coords
  fx-=.5f;fy-=.5f;int ix=(int)floorf(fx),iy=(int)floorf(fy);float u=fx-ix,v=fy-iy;V3 r(0,0,0);
  for(int j=0;j<2;j++)for(int i=0;i<2;i++){int x=min(max(ix+i,0),t.w-1),y=min(max(iy+j,0),t.h-1);const uint8_t*p=&t.d[((size_t)y*t.w+x)*t.ch];float w=(i?u:1-u)*(j?v:1-v);r+=V3(S2L[p[0]],S2L[p[1]],S2L[p[2]])*w;}
  return r;}
static void shade(const Hit&h,const V3&p,const V3&d,bool det,Surf&s){
  int id=h.id;const float*v=&P[(size_t)id*9];V3 a(v[0],v[1],v[2]),e1=V3(v[3],v[4],v[5])-a,e2=V3(v[6],v[7],v[8])-a;
  V3 ng=norm(cross(e1,e2));V3 n=ng;
  if(NI[id]>=0){const float*q=&NR[(size_t)NI[id]*9];float w=1-h.u-h.v;n=norm(V3(q[0]*w+q[3]*h.u+q[6]*h.v,q[1]*w+q[4]*h.u+q[7]*h.v,q[2]*w+q[5]*h.u+q[8]*h.v));}
  if(dot(ng,d)>0)ng=-ng;if(dot(n,ng)<0)n=-n;
  const uint8_t*c8=&COL[(size_t)id*4];V3 c(S2L[c8[0]],S2L[c8[1]],S2L[c8[2]]);int mat=c8[3];
  const float*t=&UV[(size_t)id*6];float w=1-h.u-h.v;float U=t[0]*w+t[2]*h.u+t[4]*h.v,V=t[1]*w+t[3]*h.u+t[5]*h.v;
  float sd=SEED[id],pr=PAR[id];u32 is=(u32)(sd*65535.f);
  s.F0=0;s.rough=0;s.trans=0;
  auto bump=[&](float du,float dv){float du1=t[2]-t[0],dv1=t[3]-t[1],du2=t[4]-t[0],dv2=t[5]-t[1];float D=du1*dv2-du2*dv1;if(fabsf(D)<1e-12f)return;D=1/D;V3 T=(e1*dv2-e2*dv1)*D,B=(e2*du1-e1*du2)*D;n=norm(n-T*du-B*dv);if(dot(n,ng)<.05f)n=norm(n+ng*(.06f-dot(n,ng)));};
  switch(mat){
  case GROUND:{float fx=(p.x-GT.x0)*GT.ppm,fy=(p.y-GT.y0)*GT.ppm;if(fx<0||fy<0||fx>=GT.w||fy>=GT.h)c=V3(.16f,.15f,.07f);else c=texl(GT,fx,fy);}break;
  case TEX:case FLAGM:{float fx=U*AT.w,fy=V*AT.h;c=texl(AT,fx,fy);if(mat==FLAGM)s.trans=.35f;else s.F0=.02f;}break;
  case PLASTER:case SMOOTHPL:if(det){float ou=U+sd*137.f,ov=V;float f1=fbm(ou*.22f,ov*.22f,3,is)-.5f;
      float st1=vn2(ou*2.3f,ov*.10f,is+3),st2=vn2(ou*6.1f,ov*.22f,is+5);float st=sst(.42f,.85f,st1*.55f+st2*.45f);
      float sp=vn2(ou*13,ov*13,9)-.5f;c=c*(1+.34f*pr*f1+.10f*sp*(.4f+pr));
      c=mix(c,c*V3(.50f,.46f,.40f),st*pr*.75f);
      float gr=expf(-max(ov,0.f)/.55f)*(.35f+.65f*vn2(ou*1.4f,ov*2,4));c=mix(c,V3(.15f,.12f,.09f),gr*(.25f+.5f*pr));
      if(pr>.55f&&mat==PLASTER){float q=fbm(ou*.6f+3,ov*.6f+9,4,is+11);float th=.755f-.13f*(pr-.55f);float m=sst(th,th+.025f,q);
        if(m>0){V3 b=mix(c*.72f,V3(.33f,.30f,.26f),.6f);if(pr>.8f){float rv=ov/.10f;float iv=floorf(rv);float ru=ou/.22f+.5f*((int)iv&1);float iu=floorf(ru);float mm=(rv-iv<.16f||ru-iu<.07f)?1.f:0.f;b=mix(V3(.36f,.13f,.06f)*(.75f+.5f*h01((int)iu,(int)iv,is)),V3(.36f,.33f,.29f),mm);}c=mix(c,b,m);}}
    }else c*=.92f;break;
  case BRICK:if(det){float rv=V/.20f+sd*7;float iv=floorf(rv),fv=rv-iv;float ru=U/.30f+.5f*((int)iv&1)+sd*31;float iu=floorf(ru),fu=ru-iu;float hh=h01((int)iu,(int)iv,is);
      V3 b=c*(.70f+.55f*hh);if(hh>.93f)b=b*V3(1.2f,1.05f,.9f);b*=(.90f+.18f*(((int)(fv*5))&1));
      float jn=.055f+.05f*vn2(U*5,V*5,3);float m=(fv<jn*1.7f||fu<jn)?1.f:0.f;float sm=sst(.62f,.8f,fbm(U*1.6f,V*1.6f,3,is+2));m=max(m,sm*.55f);
      c=mix(b,V3(.42f,.39f,.35f)*(.8f+.4f*hh),m);}
    else c*=.85f;break;
  case BRIQ:if(det){float rv=V/.20f;float iv=floorf(rv),fv=rv-iv;float ru=U/.40f+.5f*((int)iv&1)+sd*31;float iu=floorf(ru),fu=ru-iu;float hh=h01((int)iu,(int)iv,is);
      V3 b=c*(.80f+.36f*hh)*(.9f+.2f*vn2(U*22,V*22,1));float m=(fv<.10f||fu<.05f)?1.f:0.f;c=mix(b,c*.62f,m);
      float gr=expf(-max(V,0.f)/.35f);c=mix(c,V3(.14f,.11f,.08f),gr*.45f);}break;
  case TILE:{const float W=.25f,L=.38f;if(det){float uu=U+sd*50,vv=V+.05f*(vn2(U*.8f,V*.4f,is)-.5f)*pr*2;float ru=uu/W,rv=vv/L;float iu=floorf(ru),iv=floorf(rv),fu=ru-iu,fv=rv-iv;float hh=h01((int)iu,(int)iv,is);
      float mo=fbm(U*.45f+sd*90,V*.45f,4,is+7);
      c=c*(.72f+.56f*hh);if(hh>.965f)c=c*V3(1.35f,1.25f,1.1f);if(hh<.03f)c*=.55f;
      c=mix(c,V3(.085f,.065f,.045f),sst(.45f,.80f,mo)*.70f*pr);
      float li=vn2(U*3.1f+sd*20,V*3.1f,is+1);c=mix(c,V3(.25f,.24f,.13f),sst(.72f,.92f,li)*.6f*pr);
      float gu=fu<.5f?fu:1-fu;c*=.40f+.60f*sst(.0f,.20f,gu);c*=.50f+.50f*sst(1.0f,.84f,fv);
      bump(-cosf(6.2831853f*fu)*-.55f,-.10f);}
    else c*=.66f;}break;
  case CONC:if(det){float ou=U+sd*137,ov=V;float f=fbm(ou*.5f,ov*.5f,4,is)-.5f;float st=sst(.5f,.85f,vn2(ou*2.6f,ov*.12f,is+3));c=c*(1+.5f*f*(.5f+pr))*(1+.12f*(vn2(ou*16,ov*16,2)-.5f));c=mix(c,c*.45f,st*pr*.7f);
      float bl=fractf(ov/.5f);if(bl<.04f)c*=.88f;}break;
  case GLASS:{ // pr: curtain amount ; U,V metres in the window
      V3 dk(.020f,.026f,.030f);if(det){if(pr>.02f){float fold=.80f+.20f*sinf(U*34.f+4*vn2(U*3,V*.7f,is));V3 cu=c*fold*(.55f+.45f*vn2(U*1.3f+sd*9,V*.6f,is));float cov=pr;
          if(((is>>3)&3)==1){float wv=.5f+.5f*sinf(sd*40);cov*=(fractf(U*.7f+sd)<wv)?1.f:.12f;}c=mix(dk,cu,cov);}else c=dk;}else c=mix(dk,c,pr*.6f);
      s.F0=.09f;}break;
  case PAINT:s.F0=.055f;s.rough=.02f;if(det){float dust=.5f*vn2(p.x*2.2f+sd*50,p.y*2.2f,is);c=mix(c,V3(.24f,.21f,.17f),pr*(.12f+.35f*dust)*(n.z>.3f?1.f:.55f));}break;
  case METAL:s.F0=.22f;s.rough=.18f;break;
  case LEAF:{float r=h01(id,7,3);float r2=h01(id>>6,11,5);c=c*(.74f+.50f*r)*(.88f+.24f*r2);c.x*=(.92f+.24f*r2);s.trans=.34f;V3 rn(t[0],t[1],t[2]);if(dot(rn,rn)>.1f){V3 v0=n;if(dot(v0,rn)<0)v0=-v0;n=norm(rn+v0*.55f);if(dot(ng,rn)<0)ng=-ng;}}break;
  case GRASS:{float r=h01(id,7,3);c=c*(.62f+.72f*r);s.trans=.35f;}break;
  case STRAW:{float r=h01(id,7,3);c=c*(.66f+.62f*r);s.trans=.30f;}break;
  case WOOD:if(det){float pw=pr>.01f?pr:.16f;float ru=U/pw+sd*40;float iu=floorf(ru),fu=ru-iu;float hh=h01((int)iu,3,is);float g=vn2(U*30,V*1.3f+hh*30,is+1);c=c*(.66f+.55f*hh)*(.80f+.36f*g);if(fu<.09f)c*=.40f;}else c*=.85f;break;
  case CORR:{float pw=.22f;if(det){float ph=U/pw*6.2831853f;bump(-cosf(ph)*.75f,0);c*=(.82f+.18f*sinf(ph));
      float ru=fbm(U*1.1f+sd*70,V*.35f,4,is);float m=sst(.60f-.25f*pr,.78f-.25f*pr,ru)*min(1.f,pr*1.6f);c=mix(c,V3(.23f,.085f,.035f)*(.7f+.6f*vn2(U*7,V*3,5)),m);
      float jv=fractf(V/2.1f+.13f);if(jv<.02f)c*=.55f;}s.F0=.03f;s.rough=.25f;}break;
  case STONE:if(det){float rv=V/.36f+sd*3;float iv=floorf(rv),fv=rv-iv;float of=h01(3,(int)iv,is);float ru=U/.72f+of;float iu=floorf(ru),fu=ru-iu;float hh=h01((int)iu,(int)iv,is);
      c=c*(.84f+.30f*hh)*(.90f+.20f*fbm(U*3,V*3,3,is));if(fv<.055f||fu<.03f)c*=.58f;float gr=expf(-max(V,0.f)/.5f);c=mix(c,c*.5f,gr*.5f);
      float st=sst(.55f,.9f,vn2(U*2.6f+sd*9,V*.14f,is+3));c=mix(c,c*.55f,st*pr);}break;
  case RUBBLE:if(det){float sc=1/.42f;float x=U*sc+sd*60,y=V*sc*1.35f;int ix=(int)floorf(x),iy=(int)floorf(y);float f1=9,f2=9;int bx=0,by=0;
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){float qx=ix+i+h01(ix+i,iy+j,is+1)*.9f-x,qy=iy+j+h01(ix+i,iy+j,is+2)*.9f-y;float dd=qx*qx+qy*qy;if(dd<f1){f2=f1;f1=dd;bx=ix+i;by=iy+j;}else if(dd<f2)f2=dd;}
      float e=sqrtf(f2)-sqrtf(f1);float hh=h01(bx,by,is+5),h2=h01(bx,by,is+6);V3 q=c*(.58f+.80f*hh);q=q*V3(1+.16f*(h2-.5f),1,1-.22f*(h2-.5f));q*=(.85f+.3f*vn2(U*12,V*12,3));c=mix(c*.42f,q,sst(.03f,.14f,e));
      float gr=expf(-max(V,0.f)/.4f);c=mix(c,c*.5f,gr*.5f);}break;
  case WATER:{float a1=vn2(p.x*1.3f+p.y*.7f,p.y*2.2f-p.x*.4f,1),a2=vn2(p.x*3.9f,p.y*4.7f,2);n=norm(V3((a1-.5f)*.30f+(a2-.5f)*.22f,(a2-.5f)*.30f-(a1-.5f)*.18f,1));s.F0=.06f;float k=fbm(p.x*.35f,p.y*.35f,3,5);c=mix(V3(.050f,.075f,.060f),V3(.115f,.135f,.085f),k);}break;
  case FABRIC:{if(pr>.01f){int k=(int)floorf(U/pr+100.f);if(k&1)c=V3(.80f,.79f,.75f);}if(det)c=c*(.86f+.28f*fbm(U*1.3f+sd*9,V*1.3f,3,is));s.trans=.30f;}break;
  case LEAD:if(det){float ru=U,rv=V;float iu=floorf(ru),iv=floorf(rv),fu=ru-iu,fv=rv-iv;float hh=h01((int)iu,(int)iv,is);c=c*(.84f+.30f*hh)*(.86f+.28f*vn2(U*4,V*9,is));if(fu<.10f)c*=.62f;else if(fu<.20f)c*=1.22f;if(fv<.07f)c*=.70f;}s.F0=.05f;s.rough=.25f;break;
  case SOLAR:{float fu=fractf(U/.11f);c=(fu<.12f)?V3(.055f,.065f,.085f):V3(.012f,.018f,.045f);s.F0=.10f;}break;
  case BARK:if(det)c=c*(.60f+.75f*vn2(U*9,V*2.2f,is));break;
  case HEAP:{float sc=pr>.01f?1/pr:9.f;float x=U*sc+sd*40,y=V*sc;int ix=(int)floorf(x),iy=(int)floorf(y);float f1=9;int bx=0,by=0;for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){float qx=ix+i+.25f+h01(ix+i,iy+j,1)*.5f-x,qy=iy+j+.25f+h01(ix+i,iy+j,2)*.5f-y;float dd=qx*qx+qy*qy;if(dd<f1){f1=dd;bx=ix+i;by=iy+j;}}
      float hh=h01(bx,by,is+9);c=c*(.70f+.60f*hh)*(1.15f-1.05f*min(1.f,f1*1.7f));}break;
  default:break;}
  s.alb=V3(min(max(c.x,0.f),.93f),min(max(c.y,0.f),.93f),min(max(c.z,0.f),.93f));s.n=n;s.ng=ng;
}

// ---------- lights ----------
static V3 SUN,SUNE(3.95f,3.38f,2.58f);
static inline V3 sky(const V3&d,bool spec){
  float z=max(d.z,0.f);V3 c=mix(V3(.84f,.86f,.86f),V3(.29f,.44f,.72f),powf(z,.55f));
  if(d.z<0)c=V3(.24f,.22f,.16f);
  float ca=max(dot(d,SUN),0.f);c+=V3(1.f,.86f,.62f)*(.30f*ca*ca*ca*ca);
  if(spec)c+=V3(1.f,.93f,.80f)*(38.f*powf(ca,700.f));
  return c;}

static int W_,H_;
struct Px{float D[3],I[3],A[3],N[3],z,nd,cov,gl;};
static vector<Px> FB;static u32 LIT=96;

int main(int ac,char**av){
  if(ac<11){printf("render scene ground atlas out W H cx cy ppm spp [s0] [denoise]\n");return 1;}
  auto t0=chrono::steady_clock::now();auto el=[&]{return chrono::duration<double>(chrono::steady_clock::now()-t0).count();};
  for(int i=0;i<256;i++){float x=i/255.f;S2L[i]=x<=.04045f?x/12.92f:powf((x+.055f)/1.055f,2.4f);}
  {FILE*f=fopen(av[1],"rb");if(!f)return 2;size_t r=fread(&NT,4,1,f);r+=fread(&NN,4,1,f);P.resize((size_t)NT*9);UV.resize((size_t)NT*6);COL.resize((size_t)NT*4);SEED.resize(NT);PAR.resize(NT);NI.resize(NT);NR.resize((size_t)NN*9+1);
   r+=fread(P.data(),4,P.size(),f);r+=fread(UV.data(),4,UV.size(),f);r+=fread(COL.data(),1,COL.size(),f);r+=fread(SEED.data(),4,NT,f);r+=fread(PAR.data(),4,NT,f);r+=fread(NI.data(),4,NT,f);r+=fread(NR.data(),4,(size_t)NN*9,f);fclose(f);}
  {FILE*f=fopen(av[2],"rb");if(f){size_t r=fread(&GT.w,4,1,f);r+=fread(&GT.h,4,1,f);r+=fread(&GT.x0,4,1,f);r+=fread(&GT.y0,4,1,f);r+=fread(&GT.ppm,4,1,f);GT.d.resize((size_t)GT.w*GT.h*3);r+=fread(GT.d.data(),1,GT.d.size(),f);fclose(f);}}
  {FILE*f=fopen(av[3],"rb");if(f){size_t r=fread(&AT.w,4,1,f);r+=fread(&AT.h,4,1,f);AT.d.resize((size_t)AT.w*AT.h*3);r+=fread(AT.d.data(),1,AT.d.size(),f);fclose(f);}else{AT.w=AT.h=1;AT.d.assign(3,200);}}
  W_=atoi(av[5]);H_=atoi(av[6]);float cx=atof(av[7]),cy=atof(av[8]),ppm=atof(av[9]);int spp=atoi(av[10]);int s0=ac>11?atoi(av[11]):0;int dn=ac>12?atoi(av[12]):1;
  CB.resize((size_t)NT*6);ord.resize(NT);for(int i=0;i<NT;i++){ord[i]=i;const float*v=&P[(size_t)i*9];float*b=&CB[(size_t)i*6];for(int k=0;k<3;k++){b[k]=min(v[k],min(v[3+k],v[6+k]));b[k+3]=max(v[k],max(v[3+k],v[6+k]));}}
  bn.resize((size_t)NT*2+8);bnc=1;build(0,0,NT,0);N8.reserve(NT/5+16);PK.reserve(NT/4+16);collapse(0);vector<BN>().swap(bn);vector<float>().swap(CB);
  fprintf(stderr,"tris %d nodes %zu packs %zu build %.1fs\n",NT,N8.size(),PK.size(),el());
  const float EL=42.f*M_PI/180;{float th=26.f*M_PI/180;V3 h((-cosf(th)+sinf(th))*.70710678f,(cosf(th)+sinf(th))*.70710678f,0);SUN=norm(V3(h.x*cosf(EL),h.y*cosf(EL),sinf(EL)));}
  V3 sT=norm(cross(SUN,V3(0,0,1))),sB=cross(SUN,sT);
  const float R2=.70710678f;V3 R(R2,-R2,0),UPV(-.5f*R2,-.5f*R2,.8660254f),D(-.8660254f*R2,-.8660254f*R2,-.5f);
  V3 C0(cx,cy,0);
  FB.assign((size_t)W_*H_,Px());for(auto&p:FB)memset(&p,0,sizeof p);
  const int TS=32;int tx=(W_+TS-1)/TS,ty=(H_+TS-1)/TS;atomic<int> nt(0);atomic<long long> rays(0);
  // additive-recurrence constants
  static const float AL[8]={.8566748838f,.7338918566f,.6287067210f,.5385972572f,.4614018732f,.3952706550f,.3386193910f,.2900871310f};
  auto work=[&](int){long long rc=0;for(;;){int t=nt.fetch_add(1);if(t>=tx*ty)break;int x0=(t%tx)*TS,y0=(t/tx)*TS;
    for(int y=y0;y<min(y0+TS,H_);y++)for(int x=x0;x<min(x0+TS,W_);x++){Px&px=FB[(size_t)y*W_+x];RNG g;g.seed(((uint64_t)y<<32)^((uint64_t)x<<8)^((uint64_t)s0*7919));
      float of[8];for(int k=0;k<8;k++)of[k]=(hsh(x,y,k*131+7)>>8)*(1.f/16777216.f);
      for(int s=0;s<spp;s++){float q[8];for(int k=0;k<8;k++)q[k]=fractf(of[k]+(s+s0)*AL[k]);
        // tent filter-ish pixel jitter
        float jx=q[0],jy=q[1];jx=jx<.5f?sqrtf(2*jx)-1:1-sqrtf(2-2*jx);jy=jy<.5f?sqrtf(2*jy)-1:1-sqrtf(2-2*jy);
        float sx=(x+.5f+jx*.72f-W_*.5f)/ppm,sy=-(y+.5f+jy*.72f-H_*.5f)/ppm;
        RayP r0;r0.o=C0+R*sx+UPV*sy-D*260.f;r0.d=D;
        // primary=true: splits mirror part at the first hit, stores surface buffers; otherwise everything goes to D
        auto run=[&](auto&&self,RayP r,V3 T,bool primary)->void{
          bool ind=false,spec=!primary,first=primary;
          auto addD=[&](V3 c){if(!primary){float mx=max(T.x*c.x,max(T.y*c.y,T.z*c.z));if(mx>1.6f)c*=1.6f/mx;}px.D[0]+=T.x*c.x;px.D[1]+=T.y*c.y;px.D[2]+=T.z*c.z;};
          auto addI=[&](V3 c){px.I[0]+=T.x*c.x;px.I[1]+=T.y*c.y;px.I[2]+=T.z*c.z;};
          for(int b=primary?0:1;b<6;b++){Hit h;h.t=1e9f;h.id=-1;rc++;
            if(!isect<false>(r,h)){if(first)return;V3 c=sky(r.d,spec);if(ind)addI(c);else addD(c);return;}
            if(first&&COL[(size_t)h.id*4+3]==GROUND)return;
            if(first){px.cov+=1;if(COL[(size_t)h.id*4+3]==GLASS&&PAR[h.id]>=0){u32 k=hsh((u32)(SEED[h.id]*65535.f),(u32)(h.id>>1),91);const float*q=&P[(size_t)h.id*9];float zz=min(q[2],min(q[5],q[8]));(void)zz;if((k&255)<LIT)px.gl+=1;}}
            V3 p=r.o+r.d*h.t;Surf sf;shade(h,p,r.d,first||spec,sf);
            if(first){px.N[0]+=sf.n.x;px.N[1]+=sf.n.y;px.N[2]+=sf.n.z;px.z+=h.t;}
            if(sf.F0>0){float ct=max(-dot(r.d,sf.n),0.f);float k=1-ct;float F=sf.F0+(1-sf.F0)*k*k*k*k*k;
              auto refl=[&](float u,float v,float w){V3 rd=r.d-sf.n*(2*dot(r.d,sf.n));if(sf.rough>0)rd=rd+V3(u-.5f,v-.5f,w-.5f)*(sf.rough*2);if(dot(rd,sf.ng)<0)rd=rd-sf.ng*(1.02f*dot(rd,sf.ng));RayP q2;q2.o=p+sf.ng*.002f;q2.d=norm(rd);return q2;};
              if(first){self(self,refl(g.f(),g.f(),g.f()),T*F,false);T*=(1-F);}
              else{float pF=min(F,.5f);if(g.f()<pF){T*=F/pF;r=refl(g.f(),g.f(),g.f());spec=true;continue;}T*=(1-F)/(1-pF);}}
            V3 Al=sf.alb;
            if(first){px.A[0]+=Al.x*T.x;px.A[1]+=Al.y*T.y;px.A[2]+=Al.z*T.z;px.nd+=1;}
            float u1=first?q[2]:g.f(),u2=first?q[3]:g.f();float rr=sqrtf(u1)*.0125f,ph=6.2831853f*u2;V3 sd=norm(SUN+sT*(rr*cosf(ph))+sB*(rr*sinf(ph)));
            float nl=dot(sf.n,sd),gl=dot(sf.ng,sd);float f=0;V3 so;
            if(nl>0&&gl>0){f=nl*(1-sf.trans);so=p+sf.ng*.002f;}else if(sf.trans>0&&gl<0){f=max(-nl,.0f)*sf.trans;so=p-sf.ng*.002f;}
            if(f>0){RayP sr;sr.o=so;sr.d=sd;Hit sh;sh.t=1e9f;sh.id=-1;rc++;if(!isect<true>(sr,sh)){V3 c=Al*SUNE*(f*.31830989f);if(ind)addI(c);else addD(c);}}
            if(first){T=V3(1,1,1);ind=true;}else T*=Al;
            if(b>=2){float pr=min(.95f,max(T.x,max(T.y,T.z)));if(g.f()>pr)return;T*=1/pr;}
            float a1=first?q[4]:g.f(),a2=first?q[5]:g.f();float r1=sqrtf(a1),p2=6.2831853f*a2;V3 nn=sf.n;bool tr=sf.trans>0&&(first?q[7]:g.f())<sf.trans;if(tr)nn=-nn;
            V3 tt=norm(fabsf(nn.x)>.6f?cross(nn,V3(0,1,0)):cross(nn,V3(1,0,0))),bb=cross(nn,tt);V3 dd=norm(tt*(r1*cosf(p2))+bb*(r1*sinf(p2))+nn*sqrtf(max(0.f,1-a1)));
            float gs=dot(dd,sf.ng);if(!tr&&gs<=0)dd=norm(dd-sf.ng*(1.02f*gs)),gs=1e-4f;
            r.o=p+sf.ng*(gs>0?.002f:-.002f);r.d=dd;spec=false;first=false;}
        };
        run(run,r0,V3(1,1,1),true);
      }}
    if(t%200==0){fprintf(stderr,"\r%d/%d %.0fs",t,tx*ty,el());}}rays+=rc;};
  double tr=el();thread t1(work,0);work(1);t1.join();fprintf(stderr,"\nrender %.1fs  %.2f Mrays/s\n",el()-tr,rays/1e6/(el()-tr));
  size_t N=(size_t)W_*H_;float is=1.f/spp;
  vector<float> I(N*3),J(N*3);vector<float> nn(N*3);vector<float> zz(N);
  for(size_t i=0;i<N;i++){Px&p=FB[i];float k=p.nd>0?1/p.nd:0;for(int c=0;c<3;c++){I[i*3+c]=p.I[c]*k;nn[i*3+c]=p.N[c]*is;p.D[c]*=is;p.A[c]*=is;}zz[i]=p.z*is;}
  if(dn){for(int it=0;it<dn;it++){int st=1<<it;atomic<int> row(0);auto fw=[&](){static const float K[3]={.375f,.25f,.0625f};for(;;){int y=row.fetch_add(8);if(y>=H_)break;for(int yy=y;yy<min(y+8,H_);yy++)for(int x=0;x<W_;x++){size_t i=(size_t)yy*W_+x;float sw=0,s[3]={0,0,0};const float*n0=&nn[i*3];float z0=zz[i];float l0=n0[0]*n0[0]+n0[1]*n0[1]+n0[2]*n0[2];
          for(int dy=-2;dy<=2;dy++){int Y=yy+dy*st;if(Y<0||Y>=H_)continue;for(int dx=-2;dx<=2;dx++){int X=x+dx*st;if(X<0||X>=W_)continue;size_t j=(size_t)Y*W_+X;const float*n1=&nn[j*3];float a=n0[0]-n1[0],b=n0[1]-n1[1],c=n0[2]-n1[2];float dn2=a*a+b*b+c*c;
              // plane distance: move along screen, expected depth change from normal
              float ndv=n0[0]*D.x+n0[1]*D.y+n0[2]*D.z;V3 dp=R*(dx*st/ppm)+UPV*(-dy*st/ppm);float ez=fabsf(ndv)>.05f?-(n0[0]*dp.x+n0[1]*dp.y+n0[2]*dp.z)/ndv:0;float dz=(zz[j]-z0-ez);
              float w=K[abs(dx)]*K[abs(dy)]*expf(-dn2*28.f-dz*dz*9.f);sw+=w;s[0]+=w*I[j*3];s[1]+=w*I[j*3+1];s[2]+=w*I[j*3+2];}}
          (void)l0;for(int c=0;c<3;c++)J[i*3+c]=sw>0?s[c]/sw:I[i*3+c];}}};thread a(fw);fw();a.join();I.swap(J);}}
  vector<float> O(N*3);for(size_t i=0;i<N;i++)for(int c=0;c<3;c++)O[i*3+c]=FB[i].D[c]+FB[i].A[c]*I[i*3+c];

  FILE*f=fopen(av[4],"wb");fwrite(&W_,4,1,f);fwrite(&H_,4,1,f);fwrite(O.data(),4,N*3,f);
  {vector<float> c(N),g(N);for(size_t i=0;i<N;i++){c[i]=FB[i].cov*is;g[i]=FB[i].gl*is;}fwrite(c.data(),4,N,f);fwrite(g.data(),4,N,f);}
  if(ac>18){ // shadow: W H cx cy ppm spp , share of light that no longer reaches the ground
    int SW=atoi(av[13]),SH=atoi(av[14]);float sx0=atof(av[15]),sy0=atof(av[16]),sp=atof(av[17]);int sn=atoi(av[18]);vector<float> S((size_t)SW*SH);atomic<int> row(0);
    // open-ground light: sun and sky
    V3 sunE=SUNE*(SUN.z*.31830989f);RNG gg;gg.seed(5);V3 skyE(0,0,0);for(int i=0;i<4096;i++){float a=sqrtf(gg.f()),b=6.2831853f*gg.f();V3 d(a*cosf(b),a*sinf(b),sqrtf(max(0.f,1-a*a)));skyE+=sky(d,false)*(1.f/4096);}
    float ls=dot(sunE,V3(.21f,.71f,.08f)),lk=dot(skyE,V3(.21f,.71f,.08f));fprintf(stderr,"sun %.3f sky %.3f\n",ls,lk);
    auto sw=[&]{for(;;){int y=row.fetch_add(4);if(y>=SH)break;for(int yy=y;yy<min(y+4,SH);yy++)for(int x=0;x<SW;x++){float u=(x+.5f-SW*.5f)/sp,v=(yy+.5f-SH*.5f)/sp;
        // screen -> ground: u=(X-Y)/sqrt2, v=(X+Y)/(2 sqrt2)
        float a=u*1.41421356f,b=v*2.82842712f;V3 p(sx0+(a+b)*.5f,sy0+(b-a)*.5f,.004f);RNG g;g.seed(((uint64_t)yy<<32)^((uint64_t)x<<8)^77);float of[4];for(int k=0;k<4;k++)of[k]=g.f();float vs=0,vk=0;
        for(int s=0;s<sn;s++){float q[4];for(int k=0;k<4;k++)q[k]=fractf(of[k]+s*AL[k]);float jr=.5f/sp;V3 p2=p+V3((g.f()-.5f)*jr*2,(g.f()-.5f)*jr*2,0);
          float rr=sqrtf(q[0])*.0125f,ph=6.2831853f*q[1];RayP r;r.o=p2;r.d=norm(SUN+sT*(rr*cosf(ph))+sB*(rr*sinf(ph)));Hit h;h.t=1e9f;h.id=-1;
          bool tr=false;if(isect<true>(r,h)){Hit h2;h2.t=1e9f;h2.id=-1;tr=true;}
          if(!tr)vs+=1;
          float a1=sqrtf(q[2]),b1=6.2831853f*q[3];r.d=V3(a1*cosf(b1),a1*sinf(b1),sqrtf(max(0.f,1-a1*a1)));h.t=1e9f;h.id=-1;if(!isect<true>(r,h))vk+=1;else vk+=.28f;}
        S[(size_t)yy*SW+x]=1-(ls*vs/sn+lk*vk/sn)/(ls+lk);}}};thread q(sw);sw();q.join();fwrite(&SW,4,1,f);fwrite(&SH,4,1,f);fwrite(S.data(),4,S.size(),f);}
  fclose(f);
  fprintf(stderr,"total %.1fs\n",el());return 0;}
