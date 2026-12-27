// Faces, hair, scarves, caps, moustaches. Included by gen.cpp.
#include <memory>
struct HeadGear{const Body&B;Out&O;std::string only;V E;F s;
 HeadGear(const Body&b,Out&o,std::string n):B(b),O(o),only(n),E(0,0,b.eye),s(b.hs){}
 V L(V p)const{return (p-E)*(1/s);}
 Skin skin(V q)const{Skin k;F n=ss(-.070f,-.135f,q.z-.25f*(q.x+.02f)),c=ss(-.165f,-.235f,q.z);k.w[HEAD]=1-n;k.w[NECK]=n*(1-c);k.w[CHEST]=n*c;return k;}
 Part part(Sdf f,V lo,V hi,F cell,std::function<int(V)> mat){Part P;P.f=[=](V p){return f(L(p))*s;};P.lo=lo*s+E;P.hi=hi*s+E;P.cell=cell*s;P.mat=[=](V p){return mat(L(p));};P.skin=[=](V p){return skin(L(p));};P.uv=[=](V p,F&u,F&v){V q=L(p);u=std::fabs(atan2f(q.y,q.x+.02f))*.09f;v=q.z;};return P;}
 bool want(const std::string&n){return only.empty()||n.find(only)!=std::string::npos;}
 void save(const std::string&n,std::vector<Part> P,const Sdf*under=nullptr){Mesh M;std::vector<Sdf> all;for(auto&p:P)all.push_back(p.f);for(auto&p:P)add(M,net(p));if(under)all.push_back(*under);finish(M,all,.05f);size_t t=M.i.size()/3,k=std::min<size_t>(t,std::max<size_t>(700,t*42/100));O.write(n,B.id,M,k,std::max<size_t>(260,k/5),.6f);}
 void head(const std::string&n,Head h){if(!want(n))return;F e=s;Part P=part([h](V q){return h.skin(q);},{-.125f,-.105f,-.215f},{.122f,.105f,.130f},.0030f,[](V){return M_FACE;});V E0=E;P.warp=[=](int a,F t){
    // Spend samples on the exposed edges of the eyes and lips.
    F q=a==2?(t-E0.z)/e:t/e;
    if(a==0)return q>.060f?.47f:q>.043f?.75f:q>-.04f?1.8f:2.6f;
    if(a==1)return std::fabs(q)<.047f?.51f:std::fabs(q)>.064f?1.35f:1.1f;
    return std::fabs(q)<.012f || std::fabs(q+.064f)<.018f?.43f:q>-.112f&&q<.028f?.82f:2.3f;
  };
  Mesh M;add(M,net(P));std::vector<Sdf> all{P.f,[=](V p){return h.eyes(L(p))*s;}};
  for(int side=-1;side<=1;side+=2){V c=h.eyeC(side);F R=h.eyeR();
   for(int lid=0;lid<2;lid++){Mesh K;int nu=lid?10:12,nv=lid?6:10;for(int j=0;j<=nv;j++)for(int i=0;i<=nu;i++){Vtx v;V d;F az=mix(-1.45f,1.45f,i/(F)nu)+side*.10f,el=lid?mix(.40f,1.50f,j/(F)nv):mix(-1.2f,1.2f,j/(F)nv);d={cosf(el)*cosf(az),cosf(el)*sinf(az),sinf(el)};F r=lid?R+.0010f:R;v.n=d;v.p=E+(c+d*r)*s;v.k.w[HEAD]=1;v.m=lid?M_LID:M_EYE;v.u=side;v.v=lid;v.ao=1;K.v.push_back(v);}
     for(int j=0;j<nv;j++)for(int i=0;i<nu;i++){uint32_t a=j*(nu+1)+i,b=a+1,c2=a+nu+1,d2=c2+1;for(uint32_t q:{a,b,d2,a,d2,c2})K.i.push_back(q);}add(M,K);}}
  finish(M,all,.05f);for(auto&v:M.v)if(v.m==M_EYE)v.ao=std::max(v.ao,.55f);O.write(n,B.id,M,12100,1500,1.6f);}
};
inline F cran(V q,const Head&h){q.y=std::fabs(q.y);F d=ell(q,{-.018f,0,.036f+.002f*h.child},{.0960f,.0755f+.002f*h.child,.0800f});d=smin(d,ell(q,{-.045f,0,.012f},{.062f,.064f,.062f}),.03f);d=smin(d,ell(q,{.026f,0,.030f},{.057f,.0615f,.050f}),.03f);d=smin(d,ell(q,{-.040f,0,-.040f},{.052f,.050f,.045f}),.03f);d=smin(d,cone(q,{-.030f,0,-.055f},{-.040f,0,-.200f},.0500f,.0510f),.03f);return d;}
inline F strands(V q,F amp,F curl=0){F top=ss(.055f,.100f,q.z);F g=mix(q.x*.80f-q.z*.60f,q.x*.42f+q.y*.90f,top),l=mix(-q.x*.6f-q.z*.8f,-q.x*.9f+q.y*.42f,top);F side=q.y<0?7.f:0;F n=noise(V(g*250+1.6f*noise(V(l*30,g*20,side)),l*24,side))*.42f+noise(V(g*92+noise(V(l*22,g*14,3)),l*13,side+4))*.95f;n=n*(1-curl)+curl*(noise(q*85)*1.5f+noise(q*170)*.6f);return n*amp;}
inline void heads(Out&O,const Body&M,const Body&W,const Body&C,const std::string&only){
 HeadGear m(M,O,only),w(W,O,only),c(C,O,only);
 auto H=[](F fem,F ch,F age,F fat,F nl,F nw,F hump,F jaw,F chin,F lips,F brow,F eyeS,F gap){Head h;h.female=fem;h.child=ch;h.age=age;h.fat=fat;h.noseL=nl;h.noseW=nw;h.hump=hump;h.jaw=jaw;h.chin=chin;h.lips=lips;h.brow=brow;h.eyeS=eyeS;h.eyeGap=gap;return h;};
 //                 fem ch age  fat  nl    nw    hump jaw   chin  lips  brow  eye  gap
 m.head("hm1",H(0,0,.02f,.05f,1.00f,1.00f,.15f,1.00f,1.00f,1.10f,1.00f,1.10f,1.00f));
 m.head("hm2",H(0,0,.10f,.35f,1.12f,1.12f,.60f,1.04f,1.06f,1.00f,1.15f,1.00f,1.02f));
 m.head("hm3",H(0,0,.35f,.60f,1.08f,1.22f,.20f,1.06f,1.00f,.95f,1.05f,.95f,1.03f));
 m.head("hm4",H(0,0,.55f,.10f,1.24f,1.02f,1.0f,.96f,1.10f,.80f,1.15f,.95f,.98f));
 m.head("hm5",H(0,0,1.0f,.25f,1.22f,1.18f,.70f,.98f,1.04f,.70f,1.05f,.90f,1.00f));
 m.head("hm6",H(0,0,.90f,.75f,1.14f,1.26f,.30f,1.05f,.96f,.80f,.95f,.92f,1.03f));
 m.head("hm7",H(.15f,.18f,0,0,.92f,.92f,.05f,.95f,.96f,1.10f,.85f,1.15f,1.00f));
 w.head("hw1",H(1,0,0,.10f,.90f,.92f,.0f,.95f,.96f,1.12f,1.f,1.15f,1.00f));
 w.head("hw2",H(1,0,.22f,.35f,1.02f,1.02f,.25f,1.00f,1.00f,1.02f,1.f,1.05f,1.01f));
 w.head("hw3",H(1,0,.85f,.55f,1.10f,1.14f,.40f,1.02f,1.00f,.80f,1.f,.95f,1.00f));
 w.head("hw4",H(1,0,.02f,.0f,1.04f,.90f,.35f,.92f,1.02f,1.20f,1.f,1.18f,.98f));
 c.head("hc1",H(0,1,0,.30f,.95f,1.00f,0,1.00f,1,1,1,1.10f,1.00f));
 c.head("hc2",H(.1f,.9f,0,.05f,1.05f,.95f,.1f,.95f,1,1,1,1.05f,1.02f));
 c.head("hc3",H(.6f,1,0,.25f,.88f,.92f,0,.96f,.95f,1.10f,1,1.18f,1.00f));
 Head A,Wm,Ch;Wm.female=1;Ch.child=1;
 auto skinOf=[](const HeadGear&g,Head h)->Sdf{V E=g.E;F s=g.s;return [=](V p){return h.skin((p-E)*(1/s),false)*s;};};
 Sdf um=skinOf(m,A),uw=skinOf(w,Wm),uc=skinOf(c,Ch);
 typedef std::function<F(F)> Line;
 auto shell=[](Head h,Cur line,F th,F top,F amp,F curl,F zmax){return [=](V q){F f=std::fabs(atan2f(q.y,q.x+.012f));F l=line(f)+.0035f*noise(V(f*22,q.y>0,1));
   F sweep=ss(.3f,.9f,q.x*10)*ss(.05f,.10f,q.z);
   l+=sweep*(.005f*sinf(q.y*90+1.2f)-.007f*ss(.005f,.048f,q.y));
   F t=(th+top*ss(.02f,.095f,q.z)+.006f*(top>.006f)*expf(-powf((q.x-.055f)/.035f,2))*ss(.05f,.09f,q.z))*(.16f+.84f*ss(-.002f,.022f,q.z-l));F curlFront=sweep*top*(.45f+.35f*sinf(q.y*88+q.z*40));
   F d=cran(q,h)-t-curlFront+strands(q,amp,curl)*ss(0,.012f,q.z-l+.006f);d=smax(d,l-q.z,.0035f);if(zmax<.3f)d=smax(d,q.z-zmax-.035f*ss(1.7f,3.0f,f),.006f);return d;};};
 Cur men{{0,.064f},{.45f,.062f},{.80f,.049f},{1.10f,.018f},{1.30f,-.020f},{1.42f,-.018f},{1.52f,.014f},{1.90f,.016f},{2.10f,-.006f},{2.40f,-.050f},{3.1416f,-.070f}},
     rece{{0,.088f},{.45f,.092f},{.75f,.076f},{1.05f,.030f},{1.30f,-.018f},{1.42f,-.016f},{1.52f,.014f},{1.90f,.016f},{2.10f,-.006f},{2.40f,-.048f},{3.1416f,-.066f}},
     bald{{0,.30f},{.70f,.30f},{.95f,.060f},{1.15f,.018f},{1.30f,-.014f},{1.42f,-.014f},{1.52f,.014f},{1.90f,.016f},{2.10f,-.006f},{2.40f,-.050f},{3.1416f,-.068f}},
     fem{{0,.062f},{.55f,.057f},{.95f,.036f},{1.20f,.004f},{1.40f,-.016f},{1.70f,-.020f},{2.10f,-.040f},{3.1416f,-.080f}},
     boy{{0,.044f},{.40f,.046f},{.75f,.042f},{1.10f,.012f},{1.30f,-.012f},{1.42f,-.010f},{1.52f,.012f},{1.90f,.014f},{2.10f,-.010f},{2.40f,-.052f},{3.1416f,-.074f}},
     bang{{0,.038f},{.55f,.038f},{.90f,.024f},{1.15f,-.002f},{1.40f,-.022f},{1.70f,-.025f},{2.10f,-.045f},{3.1416f,-.080f}};
 V lo(-.150f,-.118f,-.100f),hi(.110f,.118f,.160f);auto hair=[](V){return (int)M_HAIR;};
 auto one=[&](HeadGear&g,const char*n,Sdf f,V a,V b,F cell,std::function<int(V)> mt,Sdf*u){if(g.want(n))g.save(n,{g.part(f,a,b,cell,mt)},u);};
 one(m,"m_short",shell(A,men,.0050f,.0125f,.0030f,0,1),lo,hi,.0048f,hair,&um);
 one(m,"m_curly",shell(A,men,.0080f,.0170f,.0034f,1,1),lo,hi,.0050f,hair,&um);
 one(m,"m_crop",shell(A,men,.0030f,.0045f,.0010f,.2f,1),lo,hi,.0050f,hair,&um);
 one(m,"m_recede",shell(A,rece,.0055f,.0085f,.0020f,0,1),lo,hi,.0048f,hair,&um);
 one(m,"m_bald",shell(A,bald,.0062f,.0f,.0020f,0,.050f),lo,hi,.0048f,hair,&um);
 one(c,"c_boy",shell(Ch,boy,.0085f,.0150f,.0026f,0,1),lo,hi,.0050f,hair,&uc);
 one(c,"c_crop",shell(Ch,men,.0045f,.0060f,.0014f,.2f,1),lo,hi,.0052f,hair,&uc);
 auto curtain=[](Head h,Cur line,F end,F curl,F bang){return [=](V q){F f=std::fabs(atan2f(q.y,q.x+.012f));F l=line(f)+.003f*noise(V(f*24,q.y>0,1));
   // Face-framing waves, with one side tucked back.
   l+=(.008f*sinf(2.0f+q.y*65)+.002f*sinf(q.y*219))*ss(0,.05f,q.x);
   F t=(.0090f+.0110f*ss(.02f,.095f,q.z))*(.22f+.78f*ss(-.002f,.02f,q.z-l));F part=.0045f*expf(-powf((q.y+.012f)/.0045f,2))*ss(.03f,.06f,q.z);
   F gv=noise(V(f*26+1.3f*noise(V(q.z*18,f*4,2)),q.z*7,q.y>0))*.0030f+noise(V(f*75,q.z*12,q.y>0))*.0014f;F s1=mix(strands(q,.0018f),gv,ss(.06f,.02f,q.z));F d=cran(q,h)-t+s1+part;d=smax(d,l-q.z,.004f);
   F z=cl(q.z,end,.03f);F k=ss(.02f,end,z);F a=mix(.082f,.074f+curl,k),b=mix(.0890f,.094f+curl,k);F cx=mix(-.026f,-.034f,k);F r=sqrtf(powf((q.x-cx)/a,2)+powf(q.y/b,2));F e=(r-1)*.08f+gv*1.3f;e=smax(e,end+.008f*sinf(f*9)+.012f*noise(V(f*11,2,q.y>0))-q.z,.012f);e=smax(e,q.z-.045f,.02f);F fr=mix(.035f,.020f,ss(-.02f,end,q.z))+.008f*sinf(q.z*48)+.008f*(q.y>0);e=smax(e,q.x-fr+gv,.012f);F in=(sqrtf(powf((q.x-.020f)/.076f,2)+powf(q.y/.062f,2))-1)*.062f;if(q.z<.0f)e=smax(e,-std::max(in,q.z+.02f),.008f);
   return smin(d,e,.014f);};};
 one(w,"w_long",curtain(Wm,fem,-.225f,.004f,0),{-.140f,-.118f,-.245f},hi,.0055f,hair,&uw);
 one(w,"w_bob",curtain(Wm,fem,-.105f,.006f,0),{-.140f,-.118f,-.125f},hi,.0052f,hair,&uw);
 one(c,"g_long",curtain(Ch,bang,-.170f,.002f,1),{-.140f,-.118f,-.190f},hi,.0055f,hair,&uc);
 auto tight=shell(Wm,fem,.0070f,.0070f,.0016f,0,1);
 one(w,"w_bun",[=](V q){V o=q-V(-.122f,0,.030f);F b=len(o*V(1.15f,1,1))-.036f+.0030f*sinf(atan2f(o.z,o.y)*7+len(o)*160)+strands(q,.0012f);return smin(tight(q),b,.010f);},{-.172f,-.118f,-.100f},hi,.0050f,hair,&uw);
 one(w,"w_pony",[=](V q){F b=cone(q,{-.112f,0,.045f},{-.148f,0,.020f},.016f,.022f);b=smin(b,cone(q,{-.148f,0,.020f},{-.135f,0,-.150f},.024f,.010f),.02f);return smin(tight(q),b+strands(q,.003f),.012f);},{-.185f,-.118f,-.175f},hi,.0052f,hair,&uw);
 auto tightc=shell(Ch,bang,.0080f,.0080f,.0018f,0,1);
 one(c,"g_tails",[=](V q){V p=q;p.y=std::fabs(p.y);F b=cone(p,{-.045f,.082f,-.008f},{-.045f,.108f,-.022f},.013f,.019f);b=smin(b,cone(p,{-.045f,.108f,-.022f},{-.035f,.112f,-.125f},.020f,.008f),.016f);return smin(tightc(q),b+strands(q,.0026f),.010f);},{-.150f,-.140f,-.150f},{.11f,.140f,.16f},.0052f,[](V q){V p=q;p.y=std::fabs(p.y);return len(p-V(-.045f,.093f,-.013f))<.0195f?(int)M_TRIM:(int)M_HAIR;},&uc);
 // ---- scarves
 auto scarf=[](Head h,int kind){return [=](V q){V p=q;p.y=std::fabs(p.y);F f=atan2f(p.y,q.x+.012f);F th=.0155f+.009f*ss(.02f,.09f,q.z);F fold=.0030f*sinf(f*9+q.z*70+2*noise(q*22))*ss(.06f,-.03f,q.z)+.0022f*crease(q.z*1.4f,f*1.8f,3,34);
   F d=cran(q,h)-th+fold;d=smin(d,ell(p,{.010f,0,-.055f},{.078f,.078f,.070f})+fold,.03f);
   if(kind==0){F t=cone(p,{.020f,.056f,-.070f},{.058f,.0f,-.128f},.0115f,.0135f)+fold*.6f;d=smin(d,t,.012f);d=smin(d,ell(q,{.066f,0,-.131f},{.013f,.018f,.013f}),.006f);d=smin(d,cone(p,{.068f,.004f,-.138f},{.078f,.022f,-.190f},.0075f,.0125f),.006f);
     F bk=ell(q,{-.066f,0,-.105f},{.034f,.092f,.105f})+fold*1.4f;d=smin(d,bk,.035f);}
   else{F sw=.0040f*sinf(q.z*105+f*2.2f+1.5f*noise(q*16))+.0025f*noise(q*50);F nk=sqrtf(powf((q.x+.018f)/.080f,2)+powf(q.y/.079f,2));F n=(nk-1)*.078f+sw;n=smax(n,-.215f-q.z,.02f);n=smax(n,q.z+.075f,.02f);d=smin(d,n,.022f);F ch=ell(q,{.012f,0,-.205f},{.092f,.105f,.045f})+sw*1.2f;d=smin(d,ch,.03f);}
   F hole=ell(q,{.088f,0,kind?-.022f:-.024f},{.078f,kind?.0590f:.0615f,kind?.080f:.086f});d=smax(d,-hole,.007f);F edge=0;(void)edge;
   if(q.z<-.10f&&kind==0){/* open neck in front */}
   return d*.85f;};};
 auto sm=[](V){return (int)M_SCARF;};
 one(w,"w_scarf",scarf(Wm,0),{-.150f,-.125f,-.235f},{.125f,.125f,.160f},.0066f,sm,&uw);
 one(w,"w_hijab",scarf(Wm,1),{-.150f,-.135f,-.270f},{.130f,.135f,.160f},.0066f,sm,&uw);
 // ---- caps
 auto cm=[](V){return (int)M_CAP;};
 one(m,"cap_flat",[=](V q){V p=roty(q-V(-.010f,0,.086f),.13f);F d=ell(p,{-.004f,0,.010f},{.122f,.103f,.030f});F b=smax(smax(cran(q,A)-.0085f,.046f+.25f*(q.x<0?-q.x*.25f:0)-q.z,.003f),q.z-.095f,.01f);d=smin(d,b,.014f);F v=ell(p,{.092f,0,-.018f},{.058f,.070f,.0085f});d=smin(d,v,.006f);return d+.0010f*sinf(atan2f(p.y,p.x)*8)*ss(.02f,.09f,len(V(p.x,p.y,0)));},{-.150f,-.125f,.020f},{.170f,.125f,.160f},.0062f,cm,&um);
 one(m,"cap_knit",[=](V q){F r=.0014f*sinf(atan2f(q.y,q.x+.012f)*58);F l=.044f-.052f*ss(1.2f,2.4f,std::fabs(atan2f(q.y,q.x+.012f)));F t=.0080f+.0045f*(q.z-l<.028f)+.010f*ss(.07f,.12f,q.z);return smax(cran(q,A)-t+r,l-q.z,.005f);},{-.140f,-.110f,-.030f},{.110f,.110f,.150f},.0056f,cm,&um);
 one(m,"cap_ball",[=](V q){F l=.050f-.020f*ss(1.2f,2.4f,std::fabs(atan2f(q.y,q.x+.012f)));F d=smax(cran(q,A)-.011f-.008f*ss(.05f,.11f,q.z),l-q.z,.003f);F v=ell(roty(q-V(.125f,0,.050f),.16f),{0,0,0},{.066f,.062f,.0060f});return smin(d,v,.004f);},{-.140f,-.110f,.015f},{.205f,.110f,.155f},.0058f,cm,&um);
 one(m,"cap_cook",[=](V q){F r=sqrtf(powf((q.x+.014f)/.096f,2)+powf(q.y/.080f,2));F d=(r-1)*.085f+.0015f*sinf(atan2f(q.y,q.x)*24);d=smax(d,.050f-q.z,.003f);d=smax(d,q.z-.150f+.015f*r,.010f);return d;},{-.135f,-.105f,.035f},{.105f,.105f,.165f},.0060f,cm,&um);
 one(m,"cap_helmet",[=](V q){F d=ell(q,{-.012f,0,.052f},{.134f,.113f,.112f});d=smax(d,.050f-q.z,.003f);F br=ell(q,{-.002f,0,.050f},{.160f,.126f,.0075f});br=q.x>0?br:ell(q,{-.002f,0,.050f},{.142f,.122f,.0065f});d=smin(d,br,.006f);V p=q;p.y=std::fabs(p.y);F ri=smax(ell(q,{-.012f,0,.052f},{.139f,.118f,.119f}),std::min(std::fabs(q.y)-.0085f,std::fabs(p.y-.040f)-.005f),.003f);ri=smax(ri,.066f-q.z,.004f);return smin(d,ri,.004f);},{-.165f,-.140f,.035f},{.175f,.140f,.185f},.0040f,cm,&um);
 // ---- moustaches and beards
 auto br=[](V){return (int)M_BEARD;};
 auto mous=[](F w,F t,F drop){return [=](V q){V p=q;p.y=std::fabs(p.y);F d=cone(p,{.0835f,.003f,-.0565f},{.0775f,.016f,-.0590f},t,t*.95f);d=smin(d,cone(p,{.0775f,.016f,-.0590f},{.0665f,w,-.0640f-drop},t*.95f,t*.30f),.004f);F a=q.y*(q.y<0?-1:1);return d+.00055f*sinf((a*.9f+q.z*.55f)*900+3*noise(q*90))+.0005f*noise(q*260);};};
 one(m,"mo_full",mous(.031f,.0074f,.004f),{.045f,-.042f,-.085f},{.105f,.042f,-.040f},.00165f,br,&um);
 one(m,"mo_thin",mous(.026f,.0048f,.001f),{.045f,-.040f,-.080f},{.100f,.040f,-.045f},.0015f,br,&um);
 auto beard=[=](F th){return [=](V q){F d=A.skin(q,false)-th*(.35f+.65f*ss(-.035f,-.075f,q.z))+.0016f*noise(V(q.y*230,q.x*120,q.z*38))+.0014f*noise(q*120);V p=q;p.y=std::fabs(p.y);F top=-.050f+.042f*ss(.025f,.064f,p.y)-.016f*ss(0,.050f,q.x)*ss(.024f,.052f,p.y);d=smax(d,q.z-top,.004f);
    // Follow the line of the jaw back to the ear instead of ending in a square block.
    F jaw=-.124f+.040f*ss(.050f,-.005f,q.x);
    d=smax(d,jaw-q.z,.012f);
    d=smax(d,.004f-.007f*ss(-.08f,-.04f,q.z)-q.x,.010f);d=smax(d,-ell(p,{.090f,0,-.0660f},{.030f,.0275f,.0088f}),.003f);d=smax(d,-ell(p,{.095f,0,-.040f},{.03f,.022f,.0125f}),.003f);return d;};};
 one(m,"be_short",beard(.0052f),{-.03f,-.085f,-.145f},{.105f,.085f,.01f},.0042f,br,&um);
 one(m,"be_full",beard(.0145f),{-.03f,-.095f,-.160f},{.115f,.095f,.01f},.0044f,br,&um);
 // ---- glasses: thin wire, built directly
 for(int k=0;k<2;k++){HeadGear&g=k?w:m;std::string n=k?"w_glasses":"m_glasses";if(!g.want(n))continue;Mesh G;auto tube=[&](std::vector<V> p,F r,bool loop){int n=p.size(),K=5;uint32_t o=G.v.size();for(int i=0;i<n;i++){V t=nrm(p[loop?(i+1)%n:std::min(n-1,i+1)]-p[loop?(i+n-1)%n:std::max(0,i-1)]);V a=nrm(cross(t,V(.1f,.2f,1))),b=cross(t,a);for(int j=0;j<K;j++){F q=j*6.2832f/K;Vtx v;v.n=a*cosf(q)+b*sinf(q);v.p=g.E+(p[i]+v.n*r)*g.s;v.k.w[HEAD]=1;v.m=M_TRIM;v.u=v.v=0;v.ao=1;G.v.push_back(v);}}for(int i=0;i<(loop?n:n-1);i++)for(int j=0;j<K;j++){uint32_t a=o+i*K+j,b=o+i*K+(j+1)%K,c=o+(i+1)%n*K+j,d=o+(i+1)%n*K+(j+1)%K;for(uint32_t q:{a,b,d,a,d,c})G.i.push_back(q);}};
  for(int s=-1;s<=1;s+=2){std::vector<V> r;for(int i=0;i<18;i++){F a=i*6.2832f/18;F cx=powf(std::fabs(cosf(a)),.8f)*(cosf(a)<0?-1:1),sz=powf(std::fabs(sinf(a)),.8f)*(sinf(a)<0?-1:1);F y=.0335f+.0205f*cx;r.push_back({.0905f-.10f*std::max(0.f,y-.03f)*.9f,s*y,-.002f+.0155f*sz});}tube(r,.0011f,true);tube({{.0885f,s*.054f,.004f},{.060f,s*.071f,.006f},{.000f,s*.078f,.006f},{-.012f,s*.077f,-.006f}},.0012f,false);}
  tube({{.0905f,-.0135f,.002f},{.0935f,0,.005f},{.0905f,.0135f,.002f}},.0011f,false);O.write(n,g.B.id,G);}
}
