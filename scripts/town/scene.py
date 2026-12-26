import cv2,ctypes,time,sys
from buildings import *; from life import *
import life as LF
PPM=24;X0=-150.;N=7200
Z=np.zeros((N,N),np.uint8);MK=np.zeros((N,N),np.uint8);OP=6;OCC=np.zeros((300*OP,300*OP),np.uint8)
R2=math.sqrt(.5)
def UVs(x,y):return (x-y)*R2,(x+y)*R2*.5
def inview(x,y,mu=3,mv=3,top=0):u,v=UVs(x,y);return abs(u)<96+mu and -54-mv<v<54+mv+top*.87
def pz(p,s=PPM):return np.round((np.asarray(p,float)-X0)*s*16).astype(np.int32)
def poly(p,z,I=Z,s=PPM):cv2.fillPoly(I,[pz(p,s)],int(z),shift=4)
def rect(x0,y0,x1,y1,z,I=Z,s=PPM):poly([(x0,y0),(x1,y0),(x1,y1),(x0,y1)],z,I,s)
def line(p,w,z,I=Z,s=PPM):cv2.polylines(I,[pz(p,s)],False,int(z),thickness=max(1,int(round(w*s))),shift=4,lineType=cv2.LINE_8)
def curve(P,n=14):
    P=[np.array(p,float) for p in P];P=[2*P[0]-P[1]]+P+[2*P[-1]-P[-2]];o=[]
    for i in range(1,len(P)-2):
        a,b,c,d=P[i-1:i+3]
        for t in np.linspace(0,1,n,endpoint=False):o.append(.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t**3))
    return np.array(o+[P[-2]])
def occ(x,y,w,d,rot=0,pad=.35):
    c,s=math.cos(math.radians(rot)),math.sin(math.radians(rot));poly([(x+a*c-b*s,y+a*s+b*c) for a,b in((-pad,-pad),(w+pad,-pad),(w+pad,d+pad),(-pad,d+pad))],255,OCC,OP)
def free(x,y):i,j=int((y-X0)*OP),int((x-X0)*OP);return 0<=i<OCC.shape[0] and 0<=j<OCC.shape[1] and OCC[i,j]==0
def zone(x,y):return Z[min(N-1,max(0,int((y-X0)*PPM))),min(N-1,max(0,int((x-X0)*PPM)))]
m=Mesh(7);rng=np.random.default_rng(2024);DUM=Mesh(1);HIDE=[(6.4,121.6),(-120.6,-4.6),(100.6,-14.3)]
def mm(x,y):
    if any(math.hypot(x-a,y-b)<2.6 for a,b in HIDE):print('left out',round(x,1),round(y,1));return DUM
    return m
def put(fn,x,y,w,d,*a,rot=0,pad=.35,seed=None,**k):
    r=np.random.default_rng(seed if seed is not None else int(rng.integers(1<<30)));occ(x,y,w,d,rot,pad)
    with m.at(x,y,0,rot):return fn(m,w,d,*a,r,**k)
# ================= roads and zones =================
CAD1=[(-150,22),(150,22)];CAD2=[(32,-150),(32,150)]
SOK1=[(-44,-39),(84,-39)];SOK2=curve([(-44,-150),(-44,-92),(-44,-40),(-44,22),(-45.5,48),(-44,72)]);SOK3=curve([(-100,74),(-60,73),(-20,71.6),(32,72.4),(84,71.5)]);SOK4=curve([(84,-150),(84,-39),(84,22),(84.6,72),(85,110),(84,150)])
SOK5=curve([(-95,-81),(-44,-80),(0,-79.6),(32,-80)]);SOK6=curve([(-88,-81),(-87.5,-30),(-88,22),(-92,60)])
FL1=curve([(-92,43),(-70,41.6),(-45,42.5)]);FL2=curve([(-90,57.5),(-68,56),(-45,57.5)]);JL=curve([(32,97),(5,97.5),(-20,100),(-60,104)])
RD=[(CAD1,8.4,2.6,2),(CAD2,7.4,2.3,2),(SOK4,6.0,1.6,2),(SOK1,5.6,1.4,4),(SOK2,5.4,1.4,4),(SOK3,5.0,1.2,4)]
STREAM=curve([(178,-104),(146,-78),(121,-40),(107,-12),(102.5,12),(103.5,32),(97.5,52),(101,78),(105,112),(117,150),(124,180)])
rect(-150,-150,150,150,0)
# natural lots
for r in((-82,-34.8,-48,15.2),(38,-34.8,79.4,15.2),(38,-80,79.4,-43),(-82,-78,-48,-43),(-40,28,26,68.5),(-85,28,-46,70)):rect(*r,1)
rect(-40,75,80,95,1);rect(-40,-120,60,-84,1)
# fields
WHEAT=[[(-60,-150),(60,-150),(60,-124.5),(-60,-124.5)],[(-60,107),(3,102.5),(3,122),(30,121),(31,150),(-60,150)],[(-150,4),(-93,2),(-93,17),(-150,17)],[(35,97),(79,97),(79,150),(35,150)]]
PLOW=[[(-150,-46),(-93,-46),(-93,-24),(-150,-22)]]
for p in WHEAT:poly(p,6)
for p in PLOW:poly(p,7)
rect(-13.5,101,1.6,112.6,16)
SUN=[(110,-34),(150,-60),(150,14),(108,14)];poly(SUN,8);rect(109,30,150,66,15)
rect(-60,-122,60,-110,9);poly([(-60,-150),(60,-150),(60,-124.5),(-60,-124.5)],6);rect(-34,-109,26,-86,1);rect(-5,-106,30,-88,10)
# sidewalks then carriageways
for p,w,s,z in RD:line(p,w+2*s,3)
line(FL1,3.6,4);line(FL2,3.4,4);line(SOK5,4.8,14);line(SOK6,5.0,14);line(JL,4.0,14)
for q in([(-88,-28),(-120,-33),(-150,-30)],[(108,22),(150,22)]):line(curve(q),3.4,14)
for p,w,s,z in sorted(RD,key=lambda q:-q[3]):line(p,w,z)
# town square
rect(-39.9,-34.8,26,15.2,3);rect(-25,-17,26,15.2,5);rect(-39.9,-34.8,-18.5,-17.5,4)
for a,b in((-17,-6),(6,17)):rect(a,-22.4,b,-17.6,0)
rect(39,30,78.6,67.4,10);rect(-23,-63,24,-43.6,10);rect(-39,-76,-24.5,-46,11)
C_=lambda x,y,cx,cy,a:(cx+x*math.cos(a)-y*math.sin(a),cy+x*math.sin(a)+y*math.cos(a));MA=math.radians(-9);MC=(-15.5,48.5)
court=[C_(a,b,*MC,MA) for a,b in((-13,-9.5),(20,-9.5),(20,17.5),(-13,17.5))];poly(court,13)
for q in((38,12.5,79.4,15.6),(76.8,-34.8,79.8,15.4),(-75.2,12.8,-47.6,15.6),(-49.6,-34.8,-47.6,15.4),(-85,13,-75,15.6),(38,12,39.4,15.4),(8.4,64.6,25,68.6)):rect(*q,3)
rect(7,36.2,26,42.6,4);rect(6.5,42.6,26,55,3)
rect(52,-32,64,1.5,10);rect(-48,-15,-40,-12,3)
line(STREAM,6.6,12)
rect(95.6,15.2,110.4,28.8,3);rect(95.4,17.8,110.6,26.2,2)
# curbs
A=np.isin(Z,(2,4)).astype(np.uint8);S=np.isin(Z,(3,5)).astype(np.uint8);k=lambda r:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(2*r+1,2*r+1))
MK[(S&cv2.dilate(A,k(5)))>0]|=1;MK[(A&cv2.dilate(S,k(4)))>0]|=2
yy=lambda x0,y0,x1,y1:(slice(int((y0-X0)*PPM),int((y1-X0)*PPM)),slice(int((x0-X0)*PPM),int((x1-X0)*PPM)))
q=yy(-24,14.8,26,15.8);MK[q]|=(4*(MK[q]&1))
lib=ctypes.CDLL('./libground.so');G=np.zeros((N,N,3),np.uint8);P8=ctypes.POINTER(ctypes.c_uint8)
t0=time.time();lib.paint(Z.ctypes.data_as(P8),MK.ctypes.data_as(P8),N,N,ctypes.c_float(X0),ctypes.c_float(X0),ctypes.c_float(PPM),G.ctypes.data_as(P8));print('ground',round(time.time()-t0,1))
# ---- painted markings ----
def blend(maskfn,col,a,box=None):
    M=np.zeros((N,N),np.uint8) if box is None else None
    if box is None:maskfn(M);ys,xs=slice(0,N),slice(0,N)
    I=M>0;G[I]=(G[I]*(1-a)+np.array(col)*a).astype(np.uint8)
