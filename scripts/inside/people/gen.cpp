// Turns the shapes of head.h and body.h into skinned meshes: ./gen out.bin
#include "body.h"
#include <map>
#include <memory>
struct Vtx{V p,n;Skin k;int m;F u,v,ao;};
struct Mesh{std::vector<Vtx> v;std::vector<uint32_t> i;};
struct Part{Sdf f;V lo,hi;F cell;std::function<int(V)> mat;std::function<Skin(V)> skin;std::function<void(V,F&,F&)> uv;std::function<F(int,F)> warp;bool cull=true;};
// Naive surface nets on a (possibly uneven) grid, then pulled onto the exact surface.
Mesh net(const Part&P){
 std::vector<F> ax[3];const F lo[3]={P.lo.x,P.lo.y,P.lo.z},hi[3]={P.hi.x,P.hi.y,P.hi.z};
 for(int a=0;a<3;a++){F t=lo[a];while(t<hi[a]+P.cell){ax[a].push_back(t);t+=P.cell*(P.warp?P.warp(a,t):1.f);}}
 int X=ax[0].size(),Y=ax[1].size(),Z=ax[2].size();auto id=[&](int x,int y,int z){return (size_t)z*X*Y+(size_t)y*X+x;};
 std::vector<F> d((size_t)X*Y*Z,1.f);const int B=6;int bz=(Z+B-1)/B;
 par(bz,[&](int k){for(int y=0;y<Y;y+=B)for(int x=0;x<X;x+=B){int z=k*B;int x1=std::min(X-1,x+B),y1=std::min(Y-1,y+B),z1=std::min(Z-1,z+B);V c((ax[0][x]+ax[0][x1])/2,(ax[1][y]+ax[1][y1])/2,(ax[2][z]+ax[2][z1])/2);V h(ax[0][x1]-c.x,ax[1][y1]-c.y,ax[2][z1]-c.z);
   F q=P.f(c);if(std::fabs(q)>len(h)*1.9f+.01f){for(int zz=z;zz<std::min(Z,z+B);zz++)for(int yy=y;yy<std::min(Y,y+B);yy++)for(int xx=x;xx<std::min(X,x+B);xx++)d[id(xx,yy,zz)]=q;continue;}
   for(int zz=z;zz<std::min(Z,z+B);zz++)for(int yy=y;yy<std::min(Y,y+B);yy++)for(int xx=x;xx<std::min(X,x+B);xx++)d[id(xx,yy,zz)]=P.f({ax[0][xx],ax[1][yy],ax[2][zz]});}});
 Mesh M;std::vector<int> vi((size_t)X*Y*Z,-1);
 for(int z=0;z+1<Z;z++)for(int y=0;y+1<Y;y++)for(int x=0;x+1<X;x++){F c[8];int s=0;for(int i=0;i<8;i++){c[i]=d[id(x+(i&1),y+(i>>1&1),z+(i>>2))];s|=(c[i]<0)<<i;}if(s==0||s==255)continue;
  V a(0,0,0);int n=0;for(int i=0;i<8;i++)for(int b=0;b<3;b++){int j=i^(1<<b);if(j<i||((s>>i&1)==(s>>j&1)))continue;F t=c[i]/(c[i]-c[j]);V p(i&1,i>>1&1,i>>2),q(j&1,j>>1&1,j>>2);a=a+mix(p,q,t);n++;}
  a=a*(1.f/n);Vtx v;v.p={mix(ax[0][x],ax[0][x+1],a.x),mix(ax[1][y],ax[1][y+1],a.y),mix(ax[2][z],ax[2][z+1],a.z)};vi[id(x,y,z)]=M.v.size();M.v.push_back(v);}
 auto quad=[&](int a,int b,int c,int e,bool f){if(a<0||b<0||c<0||e<0)return;V&A=M.v[a].p,&C=M.v[c].p,&Bb=M.v[b].p,&E=M.v[e].p;bool alt=len(A-C)>len(Bb-E);int t[6]={a,b,c,a,c,e},u[6]={a,b,e,b,c,e};int*q=alt?u:t;for(int i=0;i<6;i+=3){M.i.push_back(q[i]);M.i.push_back(q[i+(f?2:1)]);M.i.push_back(q[i+(f?1:2)]);}};
 for(int z=1;z+1<Z;z++)for(int y=1;y+1<Y;y++)for(int x=1;x+1<X;x++){F o=d[id(x,y,z)];
  if((o<0)!=(d[id(x+1,y,z)]<0))quad(vi[id(x,y-1,z-1)],vi[id(x,y,z-1)],vi[id(x,y,z)],vi[id(x,y-1,z)],o>=0);
  if((o<0)!=(d[id(x,y+1,z)]<0))quad(vi[id(x-1,y,z-1)],vi[id(x,y,z-1)],vi[id(x,y,z)],vi[id(x-1,y,z)],o<0);
  if((o<0)!=(d[id(x,y,z+1)]<0))quad(vi[id(x-1,y-1,z)],vi[id(x,y-1,z)],vi[id(x,y,z)],vi[id(x-1,y,z)],o>=0);}
 par(M.v.size(),[&](int i){Vtx&v=M.v[i];F e=P.cell*.22f;for(int k=0;k<3;k++){F q=P.f(v.p);V g=grad(P.f,v.p,e);v.p=v.p-g*cl(q,-P.cell*.5f,P.cell*.5f)*.8f;}v.n=grad(P.f,v.p,e);v.m=P.mat(v.p);v.k=P.skin(v.p);v.u=v.v=0;if(P.uv)P.uv(v.p,v.u,v.v);});
 return M;}
