# Building parts: walls, windows, balconies, shop fronts, roof clutter
from geo import *
import atlas, math
UVT=atlas.build('atlas.bin')
WHITE=(240,239,234)
def pick(rng,L): return L[int(rng.integers(len(L)))]
def vary(rng,c,a=10): return tuple(int(np.clip(v+rng.normal(0,a),4,250)) for v in c)
def texq(m,a,b,c,d,name,mat=TEX):
    u0,v0,u1,v1=UVT[name];m.quad(a,b,c,d,(255,255,255),mat,[(u0,v1),(u1,v1),(u1,v0),(u0,v0)])
def rects(m,R,n,col,mat=DIFF,seed=0.,par=0.,uv0=None):
    R=np.asarray(R,F).reshape(-1,4)
    if len(R)==0:return
    a,b,c,d=R.T;N=np.full_like(a,n);p=lambda u,z:np.stack([u,N,z],-1)
    P=np.stack([np.stack([p(a,c),p(b,c),p(b,d)],1),np.stack([p(a,c),p(b,d),p(a,d)],1)],1).reshape(-1,3,3);m.add(P,P[:,:,[0,2]],col,mat,seed,par)
def wall(m,u0,u1,z0,z1,ops,col,mat=PLASTER,seed=0.,par=.4,dep=.16,rev=None):
    ops=[o for o in ops if o is not None];zs=sorted({round(float(q),4) for q in [z0,z1]+[o[2] for o in ops]+[o[3] for o in ops] if z0-1e-4<=q<=z1+1e-4});Q=[]
    for za,zb in zip(zs[:-1],zs[1:]):
        if zb-za<1e-3:continue
        zm=(za+zb)/2;cur=u0
        for a,b in sorted((o[0],o[1]) for o in ops if o[2]<zm<o[3]):
            if a>cur+1e-3:Q.append((cur,a,za,zb))
            cur=max(cur,b)
        if cur<u1-1e-3:Q.append((cur,u1,za,zb))
    rects(m,Q,0.,col,mat,seed,par)
    rc=rev or col
    for a,b,c,d in ops:
        for p,q in(((a,0,c),(a,0,d)),((b,0,c),(b,0,d)),((a,0,d),(b,0,d)),((a,0,c),(b,0,c))):
            m.quad(p,q,(q[0],-dep,q[2]),(p[0],-dep,p[2]),rc,SMOOTHPL if rev is None else DIFF,seed=seed,par=par*.5)
CURT=[(242,240,232),(238,232,214),(246,246,244),(226,214,190),(206,216,226),(232,210,206),(214,196,160),(190,60,50),(90,120,150)]
CW_=np.array([.26,.2,.24,.1,.06,.05,.05,.02,.02])
def window(m,a,b,c,d,rng,dep=.16,fr=WHITE,div=None,sill=True,grille=False,shut=0.,top=False,curt=None,fw=.075,gcol=(70,66,60)):
    w,h=b-a,d-c;n=-dep
    cc=CURT[rng.choice(len(CURT),p=CW_/CW_.sum())];cov=(0. if rng.random()<.22 else float(rng.uniform(.38,.92))) if curt is None else curt
    m.quad((a,n+.01,c),(b,n+.01,c),(b,n+.01,d),(a,n+.01,d),cc,GLASS,seed=rng.random(),par=cov)
    if div is None: div=1 if w<.9 else(2 if w<1.75 else 3)
    R=[(a,a+fw,c,d),(b-fw,b,c,d),(a,b,c,c+fw),(a,b,d-fw,d)]+[(a+w*i/div-fw*.45,a+w*i/div+fw*.45,c,d) for i in range(1,div)]
    if top:R.append((a,b,d-h*.28-.03,d-h*.28+.03))
    rects(m,R,n+.045,fr)
    if sill:m.box(a-.07,-.02,c-.07,b+.07,.075,c,(222,218,208),f='XxYZ')
    if shut>0:m.box(a+.02,n+.05,d-h*shut,b-.02,n+.10,d,(226,222,208),WOOD,seed=rng.random(),par=.0,f='XxYz')
    if grille:
        k=max(4,int(w/.15));us=np.linspace(a+.03,b-.03,k);m.boxes([(u-.013,.02,c+.02,u+.013,.045,d-.02) for u in us]+[(a,.02,c+h*q-.013,b,.045,c+h*q+.013) for q in(.08,.5,.92)],gcol,f='XxYZ')
