from room import *
import sys
def kitchen(m,k,u0,u1,fr=None,stove=None,sink=None,col=(236,232,222),top='mermer',upper=True,uz=1.45,uh=.7,win=None,tile=(238,240,236),seed=1,handle='krom'):
    """counter along a wall; fr = fridge at u, stove and sink at u"""
    with m.onwall(k,0,0,0):
        m.box(u0,-.60,.10,u1,-.01,.86,'beyaz',f='XxyZ',cell=.4,col=col);m.box(u0+.02,-.55,0,u1-.02,-.05,.10,'siyah',f='yXx');m.box(u0-.01,-.63,.86,u1+.01,0,.90,top,bev=.006,cell=.3);n=max(1,int(round((u1-u0)/.55)));w=(u1-u0)/n
        for i in range(n):
            a=u0+i*w
            if stove is not None and a-.01<stove<a+w:
                m.box(a+.01,-.625,.12,a+w-.01,-.60,.84,'metal',bev=.005);m.box(a+.05,-.632,.22,a+w-.05,-.625,.62,'siyah',bev=.004);m.tube([(a+.06,-.65,.68),(a+w-.06,-.65,.68)],.009,'krom',6);[m.cyl((a+.10+q*(w-.2)/3,-.625,.775),(a+.10+q*(w-.2)/3,-.65,.775),.017,'siyah',n=10) for q in range(4)]
                m.box(a+.02,-.58,.90,a+w-.02,-.06,.912,'siyah',bev=.003);[m.lathe([(.05,0),(.085,0),(.085,.008),(.05,.008)],'metal',16,cx=a+w*(.28+.44*p),cy=-.44+.26*q,cz=.913,col=(90,90,94)) for p in(0,1) for q in(0,1)];st=a+w/2;continue
            m.box(a+.006,-.622,.12,a+w-.006,-.60,.68,'beyaz',f='XxyZz',bev=.006,cell=9,col=col);m.box(a+.006,-.622,.695,a+w-.006,-.60,.85,'beyaz',f='XxyZz',bev=.006,cell=9,col=col);m.tube([(a+w/2-.06,-.645,.775),(a+w/2+.06,-.645,.775)],.006,handle,6);m.tube([(a+w-.05,-.645,.52),(a+w-.05,-.645,.64)],.006,handle,6)
        if sink is not None:m.box(sink-.26,-.52,.895,sink+.26,-.12,.905,'krom',bev=.003);m.box(sink-.22,-.48,.78,sink+.22,-.16,.9055,'metal',f='Z',col=(110,114,118));m.tube([(sink,-.07,.90),(sink,-.07,1.16),(sink,-.14,1.20),(sink,-.22,1.13)],.011,'krom',8,smooth=3)
        m.box(u0,-.012,.90,u1,0,uz,'fayans',f='y',cell=.3,col=tile)
        if upper:
            for i in range(n):
                a=u0+i*w
                if win and a+w>win[0]-.02 and a<win[1]+.02:continue
                if stove is not None and a-.01<stove<a+w:m.box(a+.03,-.42,uz+.12,a+w-.03,0,uz+.22,'metal',bev=.01);m.box(a+w/2-.12,-.30,uz+.2,a+w/2+.12,0,uz+uh,'metal');continue
                m.box(a,-.33,uz,a+w,-.005,uz+uh,'beyaz',f='XxyzZ',cell=.5,col=col);m.box(a+.006,-.345,uz+.01,a+w-.006,-.33,uz+uh-.01,'beyaz',f='XxyZz',bev=.005,cell=9,col=col);m.tube([(a+w-.045,-.365,uz+.06),(a+w-.045,-.365,uz+.18)],.006,handle,6)
        if fr is not None:
            m.box(fr-.31,-.66,.03,fr+.31,-.02,1.78,'beyaz',f='XxZ',bev=.012,cell=.4);m.box(fr-.31,-.69,.03,fr+.31,-.655,.62,'beyaz',bev=.012,cell=.4);m.box(fr-.31,-.69,.635,fr+.31,-.655,1.78,'beyaz',bev=.012,cell=.4);[m.box(fr-.28,-.72,z,fr-.26,-.69,z+.3,'krom',bev=.004) for z in(.30,.80)]
            m.grid((fr+.02,-.6912,1.15),(.20,0,0),(0,0,.15),'resim',uv=uv('tablo4'));m.grid((fr-.15,-.6912,1.36),(.12,0,0),(0,0,.17),'resim',uv=uv('afis2'))