WHT=(226,224,216)
def marks(M):
    for x in np.arange(-146,148,6.):
        if not(24<x<40 or 76<x<92 or -52<x<-36):line([(x,22),(x+2.6,22)],.14,1,M)
    for y in np.arange(-146,148,6.):
        if not(12<y<32 or -47<y<-31 or 64<y<80):line([(32,y),(32,y+2.4)],.12,1,M)
    def zebra(x,y,ax,n,L):
        for i in range(n):
            o=(i-(n-1)/2)*1.0
            if ax=='x':line([(x-L/2,y+o),(x+L/2,y+o)],.5,1,M)
            else:line([(x+o,y-L/2),(x+o,y+L/2)],.5,1,M)
    zebra(23.5,22,'x',8,3.0);zebra(40.6,22,'x',8,3.0);zebra(32,12.6,'y',7,3.0);zebra(32,31.4,'y',7,3.0);zebra(-36.5,22,'x',8,3.0);zebra(75.5,22,'x',8,3.0);zebra(-1,22,'x',8,3.2)
blend(marks,WHT,.72)
def yard(M):
    x0,y0,x1,y1=-20,-60.5,2,-47;P=[(x0,y0),(x1,y0),(x1,y1),(x0,y1),(x0,y0)];line(P,.12,1,M);xm,ym=(x0+x1)/2,(y0+y1)/2;line([(xm,y0),(xm,y1)],.12,1,M);cv2.circle(M,tuple(int(v) for v in pz((xm,ym))),int(1.8*PPM*16),1,3,shift=4)
    for s,x in((1,x0),(-1,x1)):line([(x,ym-2.4),(x+s*5.8,ym-1.8),(x+s*5.8,ym+1.8),(x,ym+2.4)],.12,1,M);cv2.ellipse(M,tuple(int(v) for v in pz((x+s*1.2,ym))),(int(6.2*PPM*16),)*2,0,-90 if s>0 else 90,90 if s>0 else 270,1,3,shift=4)
    x0,y0,x1,y1=-37.8,-74.8,-25.7,-47.2;ym=(y0+y1)/2;xm=(x0+x1)/2;line([(x0,y0),(x1,y0),(x1,y1),(x0,y1),(x0,y0)],.12,1,M);line([(x0,ym),(x1,ym)],.12,1,M);cv2.circle(M,tuple(int(v) for v in pz((xm,ym))),int(2.2*PPM*16),1,3,shift=4)
    for s,y in((1,y0),(-1,y1)):line([(xm-3.4,y),(xm-3.4,y+s*3.6),(xm+3.4,y+s*3.6),(xm+3.4,y)],.12,1,M)
    for i in range(7):line([(-38.5+i*2.7,-34.5),(-38.5+i*2.7,-30)],.10,1,M)
blend(yard,(240,238,228),.8)
FC=(-1.,-3.)
def rings(M):
    c=tuple(int(v) for v in pz(FC))
    for r,w in((6.6,.45),(9.4,.45)):cv2.circle(M,c,int(r*PPM*16),1,int(w*PPM),shift=4)
    for i in range(16):a=i*math.pi/8;line([(FC[0]+math.cos(a)*6.8,FC[1]+math.sin(a)*6.8),(FC[0]+math.cos(a)*9.2,FC[1]+math.sin(a)*9.2)],.30,1,M)
blend(rings,(150,92,78),.75)
def patches(M):
    r=np.random.default_rng(3)
    for p,L in((CAD1,1),(CAD2,0)):
        for _ in range(26):
            t=r.uniform(-120,120);o=r.uniform(-3,3);w,h=r.uniform(1.,5),r.uniform(.6,1.8);x,y=(t,22+o) if L else(32+o,t);w,h=(w,h) if L else(h,w);rect(x-w/2,y-h/2,x+w/2,y+h/2,1,M)
blend(patches,(62,60,60),.45)
def tyre(M):
    for p,o in((JL,.75),(JL,-.75),(SOK5,.8),(SOK5,-.8),(SOK6,.8),(SOK6,-.8)):
        p=np.asarray(p);d=np.gradient(p,axis=0);d/=np.linalg.norm(d,axis=1,keepdims=True);line(p+np.stack([-d[:,1],d[:,0]],1)*o,.42,1,M)
blend(tyre,(138,112,84),.38)
def holes(M):
    for x,y in((12,20.4),(-20,23.5),(55,20),(30.6,-20),(33.4,48),(-44,-20),(-43.5,40),(84,0),(10,-38.6),(60,72)):cv2.circle(M,tuple(int(v) for v in pz((x,y))),int(.42*PPM*16),1,-1,shift=4)
blend(holes,(70,66,62),.85)
# ================= terrain mesh =================
def sdist(x,y):
    P=STREAM;d=np.full(x.shape,1e9)
    for a,b in zip(P[:-1],P[1:]):
        ab=b-a;t=np.clip(((x-a[0])*ab[0]+(y-a[1])*ab[1])/(ab@ab),0,1);d=np.minimum(d,np.hypot(x-a[0]-t*ab[0],y-a[1]-t*ab[1]))
    return d
