import json
"""Places under the open sky. Origin where the picture of the town was taken; x as in the town, y the other way round."""
from room import *
import sys,pack
SUN=(-.242,-.703,.669);SC=(3.1,2.85,2.4);SKY=((.42,.62,1.0),(.95,1.02,1.08),(.32,.30,.27))
class Yard(Room):
    def __init__(s,x0,y0,x1,y1,R=14.6,seed=1,pano='bahce'):
        super().__init__(x1-x0,y1-y0,6,seed);s.B=(x0,y0,x1,y1);s.R=R
        an=np.linspace(0,2*np.pi,49)
        with s.on(solid=False):
            ring=json.load(open('../pano/ring.json'))[pano];n=len(ring);rr=[ring[q%n] for q in range(n+1)];az=[-q/n*2*np.pi for q in range(n+1)]
            def add(a,b,c,d):s.add([[a,b,c],[a,c,d]],None,None,'pano')
            for q in range(n):
                p=lambda i,r_,z:(r_*math.cos(az[i]),r_*math.sin(az[i]),z);r0,r1=rr[q],rr[q+1]
                for t in range(4 if min(r0,r1)>R-.25 else 0):f0,f1=t/4,(t+1)/4;g=lambda e,f:(R-.25)*(1-f)+e*f;add(p(q+1,g(r1,f0),-.002),p(q+1,g(r1,f1),-.002),p(q,g(r0,f1),-.002),p(q,g(r0,f0),-.002))
                for z0,z1 in((-.01,3.),(3.,9.),(9.,30.)):add(p(q,r0,z0),p(q+1,r1,z0),p(q+1,r1,z1),p(q,r0,z1))
                add(p(q,r0,30.),p(q+1,r1,30.),(0,0,42.),(0,0,42.))
    def ground(s,m,col=None,cell=.5,fn=None):
        """disc of ground; fn(x,y) may pick another material and colour for a cell"""
        R=s.R;n=int(R/cell)+1
        for i in range(-n,n):
            for j in range(-n,n):
                x,y=i*cell,j*cell;P=[(x,y),(x+cell,y),(x+cell,y+cell),(x,y+cell)]
                if min(math.hypot(*p) for p in P)>R:continue
                P=[(p[0]*min(1,R/max(1e-6,math.hypot(*p))),p[1]*min(1,R/max(1e-6,math.hypot(*p)))) for p in P];mm,c=(fn(x+cell/2,y+cell/2) if fn else None) or (m,col);sz=MAT[mm][3];s.add([[(*P[0],0),(*P[1],0),(*P[2],0)],[(*P[0],0),(*P[2],0),(*P[3],0)]],None,[[(P[k][0]/sz,P[k][1]/sz) for k in t] for t in((0,1,2),(0,2,3))],mm,col=c)
    def line(s,pts,w=.07,m='duz',col=(240,240,236),z=.006,close=False):
        P=np.array(pts,float);P=np.vstack([P,P[:1]]) if close else P
        with s.on(solid=False):
            for a,b in zip(P,P[1:]):
                d=unit(b-a);n=np.array([-d[1],d[0]])*w/2;a=a-d*w/2*0;s.grid((*(a-n),z),(*(b-a),0),(*(n*2),0),m,max(1,int(np.linalg.norm(b-a)/.8)),1,uv=(0,0,1,1),col=col,gloss=.15)
    def arc(s,cx,cy,r,a0,a1,**k):n=max(6,int(abs(a1-a0)/8));s.line([(cx+r*math.cos(math.radians(a0+(a1-a0)*i/n)),cy+r*math.sin(math.radians(a0+(a1-a0)*i/n))) for i in range(n+1)],**k)
    def tree(s,x,y,h=6.,r=2.6,seed=1,trunk=.2,col=(74,120,52),n=1500,low=.42,leaf=.17):
        rng=np.random.default_rng(seed);t=h*low
        s.tube([(x,y,0),(x+.05,y+.04,t*.5),(x-.03,y+.02,t),(x+.06,y,h*.72)],[trunk*1.35,trunk,trunk*.85,trunk*.35],'kabuk',12,smooth=4)
        for i in range(8):a=i*2.4+rng.uniform(0,.6);z=t*(.85+.10*(i%4));e=(x+math.cos(a)*r*rng.uniform(.5,.75),y+math.sin(a)*r*rng.uniform(.5,.75),z+h*rng.uniform(.18,.34));s.tube([(x,y,z-.15),((x+e[0])/2,(y+e[1])/2,(z+e[2])/2-.05),e],[trunk*.45,trunk*.28,.03],'kabuk',7,smooth=3)
        blobs=[(x,y,h*.80,r*.75)]+[(x+math.cos(a)*r*.55,y+math.sin(a)*r*.55,h*rng.uniform(.58,.80),r*rng.uniform(.42,.6)) for a in np.linspace(0,6.283,8)[:-1]]
        P=[];N_=[];U=[];C=[]
        for i in range(n):
            b=blobs[int(rng.integers(len(blobs)))];d=unit(rng.normal(size=3));q=np.array(b[:3])+d*b[3]*rng.uniform(.72,1.05)*np.array([1,1,.72]);u=unit(np.cross(d,rng.normal(size=3)));v=unit(np.cross(d+rng.normal(size=3)*.35,u));L=leaf*rng.uniform(.7,1.4);a,b_,c,e=q-u*L*.5,q+v*L*.42,q+u*L*.6,q-v*L*.42;nn=unit(d+np.array([0,0,.5]));k=rng.uniform(.72,1.25)*(.75+.35*max(0,d[2]));cc=np.array(col)*k*np.array([rng.uniform(.9,1.15),1,rng.uniform(.8,1.1)])
            for tr in((a,b_,c),(a,c,e),(c,b_,a),(e,c,a)):P.append(tr);N_.append([nn]*3);C.append(cc)
        with s.on(solid=False,wall=5):s.add(P,N_,None,'mat',col=np.array(C))
    def pole(s,x,y,h=4.2,main=False,power=(9,7.6,5.6)):
        s.lathe([(.10,0),(.10,.12),(.05,.18),(.035,h),(0,h)],'duz',12,cx=x,cy=y,col=(50,60,58),gloss=.4)
        with s.on(solid=False,wall=5):s.lathe([(.02,h),(.17,h+.12),(.20,h+.42),(.03,h+.50),(0,h+.5)],'isik',14,cx=x,cy=y,col=(255,232,190));s.lathe([(.21,h+.42),(.10,h+.52),(0,h+.60)],'duz',14,cx=x,cy=y,col=(50,60,58))
        s.lamp(x,y,h-.05,power,.12,main)
    def save(s,name,title,door,pano,cam,H=2.6,spp=64,walls=((0,1,0,-99),(-1,0,0,-99),(0,-1,0,-99),(1,0,0,-99)),**k):
        x0,y0,x1,y1=s.B;main=[l for l in s.lights if l[3]][0]
        d=meta(s,name=title,door=door,pano=pano,panoYaw=0,outdoor=True,key=dict(day=dict(dir=list(SUN),col=list(SC)),night=dict(pos=list(main[0]),col=list(main[2]),reach=16)),mix=dict(day=[1.,0.],night=[0.,1.]),cam=dict(yaw=cam[0],pitch=cam[1],dist=cam[2]),**k);d['size']=[x1-x0,y1-y0,H]
        pack.save(name,s,d,sun=(SUN,SC),sky=SKY,lamps=s.lights,outdoor=True,nsky=(.035,.05,.10),bounds=((x0,y0,0),(x1,y1,H)),walls=list(walls)+[(0,0,-1,-H-.45)],spp=spp,probe=(1.6,.75))
