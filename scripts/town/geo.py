import numpy as np, math
from contextlib import contextmanager
DIFF,PLASTER,BRICK,TILE,CONC,GROUND,GLASS,PAINT,LEAF,WOOD,CORR,STONE,TEX,RUBBLE,WATER,FABRIC,LEAD,BRIQ,SOLAR,GRASS,METAL,BARK,HEAP,STRAW,SMOOTHPL,FLAGM=range(26)
F=np.float32
# unit cube faces: (corner index triples) ; order +x,-x,+y,-y,+z,-z
_c=np.array([[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]],F)
_f=dict(X=[(1,2,6),(1,6,5)],x=[(0,3,7),(0,7,4)],Y=[(3,2,6),(3,6,7)],y=[(0,1,5),(0,5,4)],Z=[(4,5,6),(4,6,7)],z=[(0,1,2),(0,2,3)])
_uvax=dict(X=(1,2),x=(1,2),Y=(0,2),y=(0,2),Z=(0,1),z=(0,1))
_cache={}
def _tmpl(faces):
    if faces not in _cache:
        T=[];U=[]
        for f in faces:
            for t in _f[f]:
                T.append(_c[list(t)]);U.append(_uvax[f])
        _cache[faces]=(np.array(T,F),np.array(U))
    return _cache[faces]
