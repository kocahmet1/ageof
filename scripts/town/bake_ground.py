# Bare ground of the town, path-traced with its weeds and crops, laid flat again at 48 px per tile.
from town import *
from bake import tone,PX
import subprocess,struct,sys,os
os.makedirs('out/ground',exist_ok=True)
SC=1.2;TP=48;BL=34
def fill(p,dens,r):
    p=np.array(p);a,b=p.min(0),p.max(0);n=int((b-a).prod()*dens);return r.uniform(a,b,(n,2))
W=Mesh(9)
r=R_(15)
def clear(Q):   # nothing grows inside walls or under houses
    o=np.clip(((Q-X0)*OP).astype(int),0,300*OP-1);return Q[SOLID[o[:,1],o[:,0]]==0]
WCOL=np.array([(206,186,124),(214,194,134),(196,178,112)]);TCOL=np.array([(138,152,82),(166,162,98),(122,142,72),(186,172,112)])
for p in WHEAT:Q=inzone(fill(p,19,r),[6]);life.grass(W,Q,r,h=.88,col=WCOL[r.integers(0,3,len(Q))],k=3,mat=STRAW,sp=.05,w=.032)
Q=inzone(fill(WHEAT[1],.10,r),[6]);leaves(W,[(a,b,.82) for a,b in Q],[.16]*len(Q),5,.13,(214,40,34),r,mat=DIFF)
gx_=np.stack(np.meshgrid(np.arange(108,150,.85),np.arange(-60,14,.66)),-1).reshape(-1,2);gx_=gx_+r.normal(0,.10,gx_.shape);gx_=inzone(gx_,[8]);life.sunflowers(W,gx_,r)
Q=r.uniform(-150,150,(330000,2));Q0=inzone(Q,[0]);Q1=inzone(Q,[1]);Q1=Q1[r.random(len(Q1))<.40]
for q,h in((Q0,.30),(Q1,.24)):
    q=clear(q);q=q[sdist(q[:,0],q[:,1])>4.0];life.grass(W,q,r,h=h,col=TCOL[r.integers(0,4,len(q))],k=5,sp=.13)
for s in np.linspace(0,1,420):
    i=s*(len(STREAM)-1);k_=int(min(i,len(STREAM)-2));p=STREAM[k_]+(STREAM[k_+1]-STREAM[k_])*(i-k_);t=STREAM[k_+1]-STREAM[k_];t/=np.linalg.norm(t);nn=np.array([-t[1],t[0]])
    for sd in(-1,1):
        o=p+nn*sd*r.uniform(3.2,4.4,(7,1))+t*r.uniform(-.8,.8,(7,1));o=o[(o[:,1]<13)|(o[:,1]>31)]
        if len(o):life.grass(W,o,r,h=.8,col=(128,152,78),k=12,sp=.16,w=.03)
for g in GRD:
    for k in('P','UV','C','S','R'):getattr(W,k).extend(getattr(g,k))
    off=W.nn
    for ni in g.NI:W.NI.append(np.where(ni>=0,ni+off,-1).astype(np.int32))
    W.N.extend(g.N);W.nn+=g.nn
W.quad((-150,-150,0),(150,-150,0),(150,150,0),(-150,150,0),(150,140,120),GROUND);W.quad((-900,-900,-.05),(900,-900,-.05),(900,900,-.05),(-900,900,-.05),(150,146,110),DIFF)
print('tris',W.save('/tmp/ground.scn'))
with open('/tmp/g.bin','wb') as f:np.array([N,N],np.int32).tofile(f);np.array([X0,X0,PPM],np.float32).tofile(f);G.tofile(f)
def flat(tx0,ty0,n,scn='/tmp/ground.scn',gb='/tmp/g.bin',spp=10,x0=X0,m_=2):
    """n x n tiles from tile (tx0,ty0), seen from above"""
    a,b=x0+tx0*L,x0+ty0*L;c=n*L;u0,u1=(a-b-c)*R2,(a+c-b)*R2;v0,v1=(a+b)*R2*.5,(a+b+2*c)*R2*.5;pp=PX*SC;w=int(math.ceil((u1-u0)*pp))+4*m_;h=int(math.ceil((v1-v0)*pp))+4*m_;uc,vc=(u0+u1)/2,(v0+v1)/2;cx=(uc/R2+2*vc/R2)/2;cy=(2*vc/R2-uc/R2)/2
    q=subprocess.run(['./render',scn,gb,'atlas.bin','/tmp/gr.raw',*map(str,(w,h,cx,cy,pp,spp,0,1))],capture_output=True,text=True);assert q.returncode==0,q.stderr
    with open('/tmp/gr.raw','rb') as f:w,h=struct.unpack('ii',f.read(8));I=np.frombuffer(f.read(),np.float32).reshape(h,w,3)
    I=tone(I);t=(np.arange(n*TP)+.5)/TP*L;X,Y=np.meshgrid(a+t,b+t);mx=((X-Y)*R2-uc)*pp+w/2-.5;my=((X+Y)*R2*.5-vc)*pp+h/2-.5
    return cv2.remap(I,mx.astype(np.float32),my.astype(np.float32),cv2.INTER_CUBIC)
if __name__=='__main__':
    todo=[(i,j) for j in range(4) for i in range(4)] if len(sys.argv)<2 else [tuple(map(int,a.split(','))) for a in sys.argv[1:]]
    for i,j in todo:
        t=time.time();A=flat(i*BL,j*BL,BL);cv2.imwrite(f'out/ground/g_{i}_{j}.png',(np.clip(A,0,1)[:,:,::-1]*255+.5).astype(np.uint8));print(i,j,round(time.time()-t,1),flush=True)
