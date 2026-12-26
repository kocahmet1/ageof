# Buildings that are not in the picture but are in the game's menu, in the same style
from buildings import *
from life import car
def tower(m,w,d,nf,rng,x0=0,y0=0):
    """ten-storey residence, 2000s"""
    with m.at(x0,y0):
        col=(236,226,206);ac_=(196,120,84);seed=.41;zg=3.6;fh=2.9;top=zg+nf*fh-fh;zs=[zg+i*fh for i in range(nf-1)];body(m,w,d,0,top,col,seed,.3)
        for fr,W in((m.fy(0,d),w),(m.fx(w,d),d)):
            with fr:
                wall(m,0,W,0,zg,[(.6,W-.6,.3,2.9)],(120,112,104),STONE,seed,.2,.4);k=round((W-1.2)/1.6);q=(W-1.2)/k
                for i in range(k):window(m,.6+i*q+.04,.6+(i+1)*q-.04,.3,2.9,rng,dep=.4,fr=(70,74,80),sill=False,div=1,curt=.05)
                m.box(-.05,0,zg-.25,W+.05,.5,zg+.05,(224,216,200),CONC,.2,.3,f='XxYZz')
                nb=5 if W>13 else 4;bw=W/nb;ops=[];J=[]
                for z in zs:
                    for i in range(nb):
                        c=(i+.5)*bw
                        if i in(0,nb-1) or (nb==5 and i==2):o=(c-.85,c+.85,z+.8,z+2.3)
                        else:o=(c-1.0,c+1.0,z+.06,z+2.3)
                        ops.append(o);J.append((o,i))
                wall(m,0,W,zg,top,ops,col,SMOOTHPL,seed,.35,.18)
                for o,i in J:window(m,*o,rng,dep=.18,fr=(90,94,100),sill=False,div=2,curt=float(rng.choice([.1,.35,.6])))
                for i in range(nb):
                    if i in(0,nb-1) or (nb==5 and i==2):continue
                    a,b=i*bw+.1,(i+1)*bw-.1
                    m.boxes([(a,0,z-.16,b,1.35,z+.04) for z in zs],(232,224,208),CONC,.3,.3);m.boxes([(a,1.29,z+.04,b,1.35,z+1.0) for z in zs]+[(a,0,z+.04,a+.05,1.35,z+1.0) for z in zs]+[(b-.05,0,z+.04,b,1.35,z+1.0) for z in zs],(150,186,190),GLASS,.3,.35);m.boxes([(a,1.27,z+1.0,b,1.38,z+1.06) for z in zs],(190,194,198),METAL)
                    for z in zs:
                        if rng.random()<.35:pot(m,rng.uniform(a+.3,b-.3),1.1,z+.04,rng)
                m.boxes([(0,.0,zg,.55,.10,top+.3),(W-.55,.0,zg,W,.10,top+.3)],ac_,SMOOTHPL,.3,.35,f='XxYZz')
                if nb==5:m.box(2*bw+.2,0,zg,2*bw+.75,.10,top+.3,ac_,SMOOTHPL,.3,.35,f='XxYZz')
        m.box(-.15,-.15,top,w+.15,d+.15,top+.25,(214,206,190),CONC,.4,.5);m.boxes([(0,0,top,w,.2,top+1.0),(0,0,top,.2,d,top+1.0),(0,d-.2,top,w,d,top+1.0),(w-.2,0,top,w,d,top+1.0)],col,SMOOTHPL,.3,.4)
        m.box(w*.3,d*.25,top,w*.7,d*.7,top+3.2,(226,216,198),SMOOTHPL,.2,.4);m.box(w*.28,d*.23,top+3.2,w*.72,d*.72,top+3.4,ac_,CONC,.3,.4);solar(m,1.2,d-3.4,top+.25,rng,2);solar(m,w-4.2,d-3.4,top+.25,rng,2);antenna(m,w*.5,d*.4,top+3.4,3.,20);dish(m,w*.62,d*.6,top+3.4,.55,az=70)
        with m.fy(0,d):c=w/2;m.box(c-1.6,0,2.95,c+1.6,1.8,3.12,(90,94,100),METAL);m.boxes([(c+s*1.4-.06,1.6,0,c+s*1.4+.06,1.72,2.95) for s in(-1,1)],(120,124,130),METAL)