gx=np.arange(-300,301,1.)[None,:]*.5;gx=np.linspace(-150,150,301);GX,GY=np.meshgrid(gx,gx);D=sdist(GX,GY);H=-1.25*(1-np.clip((D-2.4)/2.6,0,1)**2*(3-2*np.clip((D-2.4)/2.6,0,1)))
H=np.where(D>5,0,H)
V=np.stack([GX,GY,H],-1).astype(F);a,b,c,d=V[:-1,:-1],V[:-1,1:],V[1:,1:],V[1:,:-1];ok=(np.abs((a[...,0]-a[...,1])*R2)<112)&(np.abs((a[...,0]+a[...,1])*R2*.5)<70)
m.add(np.concatenate([np.stack([a,b,c],2)[ok],np.stack([a,c,d],2)[ok]]),None,(150,140,120),GROUND)
m.quad((-900,-900,-1.6),(900,-900,-1.6),(900,900,-1.6),(-900,900,-1.6),(150,146,110),DIFF)
m.quad((80,-150,-.62),(150,-150,-.62),(150,150,-.62),(80,150,-.62),(90,110,90),WATER)
def gz(x,y):return float(np.interp(sdist(np.array(x,float),np.array(y,float)),[2.4,5],[-1.25,0]))
# bridge on the avenue
m.box(95.5,15.3,-.5,110.5,28.7,.03,(186,180,168),GROUND)
for y in(15.5,28.2):m.box(95.5,y,0,110.5,y+.3,.95,(206,200,188),CONC,.3,.6);m.boxes([(x,y-.08,0,x+.5,y+.38,1.15) for x in(95.5,103,110)],(196,190,178),CONC)
# ================= A: the square =================
with m.at(-37.5,-16):occ(-37.5,-16,12,26);belediye(m,12,26,np.random.default_rng(2))
with m.at(-17,-33.6):occ(-17,-33.6,34,11);occ(-5,-23,10,6);konak(m,34,11,np.random.default_rng(5))
fountain(m,*FC,4.4);occ(FC[0]-4.8,FC[1]-4.8,9.6,9.6)
clocktower(m,18.2,3.6,12.8);occ(15.8,1.2,4.8,4.8);monument(m,-13.5,-9.5);occ(-16,-12,5,5)
flagpole(m,-9.4,-13.6,13.,2.7);flagpole(m,-17.3,-12.2,8.5,1.5);flagpole(m,-39,12.6,9.5,1.7)
for a,b in((-17,-6),(6,17)):hedge(m,a,-22.2,b,-21.7,.7,rng);hedge(m,a,-17.9,b,-17.5,.55,rng)
for x in(-15.2,-11.5,-7.8,8,11.7,15.2):bush(m,x,-19.8,.75,rng,fl=pick(rng,[(214,50,70),(240,200,70),(240,240,236),(230,110,150)]))
for x in(-13.4,-9.6,9.8,13.6):LF.pine(m,x,-20,3.4,rng,r=.62)
# plane trees + tea garden
for x,y,h,r in((-23,1.2,8.6,3.3),(-17.6,-1.6,7.8,2.9),(-24.2,8.8,7.6,2.8)):tree(m,x,y,h,r,rng,white=True);m.lathe([(1.0,0),(1.0,.42),(.8,.42)],x,y,0,8,(206,196,176),STONE,smooth=False)
r=np.random.default_rng(31)
for i,(x,y) in enumerate(((-19.6,4.6),(-16.4,3.4),(-13.4,4.4),(-20.4,8.0),(-17.2,7.0),(-13.8,7.8),(-20.6,11.4),(-17.4,10.6),(-14.2,11.2),(-11,9.6),(-10.6,6.0))):
    teatable(m,x,y,r,seat='chair' if i%3==0 else 'stool');occ(x-1,y-1,2,2)
    if i in(2,5,7,9):umbrella(m,x,y,r,1.5,2.5)
m.box(-24.2,12.4,0,-21.2,14.8,2.5,(120,80,50),WOOD,.4,.2);m.shed(-24.2,12.4,-21.2,14.8,2.9,2.45,(150,50,40),CORR,.2,.2,.4);occ(-24.4,12,3.6,3.2)
with m.fy(-24.2,14.82):texq(m,(.1,.05,1.75),(2.9,.05,1.75),(2.9,.05,2.25),(.1,.05,2.25),'ÇAY BAHÇESİ')
# square trees, benches, lamps
for x,y in((20.5,-14.5),(24,-7),(23,11.6),(12.4,12.6),(-7.6,13.2),(12,-13.5)):tree(m,x,y,rng.uniform(4.6,5.6),rng.uniform(1.5,1.9),rng,white=True);m.boxes([(x-.8,y-.8,0,x+.8,y-.65,.35),(x-.8,y+.65,0,x+.8,y+.8,.35),(x-.8,y-.65,0,x-.65,y+.65,.35),(x+.65,y-.65,0,x+.8,y+.65,.35)],(200,190,170),STONE);bush(m,x+.1,y+.1,.5,rng,fl=(220,60,60),h=.4);occ(x-.9,y-.9,1.8,1.8)
for i in range(8):
    a=math.radians(22.5+45*i);bench(m,FC[0]+math.cos(a)*8.0,FC[1]+math.sin(a)*8.0,math.degrees(a)-90+180);
    if rng.random()<.6:p_=(FC[0]+math.cos(a)*7.95,FC[1]+math.sin(a)*7.95);person(m,p_[0]-.35*math.sin(a),p_[1]+.35*math.cos(a),math.degrees(a)+180,rng,rng.choice(['amca','teyze','man','woman2']),sit=True)
for x,y in((6.8,-9.8),(-8.8,3.8),(6.4,4.8),(-9,-9.6),(18.8,-9),(13.4,-1.6),(-5.4,9.6)):globelamp(m,x,y)
simitci(m,10.6,7.4,0,rng);person(m,10.4,6.7,80,rng,'man');person(m,10.7,8.7,260,rng,'kid');simitci(m,20.4,-3.4,90,rng,(40,110,190));person(m,21.4,-3.2,180,rng,'amca')
# wedding dance on the square
hc=(1.6,9.0);n=14;occ(hc[0]-3.6,hc[1]-3.6,7.2,7.2)
for i in range(n):
    a=math.radians(-60+i*17.5);person(m,hc[0]+3.0*math.cos(a),hc[1]+3.0*math.sin(a),math.degrees(a)+180+rng.normal(0,6),r,['man','woman2','man2','woman','man','teyze'][i%6],arms='halay')
