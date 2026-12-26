import sys,time,os
from town import *
from bake import *
T0=time.time();n=0
jobs=[(k,l) for k,l in LIBS.items() if l.fn]
bl=[o for o in OBJ if o.mesh]
def go(name,mesh,ax,ay,sc,spp,sh=True):
    global n
    if os.path.exists(f'out/spr/{name}.json') and '--force' not in sys.argv:return
    t=time.time()
    try:mt,_=bake(mesh,name,ax,ay,scale=sc,spp=spp,shadow=sh)
    except Exception as e:print('FAILED',name,e,flush=True);return
    n+=1;print(name,mt['w'],mt['h'],round(time.time()-t,1),round(time.time()-T0),flush=True)
for o in sorted(bl,key=lambda o:o.kind!='building'):
    ax,ay=(o.rect[0]+o.rect[2])/2,(o.rect[1]+o.rect[3])/2;w=(o.rect[2]-o.rect[0]+o.rect[3]-o.rect[1])*R2*PX
    go(o.name,o.mesh,ax,ay,1.7 if w>700 else 2.,28 if o.kind=='building' else 40,o.kind!='wire')
for k,l in jobs:
    M=Mesh(3);l.fn(M)
    if M.P:go(k,M,0,0,1.7 if k[:3] in('car','bus','tra') else 2.,40)
print('done',n,round(time.time()-T0))