def office(m,w,d,rng,x0=0,y0=0):
    """six-storey business centre with ribbon glazing"""
    with m.at(x0,y0):
        nf=6;fh=3.2;zg=4.0;top=zg+(nf-1)*fh;col=(206,210,212);seed=.63;body(m,w,d,0,top,col,seed,.35)
        for fr,W in((m.fy(0,d),w),(m.fx(w,d),d)):
            with fr:
                wall(m,0,W,0,zg,[(.5,W-.5,.15,3.3)],(92,98,106),SMOOTHPL,seed,.2,.35);k=round((W-1)/1.7);q=(W-1)/k
                for i in range(k):window(m,.5+i*q+.04,.5+(i+1)*q-.04,.15,3.3,rng,dep=.35,fr=(54,60,68),sill=False,div=1,curt=.03)
                zs=[zg+i*fh for i in range(nf-1)];wall(m,0,W,zg,top,[(.4,W-.4,z+.85,z+2.65) for z in zs],col,SMOOTHPL,seed,.4,.14);k=round((W-.8)/1.3);q=(W-.8)/k
                for z in zs:
                    for i in range(k):window(m,.4+i*q+.03,.4+(i+1)*q-.03,z+.85,z+2.65,rng,dep=.14,fr=(70,78,88),sill=False,div=1,curt=float(rng.choice([0,0,.3,.55])))
                m.boxes([(0,0,z+.70,W,.16,z+.84) for z in zs],(70,96,130),METAL,f='XxYZz');m.boxes([(u-.12,0,zg,u+.12,.22,top+.3) for u in(.12,W*.5,W-.12)],(236,236,232),SMOOTHPL,.3,.35,f='XxYZz')
        with m.fy(0,d):
            c=w/2;m.box(c-2.9,.02,3.35,c+2.9,.55,4.35,(40,60,90),PAINT);texq(m,(c-2.8,.57,3.40),(c+2.8,.57,3.40),(c+2.8,.57,4.3),(c-2.8,.57,4.3),'İŞ MERKEZİ')
        with m.fx(w,d):
            for i,s in enumerate((14,24,15)):signb(m,.6+i*4.0,4.2+i*4.0,3.38,.74,'s%d'%s)
        m.box(-.1,-.1,top,w+.1,d+.1,top+.3,(196,198,198),CONC,.4,.5);m.boxes([(0,0,top,w,.2,top+.9),(0,0,top,.2,d,top+.9),(0,d-.2,top,w,d,top+.9),(w-.2,0,top,w,d,top+.9)],(226,228,228),SMOOTHPL,.3,.4);m.box(2,2,top,7,6.5,top+2.8,(214,216,216),SMOOTHPL,.2,.4)
        for a,b in((9,3),(11,3),(9,6),(11,6)):m.box(a,b,top+.3,a+1.5,b+1.8,top+1.5,(210,212,212),PAINT,.2,.4);m.cyl((a+.75,b+.9,top+1.5),(a+.75,b+.9,top+1.58),.55,(60,62,64),DIFF,14)
        dish(m,3,5.4,top+2.8,.8,az=70);antenna(m,5.8,3,top+2.8,4.,30)
