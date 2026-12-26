import subprocess,struct,json,os,sys,time,math,numpy as np,cv2
from geo import *
R2=math.sqrt(.5);PX=48/(2.2*R2)      # screen pixels per metre at zoom 1
SH=(.3256*1.1106,-.9455*1.1106)       # how far a shadow runs per metre of height
CA=.8660254
def tone(x,exp=.62,desat=.06):
    x=np.clip(x,0,None).astype(np.float32)*exp;l=x@np.array([.2126,.7152,.0722],np.float32);x=x*(1-desat)+l[...,None]*desat
    x=x*np.array([1.01,1.,.99],np.float32);x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14);x=np.clip(x,0,1);return np.where(x<=.0031308,x*12.92,1.055*np.power(np.maximum(x,1e-6),1/2.4)-.055).astype(np.float32)
def centre(u,w):s=u/R2;t=-w/(.5*R2);return (s+t)/2,(t-s)/2
def bake(mesh,name,ax,ay,scale=2.,spp=40,shadow=True,out='out/spr',sspp=48,tmp='/tmp/bk'):
    V=np.concatenate(mesh.P).reshape(-1,3);u=(V[:,0]-V[:,1])*R2;w=-.5*R2*(V[:,0]+V[:,1])+CA*V[:,2];pp=PX*scale;pad=2.5/pp
    u0,u1,w0,w1=u.min()-pad,u.max()+pad,w.min()-pad,w.max()+pad;W=int(math.ceil((u1-u0)*pp));H=int(math.ceil((w1-w0)*pp));cx,cy=centre(u0+W/pp/2,w1-H/pp/2)
    g=Mesh(1)
    for k in('P','UV','C','S','R','NI','N'):setattr(g,k,list(getattr(mesh,k)))
    g.nn=mesh.nn;b=400;g.quad((-b,-b,0),(b,-b,0),(b,b,0),(-b,b,0),(150,146,132),GROUND);g.save(tmp+'.scn')
    X=np.concatenate([V[:,0],V[:,0]+SH[0]*V[:,2]]);Y=np.concatenate([V[:,1],V[:,1]+SH[1]*V[:,2]]);sp=PX;U=(X-Y)*R2;T=(X+Y)*R2*.5;q=1.6
    if len(V)>0:
        a0,a1,b0,b1=U.min()-q,U.max()+q,T.min()-q*.6,T.max()+q*.6;SW=int(math.ceil((a1-a0)*sp));SHh=int(math.ceil((b1-b0)*sp));uc=a0+SW/sp/2;vc=b0+SHh/sp/2
        sx=(uc/R2+vc*2/R2)/2;sy=(vc*2/R2-uc/R2)/2
    args=['./sprite',tmp+'.scn','gplain.bin','atlas.bin',tmp+'.raw',W,H,cx,cy,pp,spp,0,2]+([SW,SHh,sx,sy,sp,sspp] if shadow else [])
    r=subprocess.run([str(a) for a in args],capture_output=True,text=True)
    if r.returncode:raise RuntimeError(name+r.stderr)
    f=open(tmp+'.raw','rb');w_,h_=struct.unpack('ii',f.read(8));O=np.frombuffer(f.read(h_*w_*12),np.float32).reshape(h_,w_,3);A=np.frombuffer(f.read(h_*w_*4),np.float32).reshape(h_,w_);Gl=np.frombuffer(f.read(h_*w_*4),np.float32).reshape(h_,w_)
    c=tone(O/np.maximum(A,1e-4)[...,None]);pm=c*A[...,None];bl=cv2.GaussianBlur(pm,(0,0),.8);ab=cv2.GaussianBlur(A,(0,0),.8);c=np.clip(c+(c-bl/np.maximum(ab,1e-3)[...,None])*.30,0,1)
    # colour under the soft edge
    im=np.dstack([c[:,:,::-1],A]);im=(np.clip(im,0,1)*255+.5).astype(np.uint8)
    os.makedirs(out,exist_ok=True);cv2.imwrite(f'{out}/{name}.png',im)
    ox=(ax-ay)*R2;oy=(ax+ay)*R2*.5;meta=dict(w=W,h=H,scale=scale,left=(u0-ox)*PX,top=(-w1-oy)*PX)
    if (Gl.max() if Gl.size else 0)>.02:
        gh=cv2.resize(Gl,(max(1,W//2),max(1,H//2)),interpolation=cv2.INTER_AREA);cv2.imwrite(f'{out}/{name}.g.png',(np.clip(gh,0,1)*255).astype(np.uint8));meta['glow']=1
    if shadow:
        q=struct.unpack('ii',f.read(8));S=np.frombuffer(f.read(),np.float32).reshape(q[1],q[0]);d=1-np.power(np.clip(1-S,0,1),.4545);cv2.imwrite(f'{out}/{name}.s.png',(np.clip((d-.012)/.48,0,1)*255+.5).astype(np.uint8));meta.update(sw=q[0],sh=q[1],sleft=(a0-ox)*PX,stop=(b0-oy)*PX)
    json.dump({k:(float(v) if not isinstance(v,int) else v) for k,v in meta.items()},open(f'{out}/{name}.json','w'));return meta,r.stderr
def preview(names,fn,out='out/spr',bg=(132,140,146),cols=3):
    T=[]
    for n in names:
        a=cv2.imread(f'{out}/{n}.png',-1).astype(np.float32);al=a[...,3:]/255;T.append((a[...,:3]*al+np.array(bg)*(1-al)).astype(np.uint8))
    rows=[]
    for i in range(0,len(T),cols):
        r=T[i:i+cols];h=max(t.shape[0] for t in r);rows.append(np.hstack([cv2.copyMakeBorder(t,h-t.shape[0],0,0,8,cv2.BORDER_CONSTANT,value=bg) for t in r]))
    w=max(r.shape[1] for r in rows);cv2.imwrite(fn,np.vstack([cv2.copyMakeBorder(r,0,8,0,w-r.shape[1],cv2.BORDER_CONSTANT,value=bg) for r in rows]))
