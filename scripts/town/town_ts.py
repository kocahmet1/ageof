import os;GAME=os.environ.get('GAME',os.path.abspath('../..'))
# Game data for the town: src/town/plan.ts (rules) and public/assets/town/props.json (scenery)
from town import *
import json,os
GATE=2
T=lambda v:(v+150.)/L;S=136
ZT={0:'g',1:'d',2:'a',3:'p',4:'k',5:'m',6:'w',7:'l',8:'s',9:'r',10:'c',11:'t',12:'~',13:'c',14:'d',15:'l',16:'w'}
# terrain: the commonest zone in each tile
code=[]
for j in range(S):
    row=''
    for i in range(S):
        x=X0+(i+np.array([.1,.3,.5,.7,.9]))*L;y=X0+(j+np.array([.1,.3,.5,.7,.9]))*L;q=Z[np.clip(((y-X0)*PPM).astype(int),0,N-1)][:,np.clip(((x-X0)*PPM).astype(int),0,N-1)].ravel()
        v,c=np.unique([ZT[int(k)] for k in q],return_counts=True);t=str(v[np.argmax(c)]);sol=SOLID[int(j*L*OP):int((j+1)*L*OP),int(i*L*OP):int((i+1)*L*OP)].any();row+=t.upper() if t in 'gd' and set(v)<={'g','d'} and not sol else t
    code.append(row)
from collections import Counter
OPEN={'pazar_yeri','cay_bahcesi'}
PARTS={'konak':[(-17,-33.6,17,-22.6),(-6.2,-22.6,6.2,-17.2)],'okul':[(-21,-76.6,13,-65.6),(-7.4,-65.6,-.6,-63.4)]}
skins={};town=[];used={}
def fit(a,b,n):return int(round((a+b)/2-n/2))
for o in OBJ:
    if o.kind!='building':continue
    x0,y0,x1,y1=o.rect;P=PARTS.get(o.name)
    if P:x0,y0,x1,y1=min(p[0] for p in P),min(p[1] for p in P),max(p[2] for p in P),max(p[3] for p in P)
    ax,ay=(o.rect[0]+o.rect[2])/2,(o.rect[1]+o.rect[3])/2
    if getattr(o,'cat',0):w,h=round((x1-x0)/L),round((y1-y0)/L)
    else:w,h=max(1,round((x1-x0)/L)),max(1,round((y1-y0)/L))
    s=dict(type=o.typ,w=int(w),h=int(h))
    if P:s['parts']=[[round((v-(ax if k%2==0 else ay))/L,3) for k,v in enumerate(p)] for p in P];s['at']=[round(((x0+x1)/2-ax)/L,3),round(((y0+y1)/2-ay)/L,3)]
    if o.typ in OPEN:s['open']=True
    skins[o.name]=s
    if getattr(o,'cat',0):continue
    tx,ty=fit(T(x0),T(x1),w),fit(T(y0),T(y1),h)
    # keep plots apart: slide or trim by one tile when two would touch the same ground
    def hit(tx,ty,w,h):return [k for i in range(tx,tx+w) for j in range(ty,ty+h) for k in [used.get((i,j))] if k]
    if hit(tx,ty,w,h) and o.typ not in OPEN:
        c=[(abs(dx)+abs(dy)+2*(w-ww)+2*(h-hh),tx+dx,ty+dy,ww,hh) for dx in(-1,0,1) for dy in(-1,0,1) for ww in(w,w-1) for hh in(h,h-1) if not hit(tx+dx,ty+dy,ww,hh)]
        if not c:print('NO ROOM',o.name,hit(tx,ty,w,h));continue
        _,tx,ty,ww,hh=min(c);print('moved',o.name,(w,h),'->',(ww,hh));s.update(w=ww,h=hh);w,h=ww,hh
    for i in range(tx,tx+w):
        for j in range(ty,ty+h):used[(i,j)]=o.name
    town.append([o.name,tx,ty,round(T(ax)-(tx+w/2),3),round(T(ay)-(ty+h/2),3)])
