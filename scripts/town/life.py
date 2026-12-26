# Vehicles, people, animals, trees, street furniture
from parts import *
def earclip(P):
    P=[tuple(map(float,p)) for p in P];n=len(P);A=sum(P[i][0]*P[(i+1)%n][1]-P[(i+1)%n][0]*P[i][1] for i in range(n));I=list(range(n)) if A>0 else list(range(n))[::-1];T=[]
    cr=lambda a,b,c:(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
    g=0
    while len(I)>3 and g<500:
        g+=1
        for k in range(len(I)):
            i,j,l=I[k-1],I[k],I[(k+1)%len(I)];a,b,c=P[i],P[j],P[l]
            if cr(a,b,c)<=1e-9:continue
            if any(cr(a,b,P[q])>=0 and cr(b,c,P[q])>=0 and cr(c,a,P[q])>=0 for q in I if q not in(i,j,l)):continue
            T.append((i,j,l));I.pop(k);break
        else:break
    if len(I)==3:T.append(tuple(I))
    return T
def extrude(m,prof,y0,y1,col,mat=PAINT,seed=0.,par=.3,t=None):
    """profile in (x,z), extruded in y; t: inset per vertex at the sides"""
    P=np.array(prof,F);n=len(P);t=np.zeros(n,F) if t is None else np.asarray(t,F);A=np.stack([P[:,0],y0+t,P[:,1]],1);B=np.stack([P[:,0],y1-t,P[:,1]],1);T=[]
    for i in range(n):j=(i+1)%n;T+=[[A[i],A[j],B[j]],[A[i],B[j],B[i]]]
    for a,b,c in earclip(P):T+=[[A[a],A[b],A[c]],[B[a],B[b],B[c]]]
    m.add(T,None,col,mat,seed,par)
def wheel(m,x,y,r,w,hub=(170,172,176)):
    m.cyl((x,y-w/2,r),(x,y+w/2,r),r,(26,26,28),DIFF,14)
    for s in(-1,1):
        c=(x,y+s*(w/2+.006),r);q=np.arange(11)*2*np.pi/10;m.add([[c,(x+r*.58*math.cos(q[i]),c[1],r+r*.58*math.sin(q[i])),(x+r*.58*math.cos(q[i+1]),c[1],r+r*.58*math.sin(q[i+1]))] for i in range(10)],None,hub,METAL)
CARC=[(236,236,234),(240,240,240),(196,30,34),(28,60,130),(140,146,150),(40,44,50),(210,196,160),(120,30,36),(60,110,80),(90,130,170),(226,190,60),(168,120,80),(60,70,90),(200,204,206)]
def quadpane(m,p,col=(24,30,34)): m.quad(*p,col,GLASS,seed=.3,par=0.)
def car(m,x,y,rot,rng,col=None,kind='sedan',taxi=False,dust=None):
    col=(244,196,24) if taxi else col or pick(rng,CARC);s=rng.random();du=rng.uniform(.1,.9) if dust is None else dust
    with m.at(x,y,0,rot,sc=1.06):
        if kind in('sedan','hatch','wagon'):
            r=-2.1 if kind!='hatch' else -1.82;W=.80
            m.box(r+.1,-W+.08,.22,1.95,W-.08,.42,(30,30,32));tr=-1.32 if kind=='sedan' else r+.12
            prof=[(2.04,.34),(2.10,.52),(2.04,.80),(.98,.93),(tr,.95),(r+.05,.92),(r,.60),(r+.06,.34)] if kind=='sedan' else [(2.04,.34),(2.10,.52),(2.04,.80),(.98,.93),(r+.08,.95),(r,.60),(r+.06,.34)]
            extrude(m,prof,-W,W,col,PAINT,s,du,[.03,.0,.03,.04,.04,.05,.0,.03][:len(prof)])
            xb0,xb1=tr+.02,.98;xt0,xt1=(tr+.46,.30) if kind=='sedan' else(tr+.20,.30);zt=1.40;a,b=W-.05,W-.19
            B=[(xb0,-a,.93),(xb1,-a,.93),(xb1,a,.93),(xb0,a,.93)];Tp=[(xt0,-b,zt),(xt1,-b,zt),(xt1,b,zt),(xt0,b,zt)]
            for i in range(4):j=(i+1)%4;m.quad(B[i],B[j],Tp[j],Tp[i],col,PAINT,seed=s,par=du)
            m.quad(*Tp,col,PAINT,seed=s,par=du)
            L=lambda p,q,t:tuple(p[k]+(q[k]-p[k])*t for k in range(3))
            def pane(i,j,u0,u1,v0,v1,o):
                f=lambda u,v:tuple(q+w for q,w in zip(L(L(B[i],B[j],u),L(Tp[i],Tp[j],u),v),o));quadpane(m,(f(u0,v0),f(u1,v0),f(u1,v1),f(u0,v1)))
            pane(1,2,.07,.93,.10,.92,(.012,0,.006));pane(3,0,.07,.93,.12,.90,(-.012,0,.006))
            for i,j,o in((2,3,.012),(0,1,-.012)):
                for u0,u1 in((.10,.46),(.52,.90)) if kind!='wagon' else((.08,.36),(.41,.66),(.71,.93)):pane(i,j,u0,u1,.12,.90,(0,o,.004))
            for q in(-1,1):
                m.box(2.03,q*.62-.15,.60,2.095,q*.62+.15,.76,(244,240,214),METAL);m.box(r-.012,q*.60-.17,.64,r+.05,q*.60+.17,.80,(170,20,22));m.box(.80,q*(W+.02)-.09,.98,.95,q*(W+.02)+.09,1.09,col if rng.random()<.5 else(30,30,32));m.box(r+.05,q*(W+.004)-.004,.60,2.0,q*(W+.004)+.004,.64,(40,40,42))
            m.box(2.05,-W,.36,2.15,W,.52,(56,58,60) if rng.random()<.6 else col);m.box(r-.06,-W,.36,r+.05,W,.52,(56,58,60) if rng.random()<.6 else col);m.box(2.151,-.24,.38,2.156,.24,.49,(244,244,244));m.box(r-.066,-.24,.38,r-.061,.24,.49,(244,244,244))
            for q in(1.30,-1.22 if kind=='sedan' else -1.12):
                for k in(-1,1):wheel(m,q,k*(W-.09),.30,.19)
            if taxi:m.box(-.22,-.16,zt,.02,.16,zt+.15,(250,250,240))
            elif rng.random()<.12:
                m.boxes([(-.8,-.6,zt+.06,.1,.6,zt+.10)],(60,60,62));m.box(-.7,-.5,zt+.1,0,.5,zt+rng.uniform(.3,.7),vary(rng,(150,110,70),30),FABRIC)
        elif kind=='van':
            W=.86;extrude(m,[(2.05,.34),(2.12,.60),(1.95,.98),(1.25,1.08),(.72,1.78),(-1.95,1.84),(-2.08,1.0),(-2.08,.34)],-W,W,col,PAINT,s,du,[0,0,.03,.05,.12,.12,.02,0]);quadpane(m,((1.24,-W+.14,1.11),(1.24,W-.14,1.11),(.76,W-.20,1.72),(.76,-W+.20,1.72)))
            for q in(-1,1):y=q*(W-.055);y2=q*(W-.10);quadpane(m,((1.10,y,1.12),(.18,y,1.12),(.18,y2,1.66),(.70,y2,1.66)));m.box(2.06,q*.64-.14,.62,2.13,q*.64+.14,.84,(244,240,214),METAL);m.box(-2.10,q*.72-.08,.7,-2.05,q*.72+.08,1.1,(170,20,22))
            if rng.random()<.6:
                for q in(-1,1):y=q*(W-.055);y2=q*(W-.10);quadpane(m,((.02,y,1.12),(-1.0,y,1.12),(-1.0,y2,1.66),(.02,y2,1.66)));quadpane(m,((-1.12,y,1.12),(-1.85,y,1.12),(-1.85,y2,1.66),(-1.12,y2,1.66)))
            m.box(2.05,-W,.34,2.17,W,.54,(60,62,64))
            for q in(1.32,-1.30):
                for k in(-1,1):wheel(m,q,k*(W-.09),.31,.20)
        elif kind=='minibus':
            W=1.0;col2=pick(rng,[(30,80,160),(40,130,90),(200,60,40)]);m.box(-2.7,-W,.36,2.35,W,1.15,col,PAINT,s,du);m.box(-2.7,-W+.02,1.15,1.95,W-.02,2.25,col,PAINT,s,du);m.box(-2.72,-W-.012,.78,2.36,W+.012,.98,col2,PAINT,s,du,f='XxYy');extrude(m,[(2.35,.36),(2.62,.6),(2.5,1.12),(1.95,2.20),(1.9,2.25),(1.9,.36)],-W,W,col,PAINT,s,du,[0,0,.03,.05,.05,0]);quadpane(m,((2.49,-W+.13,1.18),(2.49,W-.13,1.18),(2.01,W-.15,2.10),(2.01,-W+.15,2.10)))
            for q in(-1,1):
                for a in np.arange(-2.55,1.7,.88):quadpane(m,((a,q*(W-.008),1.24),(a+.78,q*(W-.008),1.24),(a+.78,q*(W-.008),1.92),(a,q*(W-.008),1.92)))
                m.box(2.52,q*.7-.15,.66,2.62,q*.7+.15,.86,(244,240,214),METAL)
            m.box(-1.8,-.7,2.25,.8,.7,2.33,(210,210,206));m.box(2.0,-.5,2.05,2.1,.5,2.3,(30,70,150))
            for q in(1.55,-1.6):
                for k in(-1,1):wheel(m,q,k*(W-.1),.36,.24)
        elif kind=='pickup':
            W=.84;extrude(m,[(2.35,.42),(2.42,.66),(2.33,.98),(1.45,1.08),(1.0,1.66),(-.05,1.68),(-.18,1.05),(-.18,.42)],-W,W,col,PAINT,s,du,[0,0,.03,.05,.13,.13,.04,0]);quadpane(m,((1.45,-W+.14,1.11),(1.45,W-.14,1.11),(1.03,W-.2,1.61),(1.03,-W+.2,1.61)))
            for q in(-1,1):y=q*(W-.05);y2=q*(W-.115);quadpane(m,((1.30,y,1.12),(-.02,y,1.12),(.04,y2,1.58),(.95,y2,1.58)));m.box(2.34,q*.62-.15,.68,2.42,q*.62+.15,.86,(244,240,214),METAL)
            m.boxes([(-2.35,-W,.70,-.2,-W+.05,1.10),(-2.35,W-.05,.70,-.2,W,1.10),(-2.35,-W,.70,-2.3,W,1.10),(-.25,-W,.70,-.2,W,1.3)],col,PAINT,s,du);m.box(-2.35,-W,.5,-.2,W,.72,(70,70,72));k=rng.integers(0,4)
            if k==0:
                for i in range(3):
                    for j in range(3):crate(m,-1.95+i*.62,-.48+j*.48,.72,pick(rng,PROD),rng,w=.58,d=.44)
            elif k==1:m.ball(-1.25,0,.80,.95,.74,.62,(200,178,116),STRAW,10,5,t0=0);leaves(m,[(-1.25,0,.85)],[.8],160,.22,(206,184,122),rng,mat=STRAW,sq=.7)
            elif k==2:
                for i in range(4):m.cyl((-2.0+i*.48,-.3,.72),(-2.0+i*.48,-.3,1.35),.17,(120,130,140),PAINT,10)
            for q in(1.5,-1.45):
                for k in(-1,1):wheel(m,q,k*(W-.08),.35,.22)
def bus(m,x,y,rot,rng,col=(240,240,238),stripe=(200,40,40)):
    with m.at(x,y,0,rot):
        W=1.22;m.box(-5.4,-W,.42,5.3,W,3.1,col,PAINT,.2,.3);m.box(-5.3,-W+.1,3.1,5.2,W-.1,3.2,(226,226,224),PAINT,.2,.5);m.box(-5.42,-W-.01,.85,5.32,W+.01,1.25,stripe,PAINT,.2,.3,f='XxYy');m.box(-5.42,-W-.012,1.32,5.32,W+.012,1.42,(40,60,120),PAINT,.2,.3,f='XxYy')
        for q in(-1,1):
            for a in np.arange(-5.1,4.6,1.32):quadpane(m,((a,q*(W+.012),1.6),(a+1.22,q*(W+.012),1.6),(a+1.22,q*(W+.012),2.6),(a,q*(W+.012),2.6)))
        quadpane(m,((5.31,-W+.08,1.35),(5.31,W-.08,1.35),(5.31,W-.08,2.75),(5.31,-W+.08,2.75)));m.boxes([(-3.5,-.6,3.2,-1.6,.6,3.42),(1,-.5,3.2,2.4,.5,3.38)],(210,210,206))
        for q in(-.85,.85):m.box(5.3,q-.2,.65,5.34,q+.2,.85,(244,240,214),METAL)
        for q in(3.4,-2.9,-4.0):
            for k in(-1,1):wheel(m,q,k*(W-.14),.48,.28)
def tractor(m,x,y,rot,rng,col=None,trailer=None,driver=True):
    col=col or pick(rng,[(196,34,30),(30,80,160),(40,120,60),(226,120,30)])
    with m.at(x,y,0,rot,sc=1.08):
        extrude(m,[(1.85,.62),(1.88,1.15),(1.7,1.28),(.35,1.36),(.35,.62)],-.32,.32,col,PAINT,.3,.6);m.box(-.6,-.28,.5,.4,.28,.95,(60,62,64));m.box(-1.0,-.34,.55,-.2,.34,1.0,(60,62,64))
        for q in(-1,1):wheel(m,-.75,q*.72,.78,.36,(230,200,60));wheel(m,1.35,q*.56,.42,.22,(230,200,60));m.boxes([(-1.35,q*.72-.22,1.42,-.15,q*.72+.22,1.50),(-1.42,q*.72-.22,1.0,-1.33,q*.72+.22,1.48)],col,PAINT,.3,.6)
        m.box(-.75,-.24,1.0,-.35,.24,1.12,(40,40,42));m.box(-.85,-.24,1.1,-.75,.24,1.5,(40,40,42));m.beam((.25,0,1.3),(-.08,0,1.55),.025,(40,40,42));m.cyl((-.10,0,1.53),(-.07,0,1.56),.21,(30,30,32),DIFF,12);m.cyl((1.0,.2,1.3),(1.0,.2,2.05),.045,(50,50,52),DIFF,8)
        for q in(-.36,.36):m.cyl((1.86,q*.6,.98),(1.90,q*.6,.98),.09,(244,240,214),METAL,8)
        if rng.random()<.6:
            m.beams([(a,b,1.45 if a<0 else 1.3) for a in(-1.2,.2) for b in(-.62,.62)],[(a,b,2.35) for a in(-1.2,.2) for b in(-.62,.62)],.028,(50,52,54));m.quad((-1.35,-.72,2.36),(.35,-.72,2.36),(.35,.72,2.36),(-1.35,.72,2.36),pick(rng,[(200,60,40),(40,90,150),(226,190,70)]),FABRIC,seed=.4)
        if driver:person(m,-.52,0,0,rng,'man',sit=True,z=.72)
    if trailer:
        with m.at(x,y,0,rot,sc=1.08):
            c=pick(rng,[(200,60,40),(40,110,70),(220,150,40)]);X0,X1=-5.6,-2.1;m.beam((-1.1,0,.6),(X1,0,.7),.05,(60,60,62));m.box(X0,-1.0,.78,X1,1.0,.92,(70,60,50));m.boxes([(X0,-1.0,.92,X1,-.94,1.5),(X0,.94,.92,X1,1.0,1.5),(X0,-1.0,.92,X0+.06,1.0,1.5),(X1-.06,-1.0,.92,X1,1.0,1.5)],c,PAINT,.6,.7)
            for q in(X0+.8,X1-.8):
                for k in(-1,1):wheel(m,q,k*.82,.40,.22,(200,190,170))
            if trailer=='straw':
                for i in range(3):
                    for j in range(2):
                        for k in range(3):m.box(X0+.12+i*1.12,-.95+j*.96,.92+k*.52,X0+1.2+i*1.12,-.02+j*.96,1.42+k*.52,vary(rng,(206,182,116),8),STRAW,rng.random())
                leaves(m,[(X0+.6+i*1.1,j,1.9) for i in range(3) for j in(-.5,.5)],[.75]*6,110,.2,(210,188,124),rng,mat=STRAW,sq=.9)
            elif trailer=='melon':
                n=170;P=np.stack([rng.uniform(X0+.2,X1-.2,n),rng.uniform(-.8,.8,n)],1)
                for (a,b) in P:h=1.25+.55*(1-abs(b)/.95)*(1-abs((a-(X0+X1)/2)/1.9)**2)+rng.uniform(-.1,.06);m.ball(a,b,h,.17,.15,.15,pick(rng,[(60,110,50),(44,90,44),(90,140,70)]),DIFF,7,4)
            else:
                m.ball((X0+X1)/2,0,1.0,1.72,.93,.85,(206,170,90),HEAP,16,6,t0=0,par=.05)
def moto(m,x,y,rot,rng):
    with m.at(x,y,0,rot):
        c=pick(rng,[(190,30,30),(30,60,130),(30,30,32)])
        for q in(-.62,.62):m.cyl((q,-.05,.29),(q,.05,.29),.29,(24,24,26),DIFF,12);m.cyl((q,-.055,.29),(q,.055,.29),.17,(170,170,172),METAL,8)
        extrude(m,[(.42,.60),(.35,.85),(0,.86),(-.75,.80),(-.8,.68),(-.1,.55)],-.12,.12,c,PAINT);m.box(-.7,-.13,.80,.02,.13,.90,(28,28,30));m.beams([(.62,0,.29),(.36,-.34,1.05)],[(.36,0,1.05),(.36,.34,1.05)],.028,(160,162,164));m.box(-.2,-.12,.25,.25,.12,.55,(90,92,94),METAL)
# ---------- people ----------
SKIN=[(222,178,148),(206,160,128),(190,142,110),(228,188,160)]
PANT=[(36,40,58),(50,50,54),(70,62,54),(52,70,110),(92,84,72),(28,28,32),(110,100,86)]
SHIRT=[(236,236,234),(190,206,226),(170,40,44),(60,90,140),(84,110,80),(226,200,140),(110,60,50),(60,60,66),(214,120,60),(150,170,120),(238,226,206),(120,70,110),(40,120,130)]
COAT=[(60,66,96),(110,92,76),(70,90,80),(130,60,70),(50,50,56),(150,130,110),(90,70,110),(170,150,140)]
SCARF=[(230,226,216),(200,60,70),(70,110,170),(226,180,90),(150,80,130),(80,130,100),(240,200,200),(180,190,210)]
def person(m,x,y,rot,rng,kind=None,sit=False,z=0.,s=.985,pose=None,arms=None,cols=None):
    kind=kind or rng.choice(['man','man','man2','amca','woman','teyze','kid','woman2']);k=.66 if kind=='kid' else 1.;sk=pick(rng,SKIN);f=rng.uniform(-1,1) if pose is None else pose
    with m.at(x,y,z,rot,sc=s*k):
        zo=-.44 if sit else 0.;pc=pick(rng,PANT);sc=pick(rng,SHIRT);sh=(40,34,30);skirt=kind in('teyze','woman')
        if kind=='kid':pc=pick(rng,[(40,60,130),(60,60,64),(150,40,60)]);sc=pick(rng,[(220,60,60),(50,110,190),(240,190,40),(80,170,90),(240,240,240)])
        if cols:sc,pc=cols
        hip=.92+zo;w=1.
        if skirt:
            sc=(cols[0] if cols else pick(rng,COAT)) if kind=='woman' else (cols[0] if cols else pick(rng,SHIRT+[(170,60,80),(90,100,60)]));pc=sc if kind=='woman' else pick(rng,[(110,50,70),(60,70,110),(120,90,60),(80,100,70)])
        if sit:
            L0=[(0,-.09,hip),(0,.09,hip),(.42,-.10,hip+.02),(.42,.10,hip+.02)];L1=[(.42,-.10,hip+.02),(.42,.10,hip+.02),(.46,-.10,.05),(.46,.10,.05)];m.beams(L0,L1,[.095,.095,.075,.075],pc,DIFF,6,r1=[.08,.08,.055,.055]);m.boxes([(.38,-.15,0,.62,-.05,.08),(.38,.05,0,.62,.15,.08)],sh)
            if skirt:m.lathe([(.20,.02),(.24,.16)],.18,0,hip-.12,10,pc,sx=1.7,sy=1.1)
        elif skirt:
            m.lathe([(.25,.22),(.22,.55),(.175,hip+.02)],0,0,0,12,pc,sx=.95,sy=1.05);m.beams([(.05*f,-.08,.05),(-.05*f,.08,.05)],[(0,-.07,.35),(0,.07,.35)],.045,sk,DIFF,6);m.boxes([(-.06+.06*f,-.13,0,.16+.06*f,-.04,.08),(-.06-.06*f,.04,0,.16-.06*f,.13,.08)],sh)
        else:
            a=.24*f;m.beams([(0,-.085,hip),(0,.085,hip)],[(a,-.10,.06),(-a,.10,.06)],[.098,.098],pc,DIFF,7,r1=[.062,.062]);m.boxes([(a-.07,-.155,0,a+.17,-.05,.09),(-a-.07,.05,0,-a+.17,.155,.09)],sh)
        fat=1.25 if kind=='amca' and rng.random()<.5 else 1.
        m.lathe([(.165,hip-.05),(.178*fat,hip+.10),(.165*fat,hip+.25),(.195,hip+.45),(.17,hip+.54),(.075,hip+.60),(.06,hip+.66)],0,0,0,12,sc,sx=.72,sy=1.12)
        sz=hip+.50;a=-.22*f
        if arms=='halay':E=[(.03,-.36,sz-.12),(.03,.36,sz-.12)];H=[(.06,-.56,sz-.03),(.06,.56,sz-.03)]
        elif arms=='up':E=[(.10,-.28,sz+.16),(.10,.28,sz+.16)];H=[(.14,-.24,sz+.44),(.14,.24,sz+.44)]
        elif arms=='work':E=[(.16,-.24,sz-.20),(.16,.24,sz-.20)];H=[(.40,-.06,sz-.34),(.36,.10,sz-.26)]
        elif sit:E=[(.12,-.27,sz-.24),(.12,.27,sz-.24)];H=[(.34,-.16,sz-.20),(.34,.16,sz-.20)]
        elif rng.random()<.25:E=[(.06,-.27,sz-.26),(.06,.27,sz-.26)];H=[(.26,-.12,sz-.18),(.26,.12,sz-.18)]
        else:E=[(a*.5,-.27,sz-.27),(-a*.5,.27,sz-.27)];H=[(a+.06,-.26,sz-.52),(-a+.06,.26,sz-.52)]
        S_=[(0,-.21,sz),(0,.21,sz)];m.beams(S_,E,.062,sc,DIFF,6,r1=.052);m.beams(E,H,.05,sc if rng.random()<.6 or skirt else sk,DIFF,6,r1=.04)
        for h in H:m.ball(*h,.05,col=sk,n=6,k=4)
        hz=hip+.77;m.ball(0,0,hz,.105,.092,.125,sk,n=12,k=8);hc=pick(rng,[(34,26,22),(60,42,30),(30,28,28),(90,70,50)])
        if kind=='amca':
            hc=(190,188,184);m.ball(-.012,0,hz+.02,.112,.10,.118,hc,n=10,k=5,t0=5);c=pick(rng,[(70,66,60),(50,50,54),(110,96,76)]);m.lathe([(.118,.055),(.142,.085),(.13,.125),(.0,.135)],0,0,hz,12,c);m.box(.06,-.075,hz+.055,.20,.075,hz+.07,c)
            if rng.random()<.6:m.box(.085,-.05,hz-.045,.12,.05,hz-.018,(110,104,98))
        elif skirt:
            c=pick(rng,SCARF);m.ball(-.02,0,hz+.008,.125,.112,.142,c,n=12,k=8);m.lathe([(.19,-.26),(.15,-.16),(.10,-.09)],-.01,0,hz,12,c,sx=.85,sy=1.1);m.ball(.045,0,hz-.004,.082,.075,.095,sk,n=10,k=6)
            if rng.random()<.5:m.box(-.05,.24,hip-.12,.12,.36,hip+.12,pick(rng,[(150,60,50),(60,60,64),(230,210,120),(240,240,240)]))
        else:
            m.ball(-.018,0,hz+.025,.113,.102,.125,hc,n=10,k=5,t0=-8 if kind!='woman2' else -35)
            if kind=='woman2':m.ball(-.07,0,hz-.06,.075,.095,.16,hc,n=8,k=5)
    return
def sheep(m,x,y,rot,rng,graze=None,c=None):
    c=c or vary(rng,pick(rng,[(232,222,200),(226,214,190),(214,200,176),(90,74,60)]),6);g=rng.random()<.6 if graze is None else graze
    with m.at(x,y,0,rot,sc=rng.uniform(.95,1.15)):
        m.ball(0,0,.60,.46,.27,.27,c,n=12,k=7);leaves(m,[(-.18,0,.62),(.0,0,.64),(.2,0,.62)],[.30]*3,60,.085,c,rng,mat=DIFF,sq=.95,shell=.85);h=(40,34,32) if rng.random()<.5 else c;z=.28 if g else .80;m.beam((.36,0,.68),(.56,0,z+.05),.095,c,n=6);m.ball(.64,0,z,.14,.075,.09,h,n=8,k=5);m.beams([(.58,-.07,z+.04),(.58,.07,z+.04)],[(.55,-.17,z+.0),(.55,.17,z+.0)],.03,h,n=4)
        m.beams([(a,b,.42) for a in(-.26,.26) for b in(-.13,.13)],[(a+rng.uniform(-.05,.05),b,0) for a in(-.26,.26) for b in(-.13,.13)],.035,(70,58,50),n=5)
def dog(m,x,y,rot,rng,c=(206,176,130),s=1.):
    with m.at(x,y,0,rot,sc=s):
        m.ball(0,0,.52,.42,.15,.17,c,n=10,k=6);m.beam((.32,0,.58),(.50,0,.78),.09,c,n=6);m.ball(.56,0,.82,.14,.09,.10,c,n=8,k=5);m.ball(.68,0,.78,.08,.05,.05,(50,40,34),n=6,k=4);m.beam((-.38,0,.60),(-.60,0,.82),.03,c,n=5);m.beams([(.52,-.07,.88),(.52,.07,.88)],[(.48,-.12,.80),(.48,.12,.80)],.03,(70,56,44));m.beams([(a,b,.45) for a in(-.28,.28) for b in(-.09,.09)],[(a+rng.uniform(-.08,.08),b,0) for a in(-.28,.28) for b in(-.09,.09)],.035,c,n=5)
def cow(m,x,y,rot,rng):
    c=pick(rng,[(230,222,210),(130,80,50),(60,50,46),(190,140,90)])
    with m.at(x,y,0,rot):
        m.ball(0,0,.95,.85,.34,.38,c,n=12,k=7);m.beam((.7,0,1.1),(1.05,0,1.0),.16,c,n=6);m.ball(1.22,0,.95,.26,.13,.15,c,n=8,k=5);m.beams([(1.1,-.1,1.08),(1.1,.1,1.08)],[(1.16,-.22,1.22),(1.16,.22,1.22)],.025,(210,200,180));m.beams([(a,b,.75) for a in(-.55,.55) for b in(-.2,.2)],[(a,b,0) for a in(-.55,.55) for b in(-.2,.2)],.065,c,n=5);m.beam((-.82,0,1.1),(-.9,0,.45),.02,c)
        for _ in range(4):m.ball(rng.uniform(-.5,.4),rng.choice([-.2,.2]),rng.uniform(.95,1.15),.2,.16,.17,(50,40,36) if c[0]>200 else(230,224,214),n=8,k=5)
def chicken(m,x,y,rot,rng):
    c=pick(rng,[(200,110,50),(240,236,226),(110,60,34),(60,50,46)])
    with m.at(x,y,0,rot,sc=1.25):m.ball(0,0,.20,.14,.09,.10,c,n=8,k=5);m.beam((.09,0,.24),(.14,0,.36),.04,c,n=5);m.ball(.155,0,.385,.045,col=c,n=6,k=4);m.box(.14,-.01,.41,.18,.01,.45,(200,30,30));m.beam((-.1,0,.24),(-.22,0,.36),.045,c,n=4);m.beams([(0,-.03,.12),(0,.03,.12)],[(.02,-.03,0),(.02,.03,0)],.01,(220,170,60))
def pigeon(m,x,y,rot,rng):
    with m.at(x,y,0,rot,sc=1.2):c=pick(rng,[(110,114,124),(140,144,152),(220,220,220),(90,92,100)]);m.ball(0,0,.11,.12,.055,.06,c,n=7,k=4);m.ball(.10,0,.20,.035,col=(70,90,90),n=6,k=4);m.beam((.07,0,.13),(.10,0,.19),.03,(80,100,100),n=4)
# ---------- trees ----------
GREENS=[(128,150,84),(134,154,86),(118,144,82),(140,158,92),(130,146,76)]
def tree(m,x,y,h,r,rng,col=None,trunk=None,dens=1.,leaf=.19,th=None,sq=.85,fruit=None,white=False):
    col=col or vary(rng,pick(rng,GREENS),3.5);tc=(116,96,78);t0=th or h*.30;cz=h-r*sq
    with m.at(x,y,0,rng.uniform(0,360)):
        m.beam((0,0,0),(rng.uniform(-.1,.1),rng.uniform(-.1,.1),t0+r*.35),.05+h*.022,tc,BARK,8,r1=.03+h*.014)
        if white:m.beam((0,0,0),(0,0,1.15),.062+h*.022,(232,230,222),SMOOTHPL,8,par=.3)
        k=5;A=rng.uniform(0,6.28)+np.arange(k)*2*np.pi/k;m.beams([(0,0,t0+r*.1)]*k,[(math.cos(a)*r*.62,math.sin(a)*r*.62,cz+rng.uniform(-.2,.35)*r) for a in A],.02+h*.010,tc,BARK,5,r1=.02)
        n=int(16+r*7);d=rng.normal(size=(n,3));d/=np.linalg.norm(d,axis=1,keepdims=True);d[:,2]=np.where(d[:,2]<-.35,-d[:,2],d[:,2]);q=rng.uniform(.45,.86,(n,1));C=d*q*r*np.array([1,1,sq])+[0,0,cz];R=r*rng.uniform(.26,.42,n);leaves(m,C,R,int(dens*max(40,2300*r*r/(n*3.6)*(.24/leaf)**2)),leaf,col,rng)
        if fruit:P=C+rng.normal(size=C.shape)*R[:,None]*.6;leaves(m,P,[.35]*n,5,.13,fruit,rng,mat=DIFF)
def poplar(m,x,y,h,rng,r=None,col=None):
    r=r or h*.078;col=col or vary(rng,pick(rng,[(132,154,88),(138,158,90),(124,148,84)]),3)
    m.beam((x,y,0),(x+rng.uniform(-.15,.15),y+rng.uniform(-.15,.15),h*.9),.10+h*.009,(170,164,146),BARK,7,r1=.03);n=int(h*2.6);z=np.linspace(h*.13,h*.97,n);w=r*np.sin(np.clip((z/h-.08)/.92,0,1)**.62*np.pi)**.55;a=rng.uniform(0,6.28,n);C=np.stack([x+np.cos(a)*w*.42,y+np.sin(a)*w*.42,z],1);leaves(m,C,np.maximum(w*.72,.22),int(135*(r/1.1)**1.2),.18,col,rng,sq=1.35,up=.1)
def pine(m,x,y,h,rng,r=None,col=None):
    r=r or h*.25;col=col or vary(rng,(116,140,96),3);m.beam((x,y,0),(x,y,h*.94),.10+h*.013,(98,72,54),BARK,7,r1=.03);C=[];R=[];L=int(h*1.35)
    for i in range(L):
        t=i/(L-1);z=h*(.16+.80*t);rr=r*(1-t)**.80+.12;k=max(1,int(11*(1-t)+1.5));a0=rng.uniform(0,6.28)
        for j in range(k):a=a0+j*6.283/k;q=rr*.66;C.append((x+math.cos(a)*q,y+math.sin(a)*q,z-rr*.18));R.append(rr*.48+.08)
    leaves(m,C,R,int(85*(r/2.)**.8)+20,.17,col,rng,sq=.62,up=.4,shell=.35)
def bush(m,x,y,r,rng,col=None,fl=None,h=None):
    col=col or vary(rng,pick(rng,GREENS),4);h=h or r*.9;leaves(m,[(x,y,h*.5),(x+r*.35,y,h*.45),(x-r*.35,y+r*.2,h*.45)],[r*.72]*3,int(90*r*r)+36,.17,col,rng,sq=h/r*.8)
    if fl:leaves(m,[(x,y,h*.62)],[r*.85],int(26*r)+8,.12,fl,rng,mat=DIFF,sq=h/r*.8,shell=.92)
def hedge(m,x0,y0,x1,y1,h,rng,col=(98,130,64)):
    A=(abs(x1-x0)+abs(y1-y0))*h*2+abs((x1-x0)*(y1-y0));m.box(x0+.08,y0+.08,0,x1-.08,y1-.08,h-.08,tuple(int(q*.55) for q in col));n=int(A*110);f=rng.random((n,3));P=np.array([x0,y0,0])+f*np.array([x1-x0,y1-y0,h]);k=rng.integers(0,3,n);P[k==0,2]=h;e=rng.random(n)<.7;P[(k==1),0]=np.where(e[k==1],x1,x0);P[(k==2),1]=np.where(e[k==2],y1,y0);leaves(m,P,np.full(n,.06),1,.13,col,rng)
def vinearbor(m,x0,y0,x1,y1,h,rng,grapes=True):
    c=(110,84,58);xs=np.linspace(x0+.1,x1-.1,max(2,round((x1-x0)/2.4)+1));m.beams([(x,y,0) for x in xs for y in(y0+.1,y1-.1)],[(x,y,h) for x in xs for y in(y0+.1,y1-.1)],.055,c,WOOD);m.beams([(x0,y,h) for y in(y0+.1,y1-.1)]+[(x,y0,h+.06) for x in np.arange(x0+.1,x1,.8)],[(x1,y,h) for y in(y0+.1,y1-.1)]+[(x,y1,h+.06) for x in np.arange(x0+.1,x1,.8)],.04,c,WOOD);n=int((x1-x0)*(y1-y0)*5);P=np.stack([rng.uniform(x0,x1,n),rng.uniform(y0,y1,n),rng.uniform(h,h+.22,n)],1);leaves(m,P,np.full(n,.30),9,.18,(112,146,66),rng,sq=.5,up=.8)
def grass(m,P,rng,h=.28,col=(120,136,60),k=4,sp=.10,mat=GRASS,w=.035):
    P=np.asarray(P,F).reshape(-1,2);n=len(P)*k
    if n==0:return
    b=np.repeat(P,k,0)+rng.normal(0,sp,(n,2));a=rng.uniform(0,6.283,n);H=h*(.55+.8*rng.random(n));l=rng.normal(0,.28,(n,2))*H[:,None];d=np.stack([np.cos(a),np.sin(a)],1)*w*(.7+.7*rng.random((n,1)));Z=np.zeros(n)
    T=np.stack([np.concatenate([b-d,Z[:,None]],1),np.concatenate([b+d,Z[:,None]],1),np.concatenate([b+l,H[:,None]],1)],1);c=np.asarray(col,F)
    if c.ndim==1:c=np.broadcast_to(c,(n,3))
    else:c=np.repeat(c,k,0)
    m.add(T,None,np.clip(c+rng.normal(0,9,(n,3)),0,255),mat,rng.random(n))
# ---------- street furniture ----------
def lamp(m,x,y,rot=0.,h=6.,arm=1.3,double=False,col=(120,126,130)):
    with m.at(x,y,0,rot):
        m.cyl((0,0,0),(0,0,h),.085,col,METAL,8,r1=.05);m.cyl((0,0,0),(0,0,.5),.14,(90,94,98),DIFF,8)
        for s in((1,-1) if double else(1,)):m.beam((0,0,h-.1),(s*arm,0,h+.25),.035,col,METAL,6);m.box(min(s*arm,s*(arm+.55)),-.11,h+.18,max(s*arm,s*(arm+.55)),.11,h+.30,(206,208,206))
def globelamp(m,x,y,h=3.4,n=3):
    m.cyl((x,y,0),(x,y,h),.055,(36,60,44),DIFF,8);m.cyl((x,y,0),(x,y,.6),.11,(36,60,44),DIFF,8)
    for i in range(n):a=2*np.pi*i/n+.5;m.beam((x,y,h-.1),(x+.42*math.cos(a),y+.42*math.sin(a),h+.02),.025,(36,60,44));m.ball(x+.42*math.cos(a),y+.42*math.sin(a),h+.18,.17,col=(248,244,228),n=10,k=6)
def upole(m,x,y,h=8.5,rot=0.,wood=False,tr=False):
    c=(150,112,80) if wood else(190,184,172);m.beam((x,y,0),(x,y,h),.17 if not wood else .13,c,BARK if wood else CONC,8,r1=.10,par=.4)
    with m.at(x,y,0,rot):
        m.box(-.95,-.05,h-.75,.95,.05,h-.62,(96,80,64));
        for q in(-.85,-.3,.3,.85):m.cyl((q,0,h-.62),(q,0,h-.42),.045,(230,230,224),DIFF,6)
        if tr:m.cyl((.0,.42,h-3.1),(.0,.42,h-2.1),.36,(150,156,160),METAL,12);m.boxes([(-.12,.05,h-3.2,.12,.4,h-3.1)],(110,110,112))
def wires(m,a,b,h=8.5,rot0=0.,rot1=0.,sag=.7,off=(-.85,-.3,.3,.85)):
    for o in off:
        p=np.array([a[0]+o*math.cos(math.radians(rot0)),a[1]+o*math.sin(math.radians(rot0)),h-.42]);q=np.array([b[0]+o*math.cos(math.radians(rot1)),b[1]+o*math.sin(math.radians(rot1)),h-.42]);t=np.linspace(0,1,9)[:,None];C=p+(q-p)*t;C[:,2]-=(4*sag*t*(1-t))[:,0];m.beams(C[:-1],C[1:],.018,(34,34,36),n=3)
def bench(m,x,y,rot,col=(150,92,50)):
    with m.at(x,y,0,rot):m.boxes([(-.8,-.2+i*.14,.42,.8,-.09+i*.14,.46) for i in range(3)]+[(-.8,-.27,.58+i*.15,.8,-.23,.69+i*.15) for i in range(2)],col,WOOD,.2,.9);m.boxes([(s-.04,-.26,0,s+.04,.22,.42) for s in(-.6,.6)]+[(s-.04,-.29,.42,s+.04,-.25,.86) for s in(-.6,.6)],(50,54,56))
def dumpster(m,x,y,rot,rng):
    c=pick(rng,[(60,120,70),(150,154,156),(60,120,70)])
    with m.at(x,y,0,rot):
        extrude(m,[(-.52,.25),(.52,.25),(.64,1.12),(-.64,1.12)],-.62,.62,c,PAINT,rng.random(),.9);m.lathe([(.66,0),(.60,.2),(.42,.36),(.0,.42)],0,0,1.12,14,c,PAINT,sx=1.,sy=1.);m.boxes([(i*.4-.06,j*.45-.06,0,i*.4+.06,j*.45+.06,.25) for i in(-1,1) for j in(-1,1)],(30,30,32))
        for _ in range(int(rng.integers(1,5))):m.ball(rng.uniform(-1.1,1.1),rng.uniform(.75,1.05),.18,.22,.2,.2,pick(rng,[(30,30,34),(40,70,140),(230,230,230)]),n=8,k=5)
def busstop(m,x,y,rot):
    with m.at(x,y,0,rot):
        c=(60,90,140);m.boxes([(a-.04,b-.04,0,a+.04,b+.04,2.4) for a in(-1.7,1.7) for b in(-.65,.65)],c,f='XxYy');m.box(-1.95,-.85,2.4,1.95,.95,2.5,(200,206,210),PAINT);m.box(-1.7,-.67,.3,1.7,-.64,2.1,(150,190,200),GLASS,par=.3);m.box(-1.3,-.55,.42,1.3,-.15,.48,(170,110,60),WOOD);m.boxes([(s-.03,-.5,0,s+.03,-.2,.42) for s in(-1,1)],(70,70,72))
def umbrella(m,x,y,rng,r=1.35,h=2.3,c=None):
    c=c or pick(rng,[(200,40,40),(240,236,226),(30,110,70),(240,190,50),(40,90,160)]);m.beam((x,y,0),(x,y,h+.1),.03,(230,230,226),n=6);n=8
    for i in range(n):
        a,b=2*np.pi*i/n,2*np.pi*(i+1)/n;p=(x+r*math.cos(a),y+r*math.sin(a),h-.45);q=(x+r*math.cos(b),y+r*math.sin(b),h-.45);cc=c if i%2 or rng.random()<0 else tuple(min(255,int(v*.6+100)) for v in c);m.tri(p,q,(x,y,h+.1),cc,FABRIC,seed=.2);m.quad(p,q,(q[0],q[1],q[2]-.14),(p[0],p[1],p[2]-.14),cc,FABRIC,seed=.2)
def teatable(m,x,y,rng,cloth=None,n=None,w=.8,seat='stool'):
    table(m,x,y,0,w=w,cloth=cloth or pick(rng,['check',(40,110,70),'check',(236,230,214)]))
    for _ in range(3):a,b=rng.uniform(-.25,.25,2);m.cyl((x+a,y+b,.735),(x+a,y+b,.83),.03,(170,50,20),PAINT,6);m.cyl((x+a,y+b,.732),(x+a,y+b,.74),.06,(240,240,240),DIFF,8)
    for i,(a,b,r) in enumerate(((.72,0,180),(-.72,0,0),(0,.72,270),(0,-.72,90))):
        a+=rng.normal(0,.05);b+=rng.normal(0,.05)
        if seat=='stool':stool(m,x+a,y+b,0,pick(rng,[(150,96,54),(134,84,48)]))
        else:chair(m,x+a,y+b,0,r,(240,240,236))
        if rng.random()<(.62 if n is None else n):person(m,x+a,y+b,r+rng.uniform(-15,15),rng,rng.choice(['amca','amca','man','man2']),sit=True)
TARP=[(40,100,180),(200,50,44),(236,232,220),(236,150,40),(60,140,90),(230,200,70),(150,170,190),(180,60,110)]
def stall(m,x,y,rot,rng,w=3.2,d=2.6,c=None,h=2.5):
    """weekly market stall"""
    with m.at(x,y,0,rot):
        c=c or pick(rng,TARP);st=.32 if rng.random()<.35 else 0.;hs=[h+rng.uniform(-.1,.25) for _ in range(4)];P=[(-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2)];m.beams([(*p,0) for p in P],[(*p,q) for p,q in zip(P,hs)],.035,(150,120,84),WOOD);k=6;gx=np.linspace(-w/2-.25,w/2+.25,k+1);gy=np.linspace(-d/2-.25,d/2+.25,k+1);sd=rng.random();sg=rng.uniform(.12,.3)
        def Z(i,j):
            u,v=i/k,j/k;z=(hs[0]*(1-u)+hs[1]*u)*(1-v)+(hs[3]*(1-u)+hs[2]*u)*v;return z-sg*math.sin(math.pi*u)*math.sin(math.pi*v)*1.3+.05*math.sin(i*2.1+sd*9)*math.cos(j*1.7)
        for i in range(k):
            for j in range(k):m.quad((gx[i],gy[j],Z(i,j)),(gx[i+1],gy[j],Z(i+1,j)),(gx[i+1],gy[j+1],Z(i+1,j+1)),(gx[i],gy[j+1],Z(i,j+1)),c,FABRIC,[(gx[i]+9,gy[j]),(gx[i+1]+9,gy[j]),(gx[i+1]+9,gy[j+1]),(gx[i]+9,gy[j+1])],sd,st)
        for i in range(k):m.quad((gx[i],gy[-1],Z(i,k)),(gx[i+1],gy[-1],Z(i+1,k)),(gx[i+1],gy[-1]+.04,Z(i+1,k)-.22),(gx[i],gy[-1]+.04,Z(i,k)-.22),c,FABRIC,[(gx[i]+9,0),(gx[i+1]+9,0),(gx[i+1]+9,.2),(gx[i]+9,.2)],sd,st)
        # goods on sloped tables in front
        kk=int(w/.56);t=rng.random()
        if t<.72:
            pr=[pick(rng,PROD) for _ in range(kk)]
            for i in range(kk):
                for j,(b,z) in enumerate(((d/2+.30,.42),(d/2-.12,.62),(d/2-.54,.82))):crate(m,-w/2+.3+i*.56,b,z,pr[i] if rng.random()<.8 else pick(rng,PROD),rng,w=.54,d=.42,h=.20);m.box(-w/2+.05+i*.56,b-.2,0,-w/2+.57+i*.56,b+.2,z,(110,84,56),WOOD,seed=.1*i,par=.14)
        else:
            m.box(-w/2+.05,d/2-.75,0,w/2-.05,d/2+.35,.78,(236,232,220),FABRIC)
            for _ in range(26):a,b=rng.uniform(-w/2+.2,w/2-.2),rng.uniform(d/2-.65,d/2+.25);m.box(a-.18,b-.13,.78,a+.18,b+.13,.78+rng.uniform(.06,.24),pick(rng,CLOTH),FABRIC,seed=rng.random())
            m.beam((-w/2,d/2-.9,2.0),(w/2,d/2-.9,2.0),.02,(120,120,120));laundry(m,-w/2+.1,w/2-.1,d/2-.9,2.0,rng,(.6,1.1))
        person(m,rng.uniform(-.8,.8),-.1,90,rng,rng.choice(['man','amca','teyze']));
def gwall(m,p,q,h,rng,kind='briq',cap=True,gate=None,th=.2,col=None):
    """garden wall from p to q; gate=(t, width)"""
    p,q=np.array(p,float),np.array(q,float);L=np.linalg.norm(q-p);a=math.degrees(math.atan2(q[1]-p[1],q[0]-p[0]));sd=rng.random();MT={'briq':(BRIQ,(168,164,154)),'stone':(RUBBLE,(172,160,140)),'plaster':(PLASTER,col or(232,226,212)),'brick':(BRICK,(184,94,60))}[kind]
    with m.at(p[0],p[1],0,a):
        segs=[(0,L)];
        if gate:
            t,w=gate;g0=t*L-w/2;segs=[(0,g0),(g0+w,L)];gc=pick(rng,[(60,110,150),(70,120,80),(130,60,44),(90,96,100)])
            for u in(g0-.18,g0+w+.18):m.cbox(u,0,0,.36,.36,h+.35,(206,196,176),PLASTER,seed=sd,par=.7);m.cbox(u,0,h+.35,.46,.46,.08,(180,174,162))
            m.boxes([(g0+.02,-.03,.12,g0+w/2-.02,.03,h+.15),(g0+w/2+.02,-.03,.12,g0+w-.02,.03,h+.15)],gc,CORR if rng.random()<.5 else PAINT,sd,.4)
        for s,e in segs:
            if e-s<.1:continue
            m.box(s,-th/2,0,e,th/2,h,MT[1],MT[0],sd,.8)
            if cap:m.box(s-.02,-th/2-.05,h,e+.02,th/2+.05,h+.07,(186,178,164) if kind!='stone' else(150,140,124),CONC,sd,.6)
def fence(m,p,q,h=1.2,col=(110,112,108),post=2.2,rails=3,mesh=False,pc=(190,184,172)):
    p,q=np.array(p,float),np.array(q,float);L=np.linalg.norm(q-p);n=max(1,round(L/post));T=[p+(q-p)*i/n for i in range(n+1)];m.beams([(*t,0) for t in T],[(*t,h) for t in T],.05,pc,CONC,par=.3);zs=np.linspace(.25,h-.08,rails);m.beams([(*p,z) for z in zs],[(*q,z) for z in zs],.013 if mesh else .025,col)
    if mesh:k=int(L/.28);S=[p+(q-p)*(i+.5)/k for i in range(k)];d=(q-p)/k*1.0;m.beams([(*(s-d*1.4),.12) for s in S]+[(*(s+d*1.4),.12) for s in S],[(*(s+d*1.4),h-.05) for s in S]+[(*(s-d*1.4),h-.05) for s in S],.008,col,n=3)
def ironfence(m,p,q,h=1.5,col=(40,50,46),base=.45):
    p,q=np.array(p,float),np.array(q,float);L=np.linalg.norm(q-p);a=math.degrees(math.atan2(q[1]-p[1],q[0]-p[0]))
    with m.at(p[0],p[1],0,a):
        m.box(0,-.13,0,L,.13,base,(206,194,168),STONE,.3,.5);k=max(1,round(L/3));m.boxes([(i*L/k-.16,-.16,0,i*L/k+.16,.16,h+.15) for i in range(k+1)],(214,202,176),STONE,.2,.4);u=np.arange(.15,L,.16);m.boxes([(x-.013,-.013,base,x+.013,.013,h) for x in u],col,f='XxY');m.boxes([(0,-.02,z-.02,L,.02,z+.02) for z in(base+.15,h-.12)],col)
def woodpile(m,x,y,rot,rng,w=2.6,h=1.2):
    with m.at(x,y,0,rot):
        r=.085
        for j in range(int(h/(r*1.8))):
            for i in range(int(w/(2*r))-(j%2)):m.cyl((i*2*r+r*(j%2),-.25+rng.uniform(-.04,.04),r+j*r*1.78),(i*2*r+r*(j%2),.25+rng.uniform(-.04,.04),r+j*r*1.78),r*rng.uniform(.85,1.),vary(rng,(168,124,80),16),DIFF,6)
def bales(m,x,y,rot,rng,n=(4,2,2)):
    with m.at(x,y,0,rot):
        for k in range(n[2]):
            for i in range(n[0]-k):
                for j in range(n[1]):m.box(i*1.05+k*.5,j*.55,k*.45,i*1.05+1.0+k*.5,j*.55+.52,k*.45+.43,vary(rng,(206,184,122),8),STRAW,rng.random())
def pile(m,x,y,r,h,col,mat=DIFF,par=.05,rng=None): m.lathe([(r,0),(r*.72,h*.35),(r*.38,h*.78),(.05,h)],x,y,0,18,col,mat,par=par,seed=.3)
def roundbale(m,x,y,rot):
    with m.at(x,y,0,rot):m.cyl((0,-.6,.65),(0,.6,.65),.65,(208,186,124),STRAW,18)
def fountain(m,x,y,r=5.):
    with m.at(x,y):
        m.lathe([(r+.35,0),(r+.35,.55),(r-.05,.55),(r-.05,.30)],0,0,0,40,(226,216,196),SMOOTHPL,par=.2);m.lathe([(r-.05,.36),(0,.36)],0,0,0,40,(90,150,160),WATER);m.lathe([(1.5,.3),(1.5,.8),(.45,.95),(.35,1.7),(1.15,1.95),(1.2,2.05),(.3,2.0),(.22,2.7),(.55,2.85),(.1,2.9)],0,0,0,24,(232,224,206),SMOOTHPL,par=.2)
        rg=np.random.default_rng(5);P0=[];P1=[]
        for a in np.linspace(0,2*np.pi,20,endpoint=False):
            v=rg.uniform(.9,1.1);t=np.linspace(0,1,8);pr=[(math.cos(a)*(r*.80-1.9*v*q),math.sin(a)*(r*.80-1.9*v*q),.4+3.9*q*(1-q)*1.0) for q in t];P0+=pr[:-1];P1+=pr[1:]
        for a in np.linspace(0,2*np.pi,9,endpoint=False):
            t=np.linspace(0,1,7);pr=[(math.cos(a)*.75*q,math.sin(a)*.75*q,2.85+2.0*q-3.0*q*q) for q in t];P0+=pr[:-1];P1+=pr[1:]
        m.beams(P0,P1,.030,(236,244,248),FABRIC,n=4)

# ---------- set pieces ----------
def bride(m,x,y,rot,rng):
    with m.at(x,y,0,rot,sc=1.13):
        w=(250,248,244);m.lathe([(.62,.0),(.50,.35),(.30,.75),(.17,1.0)],0,0,0,16,w,FABRIC);m.lathe([(.165,.95),(.155,1.15),(.18,1.36),(.09,1.46),(.06,1.55)],0,0,0,12,w,sx=.75,sy=1.1);sk=SKIN[0];m.beams([(0,-.2,1.4),(0,.2,1.4)],[(.1,-.32,1.1),(.1,.32,1.1)],.045,sk,n=6);m.beams([(.1,-.32,1.1),(.1,.32,1.1)],[(.26,-.12,1.08),(.26,.12,1.08)],.04,sk,n=6);m.ball(0,0,1.68,.105,.092,.125,sk,n=12,k=8);m.ball(-.03,0,1.70,.125,.11,.13,(60,40,28),n=10,k=6,t0=-10);m.lathe([(.30,.75),(.22,1.2),(.13,1.75),(.02,1.84)],-.10,0,0,12,w,FABRIC,a0=100,a1=260);leaves(m,[(.30,0,1.10)],[.10],30,.07,(220,60,90),rng,mat=DIFF)
def simitci(m,x,y,rot,rng,col=(200,40,36)):
    with m.at(x,y,0,rot):
        m.box(-.75,-.4,.45,.75,.4,.95,col,PAINT,.2,.2);m.box(-.77,-.42,.95,.77,.42,1.0,(236,232,222));m.boxes([(a-.02,b-.02,1.0,a+.02,b+.02,2.05) for a in(-.72,.72) for b in(-.37,.37)],(220,222,224),f='XxYy');m.quad((-.7,.38,1.0),(.7,.38,1.0),(.7,.38,1.6),(-.7,.38,1.6),(150,180,190),GLASS,par=.2);m.box(-.68,-.3,1.0,.68,.3,1.45,(196,140,70),HEAP,par=.10);m.quad((-1.0,-.65,2.15),(1.0,-.65,2.15),(1.0,.7,1.98),(-1.0,.7,1.98),col,FABRIC,seed=.3,par=.25)
        for q in(-.45,.45):
            for s in(-.44,.44):m.cyl((q,s-.03,.3),(q,s+.03,.3),.3,(40,40,42),DIFF,12);m.cyl((q,s-.035,.3),(q,s+.035,.3),.22,(210,190,120),METAL,10)
def monument(m,x,y):
    st=(220,212,194)
    with m.at(x,y):
        for i in range(3):m.cbox(0,0,i*.2,4.6-i*.8,4.6-i*.8,.2,(210,200,180),STONE,par=.2)
        m.cbox(0,0,.6,1.7,1.7,.35,st,STONE);m.cbox(0,0,.95,1.35,1.35,2.1,st,STONE,par=.2);m.cbox(0,0,3.05,1.6,1.6,.2,st);m.boxes([(-.5,.67,1.4,.5,.70,2.5),(.67,-.5,1.4,.70,.5,2.5)],(120,92,56),METAL)
        b=(112,92,62)
        with m.at(0,0,3.25,55,sc=1.5):
            m.beams([(0,-.09,.9),(0,.09,.9)],[(.05,-.11,0),(-.05,.11,0)],.09,b,METAL,8);m.lathe([(.27,.45),(.22,.8),(.17,1.0),(.20,1.36),(.10,1.48),(.05,1.55)],0,0,0,14,b,METAL,sx=.75,sy=1.1);m.ball(0,0,1.67,.10,.095,.125,b,METAL,n=12,k=8);m.beams([(0,-.2,1.38),(.10,-.32,1.12),(0,.2,1.38),(.04,.27,1.1)],[(.10,-.32,1.12),(.38,-.36,1.30),(.04,.27,1.1),(.06,.24,.85)],.05,b,METAL,6)
def playground(m,x,y,rng):
    with m.at(x,y):
        c1,c2,c3=(210,40,40),(40,100,190),(240,196,40)
        m.beams([(0,a,0) for a in(-.9,.9)]+[(3.2,a,0) for a in(-.9,.9)],[(0,0,2.4)]*2+[(3.2,0,2.4)]*2,.05,c2);m.beam((0,0,2.4),(3.2,0,2.4),.05,c2)
        for i,q in enumerate((.9,2.2)):s=[.5,-.6][i];m.beams([(q-.2,0,2.4),(q+.2,0,2.4)],[(q-.2,s,.55),(q+.2,s,.55)],.015,(90,90,90));m.box(q-.25,s-.14,.5,q+.25,s+.14,.55,(60,60,60))
        person(m,.9,.5,90,rng,'kid',sit=True,z=.42)
        with m.at(6,0):
            m.boxes([(a-.04,b-.04,0,a+.04,b+.04,2.9) for a in(0,1.1) for b in(-.55,.55)],c1,f='XxYy');m.box(-.05,-.6,1.45,1.15,.6,1.52,c3);m.gable(0,-.55,1.1,.55,2.9,.5,.12,c2,wall=None,mat=PAINT);m.quad((1.15,-.3,1.5),(3.4,-.3,.25),(3.4,.3,.25),(1.15,.3,1.5),c3,PAINT);m.quad((1.15,-.3,1.5),(3.4,-.3,.25),(3.4,-.3,.5),(1.15,-.3,1.75),c1,PAINT);m.quad((1.15,.3,1.5),(3.4,.3,.25),(3.4,.3,.5),(1.15,.3,1.75),c1,PAINT);m.beams([(-.9,q,0) for q in(-.3,.3)],[(0,q,1.5) for q in(-.3,.3)],.03,c2);m.beams([(-.9+.9*t,-.3,1.5*t) for t in(.2,.4,.6,.8)],[(-.9+.9*t,.3,1.5*t) for t in(.2,.4,.6,.8)],.025,c2)
        m.beam((2.0,3.4,.55),(5.0,3.4,.75),.07,c1);m.cbox(3.5,3.4,0,.3,.3,.62,c2);person(m,2.2,3.4,0,rng,'kid',sit=True,z=.28);person(m,4.8,3.4,180,rng,'kid',sit=True,z=.42)
def goose(m,x,y,rot,rng):
    with m.at(x,y,0,rot,sc=1.15):w=(244,242,234);m.ball(0,0,.30,.27,.15,.15,w,n=9,k=6);m.beam((.2,0,.34),(.30,0,.66),.045,w,n=6);m.ball(.33,0,.69,.07,.05,.05,w,n=7,k=5);m.box(.37,-.025,.66,.46,.025,.70,(236,140,40));m.beams([(0,-.06,.18),(0,.06,.18)],[(.03,-.06,0),(.03,.06,0)],.015,(236,140,40))
def track(m,x0,x1,y,rng):
    X=np.arange(x0,x1,.68);m.boxes([(x-.12,y-1.25,.06,x+.12,y+1.25,.17) for x in X],(112,92,74),WOOD,.3,.3,f='XxYyZ');m.boxes([(x0,y+s-.04,.17,x1,y+s+.04,.31) for s in(-.75,.75)],(146,112,90),METAL)
def wagon(m,x,y,rng,kind='box',L=11.5,col=None):
    with m.at(x,y,.0):
        for q in(-L/2+1.9,L/2-1.9):
            m.box(q-1.1,-.95,.55,q+1.1,.95,.95,(50,46,44))
            for p in(-.75,.75):
                for s in(-.78,.78):m.cyl((q+p,s-.06,.75),(q+p,s+.06,.75),.44,(60,56,54),METAL,14)
        m.box(-L/2,-1.3,.95,L/2,1.3,1.2,(56,50,46));m.boxes([(s*(L/2)-.1,p-.2,.95,s*(L/2+.45)+.1*s,p+.2,1.15) if s>0 else(-L/2-.45,p-.2,.95,-L/2,p+.2,1.15) for s in(-1,1) for p in(-.75,.75)],(40,38,38))
        if kind=='box':
            c=col or pick(rng,[(134,62,44),(120,56,42),(110,92,70)]);m.box(-L/2+.05,-1.35,1.2,L/2-.05,1.35,3.7,c,CORR,rng.random(),.35);m.quad((-L/2+.05,1.37,1.2),(L/2-.05,1.37,1.2),(L/2-.05,1.37,3.7),(-L/2+.05,1.37,3.7),c,CORR,[(0,0),(L,0),(L,2.5),(0,2.5)],.4,.35);m.quad((-1.2,1.42,1.25),(1.2,1.42,1.25),(1.2,1.42,3.6),(-1.2,1.42,3.6),tuple(int(v*.85) for v in c),WOOD,par=.3)
            t=np.linspace(-1,1,7);R=[(q*1.42,3.7+.45*(1-q*q)) for q in t];[m.quad((-L/2,a[0],a[1]),(L/2,a[0],a[1]),(L/2,b[0],b[1]),(-L/2,b[0],b[1]),(150,144,136),CORR,[(0,0),(L,0),(L,.5),(0,.5)],.2,.3) for a,b in zip(R[:-1],R[1:])]
        elif kind=='tank':
            c=col or(60,62,66);m.cyl((-L/2+.4,0,2.45),(L/2-.4,0,2.45),1.22,c,PAINT,22,par=.7);m.cyl((0,0,3.6),(0,0,4.0),.4,c,PAINT,12);m.boxes([(q-.12,-1.24,1.2,q+.12,1.24,1.9) for q in(-3.6,3.6)],(70,64,60))
        else:
            c=col or(150,100,60);m.boxes([(-L/2,-1.35,1.2,L/2,-1.27,2.6),(-L/2,1.27,1.2,L/2,1.35,2.6),(-L/2,-1.35,1.2,-L/2+.08,1.35,2.6),(L/2-.08,-1.35,1.2,L/2,1.35,2.6)],c,CORR,.3,.5);m.box(-L/2+.1,-1.2,1.2,L/2-.1,1.2,2.45,(196,168,112),HEAP,par=.06)
def loco(m,x,y,rng):
    c=(186,44,40);w=(236,232,222)
    with m.at(x,y):
        L=13.
        for q in(-3.8,3.8):
            m.box(q-1.7,-1.0,.5,q+1.7,1.0,1.0,(44,42,42))
            for p in(-1.2,0,1.2):
                for s in(-.78,.78):m.cyl((q+p,s-.06,.78),(q+p,s+.06,.78),.48,(60,58,58),METAL,14)
        m.box(-L/2,-1.4,1.0,L/2,1.4,1.4,(60,58,58));m.box(-L/2+.6,-1.05,1.4,L/2-4.4,1.05,3.5,c,PAINT,.2,.5);m.box(L/2-4.4,-1.38,1.4,L/2-1.6,1.38,4.0,w,PAINT,.2,.4);m.box(L/2-1.6,-1.0,1.4,L/2-.3,1.0,2.6,c,PAINT,.2,.5);m.box(L/2-4.6,-1.45,4.0,L/2-1.4,1.45,4.12,c,PAINT);m.box(-L/2+.6,-1.07,2.2,L/2-4.4,1.07,2.5,w,PAINT,f='XxYy');m.box(L/2-4.42,-1.40,1.4,L/2-1.58,1.40,2.1,c,PAINT,f='XxYy')
        for s in(-1,1):
            for a in(L/2-4.1,L/2-2.9):quadpane(m,((a,s*1.41,2.5),(a+.95,s*1.41,2.5),(a+.95,s*1.41,3.5),(a,s*1.41,3.5)))
        quadpane(m,((L/2-1.59,-1.1,2.8),(L/2-1.59,1.1,2.8),(L/2-1.59,1.1,3.6),(L/2-1.59,-1.1,3.6)))
        for a in np.arange(-L/2+1.2,L/2-5.2,1.1):m.boxes([(a,-1.08,2.65,a+.8,1.08,3.3)],(60,60,62),f='Yy')
        m.cyl((-2,0,3.5),(-2,0,3.95),.25,(50,50,52),DIFF,10);m.beams([(-L/2,s*1.35,2.3) for s in(-1,1)],[(L/2-4.4,s*1.35,2.3) for s in(-1,1)],.025,w)
def pitch(m,x0,y0,x1,y1,rng,h=3.6):
    g=(70,110,80);P=[(x0,y0),(x1,y0),(x1,y1),(x0,y1)]
    for a,b in zip(P,P[1:]+P[:1]):
        L=math.dist(a,b);k=round(L/3.2);T=[(a[0]+(b[0]-a[0])*i/k,a[1]+(b[1]-a[1])*i/k) for i in range(k+1)];m.beams([(*t,0) for t in T],[(*t,h) for t in T],.04,g);
        for z in(.1,h/2,h):m.beam((*a,z),(*b,z),.03,g)
        k=int(L/.5);d=((b[0]-a[0])/k,(b[1]-a[1])/k);S=[(a[0]+d[0]*i,a[1]+d[1]*i) for i in range(k)];m.beams([(*s,.1) for s in S]+[(s[0]+d[0],s[1]+d[1],.1) for s in S],[(s[0]+d[0]*1.0,s[1]+d[1],h) for s in S]+[(*s,h) for s in S],.009,(120,150,130),n=3)
    for p in P:
        q=(p[0]+(-.4 if p[0]==x0 else .4),p[1]);m.cyl((*q,0),(*q,8.5),.09,(150,154,156),METAL,8,r1=.06);s=(1 if p[0]==x0 else -1);m.box(q[0]-.1,q[1]-.7,8.2,q[0]+.25*s,q[1]+.7,8.75,(236,238,240))
    xm=(x0+x1)/2
    for y,s in((y0+1.,-1),(y1-1.,1)):
        m.beams([(xm-1.6,y,0),(xm+1.6,y,0),(xm-1.6,y,2.0)],[(xm-1.6,y,2.0),(xm+1.6,y,2.0),(xm+1.6,y,2.0)],.06,(246,246,246),n=6);m.beams([(xm-1.6+i*.32,y,2.0) for i in range(11)],[(xm-1.6+i*.32,y+s*.8,0) for i in range(11)],.01,(230,230,230),n=3)
def hoop(m,x,y,rot):
    with m.at(x,y,0,rot):m.beams([(0,0,0),(0,0,3.0)],[(0,0,3.0),(.9,0,3.5)],.08,(60,90,150));m.box(.85,-.9,2.95,.92,.9,4.0,(244,244,244));a=np.linspace(0,2*np.pi,13);m.beams([(1.2+.24*math.cos(t),.24*math.sin(t),3.1) for t in a[:-1]],[(1.2+.24*math.cos(t),.24*math.sin(t),3.1) for t in a[1:]],.02,(230,90,40))
def sunflowers(m,P,rng,h=1.6,sun=(-.36,.62,.70)):
    P=np.asarray(P,F).reshape(-1,2);n=len(P)
    if n==0:return
    H=h*(.85+.3*rng.random(n));B=np.concatenate([P,np.zeros((n,1))],1);T=np.concatenate([P+rng.normal(0,.05,(n,2)),H[:,None]],1);m.beams(B,T,.022,(120,140,76),n=3);k=7;C=np.repeat(P,k,0);z=np.tile(np.linspace(.28,.88,k),n)*np.repeat(H,k);a=rng.uniform(0,6.283,n*k);d=np.stack([np.cos(a),np.sin(a)],1);s=np.stack([-np.sin(a),np.cos(a)],1);A=np.concatenate([C,z[:,None]],1);B1=np.concatenate([C+d*.26+s*.19,(z+.05)[:,None]],1);B2=np.concatenate([C+d*.26-s*.19,(z+.05)[:,None]],1);D=np.concatenate([C+d*.54,(z-.08)[:,None]],1);m.add(np.concatenate([np.stack([A,B1,B2],1),np.stack([B1,D,B2],1)]),None,(130,156,80),GRASS,rng.random(2*n*k))
    f=np.array(sun)/np.linalg.norm(sun);N=f+rng.normal(0,.16,(n,3));N/=np.linalg.norm(N,axis=1,keepdims=True);u=np.cross(N,[0,0,1.]);u/=np.linalg.norm(u,axis=1,keepdims=True);v=np.cross(u,N);q=9;an=np.arange(q+1)*2*np.pi/q;c=T+N*.05
    for rr,col,o in((.21,(240,186,34),0.),(.095,(84,54,30),.025)):
        E=c[:,None]+N[:,None]*o+(u[:,None]*np.cos(an)[None,:,None]+v[:,None]*np.sin(an)[None,:,None])*rr;K=np.broadcast_to((c+N*(o+.01))[:,None],(n,q,3));m.add(np.stack([K,E[:,:-1],E[:,1:]],2).reshape(-1,3,3),None,col,DIFF,.3)
def vegrow(m,x0,x1,y,rng,kind=None,step=.55):
    kind=kind if kind is not None else int(rng.integers(0,4));X=np.arange(x0,x1,step);n=len(X)
    if n==0:return
    if kind==0:
        m.beams([(x,y,0) for x in X],[(x,y,1.1) for x in X],.014,(170,140,96),n=3);leaves(m,[(x,y,.5) for x in X],[.32]*n,34,.14,(118,146,72),rng,sq=1.5);leaves(m,[(x,y,.45) for x in X],[.32]*n,4,.09,(210,50,34),rng,mat=DIFF,sq=1.2)
    elif kind==1:leaves(m,[(x,y,.16) for x in X],[.24]*n,34,.18,(150,176,120),rng,sq=.8,shell=.7)
    elif kind==2:leaves(m,[(x,y,.24) for x in X],[.26]*n,30,.12,(104,136,64),rng,sq=1.);leaves(m,[(x,y,.26) for x in X],[.27]*n,3,.09,(196,60,40),rng,mat=DIFF)
    else:grass(m,np.stack([X,np.full(n,y)],1),rng,h=.45,col=(120,152,72),k=9,sp=.06,w=.02)

def harvester(m,x,y,rot,rng,col=(214,70,44)):
    with m.at(x,y,0,rot):
        extrude(m,[(1.4,1.05),(1.4,2.5),(.7,3.2),(-2.7,3.2),(-3.5,2.2),(-3.7,1.35),(-2.9,.95)],-1.25,1.25,col,PAINT,.3,.6);m.boxes([(-2.5,-1.1,3.2,.2,-1.0,3.7),(-2.5,1.0,3.2,.2,1.1,3.7),(-2.5,-1.1,3.2,-2.4,1.1,3.7),(.1,-1.1,3.2,.2,1.1,3.7)],col,PAINT);m.box(-2.4,-1.,3.2,.1,1.,3.55,(206,172,100),HEAP,par=.05);m.box(-3.72,-1.27,1.9,1.42,1.27,2.12,(240,236,224),PAINT,f='Yy')
        m.box(1.35,-.95,1.95,2.55,.95,3.55,(236,234,226),PAINT);m.box(1.25,-1.05,3.55,2.75,1.05,3.68,(236,234,226),PAINT);quadpane(m,((2.56,-.85,2.15),(2.56,.85,2.15),(2.56,.85,3.45),(2.56,-.85,3.45)))
        for q in(-1,1):quadpane(m,((1.45,q*.96,2.15),(2.45,q*.96,2.15),(2.45,q*.96,3.45),(1.45,q*.96,3.45)));wheel(m,1.0,q*1.45,.92,.55,(236,200,60));wheel(m,-2.7,q*1.05,.55,.32,(236,200,60));m.cyl((2.7,q*.7,3.75),(2.74,q*.7,3.75),.1,(250,246,220),METAL,8)
        extrude(m,[(1.4,1.0),(1.5,1.9),(3.3,1.0),(3.3,.45)],-.6,.6,col,PAINT,.3,.6);W=2.9;m.box(3.2,-W,.35,3.35,W,1.35,(70,110,70),PAINT,.2,.5);m.box(3.2,-W,.22,4.3,W,.36,(150,150,148),METAL);m.boxes([(3.2,q-.05,.25,4.7,q+.05,1.1) for q in(-W,W)],(70,110,70),PAINT);m.cyl((3.65,-W+.05,.62),(3.65,W-.05,.62),.24,(160,160,158),METAL,10);c=(4.35,1.15);an=np.arange(6)*np.pi/3+.3;R=.60
        m.beams([(c[0]+R*math.cos(a),-W+.1,c[1]+R*math.sin(a)) for a in an],[(c[0]+R*math.cos(a),W-.1,c[1]+R*math.sin(a)) for a in an],.045,(226,190,60));S=[-W+.1,-W/2,0,W/2,W-.1];m.beams([(c[0],s,c[1]) for s in S for a in an],[(c[0]+R*math.cos(a),s,c[1]+R*math.sin(a)) for s in S for a in an],.03,(210,176,60));m.beam((c[0],-W,c[1]),(c[0],W,c[1]),.06,(120,120,120));m.beams([(3.3,q,1.3) for q in(-W,W)],[(c[0],q,c[1]) for q in(-W,W)],.04,(120,120,120))
        m.cyl((-.6,1.35,3.1),(-4.3,1.75,3.6),.17,col,PAINT,10);m.boxes([(1.5,.98,z,2.0,1.35,z+.05) for z in(.7,1.1,1.5,1.9)],(120,120,120));person(m,1.75,0,0,rng,'man',sit=True,z=2.05)
def plough(m,x,y,rot):
    with m.at(x,y,0,rot):
        m.beam((-1.2,0,.75),(-3.1,.0,.62),.06,(60,90,150))
        for i in range(4):q=-.75+i*.5;m.beam((-1.5-i*.42,q,.68),(-1.7-i*.42,q,.05),.05,(70,72,76));m.quad((-1.6-i*.42,q-.02,.38),(-2.0-i*.42,q+.24,.34),(-1.95-i*.42,q+.26,.0),(-1.55-i*.42,q,.0),(150,152,156),METAL)
        m.beam((-1.4,-.8,.68),(-3.1,.85,.68),.05,(60,90,150))
def stork(m,x,y,z,rot,rng,s=1.):
    with m.at(x,y,z,rot,sc=s):
        w=(246,244,236);k=(34,32,34);r=(214,60,36);m.beams([(0,-.05,0),(.02,.05,0)],[(0,-.05,.5),(0,.05,.5)],.016,r,n=4);m.ball(0,0,.62,.24,.11,.13,w,n=9,k=6);m.ball(-.17,0,.60,.18,.10,.08,k,n=8,k=5);m.beams([(.18,0,.68),(.27,0,.86)],[(.27,0,.86),(.25,0,1.05)],.035,w,n=6);m.ball(.27,0,1.08,.06,.045,.045,w,n=7,k=5);m.beam((.31,0,1.08),(.56,0,1.02),.018,r,n=5,r1=.005)
def nest(m,x,y,z,rng):
    m.lathe([(.35,-.05),(.72,.15),(.80,.36),(.62,.46),(.40,.36),(0,.34)],x,y,z,16,(132,108,80),BARK,seed=.4);n=70;a=rng.uniform(0,6.283,n);t=a+1.57+rng.normal(0,.35,n);R=rng.uniform(.55,.8,n);P=np.stack([x+np.cos(a)*R,y+np.sin(a)*R,z+rng.uniform(.1,.45,n)],1);d=np.stack([np.cos(t),np.sin(t),rng.normal(0,.15,n)],1)*.38;m.beams(P-d,P+d,.014,(112,90,66),n=3);stork(m,x+.1,y-.15,z+.36,-20,rng,1.15);stork(m,x-.2,y+.25,z+.36,150,rng,1.15)
def cesme(m,x,y,rot):
    """old street fountain, front on +y"""
    with m.at(x,y,0,rot):
        c=(212,198,168);m.box(-1.5,-.45,0,1.5,.45,2.7,c,STONE,.3,.5);m.box(-1.65,-.6,2.7,1.65,.6,2.9,(224,212,188));m.gable(-1.5,-.45,1.5,.45,2.9,.45,.12,(168,106,80),.3,.6,wall=(c,STONE,.3,.4))
        n=16;t=np.linspace(0,np.pi,n+1);X=np.cos(t)*.85;Zq=1.35+np.sin(t)*.95;P=[(.85,.35)]+list(zip(X,Zq))+[(-.85,.35)];m.add([[(0,.462,1.2),(a[0],.462,a[1]),(b_[0],.462,b_[1])] for a,b_ in zip(P[:-1],P[1:])],[[(0,1.2),a,b_] for a,b_ in zip(P[:-1],P[1:])],(150,138,116),STONE,.7,.5);m.beams([(a[0],.47,a[1]) for a in P[:-1]],[(b_[0],.47,b_[1]) for b_ in P[1:]],.05,(230,220,198))
        texq(m,(-.35,.475,1.65),(.35,.475,1.65),(.35,.475,1.88),(-.35,.475,1.88),'s19');m.beam((0,.45,1.05),(0,.66,1.02),.035,(200,160,70),METAL,6);m.boxes([(-1.0,.45,0,1.0,1.15,.18),(-1.0,1.05,.18,1.0,1.15,.55),(-1.0,.45,.18,-.9,1.05,.55),(.9,.45,.18,1.0,1.05,.55)],(204,192,166),STONE,.3,.3);m.quad((-.9,.45,.45),(.9,.45,.45),(.9,1.05,.45),(-.9,1.05,.45),(90,120,120),WATER)

def flystork(m,x,y,z,rot,rng,bank=0.):
    with m.at(x,y,z,rot,sc=1.25):
        w=(248,246,238);k=(32,30,32);r=(214,60,36);m.ball(0,0,0,.34,.12,.12,w,n=10,k=6);m.beam((.28,0,.02),(.62,0,.03),.045,w,n=6,r1=.03);m.ball(.65,0,.03,.06,.045,.045,w,n=7,k=5);m.beam((.69,0,.03),(.95,0,.0),.02,r,n=5,r1=.005);m.beams([(-.3,-.03,0),(-.3,.03,0)],[(-.75,-.03,-.03),(-.75,.03,-.03)],.014,r,n=4);m.quad((-.25,-.1,.02),(-.25,.1,.02),(-.52,.14,.02),(-.52,-.14,.02),k)
        for s in(-1,1):
            f=.10+bank*s;m.quad((.20,s*.08,.05),(.22,s*.62,.05+f),(-.10,s*.62,.05+f),(-.20,s*.08,.05),w);m.quad((-.10,s*.62,.05+f),(-.20,s*.08,.05),(-.33,s*.10,.05),(-.24,s*.62,.05+f),k);m.quad((.22,s*.62,.05+f),(.12,s*1.05,.05+f*1.5),(-.10,s*1.10,.05+f*1.5),(-.24,s*.62,.05+f),k);m.quad((.12,s*1.05,.05+f*1.5),(.02,s*1.32,.05+f*1.8),(-.12,s*1.28,.05+f*1.8),(-.10,s*1.10,.05+f*1.5),k)
