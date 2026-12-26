# The town as separate objects: every building, wall and tree on its own, in metres,
# plus the bare ground. bake.py turns them into sprites, town_ts.py into game data.
L=2.2                      # metres per game tile
src=open('scene.py').read()
exec(src[:src.index('# ================= terrain mesh')].replace('PPM=24;X0=-150.;N=7200','PPM=48/2.2;X0=-150.;N=int(300*PPM)'))
class O:
    def __init__(self,/,**k):self.__dict__.update(k)
OBJ=[];INST=[];LIBS={};GRD=[]   # single objects, instances of shared sprites, shared sprites, things drawn into the ground
@contextmanager
def ob(name,kind='prop',rect=None,typ=None,**k):
    """collect everything built inside into one object"""
    keep=(m.P,m.UV,m.C,m.S,m.R,m.NI,m.N,m.nn);m.P,m.UV,m.C,m.S,m.R,m.NI,m.N,m.nn=[],[],[],[],[],[],[],0
    q=Mesh(1)
    try:yield q
    finally:
        q.P,q.UV,q.C,q.S,q.R,q.NI,q.N,q.nn=m.P,m.UV,m.C,m.S,m.R,m.NI,m.N,m.nn
        m.P,m.UV,m.C,m.S,m.R,m.NI,m.N,m.nn=keep
        if q.P:
            if rect is None:
                V=np.concatenate(q.P).reshape(-1,3);V=V[V[:,2]<.9];a,b=V.min(0),V.max(0);rect=(a[0],a[1],b[0],b[1])
            OBJ.append(O(name=name,kind=kind,rect=tuple(float(v) for v in rect),typ=typ,mesh=q,**k))
def where(x,y,rot=0.):
    p=m.A@np.array([x,y,0],F)+m.t;return float(p[0]),float(p[1]),(math.degrees(math.atan2(m.A[1,0],m.A[0,0]))+rot)%360
def lib(key,fn,**k):
    if key not in LIBS:LIBS[key]=O(key=key,fn=fn,**k)
    return key
def inst(key,x,y,s=1.,rot=0.,**k):
    X,Y,_=where(x,y);INST.append(O(key=key,x=X,y=Y,s=s,**k))
R_=lambda k:np.random.default_rng(k)
# ---- shared sprites ----
TV=[(3.6,1.3),(4.4,1.5),(5.2,1.8),(6.0,2.1),(6.8,2.45),(7.6,2.9),(8.8,3.4)]
def tree(m,x,y,h,r,rng,white=False,fruit=None,**k):
    i=min(range(7),key=lambda i:abs(TV[i][0]-h));hv,rv=TV[i];w=1 if white else 0
    if fruit is not None and i<2:
        j={236:0,200:1,240:2}.get(fruit[0],0);key='tree_f%d'%j;lib(key,lambda q,j=j:life_tree(q,0,0,4.0,1.45,R_(40+j),fruit=[(236,150,50),(200,40,44),(240,196,90)][j]));return inst(key,x,y,min(1.1,max(.9,h/4.)))
    key='tree_%d%s'%(i,'w' if w else '');lib(key,lambda q,i=i,w=w:life_tree(q,0,0,*TV[i],R_(100+i*7+w),white=bool(w)));inst(key,x,y,min(1.09,max(.92,h/hv)))
import life
life_tree=life.tree;life_poplar=life.poplar;life_pine=life.pine;life_bush=life.bush
def poplar(m,x,y,h,rng,**k):
    V=(12.4,14.4,16.);i=min(range(3),key=lambda i:abs(V[i]-h));key='poplar_%d'%i;lib(key,lambda q,i=i:life_poplar(q,0,0,V[i],R_(200+i)));inst(key,x,y,h/V[i])
def pine(m,x,y,h,rng,r=None,**k):
    V=((3.4,.62),(6.6,1.1),(8.,2.),(9.6,2.4));i=min(range(4),key=lambda i:abs(V[i][0]-h));key='pine_%d'%i;lib(key,lambda q,i=i:life_pine(q,0,0,V[i][0],R_(220+i),r=V[i][1]));inst(key,x,y,min(1.1,max(.9,h/V[i][0])))
def bush(m,x,y,r,rng,fl=None,h=None,**k):
    if fl is None:V=(.55,.75,1.);i=min(range(3),key=lambda i:abs(V[i]-r));key='bush_%d'%i;lib(key,lambda q,i=i:life_bush(q,0,0,V[i],R_(240+i)))
    else:
        C=((214,50,70),(240,200,70),(240,240,236),(230,110,150));i=min(range(4),key=lambda i:sum(abs(a-b) for a,b in zip(C[i],fl)));key='flower_%d'%i;lib(key,lambda q,i=i:life_bush(q,0,0,.65,R_(250+i),fl=C[i]))
    inst(key,x,y,1.)
def rotlib(name,fn,step=90):
    def f(m,x,y,rot=0.,*a,**k):
        _,_,g=where(x,y,rot);q=round(g/step)*step%360;key='%s_%g'%(name,q);lib(key,lambda M,q=q:fn(M,0,0,q));inst(key,x,y)
    return f
lamp=rotlib('lamp',life.lamp);bench=rotlib('bench',life.bench,45);dumpster=rotlib('dumpster',lambda M,x,y,r:life.dumpster(M,x,y,r,R_(3)));busstop=rotlib('busstop',life.busstop)
globelamp=rotlib('globelamp',lambda M,x,y,r:life.globelamp(M,x,y),360)
simitci=rotlib('simitci',lambda M,x,y,r:life.simitci(M,x,y,r,R_(5)))
def teatable(m,x,y,rng,seat='stool',n=None,**k):
    i=int(rng.integers(0,6));key='tea_%d'%i;lib(key,lambda q,i=i:life.teatable(q,0,0,R_(300+i),n=(.5,.75,0.,.5,.25,.75)[i],seat='chair' if i%3==0 else 'stool'));inst(key,x,y)
