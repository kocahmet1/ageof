import sys,struct,numpy as np,cv2
def load(fn):
    with open(fn,'rb') as f:w,h=struct.unpack('ii',f.read(8));return np.frombuffer(f.read(),np.float32).reshape(h,w,3)
def grade(a,exp=.60,sat=1.0,desat=.10,vig=.10,sharp=.35,warm=1.0):
    x=np.clip(a,0,None).astype(np.float32)*exp;L=x@np.array([.2126,.7152,.0722],np.float32);x=x*(1-desat)+L[...,None]*desat
    x*=np.array([1.015*warm,1.0,.985/warm],np.float32)
    x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14);x=np.clip(x,0,1);x=np.where(x<=.0031308,x*12.92,1.055*np.power(np.maximum(x,1e-6),1/2.4)-.055).astype(np.float32)
    L=(x@np.array([.299,.587,.114],np.float32))[...,None];x=L+(x-L)*sat
    # split tone: warm lights, slightly cool darks
    x+=np.array([.012,.004,-.012],np.float32)*np.clip(L*1.3-.35,0,1)+np.array([-.006,-.001,.010],np.float32)*np.clip(.45-L,0,.45)*2
    h,w=x.shape[:2]
    if vig:
        yy,xx=np.mgrid[0:h,0:w].astype(np.float32);r=((xx/w-.5)/.5)**2*.75+((yy/h-.5)/.5)**2*.75;x*=(1-vig*np.clip(r-.35,0,None)**1.2)[...,None]
    if sharp:b=cv2.GaussianBlur(x,(0,0),max(.7,w/3840*1.1));x=x+(x-b)*sharp
    return (np.clip(x,0,1)[:,:,::-1]*255+.5).astype(np.uint8)
if __name__=='__main__':
    A=sum(load(f) for f in sys.argv[2:])/len(sys.argv[2:]);cv2.imwrite(sys.argv[1],grade(A),[cv2.IMWRITE_JPEG_QUALITY,93] if sys.argv[1].endswith('jpg') else [])