def bahce():
    m=Yard(-9,-7.4,9,7.4,14.6,51,'bahce')
    def g_(x,y):
        r=math.hypot(x*.86,y)
        if y>6.9 or r>9.3:return('cim',(176,182,160)) if (x*.7+y*.4+math.sin(x*1.1)*1.2)%5>1.6 else('toprak',(206,198,184))
        return None
    m.ground('parke_tasi',(224,218,208),.5,g_)
    m.tree(1.2,1.1,7.2,4.0,3,.34,(80,124,54),2600,.44,.21);m.tree(-7.6,5.9,5.2,2.0,5,.15,(92,138,60),900,.45,.17);m.tree(7.9,5.7,5.6,2.2,6,.16,(70,112,50),1000,.45,.17)
    m.lathe([(.70,0),(.74,.02),(.74,.40),(.70,.44),(.48,.44),(.48,.38),(0,.38)],'beton',24,cx=1.2,cy=1.1,col=(230,224,210));m.lathe([(0,.385),(.48,.385)],'cim',18,cx=1.2,cy=1.1,flip=True)
    for q in range(5):a=q*1.257+.5;m.seat(1.2+.60*math.cos(a),1.1+.60*math.sin(a),math.degrees(a),.45,style='bench') if q%2==0 else None
    # the hut where tea is made
    with m.at(-2.2,6.3,0):
        for a in((-1.7,.0,0,1.7,1.7,1.0),):m.box(*a,'tahta',f='XxyY',cell=.4,col=(200,170,140))
        m.box(-1.85,-.22,1.0,1.85,.35,1.05,'ceviz',bev=.01,cell=.3);[m.box(a-.05,.0,1.0,a+.05,.10,2.35,'ceviz') for a in(-1.65,0,1.65)];[m.box(a-.05,1.6,0,a+.05,1.7,2.35,'ceviz') for a in(-1.65,1.65)];m.box(-1.7,1.6,1.0,1.7,1.7,2.35,'tahta',f='yY',cell=.4,col=(200,170,140));[m.box(s*1.7-.02,.35,1.0,s*1.7+.02,1.7,2.35,'tahta',f='Xx',cell=.4,col=(200,170,140)) for s in(-1,1)]
        with m.on(solid=False,wall=5):m.box(-2.1,-.7,2.35,2.1,2.0,2.42,'tahta',cell=.6,col=(150,70,54));m.box(-2.12,-.72,2.30,2.12,-.66,2.50,'duz',col=(28,96,62));m.grid((-1.1,-.7215,2.31),(2.2,0,0),(0,0,.18),'duz',col=(28,96,62))
        for z in(1.35,1.75):m.box(-1.5,1.36,z-.025,1.5,1.6,z,'ceviz',cell=.6)
        for q in range(14):m.put('cay_bardak',-1.4+q*.2,1.48,1.35);m.packet('kutu%d'%[0,1,5][q%3],-1.4+q*.2,1.5,1.75,.12,.07,.16) if q%4 else None
        with m.at(-.9,1.1,1.0):m.lathe([(0,.0),(.19,.0),(.205,.03),(.205,.50),(.18,.54),(0,.56)],'metal',24,col=(214,140,92),gloss=.85);m.put('caydanlik',0,0,.555,240,.75)
        m.box(-1.6,.7,.0,1.6,1.4,1.0,'ceviz',f='yZ',cell=.4) if False else None
    m.item('tepsi',-1.3,6.27,1.05);m.item('sekerlik',-2.9,6.25,1.05);m.stand('garson',-2.2,5.62,-90,'counterfront');m.stand('ocak',-2.4,7.0,-90,'counter',table=1.05,edge=.40)
    # tables of plastic and wood, umbrellas
    T=((-5.6,1.7,10),(-2.6,.4,-6),(-5.3,-2.6,20),(-1.7,-3.5,0),(4.4,-1.2,-12),(2.0,-4.3,8),(5.6,2.4,0),(6.2,-4.6,15))
    for i,(x,y,r) in enumerate(T):m.table(x,y,.85,.85,.73,'duz',kind=['okey','cay','cay','okey','cay','kahvalti','cay','cay'][i],cloth='kareli' if i in(1,4,5) else None,seats=(0,90,180,270) if i not in(6,) else(0,180),chair='sandalye_plastik',sh=.452,gap=.30,r=r,leg='plastik',col=(240,240,234) if i%2 else (150,96,60))
    for x,y,c in((-5.45,-2.75,(196,60,50)),(2.0,-4.3,(40,110,80)),(5.9,2.6,(230,190,90))):
        px,py=x+.62,y+.62;m.tube([(px,py,0),(px,py,2.75)],.022,'krom',8);m.lathe([(0,0),(.26,0),(.26,.10),(0,.10)],'beton',18,cx=px,cy=py)
        with m.on(solid=False,wall=5):
            for q in range(8):
                a0,a1=q*math.pi/4,(q+1)*math.pi/4;R=1.45;A=(px,py,2.72);B=(px+R*math.cos(a0),py+R*math.sin(a0),2.22);C=(px+R*math.cos(a1),py+R*math.sin(a1),2.22);cc=c if q%2 else (244,240,230);m.add([[A,B,C],[A,C,B]],None,None,'kumas',col=cc);dz=np.array([0,0,-.16]);Bn=np.array(B);Cn=np.array(C);m.add([[B,Bn+dz,Cn+dz],[B,Cn+dz,C],[Cn+dz,Bn+dz,B],[C,Cn+dz,B]],None,None,'kumas',col=cc)
    # low fence with boxes of geraniums, an opening on the near side
    for a,b in(((-8.8,-7.0),(-2.0,-7.0)),((2.0,-7.0),(8.8,-7.0)),((-8.8,-7.0),(-8.8,4.6)),((8.8,-7.0),(8.8,4.4))):
        a,b=np.array(a),np.array(b);L=np.linalg.norm(b-a);d=(b-a)/L;ang=math.degrees(math.atan2(d[1],d[0]))
        with m.at(a[0],a[1],0,ang):
            [m.box(0,-.02,z-.03,L,.02,z+.03,'ahsap',cell=.8,col=(236,232,222)) for z in(.25,.62)];[m.box(i*.16,-.045,.05,i*.16+.09,-.02,.80,'ahsap',col=(236,232,222),cell=2) for i in range(int(L/.16))]
            for i in range(int(L/2.2)):
                x=1.0+i*2.2;m.box(x-.45,.03,.55,x+.45,.22,.72,'ahsap',cell=1)
                rng=np.random.default_rng(int(x*9+a[0]))
                with m.on(solid=False):[m.leaf((x-.4+rng.uniform(0,.8),.12+rng.uniform(-.05,.05),.71),rng.uniform(0,6.28),rng.uniform(.3,1.2),rng.uniform(.10,.17),.07,(70,120+int(rng.integers(20)),50),.15) for _ in range(26)];[m.ball(x-.4+rng.uniform(0,.8),.12+rng.uniform(-.07,.07),.84+rng.uniform(-.03,.06),.030,'mat',n=7,k=5,col=[(214,40,50),(236,90,120),(250,240,240)][int(rng.integers(3))]) for _ in range(11)]
    # strings of bulbs
    for p,q in(((1.2,1.1,3.3),(-7.4,-6.4,2.7)),((1.2,1.1,3.3),(7.6,-6.4,2.7)),((1.2,1.1,3.3),(-4.0,6.2,2.6))):
        with m.on(solid=False,wall=5):
            P=[tuple(p[k]+(q[k]-p[k])*t-(k==2)*.55*math.sin(math.pi*t) for k in range(3)) for t in np.linspace(0,1,15)];m.tube(P,.006,'siyah',4,caps=False);[m.ball(a,b,c-.05,.034,'isik',n=8,k=6,col=(255,220,160)) for a,b,c in P[1:-1]]
        for t in(.35,.7):m.lamp(*[p[k]+(q[k]-p[k])*t-(k==2)*.55 for k in range(3)],(1.6,1.25,.8),.08)
    m.pole(4.0,.9,3.6,True,(8.5,7.2,5.4));m.pole(-7.8,-4.6,3.2);m.pole(-4.6,4.9,3.2,False,(5,4.2,3.1))
    for x,y in((-3.3,4.9),(7.6,-6.2)):m.plant(x,y,1.0,1,(170,90,60),int(x*x))
    m.item('kedi_oturan',2.6,.3,0,-60);m.stand('salon',-1.0,-1.9,40,'talk');m.stand('cit',7.9,-2.6,0,'wall');m.stand('agac',.3,-.15,60,'talk')
    m.save('bahce','Çay Bahçesi',{'in':[0,-6.6],'out':[0,-8.6],'yaw':1.5708},'bahce',(1.45,.27,6.0),H=2.75)
