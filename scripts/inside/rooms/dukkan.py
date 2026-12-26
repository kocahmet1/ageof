from room import *
import sys
RAF=['kutu%d'%i for i in range(16)]
def gondola(m,x,y,r,L,seed,H=1.55,both=True):
    """free-standing shelves, goods on both sides"""
    rng=np.random.default_rng(seed)
    with m.at(x,y,0,r):
        m.box(-L/2,-.02,.10,L/2,.02,H,'beyaz',cell=.5);m.box(-L/2,-.40 if both else -.40,0,L/2,.40 if both else .02,.12,'beyaz',f='XxYyZ',cell=.5);[m.box(a-.015,-.40,0,a+.015,.40 if both else .02,H,'beyaz') for a in(-L/2,L/2)]
        for sd in((0,180) if both else (0,)):
            with m.at(0,0,0,sd):goods(m,L,rng,[(.13,.34),(.52,.30),(.88,.28),(1.20,.26)])
def goods(m,L,rng,rows,y0=-.02):
    for z,h in rows:
        if z>.2:m.box(-L/2,y0-.36,z-.025,L/2,y0,z,'beyaz',f='XxyZz',cell=.6)
        m.box(-L/2,y0-.375,z-.03,L/2,y0-.36,z+.012,'duz',f='yZz',cell=9,col=(214,40,40));x=-L/2+.04
        for q in range(int(L/.42)):m.grid((-L/2+.12+q*.42,y0-.3755,z-.024),(.09,0,0),(0,0,.03),'duz',col=(250,250,236))
        while x<L/2-.12:
            t=rng.random()
            if t<.62:
                n=RAF[int(rng.integers(16))];w=rng.uniform(.11,.16);hh=min(h-.05,w*rng.uniform(1.25,1.5));k=int(rng.integers(2,5))
                for i in range(k):
                    if x+w>L/2-.02:break
                    if rng.random()<.06:x+=w+.01;continue
                    m.packet(n,x+w/2,y0-.27+rng.uniform(-.008,.008),z,w,.10,hh,r=rng.uniform(-3,3));m.packet(n,x+w/2,y0-.15,z,w,.10,hh);x+=w+.008
            else:
                n='teneke%d'%int(rng.integers(12));r_=rng.uniform(.036,.048);hh=min(h-.05,rng.uniform(.10,.13));k=int(rng.integers(3,7))
                for i in range(k):
                    if x+2*r_>L/2-.02:break
                    for lv in range(2 if hh*2<h-.03 else 1):m.tin(n,x+r_,y0-.28,z+lv*hh,r_,hh,turn=float(rng.uniform(0,360)));m.tin(n,x+r_,y0-.17,z+lv*hh,r_,hh,turn=float(rng.uniform(0,360)))
                    x+=2*r_+.006
            x+=.02
def fridge(m,k,u,w=1.2,h=2.0,seed=1,col=(200,30,36)):
    rng=np.random.default_rng(seed)
    with m.onwall(k,u,0,0):
        m.box(-w/2,-.62,0,w/2,-.60,.14,'siyah',f='y');m.box(-w/2,-.62,.0,-w/2+.03,0,h,'beyaz',f='XxyZ');m.box(w/2-.03,-.62,0,w/2,0,h,'beyaz',f='XxyZ');m.box(-w/2,-.62,h-.02,w/2,0,h+.22,'duz',f='XxyZz',col=col);m.box(-w/2,-.02,.12,w/2,0,h,'beyaz',f='y',cell=.4);m.box(-w/2+.03,-.60,.10,w/2-.03,-.02,.14,'beyaz',f='Zy')
        m.grid((-w/2+.1,-.6212,h+.03),(w-.2,0,0),(0,0,.16),'duz',col=(255,255,255));m.box(-w/2+.05,-.56,h-.05,w/2-.05,-.53,h-.03,'isik')
        for z in(.14,.52,.88,1.24,1.58):
            if z>.2:m.box(-w/2+.03,-.55,z-.012,w/2-.03,-.03,z,'metal',f='yZz',cell=.6)
            x=-w/2+.09
            while x<w/2-.08:
                q=int(rng.integers(6));n=int(rng.integers(3,5));C=[((230,130,30),'teneke2'),((120,20,30),'teneke4'),((60,140,80),'teneke3'),((210,226,236),'teneke11'),((240,244,250),'teneke9'),((246,248,250),'teneke6')][q]
                for i in range(n):
                    if x>w/2-.08:break
                    m.bottle(x,-.46,z,.30 if z<1.5 else .24,.034,C[0],C[1],turn=250);m.bottle(x,-.34,z,.30 if z<1.5 else .24,.034,C[0],C[1],turn=250);x+=.078
                x+=.012
        for a in(-1,1):m.grid((-w/2+.03 if a<0 else 0,-.615,.14),(w/2-.03,0,0),(0,0,h-.16),'cam');m.box(a*.03-.012,-.65,.85,a*.03+.012,-.62,1.35,'krom',bev=.004)
