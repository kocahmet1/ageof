from room import *
import pack
def build(v=0):
    W,D,H=9.2,6.8,3.15;m=Room(W,D,H,3)
    # the street side: panes in green frames, the door on the right as one looks from inside out
    gr=(52,84,66);m.window(1,3.2,8.5,.72,2.55,5,'duz',gr,.045,trans=2.05,sky=(1.,1.02,1.05));m.door(1,1.35,2.35,2.45,'duz',gr,sky=(1.,1.02,1.05))
    lamb=(86,122,104)
    m.shell('karo',[(1.22,'eski',lamb,.42),(H,'eski',(240,230,204),.10)],ceilcol=(238,234,224),floorcol=(226,220,210),skirt=('ceviz',(110,70,46)),swap_wall=1)
    for k in(2,3,4):
        with m.onwall(k):m.box(0,-.022,1.20,m.width(k),0,1.25,'ceviz',f='yZz',bev=.004,cell=.6)
    for y in(1.7,3.4,5.1):
        with m.on(solid=False,wall=5):m.box(0,y-.07,H-.13,W,y+.07,H,'ceviz',f='Yyz',bev=.008,cell=.6)
    # tables for okey and tea
    baize=('kumas',(38,116,74))
    for i,(x,y,r) in enumerate(((1.55,1.62,4),(3.75,1.50,-3),(5.95,1.72,2),(1.58,4.05,-2),(3.80,4.18,5))):m.table(x,y,.82,.82,.745,'ceviz',top=baize if i!=2 else None,kind=['okey','cay','cay','okey','kagit'][i],r=r,cloth='kareli' if i==2 else None)
    # bench along the back wall with a small table
    with m.onwall(3):
        m.box(.35,-.52,.40,3.0,-.02,.445,'ceviz',bev=.008,cell=.4);m.box(.35,-.05,.62,3.0,-.02,.98,'ceviz',bev=.008,cell=.4);[m.box(x-.03,-.50,0,x+.03,-.05,.40,'ceviz') for x in(.42,1.68,2.93)];m.pillow(1.67,-.27,.468,2.6,.46,.055,'kumas',e=.12,n=28,col=(150,50,44));m.box(.42,-.52,.18,2.93,-.49,.24,'ceviz')
    for i in range(4):m.seat(.72+i*.62,D-.30,-90,.485,style='bench')
    # stove with its pipe
    sx,sy=5.05,D-.95
    m.lathe([(0,.0),(.20,0),(.20,.02),(0,.02)],'metal',20,cx=sx,cy=sy,cz=.0,col=(120,120,124));[m.tube([(sx+.16*math.cos(a),sy+.16*math.sin(a),0),(sx+.13*math.cos(a),sy+.13*math.sin(a),.16)],.013,'siyah',6) for a in(.8,2.4,3.9,5.5)]
    m.lathe([(0,.15),(.19,.15),(.205,.18),(.20,.55),(.215,.57),(.215,.60),(.19,.62),(.17,.80),(.18,.82),(.10,.84),(0,.84)],'duz',24,cx=sx,cy=sy,col=(70,62,56),gloss=.35);m.box(sx-.08,sy-.215,.26,sx+.08,sy-.19,.42,'siyah',bev=.006);m.box(sx-.05,sy-.223,.31,sx+.05,sy-.212,.37,'isik',col=(255,130,40))
    with m.on(solid=False):m.tube([(sx,sy+.02,.84),(sx,sy+.02,2.50),(sx,sy+.10,2.62),(sx,D+.02,2.64)],.06,'metal',12,smooth=3,col=(150,150,154));m.lathe([(.0,0),(.11,.0),(.11,.012),(0,.012)],'metal',20,cx=0,cy=0,cz=0,col=(170,170,174)) if False else m.box(sx-.11,D-.012,2.53,sx+.11,D,2.75,'metal',f='XxyZz',bev=.004,col=(170,170,174));[m.lathe([(.063,0),(.068,.01),(.063,.02)],'metal',14,cx=sx,cy=sy+.02,cz=z) for z in(1.2,1.8,2.3)]
    m.put('caydanlik',sx,sy,.845,200);m.lathe([(0,0),(.36,0),(.37,.01),(0,.012)],'metal',28,cx=sx,cy=sy,col=(170,150,120))
    # the tea corner: counter, boiler, glasses, sink
    cx0,cy0=6.55,5.05
    with m.on(wall=0):
        m.box(cx0,cy0,0,W-.02,cy0+.50,1.02,'ahsap',f='XxYy',cell=.3);m.box(cx0-.03,cy0-.05,1.02,W,cy0+.53,1.06,'mermer',bev=.008,cell=.3)
        for i in range(5):m.box(cx0+.05+i*.515,cy0-.012,.10,cx0+.05+i*.515+.47,cy0,.94,'ceviz',f='XxyZz',bev=.010)
    m.item('sekerlik',cx0+.35,cy0+.2,1.06);m.item('tepsi',cx0+.85,cy0+.24,1.06);m.item('tabak_cay',cx0+1.25,cy0+.16,1.06);m.item('gazete_katli',cx0+2.35,cy0+.2,1.06,80)
    with m.onwall(3,cx0,0,0): # against the back wall
        m.box(.0,-.55,0,2.62,-.01,.88,'fayans',f='Xxy',cell=.3);m.box(-.02,-.58,.88,2.64,0,.92,'metal',bev=.006,cell=.3)
        m.box(.0,-.012,.92,2.62,-.001,1.75,'fayans',f='y',cell=.3,col=(226,238,234))
        # copper boiler with its tap and tea pots on top
        with m.at(.62,-.30,.92):
            m.lathe([(0,.10),(.20,.10),(.215,.13),(.215,.62),(.20,.66),(.19,.67),(.19,.69),(.12,.72),(0,.72)],'metal',28,col=(214,140,92),gloss=.85);[m.lathe([(.217,z),(.222,z+.012),(.217,z+.024)],'metal',28,col=(236,190,120),gloss=.9) for z in(.14,.40,.60)];[m.cyl((.15*math.cos(a),.15*math.sin(a),0),(.15*math.cos(a),.15*math.sin(a),.11),.012,'siyah',n=6) for a in(.5,2.6,4.7)]
            for a in(-.12,.10):m.tube([(a,-.20,.20),(a,-.27,.20),(a,-.28,.16)],.011,'krom',7);m.tube([(a-.02,-.25,.235),(a+.02,-.25,.235)],.006,'siyah',5);m.tube([(a,-.25,.20),(a,-.25,.235)],.005,'krom',5)
            m.put('caydanlik',-.07,.0,.70,250,.72);m.put('caydanlik',.10,.02,.70,300,.66)
        m.put('caydanlik',1.12,-.28,.95,260);m.box(.95,-.44,.92,1.30,-.12,.95,'siyah',bev=.004)
        # rows of glasses and saucers on shelves
        for z in(1.28,1.60,1.92):m.box(1.05,-.22,z-.02,2.60,-.012,z,'ceviz',bev=.004);
        for i in range(15):m.put('cay_bardak',1.12+i*.10,-.075,1.28,0);m.put('cay_bardak',1.12+i*.10,-.16,1.28,0) if i%4 else None
        for i in range(8):
            for q in range(6-(i%3)):m.lathe([(.03,.0),(.052,.010),(0,.010)],'porselen',12,cx=1.16+i*.13,cy=-.11,cz=1.60+q*.008)
        for i in range(3):m.packet(f'kutu{i}',2.22+i*.12,-.12,1.60,.10,.07,.16)
        for i in range(8):m.packet(f'kutu{[0,1,0,5,1,0,5,1][i]}',1.13+i*.12,-.12,1.92,.10,.07,.16)
        for i in range(4):m.bottle(2.16+i*.11,-.12,1.92,.24,.032,[(230,130,30),(120,30,40),(60,120,60),(230,130,30)][i],['teneke2','teneke4','teneke3','teneke2'][i])
        m.box(1.75,-.46,.905,2.30,-.10,.922,'krom',bev=.004);m.box(1.79,-.42,.80,2.26,-.14,.9225,'siyah',f='Z');m.tube([(2.02,-.08,.92),(2.02,-.08,1.16),(2.02,-.16,1.20),(2.02,-.24,1.14)],.011,'krom',8,smooth=3)
        for i in range(9):m.put('cay_bos',1.40+(i%3)*.10,-.42+(i//3)*.11,.92,i*37)
    m.box(W-.62,cy0+.53,0,W-.02,cy0+1.2,.90,'beyaz',f='xyZY',bev=.02);m.box(W-.60,cy0+.55,.90,W-.02,cy0+1.15,1.02,'metal',f='xyZ') if False else None
    # walls: prices, clock, flag, pictures, mirror, television, coats
    m.frame(3,5.9,1.92,.62,.82,'fiyat',b=.02);m.clock(3,4.35,2.35,.19);m.frame(3,1.05,2.02,.86,.62,'tablo1');m.frame(3,2.35,2.02,.72,.52,'tablo0');m.poster(3,3.40,1.95,.30,.44,'takvim')
    m.poster(2,.9,2.25,.62,.41,'bayrak');m.poster(2,5.15,1.75,.42,.10,'yazi2');m.mirror(2,3.7,1.75,.9,.62);m.poster(2,2.5,1.7,.34,.48,'afis0');m.poster(2,2.05,1.74,.30,.42,'afis2');m.poster(2,5.15,1.55,.42,.10,'yazi3')
    m.tv(4,5.75,2.28,1.05,14,-24);m.frame(4,3.2,2.05,.80,.58,'tablo2');m.poster(4,1.25,1.8,.34,.48,'afis1')
    with m.onwall(4,1.9,0,1.62):
        m.box(0,-.025,-.04,1.0,0,.04,'ceviz',bev=.005)
        for i in range(5):
            m.tube([(.1+i*.2,-.02,0),(.1+i*.2,-.09,.0),(.1+i*.2,-.10,.03)],.007,'krom',6)
        for i,c in((0,(70,66,60)),(2,(50,60,80)),(3,(96,70,50))):
            def coat(u,v,c0=.1+i*.2):
                a=u*6.283;w=.05+.13*min(1,(1-v)*5+.15)*(1 if v<.9 else .5);return(c0+math.cos(a)*w*(1+.1*math.sin(a*5+v*3)),-.12+math.sin(a)*(.06+.02*math.sin(v*9)),.02-.92*(1-v))
            with m.on(solid=False):m.sheet(coat,18,10,'kumas',uv=(0,0,3,4),col=c)
    m.radiator(2,.35,1.6,.12,.62)
    m.plant(8.75,.42,1.15,0,(170,90,60),4);m.plant(.36,.40,.95,1,(110,130,140),2)
    # lamps
    m.fluo(2.6,2.7,1.2,0,power=1.25);m.fluo(5.6,2.5,1.2,0,power=1.25);m.fluo(7.7,4.6,1.0,0,power=1.0)
    with m.on(solid=False,wall=5):m.tube([(3.8,3.4,H-.13),(3.8,3.4,2.38)],.004,'siyah',4);m.lathe([(.19,0),(.17,.03),(.05,.12),(.03,.15),(0,.15)],'duz',20,cx=3.8,cy=3.4,cz=2.24,both=True,col=(50,96,72));m.ball(3.8,3.4,2.27,.045,'isik')
    m.lamp(3.8,3.4,2.22,(3.8,3.2,2.4),.05,True)
    door=dict(**{'in':[W-1.85,.42],'out':[W-1.85,-.9],'yaw':1.5708})
    m.stand('garson',7.3,4.62,90,'counterfront');m.stand('ocak',7.25,5.92,90,'cook',table=.92,edge=.30);m.stand('tezgah',7.6,5.93,-90,'counter',table=1.06,edge=.36);m.stand('soba',4.62,5.32,45,'stove');m.stand('pencere',4.6,.42,-90,'window');m.stand('gazete',8.75,2.6,0,'wall');m.stand('televizyon',2.6,3.0,140,'tv');m.stand('bar',6.9,4.62,60,'talk')
    finish(m,'kahve','Kıraathane',door)
    return m
if __name__=='__main__':build()
