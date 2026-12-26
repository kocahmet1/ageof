// Small signed-distance toolkit. Metres; +x forward, +y left, +z up.
#pragma once
#include <cmath>
#include <vector>
#include <algorithm>
#include <functional>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <unordered_map>
#include <thread>
typedef float F;
struct V{F x,y,z;V(F a=0,F b=0,F c=0):x(a),y(b),z(c){}
 V operator+(V o)const{return{x+o.x,y+o.y,z+o.z};}V operator-(V o)const{return{x-o.x,y-o.y,z-o.z};}V operator*(F s)const{return{x*s,y*s,z*s};}V operator*(V o)const{return{x*o.x,y*o.y,z*o.z};}V operator/(V o)const{return{x/o.x,y/o.y,z/o.z};}V operator-()const{return{-x,-y,-z};}};
inline F dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}inline F len(V a){return std::sqrt(dot(a,a));}inline V nrm(V a){F l=len(a);return l>1e-9f?a*(1/l):V(0,0,1);}
inline V cross(V a,V b){return{a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
inline F mix(F a,F b,F t){return a+(b-a)*t;}inline V mix(V a,V b,F t){return a+(b-a)*t;}
inline F cl(F v,F a=0,F b=1){return v<a?a:v>b?b:v;}inline F ss(F a,F b,F v){F t=cl((v-a)/(b-a));return t*t*(3-2*t);}
inline F smin(F a,F b,F k){if(k<=0)return std::min(a,b);F h=std::max(k-std::fabs(a-b),0.f)/k;return std::min(a,b)-h*h*h*k*(1/6.f);}
inline F smax(F a,F b,F k){return -smin(-a,-b,k);}
inline F ell(V p,V c,V r){V q=p-c;F k0=len(q/r),k1=len(q/(r*r));return k1>1e-9f?k0*(k0-1)/k1:-std::min({r.x,r.y,r.z});}
inline F sph(V p,V c,F r){return len(p-c)-r;}
inline F cone(V p,V a,V b,F ra,F rb){V pa=p-a,ba=b-a;F h=cl(dot(pa,ba)/dot(ba,ba));return len(pa-ba*h)-mix(ra,rb,h);}
inline V rotx(V p,F a){F c=cosf(a),s=sinf(a);return{p.x,c*p.y-s*p.z,s*p.y+c*p.z};}
inline V roty(V p,F a){F c=cosf(a),s=sinf(a);return{c*p.x+s*p.z,p.y,-s*p.x+c*p.z};}
inline V rotz(V p,F a){F c=cosf(a),s=sinf(a);return{c*p.x-s*p.y,s*p.x+c*p.y,p.z};}
inline F hsh(int x,int y,int z){uint32_t h=x*374761393u+y*668265263u+z*2147483647u;h=(h^(h>>13))*1274126177u;h^=h>>16;return (h&0xffffff)/16777215.f;}
inline F noise(V p){int X=(int)floorf(p.x),Y=(int)floorf(p.y),Z=(int)floorf(p.z);F fx=p.x-X,fy=p.y-Y,fz=p.z-Z;fx=fx*fx*(3-2*fx);fy=fy*fy*(3-2*fy);fz=fz*fz*(3-2*fz);
 F r=0;for(int i=0;i<8;i++){int a=i&1,b=i>>1&1,c=i>>2;r+=hsh(X+a,Y+b,Z+c)*(a?fx:1-fx)*(b?fy:1-fy)*(c?fz:1-fz);}return r*2-1;}
inline F fbm(V p,int o=3){F a=.5,s=0;for(int i=0;i<o;i++){s+=a*noise(p);p=p*2.03f+V(3.1f,7.7f,1.3f);a*=.5f;}return s;}
/** Piecewise cubic through (t,value) points. */
struct Cur{std::vector<std::pair<F,F>> p;Cur(std::initializer_list<std::pair<F,F>> l):p(l){std::sort(p.begin(),p.end());}
 F operator()(F t)const{int n=p.size();if(t<=p[0].first)return p[0].second;if(t>=p[n-1].first)return p[n-1].second;int i=1;while(p[i].first<t)i++;
  F x0=p[i-1].first,x1=p[i].first,h=x1-x0,u=(t-x0)/h;auto sl=[&](int j){if(j<=0||j>=n-1)return 0.f+(j<=0?(p[1].second-p[0].second)/(p[1].first-p[0].first):(p[n-1].second-p[n-2].second)/(p[n-1].first-p[n-2].first));
   F a=(p[j].second-p[j-1].second)/(p[j].first-p[j-1].first),b=(p[j+1].second-p[j].second)/(p[j+1].first-p[j].first);return a*b<=0?0.f:2*a*b/(a+b);};
  F m0=sl(i-1)*h,m1=sl(i)*h,u2=u*u,u3=u2*u;return p[i-1].second*(2*u3-3*u2+1)+m0*(u3-2*u2+u)+p[i].second*(-2*u3+3*u2)+m1*(u3-u2);}};
typedef std::function<F(V)> Sdf;
inline V grad(const Sdf&f,V p,F e){return nrm({f(p+V(e,0,0))-f(p-V(e,0,0)),f(p+V(0,e,0))-f(p-V(0,e,0)),f(p+V(0,0,e))-f(p-V(0,0,e))});}
template<class T>void par(int n,T f){int k=std::max(1u,std::thread::hardware_concurrency());std::vector<std::thread> t;for(int j=0;j<k;j++)t.emplace_back([=]{for(int i=j;i<n;i+=k)f(i);});for(auto&a:t)a.join();}