bride(m,hc[0]-.4,hc[1]+.3,75,rng);person(m,hc[0]+.5,hc[1]+.2,95,rng,'man2',cols=((28,28,34),(28,28,34)),pose=0)
person(m,hc[0]-2.9,hc[1]-1.9,40,rng,'man',arms='work',pose=0,cols=((150,40,40),(40,40,44)));m.cyl((hc[0]-2.75,hc[1]-1.35,.95),(hc[0]-2.35,hc[1]-1.65,.95),.36,(200,60,40),DIFF,14);person(m,hc[0]-3.5,hc[1]-1.,30,rng,'man',arms='work',pose=0);m.beam((hc[0]-3.1,hc[1]-.75,1.5),(hc[0]-2.75,hc[1]-.55,1.15),.05,(120,70,40),n=8,r1=.11)
for i in range(34):
    a=rng.uniform(0,6.28);d_=rng.uniform(0,2.4);pigeon(m,-6.5+d_*math.cos(a),-9.2+d_*.8*math.sin(a),rng.uniform(0,360),rng)
person(m,-4.4,-8.2,200,rng,'kid',arms='work');person(m,-3.8,-7.4,210,rng,'woman')
for i in range(6):car(m,-37.2+i*2.7,-32.2,90,rng,[(30,32,38),(236,236,234),(40,44,50),None,(230,230,228),None][i],'sedan')
for x,y in((-37,-20),(-30,-20.5),(-22,-19.8)):LF.pine(m,x,y,rng.uniform(7.5,9.5),rng);occ(x-1,y-1,2,2)
# ================= B: right of the square =================
r=np.random.default_rng(77)
put(old2,38.6,3.2,11.6,10.4,seed=21,shopY=True,cumba='full',col=(240,226,196),age=.55)
put(apartment,51.4,2.2,12.6,12.4,4,seed=4,col=(236,204,168),roof='hip',sideX='brick',rail='iron')
put(apartment,64.6,2.2,14.3,12.4,5,seed=9,col=(198,214,196),shopX=True,overX=1.0,roof='hip',sideX='full',rail='mixed',patX='WBBW')
put(apartment,67,-13.5,12,13.0,4,seed=15,col=(240,226,190),shopY=False,shopX=True,overX=1.,roof='flatun',sideX='full',patX='BWWB')
put(apartment,66.6,-33.6,12.4,14.5,5,seed=18,col=(226,186,160),shopY=False,shopX=True,overX=1.,roof='hip',patX='WBBW',rail='solid')
put(apartment,38.6,-14,12,12.6,3,seed=26,col=(214,224,230),shopY=False,roof='hip',sideX='sparse')
put(apartment,38.6,-33.6,12.4,14,5,seed=33,col=(244,232,204),shopY=False,roof='flat',sideX='full',patX='WBBW',rail='panel')
for x,y in((54,-28),(61.5,-29),(53.6,-15),(62.5,-9),(55,-4)):tree(m,x,y,rng.uniform(5.5,7.5),rng.uniform(1.8,2.5),rng)
for i,(x,y,a) in enumerate(((57,-24,90),(60,-24,90),(57.5,-12,270),(60.5,-4.5,90),(54.5,-9,0))):car(m,x,y,a,rng)
# ================= E: apartments, upper left =================
put(apartment,-61.4,2.2,12.9,12.4,5,seed=41,col=(238,214,176),shopX=True,overX=1.,roof='hip',patX='WBBW')
put(apartment,-74.8,2.8,13,11.8,4,seed=44,col=(196,212,216),roof='hip',sideX='sparse')
put(old2,-85,5.2,9,8.6,seed=47,shopY=True)
put(apartment,-61.4,-12.6,12.9,12,4,seed=52,col=(232,190,170),shopY=False,shopX=True,overX=1.,roof='flat',patX='BWB')
put(apartment,-76.6,-12.8,12.6,11.6,3,seed=55,col=(236,228,206),shopY=False,roof='flatun',sideX='brick')
put(apartment,-61.4,-33.4,12.9,13.4,5,seed=58,col=(206,216,192),shopY=False,shopX=True,overX=1.,roof='hip',patX='WBBW')
put(apartment,-77.4,-33,13.4,12.6,4,seed=61,col=(240,220,180),shopY=False,roof='hip',sideX='full')
for x,y in((-63.4,-17),(-70,-17.5),(-63.4,-1.5+1),(-79,-17),(-80,-4)):tree(m,x,y,rng.uniform(5,7),rng.uniform(1.7,2.3),rng)
# ================= D: mosque and the bazaar lane =================
with m.at(*MC,0,math.degrees(MA)):mosque(m,np.random.default_rng(3));
poly([C_(a,b,*MC,MA) for a,b in((-8,-8),(8,-8),(8,12.5),(-8.5,12.5))],255,OCC,OP)
with m.at(*MC,0,math.degrees(MA)):
    sadirvan(m,13.6,9.5);
    for a,b in(((-13,-9.5),(-13,17.5)),((-13,17.5),(-2.2,17.5)),((2.2,17.5),(20,17.5)),((20,17.5),(20,3)),((20,-1),(20,-9.5)),((20,-9.5),(-13,-9.5))):ironfence(m,a,b,1.45)
    for x in(-2.2,2.2):m.cbox(x,17.5,0,.7,.7,2.9,(224,210,182),STONE,par=.2);
    m.cbox(0,17.5,2.9,5.6,.9,.35,(232,220,196),STONE);
    tree(m,13.8,-3.6,9.2,3.7,rng,leaf=.2);tree(m,-10.6,14.4,6,1.9,rng);LF.pine(m,17.6,14.8,6.5,rng,r=1.1);LF.pine(m,-11.3,4,7,rng,r=1.);LF.pine(m,-11.3,9,6.4,rng,r=1.)
    for x,y,a in((9.8,2.2,180),(9.8,5.6,180),(17.6,4.6,0)):bench(m,x,y,a+90)
    for i in range(3):person(m,9.9,1.8+i*1.9,0,rng,'amca',sit=True)
    for x,y,a in((1.5,14,250),(-.4,15.4,265),(4,13.8,200),(11.4,12.6,30),(12.2,6.6,60),(6,16,180)):person(m,x,y,a,rng,rng.choice(['amca','man','amca']))
for a,b in((-12,-8),(18.5,-8),(18.5,16.5)):x,y=C_(a,b,*MC,MA);occ(x-.5,y-.5,1,1)
r=np.random.default_rng(12)
put(shoprow,7.4,29.6,18.2,6.6,4,seed=71,idx=[0,1,3,2]);
teas=[(9.5,45.5),(12.6,46.4),(15.8,45.4),(18.8,46.6),(10.2,49.6),(13.6,50.2),(17.2,49.8),(21.6,49.4),(22.4,46)]
for x,y in teas:teatable(m,x,y,r);occ(x-1,y-1,2,2)
for x,y,h,q in((8.2,43.6,7.6,2.9),(20.6,43.4,7.2,2.6),(24.4,52.8,6.4,2.2)):tree(m,x,y,h,q,rng,white=True)
put(old2,9.2,56.6,14.6,8.6,seed=83,shopY=True,cumba='center',col=(236,210,170))
vinearbor(m,9.4,52.6,20,56.2,2.7,rng)
put(house2,-37.6,30.2,9,8.4,seed=85,stair=False,roof='hip')
put(house1,-38.4,57.4,8.4,7,seed=88,roof='gable')
# ================= C: weekly market =================
r=np.random.default_rng(19)
for j,y in enumerate((36.6,44.2,51.8,59.4)):
    for i in range(8):
        x=45.6+i*4.05+(j%2)*.7
        if (i in(3,) and j in(1,2)) or r.random()<.05:continue
        stall(m,x,y+r.uniform(-.25,.25),r.uniform(-3,3),r,w=3.5,d=2.7);occ(x-2,y-1.6,4,3.6)