def umbrella(m,x,y,rng,r=1.35,h=2.3,c=None):
    i=int(rng.integers(0,4));C=((200,40,40),(40,90,160),(240,190,50),(30,110,70));key='umb_%d'%i;lib(key,lambda q,i=i:life.umbrella(q,0,0,R_(1),1.5,2.5,C[i]));inst(key,x,y,1.,front=.5)
STC=[(40,100,180),(200,50,44),(236,232,220),(236,150,40),(60,140,90),(230,200,70),(150,170,190),(180,60,110),(200,50,44),(40,100,180)]
def stall(m,x,y,rot,rng,i=None,**k):
    i=int(rng.integers(0,10)) if i is None else i;key='stall_%d'%i;lib(key,lambda q,i=i:life.stall(q,0,0,0,R_(320+i),w=3.5,d=2.7,c=STC[i]));inst(key,x,y,1.,front=.2)
CARK=[('sedan',(236,236,234),0),('sedan',(150,156,162),0),('sedan',(170,34,36),0),('sedan',(34,52,92),0),('hatch',(238,238,236),0),('hatch',(60,110,170),0),('wagon',(214,204,178),0),('van',(238,238,236),0),('minibus',(238,236,226),0),('pickup',(60,110,160),0),('pickup',(196,54,46),0),('sedan',None,1),('sedan',(44,46,50),0),('wagon',(70,100,80),0)]
def carlib(i,q):key='car%d_%d'%(i,q);return lib(key,lambda M,i=i,q=q:life.car(M,0,0,q*45,R_(500+i),CARK[i][1],CARK[i][0],taxi=bool(CARK[i][2]),dust=.35))
def car(m,x,y,rot,rng,col=None,kind=None,taxi=False,**k):
    if taxi:i=11
    elif kind=='pickup':i=9+int(rng.integers(0,2))
    elif kind=='van':i=7
    elif kind=='minibus':i=8
    elif col is not None and sum(col)<160:i=12
    elif col is not None and sum(col)>640:i=0
    else:i=int(rng.choice([0,1,2,3,4,5,6,13,0,1,7]))
    inst(carlib(i,int(round(rot/45))%8),x,y)
def person(*a,**k):pass
for i in range(len(CARK)):
    for q in range(8):carlib(i,q)
for q in range(8):
    lib('tractor_%d'%q,lambda M,q=q:life.tractor(M,2.4*math.cos(q*math.pi/4),2.4*math.sin(q*math.pi/4),q*45,R_(9),(196,34,30),trailer='wheat'))
    lib('bus_%d'%q,lambda M,q=q:life.bus(M,0,0,q*45,R_(9)))
    lib('sheep_%d'%q,lambda M,q=q:life.sheep(M,0,0,q*45,R_(9+q%3),graze=bool(q%2)))
# ---- extra flat things painted into the ground ----
@contextmanager
def ground():
    keep=(m.P,m.UV,m.C,m.S,m.R,m.NI,m.N,m.nn);m.P,m.UV,m.C,m.S,m.R,m.NI,m.N,m.nn=[],[],[],[],[],[],[],0;q=Mesh(1)
    try:yield
    finally:
        q.P,q.UV,q.C,q.S,q.R,q.NI,q.N,q.nn=m.P,m.UV,m.C,m.S,m.R,m.NI,m.N,m.nn;m.P,m.UV,m.C,m.S,m.R,m.NI,m.N,m.nn=keep;GRD.append(q)
def B(fn,typ,x,y,w,d,*a,rot=0,seed=None,name=None,**k):
    """a building of the game"""
    r=R_(seed);occ(x,y,w,d,rot)
    c,s=math.cos(math.radians(rot)),math.sin(math.radians(rot));cx,cy=x+w/2*c-d/2*s,y+w/2*s+d/2*c
    with ob(name or '%s_%d'%(typ,seed),'building',(cx-w/2,cy-d/2,cx+w/2,cy+d/2),typ):
        with m.at(x,y,0,rot):fn(m,w,d,*a,r,**k)
put=B
def fence_run(fn,name,p,q,step,*a,gate=None,**k):
    """long fences are cut into short pieces so people sort in front and behind them"""
    p,q=np.array(p,float),np.array(q,float);D=np.linalg.norm(q-p);n=max(1,round(D/step))
    for i in range(n):
        t0,t1=i/n,(i+1)/n
        if gate and t0<gate[0]<=t1:g=((gate[0]-t0)*n,gate[1])
        else:g=None
        with ob('%s_%d_%d'%(name,round((p+(q-p)*(t0+t1)/2)[0]*5),round((p+(q-p)*(t0+t1)/2)[1]*5)),'wall',seg=(tuple((p+(q-p)*t0).tolist()),tuple((p+(q-p)*t1).tolist())),gate=bool(g),gp=tuple((p+(q-p)*(t0+(t1-t0)*g[0])).tolist()) if g else None):
            fn(p+(q-p)*t0,p+(q-p)*t1,g)
def ironfence(m_,p,q,h=1.5,col=(40,50,46),**k):
    (a,b)=[where(*v)[:2] for v in(p,q)]
    A,t=m.A,m.t;m.A,m.t=np.eye(3,dtype=F),np.zeros(3,F)
    fence_run(lambda u,v,g:life.ironfence(m,u,v,h,col),'iron',a,b,3.1);m.A,m.t=A,t
def gwall(m_,p,q,h,rng,kind='briq',gate=None,**k):
    sd=int(rng.integers(1<<30));fence_run(lambda u,v,g:life.gwall(m,u,v,h,R_(sd),kind,gate=g),'gwall',p,q,8.,gate=gate)
# ================= A: the square =================
with ob('belediye','building',(-37.5,-16,-25.5,10),'town_center'):
    with m.at(-37.5,-16):belediye(m,12,26,R_(2))
occ(-37.5,-16,12,26)
with ob('konak','building',(-17,-33.6,17,-22.6),'hukumet_konagi'):
    with m.at(-17,-33.6):konak(m,34,11,R_(5))
