# The basketball court beside the school gets its colours: painted onto the flat ground, so that it matches the court seen from close by.
import cv2,numpy as np
X0=-150.0;P=48/2.2;B=1632;cx,cy,W,D=-9.0,-53.75,11.0,6.75
im={(i,1):cv2.imread(f'out/ground/g_{i}_1.png') for i in(1,2)}
A=np.hstack([im[1,1],im[2,1]]);S=8;ox=B
g=lambda x,y:(int(round(((x-X0)*P-ox)*S)),int(round(((y-X0)*P-B)*S)))
def mask(f,k=3):
    m=np.zeros(A.shape[:2],np.uint8);f(m);return cv2.GaussianBlur(m,(0,0),.7).astype(np.float32)[...,None]/255.
rect=lambda x0,y0,x1,y1:lambda m:cv2.rectangle(m,g(x0,y0),g(x1,y1),255,-1,cv2.LINE_AA,3)
F=A.astype(np.float32);base=np.array([188.,196.,200.])
def tint(m,rgb,k=.92):
    global F;c=np.array(rgb[::-1],np.float32);F=F*(1-m*k)+F/base*c*m*k
court=mask(rect(cx-W,cy-D,cx+W,cy+D))
def keys(m):
    for s in(-1,1):cv2.fillPoly(m,[np.array([g(cx+s*W,cy-2.4),g(cx+s*(W-5.8),cy-1.8),g(cx+s*(W-5.8),cy+1.8),g(cx+s*W,cy+2.4)],np.int32)],255,cv2.LINE_AA,3)
k=mask(keys);tint(court*(1-k),(190,104,80));tint(k,(82,134,122))
def lines(m):
    t=3;L=lambda *p:cv2.polylines(m,[np.array([g(cx+x,cy+y) for x,y in p],np.int32)],False,255,t,cv2.LINE_AA,3)
    L((-W,-D),(W,-D),(W,D),(-W,D),(-W,-D));L((0,-D),(0,D));arc=lambda x,y,r,a,b:L(*[(x+r*np.cos(q),y+r*np.sin(q)) for q in np.linspace(np.radians(a),np.radians(b),64)]);arc(0,0,1.8,0,360)
    for s in(-1,1):
        L((s*W,-2.4),(s*(W-5.8),-1.8),(s*(W-5.8),1.8),(s*W,2.4));a=(90,270) if s>0 else(-90,90);arc(s*(W-1.2),0,6.2,*a);arc(s*(W-5.8),0,1.8,*a);L((s*W,6.2),(s*(W-1.2),6.2));L((s*W,-6.2),(s*(W-1.2),-6.2))
F=F*(1-mask(lines)*.86)+np.array([232,238,240],np.float32)*mask(lines)*.86
R=np.clip(F+.5,0,255).astype(np.uint8)
from PIL import Image
for q,i in enumerate((1,2)):
    t=R[:,q*B:(q+1)*B];Image.fromarray(t[...,::-1]).save(f'/home/claude/game/public/assets/town/ground/g_{i}_1.webp',quality=74,method=5)
y=int((cy-9-X0)*P-B);x=int((cx-14-X0)*P-ox);cv2.imwrite('/tmp/court.png',R[y:y+420,x:x+620])