def mall(m,w,d,rng,x0=0,y0=0):
    """small-town shopping centre: panel boxes and a glass front"""
    with m.at(x0,y0):
        H=9.6;c1=(232,232,228);c2=(178,44,52);c3=(120,126,132);body(m,w,d,0,H,c1,.3,.3)
        with m.fy(0,d):
            a,b=w*.36,w*.64;ops=[(1.2,a-1.2,.2,3.4),(b+1.2,w-1.2,.2,3.4),(a,b,.1,8.6)];wall(m,0,w,0,H,ops,c1,SMOOTHPL,.3,.3,.3)
            for o in ops[:2]:
                k=round((o[1]-o[0])/1.8);q=(o[1]-o[0])/k
                for i in range(k):window(m,o[0]+i*q+.03,o[0]+(i+1)*q-.03,.2,3.4,rng,dep=.3,fr=(60,64,70),sill=False,div=1,curt=.05)
            k=round((b-a)/1.5);q=(b-a)/k
            for i in range(k):
                for z0,z1 in((.1,2.8),(2.9,5.6),(5.7,8.6)):window(m,a+i*q+.03,a+(i+1)*q-.03,z0,z1,rng,dep=.3,fr=(90,96,104),sill=False,div=1,curt=0.)
            m.box(a-.7,0,0,a,.9,H+1.6,c2,SMOOTHPL,.2,.3,f='XxYZ');m.box(b,0,0,b+.7,.9,H+1.6,c2,SMOOTHPL,.2,.3,f='XxYZ');m.box(a-.7,0,H-.9,b+.7,.9,H+1.6,c2,SMOOTHPL,.2,.3,f='XxYZz')
            W=(b-a)*.94;h=W/6;c=(a+b)/2;texq(m,(c-W/2,.93,H+.35-h/2),(c+W/2,.93,H+.35-h/2),(c+W/2,.93,H+.35+h/2),(c-W/2,.93,H+.35+h/2),'İLÇE AVM')
            m.box(a-1.5,0,3.0,b+1.5,2.6,3.25,(236,236,234),PAINT,f='XxYZz');m.boxes([(u-.1,2.3,0,u+.1,2.5,3.0) for u in(a-1.2,c-2.2,c+2.2,b+1.2)],(200,204,206),METAL)
            for u0,u1,n in((2.0,8.0,'MARKET'),(w-8.4,w-2.4,'SİNEMA')):hh=(u1-u0)/6;m.box(u0-.1,0,5.2,u1+.1,.16,5.4+hh,(60,62,66),PAINT);texq(m,(u0,.18,5.3),(u1,.18,5.3),(u1,.18,5.3+hh),(u0,.18,5.3+hh),n)
            m.boxes([(0,.0,4.1,a-.7,.08,4.35),(b+.7,.0,4.1,w,.08,4.35),(0,0,H-.35,a-.7,.12,H+.1),(b+.7,0,H-.35,w,.12,H+.1)],c3,PAINT,f='XxYZz')
        with m.fx(w,d):
            ops=[(1.2,d*.45,.2,3.4)]+[(d*.55+i*2.6,d*.55+i*2.6+1.7,5.4,7.2) for i in range(3)];wall(m,0,d,0,H,ops,c1,SMOOTHPL,.4,.35,.3);k=round((ops[0][1]-1.2)/1.8);q=(ops[0][1]-1.2)/k
            for i in range(k):window(m,1.2+i*q+.03,1.2+(i+1)*q-.03,.2,3.4,rng,dep=.3,fr=(60,64,70),sill=False,div=1,curt=.05)
            for o in ops[1:]:window(m,*o,rng,dep=.3,fr=(60,64,70),sill=False,div=2,curt=.1)
            m.boxes([(0,0,4.1,d,.08,4.35),(0,0,H-.35,d,.12,H+.1)],c3,PAINT,f='XxYZz');m.box(d*.55,.0,.0,d*.55+4.2,.06,3.6,(150,154,158),CORR,.3,.4);m.box(d*.55-.2,0,3.6,d*.55+4.4,1.6,3.8,c2,PAINT)
            for i,s in enumerate((25,26,13)):signb(m,1.4+i*2.7,3.9+i*2.7,3.42,.62,'s%d'%s)
        m.box(-.05,-.05,H,w+.05,d+.05,H+.2,(206,208,206),CONC,.4,.6);m.boxes([(0,0,H,w,.25,H+.8),(0,0,H,.25,d,H+.8),(0,d-.25,H,w,d,H+.8),(w-.25,0,H,w,d,H+.8)],c1,SMOOTHPL,.3,.4)
        for i in range(3):
            for j in range(2):a,b=3.5+i*4.2,3+j*5;m.box(a,b,H+.2,a+2.4,b+2.6,H+1.9,(204,208,210),PAINT,.2,.5);m.cyl((a+1.2,b+1.3,H+1.9),(a+1.2,b+1.3,H+2.0),.8,(58,60,62),DIFF,16)
        m.box(19,3,H+.2,28,12,H+1.0,(210,212,212),PAINT);m.gable(19.2,3.2,27.8,11.8,H+1.0,1.8,.1,(130,170,190),.3,.1,wall=((150,186,200),GLASS,.3,.05),mat=GLASS)
        m.cyl((30,16,H),(30,16,H+1.6),.3,(190,190,188),METAL,10)