def door(m,a,b,d,rng,col=(110,62,34),dep=.18,glass=False,c=0.):
    n=-dep;m.quad((a,n+.01,c),(b,n+.01,c),(b,n+.01,d),(a,n+.01,d),col,WOOD if not glass else GLASS,seed=rng.random(),par=.22 if not glass else 0.)
    w=b-a;R=[(a,a+.07,c,d),(b-.07,b,c,d),(a,b,d-.07,d)]
    if w>1.3:R.append(((a+b)/2-.04,(a+b)/2+.04,c,d))
    rects(m,R,n+.05,tuple(int(q*.75) for q in col) if not glass else (90,86,80))
CLOTH=[(238,238,240),(236,236,234),(200,40,44),(40,80,160),(240,200,70),(90,150,190),(230,130,150),(60,130,90),(110,70,130),(240,240,238),(30,40,70),(220,120,60),(150,200,220)]
def laundry(m,a,b,n,z,rng,hang=(.45,.95)):
    m.beam((a,n,z),(b,n,z),.012,(210,210,205));u=a+.05
    while u<b-.3:
        w=min(rng.uniform(.28,.8),b-u-.02);h=rng.uniform(*hang)
        if rng.random()<.86:
            c=vary(rng,pick(rng,CLOTH),8);s=rng.uniform(-.05,.05);m.quad((u,n,z),(u+w,n,z),(u+w-.02,n+s+.02,z-h),(u+.02,n+s,z-h*rng.uniform(.93,1.0)),c,FABRIC,seed=rng.random())
        u+=w+rng.uniform(.03,.12)
def dish(m,x,y,z,r=.42,az=70.,el=38.,pole=.7,col=(224,224,220)):
    m.beam((x,y,z),(x,y,z+pole),.03,(130,130,130));a,e=math.radians(az),math.radians(el);n=np.array([math.cos(a)*math.cos(e),math.sin(a)*math.cos(e),math.sin(e)]);u=np.cross(n,[0,0,1]);u/=np.linalg.norm(u);v=np.cross(u,n)
    with m.at(x,y,z+pole,A=np.stack([u,v,n],1)):
        q=np.linspace(0,r,5);m.lathe([(max(t,1e-3),t*t/(4*.62*r*1.1)) for t in q],n=16,col=col);f=.62*r*1.25
        m.beam((0,-r*.95,.32*r),(0,-.02,f),.016,(120,120,120));m.box(-.05,-.05,f-.05,.05,.05,f+.09,(235,235,230))
def ac(m,u,z,n=0.,w=.85):
    m.box(u,n+.04,z,u+w,n+.36,z+.56,(228,228,222));q=np.arange(13)*2*np.pi/12;c=(u+w*.38,z+.28)
    P=[[(c[0],n+.365,c[1]),(c[0]+.21*math.cos(q[i]),n+.365,c[1]+.21*math.sin(q[i])),(c[0]+.21*math.cos(q[i+1]),n+.365,c[1]+.21*math.sin(q[i+1]))] for i in range(12)];m.add(P,None,(58,60,62),DIFF)
    m.boxes([(u+.05,n,z-.05,u+.1,n+.34,z),(u+w-.1,n,z-.05,u+w-.05,n+.34,z)],(120,120,120))
POTC=[(168,84,50),(190,100,60),(90,90,90),(230,230,225)]
def pot(m,x,y,z,rng,r=.13,h=.24,g=.24):
    m.lathe([(r*.7,0),(r,h)],x,y,z,8,vary(rng,pick(rng,POTC),8));leaves(m,[(x,y,z+h+g*.55)],[g],28,.13,(70,120,46),rng)
    if rng.random()<.6:leaves(m,[(x,y,z+h+g*.7)],[g*.95],9,.10,pick(rng,[(214,40,50),(230,90,140),(240,200,60),(245,245,245)]),rng,mat=DIFF)