occ(-17,-33.6,34,11);occ(-5,-23,10,6)
FC=(-1.,-3.)
with ob('fiskiye','building',(FC[0]-4.7,FC[1]-4.7,FC[0]+4.7,FC[1]+4.7),'meydan_havuzu'):life.fountain(m,*FC,4.4)
occ(FC[0]-4.8,FC[1]-4.8,9.6,9.6)
with ob('saat','building',(16.0,1.4,20.4,5.8),'saat_kulesi'):clocktower(m,18.2,3.6,12.8)
occ(15.8,1.2,4.8,4.8)
with ob('anit',rect=(-15.8,-11.8,-11.2,-7.2),block=1):life.monument(m,-13.5,-9.5)
occ(-16,-12,5,5)
def flag(x,y,h,fs):
    key='flag_%d'%round(h);lib(key,lambda q,h=h,fs=fs:flagpole(q,0,0,h,fs));inst(key,x,y)
flag(-9.4,-13.6,13.,2.7);flag(-17.3,-12.2,9.,1.7);flag(-39,12.6,9.,1.7);flag(8.5,-62.6,9.,1.7)
for i,(a,b) in enumerate(((-17,-6),(6,17))):
    for y0,y1,h in((-22.2,-21.7,.7),(-17.9,-17.5,.55)):
        with ob('cit%d_%g'%(i,-y0)):life.hedge(m,a,y0,b,y1,h,R_(i))
for x in(-15.2,-11.5,-7.8,8,11.7,15.2):bush(m,x,-19.8,.75,rng,fl=pick(rng,[(214,50,70),(240,200,70),(240,240,236),(230,110,150)]))
for x in(-13.4,-9.6,9.8,13.6):pine(m,x,-20,3.4,rng,r=.62)
def pit(x,y,round_=False):
    key='pit_%d'%round_
    def fn(q):
        if round_:q.lathe([(1.0,0),(1.0,.42),(.8,.42)],0,0,0,8,(206,196,176),STONE,smooth=False)
        else:q.boxes([(-.8,-.8,0,.8,-.65,.35),(-.8,.65,0,.8,.8,.35),(-.8,-.65,0,-.65,.65,.35),(.65,-.65,0,.8,.65,.35)],(200,190,170),STONE);life_bush(q,.1,.1,.5,R_(3),fl=(220,60,60),h=.4)
    lib(key,fn);inst(key,x,y,1.,front=.05)
for x,y,h,r in((-23,1.2,8.6,3.3),(-17.6,-1.6,7.8,2.9),(-24.2,8.8,7.6,2.8)):tree(m,x,y,h,r,rng,white=True);pit(x,y,True)
r=R_(31)
for i,(x,y) in enumerate(((-19.6,4.6),(-16.4,3.4),(-13.4,4.4),(-20.4,8.0),(-17.2,7.0),(-13.8,7.8),(-20.6,11.4),(-17.4,10.6),(-14.2,11.2),(-11,9.6),(-10.6,6.0))):
    if i in(3,9):continue
    teatable(m,x,y,r);occ(x-1,y-1,2,2)
    if i in(2,5,7):umbrella(m,x,y,r)
def kiosk(q):
    q.box(0,0,0,3,2.4,2.5,(120,80,50),WOOD,.4,.2);q.shed(0,0,3,2.4,2.9,2.45,(150,50,40),CORR,.2,.2,.4)
    with q.fy(0,2.42):texq(q,(.1,.05,1.75),(2.9,.05,1.75),(2.9,.05,2.25),(.1,.05,2.25),'ÇAY BAHÇESİ')
with ob('cayocagi',rect=(-24.2,12.4,-21.2,14.8),block=1):
    with m.at(-24.2,12.4):kiosk(m)
