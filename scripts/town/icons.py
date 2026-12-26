# HUD pictures of the town's buildings, taken from the same renders as the town itself.
import json,re,sys
from PIL import Image
OUT=sys.argv[1];P=json.load(open('out/props.json'))['parts']
src=open('../../src/town/plan.ts').read() if len(sys.argv)<3 else open(sys.argv[2]).read()
CAT={k:json.loads(v) for k,v in re.findall(r"^  (\w+): (\[\"[^\n]*\]),$",src[src.index('PLAN_CATALOG'):],re.M)}
NAME={'town_center':'belediye','stone_wall':'beton_duvar','gate':'nizamiye_kapisi'}
def pieces(n):
    if n=='duvar':return [(a,i,0,1) for i in range(-2,3) for a in ('dvr_nx','dvr_px')]
    if n=='kapi':return [('kapi_x0',0,0,1)]
    return P.get(n) or [(n,0,0,1)]
for typ,names in CAT.items():
    L=[]
    for n,x,y,s in sorted(pieces(names[0]),key=lambda q:q[1]+q[2]):
        m=json.load(open(f'out/spr/{n}.json'));L.append((Image.open(f'out/spr/{n}.png').convert('RGBA'),(x-y)*48+m['left']*s,(x+y)*24+m['top']*s,m['scale']/s))
    x0,y0=min(q[1] for q in L),min(q[2] for q in L);x1,y1=max(q[1]+q[0].width/q[3] for q in L),max(q[2]+q[0].height/q[3] for q in L);k=max(q[3] for q in L)
    I=Image.new('RGBA',(round((x1-x0)*k)+1,round((y1-y0)*k)+1))
    for im,x,y,s in L:
        if s!=k:im=im.resize((round(im.width*k/s),round(im.height*k/s)),Image.LANCZOS)
        I.alpha_composite(im,(round((x-x0)*k),round((y-y0)*k)))
    I=I.crop(I.getchannel('A').point(lambda v:255*(v>20)).getbbox());f=min(1,560/max(I.size));I=I.resize((round(I.width*f),round(I.height*f)),Image.LANCZOS)
    I.save(f'{OUT}/turkiye_{NAME.get(typ,typ)}.webp',quality=88,method=6);print(typ,I.size)
