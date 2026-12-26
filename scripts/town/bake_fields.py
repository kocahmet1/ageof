# Seamless meadow and crops, 512 px (10.67 tiles) across, lit like the town
import sys
sys.argv=['x','none']
src_=open('bake_ground.py').read();exec(src_[:src_.index("print('tris'")]+src_[src_.index('def flat('):src_.index("if __name__=='__main__':")])
import cv2
LG=ctypes.CDLL('./libground.so')
PE=512/48*L;OV=2.2*3   # period and overlap in metres
def tile(name,zone_,build,seed):
    n=int(round((PE+OV)/L*48));Z2=np.zeros((N,N),np.uint8)+zone_;G2=np.zeros((N,N,3),np.uint8);LG.paint(Z2.ctypes.data_as(P8),np.zeros((N,N),np.uint8).ctypes.data_as(P8),N,N,ctypes.c_float(X0),ctypes.c_float(X0),ctypes.c_float(PPM),G2.ctypes.data_as(P8))
    with open('/tmp/g2.bin','wb') as f:np.array([N,N],np.int32).tofile(f);np.array([X0,X0,PPM],np.float32).tofile(f);G2.tofile(f)
    Q=Mesh(seed);build(Q,np.random.default_rng(seed));Q.quad((-150,-150,0),(150,-150,0),(150,150,0),(-150,150,0),(150,140,120),GROUND);Q.save('/tmp/f.scn')
    t0=(40/L);A=flat(t0,t0,(PE+OV)/L,'/tmp/f.scn','/tmp/g2.bin',spp=20)
    n=A.shape[0];o=n-512;w=np.linspace(0,1,o,dtype=np.float32);w=w*w*(3-2*w)
    B=A[:512].copy();B[:o]=A[:o]*w[:,None,None]+A[512:512+o]*(1-w[:,None,None]);C=B[:,:512].copy();C[:,:o]=B[:,:o]*w[None,:,None]+B[:,512:512+o]*(1-w[None,:,None])
    # even out broad light and dark so the repeat does not show
    bl=cv2.GaussianBlur(np.tile(C,(3,3,1)),(0,0),70)[512:1024,512:1024];C=C-(bl-bl.mean((0,1)))*.75
    cv2.imwrite('out/ground/m_%s.png'%name,(np.clip(C,0,1)[:,:,::-1]*255+.5).astype(np.uint8));print(name,C.mean((0,1)),flush=True)
a,b=-114,-70   # patch of ground around the tile (metres, tile t0 starts at -110)
def around(r,d):n=int((b-a+4)**2*d);return r.uniform(a-2,b+2,(n,2))
def meadow(Q,r):q=around(r,3.7);life.grass(Q,q,r,h=.30,col=TCOL[r.integers(0,4,len(q))],k=5,sp=.13)
def wheat(Q,r):q=around(r,19);life.grass(Q,q,r,h=.88,col=WCOL[r.integers(0,3,len(q))],k=3,mat=STRAW,sp=.05,w=.032)
def sun(Q,r):
    sx,sy=PE/28,PE/36;g=np.stack(np.meshgrid(np.arange(a-2,b+2,sx),np.arange(a-2,b+2,sy)),-1).reshape(-1,2);life.sunflowers(Q,g+r.normal(0,.09,g.shape),r)
tile('grass',0,meadow,3);tile('wheat',6,wheat,4);tile('sunflower',8,sun,5);tile('plow',7,lambda Q,r:None or Q.box(-200,-200,-9,-199,-199,-8,(9,9,9)),6)
