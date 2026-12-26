"""Building blocks for the places seen from close by. Metres, x right, y away, z up; faces look outward (counter-clockwise)."""
import numpy as np, math
from contextlib import contextmanager
F=np.float32
SCREEN,PLAIN,GLOW,GLASS,PANO=255,254,253,252,251
# name: (texture layer or special, colour, gloss, metres covered by one repeat)
MAT={}
LAYERS=[]
def mat(name,layer,col=(255,255,255),gloss=.15,size=1.0,avg=None):
    if isinstance(layer,str):
        if layer not in LAYERS:LAYERS.append(layer)
        layer=LAYERS.index(layer)
    MAT[name]=(layer,tuple(col),gloss,size)
def rot(z=0,x=0,y=0):
    z,x,y=[math.radians(q) for q in(z,x,y)];c,s=math.cos,math.sin
    Z=np.array([[c(z),-s(z),0],[s(z),c(z),0],[0,0,1]]);X=np.array([[1,0,0],[0,c(x),-s(x)],[0,s(x),c(x)]]);Y=np.array([[c(y),0,s(y)],[0,1,0],[-s(y),0,c(y)]])
    return Z@X@Y
def unit(v):
    v=np.asarray(v,float);return v/(np.linalg.norm(v,axis=-1,keepdims=True)+1e-12)
