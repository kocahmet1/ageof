// Works out how light spreads through a place: per vertex by day and by night, and on a grid for people. ./bake in out spp
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <cstring>
#include <vector>
#include <thread>
#include <atomic>
#include <algorithm>
using namespace std;typedef float F;
struct V{F x,y,z;V(F a=0,F b=0,F c=0):x(a),y(b),z(c){}};
static V operator+(V a,V b){return{a.x+b.x,a.y+b.y,a.z+b.z};}static V operator-(V a,V b){return{a.x-b.x,a.y-b.y,a.z-b.z};}static V operator*(V a,F s){return{a.x*s,a.y*s,a.z*s};}static V operator*(V a,V b){return{a.x*b.x,a.y*b.y,a.z*b.z};}
static F dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}static V cross(V a,V b){return{a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}static F len(V a){return sqrtf(dot(a,a));}static V nrm(V a){return a*(1/max(len(a),1e-9f));}
struct Tri{V a,e1,e2,n,al;};struct Node{V lo,hi;int l,r;};
vector<Tri> T;vector<Node> N;vector<int> ord;vector<V> clo,chi,cen;
int build(int s,int e){int id=N.size();N.push_back({});V lo(1e9,1e9,1e9),hi(-1e9,-1e9,-1e9),cl=lo,ch=hi;auto gr=[](V&l,V&h,V a,V b){l={min(l.x,a.x),min(l.y,a.y),min(l.z,a.z)};h={max(h.x,b.x),max(h.y,b.y),max(h.z,b.z)};};
 for(int i=s;i<e;i++){gr(lo,hi,clo[ord[i]],chi[ord[i]]);gr(cl,ch,cen[ord[i]],cen[ord[i]]);}N[id].lo=lo;N[id].hi=hi;if(e-s<=4){N[id].l=-s-1;N[id].r=e;return id;}
 V d=ch-cl;int ax=d.x>d.y?(d.x>d.z?0:2):(d.y>d.z?1:2);auto g=[&](V v){return ax==0?v.x:ax==1?v.y:v.z;};F a=g(cl),w=g(d);int m=(s+e)/2;
 if(w>1e-6f){const int B=16;V bl[B],bh[B];int bc[B]={0};for(int i=0;i<B;i++){bl[i]=V(1e9,1e9,1e9);bh[i]=V(-1e9,-1e9,-1e9);}auto bin=[&](int t){return min(B-1,(int)((g(cen[t])-a)/w*B));};for(int i=s;i<e;i++){int b=bin(ord[i]);bc[b]++;gr(bl[b],bh[b],clo[ord[i]],chi[ord[i]]);}
  auto ar=[](V l,V h){V d=h-l;return d.x<0?0.f:d.x*d.y+d.y*d.z+d.z*d.x;};F best=1e30f;int bi=-1;F ra[B];int rc[B];V l(1e9,1e9,1e9),h(-1e9,-1e9,-1e9);int c=0;for(int i=B-1;i>0;i--){gr(l,h,bl[i],bh[i]);c+=bc[i];ra[i]=ar(l,h);rc[i]=c;}l=V(1e9,1e9,1e9);h=V(-1e9,-1e9,-1e9);c=0;
  for(int i=0;i<B-1;i++){gr(l,h,bl[i],bh[i]);c+=bc[i];if(!c||!rc[i+1])continue;F q=ar(l,h)*c+ra[i+1]*rc[i+1];if(q<best){best=q;bi=i;}}if(bi>=0)m=partition(ord.begin()+s,ord.begin()+e,[&](int t){return bin(t)<=bi;})-ord.begin();if(m==s||m==e)m=(s+e)/2;}
 int L=build(s,m);int R=build(m,e);N[id].l=L;N[id].r=R;return id;}
struct Hit{F t;int i;};
template<bool any> bool isect(V o,V d,F tm,Hit&h){h.t=tm;h.i=-1;V iv(1/(fabsf(d.x)<1e-9f?1e-9f:d.x),1/(fabsf(d.y)<1e-9f?1e-9f:d.y),1/(fabsf(d.z)<1e-9f?1e-9f:d.z));int st[64],sp=0;st[sp++]=0;
 while(sp){const Node&n=N[st[--sp]];F a=(n.lo.x-o.x)*iv.x,b=(n.hi.x-o.x)*iv.x,c=(n.lo.y-o.y)*iv.y,e=(n.hi.y-o.y)*iv.y,f=(n.lo.z-o.z)*iv.z,g=(n.hi.z-o.z)*iv.z;F t0=max(max(min(a,b),min(c,e)),max(min(f,g),0.f)),t1=min(min(max(a,b),max(c,e)),min(max(f,g),h.t));if(t0>t1)continue;
  if(n.l<0){for(int k=-n.l-1;k<n.r;k++){const Tri&t=T[ord[k]];V p=cross(d,t.e2);F q=dot(t.e1,p);if(fabsf(q)<1e-12f)continue;q=1/q;V s=o-t.a;F u=dot(s,p)*q;if(u<-1e-5f||u>1.00001f)continue;V r=cross(s,t.e1);F v=dot(d,r)*q;if(v<-1e-5f||u+v>1.00001f)continue;F tt=dot(t.e2,r)*q;if(tt>1e-4f&&tt<h.t){h.t=tt;h.i=ord[k];if(any)return true;}}}
  else{st[sp++]=n.l;st[sp++]=n.r;}}return h.i>=0;}
struct Rng{uint64_t s;F f(){s^=s<<13;s^=s>>7;s^=s<<17;return (s>>40)*(1.f/16777216.f);}};
struct Portal{V o,u,v,n,L;F A;};struct Lamp{V p;F r;V c;int main;};vector<Portal> Po;vector<Lamp> La;V sunD,sunC,skyZ,skyH,skyG;int outdoor=0;bool sun=false;V nsky;
V sky(V d){F k=max(0.f,d.z);if(d.z<-.02f)return skyG;return skyH*(1-powf(k,.45f))+skyZ*powf(k,.45f);}
struct Two{V d,n;};
static V onb(V n,F a,F b){F r=sqrtf(a),p=6.2831853f*b;V t=nrm(fabsf(n.x)>.6f?cross(n,V(0,1,0)):cross(n,V(1,0,0))),s=cross(n,t);return t*(r*cosf(p))+s*(r*sinf(p))+n*sqrtf(max(0.f,1-a));}
/** Light that arrives straight from windows and lamps. */
void direct(V p,V n,Rng&g,bool all,Two&o){Hit h;
 for(auto&q:Po){F a=g.f(),b=g.f();V s=q.o+q.u*a+q.v*b,d=s-p;F r2=dot(d,d),r=sqrtf(r2);d=d*(1/r);F c=dot(n,d),cp=-dot(q.n,d);if(c<=0||cp<=0)continue;F w=c*cp*q.A/(3.14159f*max(r2,.04f));if(w<1e-5f)continue;if(!isect<true>(p,d,r-.01f,h))o.d=o.d+q.L*w;}
 if(all&&sun){V d=nrm(sunD+V(g.f()-.5f,g.f()-.5f,g.f()-.5f)*.03f);F c=dot(n,d);if(c>0&&!isect<true>(p,d,100,h))o.d=o.d+sunC*c;}
 for(auto&l:La){if(l.main&&!all)continue;V s=l.p+nrm(V(g.f()-.5f,g.f()-.5f,g.f()-.5f))*l.r,d=s-p;F r2=dot(d,d),r=sqrtf(r2);d=d*(1/r);F c=dot(n,d);if(c<=0)continue;V w=l.c*(c/(.35f+r2));if(w.x+w.y+w.z<1e-4f)continue;if(!isect<true>(p,d,r-l.r-.02f,h))o.n=o.n+w;}}
Two value(V p,V n,Rng&g,int depth,F a,F b){Two o;direct(p,n,g,depth>0,o);if(depth>=4)return o;V d=onb(n,a,b);Hit h;if(!isect<false>(p,d,200,h)){if(outdoor){o.d=o.d+sky(d);o.n=o.n+nsky;}return o;}
 const Tri&t=T[h.i];V m=t.n;if(dot(m,d)>0)m=m*-1.f;Two q=value(p+d*h.t+m*.002f,m,g,depth+1,g.f(),g.f());o.d=o.d+t.al*q.d;o.n=o.n+t.al*q.n;return o;}
int main(int c,char**v){FILE*f=fopen(v[1],"rb");int nt,nv,np,npo,nl;int spp=atoi(v[3]);size_t z=0;auto rd=[&](void*p,size_t n){z+=fread(p,4,n,f);};
 rd(&nt,1);rd(&nv,1);rd(&np,1);rd(&npo,1);rd(&nl,1);rd(&outdoor,1);int hs;rd(&hs,1);sun=hs;rd(&sunD,3);rd(&sunC,3);rd(&skyZ,3);rd(&skyH,3);rd(&skyG,3);rd(&nsky,3);sunD=nrm(sunD);
 for(int i=0;i<npo;i++){Portal p;rd(&p.o,3);rd(&p.u,3);rd(&p.v,3);rd(&p.L,3);V n=cross(p.u,p.v);p.A=len(n);p.n=nrm(n);Po.push_back(p);}for(int i=0;i<nl;i++){Lamp l;rd(&l.p,3);rd(&l.r,1);rd(&l.c,3);F m;rd(&m,1);l.main=m>.5f;La.push_back(l);}
 vector<F> P(nt*9),A(nt*3);rd(P.data(),P.size());rd(A.data(),A.size());vector<V> q(nv),n(nv),pp(np);rd(q.data(),nv*3);rd(n.data(),nv*3);rd(pp.data(),np*3);fclose(f);
 T.resize(nt);clo.resize(nt);chi.resize(nt);cen.resize(nt);ord.resize(nt);for(int i=0;i<nt;i++){V a(P[i*9],P[i*9+1],P[i*9+2]),b(P[i*9+3],P[i*9+4],P[i*9+5]),d(P[i*9+6],P[i*9+7],P[i*9+8]);T[i]={a,b-a,d-a,nrm(cross(b-a,d-a)),V(A[i*3],A[i*3+1],A[i*3+2])};clo[i]={min(a.x,min(b.x,d.x)),min(a.y,min(b.y,d.y)),min(a.z,min(b.z,d.z))};chi[i]={max(a.x,max(b.x,d.x)),max(a.y,max(b.y,d.y)),max(a.z,max(b.z,d.z))};cen[i]=(clo[i]+chi[i])*.5f;ord[i]=i;}
 N.reserve(nt*2);build(0,nt);vector<Two> O(nv),R(np*6);vector<F> bad(np);atomic<int> nx(0);
 auto est=[&](V p,V m,uint64_t s){Rng g;g.s=s*0x9E3779B97F4A7C15ull+88172645463325252ull;for(int i=0;i<4;i++)g.f();F ox=g.f(),oy=g.f();Two o;for(int i=0;i<spp;i++){F a=ox+(i+.5f)/spp,b=oy+i*.61803399f;Two k=value(p,m,g,0,a-floorf(a),b-floorf(b));auto lim=[](V x){F m=max(x.x,max(x.y,x.z));return m>12?x*(12/m):x;};o.d=o.d+lim(k.d);o.n=o.n+lim(k.n);}o.d=o.d*(1.f/spp);o.n=o.n*(1.f/spp);return o;};
 auto w=[&]{for(;;){int i=nx.fetch_add(64);if(i>=nv)break;for(int j=i;j<min(nv,i+64);j++)O[j]=est(q[j]+n[j]*.004f,n[j],j+1);}};{thread t(w);w();t.join();}
 nx=0;auto w2=[&]{static const V ax[6]={{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1}};for(;;){int i=nx.fetch_add(1);if(i>=np)break;Rng g;g.s=i*77+13;int bk=0;for(int k=0;k<48;k++){V d=nrm(V(g.f()-.5f,g.f()-.5f,g.f()-.5f));Hit h;if(isect<false>(pp[i],d,200,h)&&dot(T[h.i].n,d)>0&&h.t<1.5f)bk++;}bad[i]=bk/48.f;for(int a=0;a<6;a++)R[i*6+a]=est(pp[i],ax[a],1000000+i*6+a);}};{thread t(w2);w2();t.join();}
 f=fopen(v[2],"wb");fwrite(O.data(),4,nv*6,f);fwrite(R.data(),4,np*36,f);fwrite(bad.data(),4,np,f);fclose(f);(void)z;return 0;}