class Mesh:
    def __init__(s,seed=1):
        s.P=[];s.UV=[];s.C=[];s.S=[];s.R=[];s.NI=[];s.N=[];s.nn=0;s.A=np.eye(3,dtype=F);s.t=np.zeros(3,F);s.rng=np.random.default_rng(seed)
    @contextmanager
    def at(s,x=0,y=0,z=0,rot=0,A=None,sc=1.0):
        oA,ot=s.A,s.t
        if A is None:
            c,q=math.cos(math.radians(rot)),math.sin(math.radians(rot));A=np.array([[c,-q,0],[q,c,0],[0,0,1]],F)
        A=np.asarray(A,F)*sc
        s.t=(oA@np.array([x,y,z],F)+ot).astype(F);s.A=(oA@A).astype(F)
        try: yield s
        finally: s.A,s.t=oA,ot
    # facade frames : local (u, n outward, z)
    def fy(s,x0,y1,z=0): return s.at(x0,y1,z)
    def fx(s,x1,y1,z=0): return s.at(x1,y1,z,A=[[0,1,0],[-1,0,0],[0,0,1]])
    def fny(s,x0,y0,z=0): return s.at(x0,y0,z,A=[[1,0,0],[0,-1,0],[0,0,1]])
    def fnx(s,x0,y0,z=0): return s.at(x0,y0,z,A=[[0,-1,0],[1,0,0],[0,0,1]])
    def add(s,P,UV,col,mat,seed=0.,par=0.,N=None):
        P=np.asarray(P,F).reshape(-1,3,3);n=len(P)
        if n==0:return
        s.P.append((P@s.A.T+s.t).astype(F));s.UV.append(np.zeros((n,3,2),F) if UV is None else np.asarray(UV,F).reshape(-1,3,2))
        c=np.empty((n,4),np.uint8);c[:,:3]=np.clip(np.asarray(col),0,255);c[:,3]=mat;s.C.append(c)
        s.S.append(np.broadcast_to(np.asarray(seed,F)%1.0,(n,)).astype(F));s.R.append(np.broadcast_to(np.asarray(par,F),(n,)).astype(F))
        if N is None:s.NI.append(np.full(n,-1,np.int32))
        else:
            N=np.asarray(N,F).reshape(-1,3,3)@s.A.T;s.N.append(N.astype(F));s.NI.append(np.arange(s.nn,s.nn+n,dtype=np.int32));s.nn+=n
    def quad(s,a,b,c,d,col,mat=DIFF,uv=None,seed=0.,par=0.):
        a,b,c,d=[np.asarray(q,F) for q in(a,b,c,d)]
        if uv is None:
            w=np.linalg.norm(b-a);h=np.linalg.norm(d-a);uv=[(0,0),(w,0),(w,h),(0,h)]
        s.add([a,b,c,a,c,d],[uv[0],uv[1],uv[2],uv[0],uv[2],uv[3]],col,mat,seed,par)
    def tri(s,a,b,c,col,mat=DIFF,uv=((0,0),(1,0),(0,1)),seed=0.,par=0.): s.add([a,b,c],uv,col,mat,seed,par)
    def box(s,x0,y0,z0,x1,y1,z1,col,mat=DIFF,seed=0.,par=0.,f='XxYyZ'):
        T,U=_tmpl(f);lo=np.array([x0,y0,z0],F);P=lo+T*(np.array([x1,y1,z1],F)-lo)
        k=np.arange(len(P));UV=np.stack([P[k,:,U[:,0]],P[k,:,U[:,1]]],-1);s.add(P,UV,col,mat,seed,par)
    def cbox(s,cx,cy,z0,w,d,h,col,mat=DIFF,**k): s.box(cx-w/2,cy-d/2,z0,cx+w/2,cy+d/2,z0+h,col,mat,**k)
    def boxes(s,B,col,mat=DIFF,seed=0.,par=0.,f='XxYyZ'):
        B=np.asarray(B,F).reshape(-1,6)
        if len(B)==0:return
        T,U=_tmpl(f);nt=len(T);P=B[:,None,None,:3]+T[None]*(B[:,None,None,3:]-B[:,None,None,:3])
        UV=np.stack([np.stack([P[:,j,:,U[j,0]],P[:,j,:,U[j,1]]],-1) for j in range(nt)],1)
        c=np.asarray(col)
        if c.ndim==2:c=np.repeat(c,nt,0)
        sd=np.asarray(seed,F)
        if sd.ndim==1:sd=np.repeat(sd,nt)
        s.add(P.reshape(-1,3,3),UV.reshape(-1,3,2),c,mat,sd,par)
    def beams(s,P0,P1,r,col,mat=DIFF,n=4,seed=0.,par=0.,r1=None):
        P0=np.asarray(P0,F).reshape(-1,3);P1=np.asarray(P1,F).reshape(-1,3);k=len(P0)
        if k==0:return
        d=P1-P0;L=np.linalg.norm(d,axis=1,keepdims=True);ok=L[:,0]>1e-5
        if not ok.all():
            P0,P1,d,L=P0[ok],P1[ok],d[ok],L[ok];r=np.broadcast_to(np.asarray(r,F),(k,))[ok];r1=None if r1 is None else np.broadcast_to(np.asarray(r1,F),(k,))[ok];k=len(P0)
            if k==0:return
        d=d/L
        a=np.where(np.abs(d[:,2:3])>.9,np.array([[1,0,0]],F),np.array([[0,0,1]],F));u=np.cross(d,a);u/=np.linalg.norm(u,axis=1,keepdims=True);v=np.cross(d,u)
        r=np.broadcast_to(np.asarray(r,F),(k,));r1=r if r1 is None else np.broadcast_to(np.asarray(r1,F),(k,))
        an=np.arange(n+1)*2*np.pi/n+np.pi/4;cs,sn=np.cos(an),np.sin(an)
        O=u[:,None]*cs[None,:,None]+v[:,None]*sn[None,:,None]
        A=P0[:,None]+O*r[:,None,None];B=P1[:,None]+O*r1[:,None,None]
        a0,a1,b0,b1=A[:,:-1],A[:,1:],B[:,:-1],B[:,1:]
        T=np.stack([np.stack([a0,a1,b1],2),np.stack([a0,b1,b0],2)],2).reshape(-1,3,3)
        ua=an*float(np.mean(r));LL=np.broadcast_to(L,(k,n));u0=np.broadcast_to(ua[:-1],(k,n));u1=np.broadcast_to(ua[1:],(k,n));zz=np.zeros_like(LL)
        UV=np.stack([np.stack([u0,zz,u1,zz,u1,LL],-1),np.stack([u0,zz,u1,LL,u0,LL],-1)],2).reshape(-1,3,2)
        N=None
        if n>=6:
            o0,o1=O[:,:-1],O[:,1:];N=np.stack([np.stack([o0,o1,o1],2),np.stack([o0,o1,o0],2)],2).reshape(-1,3,3)
        s.add(T,UV,col,mat,seed,par,N)
    def beam(s,p0,p1,r,col,mat=DIFF,n=4,**k): s.beams([p0],[p1],r,col,mat,n,**k)
    def cyl(s,p0,p1,r,col,mat=DIFF,n=12,caps=True,r1=None,**k):
        s.beams([p0],[p1],r,col,mat,n,r1=r1,**k)
        if caps:
            p0,p1=np.asarray(p0,F),np.asarray(p1,F);d=p1-p0;d=d/np.linalg.norm(d);a=np.array([1,0,0],F) if abs(d[2])>.9 else np.array([0,0,1],F);u=np.cross(d,a);u/=np.linalg.norm(u);v=np.cross(d,u);an=np.arange(n+1)*2*np.pi/n+np.pi/4
            for c,rr in((p0,r),(p1,r if r1 is None else r1)):
                if rr<=0:continue
                q=c+(u*np.cos(an)[:,None]+v*np.sin(an)[:,None])*rr
                s.add(np.stack([np.broadcast_to(c,(n,3)),q[:-1],q[1:]],1),None,col,mat,**k)
    def lathe(s,prof,cx=0,cy=0,cz=0,n=24,col=(200,200,200),mat=DIFF,seed=0.,par=0.,smooth=True,a0=0.,a1=360.,uvs=(1.,1.),sx=1.,sy=1.):
        pr=np.asarray(prof,F);k=len(pr);an=np.radians(np.linspace(a0,a1,n+1));cs,sn=np.cos(an),np.sin(an)
        G=np.stack([pr[:,0:1]*cs*sx+cx,pr[:,0:1]*sn*sy+cy,np.repeat(pr[:,1:2],n+1,1)+cz],-1).astype(F)
        dl=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(pr,axis=0),axis=1))]);uu=np.linspace(0,n*uvs[0],n+1)
        UV=np.stack([np.broadcast_to(uu,(k,n+1)),np.broadcast_to(dl[:,None]*uvs[1],(k,n+1))],-1).astype(F)
        a,b,c,d=G[:-1,:-1],G[:-1,1:],G[1:,1:],G[1:,:-1];ua,ub,uc,ud=UV[:-1,:-1],UV[:-1,1:],UV[1:,1:],UV[1:,:-1]
        T=np.stack([np.stack([a,b,c],2),np.stack([a,c,d],2)],2).reshape(-1,3,3);TU=np.stack([np.stack([ua,ub,uc],2),np.stack([ua,uc,ud],2)],2).reshape(-1,3,2)
        N=None
        if smooth:
            sg=np.diff(pr,axis=0);nr=np.stack([sg[:,1],-sg[:,0]],-1);nr/=np.linalg.norm(nr,axis=1,keepdims=True)+1e-9
            # per segment smooth unless sharp
            vn=np.zeros((k,2,2),F)
            for i in range(k-1):
                a_=nr[i];p_=nr[i-1] if i>0 else a_;q_=nr[i+1] if i<k-2 else a_
                vn[i,1]=a_+p_ if a_@p_>.6 else a_;vn[i+1,0]=a_+q_ if a_@q_>.6 else a_
            def mk(v): 
                v=v/(np.linalg.norm(v,axis=1,keepdims=True)+1e-9);return np.stack([v[:,0:1]*cs,v[:,0:1]*sn,np.repeat(v[:,1:2],n+1,1)],-1)
            lo,hi=mk(vn[:-1,1]),mk(vn[1:,0])
            na,nb,nc,nd=lo[:,:-1],lo[:,1:],hi[:,1:],hi[:,:-1]
            N=np.stack([np.stack([na,nb,nc],2),np.stack([na,nc,nd],2)],2).reshape(-1,3,3)
        ar=np.linalg.norm(np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]),axis=1)>1e-9
        s.add(T[ar],TU[ar],col,mat,seed,par,None if N is None else N[ar])
    def ball(s,cx,cy,cz,rx,ry=None,rz=None,col=(200,200,200),mat=DIFF,n=10,k=6,t0=-90,t1=90,**kw):
        ry=rx if ry is None else ry;rz=rx if rz is None else rz
        t=np.radians(np.linspace(t0,t1,k+1));s.lathe(np.stack([np.cos(t),np.sin(t)*rz],1),cx,cy,cz,n,col,mat,sx=rx,sy=ry,**kw)
    def save(s,fn):
        P=np.concatenate(s.P);UV=np.concatenate(s.UV);C=np.concatenate(s.C);S=np.concatenate(s.S);R=np.concatenate(s.R);NI=np.concatenate(s.NI);N=np.concatenate(s.N) if s.N else np.zeros((0,3,3),F)
        ok=np.isfinite(P).all((1,2))
        if not ok.all():print('bad tris',(~ok).sum());P,UV,C,S,R,NI=[q[ok] for q in(P,UV,C,S,R,NI)]
        with open(fn,'wb') as f:
            np.array([len(P),len(N)],np.int32).tofile(f)
            for a in(P,UV,C,S,R,NI,N):a.tofile(f)
        return len(P)
    # ---- roofs ----
    def hip(s,x0,y0,x1,y1,z,h,ov=.6,col=(172,82,52),seed=0.,par=.5,fascia=(225,220,210),capcol=None,th=.14):
        X0,X1,Y0,Y1=x0-ov,x1+ov,y0-ov,y1+ov;W,D=X1-X0,Y1-Y0;run=min(W,D)/2;sl=h/(min(x1-x0,y1-y0)/2);ze=z-ov*sl;zr=ze+run*sl;ym=(Y0+Y1)/2;xm=(X0+X1)/2;SL=math.hypot(run,run*sl)
        if W>=D: r0,r1=np.array([X0+run,ym,zr],F),np.array([X1-run,ym,zr],F)
        else: r0,r1=np.array([xm,Y0+run,zr],F),np.array([xm,Y1-run,zr],F)
        a,b,c,d=[np.array(q,F) for q in((X0,Y0,ze),(X1,Y0,ze),(X1,Y1,ze),(X0,Y1,ze))]
        def poly(e0,e1,t1,t0,ax):
            u=lambda p:p[ax];vv=[SL,SL,0,0]
            s.add([e0,e1,t1,e0,t1,t0],[(u(e0),SL),(u(e1),SL),(u(t1),0),(u(e0),SL),(u(t1),0),(u(t0),0)],col,TILE,seed+ax*.13,par)
        def trg(e0,e1,t,ax): s.add([e0,e1,t],[(e0[ax],SL),(e1[ax],SL),(t[ax],0)],col,TILE,seed+ax*.13+.05,par)
        if W>=D: poly(d,c,r1,r0,0);poly(a,b,r1,r0,0);trg(b,c,r1,1);trg(a,d,r0,1)
        else: poly(b,c,r1,r0,1);poly(a,d,r1,r0,1);trg(d,c,r1,0);trg(a,b,r0,0)
        cc=tuple(int(q*.82) for q in col) if capcol is None else capcol
        s.beams([r0,r0,r0,r1,r1],[r1,a,d if W>=D else b,b if W>=D else d,c],.11,cc,TILE,6,seed=seed,par=par)
        for p,q in((a,b),(b,c),(d,c),(a,d)): s.quad(p,q,q-np.array([0,0,th],F),p-np.array([0,0,th],F),fascia)
        s.quad(a-[0,0,th],b-[0,0,th],c-[0,0,th],d-[0,0,th],fascia)
        return zr,sl,ze
    def gable(s,x0,y0,x1,y1,z,h,ov=.45,col=(172,82,52),seed=0.,par=.5,fascia=(210,200,185),wall=None,ax=0,mat=TILE,th=.12,ge=.35):
        # ridge along x (ax=0) or y (ax=1)
        if ax==1:
            with s.at(A=[[0,1,0],[1,0,0],[0,0,1]]): return s.gable(y0,x0,y1,x1,z,h,ov,col,seed,par,fascia,wall,0,mat,th,ge)
        ym=(y0+y1)/2;run=(y1-y0)/2;sl=h/run;Y0,Y1=y0-ov,y1+ov;ze=z-ov*sl;zr=z+h;X0,X1=x0-ge,x1+ge;SL=math.hypot(run+ov,(run+ov)*sl)
        for Y in(Y1,Y0): s.add([(X0,Y,ze),(X1,Y,ze),(X1,ym,zr),(X0,Y,ze),(X1,ym,zr),(X0,ym,zr)],[(X0,SL),(X1,SL),(X1,0),(X0,SL),(X1,0),(X0,0)],col,mat,seed+(Y>ym)*.21,par)
        for Y in(Y1,Y0):
            s.quad((X0,Y,ze),(X1,Y,ze),(X1,Y,ze-th),(X0,Y,ze-th),fascia)
            for X in(X0,X1): s.quad((X,Y,ze),(X,ym,zr),(X,ym,zr-th),(X,Y,ze-th),fascia)
        if mat==TILE: s.beam((X0,ym,zr+.02),(X1,ym,zr+.02),.12,tuple(int(q*.8) for q in col),TILE,6,seed=seed,par=par)
        if wall is not None:
            wc,wm,ws,wp=wall
            for X in(x0,x1): s.add([(X,y0,z),(X,y1,z),(X,ym,zr)],[(y0,z),(y1,z),(ym,zr)],wc,wm,ws,wp)
        return zr
    def shed(s,x0,y0,x1,y1,z0,z1,col,mat=CORR,seed=0.,par=.3,ov=.3,th=.08):
        # slopes from y0 (z0) down/up to y1 (z1); ribs run along slope
        sl=(z1-z0)/(y1-y0);a=(x0-ov,y0-ov,z0-ov*sl);b=(x1+ov,y0-ov,z0-ov*sl);c=(x1+ov,y1+ov,z1+ov*sl);d=(x0-ov,y1+ov,z1+ov*sl);L=math.dist(a,d);w=x1-x0+2*ov
        s.quad(a,b,c,d,col,mat,[(0,0),(w,0),(w,L),(0,L)],seed,par)
        dn=lambda p:(p[0],p[1],p[2]-th)
        for p,q in((d,c),(b,c),(a,d),(a,b)): s.quad(p,q,dn(q),dn(p),tuple(int(v*.7) for v in col))