occ(-24.4,12,3.6,3.2)
for x,y in((20.5,-14.5),(24,-7),(23,11.6),(12.4,12.6),(-7.6,13.2),(12,-13.5)):tree(m,x,y,rng.uniform(4.6,5.6),rng.uniform(1.5,1.9),rng,white=True);pit(x,y);occ(x-.9,y-.9,1.8,1.8)
for i in range(8):a=math.radians(22.5+45*i);bench(m,FC[0]+math.cos(a)*8.0,FC[1]+math.sin(a)*8.0,math.degrees(a)-90+180-22.5)
for x,y in((6.8,-9.8),(-8.8,3.8),(6.4,4.8),(-9,-9.6),(18.8,-9),(13.4,-1.6),(-5.4,9.6)):globelamp(m,x,y)
simitci(m,10.6,7.4,0);simitci(m,20.4,-3.4,90)
for i in range(6):car(m,-37.2+i*2.7,-32.2,90,rng,[(30,32,38),(236,236,234),(40,44,50),None,(230,230,228),None][i],'sedan')
for x,y in((-37,-20),(-30,-20.5),(-22,-19.8)):pine(m,x,y,rng.uniform(7.5,9.5),rng);occ(x-1,y-1,2,2)
# ================= B: right of the square =================
put(old2,'konak_ev',38.6,3.2,11.6,10.4,seed=21,shopY=True,cumba='full',col=(240,226,196),age=.55)
put(apartment,'apartman_carsi',51.4,2.2,12.6,12.4,4,seed=4,col=(236,204,168),roof='hip',sideX='brick',rail='iron')
put(apartment,'apartman_orta',64.6,2.2,14.3,12.4,5,seed=9,col=(198,214,196),shopX=True,overX=1.0,roof='hip',sideX='full',rail='mixed',patX='WBBW')
put(apartment,'apartman_carsi',67,-13.5,12,13.0,4,seed=15,col=(240,226,190),shopY=False,shopX=True,overX=1.,roof='flatun',sideX='full',patX='BWWB')
put(apartment,'apartman_orta',66.6,-33.6,12.4,14.5,5,seed=18,col=(226,186,160),shopY=False,shopX=True,overX=1.,roof='hip',patX='WBBW',rail='solid')
put(apartment,'apartman_eski',38.6,-14,12,12.6,3,seed=26,col=(214,224,230),shopY=False,roof='hip',sideX='sparse')
put(apartment,'apartman_orta',38.6,-33.6,12.4,14,5,seed=33,col=(244,232,204),shopY=False,roof='flat',sideX='full',patX='WBBW',rail='panel')
for x,y in((54,-28),(61.5,-29),(53.6,-15),(62.5,-9),(55,-4)):tree(m,x,y,rng.uniform(5.5,7.5),rng.uniform(1.8,2.5),rng)
for i,(x,y,a) in enumerate(((57,-24,90),(60,-24,90),(57.5,-12,270),(60.5,-4.5,90),(54.5,-9,0))):car(m,x,y,a,rng)
# ================= E: apartments, upper left =================
put(apartment,'apartman_orta',-61.4,2.2,12.9,12.4,5,seed=41,col=(238,214,176),shopX=True,overX=1.,roof='hip',patX='WBBW')
put(apartment,'apartman_carsi',-74.8,2.8,13,11.8,4,seed=44,col=(196,212,216),roof='hip',sideX='sparse')
put(old2,'konak_ev',-85,5.2,9,8.6,seed=47,shopY=True)
put(apartment,'apartman_carsi',-61.4,-12.6,12.9,12,4,seed=52,col=(232,190,170),shopY=False,shopX=True,overX=1.,roof='flat',patX='BWB')
put(apartment,'apartman_eski',-76.6,-12.8,12.6,11.6,3,seed=55,col=(236,228,206),shopY=False,roof='flatun',sideX='brick')
put(apartment,'apartman_orta',-61.4,-33.4,12.9,13.4,5,seed=58,col=(206,216,192),shopY=False,shopX=True,overX=1.,roof='hip',patX='WBBW')
put(apartment,'apartman_carsi',-77.4,-33,13.4,12.6,4,seed=61,col=(240,220,180),shopY=False,roof='hip',sideX='full')
for x,y in((-63.4,-17),(-70,-17.5),(-63.4,-.5),(-79,-17),(-80,-4)):tree(m,x,y,rng.uniform(5,7),rng.uniform(1.7,2.3),rng)
# ================= D: mosque =================
MR=math.degrees(MA)
with ob('cami','building',(MC[0]-7.6,MC[1]-7.6,MC[0]+7.6,MC[1]+11.6),'mahalle_camii'):
    with m.at(*MC,0,MR):mosque(m,R_(3))
poly([C_(a,b,*MC,MA) for a,b in((-8,-8),(8,-8),(8,12.5),(-8.5,12.5))],255,OCC,OP)
sx_,sy_=C_(13.6,9.5,*MC,MA)
with ob('sadirvan',rect=(sx_-2.6,sy_-2.6,sx_+2.6,sy_+2.6),block=1):
    with m.at(*MC,0,MR):sadirvan(m,13.6,9.5)
with m.at(*MC,0,MR):
    for a,b in(((-13,-9.5),(-13,17.5)),((-13,17.5),(-2.2,17.5)),((2.2,17.5),(20,17.5)),((20,17.5),(20,3)),((20,-1),(20,-9.5)),((20,-9.5),(-13,-9.5))):ironfence(m,a,b,1.45)
    with ob('camikapi'):
        for x in(-2.2,2.2):m.cbox(x,17.5,0,.7,.7,2.9,(224,210,182),STONE,par=.2)
        m.cbox(0,17.5,2.9,5.6,.9,.35,(232,220,196),STONE)
    tree(m,13.8,-3.6,8.8,3.7,rng);tree(m,-10.6,14.4,6,1.9,rng);pine(m,17.6,14.8,6.5,rng,r=1.1);pine(m,-11.3,4,7,rng,r=1.);pine(m,-11.3,9,6.4,rng,r=1.)
    for x,y,a in((9.8,2.2,180),(9.8,5.6,180),(17.6,4.6,0)):bench(m,x,y,a+90)
    with ob('cesme',block=1):life.cesme(m,-8.2,18.2,0)
for a,b in((-12,-8),(18.5,-8),(18.5,16.5)):x,y=C_(a,b,*MC,MA);occ(x-.5,y-.5,1,1)
r=R_(12)
put(shoprow,'esnaf_dukkani',7.4,29.6,18.2,6.6,4,seed=71,idx=[0,1,3,2])
for x,y in((9.5,45.5),(12.6,46.4),(15.8,45.4),(18.8,46.6),(10.2,49.6),(13.6,50.2),(17.2,49.8)):teatable(m,x,y,r);occ(x-1,y-1,2,2)
for x,y,h,q in((8.2,43.6,7.6,2.9),(20.6,43.4,7.2,2.6),(24.4,52.8,6.4,2.2)):tree(m,x,y,h,q,rng,white=True)
put(old2,'konak_ev',9.2,56.6,14.6,8.6,seed=83,shopY=True,cumba='center',col=(236,210,170))
OBJ.append(O(name='kahve',kind='building',rect=(7.4,43.2,20.8,52.0),typ='cay_bahcesi',mesh=None))
with ob('asma',front=.3):life.vinearbor(m,9.4,52.6,20,56.2,2.7,rng)
put(house2,'mustakil_ev',-37.6,30.2,9,8.4,seed=85,stair=False,roof='hip')
put(house1,'mustakil_ev',-38.4,57.4,8.4,7,seed=88,roof='gable')
# ================= C: weekly market =================
r=R_(19);n0=len(INST)
for j,y in enumerate((36.6,44.2,51.8,59.4)):
    for i in range(8):
        x=45.6+i*4.05+(j%2)*.7
        if (i==3 and j in(1,2)) or (i,j) in((6,0),(1,3)):continue
        stall(m,x,y,0,r);occ(x-2,y-1.6,4,3.6)