void add(Mesh&A,const Mesh&B){uint32_t o=A.v.size();A.v.insert(A.v.end(),B.v.begin(),B.v.end());for(auto i:B.i)A.i.push_back(i+o);}
/** Drops what lies well under other clothes, and darkens where things are close together. */
void finish(Mesh&M,const std::vector<Sdf>&all,F hide=.011f){std::vector<uint8_t> in(M.v.size());
 par(M.v.size(),[&](int i){Vtx&v=M.v[i];F m=1;for(auto&f:all)m=std::min(m,f(v.p));in[i]=m<-hide;F ao=1;for(int k=1;k<=5;k++){F s=.006f*k*k*.7f;V q=v.p+v.n*s;F e=1;for(auto&f:all)e=std::min(e,f(q));ao-=std::max(0.f,s-e)/s*.17f;}v.ao=cl(ao,.12f,1);});
 std::vector<uint32_t> I;for(size_t t=0;t<M.i.size();t+=3)if(!(in[M.i[t]]&&in[M.i[t+1]]&&in[M.i[t+2]]))for(int k=0;k<3;k++)I.push_back(M.i[t+k]);
 std::vector<int> r(M.v.size(),-1);std::vector<Vtx> W;for(auto&i:I){if(r[i]<0){r[i]=W.size();W.push_back(M.v[i]);}i=r[i];}M.v=W;M.i=I;}