def pazar():
    from dukkan import tezgah,M_
    m=Yard(-11,-7.6,11,7.6,14.6,61,'pazar');m.ground('beton',(206,204,200),.6,lambda x,y:('asfalt',(220,220,220)) if abs(y)<1.75 or abs(x)<1.0 else None)
    C=[(214,60,50),(40,110,180),(250,200,70),(40,130,80),(240,236,226),(230,120,50)]
    def awning(x,y,w,d,r,c,z=2.35):
        with m.at(x,y,0,r):
            with m.on(solid=False,wall=5):
                [m.tube([(a,b,0),(a,b,z+(.28 if b>0 else 0))],.020,'krom',6) for a in(-w/2,w/2) for b in(-d/2,d/2)]
                n=8
                for q in range(n):
                    x0,x1=-w/2-.1+(w+.2)*q/n,-w/2-.1+(w+.2)*(q+1)/n;cc=c if q%2 else (246,242,232);f=lambda u,v:(x0+(x1-x0)*u,-d/2-.35+(d+.6)*v,z-.06+.34*v-.10*math.sin(v*3.14)*(.6+.4*math.sin(u*3.14)));m.sheet(f,2,6,'kumas',uv=(0,0,2,6),col=cc);m.sheet(lambda u,v:(x0+(x1-x0)*u,-d/2-.35,z-.06-.20*(1-v)),1,1,'kumas',uv=(0,0,2,1),col=cc)
    k=0
    for row,(y,r) in enumerate(((3.0,0),(-3.0,180))):
        for i,x in enumerate((-8.6,-5.2,-1.95 if False else -2.0,2.0,5.4,8.8)):
            kind=['sebze','meyve','peynir','giysi','sebze','zeytin','meyve','baharat','sebze','ev','meyve','giysi'][k];w=2.9;awning(x,y,w,2.0,r,C[k%6]);ang=r;S=lambda a,b:(x+(a if r==0 else -a),y+(b if r==0 else -b))
            if kind in('sebze','meyve'):tezgah(m,x,y-.1*(1 if r==0 else -1),r,w-.2,M_[k%5:]+M_[:k%5],100+k,steps=2,z0=.62)
            else:
                with m.at(x,y,0,r):
                    m.box(-w/2+.1,-.65,.0,w/2-.1,.45,.80,'kumas',f='XxYyZ',cell=.4,col=[(60,80,130),(150,50,44),(230,226,214),(70,110,90)][k%4]);rng=np.random.default_rng(k)
                    if kind=='giysi':
                        for a in range(7):
                            for b in range(3):
                                for q in range(int(rng.integers(3,7))):cc=[(200,70,70),(70,100,160),(236,230,214),(90,140,100),(60,60,70),(230,180,90),(180,120,160)][int(rng.integers(7))];m.box(-1.25+a*.37,-.60+b*.34,.80+q*.035,-1.25+a*.37+.31,-.60+b*.34+.27,.80+q*.035+.033,'kumas',f='XxYyZ',bev=.008,cell=2,col=cc)
                        m.tube([(-w/2+.15,.75,1.95),(w/2-.15,.75,1.95)],.014,'krom',6)
                        with m.on(solid=False):
                            for a in range(9):cc=[(170,50,60),(50,70,120),(230,226,214),(80,120,90),(200,150,70)][int(rng.integers(5))];xx=-1.15+a*.29;m.sheet(lambda u,v:(xx+math.cos(u*6.283)*.03,.75+math.sin(u*6.283)*(.10+.09*min(1,(1-v)*4)),1.90-.78*(1-v)),12,6,'kumas',uv=(0,0,2,3),col=cc)
                    elif kind in('peynir','zeytin'):
                        for a in range(8):
                            for b in range(2):
                                X=-1.15+a*.33;Y=-.42+b*.42;z=.80+.14*b
                                if kind=='peynir' and a%2:m.box(X-.13,Y-.13,z,X+.13,Y+.13,z+.16+.05*(a%3),'mat',bev=.02,col=(250,244,220) if a%4==1 else (246,214,120))
                                else:
                                    m.lathe([(0,0),(.13,0),(.15,.13),(.155,.135),(.14,.13),(0,.10)],'duz',16,cx=X,cy=Y,cz=z,col=(240,240,236));cc=[(50,44,40),(110,120,50),(140,60,40),(90,100,44)][(a+b)%4];[m.ball(X+rng.uniform(-.10,.10),Y+rng.uniform(-.10,.10),z+.115+rng.uniform(0,.03),.020,'parlak',n=7,k=5,col=cc,gloss=.7) for _ in range(34)]
                    elif kind=='baharat':
                        for a in range(8):
                            for b in range(2):X=-1.15+a*.33;Y=-.40+b*.42;z=.80+.12*b;cc=[(190,60,24),(226,170,40),(110,70,36),(90,110,50),(160,30,24),(230,220,190),(60,50,40),(200,110,40)][(a+b*3)%8];m.lathe([(.14,0),(.16,.16),(.15,.20),(.13,.16)],'kumas',16,cx=X,cy=Y,cz=z,both=True,col=(214,196,160));m.lathe([(.145,.15),(.06,.23),(0,.26)],'meyve',16,cx=X,cy=Y,cz=z,col=cc,gloss=.05)
                    else:
                        for a in range(8):
                            for b in range(3):
                                X=-1.15+a*.33;Y=-.45+b*.34;cc=[(220,60,60),(60,130,200),(250,200,60),(90,170,110),(230,120,170)][(a*2+b)%5]
                                if (a+b)%3==0:m.lathe([(0,0),(.09,0),(.13,.20),(.135,.205),(.12,.2),(.085,.01),(0,.01)],'parlak',16,cx=X,cy=Y,cz=.80,col=cc)
                                elif (a+b)%3==1:m.lathe([(0,0),(.12,0),(.15,.10),(.155,.105),(.14,.10),(.11,.01),(0,.01)],'parlak',16,cx=X,cy=Y,cz=.80,col=cc)
                                else:m.box(X-.11,Y-.09,.80,X+.11,Y+.09,.95,'parlak',bev=.02,col=cc)
            o=1 if r==0 else -1;nm=f't{k}';b=.92 if kind in('sebze','meyve') else .95;m.stand(nm+'s',*S(0,1.02),-90 if r==0 else 90,'seller',table=.95,edge=.36);m.stand(nm+'a',*S(-.62,-1.18),90 if r==0 else -90,'browse',thing=[.55,0,.95]);m.stand(nm+'b',*S(.55,-1.18),90 if r==0 else -90,'browse',thing=[.55,0,.95]);k+=1
    for i,(x,y) in enumerate(((-10.2,0),(10.3,.4),(0,5.8),(0,-5.9))):m.stand(f'orta{i}',x*.86,y*.9,[0,180,-90,90][i],'talk')
    for x,y in((-3.6,4.9),(3.7,-4.9),(7.1,5.0)):[m.crate(x+q*.05,y,q*.19,.5,.36,.18,'yuvarlak',(236,140,36) if q>1 else (150,120,80),seed=abs(int(x*9+q)),r=q*4) for q in range(3)]
    m.pole(0,1.9,4.2,True,(13,11,8));m.pole(-7,-1.9,4.2,False,(9,7.6,5.6));m.pole(7.2,-1.9,4.2,False,(9,7.6,5.6));m.item('kedi_uyuyan',-3.75,-5.0,0,30)
    m.save('pazar','Pazar Yeri',{'in':[-10.2,.3],'out':[-11.6,.3],'yaw':0},'pazar',(.22,.15,4.6),H=2.2)
