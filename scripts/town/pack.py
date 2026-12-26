import os;GAME=os.environ.get('GAME',os.path.abspath('../..'))
# Sprites -> sheets for the game (public/assets/town)
import json,glob,os,sys,numpy as np,cv2
from PIL import Image
OUT=GAME+'/public/assets/town/';os.makedirs(OUT+'b',exist_ok=True);S='out/spr/'
props=json.load(open('out/props.json'));LIBN=['%s_%d'%(k,q) for k in ['car%d'%i for i in range(14)]+['tractor','bus'] for q in range(8)]+['tree_%d'%i for i in range(2,7)]+['pine_%d'%i for i in range(1,4)]+['loco','ray']+['vagon_%d'%i for i in range(4)];from importlib import import_module
class Sheet:
    def __init__(s,name,size=2048,mode='RGBA',pad=3):s.n=name;s.size=size;s.mode=mode;s.pad=pad;s.items=[]
    def add(s,key,im):s.items.append((key,im))
    def pack(s):
        s.items.sort(key=lambda t:-t[1].shape[0]);pages=[];where={}
        for key,im in s.items:
            h,w=im.shape[:2];P=s.pad;done=False
            assert w+2*P<=s.size and h+2*P<=s.size,(key,w,h)
            for pi,(shelves,) in enumerate(pages):
                for sh in shelves:
                    if h<=sh[1] and h>sh[1]*.6 and sh[2]+w+P<=s.size:where[key]=(pi,sh[2],sh[0],w,h);sh[2]+=w+P;done=True;break
                if done:break
                y=max([q[0]+q[1]+P for q in shelves]+[P])
                if y+h+P<=s.size:shelves.append([y,h,P+w+P]);where[key]=(pi,P,y,w,h);done=True;break
            if not done:pages.append(([[P,h,P+w+P]],));where[key]=(len(pages)-1,P,P,w,h)
        files=[]
        for pi,(shelves,) in enumerate(pages):
            H=max(q[0]+q[1]+s.pad for q in shelves);H=min(s.size,(H+3)//4*4);A=np.zeros((H,s.size,4) if s.mode=='RGBA' else (H,s.size,3),np.uint8)
            for key,im in s.items:
                p,x,y,w,h=where[key]
                if p==pi:A[y:y+h,x:x+w]=im
            f='%s%d.webp'%(s.n,pi);files.append(f)
            if s.mode=='RGBA':save(A,OUT+f,QA if s.n!='s' else 60)
            else:Image.fromarray(A).save(OUT+f,quality=78,method=5)
        return files,where
QA=86
def bleed(A):
    """carry the edge colour outward so soft edges never pick up black"""
    a=A[...,3];m=(a>0).astype(np.uint8)
    if m.all():return A
    c=A[...,:3].astype(np.float32);w=(a>40).astype(np.float32);k=(9,9);num=cv2.blur(c*w[...,None],k);den=cv2.blur(w,k);f=num/np.maximum(den,1e-4)[...,None];o=A.copy();sel=(a<=40)&(den>0);o[...,:3][sel]=f[sel].astype(np.uint8);return o
def save(A,f,q):Image.fromarray(bleed(A) if q!=60 else A,'RGBA').save(f,quality=q,alpha_quality=92,method=5,exact=True)
def rd(n):a=cv2.imread(S+n,-1);return cv2.cvtColor(a,cv2.COLOR_BGRA2RGBA) if a.ndim==3 and a.shape[2]==4 else a
def down(im,k):
    if k>=1:return im
    a=im.astype(np.float32);
    if im.ndim==3:a[...,:3]*=a[...,3:]/255
    r=cv2.resize(a,(max(1,round(im.shape[1]*k)),max(1,round(im.shape[0]*k))),interpolation=cv2.INTER_AREA)
    if im.ndim==3:r[...,:3]=r[...,:3]/np.maximum(r[...,3:]/255,1e-3)
    return np.clip(r+.5,0,255).astype(np.uint8)
def main():
    [os.remove(f) for f in glob.glob(OUT+'*.webp')+glob.glob(OUT+'b/*')]
    rects=json.load(open('out/rects.json'));near=Sheet('p');far=Sheet('f');sh=Sheet('s',pad=2);gl=Sheet('g',mode='RGB',pad=2);art={};big=0;used={q[0] for q in props['inst']}|{q[0] for q in props['own']}|{q[0] for p in props['parts'].values() for q in p}|{k for k in LIBN}
    for f in sorted(glob.glob(S+'*.json')):
        n=os.path.basename(f)[:-5]
        if n not in used and n not in rects:continue
        m=json.load(open(f));im=rd(n+'.png');b=rects.get(n,{});building=b.get('building');d=dict(o=[round(m['left'],2),round(m['top'],2)]);sc=m['scale']
        if building:
            save(im,OUT+'b/%s.webp'%n,86);big+=os.path.getsize(OUT+'b/%s.webp'%n);d['file']=['b/%s.webp'%n,im.shape[1],im.shape[0],sc];q=down(im,.6/sc);far.add(n,q);d['_far']=q.shape[1]/im.shape[1]*sc
        else:
            k=dict(gwall=.62,iron=.7,tel=.6,hat=.5,asma=.72,camasir=.75,direk=.75,vagon=.75,loco=.8,bus=.85,kopru=.6,cit0=.75,cit1=.75,bicerdover=.8).get(n.split('_')[0],1);q=down(im,k);near.add(n,q);d['_near']=q.shape[1]/im.shape[1]*sc
        if 'r' in b:d['r']=b['r']
        if 'sw' in m:
            s=cv2.imread(S+n+'.s.png',0)
            if s.max()>20:
                ys,xs=np.where(s>6);x0,x1,y0,y1=xs.min(),xs.max()+1,ys.min(),ys.max()+1;k=.5 if building else .75;c=down(s[y0:y1,x0:x1],k);A=np.zeros((*c.shape,4),np.uint8);A[...,3]=c;sh.add(n,A);d['_sh']=(c.shape[1]/(x1-x0),m['sleft']+x0,m['stop']+y0)
        if m.get('glow') and building:
            g=cv2.imread(S+n+'.g.png',0);c=down(g,.5);gl.add(n,np.repeat(c[...,None],3,2));d['_gl']=c.shape[1]/im.shape[1]*sc
        art[n]=d
    pn,wn=near.pack();pf,wf=far.pack();ps,ws=sh.pack();pg,wg=gl.pack()
    for n,d in art.items():
        if '_near' in d:d['near']=[*wn[n],round(d.pop('_near'),5)]
        if '_far' in d:d['far']=[*wf[n],round(d.pop('_far'),5)]
        if '_sh' in d:k,l,t=d.pop('_sh');d['shade']=[*ws[n],round(k,5),round(l,2),round(t,2)]
        if '_gl' in d:d['glow']=[*wg[n],round(d.pop('_gl'),5)]
    json.dump(dict(pages=pn,far=pf,shades=ps,glows=pg,art=art,**props),open(OUT+'town.json','w'),separators=(',',':'),ensure_ascii=False)
    print(len(art),'pictures',len(pn),'near',len(pf),'far',len(ps),'shade',len(pg),'glow','big MB',round(big/1e6,1),'total MB',round(sum(os.path.getsize(os.path.join(r,f)) for r,_,fs in os.walk(OUT) for f in fs)/1e6,1))
if __name__=='__main__':main()