#include "simplify.h"
struct Out{std::string js;std::vector<uint8_t> bin;int n=0;
 /** Full detail for close by, and a light version for further off and for shadows. */
 void write(const std::string&name,const std::string&type,Mesh&M,size_t t0=0,size_t t1=0,F detail=1){if(!t0){put1(name,type,M);return;}simplify(M,t0,detail);put1(name,type,M);Mesh L=M;simplify(L,t1,.35f);put1(name+".1",type,L);}
 void put1(const std::string&name,const std::string&type,Mesh&M){size_t o=bin.size();
  for(auto&v:M.v){int16_t p[4];p[0]=lrintf(v.p.x*10000);p[1]=lrintf(v.p.y*10000);p[2]=lrintf(v.p.z*10000);uint8_t*b=(uint8_t*)&p[3];b[0]=v.m;b[1]=lrintf(v.ao*255);int8_t n[4]={(int8_t)lrintf(v.n.x*127),(int8_t)lrintf(v.n.y*127),(int8_t)lrintf(v.n.z*127),0};int16_t uv[2]={(int16_t)lrintf(cl(v.u,-3,3)*10000),(int16_t)lrintf(cl(v.v,-3,3)*10000)};
   int best[4]={0,0,0,0};F w[4]={0,0,0,0};for(int b=0;b<NB;b++){F q=v.k.w[b];for(int j=0;j<4;j++)if(q>w[j]){for(int l=3;l>j;l--){w[l]=w[l-1];best[l]=best[l-1];}w[j]=q;best[j]=b;break;}}F s=w[0]+w[1]+w[2]+w[3];if(s<1e-6f){s=1;w[0]=1;}uint8_t bi[4],bw[4];int sum=0;for(int j=0;j<4;j++){bi[j]=best[j];bw[j]=lrintf(w[j]/s*255);sum+=bw[j];}bw[0]+=255-sum;
   auto P=[&](const void*q,int n){const uint8_t*c=(const uint8_t*)q;bin.insert(bin.end(),c,c+n);};P(p,8);P(n,4);P(uv,4);P(bi,4);P(bw,4);}
  size_t io=bin.size();for(auto i:M.i){uint16_t q=i;bin.push_back(q&255);bin.push_back(q>>8);}while(bin.size()&3)bin.push_back(0);
  if(M.v.size()>65535)printf("!! too many vertices in %s\n",name.c_str());
  char s[300];snprintf(s,300,"%s\"%s\":[\"%s\",%zu,%zu,%zu,%zu]",n++?",":"",name.c_str(),type.c_str(),o,M.v.size(),io,M.i.size());js+=s;printf("%-14s %6zu verts %6zu tris\n",name.c_str(),M.v.size(),M.i.size()/3);fflush(stdout);}
};
// ------------------------------------------------------------------ clothes
struct Wear{const Body&B;F te=.013f;std::vector<Part> parts;explicit Wear(const Body&b):B(b){}
 F cell=.0118f;std::vector<Mesh> extra;
 V lo(F z)const{return{-.26f,-.62f,z};}V hi(F z)const{return{.30f,.62f,z};}
 void uvTorso(Part&P){const Body&b=B;P.uv=[&b](V p,F&u,F&v){F s,r,a;b.armC(p,s,r,a);V q=p;q.y=std::fabs(q.y);if(s>.02f&&r<b.armR(s)+.07f&&q.y>b.sy*.9f){u=std::fabs(a)*.055f+1;v=s;}else{u=std::fabs(atan2f(p.y,p.x))*(p.z<b.hip?std::max(.13f,sqrtf(p.x*p.x+p.y*p.y)*.5f+.06f):.13f);v=p.z;}};}
 /** Upper garment: ease over the body, hem height, sleeve end (share of the arm, 0 = none), material */
 void top(F ease,F hem,F sleeve,int mat,F neckline=.0f,F openW=0,F flare=0,F fold=1,F belt=-1,int sleeveMat=-1){Part P;const Body&b=B;F L=(b.ua+b.fa)*sleeve;F zt=b.sz;
  F te=this->te;auto flo=[=,&b](F t,F z){F fl=std::max(0.f,flare)*ss(.35f,-.6f,t)+(flare==0?.012f*ss(.46f,.16f,t):0.f);if(flare>=0&&hem<b.hip+.02f){F a,bb,c;b.sec(std::max(z,b.hip-.12f),a,bb,c);F g=ss(b.hip+.19f*b.hip/.93f,b.hip+.12f*b.hip/.93f,z)*(.019f+te-ease);F leg=(b.hy+b.legR(std::min(z,b.hip-.02f))+te+.012f-bb-ease)*ss(b.hip+.10f,b.hip+.01f,z);fl=std::max(fl,std::max(g,leg));}return fl;};
  P.f=[=,&b](V p){F t=b.torsoT(p.z);F fl=flo(t,p.z);F ang=atan2f(p.y,p.x);
   F fo=fold*(.0052f*crease(p.z,ang*2.2f,3.1f,9)*ss(.95f,.55f,t)+.0038f*sinf(ang*13+3*noise(p*9))*ss(.45f,-.05f,t));
   if(flare>0)fo+=(.010f+flare*.18f)*sinf(ang*11+1.5f*sinf(ang*3))*ss(.2f,-.8f,t);
   F q=std::max(p.z,b.hip-.02f*(flare>0));V pp=p;F tor;if(p.z<b.hip&&flare>0){F a,bb,c;b.sec(q,a,bb,c);a+=ease+fl;bb+=ease+fl;F k=powf(powf(std::fabs(p.x-c)/a,2.35f)+powf(std::fabs(p.y)/bb,2.35f),1/2.35f);tor=(k-1)*std::min(a,bb)*.92f;}else tor=b.torso(pp,ease+fl);
   F d=tor;
   if(belt>0){F z=b.hip+belt;d+=.006f*expf(-powf((p.z-z)/.02f,2));}
   if(L>0){F s,r,a;b.armC(p,s,r,a);F f2=fold*(.0044f*crease(s,a,1.7f,18)*(.45f+.9f*expf(-powf((s-b.ua)/.07f,2))+.9f*ss(L-.11f,L,s))*ss(.02f,.10f,s));
    F wide=ease*1.05f+.006f+(sleeve<.6f?.012f*ss(0,L,s):0);F ar=b.arm(p,wide,ease+(sleeve<.6f?.012f:.007f))+f2;ar=smax(ar,s-L,.014f);d=smin(d,ar,.055f);V q2=p;q2.y=std::fabs(q2.y);F k=b.hip/.93f;F tz=cone(q2,V(-.030f,.050f*k,b.sz-.012f*k),b.J(UAR_L)+V(-.004f,-.012f*k,.006f*k),.046f*k*b.g,.044f*k*b.g)-ease;d=smin(d,tz,.03f);}
   else{F s,r,a;b.armC(p,s,r,a);V q2=p;q2.y=std::fabs(q2.y);F hole=cone(q2,b.J(UAR_L)+V(0,-.02f,-.055f),b.J(UAR_L)+V(0,.12f,.03f),.072f,.085f);d=smax(d,-hole,.020f);}
   d=smax(d,hem-p.z+fold*.003f*sinf(ang*5),.020f);
   {F base=zt+.044f-.30f*(p.x+.02f),v=zt+(neckline<=.05f?.020f:.012f)-neckline+std::max(0.f,std::fabs(p.y)-.012f*(neckline>.05f)-.05f*(neckline<=.05f))*(neckline>.05f?neckline/.062f*1.15f:.9f);F zc=neckline>.02f?mix(base,std::min(base+.05f,v),ss(-.030f,.035f,p.x)):base-neckline;d=smax(d,p.z-zc,.010f);}
   if(openW>0&&p.x>0){F w=openW*(.25f+.75f*std::fabs(p.z-(b.hip+.26f*(zt-b.hip)))/(zt-b.hip)*1.3f)+.006f;d=smax(d,w-std::fabs(p.y),.018f);}
   return d;};
  P.lo=lo(hem-.03f);P.hi=hi(b.nz+.07f);P.cell=cell;P.mat=[=,&b](V p){if(sleeveMat>=0){F s,r,a;b.armC(p,s,r,a);if(s>.045f)return sleeveMat;}return mat;};
  bool lng=hem<b.hip-.18f;P.skin=[=,&b](V p){Skin a=skinTorsoArm(b,p,L>0);if(!lng&&p.z>b.hip-.02f)return a;Skin l=skinLeg(b,p,lng?.055f:.03f);F t=ss(b.hip+.08f,b.hip-.06f,p.z);F s,r,g;b.armC(p,s,r,g);if(s>.10f&&r<b.armR(s)+.05f&&p.z>b.hip-.25f)t=0;Skin o;for(int i=0;i<NB;i++)o.w[i]=mix(a.w[i],l.w[i],t);return o;};uvTorso(P);parts.push_back(P);}
 void trousers(F ease,F end,int mat,F fold=1,F waist=.115f){Part P;const Body&b=B;waist*=b.hip/.93f;P.f=[=,&b](V p){F r,a;V c;b.legC(p,r,a,c);F R=b.legR(std::max(p.z,end))+ease+.010f*ss(b.knee,b.ank,p.z)*(end<b.knee?1.f:0)+(end>b.ank+.1f?.018f*ss(b.hip,end,p.z):0);
    F fo=fold*(.0046f*crease(p.z,a,2.2f+(p.y>0?0:4),12.5f)*(.35f+.9f*expf(-powf((p.z-b.knee)/.09f,2))+1.1f*ss(b.ank+.16f,b.ank+.02f,p.z)));
    F leg=r-R+fo;leg=smax(leg,p.z-(b.hip+.03f),.05f);F pel=b.torso(p,ease+.004f)+fold*.004f*crease(p.z,atan2f(p.y,p.x),1.1f,14)*ss(b.hip+.05f,b.hip-.06f,p.z);pel=smax(pel,(b.hip-.075f)-p.z,.05f);F d=smin(leg,pel,.045f);
    d=smax(d,p.z-(b.hip+waist),.010f);d=smax(d,end-p.z,.014f);return d;};
  P.lo={-.24f,-.30f,end-.03f};P.hi={.30f,.30f,b.hip+waist+.03f};P.cell=cell;P.mat=[=](V){return mat;};P.skin=[&b](V p){return skinLeg(b,p);};P.uv=[&b](V p,F&u,F&v){F r,a;V c;b.legC(p,r,a,c);u=std::fabs(a)*.07f+2;v=p.z;};parts.push_back(P);}
 void shoes(int kind){Part P;const Body&b=B;F s=b.footS(); // 0 shoe, 1 trainer, 2 boot, 3 slipper
  P.f=[=,&b](V p){V q=p;q.y=std::fabs(q.y);q=q-V(-.016f*s,b.hy+.006f,0);q=rotz(q,-.10f);q=q*(1/s);F sole=kind==1?.030f:kind==2?.032f:kind==3?.014f:.022f;
   F w=kind==0?0.f:.003f;V r=q;r.y*=1+.18f*ss(.02f,.15f,q.x);
   F heel=ell(r,{-.020f,0,.050f},{.052f+w,.0370f+w,.050f}),mid=ell(r,{.055f,.002f,.044f},{.085f,.0400f+w,.042f}),toe=ell(r,{.125f,.004f,.030f},{.070f+w,.0440f+w,.030f+(kind==2?.010f:0)+w});
   F d=smin(smin(heel,mid,.03f),toe,.03f);
   if(kind==2)d=smin(d,cone(q,{-.004f,0,.08f},{-.004f,0,.17f},.052f,.053f),.03f);else if(kind!=3)d=smin(d,cone(q,{-.004f,0,.06f},{-.004f,0,.095f},.043f,.041f),.03f);
   else d=smax(d,-ell(q,{-.030f,0,.085f},{.075f,.05f,.055f}),.012f);
   F so=ell(r,{.052f,.002f,sole*.5f},{.152f+w,.0460f+w,.06f});so=smax(so,p.z/s-sole,.004f);d=smax(d,sole*.7f-q.z,.004f);d=smin(d,so,.002f);d=smax(d,.0015f-q.z,.004f);
   if(kind==0||kind==2)d=smax(d,-smax(std::fabs(q.x-.012f)-.012f,q.z-.016f,.002f)*1.f,.003f);
   return d*s;};
  F sole=kind==1?.030f:kind==2?.032f:kind==3?.014f:.022f;P.lo={-.12f*s,-.20f,-.01f};P.hi={.24f*s,.20f,(kind==2?.23f:.15f)*s};P.cell=.0088f*(.75f+.25f*s);P.mat=[=](V p){return p.z/s<sole+.001f?M_SOLE:M_SHOE;};
  P.skin=[&b](V p){Skin k;int o=p.y<0?4:0;F t=ss(.075f*b.footS(),.115f*b.footS(),p.x)*ss(.09f,.05f,p.z),an=ss(b.ank+.02f,b.ank+.07f,p.z);k.w[SHI_L+o]=an;k.w[FOO_L+o]=(1-an)*(1-t);k.w[TOE_L+o]=(1-an)*t;return k;};P.uv=[](V p,F&u,F&v){u=p.x;v=p.z;};parts.push_back(P);}
 void hands(){Part P;const Body&b=B;auto H=std::make_shared<HandF>(b);P.f=[H](V p){return H->f(p);};V c=b.J(HAN_L);P.lo={-.075f,c.y-.05f,c.z-.20f};P.hi={.085f,c.y+.17f,c.z+.06f};P.cell=.0058f*(b.child?.86f:1.f);P.mat=[](V){return M_SKIN;};P.skin=[H](V p){return H->w(p);};
  P.uv=[H](V p,F&u,F&v){V q=H->L(p);u=q.x;v=q.z;};parts.push_back(P);Part Q=P;Q.lo.y=-P.hi.y;Q.hi.y=-P.lo.y;parts.push_back(Q);}
 void bareArms(F from){Part P;const Body&b=B;F L=b.ua+b.fa;P.f=[=,&b](V p){F s,r,a;b.armC(p,s,r,a);F d=b.arm(p,0,0);{V S=b.J(FAR_L);V q=p;q.y=std::fabs(q.y);d=smin(d,sph(q,S+V(-.012f,0,0),.030f*b.g*(1-.25f*b.child)),.02f);}d=smax(d,from-.03f-s,.002f);return smax(d,s-L-.012f,.002f);};P.lo=lo(b.J(HAN_L).z-.05f);P.hi=hi(b.sz+.06f);P.cell=.0125f;P.mat=[](V){return M_SKIN;};P.skin=[&b](V p){return skinTorsoArm(b,p);};uvTorso(P);parts.push_back(P);}
 void bareLegs(F from,int mat=M_SKIN,F ease=0){Part P;const Body&b=B;P.f=[=,&b](V p){F r,a;V c;b.legC(p,r,a,c);F d=r-b.legR(p.z)-ease+.004f*(mat==M_SKIN)*expf(-powf((p.z-b.knee+.03f)/.03f,2));d=smax(d,p.z-from-.03f,.002f);return smax(d,b.ank-.03f-p.z,.002f);};P.lo={-.14f,-.24f,b.ank-.05f};P.hi={.14f,.24f,from+.06f};P.cell=.0125f;P.mat=[=](V){return mat;};P.skin=[&b](V p){return skinLeg(b,p);};P.uv=[](V p,F&u,F&v){u=p.y;v=p.z;};parts.push_back(P);}
 /** The V of skin at the neck, under an open collar. */
 void bust(){Part P;const Body&b=B;P.f=[&b](V p){F d=smax(b.torso(p,-.004f-.045f*ss(b.nz-.045f,b.nz+.035f,p.z)),b.sz-.16f-p.z,.003f);return p.z<b.sz-.03f?smax(d,std::fabs(p.y)-.098f,.003f):d;};P.lo={-.13f,-.15f,b.sz-.18f};P.hi={.17f,.15f,b.nz+.06f};P.cell=.012f;P.mat=[](V){return M_SKIN;};P.skin=[&b](V p){return skinTorsoArm(b,p,false);};P.uv=[](V p,F&u,F&v){u=p.y;v=p.z;};parts.push_back(P);}
 /** A sheet given by a grid of points, with a little thickness and both faces. */
 void sheet(int nu,int nv,std::function<V(F,F)> f,F thick,std::function<Skin(V)> sk,int mat,bool ring=false){Mesh M;int W=nu+1,H=nv+1;std::vector<V> P(W*H),N(W*H);for(int j=0;j<H;j++)for(int i=0;i<W;i++)P[j*W+i]=f(i/(F)nu,j/(F)nv);
  auto at=[&](int i,int j)->V{if(ring)i=(i+nu)%nu;else i=std::max(0,std::min(nu,i));j=std::max(0,std::min(nv,j));return P[j*W+i];};
  for(int j=0;j<H;j++)for(int i=0;i<W;i++)N[j*W+i]=nrm(cross(at(i+1,j)-at(i-1,j),at(i,j+1)-at(i,j-1)));
  for(int side=0;side<2;side++){uint32_t o=M.v.size();for(int k=0;k<W*H;k++){Vtx v;v.n=side?-N[k]:N[k];v.p=P[k]+N[k]*(side?-thick*.5f:thick*.5f);v.m=mat;v.k=sk(v.p);v.u=v.p.y;v.v=v.p.z;v.ao=1;M.v.push_back(v);}
   for(int j=0;j<nv;j++)for(int i=0;i<nu;i++){uint32_t a=o+j*W+i,b=a+1,c=a+W,d=c+1;if(side){for(uint32_t q:{a,d,b,a,c,d})M.i.push_back(q);}else for(uint32_t q:{a,b,d,a,d,c})M.i.push_back(q);}}
  // rim
  std::vector<int> rim;for(int i=0;i<nu;i++)rim.push_back(i);for(int j=0;j<nv;j++)rim.push_back(j*W+nu);for(int i=nu;i>0;i--)rim.push_back(nv*W+i);for(int j=nv;j>0;j--)rim.push_back(j*W);
  if(!ring){int n=rim.size();uint32_t o=M.v.size();for(int k=0;k<n;k++){V p=P[rim[k]],q=P[rim[(k+1)%n]],r=P[rim[(k+n-1)%n]];V out=nrm(cross(q-r,N[rim[k]]));for(int s2=0;s2<2;s2++){Vtx v;v.p=p+N[rim[k]]*(s2?-thick*.5f:thick*.5f);v.n=out;v.m=mat;v.k=sk(v.p);v.u=v.p.y;v.v=v.p.z;v.ao=1;M.v.push_back(v);}}
   for(int k=0;k<n;k++){uint32_t a=o+k*2,b=a+1,c=o+((k+1)%n)*2,d=c+1;for(uint32_t q:{a,b,d,a,d,c})M.i.push_back(q);}}
  extra.push_back(M);}
 void collar(F ease,int mat,F spread=.045f){const Body&b=B;F q=1-.12f*b.fem-.24f*b.child,R=.0605f*q*(b.g>1.05f?1.07f:1.f)+ease,z=b.sz+.012f*q;auto sk=[&b](V p){Skin k;F t=ss(b.nz+.01f,b.nz+.09f,p.z);k.w[CHEST]=1-t*.6f;k.w[NECK]=t*.6f;return k;};
  auto ring=[=,&b](F u,F r,F h){F a=3.14159f+(u*2-1)*(3.14159f-.12f);F A,Bb,c;b.sec(b.sz+.040f*q,A,Bb,c);F t=cl(h/(.050f*q));F ax=mix(A+ease+.002f,.0590f*q,t*.8f)+r-R,by=mix(Bb+ease+.002f,.0575f*q,t*.8f)+r-R;return V(mix(c,-.034f,t)+cosf(a)*ax,sinf(a)*by,z+.022f*q+h*.86f-.30f*(cosf(a)*ax));};
  sheet(26,2,[=](F u,F v){return ring(u,R+.001f*v,mix(-.016f,.040f*q,v));},.0030f,sk,mat);
  sheet(30,4,[=](F u,F v){F e=std::fabs(u*2-1),w=ss(.76f,.985f,e);F h=mix(.0415f*q,.004f-.043f*w*q*(spread/.045f),powf(v,.9f)),r=R+.0035f+.0125f*sinf(std::min(1.f,v*1.25f)*1.5708f)+.011f*w*v+(v>.6f?.004f*w:0);V p=ring(u,r,h);p.y+=(p.y>0?1:-1)*w*v*.020f*q;p.x+=.012f*w*v*q;return p;},.0034f,sk,mat);}
 /** Point on the front of the body, a little off it. */
 V onFront(F y,F z,F ease)const{F lo=-.02f,hi=.42f;for(int i=0;i<18;i++){F m=(lo+hi)/2;if(B.torso(V(m,y,std::max(z,B.hip)),ease)<0)lo=m;else hi=m;}return{lo,y,z};}
 void lapels(F ease,int mat){const Body&b=B;auto sk=[&b](V p){return skinTorsoArm(b,p,false);};F H=b.sz-b.hip;
  for(int s=-1;s<=1;s+=2)sheet(14,3,[=](F u,F v){F t=mix(.40f,1.02f,u);F in=.014f+.056f*ss(.42f,1.0f,t),w=(.060f*ss(.0f,.62f,u)*(1-.35f*ss(.78f,.80f,u)))+.002f;F y=in+w*(s>0?v:1-v);V p=onFront(y*s,b.hip+H*t,ease+.010f+.004f*sinf(v*3.14f));return p;},.0045f,sk,mat);
  sheet(26,3,[=](F u,F v){F a=3.14159f+(u*2-1)*(3.14159f-.85f);F r=.074f+ease*.35f+.016f*v;return V(-.028f+cosf(a)*r,sinf(a)*r*1.02f,b.sz+.052f-.040f*v-.42f*cosf(a)*r+.004f);},.0045f,sk,mat);}
 void apron(F ease,F end,int mat,bool bib=true){const Body&b=B;auto sk=[&b](V p){Skin a=skinTorsoArm(b,p,false);Skin l=skinLeg(b,p,.07f);F t=ss(b.hip+.08f,b.hip-.06f,p.z);Skin o;for(int i=0;i<NB;i++)o.w[i]=mix(a.w[i],l.w[i],t);return o;};F H=b.sz-b.hip,zw=b.hip+.28f*H,top=b.hip+.82f*H;
  auto fr=[=](F y,F z){V p=onFront(y,z,ease+.010f+.014f*ss(b.hip+.02f,end,z));p.x+=.0035f*sinf(y*48)*ss(b.hip+.1f,b.hip-.1f,z);return p;};
  sheet(18,16,[=](F u,F v){F z=mix(end,zw,v);F hw=.150f;return fr(mix(-hw,hw,u),z);},.004f,sk,mat);
  if(bib)sheet(14,8,[=](F u,F v){F z=mix(zw-.004f,top,v);F hw=mix(.146f,.086f,ss(0,.75f,v))*(1-.10f*b.fem);return fr(mix(-hw,hw,u),z);},.004f,sk,mat);
  sheet(36,1,[=](F u,F v){F a=u*6.2832f;F A,Bb,c;b.sec(zw,A,Bb,c);A+=ease+.013f;Bb+=ease+.013f;F cx=cosf(a),sy=sinf(a);return V(c+A*powf(std::fabs(cx),.85f)*(cx<0?-1:1),Bb*powf(std::fabs(sy),.85f)*(sy<0?-1:1),zw-.012f+.024f*v);},.003f,sk,mat,true);
  if(bib)for(int s=-1;s<=1;s+=2)sheet(1,10,[=](F u,F v){F y=mix(.080f,.052f,v)*(1-.1f*b.fem)+(s>0?u:1-u)*.016f;F z=mix(top-.01f,b.sz+.030f,v);V p=onFront(y*s,z,ease+.011f);p.x-=.02f*ss(.7f,1.f,v);return p;},.003f,sk,mat);}
 void belt(F ease,int mat){const Body&b=B;F z=b.hip+.092f*b.hip/.93f;auto sk=[&b](V p){return skinLeg(b,p);};auto ring=[=](F a,F h,F e){F A,Bb,c;b.sec(z,A,Bb,c);A+=ease+e;Bb+=ease+e;F cx=cosf(a),sy=sinf(a);return V(c+A*powf(std::fabs(cx),.85f)*(cx<0?-1:1),Bb*powf(std::fabs(sy),.85f)*(sy<0?-1:1),z+h);};
  sheet(36,1,[=](F u,F v){return ring(u*6.2832f,-.017f+.034f*v,.009f);},.004f,sk,mat,true);sheet(4,2,[=](F u,F v){return ring(-.17f+.34f*u,-.021f+.042f*v,.013f);},.004f,sk,M_TRIM);}
 void save(Out&O,const std::string&n){Mesh M;std::vector<Sdf> all;for(auto&p:parts)all.push_back(p.f);for(auto&p:parts)add(M,net(p));for(auto&e:extra)add(M,e);finish(M,all);size_t k=B.child?14500:18500;O.write(n,B.id,M,k,k/4,.8f);}
};
#include "heads.h"
int main(int c,char**v){Out O;std::string only=c>2?v[2]:"";
 Body M;M.id="man";Body H=M;H.g=1.10f;H.belly=.078f;H.shW=.172f;H.waW=.168f;H.hiW=.176f;H.waD=.110f;H.chD=.122f;
 Body W;W.id="woman";W.hip=.872f;W.knee=.470f;W.ank=.080f;W.hy=.088f;W.sz=1.322f;W.sy=.146f;W.ua=.262f;W.fa=.238f;W.nz=1.385f;W.eye=1.516f;W.hs=.95f;W.shW=.140f;W.waW=.118f;W.hiW=.172f;W.chD=.098f;W.waD=.084f;W.hiD=.112f;W.bust=1;W.fem=1;
 Body W2=W;W2.g=1.12f;W2.waW=.142f;W2.waD=.106f;W2.belly=.03f;
 Body C;C.id="child";C.hip=.635f;C.knee=.345f;C.ank=.062f;C.hy=.068f;C.sz=.975f;C.sy=.111f;C.ua=.192f;C.fa=.172f;C.nz=1.025f;C.eye=1.140f;C.hs=.93f;C.shW=.112f;C.waW=.103f;C.hiW=.114f;C.chD=.084f;C.waD=.082f;C.hiD=.088f;C.belly=.012f;C.child=1;
 // skeletons
 O.js="{\"rest\":{";Body*T[3]={&M,&W,&C};for(int i=0;i<3;i++){O.js+=std::string(i?",":"")+"\""+T[i]->id+"\":[";for(int b=0;b<NB;b++){V j=T[i]->J(b);char s[80];snprintf(s,80,"%s%.4f,%.4f,%.4f",b?",":"",j.x,j.y,j.z);O.js+=s;}char s[60];snprintf(s,60,",%.4f,%.4f]",T[i]->eye,T[i]->hs);O.js+=s;}O.js+="},\"mesh\":{";
 auto want=[&](const char*n){return only.empty()||std::string(n).find(only)!=std::string::npos;};
 #define OUT(name,body) if(want(name)){Wear w(body);
 #define END(name) w.save(O,name);}
 for(int k=0;k<2;k++){Body&b=k?H:M;std::string p=k?"h_":"m_";
  OUT((p+"shirt").c_str(),b) w.top(.012f,b.hip-.055f,.985f,M_TOP,.012f);w.collar(.004f,M_TOP);w.trousers(.012f,b.ank-.012f,M_BOTTOM);w.shoes(0);w.hands();w.bust();END(p+"shirt")
  OUT((p+"knit").c_str(),b) w.top(.022f,b.hip+.01f,.99f,M_TOP,.035f,0,0,1.25f);w.top(.006f,b.sz-.2f,0,M_TOP2,.010f,0,-1);w.collar(.005f,M_TOP2);w.trousers(.013f,b.ank-.012f,M_BOTTOM);w.shoes(0);w.hands();END(p+"knit")
  OUT((p+"jacket").c_str(),b) w.top(.027f,b.hip-.13f,.975f,M_TOP,.05f,.11f,.012f,.9f);w.lapels(.027f,M_TOP);w.top(.008f,b.hip+.03f,.995f,M_TOP2,.012f,0,-1);w.collar(.006f,M_TOP2);w.trousers(.012f,b.ank-.012f,M_BOTTOM);w.belt(.010f,M_BROWN);w.shoes(0);w.hands();w.bust();END(p+"jacket")
  OUT((p+"vest").c_str(),b) w.top(.017f,b.hip+.005f,0,M_TOP,.17f);w.top(.010f,b.hip+.03f,.985f,M_TOP2,.012f,0,-1);w.collar(.004f,M_TOP2);w.trousers(.012f,b.ank-.012f,M_BOTTOM);w.shoes(0);w.hands();w.bust();END(p+"vest")
  OUT((p+"apron").c_str(),b) w.top(.010f,b.hip+.03f,.62f,M_TOP,.012f,0,-1);w.collar(.004f,M_TOP);w.apron(.017f,b.hip-.36f,M_EXTRA);w.trousers(.012f,b.ank-.012f,M_BOTTOM);w.shoes(0);w.bareArms((b.ua+b.fa)*.60f);w.hands();w.bust();END(p+"apron")}
 OUT("m_tee",M) w.top(.015f,M.hip-.075f,.40f,M_TOP,.014f);w.trousers(.010f,M.ank-.005f,M_BOTTOM);w.shoes(1);w.bareArms((M.ua+M.fa)*.38f);w.hands();w.bust();END("m_tee")
 OUT("m_worker",M) w.top(.011f,M.hip+.02f,.985f,M_TOP,.012f,0,-1);w.collar(.004f,M_TOP);w.top(.030f,M.hip-.045f,0,M_EXTRA,.10f,.020f,0,.8f);w.trousers(.018f,M.ank+.030f,M_BOTTOM,1.3f);w.shoes(2);w.hands();w.bust();END("m_worker")
 OUT("m_jersey",M) w.te=.022f;w.top(.018f,M.hip-.095f,.36f,M_TOP,.03f,0,0,1.2f);w.trousers(.022f,M.knee+.045f,M_BOTTOM,1.f,.10f);w.bareLegs(M.knee+.06f);w.bareLegs(M.ank+.135f,M_TOP2,.004f);w.shoes(1);w.bareArms((M.ua+M.fa)*.34f);w.hands();w.bust();END("m_jersey")
 OUT("m_hoodie",M) w.top(.026f,M.hip-.03f,.985f,M_TOP,.02f,0,0,1.3f);
   {Part P;const Body&b=M;P.f=[&b](V p){V q=p-V(-.055f,0,b.nz-.005f);q=roty(q,-.35f);F bk=ss(.03f,-.07f,q.x);F r=sqrtf(q.x*q.x*.8f+q.y*q.y)-.090f;F zz=q.z+.030f*(1-bk);F d=sqrtf(r*r+zz*zz*mix(.9f,.30f,bk))-mix(.012f,.028f,bk)+.004f*crease(q.z,atan2f(q.y,q.x)*3,2,20);if(p.x>.02f)d=smax(d,.012f-std::fabs(p.y),.01f);return d*.8f;};P.lo={-.21f,-.16f,b.nz-.10f};P.hi={.12f,.16f,b.nz+.08f};P.cell=.0095f;P.mat=[](V){return M_TOP;};P.skin=[&b](V p){return skinTorsoArm(b,p,false);};P.uv=[](V p,F&u,F&v){u=p.y;v=p.z;};w.parts.push_back(P);}
   w.trousers(.010f,M.ank-.005f,M_BOTTOM);w.shoes(1);w.hands();w.bust();END("m_hoodie")
 OUT("w_dress",W) w.te=-.03f;w.top(.013f,.16f,.98f,M_TOP,.012f,0,.085f);w.te=.018f;w.top(.021f,W.hip-.03f,.90f,M_TOP2,.05f,.13f,0,1.1f);w.bareLegs(.30f,M_EXTRA,.002f);w.shoes(0);w.hands();w.bust();END("w_dress")
 OUT("w_blouse",W) w.top(.013f,W.hip-.045f,.96f,M_TOP,.03f,0,0,1.2f);w.trousers(.006f,W.ank-.005f,M_BOTTOM,.8f);w.shoes(1);w.hands();w.bust();END("w_blouse")
 OUT("w_coat",W) w.top(.022f,.27f,.985f,M_TOP,.03f,0,.075f,.9f,.17f);w.collar(.016f,M_TOP,.055f);w.trousers(.010f,W.ank-.01f,M_BOTTOM);w.shoes(0);w.hands();w.bust();END("w_coat")
 OUT("w_home",W2) w.te=.042f;w.top(.017f,.50f,.97f,M_TOP,.014f,0,.055f,1.1f);w.trousers(.030f,W.ank+.01f,M_BOTTOM,1.2f);w.shoes(3);w.bareLegs(W.ank+.05f,M_EXTRA,.002f);w.hands();w.bust();END("w_home")
 OUT("w_apron",W) w.top(.010f,W.hip+.03f,.60f,M_TOP,.012f,0,-1);w.collar(.004f,M_TOP);w.apron(.017f,W.hip-.33f,M_EXTRA);w.trousers(.009f,W.ank-.005f,M_BOTTOM);w.shoes(1);w.bareArms((W.ua+W.fa)*.58f);w.hands();w.bust();END("w_apron")
 OUT("c_tee",C) w.cell=.0098f;w.top(.012f,C.hip-.045f,.42f,M_TOP,.010f);w.trousers(.009f,C.ank-.004f,M_BOTTOM);w.shoes(1);w.bareArms((C.ua+C.fa)*.38f);w.hands();w.bust();END("c_tee")
 OUT("c_sweat",C) w.cell=.0098f;w.top(.019f,C.hip-.015f,.985f,M_TOP,.010f,0,0,1.3f);w.trousers(.012f,C.ank-.004f,M_BOTTOM);w.shoes(1);w.hands();w.bust();END("c_sweat")
 OUT("c_dress",C) w.cell=.0098f;w.te=-.03f;w.top(.011f,C.knee+.02f,.45f,M_TOP,.012f,0,.065f,.8f,.12f);w.bareLegs(C.knee+.10f,M_EXTRA,.002f);w.shoes(0);w.bareArms((C.ua+C.fa)*.42f);w.hands();w.bust();END("c_dress")
 OUT("c_school",C) w.cell=.0098f;w.top(.016f,C.hip-.01f,0,M_TOP,.12f);w.top(.009f,C.hip+.02f,.985f,M_TOP2,.010f,0,-1);w.collar(.002f,M_TOP2,.036f);w.trousers(.011f,C.ank-.006f,M_BOTTOM);w.shoes(0);w.hands();w.bust();END("c_school")
 OUT("c_pyjama",C) w.cell=.0098f;w.te=.019f;w.top(.020f,C.hip-.06f,.97f,M_TOP,.012f,0,0,1.4f);w.trousers(.019f,C.ank+.01f,M_TOP,1.4f);w.shoes(3);w.bareLegs(C.ank+.05f,M_EXTRA,.002f);w.hands();w.bust();END("c_pyjama")
 OUT("c_jersey",C) w.cell=.0098f;w.te=.017f;w.top(.015f,C.hip-.065f,.38f,M_TOP,.018f,0,0,1.2f);w.trousers(.017f,C.knee+.03f,M_BOTTOM,1,.08f);w.bareLegs(C.knee+.05f);w.bareLegs(C.ank+.11f,M_TOP2,.003f);w.shoes(1);w.bareArms((C.ua+C.fa)*.34f);w.hands();w.bust();END("c_jersey")
 heads(O,M,W,C,only);
 O.js+="}}";FILE*f=fopen(v[1],"wb");uint32_t n=O.js.size();while(n&3){O.js+=' ';n++;}fwrite(&n,4,1,f);fwrite(O.js.data(),1,n,f);fwrite(O.bin.data(),1,O.bin.size(),f);fclose(f);printf("%.1f MB\n",(O.bin.size()+n)/1e6);}
