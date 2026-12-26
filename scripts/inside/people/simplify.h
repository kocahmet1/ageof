// Quadric edge collapse onto existing vertices, so every attribute stays exact.
#pragma once
#include <queue>
#include <set>
struct Q10{double a[10]={0};void plane(double x,double y,double z,double d,double w){double v[4]={x,y,z,d};int k=0;for(int i=0;i<4;i++)for(int j=i;j<4;j++)a[k++]+=w*v[i]*v[j];}void add(const Q10&o){for(int i=0;i<10;i++)a[i]+=o.a[i];}
 double at(V p)const{double x=p.x,y=p.y,z=p.z;return a[0]*x*x+2*a[1]*x*y+2*a[2]*x*z+2*a[3]*x+a[4]*y*y+2*a[5]*y*z+2*a[6]*y+a[7]*z*z+2*a[8]*z+a[9];}};
inline void simplify(Mesh&M,size_t target,F detail=1){int n=M.v.size();size_t T=M.i.size()/3;if(T<=target)return;
 std::vector<std::vector<int>> vt(n);std::vector<uint8_t> dead(T,0),gone(n,0);std::vector<Q10> q(n);std::vector<int> ver(n,0);
 auto tri=[&](int t,int k)->uint32_t&{return M.i[t*3+k];};
 for(size_t t=0;t<T;t++){V a=M.v[tri(t,0)].p,b=M.v[tri(t,1)].p,c=M.v[tri(t,2)].p;V N=cross(b-a,c-a);F l=len(N);if(l<1e-12f)l=1e-12f;N=N*(1/l);double w=1;for(int k=0;k<3;k++){q[tri(t,k)].plane(N.x,N.y,N.z,-dot(N,a),w);vt[tri(t,k)].push_back(t);}}
 // open borders stay put
 {std::unordered_map<uint64_t,int> ec;auto key=[](uint32_t a,uint32_t b){if(a>b)std::swap(a,b);return (uint64_t)a<<32|b;};for(size_t t=0;t<T;t++)for(int k=0;k<3;k++)ec[key(tri(t,k),tri(t,(k+1)%3))]++;
  for(size_t t=0;t<T;t++)for(int k=0;k<3;k++){uint32_t a=tri(t,k),b=tri(t,(k+1)%3);if(ec[key(a,b)]==1){V A=M.v[a].p,B=M.v[b].p,N=nrm(cross(M.v[tri(t,1)].p-M.v[tri(t,0)].p,M.v[tri(t,2)].p-M.v[tri(t,0)].p));V pn=nrm(cross(B-A,N));q[a].plane(pn.x,pn.y,pn.z,-dot(pn,A),6);q[b].plane(pn.x,pn.y,pn.z,-dot(pn,A),6);}}}
 struct E{double c;int a,b,va,vb;bool operator<(const E&o)const{return c>o.c;}};std::priority_queue<E> h;
 auto cost=[&](int a,int b){ // a moves onto b
  Q10 s=q[a];s.add(q[b]);double c=std::max(0.,s.at(M.v[b].p));F nd=1-dot(M.v[a].n,M.v[b].n);V d=M.v[a].p-M.v[b].p;double l=dot(d,d);c+=l*nd*.35*detail;c+=l*l*.02;if(M.v[a].m!=M.v[b].m)c+=l*50+1e-3;return c;};
 auto push=[&](int a,int b){double c1=cost(a,b),c2=cost(b,a);if(c1<=c2)h.push({c1,a,b,ver[a],ver[b]});else h.push({c2,b,a,ver[b],ver[a]});};
 for(size_t t=0;t<T;t++)for(int k=0;k<3;k++){int a=tri(t,k),b=tri(t,(k+1)%3);if(a<b)push(a,b);}
 size_t live=T;std::vector<int> nb;
 while(live>target&&!h.empty()){E e=h.top();h.pop();int a=e.a,b=e.b;if(gone[a]||gone[b]||ver[a]!=e.va||ver[b]!=e.vb)continue;
  bool ok=true;std::set<int> na,nbs;for(int t:vt[a])if(!dead[t])for(int k=0;k<3;k++)na.insert(tri(t,k));for(int t:vt[b])if(!dead[t])for(int k=0;k<3;k++)nbs.insert(tri(t,k));int sh=0;for(int x:na)if(x!=a&&x!=b&&nbs.count(x))sh++;if(sh>2)ok=false;
  if(ok)for(int t:vt[a]){if(dead[t])continue;int i0=tri(t,0),i1=tri(t,1),i2=tri(t,2);if(i0==b||i1==b||i2==b)continue;V p0=M.v[i0].p,p1=M.v[i1].p,p2=M.v[i2].p;V n0=cross(p1-p0,p2-p0);if(i0==a)p0=M.v[b].p;if(i1==a)p1=M.v[b].p;if(i2==a)p2=M.v[b].p;V n1=cross(p1-p0,p2-p0);F l=len(n0)*len(n1);if(dot(n0,n1)<.25f*l||len(n1)<1e-9f){ok=false;break;}}
  if(!ok)continue;
  gone[a]=1;q[b].add(q[a]);for(int t:vt[a]){if(dead[t])continue;bool hb=false;for(int k=0;k<3;k++)if((int)tri(t,k)==b)hb=true;if(hb){dead[t]=1;live--;continue;}for(int k=0;k<3;k++)if((int)tri(t,k)==a)tri(t,k)=b;vt[b].push_back(t);}
  ver[b]++;{std::vector<int> w;for(int t:vt[b])if(!dead[t])w.push_back(t);vt[b]=w;}
  std::set<int> r;for(int t:vt[b])for(int k=0;k<3;k++)if((int)tri(t,k)!=b)r.insert(tri(t,k));for(int x:r)push(x,b);}
 std::vector<uint32_t> I;for(size_t t=0;t<T;t++)if(!dead[t])for(int k=0;k<3;k++)I.push_back(tri(t,k));
 std::vector<int> r(n,-1);std::vector<Vtx> W;for(auto&i:I){if(r[i]<0){r[i]=W.size();W.push_back(M.v[i]);}i=r[i];}M.v=W;M.i=I;}