def police(m,w,d,rng,x0=0,y0=0):
    """two-storey police station"""
    with m.at(x0,y0):
        col=(232,226,210);bl=(40,72,140);zg=.6;fh=3.2;top=zg+2*fh;seed=.17;body(m,w,d,0,top,col,seed,.35)
        for fr,W,f0 in((m.fy(0,d),w,1),(m.fx(w,d),d,0)):
            with fr:
                k=round(W/2.5);q=W/k;mid=k//2;ops=[((i+.2)*q,(i+.8)*q,zg+f*fh+.95,zg+f*fh+2.45) for f in(0,1) for i in range(k) if not(f0 and f==0 and abs(i-mid)<1)]
                if f0:ops.append(((mid-.1)*q,(mid+1.1)*q,.6,3.1))
                wall(m,0,W,zg,top,ops,col,PLASTER,seed,.35,.2);m.box(0,0,0,W,.06,zg,(120,124,130),CONC,.2,.4,f='XxYZ')
                for o in ops:window(m,*o,rng,dep=.2,fr=(70,84,110),div=2 if o[2]>.7 else 3,sill=o[2]>.7,curt=float(rng.choice([.15,.4])) if o[2]>.7 else .05,grille=.7<o[2]<2)
                m.boxes([(0,0,zg+fh-.22,W,.07,zg+fh+.22),(0,0,top-.1,W,.10,top+.45)],bl,SMOOTHPL,.3,.3,f='XxYZz')
                if f0:
                    c=(mid+.5)*q;m.box(c-2.6,0,3.15,c+2.6,2.6,3.4,(226,226,222),CONC,.2,.3,f='XxYZz');m.boxes([(c+s*2.3-.16,2.2,0,c+s*2.3+.16,2.5,3.15) for s in(-1,1)],(214,210,200),STONE);texq(m,(c-2.4,2.63,3.42),(c+2.4,2.63,3.42),(c+2.4,2.63,4.22),(c-2.4,2.63,4.22),'KARAKOL');m.box(c-2.45,2.45,3.38,c+2.45,2.62,4.26,bl,PAINT);m.boxes([(c-2.4+i*.0,2.0+i*.32,0,c+2.4,2.32+i*.32,.6-(i+1)*.15) for i in range(3)],(196,192,182),CONC)
                    texq(m,(c-1.0,.12,zg+fh+.9),(c+1.0,.12,zg+fh+.9),(c+1.0,.12,zg+fh+2.233),(c-1.0,.12,zg+fh+2.233),'flag')
        m.box(-.2,-.2,top+.3,w+.2,d+.2,top+.5,(190,186,176),CONC,.4,.6);m.boxes([(0,0,top+.3,w,.2,top+1.1),(0,0,top+.3,.2,d,top+1.1),(0,d-.2,top+.3,w,d,top+1.1),(w-.2,0,top+.3,w,d,top+1.1)],col,PLASTER,.3,.4)
        m.beams([(3,3,top+.5)],[(3,3,top+7.5)],.09,(206,60,50),METAL,6);m.beams([(2.4,3,top+z) for z in(3,5,7)],[(3.6,3,top+z) for z in(3,5,7)],.04,(230,230,230));watertank(m,w-3,2.5,top+.5,rng);ac(m,6,top+.6,4);ac(m,8,top+.6,4);dish(m,w-6,d-2.5,top+.5,.6,az=70)
        flagpole(m,w+1.0,d+1.6,9.,1.8)
def guard(m,x,y,rng):
    """concrete and steel watch tower with a searchlight"""
    with m.at(x,y):
        c=(202,196,182);m.cbox(0,0,0,3.4,3.4,.5,(180,174,162),CONC,seed=.2,par=.6);m.cbox(0,0,.5,2.3,2.3,6.6,c,CONC,seed=.5,par=.6);m.cbox(0,0,7.1,3.6,3.6,.3,(186,180,168),CONC,seed=.3,par=.5)
        for i,z in enumerate((1.6,3.4,5.2)):
            with m.fy(-1.15,1.15):rects(m,[(1.0,1.3,z,z+.8)],.02,(40,44,46),GLASS)
        for f in(m.fy(-1.6,1.6,7.4),m.fx(1.6,1.6,7.4)):
            with f:wall(m,0,3.2,0,2.7,[(.3,2.9,1.05,2.15)],(96,110,84),SMOOTHPL,.3,.4,.12);window(m,.3,2.9,1.05,2.15,rng,dep=.12,fr=(60,66,54),div=3,sill=False,curt=0.)
        with m.fnx(-1.6,-1.6,7.4):rects(m,[(0,3.2,0,2.7)],0,(96,110,84),SMOOTHPL)
        with m.fny(-1.6,-1.6,7.4):rects(m,[(0,3.2,0,2.7)],0,(96,110,84),SMOOTHPL)
        m.hip(-1.7,-1.7,1.7,1.7,10.1,1.0,.5,(120,70,60),.3,.5);m.beam((1.9,1.9,9.0),(1.9,1.9,9.5),.04,(80,80,80));m.cyl((1.75,1.75,9.6),(2.15,2.15,9.45),.24,(70,74,78),METAL,14);m.cyl((2.15,2.15,9.45),(2.17,2.17,9.44),.21,(250,248,226),METAL,14)
        m.boxes([(-2.0,1.72,7.4,2.0,1.78,8.3),(1.72,-2.0,7.4,1.78,2.0,8.3)],(120,126,110),METAL,f='XxYyZz') if False else None
        A=1.32;m.beams([(A,q,0) for q in(-.25,.25)],[(A,q,7.2) for q in(-.25,.25)],.03,(110,112,108));m.beams([(A,-.25,z) for z in np.arange(.3,7,.35)],[(A,.25,z) for z in np.arange(.3,7,.35)],.018,(110,112,108))
        q=np.arange(8)*math.pi/4
        for sx in(-1,1):
            for k in range(3):m.box(-2.3+k*.75,2.0,.0,-1.6+k*.75,2.5,.28,(170,156,120),FABRIC,.2+k*.1);
        m.boxes([(-2.0,2.05,.28,-1.3,2.45,.54),(-1.25,2.05,.28,-.55,2.45,.54)],(178,164,128),FABRIC,.6)