def bakkal():
    W,D,H=7.0,5.8,3.0;m=Room(W,D,H,11);r=(170,34,36)
    m.window(1,3.0,6.4,.75,2.4,3,'duz',r,.045);m.door(1,1.35,2.35,2.4,'duz',r)
    m.shell('seramik',[(H,'siva',(238,234,222),.06)],floorcol=(236,232,224),skirt=('duz',(150,140,130)),swap_wall=1)
    gondola(m,2.65,3.0,0,2.3,21)
    for k,u,L,s in((3,2.0,3.3,3),(4,3.35,2.6,7)):
        with m.onwall(k,u,0,0):
            m.box(-L/2,-.40,0,L/2,-.01,.12,'beyaz',f='XxyZ',cell=.5);m.box(-L/2,-.02,.1,L/2,0,2.05,'beyaz',f='y',cell=.5);[m.box(a-.015,-.38,0,a+.015,0,2.05,'beyaz',f='XxyZ') for a in(-L/2,L/2)];goods(m,L,np.random.default_rng(s),[(.13,.34),(.52,.30),(.88,.28),(1.22,.28),(1.56,.28),(1.88,.2)])
    fridge(m,3,4.55,1.3,2.0,5);m.box(5.45,D-.75,0,6.9,D-.05,.86,'beyaz',f='XxyZ',bev=.03,cell=.4) # ice cream chest
    m.box(5.5,D-.70,.868,6.85,D-.10,.885,'cam');m.grid((5.50,D-.752,.25),(1.35,0,0),(0,0,.42),'duz',col=(60,140,210));m.poster(3,6.2,1.75,.62,.42,'yazi0' if False else 'tablo3') if False else None
    # till with bread cabinet and sweets
    cx=4.95;m.box(cx,1.15,0,cx+.55,3.0,.95,'ahsap',f='XxYy',cell=.3,col=(200,164,120));m.box(cx-.03,1.12,.95,cx+.58,3.03,.985,'ceviz',bev=.006,cell=.3)
    with m.at(cx,2.1,0,-90): # sweets on the customers' side
        for z in(.12,.38,.64):
            m.box(-.80,-.20,z,.80,-.0,z+.012,'beyaz',f='XxyZz')
            for i in range(12):m.packet(['kutu8','kutu9','kutu10','kutu11'][(i//3+int(z*9))%4],-.72+i*.13,-.10,z+.012,.11,.14,.14)
    m.box(cx+.12,2.45,.985,cx+.42,2.80,1.08,'siyah',bev=.01);m.grid((cx+.44,2.50,1.09) if False else (cx+.40,2.48,1.10),(0,.30,0),(-.10,0,.20),'isik',col=(170,220,190));m.put('sekerlik',cx+.2,1.35,.985);m.item('gazete_katli',cx+.28,1.72,.985,90);m.lathe([(0,0),(.09,0),(.10,.20),(0,.20)],'cam',16,cx=cx+.18,cy=2.18,cz=.985);[m.ball(cx+.18+.06*math.cos(i*2.4)*(i%3)/2,2.18+.06*math.sin(i*2.4)*(i%3)/2,1.0+.018*(i//4)+.02,.018,'parlak',n=7,k=5,col=[(220,50,60),(250,200,50),(90,170,90),(230,120,180)][i%4]) for i in range(34)]
    with m.onwall(2,3.2,0,0): # behind the till: tea, tobacco-free shelves, bread case
        L=2.6;m.box(-L/2,-.36,.0,L/2,-.01,.85,'ahsap',f='XxyZ',cell=.4,col=(200,164,120));m.box(-L/2,-.02,.85,L/2,0,2.2,'ahsap',f='y',cell=.4,col=(200,164,120));rng=np.random.default_rng(9);goods(m,L,rng,[(1.22,.3),(1.56,.28),(1.88,.26)],-.02)
        m.box(-1.25,-.44,.86,.15,-.03,1.18,'ahsap',f='XxZ',cell=.5);m.grid((-1.24,-.43,.87),(1.38,0,0),(0,0,.30),'cam');[m.put('ekmek',-1.05+(i%4)*.34,-.28+.16*(i//4%2),.87+.085*(i//8),float(rng.uniform(-8,8))) for i in range(16)];m.poster(2,0,0,0,0,'yazi5') if False else None;m.grid((-.95,-.442,1.13),(.60,0,0),(0,0,.12),'resim',uv=uv('yazi5'))
    # crisps on a rack, crates of fruit by the window, sacks
    with m.onwall(1,5.0,0,0):
        for j in range(3):
            for i in range(9):
                a=uv(f'cips{(i//2+j)%4}');x=-.95+i*.22;z=.10+j*.21;m.sheet(lambda u,v:(x+(u-.5)*.17,-.62+.16*j-.035*math.sin(u*3.14)*math.sin(v*3.14)**.6,z+v*.23),6,6,'paket',uv=a)
            m.box(-1.05,-.66+.16*j,.0,.95,-.50+.16*j,.09+j*.21,'metal',f='XxyZ',cell=.6)
    for i,(x,f,c) in enumerate(((.45,'yuvarlak',(214,50,34)),(1.0,'yuvarlak',(240,150,40)),(1.55,'uzun',(90,140,60)),(2.1,'yuvarlak',(236,206,70)))):m.crate(x+.05,.42,.42,.50,.42,.17,f,c,seed=i,tilt=10,rad=.034 if f!='uzun' else .03);m.box(x-.20,.20,0,x+.30,.62,.41,'tahta',f='XxYyZ',cell=.5)
    for i,(x,y,c) in enumerate(((.42,5.2,(214,196,160)),(.45,4.75,(226,214,190)))):m.pillow(x,y,.24,.40,.36,.5,'kumas',e=.55,col=c)
    m.poster(1,.65,1.75,.34,.48,'afis0');m.poster(2,5.05,1.9,.62,.42,'bayrak');m.poster(2,1.2,1.7,.44,.10,'yazi3');m.poster(2,1.2,1.55,.44,.10,'yazi4');m.clock(3,6.2,2.3,.17);m.poster(4,.95,1.7,.32,.45,'afis1');m.poster(4,5.35,1.8,.28,.41,'takvim')
    m.fluo(2.4,2.0,1.2,0,power=1.35);m.fluo(2.4,4.4,1.2,0,power=1.2);m.fluo(5.6,2.6,1.2,90,power=1.2);m.lamp(3.8,2.9,H-.2,(2.6,2.5,2.2),.06,True)
    door={'in':[W-1.85,.5],'out':[W-1.85,-.9],'yaw':1.5708}
    m.stand('kasa',5.92,2.2,180,'counter',table=.99,edge=.36);m.stand('odeme',4.62,2.45,0,'counterfront');m.stand('raf1',2.2,2.2,90,'browse');m.stand('raf2',3.2,3.82,-90,'browse');m.stand('raf3',1.6,4.95,90,'browse');m.stand('dolap',4.55,4.72,90,'browse');m.stand('raf4',.85,3.6,180,'browse');m.stand('meyve',1.3,1.05,-90,'browse',thing=[.5,0,.55]);m.stand('sohbet',4.45,3.4,-20,'talk');m.stand('dondurma',6.1,4.55,80,'browse')
    finish(m,'bakkal','Bakkal',door,cam=(1.75,.52,5.2),day=(1.,.55))
def firin():
    W,D,H=6.8,5.6,3.1;m=Room(W,D,H,12);o=(196,110,40)
    m.window(1,2.6,6.3,.95,2.5,3,'duz',o,.045);m.door(1,1.0,2.0,2.45,'duz',o)
    m.shell('mozaik',[(1.5,'fayans',(246,240,226),.7),(H,'siva',(240,230,208),.06)],floorcol=(236,230,220),skirt=('duz',(120,80,50)),swap_wall=0)
    # the oven: brick front with an iron mouth, fire behind it
    with m.onwall(3,1.75,0,0):
        for a in((-1.45,-.62,0,1.45,.0,.86),(-1.45,-.62,1.36,1.45,.0,H),(-1.45,-.62,.86,-.42,.0,1.36),(.42,-.62,.86,1.45,.0,1.36)):m.box(*a,'tugla',f='XxyZ' if a[5]<H else 'Xxyz',cell=.25)
        m.box(-.42,-.60,.84,.42,.6,.86,'beton',f='Z',cell=.2);m.box(-.42,.35,.86,.42,.36,1.36,'isik',f='y',col=(255,120,30));m.box(-.42,-.62,1.355,.42,.4,1.37,'tugla',f='z');[m.box(s*.42-.001,-.62,.86,s*.42+.001,.4,1.36,'tugla',f='Xx') for s in(-1,1)]
        m.tube([(-.46,-.64,.84),(-.46,-.64,1.25),(-.30,-.64,1.40),(0,-.64,1.44),(.30,-.64,1.40),(.46,-.64,1.25),(.46,-.64,.84)],.022,'siyah',8,smooth=3);m.box(-.55,-.80,.82,.55,-.62,.86,'mermer',bev=.006)
        for i in range(3):m.put('ekmek',-.22+i*.22,-.1,.862,90)
        m.tube([(-1.25,-.68,.05),(-.95,-.66,2.5)],.014,'ahsap',6);m.box(-.99,-.665,2.38,-.81,-.655,2.78,'ahsap')
        m.box(-.35,-.625,1.62,.35,-.62,1.86,'resim',f='y') if False else m.grid((-.36,-.6215,1.62),(.72,0,0),(0,0,.17),'resim',uv=uv('yazi6'))
    # kneading table with dough and flour
    m.box(.35,1.35,.80,1.15,3.35,.84,'mermer',bev=.008,cell=.2);[m.box(a,b,0,a+.06,b+.06,.80,'ahsap') for a in(.40,1.05) for b in(1.42,3.22)];m.box(.45,1.45,.25,1.05,3.25,.28,'ahsap',cell=.4)
    for i in range(8):m.ball(.60+(i%2)*.24,1.7+(i//2)*.26,.84,.085,'kumas',.07,.055,14,5,0,90,col=(246,234,206),gloss=.05)
    m.lathe([(0,0),(.16,0),(.19,.12),(.20,.13),(.17,.11),(0,.10)],'metal',20,cx=.72,cy=3.0,cz=.84);m.lathe([(0,.105),(.17,.115)],'mat',14,cx=.72,cy=3.0,cz=.84,flip=True,col=(252,250,244))
    for i,(x,y) in enumerate(((.45,.5),(.9,.42),(.62,.85))):m.pillow(x,y,.27,.42,.34,.54,'kumas',e=.5,col=(240,234,220),n=18)
    m.pillow(.66,.6,.66,.44,.36,.26,'kumas',e=.5,col=(236,228,210))
    # counter with bread, glass front
    cx,cy=3.15,2.35;m.box(cx,cy,0,W-.02-.95,cy+.60,.90,'ahsap',f='XxYy',cell=.3,col=(206,164,116));m.box(cx-.03,cy-.03,.90,W-.95,cy+.63,.94,'mermer',bev=.008,cell=.3);m.grid((cx+.03,cy-.012,.20),(1.7,0,0),(0,0,.40),'resim',uv=uv('yazi5'),col=(250,240,225))
    rng=np.random.default_rng(4)
    for j in range(2):
        for i in range(7):m.put('simit',cx+.22+i*.155,cy+.18+j*.2,.945,i*20);m.put('simit',cx+.24+i*.155,cy+.19+j*.2,.975,i*20+9) if (i+j)%3 else None
    m.box(cx+1.45,cy+.05,.945,cx+2.55,cy+.55,.955,'ahsap')
    for i in range(10):m.pillow(cx+1.56+(i%5)*.21,cy+.17+(i//5)*.23,.985,.17,.15,.07,'ekmek',e=.5,n=14)
    # tall racks of loaves on the right and back
    for k,u,L in((3,5.0,3.0),(2,3.9,2.3)):
        with m.onwall(k,u,0,0):
            [m.box(a-.02,-.46,0,a+.02,-.02,2.05,'ahsap',cell=.8) for a in(-L/2,0,L/2)]
            for z in(.30,.68,1.06,1.44,1.82):
                m.box(-L/2,-.46,z-.02,L/2,-.02,z,'ahsap',cell=.6)
                for i in range(int(L/.16)):
                    if rng.random()<.87:m.put('ekmek',-L/2+.11+i*.158,-.23,z,90+float(rng.uniform(-4,4)),1.,col=[(255,255,255),(236,220,200),(255,236,210)][int(rng.integers(3))])
                    if rng.random()<.5 and z<1.8:m.put('ekmek',-L/2+.18+i*.158,-.23,z+.09,90+float(rng.uniform(-6,6)))
    m.box(W-.95,.35,0,W-.10,1.3,.80,'ahsap',f='XxYyZ',bev=.01,cell=.4,col=(206,164,116));m.box(W-1.5,cy+.1,.94,W-1.12,cy+.45,1.03,'siyah',bev=.01);m.grid((W-1.16,cy+.40,1.04),(-.30,0,0),(0,-.08,.2),'isik',col=(170,220,190))
    for i in range(6):m.put('ekmek_dilim' if i%2 else 'pasta',W-.75+(i%2)*.4,.55+(i//2)*.26,.80,i*50)
    m.clock(3,3.9,2.5,.17);m.frame(2,1.4,2.05,.8,.58,'tablo1');m.poster(4,3.9,2.1,.62,.42,'bayrak');m.poster(4,1.2,2.0,.28,.41,'takvim');m.poster(2,2.2,1.9,.44,.10,'yazi3')
    m.fluo(4.7,3.4,1.2,0,power=1.3);m.fluo(2.2,2.6,1.2,90,power=1.1);m.lamp(1.75,D+.10,1.15,(2.2,1.1,.4),.10);m.lamp(4.2,1.7,H-.2,(3.2,2.8,2.2),.06,True)
    door={'in':[W-1.5,.5],'out':[W-1.5,-.9],'yaw':1.5708}
    m.stand('kasa',4.6,3.38,-90,'counter',table=.94,edge=.40);m.stand('usta',1.55,2.4,180,'wipe',table=.84,edge=.36);m.stand('firinci',1.75,4.35,90,'oven');m.stand('siparis',4.3,1.92,90,'counterfront');m.stand('sira1',3.7,1.5,75,'queue');m.stand('sira2',3.4,.95,60,'queue');m.stand('raf1',5.0,4.3,90,'shelf');m.stand('raf2',5.55,1.75,20,'browse',thing=[.5,-.2,.95]);m.stand('sohbet',2.6,1.3,30,'talk')
    finish(m,'firin','Ekmek Fırını',door,cam=(1.72,.48,5.2),day=(1.,.5))
def tezgah(m,x,y,r,w,rows,seed,steps=3,awn=None,z0=.42,m_='tahta',signs=True):
    """a sloping stall of crates; shoppers stand on its -y side"""
    rng=np.random.default_rng(seed)
    with m.at(x,y,0,r):
        n=int(round(w/.52));cw=w/n
        for j in range(steps):
            yy=-.42+j*.42;z=z0+j*.17;m.box(-w/2,yy-.20,0,w/2,yy+.21,z,m_,f='yZ' if j<steps-1 else 'yZY',cell=.5);[m.box(a*w/2-.004,yy-.20,0,a*w/2+.004,yy+.21,z,m_,f='Xx',cell=.5) for a in(-1,1)]
            for i in range(n):
                f,c,rad=rows[(i//1+j*2+int(rng.integers(2)))%len(rows)];m.crate(-w/2+cw*(i+.5),yy,z,cw*.96,.40,.15,f,c,seed=seed*50+i+j*9,tilt=9,rad=rad)
                if signs and rng.random()<.6:
                    with m.at(-w/2+cw*(i+.5),yy+.12,z+.20,rng.uniform(-8,8)):m.box(-.002,-.002,0,.002,.002,.16,'ahsap');m.box(-.07,-.004,.13,.07,.004,.22,'mat',col=[(250,236,120),(250,250,244),(250,150,120)][i%3]);[m.box(-.045+q*.03,-.0052,.155,-.028+q*.03,-.004,.20,'mat',f='y',col=(170,20,24)) for q in range(int(rng.integers(2,4)))]
M_=[('yuvarlak',(214,44,30),.036),('yuvarlak',(236,140,36),.040),('uzun',(84,136,54),.032),('yuvarlak',(240,206,60),.036),('basik',(96,52,96),.045),('yuvarlak',(120,170,66),.036),('yaprak',(80,136,54),.045),('uzun',(226,110,40),.028),('basik',(196,160,104),.040),('yuvarlak',(170,30,40),.026)]
def manav():
    W,D,H=6.4,5.4,3.0;m=Room(W,D,H,13);g_=(28,110,66)
    m.window(1,2.6,5.9,.5,2.5,3,'duz',g_,.045);m.door(1,1.0,2.05,2.45,'duz',g_)
    m.shell('beton',[(1.3,'fayans',(240,246,238),.7),(H,'siva',(236,240,226),.06)],floorcol=(226,222,214),skirt=('duz',(90,110,90)))
    tezgah(m,2.3,D-.66,0,4.2,M_,3);tezgah(m,.66,2.5,90,2.6,M_[3:]+M_[:3],5)
    tezgah(m,3.1,2.35,0,1.6,[M_[1],M_[8],M_[3],M_[0]],8,steps=1,z0=.55)
    # water melons on straw, strings of peppers and garlic, scales on the counter
    for i in range(7):
        a=i*.9;m.ball(4.95+.24*(i%3),D-.42-.25*(i//3),.17+(.22 if i>5 else 0),.17,'meyve',n=18,k=11,col=(44,96,44),gloss=.6)
    m.box(4.55,1.6,0,5.05,2.9,.92,'ahsap',f='XxYy',cell=.3);m.box(4.52,1.57,.92,5.08,2.93,.955,'ceviz',bev=.006,cell=.3)
    with m.at(4.8,2.5,.955):m.box(-.16,-.16,0,.16,.16,.08,'metal',bev=.01);m.lathe([(0,.10),(.13,.10),(.17,.125),(.165,.125),(0,.108)],'krom',24);m.box(.12,-.14,.08,.16,.14,.34,'beyaz',bev=.006);m.grid((.1195,.12,.20),(0,-.24,0),(0,0,.10),'isik',col=(120,220,140))
    m.put('sepet',4.8,1.9,.955,30);m.item('gazete_katli',4.78,2.15,.955,80) if False else None
    for i in range(8):
        x=.4+i*.55
        with m.on(solid=False),m.onwall(3,x,-.12,0):
            m.tube([(0,0,2.45),(0,0,1.75)],.004,'ahsap',4)
            for q in range(9):a=q*2.4;c=(190,30,26) if i%2 else (240,234,220);z=2.42-q*.075;(m.tube([(0,0,z),(.045*math.cos(a),.045*math.sin(a),z-.02),(.05*math.cos(a),.05*math.sin(a),z-.10)],[.012,.016,.004],'meyve',6,col=c,gloss=.6) if i%2 else m.ball(.03*math.cos(a),.03*math.sin(a),z-.03,.030,'meyve',n=9,k=6,col=c))
    m.box(W-.55,3.5,0,W-.05,D-.1,.75,'tahta',f='xyZ',cell=.5);[m.crate(W-.30,3.8+i*.52,.75,.42,.48,.16,*M_[(i*3+6)%10][:2],seed=70+i,rad=M_[(i*3+6)%10][2]) for i in range(3)]
    m.poster(2,3.4,1.9,.62,.42,'bayrak');m.clock(2,2.2,2.2,.17);m.poster(2,4.6,1.7,.28,.41,'takvim');m.poster(4,4.6,1.8,.34,.48,'afis0');m.poster(2,1.0,1.8,.44,.10,'yazi3')
    m.fluo(2.0,2.9,1.2,0,power=1.4);m.fluo(4.6,2.2,1.2,90,power=1.1);m.lamp(3.2,2.4,H-.2,(3.2,2.9,2.4),.06,True)
    door={'in':[W-1.55,.5],'out':[W-1.55,-.9],'yaw':1.5708}
    m.stand('kasa',5.5,2.3,180,'counter',table=.955,edge=.38);m.stand('odeme',4.22,2.75,0,'counterfront');m.stand('meyve1',1.8,3.62,90,'browse',thing=[.5,0,.62]);m.stand('meyve2',3.4,3.62,90,'browse',thing=[.5,0,.62]);m.stand('sebze1',1.72,2.0,180,'browse',thing=[.5,0,.62]);m.stand('sebze2',3.1,1.55,90,'browse',thing=[.5,0,.7]);m.stand('sohbet',4.3,3.5,-120,'talk')
    finish(m,'manav','Manav',door,cam=(1.75,.52,5.0),day=(1.,.5))
if __name__=='__main__':
    for n in sys.argv[1:] or('bakkal','firin','manav'):globals()[n]()