class Mesh:
    def __init__(s,seed=1):
        s.P=[];s.N=[];s.U=[];s.T=[];s.L=[];s.W=[];s.S=[];s.A=np.eye(3);s.t=np.zeros(3);s.wall=0;s.swap=0;s.rng=np.random.default_rng(seed);s.solid=True;s.K=[];s.lamps=[];s.fine=1.;s.V=[];s.lit=0
    @contextmanager
    def at(s,x=0,y=0,z=0,r=0,rx=0,ry=0,sc=1.0,A=None):
        o=(s.A,s.t);B=(rot(r,rx,ry) if A is None else np.asarray(A,float))*(np.asarray(sc)[None,:] if np.ndim(sc) else sc)
        s.t=o[0]@np.array([x,y,z],float)+o[1];s.A=o[0]@B
        try:yield s
        finally:s.A,s.t=o
    @contextmanager
    def on(s,**k):
        """wall=1..4 (hidden when looked at from behind), swap=1..3 (colour differs from house to house), solid=False (feet pass through)"""
        o={q:getattr(s,q) for q in k}
        for q,v in k.items():setattr(s,q,v)
        try:yield s
        finally:
            for q,v in o.items():setattr(s,q,v)
    def p(s,v):return s.A@np.asarray(v,float)+s.t
    def add(s,P,N,U,m,col=None,gloss=None,layer=None):
        P=np.asarray(P,float).reshape(-1,3,3);n=len(P)
        if not n:return
        L,c,g,_=MAT[m];c=c if col is None else col;g=g if gloss is None else gloss
        Q=P@s.A.T+s.t
        if N is None:N=np.repeat(unit(np.cross(P[:,1]-P[:,0],P[:,2]-P[:,0]))[:,None],3,1)
        IA=np.linalg.inv(s.A).T;R=unit(np.asarray(N,float).reshape(-1,3,3)@IA.T)
        if np.linalg.det(s.A)<0:Q=Q[:,::-1];R=R[:,::-1];U=np.asarray(U).reshape(-1,3,2)[:,::-1]
        s.P.append(Q.astype(F));s.N.append(R.astype(F));s.U.append(np.asarray(U,F).reshape(-1,3,2) if U is not None else np.zeros((n,3,2),F))
        T=np.empty((n,3,4),np.uint8);T[...,:3]=np.clip(np.asarray(c,float).reshape((-1,1,3) if np.ndim(c)==2 else (1,1,3)) if np.ndim(c)<3 else np.asarray(c),0,255);T[...,3]=int(g*255);s.T.append(T)
        s.L.append(np.full(n,L if layer is None else layer,np.uint8));s.W.append(np.full(n,s.wall,np.uint8));s.S.append(np.full(n,s.swap,np.uint8));s.K.append(np.full(n,s.solid,bool));s.V.append(np.full(n,s.lit,np.uint8))
    # ---- flat things
    def grid(s,o,u,v,m,nu=1,nv=1,uv=None,**k):
        """parallelogram from o along u and v, facing u x v"""
        o,u,v=[np.asarray(q,float) for q in(o,u,v)];a=np.linspace(0,1,nu+1);b=np.linspace(0,1,nv+1);A,B=np.meshgrid(a,b);G=o+A[...,None]*u+B[...,None]*v
        if uv is None:sz=MAT[m][3];lu,lv=np.linalg.norm(u)/sz,np.linalg.norm(v)/sz;ou=(o@unit(u))/sz;ov=(o@unit(v))/sz;UV=np.stack([ou+A*lu,ov+B*lv],-1)
        else:u0,v0,u1,v1=uv;UV=np.stack([u0+A*(u1-u0),v0+B*(v1-v0)],-1)
        s.add(tris(G),None,tris(UV),m,**k)
    def face(s,o,u,v,m,cell=.35,**k):
        c=cell*s.fine;s.grid(o,u,v,m,max(1,int(math.ceil(np.linalg.norm(u)/c-.01))),max(1,int(math.ceil(np.linalg.norm(v)/c-.01))),**k)
    def box(s,x0,y0,z0,x1,y1,z1,m,f='XxYyZz',bev=0.,cell=.45,**k):
        if x1<x0:x0,x1=x1,x0
        if y1<y0:y0,y1=y1,y0
        if z1<z0:z0,z1=z1,z0
        b=min(bev,(x1-x0)*.49,(y1-y0)*.49,(z1-z0)*.49);X,Y,Z=x1-x0,y1-y0,z1-z0
        a0,b0,c0,a1,b1,c1=x0+b,y0+b,z0+b,x1-b,y1-b,z1-b;X-=2*b;Y-=2*b;Z-=2*b
        q=lambda o,u,v:s.face(o,u,v,m,cell,**k)
        if 'X' in f:q((x1,b0,c0),(0,Y,0),(0,0,Z))
        if 'x' in f:q((x0,b1,c0),(0,-Y,0),(0,0,Z))
        if 'Y' in f:q((a1,y1,c0),(-X,0,0),(0,0,Z))
        if 'y' in f:q((a0,y0,c0),(X,0,0),(0,0,Z))
        if 'Z' in f:q((a0,b0,z1),(X,0,0),(0,Y,0))
        if 'z' in f:q((a0,b1,z0),(X,0,0),(0,-Y,0))
        if b>0:
            C=np.array([[a0,b0,c0],[a1,b1,c1]]);O=np.array([[x0,y0,z0],[x1,y1,z1]]);sz=MAT[m][3]
            Ps=[];Ns=[];Us=[]
            def emit(pts,nor):
                pts=np.array(pts);nor=np.array(nor,float);c=np.cross(pts[1]-pts[0],pts[2]-pts[0])
                if c@nor.sum(0)<0:pts=pts[::-1];nor=nor[::-1]
                for i in range(1,len(pts)-1):
                    t=[0,i,i+1];Ps.append(pts[t]);Ns.append(nor[t]);ax=np.argsort(-np.abs(nor.sum(0)))[1:] ;Us.append(pts[t][:,sorted(ax)]/sz)
            names='xX','yY','zZ'
            for ax in range(3):
                i,j=[q for q in range(3) if q!=ax]
                for si in(0,1):
                    for sj in(0,1):
                        if names[i][si] not in f or names[j][sj] not in f:continue
                        ni=np.zeros(3);ni[i]=2*si-1;nj=np.zeros(3);nj[j]=2*sj-1;P=[]
                        for e,(w,z) in(((0),(0,0)),((1),(1,0))):pass
                        A=np.zeros(3);A[i]=O[si][i];A[j]=C[sj][j];B=np.zeros(3);B[i]=C[si][i];B[j]=O[sj][j]
                        A0,A1,B0,B1=A.copy(),A.copy(),B.copy(),B.copy();A0[ax]=B0[ax]=C[0][ax];A1[ax]=B1[ax]=C[1][ax];emit([A0,A1,B1,B0],[ni,ni,nj,nj])
            for sx in(0,1):
                for sy in(0,1):
                    for sz_ in(0,1):
                        if names[0][sx] in f and names[1][sy] in f and names[2][sz_] in f:
                            emit([[O[sx][0],C[sy][1],C[sz_][2]],[C[sx][0],O[sy][1],C[sz_][2]],[C[sx][0],C[sy][1],O[sz_][2]]],[[2*sx-1,0,0],[0,2*sy-1,0],[0,0,2*sz_-1]])
            if Ps:s.add(np.array(Ps),np.array(Ns),np.array(Us),m,**k)
    def cb(s,cx,cy,z0,w,d,h,m,**k):s.box(cx-w/2,cy-d/2,z0,cx+w/2,cy+d/2,z0+h,m,**k)
    # ---- round things
    def surf(s,G,m,uv=None,closeu=False,closev=False,flip=False,both=False,N=None,**k):
        """smooth surface through a grid of points [j][i]"""
        G=np.asarray(G,float);nv,nu=G.shape[:2]
        if N is None:
            du=np.empty_like(G);dv=np.empty_like(G)
            if closeu:E=np.concatenate([G[:,-2:-1],G,G[:,1:2]],1);du=E[:,2:]-E[:,:-2]
            else:du=np.gradient(G,axis=1)
            if closev:E=np.concatenate([G[-2:-1],G,G[1:2]],0);dv=E[2:]-E[:-2]
            else:dv=np.gradient(G,axis=0)
            N=np.cross(du,dv);bad=np.linalg.norm(N,axis=-1)<1e-10
            if bad.any():
                C=G.reshape(-1,3).mean(0);N[bad]=(G-C)[bad]
                for j,i in zip(*np.nonzero(bad)):
                    jj=j+1 if j+1<nv and not bad[j+1,i] else j-1
                    if 0<=jj<nv and not bad[jj].all():N[j,i]=N[jj].sum(0)
            N=unit(N)
        if uv is None:
            sz=MAT[m][3];lu=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(G,axis=1),axis=-1).max(0))])/sz;lv=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(G,axis=0),axis=-1).max(1))])/sz;UV=np.stack(np.meshgrid(lu,lv),-1)
        elif isinstance(uv,tuple):UV=np.stack(np.meshgrid(np.linspace(uv[0],uv[2],nu),np.linspace(uv[1],uv[3],nv)),-1)
        else:UV=uv
        T,TN,TU=tris(G),tris(N),tris(UV);ok=np.linalg.norm(np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]),axis=1)>1e-11;T,TN,TU=T[ok],TN[ok],TU[ok]
        if flip or both:s.add(T[:,::-1],-TN[:,::-1],TU[:,::-1],m,**k)
        if not flip or both:s.add(T,TN,TU,m,**k)
    def lathe(s,prof,m,n=20,cx=0,cy=0,cz=0,sharp=35,a0=0,a1=360,sx=1,sy=1,both=False,flip=False,uv=None,**k):
        """profile [(r,z)...] turned about z; goes up on the outside. Corners sharper than given stay sharp."""
        pr=[np.array(q,float) for q in prof];runs=[[pr[0]]]
        for i in range(1,len(pr)):
            runs[-1].append(pr[i])
            if i<len(pr)-1:
                a=unit(pr[i]-pr[i-1]);b=unit(pr[i+1]-pr[i])
                if a@b<math.cos(math.radians(sharp)):runs.append([pr[i]])
        an=np.radians(np.linspace(a0,a1,n+1));sz=MAT[m][3];l0=0
        for r in runs:
            r=np.array(r);G=np.stack([r[:,0:1]*np.cos(an)*sx+cx,r[:,0:1]*np.sin(an)*sy+cy,np.repeat(r[:,1:2],n+1,1)+cz],-1)
            d=np.gradient(r,axis=0);nn=unit(np.stack([d[:,1],-d[:,0]],-1));N=unit(np.stack([nn[:,0:1]*np.cos(an)/sx,nn[:,0:1]*np.sin(an)/sy,np.repeat(nn[:,1:2],n+1,1)],-1))
            l=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(r,axis=0),axis=1))])+l0;l0=l[-1];R=max(r[:,0].max(),1e-3);UV=np.stack(np.meshgrid(an*R/sz,l/sz),-1)
            if uv is not None:zz=(r[:,1]-pr[0][1])/((pr[-1][1]-pr[0][1]) or 1);UV=np.stack(np.meshgrid(np.linspace(uv[0],uv[2],n+1),uv[1]+(uv[3]-uv[1])*zz),-1)
            s.surf(G,m,uv=UV,N=N,both=both,flip=flip,**k)
    def cyl(s,p0,p1,r,m,r1=None,n=12,caps=True,**k):
        p0,p1=np.asarray(p0,float),np.asarray(p1,float);r1=r if r1 is None else r1;d=p1-p0;L=np.linalg.norm(d)
        if L<1e-6:return
        d/=L;a=np.array([1.,0,0]) if abs(d[2])>.9 else np.array([0,0,1.]);u=unit(np.cross(a,d));v=np.cross(d,u)
        with s.at(*p0,A=np.stack([u,v,d],1)):s.lathe(([(0,0)] if caps else [])+[(r,0),(r1,L)]+([(0,L)] if caps else []),m,n,**k)
    def tube(s,pts,r,m,n=8,close=False,caps=True,smooth=0,**k):
        P=np.asarray(pts,float)
        if smooth:P=spline(P,smooth,close)
        K=len(P);T=unit(np.gradient(P,axis=0)) if not close else unit(np.roll(P,-1,0)-np.roll(P,1,0));u=unit(np.cross(T[0],[0,0,1] if abs(T[0][2])<.9 else [1,0,0]));U=[]
        for i in range(K):u=unit(u-T[i]*(u@T[i]));U.append(u)
        U=np.array(U);V=np.cross(T,U);an=np.linspace(0,2*np.pi,n+1);r=np.atleast_1d(np.asarray(r,float));R=np.interp(np.linspace(0,1,K),np.linspace(0,1,len(r)),r) if len(r)>1 else np.full(K,r[0])
        O=U[:,None]*np.cos(an)[None,:,None]+V[:,None]*np.sin(an)[None,:,None];G=P[:,None]+O*R[:,None,None]
        if close:G=np.concatenate([G,G[:1]]);O=np.concatenate([O,O[:1]])
        s.surf(G,m,N=O,**k)
        if caps and not close:
            for i,sg in((0,-1),(K-1,1)):
                a=G[i][:-1];b=G[i][1:];c=np.broadcast_to(P[i],a.shape);t=np.stack([c,a,b] if sg>0 else [c,b,a],1);s.add(t,None,None,m,**k)
    def ball(s,cx,cy,cz,rx,m,ry=None,rz=None,n=14,k=8,t0=-90,t1=90,**kw):
        ry=rx if ry is None else ry;rz=rx if rz is None else rz;t=np.radians(np.linspace(t0,t1,k+1));an=np.linspace(0,2*np.pi,n+1)
        D=np.stack([np.cos(t)[:,None]*np.cos(an),np.cos(t)[:,None]*np.sin(an),np.repeat(np.sin(t)[:,None],n+1,1)],-1);R=np.array([rx,ry,rz]);s.surf(D*R+[cx,cy,cz],m,N=unit(D/R),**kw)
    def pillow(s,cx,cy,cz,w,d,h,m,e=.35,n=16,k=8,puff=.0,**kw):
        """soft block: a super-ellipsoid"""
        t=np.linspace(-np.pi/2,np.pi/2,k+1);a=np.linspace(-np.pi,np.pi,n+1);f=lambda q,p:np.sign(q)*np.abs(q)**p
        T,A=np.meshgrid(t,a,indexing='ij');X=f(np.cos(T),e)*f(np.cos(A),e);Y=f(np.cos(T),e)*f(np.sin(A),e);Z=f(np.sin(T),min(1.,e*2.2))
        G=np.stack([X*w/2+cx,Y*d/2+cy,Z*h/2*(1+puff*(1-X*X)*(1-Y*Y))+cz],-1);s.surf(G,m,closeu=True,**kw)
    def sheet(s,fn,nu,nv,m,both=True,uv=(0,0,1,1),**k):
        G=np.array([[fn(i/nu,j/nv) for i in range(nu+1)] for j in range(nv+1)],float);s.surf(G,m,uv=uv,both=both,**k)
    def inst(s,o,x=0,y=0,z=0,r=0,sc=1.0,A=None,col=None):
        """a copy of another mesh"""
        with s.at(x,y,z,r,sc=sc,A=A):
            IA=np.linalg.inv(s.A).T;fl=np.linalg.det(s.A)<0
            for P,N,U,T,L,V in zip(o.P,o.N,o.U,o.T,o.L,o.V):
                Q=P@s.A.T+s.t;R=unit(N@IA.T);T=T if col is None else np.concatenate([np.clip(T[...,:3]*(np.array(col)/255.),0,255).astype(np.uint8),T[...,3:]],-1)
                if fl:Q,R,U,T=Q[:,::-1],R[:,::-1],U[:,::-1],T[:,::-1]
                s.P.append(Q.astype(F));s.N.append(R.astype(F));s.U.append(U);s.T.append(T);s.L.append(L);n=len(L);s.W.append(np.full(n,s.wall,np.uint8));s.S.append(np.full(n,s.swap,np.uint8));s.K.append(np.full(n,s.solid,bool));s.V.append(V)
    def arrays(s):return[np.concatenate(q) for q in(s.P,s.N,s.U,s.T,s.L,s.W,s.S,s.K,s.V)]
    def count(s):return sum(len(p) for p in s.P)
def tris(G):
    a,b,c,d=G[:-1,:-1],G[:-1,1:],G[1:,1:],G[1:,:-1];return np.stack([np.stack([a,b,c],2),np.stack([a,c,d],2)],2).reshape(-1,3,G.shape[-1])
def spline(P,k,close=False):
    P=np.asarray(P,float);n=len(P);o=[]
    for i in range(n if close else n-1):
        g=lambda j:P[j%n] if close else P[max(0,min(n-1,j))]
        a,b,c,d=g(i-1),g(i),g(i+1),g(i+2)
        for q in range(k):t=q/k;o.append(.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t**3))
    if not close:o.append(P[-1])
    return np.array(o)