tree(m,58.4,46.8,8.4,3.2,rng,white=True);occ(57.6,46,1.6,1.6);tree(m,58.8,54.2,7.4,2.6,rng,white=True)
car(m,41.6,34,90,rng,(60,110,160),'pickup');car(m,41.5,40.5,90,rng,(214,60,50),'pickup');tractor(m,41.6,50,90,rng,(196,34,30),trailer='melon');car(m,41.6,59.5,270,rng,(236,236,234),'van');car(m,41.4,65,270,rng,(210,196,160),'pickup')
with m.fx(79.2,52):
    m.boxes([(-.2,-.2,0,.2,.2,4.2),(8.8,-.2,0,9.2,.2,4.2)],(206,200,188),CONC);m.box(-.2,-.25,3.3,9.2,.12,4.6,(120,122,124));texq(m,(0,.14,3.35),(9,.14,3.35),(9,.14,4.55),(0,.14,4.55),'PAZAR YERİ')
for _ in range(100):
    x,y=r.uniform(42.5,77.5),r.choice([39.9,40.6,47.4,48.2,55.2,55.9,62.6,63.4])+r.normal(0,.35);person(m,x,y,r.choice([0,180,90,270])+r.uniform(-40,40),r)
# ================= G: school, pitch =================
with m.at(-21,-76.6):occ(-21,-76.6,34,11);occ(-8,-66,9,4);school(m,34,11,np.random.default_rng(8))
flagpole(m,8.5,-62.6,9.5,1.7);hoop(m,-20.6,-53.75,0);hoop(m,2.6,-53.75,180)
r=np.random.default_rng(5)
for i in range(5):
    for j in range(9):person(m,6.6+i*1.45,-59.6+j*1.35,250+r.uniform(-8,8),r,'kid',pose=0,cols=((60,110,190) if j%3 else(236,236,234),(44,48,66)))
person(m,8.4,-61.6,80,r,'man2',pose=0);person(m,10,-61.4,85,r,'woman',pose=0)
for _ in range(6):person(m,r.uniform(-18,0),r.uniform(-59,-48.5),r.uniform(0,360),r,'kid')
m.ball(-7,-53,.2,.14,col=(230,120,40))
for a,b in(((-23,-43.8),(-6,-43.8)),((-1,-43.8),(24,-43.8)),((24,-43.8),(24,-76)),((-23,-43.8),(-23,-62))):ironfence(m,a,b,1.5,(60,90,140))
for x,y in((21.5,-47),(21.5,-54),(21.5,-61),(18,-66.5),(16.5,-73.5),(-21.8,-64)):tree(m,x,y,rng.uniform(5.5,7.5),rng.uniform(1.8,2.4),rng,white=True)
pitch(m,-38.4,-75.4,-25.1,-46.6,rng)
for i in range(11):person(m,r.uniform(-37,-26.6),r.uniform(-73,-49),r.uniform(0,360),r,'man2',cols=((206,40,44),(240,240,240)) if i%2 else((236,200,40),(30,50,110)))
m.ball(-31,-60,.15,.13,col=(250,250,250))
# ================= H: right edge =================
put(construction,39.6,-56.6,12.4,11.4,4,seed=6)
pile(m,55.4,-46.6,2.2,1.3,(206,178,130),DIFF);pile(m,55.6,-51,1.7,1.0,(158,152,144),HEAP,.08);bricks=lambda x,y:m.box(x,y,0,x+1.1,y+1.1,1.1,(190,94,60),BRICK,.3);bricks(53.6,-54.4);bricks(55,-54.6);bricks(53.6,-56);occ(53,-57,5,12)
m.lathe([(.05,.6),(.42,.75),(.5,1.2),(.3,1.65)],57.6,-46,0,12,(226,140,40),PAINT);m.beams([(57.2,-46.4,0),(58,-45.6,0)],[(57.6,-46,.9)]*2,.04,(60,60,60));person(m,56.6,-46.2,20,rng,'man',arms='work',cols=((236,150,40),(50,60,90)))
for i in range(3):person(m,42+i*3.4,-44.4,rng.uniform(60,120),rng,'man',arms='work' if i else None,cols=((236,200,60),(50,60,90)))
put(apartment,59.4,-57.4,13,12.6,4,seed=91,col=(214,206,188),shopY=False,roof='hip',sideX='brick')
put(house2,73,-55.5,6.4,9,seed=94,roof='flat',stair=False)
put(apartment,40,-77.4,13,12.6,5,seed=97,col=(240,222,196),shopY=False,roof='hip')
put(shed_shop,56,-76,13,10,4.4,seed=99,idx=[20,21])
# ================= I: top centre =================
with m.at(-52.6,-49.6):watertower(m,14.);occ(-55.5,-52.5,6,6)
put(house2,-67.6,-55.6,8.6,8.4,seed=101,roof='hip');put(house1,-80,-56,9,7.4,seed=103,roof='gable');put(apartment,-61.6,-74.8,12.6,11.6,3,seed=105,shopY=False,roof='hip',sideX='sparse');put(house2,-78.6,-73,9,8.4,seed=107)
for x,y in((-57,-58),(-70.4,-45.6),(-57.6,-46.4),(-82,-46),(-65,-62)):tree(m,x,y,rng.uniform(5,7),rng.uniform(1.6,2.3),rng)
# ================= F: old quarter =================
for i,(x,y,w,d,a,k,sd) in enumerate(((-58.4,30.2,9,8,2,0,201),(-69.2,30.4,8.4,8,-3,1,203),(-80.4,30.8,8.8,7.8,3,0,205),(-57.4,45.4,8.2,7.6,-4,1,207),(-68.6,45.2,9,7.8,2,0,209),(-79.8,45.6,8.6,7.8,-2,2,211),(-58.4,60.2,9,7.8,3,2,213),(-70,59.4,8.4,8,-3,0,215))):
    if k==2:put(house2,x,y,w,d-.6,seed=sd,rot=a,roof='gable')
    else:put(old2,x,y,w,d,seed=sd,rot=a,cumba=['full','center'][k])
