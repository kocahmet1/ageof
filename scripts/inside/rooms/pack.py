"""Bakes the light of a place and writes it for the game."""
import json, struct, subprocess, gzip, os, time, base64, numpy as np, cv2
import g
from g import *
AVG={}
def avg(name):
    if name not in AVG:AVG[name]=json.load(open(f'out/tex/{name}.json'))
    return AVG[name]
def albedo(T,L):
    c=(T[:,:,:3].astype(F)/255).mean(1)**2;a=np.ones((len(L),3),F)
    for i,n in enumerate(g.LAYERS):a[L==i]=avg(n)
    return np.clip(c*a,0,.86)
OUT='out/place';os.makedirs(OUT,exist_ok=True)
def nav(P,K,W,seats,box,door,step=.1,clear=.21):
    x0,y0,x1,y1=box;q=20;w,h=int((x1-x0)*q),int((y1-y0)*q);im=np.zeros((h,w),np.uint8);z0,z1=P[...,2].min(1),P[...,2].max(1);ok=K&(z1>.14)&(z0<1.7)
    for t in P[ok][...,:2]:cv2.fillPoly(im,[np.round((t-[x0,y0])*q*16).astype(np.int32)],1,shift=4)
    for s in seats:
        if s.get('chair'):
            c,n=math.cos(s['yaw']),math.sin(s['yaw']);b=[(-.24,-.2),(.2,-.2),(.2,.2),(-.24,.2)];p=[((s['p'][0]+a*c-e*n-x0)*q*16,(s['p'][1]+a*n+e*c-y0)*q*16) for a,e in b];cv2.fillPoly(im,[np.round(p).astype(np.int32)],1,shift=4)
    im[0]=im[-1]=1;im[:,0]=im[:,-1]=1;d=cv2.distanceTransform(1-im,cv2.DIST_L2,5)/q;k=int(q*step);D=d[k//2::k,k//2::k];free=(D>clear).astype(np.uint8)
    n,lab=cv2.connectedComponents(free,connectivity=4);ix,iy=int((door[0]-x0)/step),int((door[1]-y0)/step);l=0;best=9
    for j in range(free.shape[0]):
        for i in range(free.shape[1]):
            if lab[j,i] and math.hypot(i-ix,j-iy)<best*1.0:best=math.hypot(i-ix,j-iy);l=lab[j,i]
    free=(lab==l).astype(np.uint8);return dict(o=[x0,y0],s=step,w=free.shape[1],h=free.shape[0],b=base64.b64encode(np.packbits(free.ravel())).decode()),free,D
def save(name,m,meta,sun,sky,portals=(),lamps=(),outdoor=False,spp=96,bounds=None,walls=(),nsky=(.0,.0,.0),probe=(.8,.75),blocks=None):
    """sun=(dir,colour) sky=(zenith,horizon,ground) portals=[(o,u,v,colour)] lamps=[(p,r,colour,main)] walls=[(nx,ny,nz,d)] inner planes"""
    t=time.time();P,N,U,T,L,W,S,K,VV=m.arrays();fn=np.cross(P[:,1]-P[:,0],P[:,2]-P[:,0]);wrong=((fn*N.sum(1)).sum(1)<0).sum()
    (x0,y0,z0),(x1,y1,z1)=bounds;A=albedo(T,L);block=(L!=GLASS)&(L!=PANO)
    # light once per spot
    p=P.reshape(-1,3);n=N.reshape(-1,3);key=np.concatenate([np.round(p*400).astype(np.int32),np.round(n*6).astype(np.int32)],1);_,first,inv=np.unique(key,axis=0,return_index=True,return_inverse=True);inv=inv.ravel();nu=len(first)
    cen=np.repeat(P.mean(1),3,0);cnt=np.bincount(inv);c=np.stack([np.bincount(inv,cen[:,k])/cnt for k in range(3)],1);q=p[first]*.93+c*.07;nn=n[first]
    gx,gy=[max(2,int(round((b-a)/probe[0]))+1) for a,b in((x0,x1),(y0,y1))];zs=np.array([.25,.95,1.65]);px,py=np.linspace(x0+.25,x1-.25,gx),np.linspace(y0+.25,y1-.25,gy);G=np.stack(np.meshgrid(zs,py,px,indexing='ij'),-1)[...,::-1].reshape(-1,3)
    Pb=P[block];Ab=A[block]
    with open('/tmp/bk.in','wb') as f:
        np.array([len(Pb),nu,len(G),len(portals),len(lamps),int(outdoor),int(sun is not None)],np.int32).tofile(f);w=lambda *a:np.array(np.concatenate([np.ravel(v) for v in a]),F).tofile(f)
        w(*(sun or ((0,0,1),(0,0,0))),*sky,nsky);[w(*q_) for q_ in portals];[w(p_,[r],c_,[1. if mn else 0.]) for p_,r,c_,mn in lamps];w(Pb);w(Ab);w(q);w(nn);w(G)
    subprocess.run(['./bake','/tmp/bk.in','/tmp/bk.out',str(spp)],check=True);D=np.fromfile('/tmp/bk.out',F);V_=D[:nu*6].reshape(nu,6);Q=D[nu*6:nu*6+len(G)*36].reshape(len(G),6,6);bad=D[nu*6+len(G)*36:]
    # a touch of smoothing between neighbours that face the same way
    tri=inv.reshape(-1,3)
    for _ in range(2):
        s=V_.copy()*2;w_=np.full(nu,2.)
        for a,b in((0,1),(1,2),(2,0),(1,0),(2,1),(0,2)):
            ia,ib=tri[:,a],tri[:,b];k=((nn[ia]*nn[ib]).sum(1)>.8)*1.;[np.add.at(s[:,j],ia,V_[ib,j]*k) for j in range(6)];np.add.at(w_,ia,k)
        V_=(s/w_[:,None]).astype(F)
    good=bad<.35
    for i in np.nonzero(~good)[0]:
        d=((G[good]-G[i])*[1,1,1.5]).__pow__(2).sum(1);j=np.argsort(d)[:3];Q[i]=Q[good][j].mean(0)
    # vertices
    used=[i for i in range(len(g.LAYERS)) if (L==i).any()];rem=np.arange(256);
    for k,i in enumerate(used):rem[i]=k
    enc=lambda v:np.clip(np.sqrt(np.clip(v,0,4)/4)*255+.5,0,255).astype(np.uint8);nv=len(p);vt=np.zeros((nv,36),np.uint8)
    vt[:,0:12]=p.astype('<f4').view(np.uint8).reshape(nv,12);vt[:,12:15]=np.round(n*127).astype(np.int8).view(np.uint8);vt[:,15]=np.repeat(S,3);uvs=U.reshape(-1,2).copy();sh=np.floor(U.min(1));rep=L<200;uvs-=np.repeat(np.where(rep[:,None],sh,0),3,0)
    vt[:,16:24]=uvs.astype('<f4').view(np.uint8).reshape(nv,8);vt[:,24:28]=T.reshape(-1,4);vt[:,28:31]=enc(V_[inv][:,:3]);vt[:,31]=np.repeat(rem[L],3);vt[:,32:35]=enc(V_[inv][:,3:]);vt[:,35]=np.repeat(VV,3)
    u,iv=np.unique(vt.view(np.dtype((np.void,36))).ravel(),return_inverse=True);iv=iv.ravel().astype(np.uint32).reshape(-1,3);u=u.view(np.uint8).reshape(-1,36)
    idx=[];grp=[];o=0
    for wl in sorted(set(W[L!=GLASS])):s=iv[(W==wl)&(L!=GLASS)];grp.append([int(o),int(s.size),int(wl)]);o+=s.size;idx.append(s.ravel())
    o0=o;gg=[]
    for wl in sorted(set(W[L==GLASS])):s=iv[(W==wl)&(L==GLASS)];gg.append([int(o),int(s.size),int(wl)]);o+=s.size;idx.append(s.ravel())
    I=np.concatenate(idx).astype('<u4')
    Pn=P.copy();nv_,free,Dn=nav(Pn,K,W,meta.get('seats',[]),(x0,y0,x1,y1),meta['door']['in'])
    def near(x,y,r=1.4):
        best=None;bd=r;s=nv_['s']
        for j in range(free.shape[0]):
            for i in range(free.shape[1]):
                if free[j,i]:
                    d=math.hypot(x0+(i+.5)*s-x,y0+(j+.5)*s-y)
                    if d<bd:bd=d;best=[round(x0+(i+.5)*s,2),round(y0+(j+.5)*s,2)]
        return best
    for s in meta.get('seats',[]):
        if 'out' not in s:
            c,q_=math.cos(s['yaw']),math.sin(s['yaw']);s['out']=near(s['p'][0]-.12*c,s['p'][1]-.12*q_)
        if not s['out']:print('  !! seat cannot be reached',s['id'])
    for s in meta.get('stands',[]):
        n_=near(*s['p'][:2])
        if not n_ or math.hypot(n_[0]-s['p'][0],n_[1]-s['p'][1])>.25:print('  !! spot off the way',s['id'],s['p'],n_)
        s['way']=n_
    Qf=enc(Q)
    head=dict(meta,v=len(u),i=int(I.size),groups=grp,glass=[int(o0),int(o-o0)],panes=gg,walls=[list(map(float,w_)) for w_ in walls],layers=[g.LAYERS[i] for i in used],bounds=[list(bounds[0]),list(bounds[1])],probes=dict(x=[float(px[0]),float(px[-1]),gx],y=[float(py[0]),float(py[-1]),gy],z=[float(v) for v in zs]),nav=nv_)
    js=json.dumps(head,ensure_ascii=False,separators=(',',':')).encode();js+=b' '*(-len(js)%4);raw=struct.pack('<I',len(js))+js+u.tobytes()+I.tobytes()+Qf.tobytes()
    open(f'{OUT}/{name}.bin','wb').write(raw);z=gzip.compress(raw,9);open(f'{OUT}/{name}.bin.gz','wb').write(z);print(f'{name}: {len(P)} tris, {len(u)} verts, {nu} lit, wrong {wrong}, layers {len(used)}, {len(z)/1e6:.2f} MB, {time.time()-t:.0f}s')
    dbg=(np.where(free,200,40)).astype(np.uint8);cv2.imwrite(f'/tmp/nav_{name}.png',cv2.resize(dbg[::-1],None,fx=6,fy=6,interpolation=0))
def save_props(props):
    head={};bv=[];bi=[];ov=oi=0;import props as pr
    used=['wood','metal','kumas','deri','hasir','resim','paket','ekmek','meyve']
    for n in props:
        m=pr.make(n);P,N,U,T,L,W,S,K,VV=m.arrays();p=P.reshape(-1,3);nv=len(p);vt=np.zeros((nv,36),np.uint8);nr=N.reshape(-1,3)
        # simple shade: low and inward parts get less light
        z=p[:,2];zz=(z-z.min())/max(1e-3,z.max()-z.min());ao=np.clip(.62+.38*np.clip(zz*2.2,0,1),0,1)
        rem=np.arange(256)
        for i in set(L[L<200]):rem[i]=used.index(g.LAYERS[i])
        vt[:,0:12]=p.astype('<f4').view(np.uint8).reshape(nv,12);vt[:,12:15]=np.round(nr*127).astype(np.int8).view(np.uint8);vt[:,16:24]=U.reshape(-1,2).astype('<f4').view(np.uint8).reshape(nv,8);vt[:,24:28]=T.reshape(-1,4);vt[:,28:31]=np.clip(ao*255,0,255).astype(np.uint8)[:,None];vt[:,31]=np.repeat(rem[L],3)
        u,iv=np.unique(vt.view(np.dtype((np.void,36))).ravel(),return_inverse=True);iv=iv.ravel().astype(np.uint32).reshape(-1,3);u=u.view(np.uint8).reshape(-1,36);so=iv[L!=GLASS].ravel();gl=iv[L==GLASS].ravel();I=np.concatenate([so,gl])+ov
        head[n]=[int(oi),int(so.size),int(oi+so.size),int(gl.size)];bv.append(u.tobytes());bi.append(I.astype('<u4').tobytes());ov+=len(u);oi+=I.size
    js=json.dumps(dict(v=ov,i=oi,layers=used,props=head),separators=(',',':')).encode();js+=b' '*(-len(js)%4);raw=struct.pack('<I',len(js))+js+b''.join(bv)+b''.join(bi);z=gzip.compress(raw,9);open(f'{OUT}/props.bin.gz','wb').write(z);print('props',len(z)/1e6,'MB',ov,'verts')