def leaves(m,C,R,k,size,col,rng,mat=LEAF,up=.25,sq=1.,shell=.55):
    C=np.asarray(C,F).reshape(-1,3);R=np.asarray(R,F).reshape(-1);n=len(C)*k
    if n==0:return
    d=rng.normal(size=(n,3)).astype(F);d/=np.linalg.norm(d,axis=1,keepdims=True);r=shell+(1-shell)*rng.random((n,1))**.6
    c=np.repeat(C,k,0);rr=np.repeat(R,k)[:,None];p=c+d*r*rr*np.array([1,1,sq],F)
    nn=d+rng.normal(size=(n,3))*.65+np.array([0,0,up]);nn/=np.linalg.norm(nn,axis=1,keepdims=True)
    t=rng.normal(size=(n,3));t-=nn*(t*nn).sum(1,keepdims=True);t/=np.linalg.norm(t,axis=1,keepdims=True);b=np.cross(nn,t);s=size*(.7+.6*rng.random((n,1)))
    P=np.stack([p-t*s*.55,p+t*s*.55,p+b*s*.95],1);UV=None
    if mat==LEAF:
        g=d*np.array([1,1,.9])+np.array([0,0,.22]);g/=np.linalg.norm(g,axis=1,keepdims=True);g=(g@m.A.T).astype(F);UV=np.zeros((n,3,2),F);UV[:,0,0]=g[:,0];UV[:,0,1]=g[:,1];UV[:,1,0]=g[:,2]
    m.add(P,UV,col,mat,rng.random(n),0.)
RAILC=[(60,62,66),(236,236,232),(40,70,60),(120,50,40),(90,92,96),(30,60,110)]
def balcony(m,a,b,z,pd,rng,rail='iron',col=(230,220,200),railc=(60,62,66),seed=0.,par=.4,stuff=True,fh=2.8,slabc=None,wmat=PLASTER):
    m.box(a,0,z-.17,b,pd,z,slabc or (206,200,188),SMOOTHPL,seed,par*.8,f='XxYZz');h=.98;ed=.05
    if rail in('iron','ironh'):
        if rail=='iron':
            us=np.arange(a+.05,b-.02,.135);vs=np.arange(.05,pd-.05,.135);B=[(u-.012,pd-ed-.012,z,u+.012,pd-ed+.012,z+h) for u in us]
            for s in(a+ed,b-ed):B+=[(s-.012,v-.012,z,s+.012,v+.012,z+h) for v in vs]
            m.boxes(B,railc,f='XxY')
        hs=(h,) if rail=='iron' else(h,.72,.46,.2)
        for q in hs:m.boxes([(a+ed-.03,pd-ed-.03,z+q-.025,b-ed+.03,pd-ed+.03,z+q+.025),(a+ed-.025,0,z+q-.02,a+ed+.025,pd-ed,z+q+.02),(b-ed-.025,0,z+q-.02,b-ed+.025,pd-ed,z+q+.02)],railc)
        if rail=='ironh':m.boxes([(s-.025,pd-ed-.025,z,s+.025,pd-ed+.025,z+h) for s in np.linspace(a+ed,b-ed,4)],railc,f='XxY')
    elif rail=='solid':
        m.boxes([(a,pd-.1,z,b,pd,z+h),(a,0,z,a+.1,pd-.1,z+h),(b-.1,0,z,b,pd-.1,z+h)],col,wmat,seed,par);m.boxes([(a-.03,pd-.13,z+h,b+.03,pd+.03,z+h+.05),(a-.03,0,z+h,a+.13,pd-.13,z+h+.05),(b-.13,0,z+h,b+.03,pd-.13,z+h+.05)],(226,220,208))
    elif rail=='mixed':
        m.boxes([(a,pd-.1,z,b,pd,z+.55),(a,0,z,a+.1,pd-.1,z+.55),(b-.1,0,z,b,pd-.1,z+.55)],col,wmat,seed,par)
        for q in(.74,.98):m.boxes([(a,pd-.075,z+q-.025,b,pd-.025,z+q+.025),(a+.03,0,z+q-.02,a+.07,pd-.05,z+q+.02),(b-.07,0,z+q-.02,b-.03,pd-.05,z+q+.02)],railc)
        m.boxes([(s-.02,pd-.07,z+.55,s+.02,pd-.03,z+.98) for s in np.linspace(a+.05,b-.05,4)],railc,f='XxY')
    elif rail=='panel':
        m.boxes([(a+.02,pd-.06,z+.06,b-.02,pd-.03,z+h-.04),(a+.02,0,z+.06,a+.05,pd-.05,z+h-.04),(b-.05,0,z+.06,b-.02,pd-.05,z+h-.04)],railc,CORR,seed,0.);m.boxes([(a,pd-.08,z+h-.04,b,pd-.01,z+h),(a,0,z+h-.04,a+.06,pd,z+h),(b-.06,0,z+h-.04,b,pd,z+h)],(210,210,206))
    elif rail=='closed':
        m.boxes([(a,pd-.08,z,b,pd,z+.85),(a,0,z,a+.08,pd,z+.85),(b-.08,0,z,b,pd,z+.85)],col,wmat,seed,par)
        zt=z+fh-.17;k=max(3,int((b-a)/.75));cc=pick(rng,CURT[:6]);m.quad((a,pd-.05,z+.85),(b,pd-.05,z+.85),(b,pd-.05,zt),(a,pd-.05,zt),cc,GLASS,seed=rng.random(),par=float(rng.uniform(0,.6)))
        for s in(a+.04,b-.04):m.quad((s,0,z+.85),(s,pd-.05,z+.85),(s,pd-.05,zt),(s,0,zt),cc,GLASS,seed=rng.random(),par=.3)
        R=[(u-.035,u+.035,z+.85,zt) for u in np.linspace(a+.035,b-.035,k+1)]+[(a,b,z+.85,z+.93),(a,b,zt-.09,zt)];rects(m,R,pd-.02,WHITE);m.boxes([(s-.03,0,q,s+.03,pd,q+.07) for s in(a+.02,b-.02) for q in(z+.85,zt-.08)],WHITE);return
    if not stuff:return
    r=rng.random()
    if r<.36:laundry(m,a+.1,b-.1,pd+.10,z+h+.03,rng)
    elif r<.46:laundry(m,a+.15,b-.15,pd*.55,z+2.0,rng,(.5,1.1))
    if rng.random()<.30:dish(m,(a+.25 if rng.random()<.5 else b-.25),pd+.12,z+.55,.36,az=70,pole=.5)
    if rng.random()<.42:
        for _ in range(int(rng.integers(1,5))):pot(m,rng.uniform(a+.3,b-.3),pd-.22,z+(h if rail=='solid' and rng.random()<.0 else 0.02),rng,g=.30)
    if rng.random()<.35:chair(m,rng.uniform(a+.4,b-.4),pd*.45,z,rng.uniform(0,360),pick(rng,[(240,240,236),(190,50,40),(40,90,160)]))
    if rng.random()<.20:m.box(a+.12,.05,z,a+.75,.5,z+rng.uniform(.8,1.7),vary(rng,(200,196,186),14))
    if rng.random()<.24:awning(m,a+.05,b-.05,z+fh-.35,rng.uniform(.9,1.25)*pd,.55,pick(rng,AWC),rng,val=.16)