# ---- compound wall and its gate, in half-tile pieces so any run or corner joins up ----
WC=(198,192,180)
def dwall(q,axis,sg):
    """half a tile of concrete wall with wire on top; axis 0 = along x"""
    a,b=(0,1.1) if sg>0 else(-1.1,0)
    B=lambda u0,n0,z0,u1,n1,z1:(u0,n0,z0,u1,n1,z1) if axis==0 else(n0,u0,z0,n1,u1,z1)
    q.boxes([B(a,-.22,0,b,.22,.55)],WC,CONC,.3,.8);q.boxes([B(a,-.12,.55,b,.12,2.45)],WC,CONC,.45,.8);q.boxes([B(a,-.17,2.45,b,.17,2.58)],(176,170,158),CONC,.2,.6)
    P=lambda u,n,z:(u,n,z) if axis==0 else(n,u,z)
    for u in((a+b)/2,):q.beams([P(u,0,2.55),P(u,0,2.55)],[P(u,.26,3.0),P(u,-.26,3.0)],.02,(70,72,72))
    q.beams([P(a,n,z) for n,z in((.24,2.97),(-.24,2.97),(0,2.75))],[P(b,n,z) for n,z in((.24,2.97),(-.24,2.97),(0,2.75))],.009,(90,92,92),n=3)
    t=np.linspace(0,1,13);C=[P(a+(b-a)*k,.2*math.sin(k*25.1),2.95+.2*math.cos(k*25.1)) for k in t];q.beams(C[:-1],C[1:],.009,(120,122,122),n=3)
def dpost(q):q.cbox(0,0,0,.52,.52,2.75,(206,200,188),CONC,seed=.6,par=.7);q.cbox(0,0,2.75,.66,.66,.12,(180,174,162),CONC)
def dgate(q,axis,up):
    """barracks gate over two tiles: pillars, sign beam, barrier and guard box"""
    A=None if axis==0 else [[0,1,0],[1,0,0],[0,0,1]]
    with q.at(0,0,0,A=np.eye(3) if A is None else A):
        for u in(-2.0,2.0):q.cbox(u,0,0,.7,.7,4.6,(208,202,190),STONE,seed=.4+u*.1,par=.4);q.cbox(u,0,4.6,.9,.9,.16,(184,178,166),CONC)
        q.box(-1.7,-.18,4.0,1.7,.18,4.5,(60,72,54),PAINT,.2,.3);q.box(-2.35,-.45,0,-1.65,.45,.25,(180,174,162),CONC);q.box(1.65,-.45,0,2.35,.45,.25,(180,174,162),CONC)
        q.cbox(-1.45,.9,0,.28,.28,1.05,(220,60,50),PAINT)
        n=9;L_=2.7
        for i in range(n):
            c=(214,40,40) if i%2 else(244,244,240);u0,u1=i/n*L_,(i+1)/n*L_
            if up:q.beam((-1.45+u0*.26,.9,1.0+u0*.965),(-1.45+u1*.26,.9,1.0+u1*.965),.055,c,PAINT)
            else:q.beam((-1.45+u0,.9,1.0),(-1.45+u1,.9,1.0),.055,c,PAINT)
        with q.at(1.25,1.15):
            for i in range(5):q.box(0,0,i*.44,1.1,1.1,(i+1)*.44,(206,40,40) if i%2==0 else(242,240,234),PAINT,.2,.3,f='XxYy')
            q.box(-.1,-.1,2.2,1.2,1.2,2.34,(190,186,176),CONC);q.box(.15,1.1,1.05,.95,1.12,1.85,(30,36,40),GLASS);q.box(1.1,.15,1.05,1.12,.95,1.85,(30,36,40),GLASS)