for x,y in((-48.8,33),(-59.6,40),(-71,53.6),(-48.4,49.6),(-61,55),(-48.6,64.4)):tree(m,x,y,rng.uniform(4.5,6.5),rng.uniform(1.5,2.1),rng)
gwall(m,(-48.6,45),(-48.6,54),1.7,rng,'stone');gwall(m,(-48.4,60),(-48.2,68),1.6,rng,'stone')
# ================= O: silo, station, railway =================
with m.at(-1.5,-103.4):occ(-1.5,-103.4,31,13);silo(m,np.random.default_rng(4),4,3.1,15.)
def station(m,w,d,rng):
    house2(m,w,d,rng,col=(236,214,168),roof='hip',stair=False,age=.4,stuff=False);chimney(m,w*.3,d*.5,7.0,1.4,.6,rng=rng);chimney(m,w*.7,d*.5,7.0,1.4,.6,rng=rng)
    with m.fy(0,d):signb(m,w*.5-2.6,w*.5+2.6,4.15,.95,'İSTASYON',n=1.52,th=.08)
put(station,-27,-104.6,12,7,seed=110)
with m.at(0,0):track(m,-60,45,-113.6,rng);track(m,-60,45,-118.2,rng)
loco(m,-31.5,-113.6,rng)
for i,k_ in enumerate(('box','tank','hopper','box')):wagon(m,-18+i*12.6,-113.6,rng,k_)
wagon(m,-24,-118.2,rng,'hopper');wagon(m,-11.4,-118.2,rng,'box')
for i in range(3):tractor(m,16.5-i*9.5,-85.6,0,rng,trailer='wheat')
for x,y in((-12,-90),(-8,-88.4),(-33,-92),(-37,-88)):tree(m,x,y,rng.uniform(5.5,7.5),rng.uniform(1.8,2.4),rng)
# ================= homesteads =================
def homestead(x,y,w,d,sd,kind='gable',gate='y',veg=True,arbor=True,rot=0,two=False,walls=('Y','X','x','y'),wk=None):
    r=np.random.default_rng(sd);wk=wk or pick(r,['briq','stone','plaster','stone','briq']);h=r.uniform(1.25,1.65);hw,hd=min(w-7,r.uniform(8,9.4)),r.uniform(6.6,7.4)
    if veg:
        vx0,vx1=x+w*.50,x+w-1.2;vy0,vy1=y+hd+3.2,y+d-1.2;Zl=G[yy(vx0,vy0,vx1,vy1)];Zl[:]=(Zl*.45+np.array((120,90,64))*.55).astype(np.uint8)
        for i,q in enumerate(np.arange(vy0+.5,vy1,1.0)):vegrow(m,vx0+.4,vx1-.3,q,r,kind=int((i+sd)%4))
        occ(vx0,vy0,vx1-vx0,vy1-vy0,0,0)
    occ(x+1.2,y+1.2,hw,hd)
    with m.at(x+1.2,y+1.2):(house2(m,hw,hd,r,roof=kind) if two else house1(m,hw,hd,r,roof=kind))
    E={'y':((x,y),(x+w,y)),'Y':((x,y+d),(x+w,y+d)),'x':((x,y),(x,y+d)),'X':((x+w,y),(x+w,y+d))}
    for e in walls:gwall(m,*E[e],h,r,wk,gate=(.62 if e in 'yY' else .35,2.6) if e==gate else None)
    if arbor:vinearbor(m,x+1.6,y+hd+1.6,x+min(hw,w*.46),y+hd+4.8,2.5,r);teatable(m,x+3.4,y+hd+3.2,r,n=.8,seat='chair')
    for _ in range(int(r.integers(2,4))):
        a,b=x+r.uniform(hw+2.4,w-1.2),y+r.uniform(1.2,hd+2)
        if free(a,b):fr=pick(r,[None,(236,150,50),(200,40,44),(240,196,90)]);tree(m,a,b,r.uniform(3.2,4.6),r.uniform(1.2,1.7),r,fruit=fr);occ(a-.6,b-.6,1.2,1.2)
    a,b=x+1.5,y+d-1.6
    if r.random()<.7:woodpile(m,a,b+.8,0,r,2.4,1.1)
    else:m.shed(x+.3,y+d-3.2,x+3.2,y+d-.3,2.2,1.8,(150,120,100),CORR,.3,.8);m.boxes([(x+.3,y+d-3.2,0,x+3.2,y+d-.3,1.8)],(176,160,140),BRIQ,.3,.5)
    q=y+hd+5.6
    if q<y+d-3:m.beams([(x+1.4,q,0),(x+w*.46,q,0)],[(x+1.4,q,1.95),(x+w*.46,q,1.95)],.04,(120,100,80));laundry(m,x+1.4,x+w*.46,q,1.9,r,(.5,1.1))
    for _ in range(int(r.integers(3,8))):chicken(m,x+r.uniform(1,w*.5),y+r.uniform(hd+4.6,d-1),r.uniform(0,360),r)
    person(m,x+r.uniform(w*.5,w-1.5),y+r.uniform(hd+3.4,d-1.5),r.uniform(0,360),r,'teyze',arms='work');person(m,x+r.uniform(2,w*.45),y+hd+r.uniform(5,6.5),r.uniform(0,360),r,rng.choice(['kid','amca']))
homestead(8.4,76.4,17.4,18,301,'gable');homestead(-10.4,76.4,17.6,18.4,303,'hip');homestead(-29.4,76.6,17.8,19.6,305,'gable',two=True);homestead(-48,77,17.4,20.6,307,'gable')
homestead(6.4,100.4,19.4,19.4,309,'gable',gate='x');homestead(38.4,76.4,18.4,18.6,311,'gable');homestead(58,76.4,18.4,18.6,313,'hip');homestead(89.8,78,17,18,315,'gable')
homestead(-108,-17,17,19.4,317,'gable',gate='X',wk='stone');homestead(-128,-16,17,18.4,319,'hip',wk='stone');homestead(-109,28.6,16.6,18,321,'gable')
# ================= stream side =================
r=np.random.default_rng(9)
for s in np.linspace(0,1,64):
    i=s*(len(STREAM)-1);k_=int(min(i,len(STREAM)-2));p=STREAM[k_]+(STREAM[k_+1]-STREAM[k_])*(i-k_);t=STREAM[k_+1]-STREAM[k_];t/=np.linalg.norm(t);nn=np.array([-t[1],t[0]])
    for sd in(-1,1):
        for _ in range(9):
            o=p+nn*sd*r.uniform(2.6,3.9)+t*r.uniform(-1.4,1.4)
            if 14.4<o[1]<29.6 or not inview(*o):continue
            with m.at(0,0,gz(*o)):grass(m,[o],r,h=r.uniform(.7,1.25),col=(128,152,78),k=12,sp=.16,w=.03)
        if r.random()<.42:
            o=p+nn*sd*r.uniform(5.2,7.6)
            if inview(*o,top=16) and not(12.4<o[1]<31.6) and free(*o) and zone(*o) in(0,1,8,15):(poplar(mm(*o),*o,r.uniform(12,16.5),r) if r.random()<.6 else tree(mm(*o),*o,r.uniform(5.5,8),r.uniform(2,2.8),r,col=(150,166,104)));occ(o[0]-.8,o[1]-.8,1.6,1.6)