def dresser(m,k,u,w=1.5,seed=1,wood='ceviz'):
    """vitrin: glass-fronted cupboard with the good china"""
    with m.onwall(k,u,0,0):
        m.box(-w/2,-.42,.06,w/2,-.01,.86,wood,f='XxyZ',cell=.4);m.box(-w/2,-.02,.86,w/2,-.01,1.98,wood,f='y',cell=.4);[m.box(a-.016,-.34,.86,a+.016,-.01,1.98,wood,cell=.6) for a in(-w/2+.016,0,w/2-.016)];m.box(-w/2-.02,-.37,1.98,w/2+.02,-.0,2.03,wood,bev=.01,cell=.6)
        for i in range(3):a=-w/2+w/3*i;m.box(a+.012,-.436,.10,a+w/3-.012,-.42,.82,wood,f='XxyZz',bev=.008);m.tube([(a+w/3-.05,-.455,.45),(a+w/3-.05,-.455,.55)],.006,'krom',6)
        rng=np.random.default_rng(seed)
        for z in(.875,1.24,1.60):
            if z>1:m.box(-w/2+.03,-.32,z-.012,w/2-.03,-.02,z,'cam',cell=9)
            for q in range(int(w/.17)):
                x=-w/2+.12+q*.17
                if abs(x)<.05:continue
                t=int(rng.integers(4))
                if t==0:
                    with m.at(x,-.10,z+.095,0,rx=-74):m.lathe([(0,0),(.05,0),(.088,.012),(.084,.014),(0,.006)],'porselen',18,col=[(250,248,242),(214,226,240),(244,220,214)][q%3])
                elif t==1:m.put('kahve_fincan',x,-.15,z,q*50)
                elif t==2:m.lathe([(0,0),(.022,0),(.005,.01),(.005,.07),(.03,.10),(.034,.15)],'cam',12,cx=x,cy=-.15,cz=z)
                else:m.lathe([(0,0),(.03,0),(.045,.05),(.02,.11),(.026,.14),(0,.13)],'parlak',14,cx=x,cy=-.15,cz=z,col=[(40,70,130),(150,40,40),(60,120,110)][q%3])
        for s in(-1,1):m.grid((-w/2+.03 if s<0 else .016,-.338,.88),(w/2-.046,0,0),(0,0,1.08),'cam')
def tvunit(m,k,u,w=1.9,z=.98,tw=1.2,wood='ceviz',col=None):
    with m.onwall(k,u,0,0):
        kw=dict(col=col) if col else {};m.box(-w/2,-.44,.12,w/2,-.02,.50,wood,f='XxyZ',bev=.008,cell=.4,**kw);[m.box(a-.02,-.40,0,a+.02,-.06,.12,'siyah') for a in(-w/2+.12,w/2-.12)];[m.box(-w/2+w/3*i+.012,-.452,.15,-w/2+w/3*(i+1)-.012,-.44,.47,wood,f='XxyZz',bev=.005,**kw) for i in range(3)]
        m.box(-.25,-.30,.50,.25,-.12,.515,'siyah',bev=.004);m.box(-.04,-.20,.51,.04,-.16,.62,'siyah')
    h=tw*.5625;m.tv(k,u,.60+h/2,tw,0,0,arm=False) if False else None
    with m.onwall(k,u,-.20,.60+h/2):m.box(-tw/2,-.025,-h/2,tw/2,.025,h/2,'siyah',bev=.006);m.grid((-tw/2+.012,-.0262,-h/2+.016),(tw-.024,0,0),(0,0,h-.032),'ekran',uv=(0,0,1,1));p=m.p((0,-.03,0));m.tvp=[round(float(v),2) for v in p]
    with m.onwall(k,u,0,0):m.put('cicek_vazo',-w/2+.18,-.22,.50);m.put('sekerlik',w/2-.2,-.2,.50);m.box(w/2-.62,-.30,.50,w/2-.38,-.10,.55,'siyah',bev=.004)