# ground closed by garden walls and heavy street furniture
W_=set()
for o in OBJ:
    if o.kind=='wall':
        (a,b)=[np.array(p) for p in o.seg];D=np.linalg.norm(b-a)
        for t in np.linspace(0,1,max(2,int(D/.4))):
            p=a+(b-a)*t
            if o.gate and math.hypot(p[0]-o.gp[0],p[1]-o.gp[1])<1.5:continue
            W_.add((int(T(p[0])),int(T(p[1])),False))
        if o.gate:W_.add((int(T(o.gp[0])),int(T(o.gp[1])),True))
    elif getattr(o,'block',0):
        x0,y0,x1,y1=o.rect
        for i in range(int(round(T(x0))),max(int(round(T(x0)))+1,int(round(T(x1))))):
            for j in range(int(round(T(y0))),max(int(round(T(y0)))+1,int(round(T(y1))))):W_.add((i,j,False))
gate={(i,j) for i,j,g in W_ if g};walls=sorted({(i,j) for i,j,g in W_ if not g}-set(used))
# a gate piece is open ground
walls=[w for w in walls if w not in gate and code[w[1]][w[0]] not in 'a']
print('walls',len(walls),'gates',len(gate));print(Counter(''.join(code)))
CAT={}
def c_(typ,*n):CAT[typ]=list(n)
by=lambda t,w,h:[k for k,s in skins.items() if s['type']==t and (s['w'],s['h'])==(w,h) and 'parts' not in s]
for t in('mustakil_ev','konak_ev','apartman_eski','apartman_carsi','apartman_orta'):print(t,Counter((s['w'],s['h']) for s in skins.values() if s['type']==t))
skins['duvar']=dict(type='stone_wall',w=1,h=1);skins['kapi']=dict(type='gate',w=GATE,h=GATE)
json.dump(dict(skins=skins),open('out/skins.json','w'))
if __name__=='__main__':
    # what the menu builds
    for t in('mustakil_ev','konak_ev','apartman_eski','apartman_carsi','apartman_orta'):
        (w,h),_=Counter((s['w'],s['h']) for s in skins.values() if s['type']==t).most_common(1)[0];c_(t,*by(t,w,h)[:6])
    c_('town_center','belediye');c_('hukumet_konagi','konak');c_('meydan_havuzu','fiskiye');c_('saat_kulesi','saat');c_('mahalle_camii','cami');c_('ilkokul','okul');c_('su_deposu','sudeposu');c_('tmo_silo','silo');c_('tren_istasyonu','tren_istasyonu_110');c_('esnaf_dukkani','esnaf_dukkani_71');c_('sanayi_atolyesi','sanayi_atolyesi_99');c_('insaat_binasi','insaat_binasi_6')
    c_('apartman_modern','rezidans');c_('is_merkezi','ishani');c_('avm','avm');c_('karakol','karakol');c_('nobet_kulesi','nobetkulesi');c_('pazar_yeri','kucukpazar');c_('cay_bahcesi','caybahcesi');c_('stone_wall','duvar');c_('gate','kapi')
    # groves, ore and grazing in the open corners of the plan
    r=R_(77);nodes=[];tak=set(used)|set(walls)
    def ok(i,j):return 2<=i<S-2 and 2<=j<S-2 and (i,j) not in tak and code[j][i] in 'gG' and OCC[int(j*L*OP):int((j+1)*L*OP),int(i*L*OP):int((i+1)*L*OP)].mean()<20
    def grove(x,y,n,rad,typ):
        k=0
        for _ in range(4000):
            if k>=n:break
            a,d=r.uniform(0,6.283),rad*math.sqrt(r.random());i,j=int(T(x+math.cos(a)*d)),int(T(y+math.sin(a)*d))
            if ok(i,j):tak.add((i,j));nodes.append([typ if isinstance(typ,str) else str(r.choice(typ)),i,j]);k+=1
        print(typ,x,y,k)
    TR=['tree_oak','tree_oak','tree_pine']
    grove(-125,-115,46,24,TR);grove(118,-112,46,24,TR);grove(-128,112,40,20,TR);grove(128,122,34,18,TR);grove(-110,72,22,12,TR);grove(110,-82,14,10,TR)
    grove(-108,-76,9,5,'gold_mine');grove(-122,-64,8,5,'stone_mine');grove(112,-64,7,5,'gold_mine');grove(-122,58,6,4,'stone_mine');grove(-68,92,8,4,'berry_bush')
    pal=lambda q:json.dumps(q,ensure_ascii=False,separators=(',',':'))
    os.makedirs(GAME+'/src/town',exist_ok=True)
    with open(GAME+'/src/town/plan.ts','w') as f:
        f.write('// Generated by scripts/town/town_ts.py. The starting town of Türkiye, one tile = 2.2 m.\n')
        f.write('/* eslint-disable */\nexport const PLAN_SIZE = %d;\n'%S)
        f.write('/** One letter per tile, row by row. */\nexport const PLAN_TERRAIN: readonly string[] = [\n'+''.join("  '%s',\n"%c for c in code)+'];\n')
        f.write('/** [model, tileX, tileY, how far the model stands from the middle of its plot] */\nexport const PLAN_BUILDINGS: ReadonlyArray<readonly [string, number, number, number, number]> = [\n'+''.join('  %s,\n'%pal(t) for t in town)+'];\n')
        f.write('/** Tiles closed by garden walls and fences. */\nexport const PLAN_WALLS: ReadonlyArray<readonly [number, number]> = %s;\n'%pal(walls))
        f.write('export const PLAN_NODES: ReadonlyArray<readonly [string, number, number]> = %s;\n'%pal(nodes))
        f.write('export const PLAN_SKINS = {\n'+''.join('  %s: %s,\n'%(json.dumps(k),pal(v)) for k,v in skins.items())+'} as const;\n')
        f.write('export const PLAN_CATALOG = {\n'+''.join('  %s: %s,\n'%(k,pal(v)) for k,v in CAT.items())+'} as const;\n')
    # scenery
    pr=[]
    for q in INST:
        pr.append([q.key,round(T(q.x),3),round(T(q.y),3),round(q.s,3)]+([dict(of=q.of)] if hasattr(q,'of') else [dict(front=q.front)] if hasattr(q,'front') else []))
    un=[]
    for o in OBJ:
        if o.kind=='building':continue
        x0,y0,x1,y1=o.rect;un.append([o.name,round(T((x0+x1)/2),3),round(T((y0+y1)/2),3),round((x1-x0)/L/2,3),round((y1-y0)/L/2,3),1 if o.kind=='wire' else 2 if getattr(o,'flat',0) else 0])
    comp={o.name:[[q.key,round((q.x-(o.rect[0]+o.rect[2])/2)/L,3),round((q.y-(o.rect[1]+o.rect[3])/2)/L,3),round(q.s,3)] for q in o.parts] for o in OBJ if getattr(o,'parts',None)}
    json.dump(dict(inst=pr,own=un,parts=comp,stream=[[round(T(a),3),round(T(b),3)] for a,b in STREAM]),open('out/props.json','w'),separators=(',',':'),ensure_ascii=False)
    rc={}
    for o in OBJ:
        ax,ay=(o.rect[0]+o.rect[2])/2,(o.rect[1]+o.rect[3])/2;P=PARTS.get(o.name,[o.rect]);rc[o.name]=dict(building=int(o.kind=='building'),r=[[round((p[0]-ax)/L,3),round((p[1]-ay)/L,3),round((p[2]-ax)/L,3),round((p[3]-ay)/L,3)] for p in P])
    for k in LIBS:
        if k[:4]=='dvr_' and k!='dvr_post':q=.25 if k[4]=='p' else -.25;rc[k]=dict(r=[[min(0,2*q),-.08,max(0,2*q),.08] if k[5]=='x' else [-.08,min(0,2*q),.08,max(0,2*q)]])
        if k[:5]=='kapi_':rc[k]=dict(r=[[-1.05,-.1,1.05,.1] if k[5]=='x' else [-.1,-1.05,.1,1.05]])
        if k[:5]=='loco' or k[:5]=='vagon':rc[k]=dict(r=[[-2.95,-.62,2.95,.62]])
    json.dump(rc,open('out/rects.json','w'))
    print(len(pr),len(un),len(town))
