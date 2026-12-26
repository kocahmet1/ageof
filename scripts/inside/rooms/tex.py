"""Paints the textures of the close-up places. Alpha holds the relief."""
import numpy as np, cv2, math, os, sys, json
from PIL import Image, ImageDraw, ImageFont
N=1024;OUT='out/tex';os.makedirs(OUT,exist_ok=True)
GF='/usr/share/fonts/truetype/google-fonts/'
FT={0:GF+'Poppins-Bold.ttf',1:'/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf',2:'/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf',4:'/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf',5:'/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',6:'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'}
def font(sz,w=0):return ImageFont.truetype(FT[w],int(sz))
def noise(beta=1.6,seed=0,n=N,ax=1.,ay=1.,lo=0,hi=1e9):
    r=np.random.default_rng(seed);f=np.fft.fft2(r.normal(size=(n,n)));y=np.fft.fftfreq(n)[:,None]*n*ay;x=np.fft.fftfreq(n)[None]*n*ax;k=np.hypot(x,y);k[0,0]=1;a=k**(-beta/2*1.);a[(k<lo)|(k>hi)]=0;a[0,0]=0
    z=np.fft.ifft2(f*a).real;return ((z-z.mean())/z.std()).astype(np.float32)
def col(c):return np.array(c,np.float32)
def save(name,rgb,h=None,q=86):
    rgb=np.clip(rgb,0,255).astype(np.uint8);flat=h is None
    Image.fromarray(rgb).save(f'{OUT}/{name}.webp',quality=min(q,80 if q<90 else 90),method=6)
    if not flat:Image.fromarray((np.clip(cv2.resize(h.astype(np.float32),(N//2,N//2),interpolation=cv2.INTER_AREA),0,1)*255).astype(np.uint8)).save(f'{OUT}/{name}.h.webp',quality=55,method=6)
    lin=(rgb.astype(np.float32)/255)**2;json.dump([float(v) for v in lin.mean((0,1))],open(f'{OUT}/{name}.json','w'))
Y,X=np.mgrid[0:N,0:N].astype(np.float32);U,V=X/N,Y/N
def mixc(a,b,t):t=t[...,None];return a*(1-t)+b*t
def grain(seed,ax=26.,wav=.02):
    """wood grain running along y"""
    w=noise(2.6,seed,ax=1,ay=6)*wav;xx=((U+w)%1);big=noise(2.2,seed+1,ax=1.2,ay=16);r=.5+.5*np.sin((xx*ax+big*.9)*2*np.pi)
    fib=noise(.9,seed+2,ax=.35,ay=22);return r,fib,big
def wood():
    r,f,b=grain(3,11);c=mixc(col([206,166,120]),col([170,124,82]),np.clip(r*.55+f*.16+.15,0,1));c*=(1+.045*f+.05*b)[...,None];save('wood',c,.5+.10*f-.06*r)
def boards(name,rows,cols,base,var,seed,gap=.0035,herring=False):
    rng=np.random.default_rng(seed);c=np.zeros((N,N,3),np.float32);h=np.zeros((N,N),np.float32);G=[grain(seed+10*i,9) for i in range(3)]
    bw=N//cols
    for i in range(cols):
        off=int(rng.integers(0,N));L=N//rows
        for j in range(rows):
            x0=i*bw;y0=off+j*L;r,f,b=G[int(rng.integers(3))];sx,sy=rng.integers(0,N,2);ys=(np.arange(y0,y0+L))%N;xs=np.arange(x0,x0+bw);t=np.clip(r*.5+f*.15+.2,0,1)[np.ix_((np.arange(L)+sy)%N,(np.arange(bw)+sx)%N)]
            k=1+rng.normal(0,var);cc=mixc(col(base),col(base)*np.array([.74,.68,.60],np.float32),t)*k;hh=.6+.08*f[np.ix_((np.arange(L)+sy)%N,(np.arange(bw)+sx)%N)]
            g=max(1.5,gap*N);e=np.minimum(np.minimum(np.arange(bw)+.5,bw-.5-np.arange(bw))[None],np.minimum(np.arange(L)+.5,L-.5-np.arange(L))[:,None]);m=np.clip(e/g,0,1);cc=cc*(.42+.58*m)[...,None];hh=hh*(.2+.8*m)
            c[np.ix_(ys,xs)]=cc;h[np.ix_(ys,xs)]=hh
    save(name,c,h)
def tiles(name,k,fn,grout=(150,144,134),gw=.012,var=.03,seed=5,rough=.03):
    rng=np.random.default_rng(seed);u=(U*k)%1;v=(V*k)%1;i=(U*k).astype(int);j=(V*k).astype(int);c=fn(u,v,i,j,rng);t=1+rng.normal(0,var,(k,k))[j,i];n=noise(1.8,seed);n2=noise(.6,seed+1);c=c*(t*(1+rough*n+.015*n2))[...,None]
    e=np.minimum(np.minimum(u,1-u),np.minimum(v,1-v));m=np.clip((e-gw*.5)/(gw*.6),0,1);g=col(grout)*(1+.08*n2)[...,None];save(name,mixc(g,c,m),.25+.5*m+.02*n2)
def karo():
    # cement tiles: a star in a frame, faded by feet
    def f(u,v,i,j,rng):
        x,y=np.abs(u-.5),np.abs(v-.5);c=np.empty((N,N,3),np.float32);c[:]=col([214,200,172]);r=np.hypot(x,y);d=x+y
        def put(m,cc):c[m]=col(cc)
        put(d>.62,[126,44,36]);put((d>.55)&(d<.60),[60,58,56]);a=np.arctan2(v-.5,u-.5);star=.30+.09*np.cos(a*8);put(r<star,[88,104,96]);put(r<star-.045,[214,200,172]);put(r<.16+.04*np.cos(a*4),[126,44,36]);put(r<.06,[222,208,182]);return c
    tiles('karo',4,f,(120,112,102),.010,.05,8,.05)
def mozaik():
    # terrazzo
    def f(u,v,i,j,rng):
        c=np.empty((N,N,3),np.float32);c[:]=col([188,180,164]);im=c.astype(np.uint8).copy();cs=[(232,226,212),(140,120,104),(96,92,90),(206,190,164),(160,150,136),(176,132,112)]
        for q in range(9000):
            x,y=rng.integers(0,N,2);s=int(rng.integers(2,8));a=rng.uniform(0,6.28,5);a.sort();rr=rng.uniform(.5,1.1,5)*s;cv2.fillPoly(im,[np.stack([x+np.cos(a)*rr,y+np.sin(a)*rr],1).astype(np.int32)],cs[int(rng.integers(6))],cv2.LINE_AA)
        return im.astype(np.float32)
    tiles('mozaik',3,f,(120,114,106),.007,.03,9,.02)
def fayans():tiles('fayans',4,lambda u,v,i,j,rng:np.broadcast_to(col([236,234,228]),(N,N,3)).copy(),(178,174,166),.018,.012,11,.008)
def seramik():tiles('seramik',2,lambda u,v,i,j,rng:np.broadcast_to(col([214,204,188]),(N,N,3))*(1+.05*noise(2.2,31)+.02*noise(1.,32))[...,None],(150,142,130),.008,.03,12,.03)
def plaster():
    n=noise(2.0,21);f=noise(.7,22,lo=20);save('siva',col([238,238,238])*(1+.018*n+.012*f)[...,None],.5+.14*f+.05*n)
def paint_old():
    n=noise(2.4,23);f=noise(.7,24,lo=20);s=np.clip(noise(3.0,25)-1.1,0,1)*.45;c=col([236,236,232])*(1+.045*n+.015*f)[...,None];save('eski',c*(1-.18*s)[...,None],.5+.18*f)
def fabric():
    a=np.sin(X*2*np.pi*128/N*1.);b=np.sin(Y*2*np.pi*128/N);w=np.where(((X*128/N).astype(int)+(Y*128/N).astype(int))%2==0,a*a,b*b);n=noise(1.2,26);save('kumas',col([226,226,226])*(.84+.16*w+.03*n)[...,None],.3+.5*w)
def leather():
    n=noise(2.2,27);c=cv2.GaussianBlur(np.random.default_rng(2).random((N,N)).astype(np.float32),(0,0),3.2,borderType=cv2.BORDER_WRAP if False else cv2.BORDER_REFLECT);p=noise(.4,28,lo=60,hi=190);cr=np.clip(np.abs(p),0,1.2)/1.2;save('deri',col([226,226,226])*(.90+.10*cr+.03*n)[...,None],.3+.6*cr)
def gingham(name,a,b,k=8):
    u=(U*k)%1<.5;v=(V*k)%1<.5;w=.5+.5*np.sin(X*2*np.pi*256/N)*np.sin(Y*2*np.pi*256/N);c=np.empty((N,N,3),np.float32);c[:]=col(a);c[u^v]=(col(a)+col(b))/2;c[u&v]=col(b);save(name,c*(.93+.07*w+.02*noise(1.4,29))[...,None],.4+.2*w)
def lace():
    k=6;u=(U*k)%1-.5;v=(V*k)%1-.5;r=np.hypot(u,v);a=np.arctan2(v,u);p=(r<.30+.10*np.cos(a*6))&(r>.10);w=.5+.5*np.sin(X*2*np.pi*170/N)*np.sin(Y*2*np.pi*170/N);c=col([232,230,224])*(.88+.07*w+.10*p)[...,None];save('dantel',c,.4+.3*p)
def wallpaper():
    k=5;c=np.empty((N,N,3),np.float32);c[:]=col([236,230,214]);st=.5+.5*np.sign(np.sin(U*2*np.pi*k*2));c*=(1-.03*st)[...,None];u=(U*k)%1-.5
    for dy in(0,.5):
        i=(U*k).astype(int);v=((V*k+dy+.25*(i%2))%1)-.5;r=np.hypot(u,v);a=np.arctan2(v,u);f=r<.13+.035*np.cos(a*5+dy*9);c[f]=col([206,190,160]);c[r<.04]=col([190,160,120]);l=np.abs(u-.10*np.sin(v*9))<.012;c[l&(np.abs(v)>.13)&(np.abs(v)<.27)]=col([206,196,168])
    save('duvarkagidi',c*(1+.012*noise(1.6,30))[...,None],.5+.05*noise(.6,33))
def carpet():
    H=np.empty((N,N,3),np.float32);R,B,C,G_=col([128,26,30]),col([28,36,72]),col([222,206,168]),col([64,92,72]);H[:]=R;x,y=np.abs(U-.5),np.abs(V-.5);e=np.minimum(.5-x,.5-y)
    k=24.;gu=np.floor(U*k*2)/k/2;gv=np.floor(V*k*2)/k/2;gx,gy=np.abs(gu+.0104-.5),np.abs(gv+.0104-.5)
    d=gx*1.0+gy*.72
    H[d<.40]=B;H[d<.375]=C;H[d<.36]=R*.92;H[d<.22]=C;H[d<.205]=G_;H[d<.12]=C;H[d<.105]=R
    s=(np.sin(gu*2*np.pi*12)*np.sin(gv*2*np.pi*12));H[(s>.72)&(d<.34)&(d>.23)]=C;H[(s<-.72)&(d<.34)&(d>.23)]=B*1.6;H[(s>.6)&(d>.43)]=C*.9;H[(s<-.6)&(d>.43)]=G_
    m=e<.135;H[m]=B;ph=np.where(.5-x<.5-y,V,U);q=(ph*14)%1-.5;ed=(e-.068)/.045;mm=m&(np.abs(ed)+np.abs(q)*1.9<.85);H[mm]=C;H[m&(np.abs(ed)+np.abs(q)*1.9<.5)]=R
    for a,b,cc in((.128,.140,C),(.010,.022,C),(.0,.010,R*.7),(.140,.147,B*.6)):H[(e>=a)&(e<b)]=cc
    kn=.5+.5*np.sin(X*2*np.pi*256/N)*np.sin(Y*2*np.pi*256/N);H*=(.84+.18*kn+.06*noise(2.,35)+.03*noise(.5,36))[...,None];save('hali',H,.3+.35*kn)
def kilim():
    P=[col(c) for c in([150,40,34],[226,206,166],[34,52,84],[196,122,44],[70,92,66],[60,34,30])];H=np.empty((N,N,3),np.float32);k=8;v=V*k;i=v.astype(int);f=v%1;zz=np.abs(((U*10)%1)-.5)*2;zz=np.floor(zz*8)/8;ff=np.floor(f*16)/16
    for n in range(k):
        m=i==n;a,b,c=P[n%6],P[(n*2+1)%6],P[(n+3)%6];H[m]=a;H[m&(ff>.22)&(ff<.78)]=P[1] if n%2 else P[2];H[m&(np.abs(ff-.5)<.28*zz)]=a;H[m&(np.abs(ff-.5)<.28*zz-.12)]=c;H[m&(ff<.07)]=P[5];H[m&(ff>.93)]=P[1]
    w=.5+.5*np.sin(Y*2*np.pi*200/N);H*=(.86+.14*w+.05*noise(1.8,37))[...,None];save('kilim',H,.35+.4*w)
def marble():
    n=noise(2.4,40);m=noise(2.6,41);v=np.exp(-np.abs(np.sin((U*2+V*1+.35*n)*np.pi*2))*9);w=np.exp(-np.abs(np.sin((U-V*2+.45*m)*np.pi*2))*16);save('mermer',col([232,230,226])*(1-.16*v-.10*w+.015*n)[...,None],None)
def metal():
    n=noise(.6,42,ax=.3,ay=40);save('metal',col([206,208,210])*(1+.05*n+.02*noise(2,43))[...,None],.5+.07*n)
def concrete():
    n=noise(2,44);f=noise(.5,45,lo=30);save('beton',col([190,188,182])*(1+.05*n+.05*f)[...,None],.5+.2*f)
def asphalt():
    f=noise(.25,46,lo=60);n=noise(2.2,47);save('asfalt',col([112,113,116])*(1+.11*f+.05*n)[...,None],.5+.25*f)
def grass():
    rng=np.random.default_rng(5);im=np.empty((N,N,3),np.uint8);im[:]=(64,84,34);h=np.zeros((N,N),np.float32)
    for q in range(26000):
        x,y=rng.integers(0,N,2);l=rng.uniform(14,38);a=rng.uniform(0,6.28);g=rng.uniform(.6,1.25);c=(int(92*g),int(124*g),int(48*g));z=q/26000
        for ox in((0,) if 40<x<N-40 else (-N,0,N)):
            for oy in((0,) if 40<y<N-40 else(-N,0,N)):p=(int(x+ox),int(y+oy)),(int(x+ox+math.cos(a)*l),int(y+oy+math.sin(a)*l));cv2.line(im,*p,c,2,cv2.LINE_AA);cv2.line(h,*p,z,2)
    save('cim',im.astype(np.float32)*(1+.08*noise(2.4,48))[...,None],h)
def turf():
    f=noise(.3,49,ax=1.5,ay=.6,lo=30);save('hali_cim',col([60,110,48])*(1+.13*f+.05*noise(2.2,50))[...,None],.5+.25*f)
def paving():
    rng=np.random.default_rng(6);c=np.zeros((N,N,3),np.float32);h=np.zeros((N,N),np.float32);k=8;r=16
    P=[col(q) for q in([176,166,150],[160,150,138],[188,176,158],[170,150,132])]
    bw,bh=N//k,N//r
    for j in range(r):
        for i in range(k+1):
            x0=i*bw-(bw//2 if j%2 else 0);y0=j*bh;p=P[int(rng.integers(4))]*(1+rng.normal(0,.05)) if i<k else c[y0+bh//2,8].copy() if j%2 else P[0]
            if i==k and not j%2:continue
            a,b=max(0,x0),min(N,x0+bw);c[y0:y0+bh,a:b]=p
    u=(U*k+.5*((V*r).astype(int)%2))%1;v=(V*r)%1;e=np.minimum(np.minimum(u,1-u)*bw,np.minimum(v,1-v)*bh);m=np.clip((e-1.5)/5,0,1);n=noise(1.2,51);f=noise(.4,52,lo=40);save('parke_tasi',mixc(col([92,86,76])*(1+.1*f)[...,None],c*(1+.05*n+.05*f)[...,None],m),.2+.6*m+.08*f)
def soil():
    n=noise(1.8,53);f=noise(.5,54,lo=25);save('toprak',col([164,138,104])*(1+.08*n+.09*f)[...,None],.5+.28*f)
def brick():
    k,r=4,12;rng=np.random.default_rng(7);u=(U*k+.5*((V*r).astype(int)%2))%1;v=(V*r)%1;i=(U*k+.5*((V*r).astype(int)%2)).astype(int)%k;j=(V*r).astype(int);t=rng.normal(0,.12,(r,k))[j,i];e=np.minimum(np.minimum(u,1-u)*N/k,np.minimum(v,1-v)*N/r);m=np.clip((e-3)/4,0,1);n=noise(1.4,55);f=noise(.5,56,lo=30);save('tugla',mixc(col([186,176,160])*(1+.05*f)[...,None],col([164,82,58])*(1+t+.06*n+.07*f)[...,None],m),.15+.6*m+.12*f)
def straw():
    k=32;i=(U*k).astype(int);j=(V*k).astype(int);u=(U*k)%1-.5;v=(V*k)%1-.5;o=(i+j)%2==0;w=np.where(o,np.cos(u*np.pi),np.cos(v*np.pi));s=np.where(o,np.sin(v*30),np.sin(u*30));n=noise(1.,57);save('hasir',col([206,172,112])*(.55+.42*w+.05*s+.05*n)[...,None],.1+.8*w)
def bread():
    n=noise(1.9,58);f=noise(.8,59,lo=10);c=mixc(col([222,164,90]),col([150,84,36]),np.clip(.45+.28*n+.1*f,0,1));save('ekmek',c,.5+.2*f+.1*n)
def bark():
    n=noise(1.5,60,ax=2.4,ay=.5);f=noise(.8,61,ax=1.6,ay=.6,lo=8);r=np.clip(.5+.3*n+.2*f,0,1);save('kabuk',mixc(col([92,78,62]),col([166,150,126]),r),r)
def fruit():
    n=noise(1.6,62);f=noise(.5,63,lo=30);save('meyve',col([236,236,236])*(1+.07*n+.05*f)[...,None],.5+.12*f)
if __name__=='__main__':
    wood();boards('parke',3,8,(196,150,100),.09,70);boards('tahta',2,8,(190,152,110),.10,90,.005);karo();mozaik();fayans();seramik();plaster();paint_old();fabric();leather();gingham('kareli',(238,234,226),(190,34,36));lace();wallpaper();carpet();kilim();marble();metal();concrete();asphalt();grass();turf();paving();soil();brick();straw();bread();bark();fruit()
    import atlas2;atlas2.main()