for q in INST[n0:]:q.of='pazar'
OBJ.append(O(name='pazar',kind='building',rect=(43.2,34.6,77.2,62.2),typ='pazar_yeri',mesh=None))
tree(m,58.4,46.8,8.4,3.2,rng,white=True);occ(57.6,46,1.6,1.6);tree(m,58.8,54.2,7.4,2.6,rng,white=True)
car(m,41.4,65,270,rng,None,'pickup');car(m,41.6,34,90,rng,None,'pickup');car(m,41.6,59.5,270,rng,None,'van');inst(lib('tractor_2',None),41.6,48)
with ob('pazartabela'):
    with m.fx(79.2,52):
        m.boxes([(-.2,-.2,0,.2,.2,4.2),(8.8,-.2,0,9.2,.2,4.2)],(206,200,188),CONC);m.box(-.2,-.25,3.3,9.2,.12,4.6,(120,122,124));texq(m,(0,.14,3.35),(9,.14,3.35),(9,.14,4.55),(0,.14,4.55),'PAZAR YERİ')
# ================= G: school, pitch =================
with ob('okul','building',(-21,-76.6,13,-65.6),'ilkokul'):
    with m.at(-21,-76.6):school(m,34,11,R_(8))
occ(-21,-76.6,34,11);occ(-8,-66,9,4)
for a,x in((0,-20.6),(180,2.6)):lib('pota_%d'%a,lambda q,a=a:life.hoop(q,0,0,a));inst('pota_%d'%a,x,-53.75)
for a,b in(((-23,-43.8),(-6,-43.8)),((-1,-43.8),(24,-43.8)),((24,-43.8),(24,-76)),((-23,-43.8),(-23,-62))):ironfence(m,a,b,1.5,(60,90,140))
for x,y in((21.5,-47),(21.5,-54),(21.5,-61),(18,-66.5),(16.5,-73.5),(-21.8,-64)):tree(m,x,y,rng.uniform(5.5,7.5),rng.uniform(1.8,2.4),rng,white=True)
def cage(x0,y0,x1,y1,h=3.6):
    g=(70,110,80)
    def side(a,b,g_):
        a,b=np.array(a),np.array(b);D=np.linalg.norm(b-a);T=(a,b);m.beams([(*t,0) for t in T],[(*t,h) for t in T],.04,g)
        for z in(.1,h/2,h):m.beam((*a,z),(*b,z),.03,g)
        k=int(D/.5);d=(b-a)/k;S=[a+d*i for i in range(k)];m.beams([(*s,.1) for s in S]+[(*(s+d),.1) for s in S],[(*(s+d),h) for s in S]+[(*s,h) for s in S],.009,(120,150,130),n=3)
    P=[(x0,y0),(x1,y0),(x1,y1),(x0,y1)]
    for a,b in zip(P,P[1:]+P[:1]):fence_run(side,'tel',a,b,4.6)
    for p in P:
        with ob('isik_%d_%d'%(p[0],p[1])):
            q=(p[0]+(-.4 if p[0]==x0 else .4),p[1]);m.cyl((*q,0),(*q,8.5),.09,(150,154,156),METAL,8,r1=.06);s=(1 if p[0]==x0 else -1);m.box(q[0]-.1,q[1]-.7,8.2,q[0]+.25*s,q[1]+.7,8.75,(236,238,240))
    xm=(x0+x1)/2
    for y,s in((y0+1.,-1),(y1-1.,1)):
        with ob('kale%d'%s):m.beams([(xm-1.6,y,0),(xm+1.6,y,0),(xm-1.6,y,2.0)],[(xm-1.6,y,2.0),(xm+1.6,y,2.0),(xm+1.6,y,2.0)],.06,(246,246,246),n=6);m.beams([(xm-1.6+i*.32,y,2.0) for i in range(11)],[(xm-1.6+i*.32,y+s*.8,0) for i in range(11)],.01,(230,230,230),n=3)
cage(-38.4,-75.4,-25.1,-46.6)
# ================= H: right edge =================
put(construction,'insaat_binasi',39.6,-56.6,12.4,11.4,4,seed=6)
with ob('kum'):life.pile(m,55.4,-46.6,2.2,1.3,(206,178,130),DIFF)
with ob('cakil'):life.pile(m,55.6,-51,1.7,1.0,(158,152,144),HEAP,.08)
for i,(x,y) in enumerate(((53.6,-54.4),(55,-54.6),(53.6,-56))):lib('tugla',lambda q:q.box(0,0,0,1.1,1.1,1.1,(190,94,60),BRICK,.3));inst('tugla',x,y)
occ(53,-57,5,12)
with ob('betoniyer'):m.lathe([(.05,.6),(.42,.75),(.5,1.2),(.3,1.65)],57.6,-46,0,12,(226,140,40),PAINT);m.beams([(57.2,-46.4,0),(58,-45.6,0)],[(57.6,-46,.9)]*2,.04,(60,60,60))
put(apartment,'apartman_carsi',59.4,-57.4,13,12.6,4,seed=91,col=(214,206,188),shopY=False,roof='hip',sideX='brick')
put(house2,'mustakil_ev',73,-55.5,6.4,9,seed=94,roof='flat',stair=False)
put(apartment,'apartman_orta',40,-77.4,13,12.6,5,seed=97,col=(240,222,196),shopY=False,roof='hip')
put(shed_shop,'sanayi_atolyesi',56,-76,13,10,4.4,seed=99,idx=[20,21])
# ================= I: top centre =================
with ob('sudeposu','building',(-54.6,-51.6,-50.6,-47.6),'su_deposu'):
    with m.at(-52.6,-49.6):watertower(m,14.)