def bed(m,x,y,r,L=1.95,w=.95,col=(90,130,170),wood='ahsap',id='yatak',high=.44):
    with m.at(x,y,0,r): # head at -x
        m.box(-L/2-.04,-w/2,0,-L/2,w/2,.86,wood,bev=.012,cell=.4);m.box(L/2,-w/2,0,L/2+.04,w/2,.52,wood,bev=.012,cell=.4);[m.box(-L/2,s*(w/2-.015)-.015,.18,L/2,s*(w/2-.015)+.015,.34,wood,cell=.5) for s in(-1,1)];m.pillow(0,0,.36,L-.02,w-.03,.18,'kumas',e=.16,n=22,col=(246,244,238))
        with m.on(swap=2):m.sheet(lambda u,v:(-L/2+.50+(L-.50)*u,(v-.5)*(w+.20)*1.,.468+.02*math.sin(u*9)*math.sin(v*7)-max(0,abs(v-.5)-.42)*2.6),18,18,'kumas',uv=(0,0,4,3),col=col)
        m.pillow(-L/2+.24,0,.50,.36,.60,.13,'kumas',e=.5,n=18,col=(250,248,240))
    q=math.radians(r);m.seat(x-.05*math.cos(q),y-.05*math.sin(q),r,high,style='bed',id=id)
def desk(m,x,y,r,w=1.0,d=.55,wood='acik',chair=True):
    with m.at(x,y,0,r):
        m.box(-w/2,-d/2,.71,w/2,d/2,.74,wood,bev=.005,cell=.2);[m.box(a-.015,-d/2+.02,0,a+.015,d/2-.02,.71,wood) for a in(-w/2+.03,w/2-.03)];m.box(-w/2+.05,d/2-.04,.35,w/2-.05,d/2-.02,.71,wood,f='Yy')
        m.tube([(w/2-.14,.16,.74),(w/2-.14,.18,1.02),(w/2-.24,.10,1.14)],.008,'siyah',6,smooth=3);m.lathe([(.07,0),(.03,.08),(0,.09)],'duz',14,cx=w/2-.26,cy=.08,cz=1.08,both=True,col=(220,70,60));m.books(-w/2+.08,-w/2+.40,.10,.74,.22,.14,int(x*7))
    q=math.radians(r);i=len(m.tables);sx,sy=x+math.sin(q)*(d/2+.27),y-math.cos(q)*(d/2+.27);m.seat(sx,sy,r+90,.44,table=i,edge=.27,chair='sandalye_kafe' if chair else None);m.tables.append(dict(p=[round(x-math.sin(q)*(-.05),3),round(y+math.cos(q)*(-.05),3),.742],w=w,d=d,r=r,kind='ders',seats=[m.seats[-1]['id']],round=False))