playground(m,89.6,-16,rng);occ(89.2,-17,10,6);
for x,y in((92.4,-25),(90.8,-3.4),(95.4,-1.4),(91,5.6),(95,8.6),(91.4,11.6),(95.6,-27)):tree(m,x,y,rng.uniform(5,7.2),rng.uniform(1.7,2.4),rng,white=True);occ(x-.6,y-.6,1.2,1.2)
for x,y,a in((90.6,-9,-90),(91,1.4,-90),(94.6,4,-90)):bench(m,x,y,a)
for i in range(7):goose(m,99.4+r.uniform(-.8,1.4),-8+i*.9+r.uniform(-.3,.3),r.uniform(60,110),r)
# ================= crops =================
def fill(poly_,dens,r):
    p=np.array(poly_);a,b=p.min(0),p.max(0);n=int((b-a).prod()*dens);Q=r.uniform(a,b,(n,2));u=(Q[:,0]-Q[:,1])*R2;v=(Q[:,0]+Q[:,1])*R2*.5;Q=Q[(np.abs(u)<98)&(np.abs(v)<57)];return Q
def inzone(Q,zs):
    j=np.clip(((Q-X0)*PPM).astype(int),0,N-1);o=np.clip(((Q-X0)*OP).astype(int),0,300*OP-1);return Q[np.isin(Z[j[:,1],j[:,0]],zs)&(OCC[o[:,1],o[:,0]]==0)]
r=np.random.default_rng(15)
for p in WHEAT:Q=inzone(fill(p,19,r),[6]);c=np.array([(206,186,124),(214,194,134),(196,178,112)])[r.integers(0,3,len(Q))];grass(m,Q,r,h=.88,col=c,k=3,mat=STRAW,sp=.05,w=.032);print('wheat',len(Q))
Q=inzone(fill(WHEAT[1],.10,r),[6]);leaves(m,[(a,b,.82) for a,b in Q],[.16]*len(Q),5,.13,(214,40,34),r,mat=DIFF)
gx_=np.stack(np.meshgrid(np.arange(108,150,.85),np.arange(-60,14,.66)),-1).reshape(-1,2);gx_=gx_+r.normal(0,.10,gx_.shape);gx_=gx_[(np.abs((gx_[:,0]-gx_[:,1])*R2)<98)&((gx_[:,0]+gx_[:,1])*R2*.5<57)];gx_=inzone(gx_,[8]);sunflowers(m,gx_,r);print('sunflowers',len(gx_))
# ================= traffic =================
r=np.random.default_rng(44)
def lane(L,ax,c,rot,kinds=None):
    for i,t in enumerate(L):
        k_=(kinds or [None]*99)[i];x,y=(t,c) if ax=='x' else(c,t)
        if k_=='bus':bus(m,x,y,rot,r)
        elif k_=='tractor':tractor(m,x,y,rot,r,trailer='straw')
        elif k_=='taxi':car(m,x,y,rot,r,taxi=True)
        elif k_=='moto':moto(m,x,y,rot,r);person(m,x-.15*math.cos(math.radians(rot)),y-.15*math.sin(math.radians(rot)),rot,r,'man',sit=True,z=.42)
        elif k_=='wed':
            car(m,x,y,rot,r,(246,246,244),'sedan',dust=0.);
            with m.at(x,y,0,rot):leaves(m,[(1.5,0,1.0),(1.2,.3,1.02),(1.2,-.3,1.02)],[.24]*3,40,.12,(214,40,70),r,mat=DIFF);leaves(m,[(1.4,0,1.0)],[.4],36,.12,(250,240,240),r,mat=DIFF);m.quad((2.2,-.8,.8),(-1.,-.1,1.55),(-1.,.1,1.55),(2.2,-.6,.8),(230,60,90));m.quad((2.2,.8,.8),(-1.,.1,1.55),(-1.,-.1,1.55),(2.2,.6,.8),(230,60,90))
        else:car(m,x,y,rot,r,kind=k_ or r.choice(['sedan','sedan','sedan','hatch','wagon','van','pickup']))
lane((-118,-96,-70,-52,-24,-8,16,47,70,92,118),'x',24.4,0,['pickup',None,'sedan','minibus','wed','wagon',None,'tractor','sedan','minibus',None])
lane((-104,-80,-62,-30,-13,6,44,60,97),'x',20.7,180,[None,'van','sedan','sedan','minibus','moto','sedan','hatch',None])
for i,x in enumerate((11.4,16.6,21.6)):car(m,x-1,18.7,180,r,taxi=True)
for x in(-20.5,-15.4,-10):car(m,x,18.7,180,r)
for x in(51.5,57,68,-58,-64,-71):car(m,x,18.7,180,r)
for x in(-32,-22,42,49,55,67,73,-56,-62,-75):
    if r.random()<.75:car(m,x,25.4,0,r)
lane((-120,-96,-64,-26,-4,48,66,90),'y',30.2,90,['pickup',None,None,'sedan','van','minibus','sedan','tractor'])
lane((-104,-74,-50,-14,8,42,60,84),'y',33.9,270,[None,'bus','sedan','sedan','moto','hatch','pickup',None])
lane((-58,-24,8,50,96),'y',82.6,90,['sedan','minibus','pickup','sedan',None]);lane((-70,-40,-6,40,60),'y',85.6,270,[None,'sedan','van','sedan','tractor'])
for y in(-30,-24.5,-8,-2,-54,-66):car(m,-45.8,y,90,r)
for x in(-34,-20,-13,4,12,46,53,62):
    if r.random()<.8:car(m,x,-41,0,r)
lane((-28,20,70),'x',-37.6,180);lane((-2,58),'x',73.8,0,['moto',None]);lane((-14,46),'x',70.6,180)
busstop(m,3.5,29.6,180);busstop(m,-29.5,16.2,0)
for i in range(5):person(m,-31+i*.9,16.6,95,r)
# ================= street furniture =================
for x in(-96,-72,-48.6,-24,0,22,46,70,92):
    if x!=22:lamp(m,x,16.2,90)
    lamp(m,x+12,27.9,-90)
for y in(-70,-48,-26,-4,42,62,84):lamp(m,27.2,y,0);lamp(m,36.8,y+11,180)
PL=[(-110,29.4),(-84,29.4),(-62,28.4),(-38.6,28.6)]
def poles(L,rot,wood=False,h=8.6):
    for i,(x,y) in enumerate(L):upole(m,x,y,h,rot,wood,tr=i==1)
    for a,b in zip(L[:-1],L[1:]):wires(m,a,b,h,rot,rot)
