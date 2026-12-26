"""Rooms and what stands in them for good. On a wall: x to the right as seen from inside, y into the wall, z up."""
from props import *
from props import make
class Room(Mesh):
    def __init__(s,W,D,H,seed=1):
        super().__init__(seed);s.X,s.Y,s.H=W,D,H;s.holes={1:[],2:[],3:[],4:[]};s.seats=[];s.stands=[];s.tables=[];s.items=[];s.portals=[];s.lights=[]
    @contextmanager
    def onwall(s,k,x=0,y=0,z=0,hide=True):
        t={1:(s.X,0,180),2:(s.X,s.Y,-90),3:(0,s.Y,0),4:(0,0,90)}[k]
        with s.at(t[0],t[1],0,t[2]):
            with s.at(x,y,z):
                with s.on(wall=k if hide else 0):yield s
    def width(s,k):return s.X if k in(1,3) else s.Y
    def hole(s,k,u0,u1,z0,z1):s.holes[k].append((u0,u1,z0,z1))
    def shell(s,floor,bands,ceil='siva',ceilcol=(244,242,236),floorcol=None,skirt=None,swap_wall=0,cell=.26):
        """bands: [(top, material, colour, gloss)] from the floor up"""
        s.face((0,0,0),(s.X,0,0),(0,s.Y,0),floor,cell,col=floorcol)
        with s.on(solid=False,wall=5):s.face((0,s.Y,s.H),(s.X,0,0),(0,-s.Y,0),ceil,.4,col=ceilcol)
        for k in(1,2,3,4):
            w=s.width(k)
            with s.onwall(k,hide=False):
                z0=0
                for b in bands:
                    z1,m,c=b[0],b[1],b[2];gl=b[3] if len(b)>3 else None;us=sorted({0,w,*[q for h in s.holes[k] for q in h[:2]]});zs=sorted({z0,z1,*[q for h in s.holes[k] for q in h[2:] if z0<q<z1]})
                    for u0,u1 in zip(us,us[1:]):
                        for a,b_ in zip(zs,zs[1:]):
                            uc,zc=(u0+u1)/2,(a+b_)/2
                            if any(h[0]<uc<h[1] and h[2]<zc<h[3] for h in s.holes[k]):continue
                            with s.on(swap=swap_wall if b is bands[-1] else 0):s.face((u0,0,a),(u1-u0,0,0),(0,0,b_-a),m,cell,col=c,gloss=gl)
                    z0=z1
                if skirt:
                  with s.on(wall=k):
                    edges=sorted([h[:2] for h in s.holes[k] if h[2]<.05]);u=0
                    for a,b_ in edges+[(w,w)]:
                        if a-u>.05:s.box(u,-.018,0,a,0,.09,skirt[0],f='yZxX',col=skirt[1],bev=.004)
                        u=b_
                with s.on(wall=k):
                  for h in s.holes[k]: # the thickness of the wall
                      c=bands[-1][2];d=.22
                      s.face((h[0],0,h[2]),(0,d,0),(0,0,h[3]-h[2]),'siva',.5,col=c);s.face((h[1],d,h[2]),(0,-d,0),(0,0,h[3]-h[2]),'siva',.5,col=c);s.face((h[0],d,h[3]),(h[1]-h[0],0,0),(0,-d,0),'siva',.5,col=c)
                      if h[2]>.05:s.face((h[0],0,h[2]),(h[1]-h[0],0,0),(0,d,0),'mermer',.5)
                      else:s.face((h[0],0,.001),(h[1]-h[0],0,0),(0,d,0),'mermer',.5)
    def portal(s,k,u0,u1,z0,z1,col=(1,1,1)):
        t={1:(s.X,0,180),2:(s.X,s.Y,-90),3:(0,s.Y,0),4:(0,0,90)}[k];A=rot(t[2]);o=A@np.array([u0,.20,z0])+[t[0],t[1],0];s.portals.append((o,A@np.array([u1-u0,0,0]),np.array([0,0,z1-z0]),col))
    def window(s,k,u0,u1,z0,z1,nx=2,frame='beyaz',col=None,bar=.035,trans=0,sky=(1,1,1),pano=True,handle=True,sill=True):
        s.hole(k,u0,u1,z0,z1);s.portal(k,u0,u1,z0,z1,sky);b=bar
        with s.onwall(k,y=.10):
            kw=dict(col=col) if col else {}
            for a,c,d,e in((u0,z0,u1,z0+b),(u0,z1-b,u1,z1),(u0,z0+b,u0+b,z1-b),(u1-b,z0+b,u1,z1-b)):s.box(a,-.03,c,d,.03,e,frame,bev=.004,cell=9,**kw)
            for i in range(1,nx):u=u0+(u1-u0)*i/nx;s.box(u-b*.5,-.03,z0+b,u+b*.5,.03,z1-b,frame,bev=.004,cell=9,**kw)
            if trans:s.box(u0+b,-.03,trans-b*.5,u1-b,.03,trans+b*.5,frame,bev=.004,cell=9,**kw)
            s.grid((u0,0,z0),(u1-u0,0,0),(0,0,z1-z0),'cam')
            if pano:s.grid((u0-1.2,.45,z0-.8),(u1-u0+2.4,0,0),(0,0,z1-z0+1.6),'pano')
        if sill and z0>.2:
            with s.onwall(k):s.box(u0-.05,-.05,z0-.03,u1+.05,.09,z0,'mermer',bev=.006)
    def door(s,k,u0,u1,z1,m='ahsap',col=None,glass=True,open_=0,pano=True,sky=(1,1,1),real=True):
        """real: opens to the street; otherwise a closed inner door"""
        kw=dict(col=col) if col else {};b=.06
        if real:s.hole(k,u0,u1,0,z1);s.portal(k,u0+.1,u1-.1,.25,z1-.1,sky) if glass else None
        with s.onwall(k):
            y0,y1=(-.02,.16) if real else(-.03,.02)
            for a,c,d,e in((u0-b*(not real),0,u0+b*real,z1),(u1-b*real,0,u1+b*(not real),z1),(u0-b*(not real),z1-b*real,u1+b*(not real),z1+b*(not real))):s.box(a,y0,c,d,y1,e,m,bev=.006,**kw)
            if real and pano:s.grid((u0-1.,.5,-.1),(u1-u0+2.,0,0),(0,0,z1+1.),'pano')
            y=.10 if real else .0;w=u1-u0
            with s.at(u0+b*real,y,0):
                w-=2*b*real;zt=z1-b*real
                if glass:
                    for a,c,d,e in((0,0,w,.22),(0,zt-.11,w,zt),(0,.22,.10,zt-.11),(w-.10,.22,w,zt-.11),(.10,.95,w-.10,1.05)):s.box(a,-.022,c,d,.022,e,m,bev=.004,**kw)
                    s.grid((.1,0,.22),(w-.2,0,0),(0,0,zt-.33),'cam')
                else:
                    s.box(0,-.022,.005,w,.022,zt,m,cell=.4,**kw)
                    for a,c in((.10,.12),(.10,1.12)):
                        s.box(a,-.030,c,w-a,-.020,c+(.86 if c<1 else zt-1.26),m,f='XxyZz',bev=.008,**kw)
                s.tube([(w-.055,-.05,1.0),(w-.055,-.055,1.02),(w-.17,-.055,1.02)],.009,'krom',7);s.lathe([(0,0),(.022,0),(.022,.008),(0,.008)],'krom',10,cx=w-.055,cy=0,cz=0) if False else s.box(w-.075,-.030,.93,w-.035,-.022,1.10,'krom',bev=.003)
    # ------------------------------------------------ on walls
    def frame(s,k,u,z,w,h,pic,m='ceviz',col=None,b=.025,glass=False):
        with s.onwall(k,u,0,z):
            kw=dict(col=col) if col else {}
            for a,c,d,e in((-w/2,-h/2,w/2,-h/2+b),(-w/2,h/2-b,w/2,h/2),(-w/2,-h/2+b,-w/2+b,h/2-b),(w/2-b,-h/2+b,w/2,h/2-b)):s.box(a,-.022,c,d,0,e,m,f='XxyZz',bev=.004,**kw)
            s.grid((-w/2+b,-.008,-h/2+b),(w-2*b,0,0),(0,0,h-2*b),'resim',uv=uv(pic),gloss=.5 if glass else .12)
    def poster(s,k,u,z,w,h,pic,sheet='resim'):
        with s.onwall(k,u,-.003,z):s.grid((-w/2,0,-h/2),(w,0,0),(0,0,h),sheet,uv=uv(pic))
    def mirror(s,k,u,z,w,h,m='ceviz',pic='tablo3'):s.frame(k,u,z,w,h,pic,m)
    def tv(s,k,u,z,w=.95,tilt=12,yaw=0,arm=True):
        h=w*.5625
        with s.onwall(k,u,-.16 if arm else -.05,z):
            if arm:s.box(-.04,.0,-.05,.04,.16,.05,'siyah')
            with s.at(0,0,0,yaw,rx=tilt):s.box(-w/2,-.03,-h/2,w/2,.03,h/2,'siyah',bev=.006);s.grid((-w/2+.012,-.0312,-h/2+.016),(w-.024,0,0),(0,0,h-.032),'ekran',uv=(0,0,1,1));p=s.p((0,-.03,0))
        s.tvp=[round(float(v),2) for v in p]
    def curtain(s,k,u0,u1,z0,z1,m='kumas',col=(200,180,150),folds=9,depth=.035,swap=0,gather=1.,y=-.07):
        n=max(8,int(folds*5))
        with s.onwall(k,0,y,0):
            with s.on(swap=swap,solid=False):s.sheet(lambda u,v:(u0+(u1-u0)*(u if gather==1 else (u+(gather-1)*0)),-depth*(.5+.5*math.sin(u*folds*6.283+.7*math.sin(v*2)))*(.55+.45*(1-v)),z0+(z1-z0)*v),n,5,m,uv=(0,0,(u1-u0)*3.2,(z1-z0)*2),col=col)
    def tulle(s,k,u0,u1,z0,z1):
        with s.onwall(k,0,-.062,0):
            with s.on(solid=False):s.sheet(lambda u,v:(u0+(u1-u0)*u,-.02*(.5+.5*math.sin(u*60)),z0+(z1-z0)*v),int((u1-u0)*28),3,'cam',col=(250,250,250),gloss=.0)
    def rod(s,k,u0,u1,z,m='ceviz'):
        with s.onwall(k):s.tube([(u0,-.08,z),(u1,-.08,z)],.013,m,8);[s.ball(u,-.08,z,.024,m,n=10,k=6) for u in(u0,u1)];[s.box(u-.01,-.08,z-.01,u+.01,0,z+.01,m) for u in(u0+.1,u1-.1)]
    def radiator(s,k,u0,u1,z0=.12,h=.6):
        with s.onwall(k):
            n=int((u1-u0)/.06)
            for i in range(n):s.box(u0+i*.06+.004,-.11,z0,u0+i*.06+.056,-.03,z0+h,'beyaz',bev=.010,cell=1)
            s.tube([(u0-.05,-.07,.0),(u0-.05,-.07,z0+.05),(u0+.02,-.07,z0+.05)],.010,'beyaz',6)
    def clock(s,k,u,z,r=.17):
        a=uv('saat');cu,cv,ru,rv=(a[0]+a[2])/2,(a[1]+a[3])/2,(a[2]-a[0])/2*.96,(a[3]-a[1])/2*.96
        with s.onwall(k,u,0,z):
            s.lathe([(r,0),(r+.012,.012),(r+.004,.035),(r-.012,.035),(r-.012,.02)],'koyu',28) if False else None
            with s.at(rx=90):
                s.lathe([(r-.004,0),(r+.012,.006),(r+.008,.030),(r-.008,.030),(r-.010,.018)],'koyu',28);an=np.linspace(0,2*np.pi,29);p=np.stack([np.cos(an)*r*.96,np.sin(an)*r*.96,np.full(29,.016)],1);u_=np.stack([cu+np.cos(an)*ru,cv+np.sin(an)*rv],1);c=np.array([0,0,.016]);s.add([[c,p[i],p[i+1]] for i in range(28)],None,[[[cu,cv],u_[i],u_[i+1]] for i in range(28)],'resim')
        s.clockp=[round(float(v),3) for v in s_p(s,k,u,z)]+[k,r]
    # ------------------------------------------------ furniture
    def table(s,x,y,w=.8,d=.8,h=.74,m='ceviz',top=None,cloth=None,kind='cay',seats=(0,90,180,270),chair='sandalye',sh=.462,gap=.27,r=0,id=None,leg='kare',col=None,cloth_col=None,round_=False,edge=None):
        i=len(s.tables)
        kw=dict(col=col) if col else {}
        with s.at(x,y,0,r):
            if round_:
                R=w/2;s.lathe([(0,h-.03),(R-.01,h-.03),(R,h-.02),(R,h-.006),(R-.006,h),(0,h)],top or m,36,**kw)
                if leg=='ayak':s.tube([(0,0,.02),(0,0,h-.03)],.030,'siyah',10);s.lathe([(0,0),(.23,0),(.23,.012),(.03,.03),(.03,.05)],'siyah',24)
                else:[s.tube([(math.cos(a)*R*.62,math.sin(a)*R*.62,0),(math.cos(a)*R*.5,math.sin(a)*R*.5,h-.03)],.018,m,8,**kw) for a in(.785,2.356,3.927,5.498)]
            else:
                s.box(-w/2,-d/2,h-.032,w/2,d/2,h,m,bev=.007,cell=.2,**kw)
                if top:s.face((-w/2+.045,-d/2+.045,h+.0015),(w-.09,0,0),(0,d-.09,0),top[0],.2,col=top[1])
                if leg=='kare':
                    for a in(-1,1):
                        for b in(-1,1):s.box(a*(w/2-.05)-.025,b*(d/2-.05)-.025,0,a*(w/2-.05)+.025,b*(d/2-.05)+.025,h-.03,m,f='XxYy',bev=.004,cell=1,**kw)
                    for b in(-1,1):s.box(-w/2+.05,b*(d/2-.045)-.011,h-.12,w/2-.05,b*(d/2-.045)+.011,h-.03,m,cell=1,**kw);s.box(b*(w/2-.045)-.011,-d/2+.05,h-.12,b*(w/2-.045)+.011,d/2-.05,h-.03,m,cell=1,**kw)
                elif leg=='ayak':s.tube([(0,0,.02),(0,0,h-.03)],.032,'siyah',10);s.box(-.24,-.03,0,.24,.03,.02,'siyah',bev=.004);s.box(-.03,-.24,0,.03,.24,.02,'siyah',bev=.004)
                elif leg=='plastik':[s.tube([(a*(w/2-.06),b*(d/2-.06),0),(a*(w/2-.09),b*(d/2-.09),h-.03)],[.018,.028],m,8,**kw) for a in(-1,1) for b in(-1,1)]
            if cloth:
                o=.17;R=w/2;e_=.011;ax=lambda q:np.concatenate([np.linspace(-q/2-o,-q/2-e_,5)[:-1],np.linspace(-q/2-e_,q/2+e_,11),np.linspace(q/2+e_,q/2+o,5)[1:]]);AX,AY=ax(w),ax(d)
                def f(u,v):
                    a,b=AX[int(round(u*18))],AY[int(round(v*18))];cx,cy=max(-w/2-e_,min(w/2+e_,a)),max(-d/2-e_,min(d/2+e_,b));q=max(abs(a)-w/2-e_,0),max(abs(b)-d/2-e_,0);dr=max(q)+.4*min(q);wv=.018*(1+math.sin((a+b*1.7)*24))*min(1,dr/.08);sx,sy=np.sign(a)*(q[0]>1e-6),np.sign(b)*(q[1]>1e-6);return(cx+sx*wv,cy+sy*wv,h+.004-dr)
                if not round_:s.sheet(f,18,18,cloth,uv=(0,0,w/MAT[cloth][3]*1.4,d/MAT[cloth][3]*1.4),**(dict(col=cloth_col) if cloth_col else {}))
                else:s.sheet(lambda u,v:(math.cos(u*6.283)*(min(v*1.35,1)*(R+.01)+(max(0,v*1.35-1))*.10*(1+.35*math.sin(u*6.283*9))),math.sin(u*6.283)*(min(v*1.35,1)*(R+.01)+(max(0,v*1.35-1))*.10*(1+.35*math.sin(u*6.283*9))),h+.004-max(0,v*1.35-1)*.55),48,12,cloth,uv=(0,0,6,1.5),**(dict(col=cloth_col) if cloth_col else {}))
        hh=h+(.006 if cloth else .002);ids=[]
        for a in seats:
            ax=a if not isinstance(a,tuple) else a[0];off=0 if not isinstance(a,tuple) else a[1];q=math.radians(ax+r);e=(w/2 if ax%180==0 else d/2) if not round_ else w/2;dd=e+gap;px,py=x+math.cos(q)*dd-math.sin(q)*off,y+math.sin(q)*dd+math.cos(q)*off
            ids.append(s.seat(px,py,math.degrees(q)+180,sh,table=i,edge=gap,chair=chair))
        s.tables.append(dict(p=[round(x,3),round(y,3),round(hh,3)],w=w,d=d,r=r,kind=kind,seats=ids,round=bool(round_)));return i
    def seat(s,x,y,yaw,h,table=None,edge=None,chair=None,style='chair',id=None,**k):
        i=id or f's{len(s.seats)}';d=dict(id=i,p=[round(x,3),round(y,3),0],yaw=round(math.radians(yaw)%(2*math.pi),4),h=h,style=style,**k)
        if table is not None:d['table']=table;d['edge']=edge
        if chair:d['chair']=chair
        s.seats.append(d);return i
    def stand(s,id,x,y,yaw,role,**k):s.stands.append(dict(id=id,p=[round(x,3),round(y,3),0],yaw=round(math.radians(yaw)%(2*math.pi),4),role=role,**k))
    def item(s,prop,x,y,z=0,yaw=0,sc=1,**k):s.items.append(dict(prop=prop,p=[round(x,3),round(y,3),round(z,3)],yaw=round(math.radians(yaw),3),**({'s':sc} if sc!=1 else {}),**k))
    def put(s,prop,x,y,z=0,r=0,sc=1.,col=None):
        global _C
        if prop not in _C:_C[prop]=make(prop)
        s.inst(_C[prop],x,y,z,r,sc,col=col)
    def sofa(s,x,y,r,w=2.0,d=.86,col=(150,132,112),swap=2,n=None,legs=True,h=.43,back=.84,arm=.17,style='sofa',cush=((200,120,60),(70,100,110)),wood=None,m='kumas'):
        """front along +x of its own; people sit facing +x"""
        n=n or int((w-2*arm)/.58)
        with s.at(x,y,0,r):
            with s.on(swap=swap):
                k=dict(col=col);s.box(-d/2+.03,-w/2+.02,.09,d/2-.02,w/2-.02,.28,m,bev=.03,cell=.3,**k);iw=(w-2*arm)/n
                for i in range(n):
                    yy=-w/2+arm+iw*(i+.5);s.pillow(.07,yy,h-.075,d-.22,iw*.99,.17,m,e=.24,n=20,k=8,puff=.10,**k)
                    with s.at(-d/2+.22,yy,h+.20,0,ry=-14):s.pillow(0,0,0,.20,iw*.97,back-h+.05,m,e=.30,n=18,k=8,puff=.0,**k)
                s.box(-d/2,-w/2+.01,.10,-d/2+.16,w/2-.01,back-.06,m,bev=.045,cell=.3,**k)
                for q in(-1,1):s.box(-d/2+.02,q*(w/2)-(arm if q>0 else 0),.10,d/2-.01,q*(w/2)+(arm if q<0 else 0),h+.17,m,bev=.045,cell=.3,**k)
            if legs:[s.cyl((a*(d/2-.09),b*(w/2-.09),0),(a*(d/2-.07),b*(w/2-.07),.10),.018,'koyu',r1=.024,n=8) for a in(-1,1) for b in(-1,1)]
            for i,c in enumerate(cush or()):
                yy=(-1 if i%2 else 1)*(w/2-arm-.16)
                with s.at(-d/2+.40,yy,h+.17,12*(1 if i%2 else -1),ry=-24):s.pillow(0,0,0,.12,.38,.38,'kumas',e=.55,n=16,k=10,puff=.0,col=c)
        q=math.radians(r);out=[]
        for i in range(n):
            yy=-w/2+arm+(w-2*arm)/n*(i+.5);xx=.02;out.append(s.seat(x+xx*math.cos(q)-yy*math.sin(q),y+xx*math.sin(q)+yy*math.cos(q),r,h,style=style))
        return out
    def plant(s,x,y,h=1.3,kind=0,pot=(196,120,80),seed=1):
        rng=np.random.default_rng(seed)
        with s.at(x,y,0):
            s.lathe([(0,0),(.12,0),(.165,.26),(.175,.30),(.155,.30),(.145,.26),(0,.26)],'duz',20,col=pot,gloss=.2);s.lathe([(0,.262),(.146,.262)],'toprak',14,flip=True)
            with s.on(solid=False):
                if kind==0: # rubber tree
                    for t in range(3):
                        a=t*2.1+rng.uniform(0,1);hh=h*(1-.18*t);top=np.array([.10*math.cos(a)*(1+t),.10*math.sin(a)*(1+t),hh]);s.tube([(.02*math.cos(a),.02*math.sin(a),.26),top*[.5,.5,.6],top],[.012,.009,.005],'mat',6,col=(110,90,60))
                        for i in range(13):
                            f=.35+.65*i/12;c=np.array([.02*math.cos(a),.02*math.sin(a),.26])*(1-f)+top*f;s.leaf(c,rng.uniform(0,6.28),rng.uniform(-.1,.7),rng.uniform(.18,.27),.10,(46+int(rng.integers(20)),92+int(rng.integers(26)),50))
                else: # long arching blades
                    for i in range(26):a=i*2.4;L=h*rng.uniform(.6,1.);s.blade((0,0,.27),a,L,rng.uniform(.5,1.1),.035,(70+int(rng.integers(30)),118+int(rng.integers(30)),58))
    def leaf(s,c,a,el,L,w,col,gloss=.45):
        d=np.array([math.cos(a)*math.cos(el),math.sin(a)*math.cos(el),math.sin(el)]);sd=np.array([-math.sin(a),math.cos(a),0]);n=np.cross(d,sd);c=np.asarray(c,float)
        G=np.array([[c+d*L*t-np.array([0,0,1])*.28*L*t*t+sd*(q*w*math.sin(math.pi*min(1,.08+t*.92))**.8)-n*abs(q)*w*.25 for q in(-.5,0,.5)] for t in np.linspace(0,1,5)]);s.surf(G,'parlak',both=True,uv=(0,0,1,1),col=col,gloss=gloss)
    def blade(s,c,a,L,bend,w,col):
        c=np.asarray(c,float);sd=np.array([-math.sin(a),math.cos(a),0]);P_=[];p=c.copy();e=1.35
        for i in range(7):P_.append(p.copy());p=p+np.array([math.cos(a)*math.cos(e),math.sin(a)*math.cos(e),math.sin(e)])*L/6;e-=bend*.36
        G=np.array([[P_[i]+sd*q*w*(1-(i/6)**2)*(.5+.5*min(1,i/2)) for q in(-.5,.5)] for i in range(7)]);s.surf(G,'parlak',both=True,uv=(0,0,1,1),col=col,gloss=.3)
    def books(s,x0,x1,y,z,h=.24,d=.17,seed=1):
        """a row of backs along x, facing -y"""
        a=REG['kitap'][1:];w=x1-x0;f=w/(h*(344/196.))
        rng=np.random.default_rng(seed);o=rng.uniform(0,1);f=min(f,1);u0=a[0]+(a[2]-a[0])*(1-f)*o;s.box(x0,y,z,x1,y+d,z+h*.96,'mat',f='XxZ',col=(226,218,200));s.grid((x0,y-.001,z),(w,0,0),(0,0,h),'paket',uv=(u0,a[1],u0+(a[2]-a[0])*f,a[3]),gloss=.2)
    def packet(s,n,x,y,z,w,d,h,back=False,r=0,col=(150,140,130)):
        """box with a printed front that faces -y"""
        with s.at(x,y,z,r):
            s.box(-w/2,-d/2,0,w/2,d/2,h,'mat',f='XxZ'+('Y' if back else ''),col=col,cell=9);s.grid((-w/2,-d/2,0),(w,0,0),(0,0,h),'paket',uv=uv(n))
    def tin(s,n,x,y,z,r,h,col=(200,204,208),turn=0,lid='krom',seg=12):
        a=uv(n);s.lathe([(r,0),(r,h)],'paket',seg,cx=x,cy=y,cz=z,uv=(a[0],a[1],a[2],a[3]),a0=turn,a1=turn+360);s.lathe([(r,h),(r*.92,h),(r*.92,h-.004),(0,h-.004)],lid,seg,cx=x,cy=y,cz=z)
    def bottle(s,x,y,z,h,r,col,label=None,cap=(200,40,40),turn=0,glass=False):
        s.lathe([(0,0),(r,0),(r,h*.62),(r*.38,h*.82),(r*.34,h*.94),(0,h*.94)],'parlak',10,cx=x,cy=y,cz=z,col=col,gloss=.85);s.lathe([(r*.40,h*.93),(r*.40,h),(0,h)],'duz',8,cx=x,cy=y,cz=z,col=cap)
        if label:a=uv(label);s.lathe([(r*1.01,h*.22),(r*1.01,h*.50)],'paket',10,cx=x,cy=y,cz=z,uv=a,a0=turn,a1=turn+360)
    def crate(s,x,y,z,w,d,h,fill,col,r=0,n=46,rad=.036,seed=1,m='tahta',leafy=False,tilt=0):
        rng=np.random.default_rng(seed)
        with s.at(x,y,z,r,rx=tilt):
            t=.012
            for zz in(.0,h*.5):[s.box(-w/2,q-t/2,zz+.006,w/2,q+t/2,zz+h*.44,m,bev=.002,cell=9) for q in(-d/2,d/2)];[s.box(q-t/2,-d/2,zz+.006,q+t/2,d/2,zz+h*.44,m,bev=.002,cell=9) for q in(-w/2,w/2)]
            s.box(-w/2,-d/2,0,w/2,d/2,.01,m,cell=9);s.box(-w/2+.01,-d/2+.01,h*.45,w/2-.01,d/2-.01,h*.66,'mat',f='Z',col=tuple(int(c*.45) for c in col),cell=9);nx=max(1,int(w/(rad*1.9)));ny=max(1,int(d/(rad*1.9)))
            for j in range(ny):
                for i in range(nx):
                    px=-w/2+rad+.01+(w-2*rad-.02)*(i+.5*(j%2)*.6)/max(1,nx-.7);py=-d/2+rad+.01+(d-2*rad-.02)*j/max(1,ny-1);pz=h*.72+.030*math.cos(px/w*3)*math.cos(py/d*3)+rng.uniform(-.008,.010);c=np.array(col)*rng.uniform(.82,1.12)
                    if fill=='uzun':
                        a=rng.uniform(-.25,.25);L=rad*2.3;s.tube([(px-L*math.cos(a),py-L*math.sin(a),pz),(px,py,pz+.012),(px+L*math.cos(a),py+L*math.sin(a),pz)],[rad*.35,rad*.62,rad*.4],'meyve',7,col=c,gloss=.5)
                    elif fill=='yaprak':
                        for q in range(5):b=q*1.26+rng.uniform(0,1);s.leaf((px,py,pz-.02),b,rng.uniform(.5,1.1),rad*2.6,rad*2.,np.clip(c*rng.uniform(.85,1.15),0,255),.2)
                    else:s.ball(px,py,pz,rad*rng.uniform(.9,1.08),'meyve',rz=rad*(.92 if fill=='yuvarlak' else .8),n=9,k=6,col=c,gloss=.55)
    def lamp(s,x,y,z,col,r=.06,main=False):s.lights.append(((x,y,z),r,col,main))
    def fluo(s,x,y,L=1.2,r=0,z=None,power=1.1,col=(1.,1.,.96)):
        z=z or s.H
        with s.at(x,y,z,r):
            with s.on(solid=False,wall=5):s.box(-L/2,-.05,-.055,L/2,.05,0,'beyaz',f='XxYyz');[s.tube([(-L/2+.03,q,-.075),(L/2-.03,q,-.075)],.013,'isik',8) for q in(-.026,.026)]
        for o in(-.3,.3):q=math.radians(r);s.lamp(x+o*L*math.cos(q),y+o*L*math.sin(q),z-.12,tuple(c*power/2 for c in col),.05)