occ(-55.5,-52.5,6,6)
put(house2,'mustakil_ev',-67.6,-55.6,8.6,8.4,seed=101,roof='hip');put(house1,'mustakil_ev',-80,-56,9,7.4,seed=103,roof='gable');put(apartment,'apartman_eski',-61.6,-74.8,12.6,11.6,3,seed=105,shopY=False,roof='hip',sideX='sparse');put(house2,'mustakil_ev',-78.6,-73,9,8.4,seed=107)
for x,y in((-57,-58),(-70.4,-45.6),(-57.6,-46.4),(-82,-46),(-65,-62)):tree(m,x,y,rng.uniform(5,7),rng.uniform(1.6,2.3),rng)
# ================= F: old quarter =================
for i,(x,y,w,d,a,k,sd) in enumerate(((-58.4,30.2,9,8,2,0,201),(-69.2,30.4,8.4,8,-3,1,203),(-80.4,30.8,8.8,7.8,3,0,205),(-57.4,45.4,8.2,7.6,-4,1,207),(-68.6,45.2,9,7.8,2,0,209),(-79.8,45.6,8.6,7.8,-2,2,211),(-58.4,60.2,9,7.8,3,2,213),(-70,59.4,8.4,8,-3,0,215))):
    if k==2:put(house2,'mustakil_ev',x,y,w,d-.6,seed=sd,rot=a,roof='gable')
    else:put(old2,'konak_ev',x,y,w,d,seed=sd,rot=a,cumba=['full','center'][k])
for x,y in((-48.8,33),(-59.6,40),(-71,53.6),(-48.4,49.6),(-61,55),(-48.6,64.4)):tree(m,x,y,rng.uniform(4.5,6.5),rng.uniform(1.5,2.1),rng)
gwall(m,(-48.6,45),(-48.6,54),1.7,rng,'stone');gwall(m,(-48.4,60),(-48.2,68),1.6,rng,'stone')
# ================= O: silo, station, railway =================
with ob('silo','building',(-1.5,-103.4,28.0,-91.0),'tmo_silo'):
    with m.at(-1.5,-103.4):silo(m,R_(4),4,3.1,15.)
occ(-1.5,-103.4,31,13)
def station(m,w,d,rng):
    house2(m,w,d,rng,col=(236,214,168),roof='hip',stair=False,age=.4,stuff=False);chimney(m,w*.3,d*.5,7.0,1.4,.6,rng=rng);chimney(m,w*.7,d*.5,7.0,1.4,.6,rng=rng)
    with m.fy(0,d):signb(m,w*.5-2.6,w*.5+2.6,4.15,.95,'İSTASYON',n=1.52,th=.08)
put(station,'tren_istasyonu',-27,-104.6,12,7,seed=110)
with ground():life.track(m,-150,150,-113.6,rng);life.track(m,-150,150,-118.2,rng)
lib('loco',lambda q:life.loco(q,0,0,R_(1)));lib('ray',lambda q:life.track(q,-4.4,4.3,0,R_(1)))
for i,k_ in enumerate(('box','tank','hopper','box')):lib('vagon_%d'%i,lambda q,i=i,k_=k_:life.wagon(q,0,0,R_(20+i),k_))
for i,x in((2,-24),(0,-11.4)):inst('vagon_%d'%i,x,-118.2)
for i in range(3):inst('tractor_0',14-i*10.5,-85.6)
for x,y in((-12,-90),(-8,-88.4),(-33,-92),(-37,-88)):tree(m,x,y,rng.uniform(5.5,7.5),rng.uniform(1.8,2.4),rng)
# ================= homesteads =================
for i in range(4):
    lib('tavuk_%d'%i,lambda q,i=i:life.chicken(q,0,0,i*90+30,R_(i+3)))
def homestead(x,y,w,d,sd,kind='gable',gate='y',veg=True,arbor=True,rot=0,two=False,walls=('Y','X','x','y'),wk=None):
    r=R_(sd);wk=wk or pick(r,['briq','stone','plaster','stone','briq']);h=r.uniform(1.25,1.65);hw,hd=min(w-7,r.uniform(8,9.4)),r.uniform(6.6,7.4)
    if veg:
        vx0,vx1=x+w*.50,x+w-1.2;vy0,vy1=y+hd+3.2,y+d-1.2;Zl=G[yy(vx0,vy0,vx1,vy1)];Zl[:]=(Zl*.45+np.array((120,90,64))*.55).astype(np.uint8)
        with ground():
            for i,q in enumerate(np.arange(vy0+.5,vy1,1.0)):vegrow(m,vx0+.4,vx1-.3,q,r,kind=int((i+sd)%4))
        occ(vx0,vy0,vx1-vx0,vy1-vy0,0,0)
    put(house2 if two else house1,'mustakil_ev',x+1.2,y+1.2,hw,hd,seed=sd,roof=kind)
    E={'y':((x,y),(x+w,y)),'Y':((x,y+d),(x+w,y+d)),'x':((x,y),(x,y+d)),'X':((x+w,y),(x+w,y+d))}
    for e in walls:gwall(m,*E[e],h,r,wk,gate=(.62 if e in 'yY' else .35,2.6) if e==gate else None)
    if arbor:
        with ob('asma_%d'%sd,front=.3):life.vinearbor(m,x+1.6,y+hd+1.6,x+min(hw,w*.46),y+hd+4.8,2.5,r)
        teatable(m,x+3.4,y+hd+3.2,r,n=.8,seat='chair')
    for _ in range(int(r.integers(2,4))):
        a,b=x+r.uniform(hw+2.4,w-1.2),y+r.uniform(1.2,hd+2)
        if free(a,b):fr=pick(r,[None,(236,150,50),(200,40,44),(240,196,90)]);tree(m,a,b,r.uniform(3.2,4.6),r.uniform(1.2,1.7),r,fruit=fr);occ(a-.6,b-.6,1.2,1.2)
    a,b=x+1.5,y+d-1.6
    if r.random()<.7:
        with ob('odun_%d'%sd):life.woodpile(m,a,b+.8,0,r,2.4,1.1)
    else:
        with ob('kumes_%d'%sd):m.shed(x+.3,y+d-3.2,x+3.2,y+d-.3,2.2,1.8,(150,120,100),CORR,.3,.8);m.boxes([(x+.3,y+d-3.2,0,x+3.2,y+d-.3,1.8)],(176,160,140),BRIQ,.3,.5)
    q=y+hd+5.6
    if q<y+d-3:
        with ob('camasir_%d'%sd):m.beams([(x+1.4,q,0),(x+w*.46,q,0)],[(x+1.4,q,1.95),(x+w*.46,q,1.95)],.04,(120,100,80));laundry(m,x+1.4,x+w*.46,q,1.9,r,(.5,1.1))
    for _ in range(int(r.integers(2,5))):inst('tavuk_%d'%r.integers(4),x+r.uniform(1,w*.5),y+r.uniform(hd+4.6,d-1))