AWC=[((196,40,40),.28),((30,110,66),.28),((226,120,30),.28),((40,84,160),.28),((150,40,50),0.),((40,100,60),0.),((214,190,140),0.),((200,150,40),.3),((90,60,40),0.)]
def awning(m,a,b,z,out,drop,cs,rng,val=.24,n0=.05):
    c,st=cs;L=math.hypot(out,drop);sd=rng.random()
    m.quad((a,n0,z),(b,n0,z),(b,n0+out,z-drop),(a,n0+out,z-drop),c,FABRIC,[(a,0),(b,0),(b,L),(a,L)],sd,st)
    m.quad((a,n0+out,z-drop),(b,n0+out,z-drop),(b,n0+out+.01,z-drop-val),(a,n0+out+.01,z-drop-val),c,FABRIC,[(a,0),(b,0),(b,val),(a,val)],sd,st)
    m.beams([(a,n0,z-drop-.1),(b,n0,z-drop-.1)],[(a,n0+out,z-drop),(b,n0+out,z-drop)],.018,(180,180,180))
def chair(m,x,y,z,rot,col=(240,240,236)):
    with m.at(x,y,z,rot):
        m.box(-.22,-.22,.40,.22,.22,.45,col);m.box(-.24,-.22,.45,-.19,.22,.88,col);m.boxes([(i-.02,j-.02,0,i+.02,j+.02,.4) for i in(-.19,.19) for j in(-.19,.19)],col,f='XxYy');m.boxes([(-.2,j-.02,.62,.16,j+.02,.66) for j in(-.22,.22)],col)