poles([(-39.4,29.2),(-39.6,54),(-39.6,75.8)],0);poles([(-39.6,75.8),(-15,75.9),(7.4,76),(26.6,76.2)],90,True);poles([(26.6,76.2),(26.2,98),(26,122)],0,True)
poles([(-48.8,-84),(-48.8,-62),(-48.8,-43.8),(-48.8,-16.4)],0);poles([(78.8,-84),(78.9,-60),(78.9,-43.8),(79,-15.6)],0);poles([(38.6,75.9),(58,76),(79,76)],90,True);poles([(-84.6,-78),(-84.4,-52),(-84.4,-24),(-84.6,-2)],0,True);poles([(89.4,-46),(89.3,-30),(89.3,14),(89.4,31),(90,58)],0)
poles([(-91,-24),(-91.4,-2),(-91.4,18)],0,True)
for x,y,a in((-40.6,17.4,0),(39,28.6,0),(-48.9,-37,90),(27,-33,90),(66,69.2,0),(79.4,68,90),(4,69.6,0),(-34,69.2,0),(89,18,0)):dumpster(m,x,y,a,r);occ(x-1.3,y-1.3,2.6,2.6)
with m.at(-47.8,-74):trafo(m,rng);occ(-47.8,-74,3,3)
nest(m,-39.6,54,8.55,np.random.default_rng(1))
with m.at(*MC,0,math.degrees(MA)):cesme(m,-8.2,18.2,0);person(m,-8.2,20.0,-90,rng,'teyze',arms='work',pose=0);person(m,-6.2,20.2,-120,rng,'kid')
for U_,V_,z_,a_ in((-82.5,48.2,20,8),(-79.2,46.6,21,-4),(-76.4,49.4,19.4,14)):
    q_=(V_+.8660254*z_)/(.5*R2);flystork(m,(q_+U_/R2)/2,(q_-U_/R2)/2,z_,a_-25,rng)
harvester(m,-1.6,113.4,90,np.random.default_rng(2));occ(-5,108,7,10)
tractor(m,-111.5,-28.4,0,np.random.default_rng(4),(40,110,60));plough(m,-111.5,-28.4,0)
for i in range(6):stork(m,-117-i*1.5+rng.uniform(-.4,.4),-28.4+rng.uniform(-1.6,1.6),0,rng.uniform(-60,60),rng,1.15)
person(m,99.2,9.5,10,rng,'amca',sit=True,z=.0);m.beam((99.7,9.5,.9),(102.6,10.4,1.7),.02,(120,90,50))
# street trees along the avenue
for x in list(np.arange(-82,-48,8.4))+list(np.arange(42,78,8.6))+list(np.arange(-34,24,9.6)):
    if free(x,27.7):tree(m,x,27.8,rng.uniform(4.2,5.2),rng.uniform(1.2,1.5),rng,white=True)
for y in(-29,-20,-9,1):tree(m,27.3,y,rng.uniform(4.2,5.),rng.uniform(1.2,1.5),rng,white=True)
for y in(46,55,64):tree(m,27.4,y,rng.uniform(4.2,5.),rng.uniform(1.2,1.5),rng,white=True)
# ================= people =================
def crowd(n,x0,y0,x1,y1,zs,r,kinds=None):
    c=0;t=0
    while c<n and t<n*20:
        t+=1;x,y=r.uniform(x0,x1),r.uniform(y0,y1)
        if zone(x,y) in zs and free(x,y):person(m,x,y,r.choice([0,90,180,270])+r.uniform(-30,30),r,kinds and r.choice(kinds));c+=1
crowd(34,-10,-16,25,14.5,[5],r);crowd(9,-39,11,-25,15,[3],r);crowd(16,-24,26.8,26,28.4,[3],r);crowd(20,38,15.4,79,17.6,[3],r);crowd(16,8,36.6,25.5,42.2,[4],r);crowd(16,-82,15.4,-48,17.6,[3],r);crowd(12,26,-34,28.4,14,[3],r);crowd(8,35.6,-34,38,14,[3],r);crowd(10,-48,-40,-39.9,14,[3],r);crowd(9,79.4,-34,81,15,[3],r);crowd(8,-85,40,-46,60,[4],r);crowd(9,-40,68,80,70,[3],r);crowd(8,38,26.8,79,29,[3],r);crowd(6,-40,95,30,100,[14],r)
for x,y in((-6.5,72.2),(-5.4,73),(-3.9,72)):person(m,x,y,rng.uniform(0,360),r,'kid')
# flock on the lane by the wheat
r=np.random.default_rng(66);SP=[]
for i in range(300):
    if len(SP)>=44:break
    p=(r.uniform(-31,-6),r.uniform(97.2,103));
    if all((p[0]-a)**2+(p[1]-b)**2>.95 for a,b in SP):SP.append(p)
for a,b in SP:sheep(m,a,b,r.uniform(-28,28)+0,r)
person(m,-33,100.4,0,r,'amca');dog(m,-4,99,170,r);dog(m,-32,103.4,20,r,(60,54,50));dog(m,3.4,17,30,r,(190,150,100),.8);dog(m,60,30.6,200,r,(230,220,200),.8)
# ================= weeds, bushes, scattered trees =================
r=np.random.default_rng(88)
Q=r.uniform(-140,140,(150000,2));Q=Q[(np.abs((Q[:,0]-Q[:,1])*R2)<98)&(np.abs((Q[:,0]+Q[:,1])*R2*.5)<57)];Q0=inzone(Q,[0]);Q1=inzone(Q,[1]);Q1=Q1[r.random(len(Q1))<.40]
for q,h in((Q0,.30),(Q1,.24)):
    q=q[sdist(q[:,0],q[:,1])>4.8];c=np.array([(138,152,82),(166,162,98),(122,142,72),(186,172,112)])[r.integers(0,4,len(q))];grass(m,q,r,h=h,col=c,k=5,sp=.13);print('tufts',len(q))
Q=r.uniform(-140,140,(900,2));c=0
for x,y in Q:
    if not inview(x,y,top=8) or not free(x,y) or zone(x,y) not in(0,1) or sdist(np.array(x),np.array(y))<5:continue
    if zone(x,y)==1 and r.random()<.55:continue
    if 36<x<81 and 27<y<70:continue
    k_=r.random();c+=1
    if k_<.42:bush(mm(x,y),x,y,r.uniform(.5,1.0),r)
    elif k_<.86:tree(mm(x,y),x,y,r.uniform(4,7),r.uniform(1.4,2.4),r)
    else:LF.pine(mm(x,y),x,y,r.uniform(6,10),r)
    occ(x-1.6,y-1.6,3.2,3.2)
print('wild plants',c)
for y in np.arange(-46,20,3.1):
    if inview(-93.2,y,top=14):poplar(m,-93.4+r.normal(0,.3),y,r.uniform(12,16),r)
n=m.save('town.scn');print('triangles',n)
with open('ground.bin','wb') as f:np.array([N,N],np.int32).tofile(f);np.array([X0,X0,PPM],np.float32).tofile(f);G.tofile(f)
print('done',round(time.time()-t0,1))