_C={}
def s_p(s,k,u,z):
    t={1:(s.X,0,180),2:(s.X,s.Y,-90),3:(0,s.Y,0),4:(0,0,90)}[k];return rot(t[2])@np.array([u,-.02,z])+[t[0],t[1],0]
def walls_of(m):return[(0,1,0,0),(-1,0,0,-m.X),(0,-1,0,-m.Y),(1,0,0,0),(0,0,-1,-m.H-.3)]
def meta(m,**k):
    d=dict(seats=m.seats,stands=m.stands,tables=m.tables,items=m.items,size=[m.X,m.Y,m.H],**k)
    if hasattr(m,'tvp'):d['tv']=m.tvp
    if hasattr(m,'clockp'):d['clock']=m.clockp
    return d

def finish(m,name,title,door,sun=(-.42,-.72,.55),suncol=(3.3,2.9,2.3),portal=(3.4,3.5,3.7),lampkey=None,cam=(1.35,.42,6.2),pano='cadde',panoYaw=0,day=(1.,.42),night=(0.,1.),spp=96,**k):
    import pack
    main=[l for l in m.lights if l[3]];kp,kc=(main[0][0],main[0][2]) if main else ((m.X/2,m.Y/2,m.H-.3),(1,1,1))
    pack.save(name,m,meta(m,name=title,door=door,pano=pano,panoYaw=panoYaw,key=dict(day=dict(dir=list(sun),col=list(suncol)),night=dict(pos=list(kp),col=list(kc),reach=9)),mix=dict(day=list(day),night=list(night)),cam=dict(yaw=cam[0],pitch=cam[1],dist=cam[2]),**k),
        sun=(sun,suncol),sky=((0,0,0),)*3,portals=[(o,u,v,tuple(p*q for p,q in zip(portal,c))) for o,u,v,c in m.portals],lamps=m.lights,bounds=((0,0,0),(m.X,m.Y,m.H)),walls=walls_of(m),spp=spp)
def pendant(m,x,y,z,col,main=None,r=.17,shape='koni',power=(3.6,3.1,2.4)):
    with m.on(solid=False,wall=5):
        m.tube([(x,y,m.H),(x,y,z+.14)],.004,'siyah',4)
        if shape=='koni':m.lathe([(r,0),(r*.88,.03),(r*.28,.12),(.03,.15),(0,.15)],'duz',20,cx=x,cy=y,cz=z,both=True,col=col)
        elif shape=='kure':m.ball(x,y,z+.05,r*.7,'isik',n=18,k=12)
        elif shape=='kumas':m.lathe([(r*1.3,0),(r*1.0,.24)],'kumas',24,cx=x,cy=y,cz=z,both=True,col=col);m.lathe([(0,.02),(r*1.25,.02)],'isik',20,cx=x,cy=y,cz=z,col=(255,226,190))
        if shape!='kumas':m.ball(x,y,z+.03,.04,'isik',n=10,k=6)
    m.lamp(x,y,z-.03,power,.05,bool(main))