def apartman(v=0):
    W,D,H=10.2,7.4,2.85;m=Room(W,D,H,31+v);door=(196,170,136) if v==0 else (240,238,232)
    m.window(3,2.0,4.4,.92,2.32,3,'beyaz',None,.05);m.window(3,7.35,8.75,1.12,2.25,2,'beyaz',None,.05);m.window(1,1.0,3.4,.92,2.32,3,'beyaz',None,.05);m.door(1,5.0,5.95,2.1,'ahsap',door,glass=False,real=False)
    m.shell('parke',[(H,'siva' if v==0 else 'kagit',(234,226,208),.05)],floorcol=(204,190,176) if v==0 else (170,146,130),skirt=('duz',(240,236,228)),swap_wall=1)
    # sitting corner
    tvunit(m,4,5.35,1.9,tw=1.25,wood='ceviz' if v==0 else 'beyaz');m.sofa(3.15,D-.52,-90,2.35,.88,(196,188,176),2,3,cush=((214,150,70),(90,120,130),(170,70,60)));m.sofa(5.35,5.25,180,1.95,.88,(196,188,176),2,2,cush=((90,120,130),(214,150,70)))
    with m.on(solid=False):m.grid((1.35,3.95,.006),(2.95,0,0),(0,2.25,0),'hali' if v==0 else 'kilim',10,8,uv=(0,0,1,1))
    i=len(m.tables);m.box(2.55,4.75,.38,3.65,5.35,.42,'ceviz' if v==0 else 'acik',bev=.01,cell=.2);[m.box(a-.025,b-.025,0,a+.025,b+.025,.38,'ceviz' if v==0 else 'acik',bev=.004) for a in(2.62,3.58) for b in(4.82,5.28)];m.box(2.65,4.85,.16,3.55,5.25,.18,'ceviz' if v==0 else 'acik');m.tables.append(dict(p=[3.1,5.05,.422],w=1.1,d=.6,r=0,kind='sehpa',seats=[s['id'] for s in m.seats],round=False));m.item('cicek_vazo',3.45,5.15,.422);m.item('kumanda',2.8,4.95,.422,30)
    m.curtain(3,1.75,2.25,.05,2.5,col=(176,120,96),folds=5,swap=3);m.curtain(3,4.15,4.65,.05,2.5,col=(176,120,96),folds=5,swap=3);m.tulle(3,2.2,4.2,.05,2.5);m.rod(3,1.65,4.75,2.52);m.radiator(3,2.4,4.0,.12,.62)
    # kitchen in the back right corner, open to the room
    kc=(232,226,214) if v==0 else (150,170,160);kitchen(m,3,6.75,W-.62,None,8.0 if False else 7.2,8.05,kc,win=(7.35,8.75));kitchen(m,2,.62,2.55,3.0,None,None,kc,seed=3);m.box(W-.62,D-.62,.86,W,D,.90,'mermer',f='Z',cell=.3);m.box(W-.62,D-.62,0,W-.61,D,.86,'beyaz',f='x',col=kc) if False else None
    with m.onwall(3):m.put('caydanlik',6.99,-.18,.922,200);m.put('tencere',7.25,-.44,.922,10);m.put('kupa',8.6,-.2,.90,30);m.lathe([(0,0),(.09,0),(.13,.09),(.125,.09),(0,.03)],'porselen',18,cx=9.05,cy=-.3,cz=.90);[m.put('elma',9.05+.05*math.cos(q*2.1),-.3+.05*math.sin(q*2.1),.935) for q in range(3)]
    with m.onwall(2):m.put('ekmek',1.2,-.3,.90,20);m.box(1.7,-.42,.90,2.2,-.10,1.18,'siyah',bev=.012);m.grid((1.74,-.4215,.94),(.34,0,0),(0,0,.20),'parlak',col=(40,50,60),gloss=.95)
    m.table(7.85,3.55,1.35,.82,.75,'ceviz' if v==0 else 'acik',kind='yemek',seats=((90,-.32),(90,.32),(270,-.32),(270,.32),0),chair='sandalye_yemek',sh=.47,gap=.25,cloth='dantel' if v==0 else None,cloth_col=(250,246,236));m.item('tuzluk',7.85,3.6,.757);m.item('sepet',7.45,3.55,.757,20,.6) if v else m.item('cicek_vazo',7.6,3.55,.757)
    # children's corner behind a low shelf
    bed(m,.60,1.35,90,1.9,.92,(96,140,190) if v==0 else (220,130,150));desk(m,2.55,.42,180);m.at
    with m.at(1.75,3.05,0):
        m.box(-.95,-.16,0,.95,.16,.03,'acik');m.box(-.95,-.16,.98,.95,.16,1.02,'acik',bev=.005);m.box(-.95,.14,0,.95,.16,1.0,'acik',f='yY',cell=.4);[m.box(a-.015,-.16,0,a+.015,.16,1.0,'acik') for a in(-.95,-.32,.32,.95)];m.box(-.95,-.16,.49,.95,.14,.515,'acik')
        m.books(-.90,-.45,-.10,.03,.24,.2,3);m.books(-.28,.10,-.10,.515,.24,.2,4);m.put('bebek',.62,-.05,.03);m.put('kamyon',.62,-.04,.515,-100,1.2);m.put('top_futbol',-.62,-.02,.62);m.put('kupler',-.55,.0,1.02);m.put('araba',.5,0,1.02,30)
    with m.onwall(4,1.4,0,0):[m.grid((-.55+q*.42,-.004,1.35+.1*(q%2)),(.36,0,0),(0,0,.26),'resim',uv=uv(['tablo4','tablo2','tablo4'][q])) for q in range(3)]
    m.curtain(1,.75,1.2,.05,2.5,col=(176,120,96),folds=5,swap=3);m.curtain(1,3.2,3.65,.05,2.5,col=(176,120,96),folds=5,swap=3);m.rod(1,.65,3.75,2.52)
    # walls: pictures, clock, shoes and coats by the door
    m.frame(4,3.55,1.75,.62,.45,'tablo3');m.frame(3,5.45,1.85,.80,.58,'tablo%d'%(0 if v==0 else 5),'ceviz' if v==0 else 'siyah');m.clock(3,6.35,2.1,.16);m.poster(2,3.75,1.7,.28,.41,'takvim');m.frame(2,5.4,1.75,.72,.52,'tablo1' if v==0 else 'tablo2')
    dresser(m,2,5.35,1.5,4 if v==0 else 8,'ceviz' if v==0 else 'acik')
    with m.onwall(1,4.35,0,0):
        m.box(-.42,-.34,0,.42,-.01,.92,'ceviz' if v==0 else 'acik',f='XxyZ',bev=.006,cell=.4);m.box(-.40,-.352,.05,-.005,-.34,.88,'ceviz' if v==0 else 'acik',bev=.005);m.box(.005,-.352,.05,.40,-.34,.88,'ceviz' if v==0 else 'acik',bev=.005);m.put('anahtar',-.2,-.18,.92,40);m.put('sepet',.18,-.18,.92,0,.6)
        m.box(-.42,-.03,1.62,.42,0,1.70,'ceviz' if v==0 else 'acik');[m.tube([(-.32+q*.21,-.03,1.66),(-.32+q*.21,-.09,1.65),(-.32+q*.21,-.10,1.69)],.007,'krom',6) for q in range(4)]
        for q,c in((0,(60,64,80)),(2,(150,60,50))):
            with m.on(solid=False):m.sheet(lambda u,v:(-.32+q*.21+math.cos(u*6.283)*(.04+.10*min(1,(1-v)*5+.15)),-.10+math.sin(u*6.283)*.05,1.66-.62*(1-v)),16,8,'kumas',uv=(0,0,3,4),col=c)
    for i,(x,c) in enumerate(((3.55,(40,30,26)),(3.75,(230,230,230)))):[m.pillow(W-x-.5+s*.06,.22,.05,.09,.24,.09,'parlak',e=.6,n=12,col=c) for s in(-1,1)]
    m.plant(6.05,D-.38,1.45,0,(230,224,210) if v else (150,90,60),13);m.plant(.36,D-.36,1.1,1,(90,120,130),14);m.item('araba',1.75,4.35,.006,50);m.item('kupler',2.25,4.2,.006,0)
    pendant(m,3.05,5.0,2.05,(236,226,206),True,.26,'kumas',(3.4,2.9,2.2));pendant(m,7.85,3.55,1.85,(200,120,60) if v==0 else (60,64,70),False,.20,'koni',(2.0,1.65,1.2));m.lamp(2.3,.55,1.1,(.55,.42,.28),.04);m.lamp(8.0,D-.5,2.2,(1.2,1.1,.9),.06)
    m.stand('ocak',7.10,6.45,90,'cook',table=.92,edge=.32);m.stand('evye',8.05,6.45,90,'wash',table=.90,edge=.34);m.stand('tezgah',9.25,6.0,0,'prep',table=.90,edge=.32);m.stand('cam',4.75,6.3,75,'window') if False else m.stand('cam',2.35,.95,-90,'window') if False else None
    m.stand('kapi',4.75,.55,90,'door');m.stand('hali1',2.2,4.6,150,'floor');m.stand('hali2',3.35,4.25,170,'floor');m.stand('hali3',2.05,5.75,175,'tvfloor');m.stand('vitrin',9.25,2.35,0,'dust');m.stand('salon',5.6,3.3,140,'talk');m.stand('utu',6.2,1.55,40,'talk')
    finish(m,'ev_apt'+'ab'[v],'Ev',{'in':[W-5.48,.45],'out':[W-5.48,.12],'yaw':1.5708},sun=(.34,.70,.50),suncol=(2.9,2.6,2.1),portal=(3.6,3.7,3.9),cam=(1.75,.52,6.2),pano='mahalle',panoYaw=0,day=(2.1,.25))