def stool(m,x,y,z,col=(150,96,54)):
    m.cbox(x,y,z+.38,.34,.34,.05,col);m.boxes([(x+i-.02,y+j-.02,z,x+i+.02,y+j+.02,z+.38) for i in(-.13,.13) for j in(-.13,.13)],tuple(int(q*.8) for q in col),f='XxYy')
def table(m,x,y,z,col=None,w=.8,h=.72,cloth='check'):
    m.cbox(x,y,z+h-.04,w,w,.04,(130,90,54));m.boxes([(x+i-.025,y+j-.025,z,x+i+.025,y+j+.025,z+h) for i in(-w*.4,w*.4) for j in(-w*.4,w*.4)],(90,64,40),f='XxYy')
    q=w/2+.02;zt=z+h+.012
    if cloth=='check':
        texq(m,(x-q,y+q,zt),(x+q,y+q,zt),(x+q,y-q,zt),(x-q,y-q,zt),'check');texq(m,(x-q,y+q,zt-.2),(x+q,y+q,zt-.2),(x+q,y+q,zt),(x-q,y+q,zt),'check');texq(m,(x+q,y+q,zt-.2),(x+q,y-q,zt-.2),(x+q,y-q,zt),(x+q,y+q,zt),'check')
    elif cloth is not None:m.box(x-q,y-q,zt-.2,x+q,y+q,zt,cloth)
def solar(m,x,y,z,rng,n=2,rot=0.,tank=True):
    with m.at(x,y,z,rot):
        w=.98
        for i in range(n):
            a=i*(w+.05)-n*w/2;m.quad((a,.95,.30),(a+w,.95,.30),(a+w,-.55,1.42),(a,-.55,1.42),(20,28,60),SOLAR);m.boxes([(a-.03,.93,.25,a+w+.03,.99,.33)],(190,192,196))
            m.beams([(a,.95,.31),(a+w,.95,.31),(a,-.55,1.43)],[(a,-.55,1.43),(a+w,-.55,1.43),(a+w,-.55,1.43)],.03,(196,198,202))
        L=n*w*.98;tc=pick(rng,[(236,236,236),(214,218,222),(220,228,238),(236,232,220)]);m.cyl((-L/2-.05,-.78,1.62),(L/2+.05,-.78,1.62),.29,tc,PAINT,14,par=.2)
        fc=(150,152,156);m.beams([(-L/2,.9,0),(L/2,.9,0),(-L/2,-.78,0),(L/2,-.78,0),(-L/2,-.78,.1),(L/2,-.78,.1)],[(-L/2,.9,.3),(L/2,.9,.3),(-L/2,-.78,1.4),(L/2,-.78,1.4),(-L/2,.9,.3),(L/2,.9,.3)],.022,fc)
        if tank and rng.random()<.7:
            q=L/2+.62;m.cyl((q,-.7,1.15),(q,-.7,2.0),.36,pick(rng,[(236,236,236),(60,100,170),(226,226,220)]),PAINT,12,par=.2);m.beams([(q+i,-.7+j,0) for i in(-.25,.25) for j in(-.25,.25)],[(q+i,-.7+j,1.15) for i in(-.25,.25) for j in(-.25,.25)],.02,fc)
def chimney(m,x,y,z,h=1.3,w=.5,col=(196,178,156),mat=PLASTER,rng=None,pot_=True):
    s=.3 if rng is None else rng.random();m.cbox(x,y,z,w,w,h,col,mat,seed=s,par=.8);m.cbox(x,y,z+h,w+.14,w+.14,.08,(170,160,148));
    if pot_:m.boxes([(x+i-.05,y+j-.05,z+h+.08,x+i+.05,y+j+.05,z+h+.26) for i in(-w*.36,w*.36) for j in(-w*.36,w*.36)],(160,90,66));m.cbox(x,y,z+h+.26,w+.1,w+.1,.06,(176,166,154))
def antenna(m,x,y,z,h=2.6,rot=20.):
    with m.at(x,y,z,rot):
        c=(150,152,156);m.beam((0,0,0),(0,0,h),.022,c);m.beam((-.8,0,h-.1),(.8,0,h-.1),.014,c);q=np.linspace(-.75,.75,8);m.beams([(t,-.42+.15*abs(t),h-.1) for t in q],[(t,.42-.15*abs(t),h-.1) for t in q],.010,c)