homestead(8.4,76.4,17.4,18,301,'gable');homestead(-10.4,76.4,17.6,18.4,303,'hip');homestead(-29.4,76.6,17.8,19.6,305,'gable',two=True);homestead(-48,77,17.4,20.6,307,'gable')
homestead(6.4,100.4,19.4,19.4,309,'gable',gate='x');homestead(38.4,76.4,18.4,18.6,311,'gable');homestead(58,76.4,18.4,18.6,313,'hip')
homestead(-108,-17,17,19.4,317,'gable',gate='X',wk='stone');homestead(-128,-16,17,18.4,319,'hip',wk='stone');homestead(-109,28.6,16.6,18,321,'gable')
# ================= stream side =================
def sdist(x,y):
    P=STREAM;d=np.full(np.shape(x),1e9)
    for a,b in zip(P[:-1],P[1:]):
        ab=b-a;t=np.clip(((x-a[0])*ab[0]+(y-a[1])*ab[1])/(ab@ab),0,1);d=np.minimum(d,np.hypot(x-a[0]-t*ab[0],y-a[1]-t*ab[1]))
    return d
with ob('kopru_a',flat=1):m.box(95.5,15.3,0,110.5,15.8,.95,(206,200,188),CONC,.3,.6);m.boxes([(x,15.2,0,x+.5,15.9,1.15) for x in(95.5,103,110)],(196,190,178),CONC)
with ob('kopru_b',flat=1):m.box(95.5,28.2,0,110.5,28.7,.95,(206,200,188),CONC,.3,.6);m.boxes([(x,28.1,0,x+.5,28.8,1.15) for x in(95.5,103,110)],(196,190,178),CONC)
r=R_(9)
for s in np.linspace(0,1,110):
    i=s*(len(STREAM)-1);k_=int(min(i,len(STREAM)-2));p=STREAM[k_]+(STREAM[k_+1]-STREAM[k_])*(i-k_);t=STREAM[k_+1]-STREAM[k_];t/=np.linalg.norm(t);nn=np.array([-t[1],t[0]])
    for sd in(-1,1):
        if r.random()<.36:
            o=p+nn*sd*r.uniform(5.2,7.6)
            if not(12.4<o[1]<31.6) and free(*o) and zone(*o) in(0,1,8,15):(poplar(m,*o,r.uniform(12,16.5),r) if r.random()<.6 else tree(m,*o,r.uniform(5.5,8),r.uniform(2,2.8),r));occ(o[0]-.8,o[1]-.8,1.6,1.6)
life.person,_p=(lambda *a,**k:None),life.person
with ob('oyunparki',rect=(88.6,-17.2,94.6,-12)):
    with m.at(0,0):life.playground(m,89.6,-16,R_(4))
life.person=_p
occ(89.2,-17,10,6)
for x,y in((92.4,-25),(90.8,-3.4),(95.4,-1.4),(91,5.6),(95,8.6),(91.4,11.6),(95.6,-27)):tree(m,x,y,rng.uniform(5,7.2),rng.uniform(1.7,2.4),rng,white=True);occ(x-.6,y-.6,1.2,1.2)
for x,y,a in((90.6,-9,-90),(91,1.4,-90),(94.6,4,-90)):bench(m,x,y,a)
# ================= parked cars =================
r=R_(44)
for i,x in enumerate((11.4,16.6,21.6)):car(m,x-1,18.7,180,r,taxi=True)
for x in(-20.5,-15.4,-10):car(m,x,18.7,180,r)
for x in(51.5,57,68,-58,-64,-71):car(m,x,18.7,180,r)
for x in(-32,-22,42,49,55,67,73,-56,-62,-75):
    if r.random()<.75:car(m,x,25.4,0,r)
for y in(-30,-24.5,-8,-2,-54,-66):car(m,-45.8,y,90,r)
for x in(-34,-20,-13,4,12,46,53,62):
    if r.random()<.8:car(m,x,-41,0,r)
busstop(m,3.5,29.6,180);busstop(m,-29.5,16.2,0)
# ================= street furniture =================
for x in(-96,-72,-48.6,-24,0,22,46,70,92):
    if x!=22:lamp(m,x,16.2,90)
    lamp(m,x+12,27.9,-90)
for y in(-70,-48,-26,-4,42,62,84):lamp(m,27.2,y,0);lamp(m,36.8,y+11,180)
def poles(Q,rot,wood=False,h=8.6):
    k='direk_%d_%d'%(rot,wood);lib(k,lambda q:life.upole(q,0,0,h,rot,wood));lib(k+'t',lambda q:life.upole(q,0,0,h,rot,wood,tr=True))
    for i,(x,y) in enumerate(Q):inst(k+('t' if i==1 else ''),x,y)
    for a,b in zip(Q[:-1],Q[1:]):
        a,b=np.array(a),np.array(b);n=max(1,round(np.linalg.norm(b-a)/9))
        with ob('hat_%d_%d'%(a[0]+b[0],a[1]+b[1]),'wire',rect=(min(a[0],b[0])-.1,min(a[1],b[1])-.1,max(a[0],b[0])+.1,max(a[1],b[1])+.1)):life.wires(m,a,b,h,rot,rot)