def fence(m,pts,h=3.,post=2.6,mesh=.30,col=(60,110,80),wall=0):
    for a,b in zip(pts,pts[1:]):
        a,b=np.array(a,float),np.array(b,float);L=np.linalg.norm(b-a);d=(b-a)/L;n=max(1,int(round(L/post)))
        with m.on(wall=wall),m.at(a[0],a[1],0,math.degrees(math.atan2(d[1],d[0]))):
            [m.cyl((L*i/n,0,0),(L*i/n,0,h),.032,'duz',n=8,col=col) for i in range(n+1)];[m.tube([(0,0,z),(L,0,z)],.020,'duz',6,col=col,caps=False) for z in(.06,h*.5,h)]
            with m.on(solid=False):
                for q in np.arange(-h,L,mesh):
                    for s in(1,-1):
                        u0,z0,u1,z1=q,0,q+h,h
                        if u0<0:z0=-u0;u0=0
                        if u1>L:z1=h-(u1-L);u1=L
                        if s<0:z0,z1=h-z0,h-z1
                        m.grid((u0,-.0,z0-.006),(u1-u0,0,z1-z0),(0,0,.012),'duz',uv=(0,0,1,1),col=(150,160,154));m.grid((u1,0,z1-.006),(u0-u1,0,z0-z1),(0,0,.012),'duz',uv=(0,0,1,1),col=(150,160,154))