def watertank(m,x,y,z,rng):
    m.cyl((x,y,z+.15),(x,y,z+1.25),.55,pick(rng,[(40,90,170),(230,230,226),(60,120,90),(190,190,188)]),PAINT,14,par=.3);m.cyl((x,y,z+1.25),(x,y,z+1.33),.2,(60,60,60),DIFF,10);m.cbox(x,y,z,1.1,1.1,.15,(150,146,140),CONC)
def rebar(m,x,y,z,h=.85,c=.3,rng=None):
    m.cbox(x,y,z,c,c,.35,(158,152,144),CONC,seed=x*.13+y*.29,par=.6);q=c*.36;j=(lambda:0.) if rng is None else (lambda:float(rng.normal(0,.05)))
    m.beams([(x+a,y+b,z+.3) for a in(-q,q) for b in(-q,q)],[(x+a+j(),y+b+j(),z+.35+h+j()*2) for a in(-q,q) for b in(-q,q)],.016,(120,62,40),n=3)
def signb(m,a,b,z,h,name,n=.12,th=.16):
    m.box(a,n-th,z,b,n,z+h,(90,90,92),f='XxYZz');texq(m,(a,n+.006,z),(b,n+.006,z),(b,n+.006,z+h),(a,n+.006,z+h),name)
GOODS=['MANAV','BAKKAL','KASAP']
def crate(m,x,y,z,col,rng,w=.5,d=.36,h=.22,tilt=0.):
    c=pick(rng,[(196,150,96),(180,134,84),(60,110,70),(40,80,140),(170,50,40)])
    with m.at(x,y,z):
        m.boxes([(-w/2,-d/2,0,w/2,-d/2+.02,h),(-w/2,d/2-.02,0,w/2,d/2,h),(-w/2,-d/2,0,-w/2+.02,d/2,h),(w/2-.02,-d/2,0,w/2,d/2,h)],c,f='XxYyZ')
        k=4;gx=np.linspace(-w/2+.02,w/2-.02,k+1);gy=np.linspace(-d/2+.02,d/2-.02,k+1);Z=lambda i,j:h*.72+.12*math.sin(math.pi*i/k)*math.sin(math.pi*j/k)
        for i in range(k):
            for j in range(k):m.quad((gx[i],gy[j],Z(i,j)),(gx[i+1],gy[j],Z(i+1,j)),(gx[i+1],gy[j+1],Z(i+1,j+1)),(gx[i],gy[j+1],Z(i,j+1)),col,HEAP,[(gx[i],gy[j]),(gx[i+1],gy[j]),(gx[i+1],gy[j+1]),(gx[i],gy[j+1])],seed=x*.37+y*.71,par=.085)