poles([(-39.4,29.2),(-39.6,54),(-39.6,75.8)],0);poles([(-39.6,75.8),(-15,75.9),(7.4,76),(26.6,76.2)],90,True);poles([(26.6,76.2),(26.2,98),(26,122)],0,True)
poles([(-48.8,-84),(-48.8,-62),(-48.8,-43.8),(-48.8,-16.4)],0);poles([(78.8,-84),(78.9,-60),(78.9,-43.8),(79,-15.6)],0);poles([(38.6,75.9),(58,76),(79,76)],90,True);poles([(-84.6,-78),(-84.4,-52),(-84.4,-24),(-84.6,-2)],0,True);poles([(89.4,-46),(89.3,-30),(89.3,14),(89.4,31),(90,58)],0)
poles([(-91,-24),(-91.4,-2),(-91.4,18)],0,True)
for x,y,a in((-40.6,17.4,0),(39,28.6,0),(-48.9,-37,90),(27,-33,90),(66,69.2,0),(79.4,68,90),(4,69.6,0),(-34,69.2,0),(89,18,0)):dumpster(m,x,y,a);occ(x-1.3,y-1.3,2.6,2.6)
with ob('trafo',rect=(-47.8,-74,-44.8,-71),block=1):
    with m.at(-47.8,-74):trafo(m,rng)
occ(-47.8,-74,3,3)
with ob('bicerdover'):life.harvester(m,-1.6,113.4,90,R_(2))
occ(-5,108,7,10)
with ob('pulluk'):life.tractor(m,-111.5,-28.4,0,R_(4),(40,110,60));life.plough(m,-111.5,-28.4,0)
for x in list(np.arange(-82,-48,8.4))+list(np.arange(42,78,8.6))+list(np.arange(-34,24,9.6)):
    if free(x,27.7):tree(m,x,27.8,rng.uniform(4.2,5.2),rng.uniform(1.2,1.5),rng,white=True)
for y in(-29,-20,-9,1,46,55,64):tree(m,27.4,y,rng.uniform(4.2,5.),rng.uniform(1.2,1.5),rng,white=True)
for y in np.arange(-46,20,3.4):poplar(m,-93.4+r.normal(0,.3),y,r.uniform(12,16),r)
# ================= weeds, bushes, scattered trees =================
def inzone(Q,zs):
    j=np.clip(((Q-X0)*PPM).astype(int),0,N-1);o=np.clip(((Q-X0)*OP).astype(int),0,300*OP-1);return Q[np.isin(Z[j[:,1],j[:,0]],zs)&(OCC[o[:,1],o[:,0]]==0)]
r=R_(88);SOLID=OCC.copy()
Q=r.uniform(-140,140,(1300,2))
for x,y in Q:
    if not free(x,y) or zone(x,y) not in(0,1) or sdist(np.array(x),np.array(y))<5 or max(abs(x),abs(y))>126:continue
    if zone(x,y)==1 and r.random()<.55:continue
    if 36<x<81 and 27<y<70:continue
    k_=r.random()
    if k_<.42:bush(m,x,y,r.uniform(.5,1.0),r)
    elif k_<.86:tree(m,x,y,r.uniform(4,7),r.uniform(1.4,2.4),r)
    else:pine(m,x,y,r.uniform(6,10),r)
    occ(x-1.6,y-1.6,3.2,3.2)
# ================= buildings the player can add =================
import extra
CAT=[]
def cat(name,typ,w,d,fn,parts=None):
    """a building for the menu, standing at the origin; w,d in metres"""
    k=len(OBJ);n=len(INST)
    with ob(name,'building',(0,0,w,d),typ,cat=1):fn(m)
    if len(OBJ)==k:OBJ.append(O(name=name,kind='building',rect=(0,0,w,d),typ=typ,mesh=None,cat=1))
    OBJ[k].parts=INST[n:];del INST[n:]
cat('rezidans','apartman_modern',15.4,13.2,lambda q:extra.tower(q,14.6,12.4,10,R_(7),.4,.4))
cat('ishani','is_merkezi',15.4,13.2,lambda q:extra.office(q,14.2,12,R_(3),.6,.6))
cat('avm','avm',33.,22.,lambda q:extra.mall(q,32,20.6,R_(5),.5,.5))
cat('karakol','karakol',19.8,13.2,lambda q:extra.police(q,17.6,9,R_(6),1.1,1.0))
cat('nobetkulesi','nobet_kulesi',4.4,4.4,lambda q:extra.guard(q,2.2,2.2,R_(2)))
def smallmarket(q):
    for j in range(2):
        for i in range(4):stall(q,2.5+i*4.15,3.2+j*6.4,0,R_(1),i=(i*3+j*4+1)%10)
cat('kucukpazar','pazar_yeri',17.6,13.2,smallmarket)
def teagarden(q):
    with ob('_kiosk'):kiosk(q)
    OBJ.pop();lib('kiosk',lambda M:kiosk(M));inst('kiosk',.6,.6)
    r=R_(11)
    for x,y in((6.2,2.4),(9.4,3.0),(3.0,6.4),(6.4,6.2),(9.8,6.8)):teatable(q,x,y,r)
    umbrella(q,6.4,6.2,r);umbrella(q,9.4,3.0,r);tree(q,2.4,9.2,7.6,2.9,r,white=True);tree(q,11.6,.9,6.8,2.4,r,white=True)
cat('caybahcesi','cay_bahcesi',13.2,11.,teagarden)
for ax,n in((0,'x'),(1,'y')):
    lib('dvr_p'+n,lambda q,ax=ax:extra.dwall(q,ax,1));lib('dvr_n'+n,lambda q,ax=ax:extra.dwall(q,ax,-1))
    for up in(0,1):lib('kapi_%s%d'%(n,up),lambda q,ax=ax,up=up:extra.dgate(q,ax,up))
lib('dvr_post',extra.dpost)
if __name__=='__main__':
    from collections import Counter
    print(len(OBJ),'objects',Counter(o.kind for o in OBJ));print(len(LIBS),'shared',len(INST),'instances');print(Counter(o.typ for o in OBJ if o.kind=='building'))
