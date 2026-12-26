from room import *
def build():
    W,D,H=9.6,7.2,3.3;m=Room(W,D,H,5);k=(34,36,40)
    m.window(1,.5,3.5,.35,2.75,2,'duz',k,.05,trans=2.2);m.window(1,5.0,9.1,.35,2.75,3,'duz',k,.05,trans=2.2);m.door(1,3.72,4.78,2.5,'duz',k)
    m.shell('parke',[(H,'siva',(232,226,214),.06)],ceilcol=(228,224,216),floorcol=(206,196,186),skirt=('duz',(60,56,52)),swap_wall=1)
    with m.onwall(3):m.face((0,-.003,0),(5.4,0,0),(0,0,H),'tugla',.3) # brick on part of the back wall
    with m.onwall(2):m.face((3.2,-.003,0),(4.0,0,0),(0,0,H),'siva',.3,col=(66,96,92),gloss=.1)
    # counter with the cakes
    cx,cy=5.75,4.95
    m.box(cx,cy,0,W-.95,cy+.62,.98,'tahta',f='Xxy',cell=.3,col=(214,190,160));m.box(cx-.03,cy-.04,.98,W-.92,cy+.66,1.025,'mermer',bev=.008,cell=.3);m.box(cx+.02,cy-.012,.02,W-.97,cy,.10,'siyah')
    vx=cx+.12
    for z in(1.03,1.22,1.40):m.box(vx,cy+.05,z,vx+1.35,cy+.50,z+.012,'beyaz' if z<1.1 else 'cam',cell=9)
    for a in((vx,cy+.03,vx+1.35,cy+.035),(vx,cy+.03,vx+.006,cy+.52),(vx+1.344,cy+.03,vx+1.35,cy+.52)):m.box(a[0],a[1],1.03,a[2],a[3],1.60,'cam',f='XxYy',cell=9)
    m.box(vx-.01,cy+.02,1.59,vx+1.36,cy+.53,1.61,'krom',bev=.003);m.box(vx+.05,cy+.45,1.575,vx+1.3,cy+.47,1.588,'isik')
    def cake(x,y,z,c1,c2,topc,r=.13):
        m.lathe([(0,0),(r*1.18,0),(r*1.2,.006),(0,.006)],'porselen',24,cx=x,cy=y,cz=z)
        for i in range(4):m.lathe([(0,.008+i*.022),(r,.008+i*.022),(r,.030+i*.022),(0,.030+i*.022)],'mat',26,cx=x,cy=y,cz=z,a0=30,a1=330,col=c1 if i%2 else c2)
        for i in range(9):a=.7+i*.6;m.ball(x+r*.74*math.cos(a),y+r*.74*math.sin(a),z+.106,.014,'parlak',n=8,k=5,col=topc)
    cake(vx+.22,cy+.27,1.042,(250,240,220),(110,62,36),(200,30,40));cake(vx+.62,cy+.27,1.042,(120,70,44),(90,48,28),(250,246,236));cake(vx+1.03,cy+.27,1.042,(250,232,190),(246,222,170),(240,180,60))
    for i in range(7):m.put('pasta',vx+.14+i*.175,cy+.27,1.232,i*40+90)
    for i in range(6):m.put('simit',vx+.16+i*.2,cy+.24,1.412);m.put('tost',vx+.2+i*.0,cy+.24,1.412) if False else None
    # till, coffee machine, grinder, cups
    m.box(W-1.55,cy+.12,1.025,W-1.18,cy+.42,1.06,'siyah',bev=.006)
    with m.at(W-1.36,cy+.36,1.06,0,rx=-20):m.box(-.17,-.012,0,.17,.012,.24,'siyah',bev=.004);m.grid((.155,.0125,.015),(-.31,0,0),(0,0,.21),'isik',col=(170,200,220))
    with m.onwall(3,cx,0,0):
        L=W-cx;m.box(0,-.58,0,L-.02,-.01,.90,'tahta',f='Xxy',cell=.3,col=(120,96,76));m.box(-.02,-.61,.90,L,0,.94,'mermer',bev=.006,cell=.3);m.box(0,-.013,.94,L-.01,0,2.05,'fayans',f='y',cell=.3,col=(232,238,234))
        with m.at(1.15,-.32,.94):
            m.box(-.42,-.24,.03,.42,.24,.14,'krom',bev=.02);m.box(-.40,.02,.14,.40,.23,.50,'krom',bev=.02);m.box(-.44,-.22,.40,.44,.24,.54,'metal',bev=.03,col=(200,60,50));[m.box(a-.02,b-.02,0,a+.02,b+.02,.03,'siyah') for a in(-.36,.36) for b in(-.18,.18)];m.grid((-.38,-.10,.142),(.76,0,0),(0,.12,0),'siyah')
            for a in(-.22,.10):m.lathe([(0,0),(.035,0),(.038,.05),(0,.05)],'krom',14,cx=a,cy=-.10,cz=.33);m.tube([(a,-.12,.33),(a,-.27,.315)],[.011,.014],'siyah',8);m.put('kahve_fincan',a,-.10,.145)
            m.tube([(.36,-.16,.40),(.37,-.20,.30),(.35,-.18,.17)],.007,'krom',6,smooth=2);[m.put('kupa',-.30+i*.10,.06+.1*(i%2),.545,i*50) for i in range(7)]
        with m.at(2.0,-.26,.94):m.box(-.09,-.13,0,.09,.13,.30,'siyah',bev=.02);m.lathe([(.05,.30),(.10,.46),(.10,.50)],'cam',16);m.lathe([(0,.31),(.045,.31),(.085,.42),(0,.42)],'mat',14,col=(70,42,26))
        for z in(1.42,1.80):m.box(.15,-.25,z-.03,3.5,-.012,z,'ahsap',bev=.005,cell=.6)
        for i in range(16):m.put('kupa',.30+i*.2,-.13,1.42,i*70,1,col=[(255,255,255),(230,170,120),(150,200,190)][i%3]) if i%5 else None
        for i in range(8):m.lathe([(0,0),(.055,0),(.055,.16),(.050,.17),(0,.17)],'parlak',16,cx=.35+i*.22,cy=-.13,cz=1.80,col=[(60,40,30),(150,110,70),(90,120,80),(180,80,50)][i%4],gloss=.6);m.lathe([(0,.17),(.045,.17),(.045,.195),(0,.195)],'ahsap',14,cx=.35+i*.22,cy=-.13,cz=1.80)
        m.box(2.65,-.45,.945,3.2,-.10,.96,'krom',bev=.004);m.tube([(2.9,-.06,.94),(2.9,-.06,1.2),(2.9,-.14,1.24),(2.9,-.22,1.18)],.011,'krom',8,smooth=3)
    m.frame(3,7.75,2.52,1.25,1.02,'karatahta','duz',k,.03)
    # tables
    for x,y,r in((1.35,1.45,0),(3.0,3.0,35),(7.45,1.5,0),(7.2,3.35,40)):m.table(x,y,.72,.72,.75,'tahta',kind='kafe',round_=True,leg='ayak',seats=((0,180) if r==0 else (0,120,240)),chair='sandalye_kafe',sh=.468,gap=.26,r=r+(90 if x<2 else 0),col=(226,206,178))
    m.table(5.15,2.0,.70,.70,.75,'tahta',kind='kafe',leg='ayak',seats=(90,270),chair='sandalye_kafe',sh=.468,gap=.26,col=(226,206,178)) if False else None
    # window bar with stools looking out
    # sofa corner with a low table, rug, books
    m.sofa(.62,4.7,0,2.5,.88,(92,112,108),2,3,cush=((214,150,70),(230,220,200),(150,70,50)));m.sofa(2.35,6.32,-90,1.9,.86,(196,170,140),0,2,cush=((92,112,108),(170,84,60)))
    with m.on(solid=False):m.face((.75,3.55,.004),(2.7,0,0),(0,2.4,0),'kilim',.3,uv=(0,0,1.3,1.),) if False else m.grid((1.0,3.65,.006),(2.3,0,0),(0,2.05,0),'kilim',8,8,uv=(0,0,1.,1.))
    i=len(m.tables);m.box(1.62,4.25,.36,2.62,4.95,.40,'ceviz',bev=.010,cell=.2);[m.tube([(a,b,0),(a*.98+.04,b*.99+.05,.36)],[.014,.02],'siyah',6) for a in(1.70,2.54) for b in(4.32,4.88)];m.tables.append(dict(p=[2.12,4.60,.402],w=1.,d=.7,r=0,kind='sehpa',seats=[s['id'] for s in m.seats if s['style']=='sofa'],round=False))
    m.item('kitap',2.38,4.42,.404,30);m.item('cicek_vazo',2.12,4.62,.402,0,1.)
    with m.onwall(4,5.75,0,0): # shelves of books by the sofa
        for a in(0,1.3):m.box(a,-.30,0,a+.03,-.01,2.1,'ceviz',bev=.004)
        for z in(.05,.48,.90,1.30,1.70,2.08):m.box(.03,-.30,z,1.3,-.01,z+.025,'ceviz',cell=.5)
        for j,z in enumerate((.075,.505,.925,1.325,1.725)):m.books(.06,.06+[1.1,.7,1.15,.62,.9][j],-.24,z,.26,.18,j);m.plant(0,0) if False else None
        m.put('cicek_vazo',1.05,-.15,1.325)
    m.plant(9.15,.55,1.7,0,(230,224,210),7);m.plant(.42,3.05,1.35,1,(66,96,92),8);m.plant(9.1,4.3,1.2,0,(190,120,80),9)
    for u,z,w,h,p in((1.4,2.0,.62,.45,'tablo5'),(2.35,2.15,.44,.32,'tablo3'),(2.35,1.72,.44,.32,'tablo2')):m.frame(4,u,z,w,h,p,'duz',(30,30,32),.018)
    m.frame(3,1.3,2.05,.9,.65,'tablo5','duz',(30,30,32),.02);m.frame(3,2.5,2.1,.56,.40,'tablo0','duz',(30,30,32),.018);m.clock(2,5.2,2.3,.20);m.poster(2,2.2,1.6,.36,.51,'afis1');m.frame(2,4.4,1.8,.72,.52,'tablo3','duz',(30,30,32),.02)
    for x,y,mn in((1.35,1.45,0),(3.0,3.0,1),(7.45,1.5,0),(7.2,3.35,0)):pendant(m,x,y,1.95,(40,44,48),mn,.17,power=(2.3,2.0,1.55) if not mn else (3.4,2.95,2.3))
    for x in(6.2,7.4,8.4):pendant(m,x,5.2,2.1,(200,120,60),0,.13,power=(1.5,1.2,.8))
    pendant(m,1.6,5.0,2.35,(236,226,206),0,.24,'kumas',(2.4,1.9,1.2))
    door={'in':[W-4.25,.45],'out':[W-4.25,-.9],'yaw':1.5708}
    m.stand('kasa',W-1.36,5.95,-90,'counter',table=1.03,edge=.34);m.stand('barista',cx+1.15,6.0,90,'cook',table=.94,edge=.30);m.stand('siparis',W-1.5,4.45,90,'counterfront');m.stand('vitrin',cx+.75,4.42,90,'browse');m.stand('kitaplik',1.38,5.62,125,'browse');m.stand('cam',5.05,.75,-90,'window');m.stand('sohbet',5.2,3.9,-100,'talk')
    finish(m,'kafe','Kafe',door,cam=(1.75,.40,6.6),suncol=(3.0,2.7,2.2),day=(1.,.30))
    return m
if __name__=='__main__':build()