PROD=[(206,38,30),(220,110,30),(236,190,40),(70,140,40),(120,170,50),(110,40,90),(200,60,40),(236,150,40),(50,110,40),(190,30,40),(226,214,170),(150,100,60)]
def shopfront(m,a,b,zt,rng,idx,open_=True,aw=True,goods=True,dep=.35,signh=.85,over=0.):
    """a..b on the facade, zt = top of the ground floor band. sign above the glass"""
    zg=zt-(signh+.12 if over<=0 else .28);P=.16;name=atlas.SHOPS[idx][0];n=-dep
    m.boxes([(a,-dep,0,a+P,.02,zt),(b-P,-dep,0,b,.02,zt)],(200,192,178),SMOOTHPL,seed=rng.random(),par=.5,f='XxYZ')
    m.quad((a,0,zg),(b,0,zg),(b,0,zt),(a,0,zt),(196,188,174),SMOOTHPL,seed=.3,par=.5);m.quad((a,0,zg),(b,0,zg),(b,-dep,zg),(a,-dep,zg),(150,146,140))
    A,B=a+P,b-P
    if open_:
        dk=(int(rng.integers(120,230)),int(rng.integers(110,200)),int(rng.integers(90,170)))
        m.quad((A,n,.35),(B,n,.35),(B,n,zg),(A,n,zg),dk,GLASS,[(A,0),(B,0),(B,zg),(A,zg)],seed=rng.random(),par=.30);m.box(A,n-.02,0,B,n+.06,.35,(120,116,110),f='XxYZ')
        fc=pick(rng,[(200,202,204),(70,70,72),(120,72,40),(236,236,232),(150,40,36)]);k=max(3,int((B-A)/1.05));dr=int(rng.integers(0,k));us=np.linspace(A,B,k+1)
        rects(m,[(u-.035,u+.035,0,zg) for u in us]+[(A,B,zg-.10,zg),(A,B,.32,.40),(A,B,zg-.55,zg-.49)],n+.05,fc);m.quad((us[dr]+.04,n+.03,0.02),(us[dr+1]-.04,n+.03,.02),(us[dr+1]-.04,n+.03,2.1),(us[dr]+.04,n+.03,2.1),(30,30,32),GLASS,seed=.1,par=0.)
        if rng.random()<.5:
            for q in range(int(rng.integers(1,4))):
                u=rng.uniform(A+.2,B-.8);w=rng.uniform(.35,.6);texq(m,(u,n+.06,.8),(u+w,n+.06,.8),(u+w,n+.06,.8+w*1.35),(u,n+.06,.8+w*1.35),'post%d'%rng.integers(4))
    else:
        sc=pick(rng,[(150,152,154),(60,90,130),(120,124,120),(140,60,44)]);m.quad((A,n+.1,0),(B,n+.1,0),(B,n+.1,zg),(A,n+.1,zg),sc,CORR,[(0,A),(0,B),(zg,B),(zg,A)],seed=rng.random(),par=.35)
    if over<=0:signb(m,a+.06,b-.06,zg+.12,signh-.06,'s%d'%idx,n=.16,th=.15)
    else:signb(m,a+.06,b-.06,zt+.03,.80,'s%d'%idx,n=over+.14,th=.13)
    if name=='ECZANE':
        oo=over;m.box(b-.16,oo+.15,zt+.75,b-.06,oo+1.05,zt+1.65,(230,230,230));u0,v0,u1,v1=UVT['E']
        for s in(b-.05,b-.17):m.quad((s,oo+1.05,zt+.75),(s,oo+.15,zt+.75),(s,oo+.15,zt+1.65),(s,oo+1.05,zt+1.65),(255,255,255),TEX,[(u0,v1),(u1,v1),(u1,v0),(u0,v0)])
    if aw:awning(m,a+.05,b-.05,(zg+.10 if over<=0 else zt-.02),rng.uniform(1.2,1.9) if over<=0 else rng.uniform(.9,1.4),rng.uniform(.45,.7),pick(rng,AWC),rng,n0=.18 if over<=0 else over+.02)
    if goods and open_:
        if name in('MANAV','KURUYEMİŞ') or (name=='BAKKAL'):
            k=int((B-A)/.56)
            for i in range(k):
                for j,(nn,zz) in enumerate(((.55,.62),(.95,.32))):
                    m.box(A+.1+i*.56,nn-.18,0,A+.6+i*.56,nn+.18,zz,(120,84,50),WOOD,seed=i*.1,par=.12);crate(m,A+.35+i*.56,nn,zz,pick(rng,PROD),rng)
        elif name in('NALBUR','ZÜCCACİYE','ELEKTRİK','ÇEYİZ'):
            for _ in range(7):
                u=rng.uniform(A+.2,B-.2);r=rng.uniform(.12,.24);m.cyl((u,rng.uniform(.4,1.0),0),(u,rng.uniform(.4,1.0),rng.uniform(.3,.7)),r,pick(rng,[(200,40,40),(40,90,180),(230,190,40),(60,140,80),(230,230,230)]),PAINT,10)
        elif name in('ÇAY OCAĞI','LOKANTA','KIRAATHANE','DÖNER','PİDE - LAHMACUN','PASTANE'):
            for i in range(max(1,int((B-A)/1.9))):
                u=A+.8+i*1.9;table(m,u,1.25,0,w=.75,cloth=pick(rng,['check',(40,110,70),(240,236,226)]))
                for q,(i_,j_) in enumerate(((.65,0),(-.65,0),(0,.62))):
                    if rng.random()<.8:stool(m,u+i_,1.25+j_,0,pick(rng,[(150,96,54),(190,50,40),(40,90,150)]))
        elif rng.random()<.5:
            for _ in range(3):m.box(*(lambda u:(u,.4,0,u+.5,.85,rng.uniform(.4,.9)))(rng.uniform(A,B-.6)),vary(rng,(180,140,90),20))