def bench(m,x,y,r,L=2.2,n=3):
    with m.at(x,y,0,r): # looks along +x
        for q in range(4):m.box(-.20+q*.11,-L/2,.42,-.11+q*.11,L/2,.455,'ahsap',bev=.005,cell=.7,col=(196,140,90))
        for q in range(2):m.box(-.30-.03*q,-L/2,.62+q*.16,-.27-.03*q,L/2,.74+q*.16,'ahsap',bev=.005,cell=.7,col=(196,140,90))
        for a in(-L/2+.2,L/2-.2):m.box(-.24,a-.03,0,.20,a+.03,.42,'beton',cell=1);m.tube([(-.22,a,.40),(-.34,a,.92)],.016,'siyah',6)
    q=math.radians(r)
    for i in range(n):b=-L/2+L/n*(i+.5);m.seat(x-.02*math.cos(q)-b*math.sin(q),y-.02*math.sin(q)+b*math.cos(q),r,.462,style='bench')
def saha():
    m=Yard(-12.6,-9.4,12.6,9.4,15.2,71,'okul');m.ground('asfalt',(196,196,198),.7,lambda x,y:('beton',(190,98,74)) if abs(x)<11 and abs(y)<6.75 and not(abs(x)>5.2 and abs(y)<1.8) else (('beton',(70,120,110)) if abs(x)<11 and abs(y)<6.75 else None))
    W=11.;D=6.75
    m.line([(-W,-D),(W,-D),(W,D),(-W,D)],close=True);m.line([(0,-D),(0,D)]);m.arc(0,0,1.8,0,360)
    for s in(-1,1):
        m.line([(s*W,-2.4),(s*(W-5.8),-1.8),(s*(W-5.8),1.8),(s*W,2.4)]);m.arc(s*(W-1.2),0,6.2,(90 if s>0 else -90),(270 if s>0 else 90));m.arc(s*(W-5.8),0,1.8,(90 if s>0 else -90),(270 if s>0 else 90));m.line([(s*W,6.2),(s*(W-1.2),6.2)]);m.line([(s*W,-6.2),(s*(W-1.2),-6.2)])
        # hoop: post, arm, board, ring, net
        px=s*(W+.55);bx=s*(W-1.1);m.tube([(px,0,0),(px,0,2.6),(px-s*.35,0,3.15),(bx+s*.10,0,3.25)],.075,'duz',12,smooth=5,col=(40,80,150));m.box(px-.13,-.13,0,px+.13,.13,1.6,'kumas',bev=.03,col=(200,50,46))
        m.box(bx-.02,-.90,2.90,bx+.02,.90,3.95,'duz',bev=.006,cell=.4,col=(246,246,242));fx=bx-s*.0215
        for a in((-.86,2.94,.86,2.99),(-.86,3.86,.86,3.91),(-.86,2.99,-.81,3.86),(.81,2.99,.86,3.86),(-.30,3.08,.30,3.13),(-.30,3.50,.30,3.55),(-.30,3.13,-.25,3.50),(.25,3.13,.30,3.50)):m.box(fx-.002,a[0],a[1],fx+.002,a[2],a[3],'duz',col=(200,40,40),cell=9)
        rx=bx-s*.40;m.tube([(rx+.225*math.cos(t),.225*math.sin(t),3.05) for t in np.linspace(0,6.283,25)[:-1]],.010,'duz',6,close=True,col=(230,90,30));m.box(min(rx+s*.22,bx),-.05,3.02,max(rx+s*.22,bx),.05,3.06,'duz',col=(230,90,30))
        with m.on(solid=False):
            for q in range(12):
                a=q*math.pi/6
                for t in(1,-1):m.tube([(rx+.22*math.cos(a),.22*math.sin(a),3.04),(rx+.17*math.cos(a+t*.35),.17*math.sin(a+t*.35),2.86),(rx+.13*math.cos(a+t*.7),.13*math.sin(a+t*.7),2.62)],.0035,'duz',4,caps=False,col=(250,250,250))
    fence(m,[(-12.3,8.9),(12.3,8.9)],2.6,wall=3);fence(m,[(-12.3,8.9),(-12.3,-9.0)],2.6,wall=4);fence(m,[(12.3,-9.0),(12.3,8.9)],2.6,wall=2);bench(m,-4,8.1,-90);bench(m,1.0,8.1,-90);bench(m,6,8.1,-90)
    m.pole(0,8.55,5.2,True,(22,19,15));m.pole(-9,-8.7,5.2,False,(15,13,10));m.pole(9,-8.7,5.2,False,(15,13,10));m.item('poset',3.0,8.0,.42);m.item('top_futbol',-6.9,8.0,.11) if False else None
    for i,(x,y) in enumerate(((5.2,-2.2),(6.0,2.6),(3.4,.2),(8.2,-3.6),(8.0,3.4),(2.2,-3.4))):m.stand(f'oyun{i}',x,y,math.degrees(math.atan2(-y,9.5-x)),'player')
    m.stand('cizgi1',-1.6,-7.6,70,'watch');m.stand('cizgi2',3.5,-7.7,80,'watch');m.stand('serbest',5.0,0,0,'freethrow')
    m.save('saha','Basketbol Sahası',{'in':[-3,-8.6],'out':[-3,-10],'yaw':1.5708},'okul',(1.1,.32,7.5),H=3.4,walls=((0,1,0,-9.4),(-1,0,0,-12.6),(0,-1,0,-9.2),(1,0,0,-12.6)),extra=dict(hoop=[9.5,0,3.05],court=[W,D]))