def konak(v=0):
    W,D,H=9.2,6.8,2.9;m=Room(W,D,H,41+v);wood='ceviz' if v==0 else 'ahsap'
    for a in(1.0,2.35,3.7):m.window(3,a,a+.95,.85,2.25,2,'beyaz' if v==0 else 'duz',None if v==0 else (90,130,110),.05,trans=1.75)
    m.window(4,2.4,3.5,.85,2.25,2,'beyaz' if v==0 else 'duz',None if v==0 else (90,130,110),.05,trans=1.75);m.window(3,7.2,8.2,1.1,2.1,2,'beyaz' if v==0 else 'duz',None if v==0 else (90,130,110),.05);m.window(1,5.2,6.3,.9,2.2,2,'beyaz',None,.05);m.door(1,2.4,3.35,2.05,wood,None,glass=False,real=False)
    m.shell('tahta',[(H,'eski',(236,226,200) if v==0 else (204,222,214),.05)],ceil='tahta',ceilcol=(200,170,140),floorcol=(206,180,160),skirt=(wood,None),swap_wall=1)
    for y in(1.2,2.7,4.2,5.7):
        with m.on(solid=False,wall=5):m.box(0,y-.06,H-.12,W,y+.06,H,wood,f='Yyz',bev=.008,cell=.7)
    # sedir: the long low divan under the windows and round the corner
    with m.on(swap=2):
        m.box(.02,D-.80,0,5.1,D-.02,.30,'kilim',f='XyZ',cell=.4);m.pillow(2.56,D-.42,.38,5.05,.74,.16,'kumas',e=.10,n=40,k=8,col=(160,52,46));m.box(.02,2.0,0,.80,D-.80,.30,'kilim',f='Xy',cell=.4);m.pillow(.42,3.98,.38,.74,3.9,.16,'kumas',e=.10,n=40,k=8,col=(160,52,46))
    for i in range(6):
        with m.at(.62+i*.80,D-.14,.64,-90,ry=-16):m.pillow(0,0,0,.15,.70,.42,'kilim' if i%2 else 'kumas',e=.35,n=18,col=(255,255,255) if i%2 else (220,190,120))
    for i in range(4):
        with m.at(.14,2.45+i*.80,.64,0,ry=-16):m.pillow(0,0,0,.15,.70,.42,'kumas' if i%2 else 'kilim',e=.35,n=18,col=(220,190,120) if i%2 else (255,255,255))
    for i in range(5):m.seat(1.15+i*.85,D-.36,-90,.455,style='sofa')
    for i in range(3):m.seat(.38,2.6+i*.95,0,.455,style='sofa')
    with m.on(solid=False):m.grid((1.15,2.75,.006),(3.6,0,0),(0,2.75,0),'hali',12,9,uv=(0,0,1,1));m.grid((5.8,1.1,.006),(1.9,0,0),(0,1.2,0),'kilim',6,4,uv=(0,0,1,.6))
    # low round table on the carpet with cushions
    i=len(m.tables);m.lathe([(0,.27),(.44,.27),(.46,.28),(.46,.30),(.44,.31),(0,.31)],wood,32,cx=2.75,cy=4.35);[m.box(2.75+a*.26-.03,4.35+b*.26-.03,0,2.75+a*.26+.03,4.35+b*.26+.03,.27,wood) for a in(-1,1) for b in(-1,1)];m.lathe([(0,.3115),(.30,.3115),(.31,.313)],'dantel',28,cx=2.75,cy=4.35,flip=True,uv=(0,0,2,2)) if False else None
    m.tables.append(dict(p=[2.75,4.35,.312],w=.92,d=.92,r=0,kind='sehpa',seats=[s['id'] for s in m.seats],round=True));m.item('cicek_vazo',2.65,4.45,.312) if v else m.item('sekerlik',2.65,4.45,.312)
    # stove
    sx,sy=5.75,D-.62;m.box(sx-.42,sy-.36,0,sx+.42,sy+.36,.015,'metal',col=(160,150,130));[m.box(sx+a*.22-.02,sy+b*.16-.02,0,sx+a*.22+.02,sy+b*.16+.02,.14,'siyah') for a in(-1,1) for b in(-1,1)];m.box(sx-.28,sy-.22,.14,sx+.28,sy+.22,.72,'parlak',bev=.03,cell=.2,col=(120,60,44) if v==0 else (210,200,176));m.box(sx-.30,sy-.24,.72,sx+.30,sy+.24,.75,'siyah',bev=.008);m.box(sx-.12,sy-.232,.30,sx+.12,sy-.215,.52,'siyah',bev=.008);m.box(sx-.08,sy-.238,.36,sx+.08,sy-.23,.44,'isik',col=(255,130,40))
    with m.on(solid=False):m.tube([(sx+.14,sy+.08,.75),(sx+.14,sy+.08,2.35),(sx+.14,sy+.18,2.46),(sx+.14,D+.02,2.47)],.05,'metal',12,smooth=3,col=(150,150,154));m.box(sx+.04,D-.012,2.37,sx+.24,D,2.57,'metal',f='XxyZz',bev=.004)
    m.put('caydanlik',sx-.10,sy-.02,.75,160)
    # television on a chest, dresser, table, kitchen corner
    tvunit(m,2,2.9,1.5,tw=.95,wood=wood);dresser(m,1,1.35,1.4,5 if v==0 else 9,wood)
    kitchen(m,3,6.55,W-.62,None,6.8,7.7,(214,196,160) if v==0 else (196,212,206),win=(7.2,8.2),uz=1.4,uh=.62,tile=(240,234,220));kitchen(m,2,.62,1.35,1.75,None,None,(214,196,160) if v==0 else (196,212,206),uz=1.4,uh=.62,tile=(240,234,220));m.box(W-.62,D-.62,.86,W,D,.90,'mermer',f='Z',cell=.3)
    with m.onwall(3):m.put('tencere',6.72,-.40,.922);m.put('sepet',8.35,-.28,.90,0,.8);[m.put('domates',8.35+.05*math.cos(q*2.1),-.28+.05*math.sin(q*2.1),.95) for q in range(3)]
    m.table(6.35,3.55,1.05,.80,.75,wood,kind='yemek',seats=(90,270,180,0),chair='sandalye',sh=.462,gap=.27,cloth='kareli' if v==0 else 'dantel');m.item('tuzluk',6.35,3.65,.757);m.item('ekmek_dilim',6.65,3.4,.757,20)
    bed(m,1.25,.72,0,1.9,.92,(170,60,56) if v==0 else (90,130,110),wood) # the child's bed in the front left corner
    desk(m,3.55,.44,180,.95,.52,wood if False else 'ahsap') if False else None
    for a in(1.0,2.35,3.7):m.tulle(3,a-.05,a+1.0,.80,2.4);m.curtain(3,a-.16,a+.06,.80,2.42,col=(196,150,90),folds=3,swap=3);m.curtain(3,a+.89,a+1.11,.80,2.42,col=(196,150,90),folds=3,swap=3)
    m.rod(3,.75,4.9,2.44,wood);m.tulle(4,2.35,3.55,.80,2.4);m.curtain(4,2.24,2.46,.80,2.42,col=(196,150,90),folds=3,swap=3);m.curtain(4,3.44,3.66,.80,2.42,col=(196,150,90),folds=3,swap=3);m.rod(4,2.1,3.8,2.44,wood)
    with m.onwall(4,5.5,0,1.65):m.grid((-.55,-.006,-.55),(1.1,0,0),(0,0,1.1),'kilim',4,4,uv=(0,.1,.6,.75))
    m.frame(4,1.0,1.8,.62,.45,'tablo1',wood);m.clock(1,4.35,2.2,.17);m.frame(2,3.95,1.85,.62,.45,'tablo0',wood);m.poster(2,4.55,1.7,.28,.41,'takvim');m.frame(2,5.6,1.8,.80,.58,'tablo3',wood);m.poster(1,8.0,1.55,.40,.29,'tablo4')
    with m.onwall(2,5.6,0,0):m.box(-.65,-.42,0,.65,-.01,.55,wood,f='XxyZ',bev=.01,cell=.4);m.box(-.62,-.435,.06,.62,-.42,.48,wood,bev=.008);m.box(-.10,-.445,.36,.10,-.43,.46,'metal',col=(200,160,90));[m.pillow(0,-.21,.61+z*.11,1.15,.36,.12,'kumas',e=.35,col=[(200,190,170),(150,60,50),(70,90,120)][z],n=18) for z in range(3)]
    m.plant(5.05,.36,1.0,0,(170,90,60),15);m.plant(W-.35,2.0,.8,1,(170,90,60),16) if False else None;m.item('kedi_uyuyan',sx-.55,sy-.45,.0,40) if v else None;m.item('bebek',3.6,3.2,.006,20);m.item('kupler',3.9,3.55,.006,0)
    pendant(m,3.0,4.1,2.0,(236,214,170),True,.27,'kumas',(3.4,2.8,2.0));pendant(m,6.35,3.55,1.9,(60,110,90) if v else (170,60,50),False,.19,'koni',(1.9,1.55,1.1));m.lamp(7.6,D-.6,2.2,(1.1,1.0,.8),.06);m.lamp(sx,sy-.35,.42,(.35,.14,.04),.05)
    m.stand('ocak',6.75,5.85,90,'cook',table=.92,edge=.32);m.stand('evye',7.7,5.85,90,'wash',table=.90,edge=.34);m.stand('tezgah',8.25,5.3,0,'prep',table=.90,edge=.32);m.stand('kapi',6.3,.55,90,'door');m.stand('hali1',3.4,3.55,30,'floor');m.stand('hali2',4.2,4.55,-10,'floor');m.stand('hali3',4.4,3.6,-2,'tvfloor');m.stand('soba',5.45,5.55,75,'stove');m.stand('salon',5.0,2.6,130,'talk');m.stand('vitrin',7.75,.85,-90,'dust')
    finish(m,'ev_konak'+'ab'[v],'Ev',{'in':[W-2.88,.5],'out':[W-2.88,.12],'yaw':1.5708},sun=(-.36,.68,.50),suncol=(2.9,2.6,2.1),portal=(4.4,4.5,4.7),cam=(1.6,.50,6.0),pano='mahalle' if v==0 else 'koy',panoYaw=0,day=(2.1,.25))
if __name__=='__main__':
    for n in sys.argv[1:] or('a0','a1','k0','k1'):(apartman if n[0]=='a' else konak)(int(n[1]))