def halisaha():
    m=Yard(-8.6,-15.2,8.6,15.2,16.6,81,'saha');W,L=6.05,13.8;m.ground('beton',(200,198,192),.6,lambda x,y:('sentetik',(206,206,206) if int((y+30)//2.3)%2 else (186,190,182)) if abs(x)<W+.4 and abs(y)<L+.4 else None)
    ln=dict(w=.09);m.line([(-W,-L),(W,-L),(W,L),(-W,L)],close=True,**ln);m.line([(-W,0),(W,0)],**ln);m.arc(0,0,2.2,0,360,**ln);m.arc(0,0,.08,0,360,w=.12)
    for s in(-1,1):
        m.line([(-3.4,s*L),(-3.4,s*(L-3.6)),(3.4,s*(L-3.6)),(3.4,s*L)],**ln);y=s*(L+.02);b=s*(L+1.0);[m.cyl((x,y,0),(x,y,2.05),.045,'beyaz',n=10) for x in(-1.6,1.6)];m.tube([(-1.64,y,2.05),(1.64,y,2.05)],.045,'beyaz',10)
        with m.on(solid=False):
            for x in(-1.6,1.6):m.tube([(x,y,2.02),(x,b,1.5),(x,b,0)],.012,'beyaz',5)
            for q in np.linspace(-1.6,1.6,14):m.tube([(q,y,2.03),(q,b,1.5),(q,b,.02)],.005,'duz',4,caps=False,col=(240,240,240))
            for z,yy in((.3,b),(.6,b),(.9,b),(1.2,b),(1.5,b),(1.76,(y+b)/2)):m.tube([(-1.6,y if yy==b else yy,z),(-1.6,yy,z),(1.6,yy,z),(1.6,y if yy==b else yy,z)],.005,'duz',4,caps=False,col=(240,240,240))
    X,Y=7.4,15.0;fence(m,[(X,-Y),(X,Y)],3.6,wall=2);fence(m,[(-X,-Y),(X,-Y)],3.6) if False else None;fence(m,[(X,Y),(-X,Y)],3.6,wall=3);fence(m,[(-X,Y),(-X,-Y)],3.6,wall=4);bench(m,7.0,-3,180);bench(m,7.0,2,180)
    m.pole(6.9,0,5.6,True,(26,23,19));[m.pole(a,b,5.6,False,(18,16,13)) for a,b in((-6.9,-7),(-6.9,7),(6.9,-10.5),(6.9,10.5))]
    P=[(0,-12.9),(-2.6,-8),(2.8,-7.4),(-2.2,-2.2),(2.4,-1.6),(0,12.9),(2.6,8),(-2.8,7.2),(2.2,2.6),(-2.4,1.8)]
    for i,(x,y) in enumerate(P):m.stand(f'oyun{i}',x,y,90 if y<0 else -90,'keeper' if abs(y)>12 else 'player',team=int(y>0))
    m.stand('cizgi1',6.6,-6.6,170,'watch');m.stand('cizgi2',6.6,6.2,190,'watch')
    m.save('halisaha','Halı Saha',{'in':[6.7,-13.2],'out':[7.9,-13.2],'yaw':3.1416},'saha',(2.05,.32,8.5),H=3.8,walls=((0,1,0,-15.4),(-1,0,0,-7.7),(0,-1,0,-15.4),(1,0,0,-7.7)),extra=dict(goals=[[0,-L],[0,L]],half=[W,L]))
if __name__=='__main__':
    for n in sys.argv[1:] or('bahce','pazar','saha','halisaha'):globals()[n]()
