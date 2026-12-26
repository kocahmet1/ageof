"""Things that are carried, moved or used up: chairs, glasses, food, toys. Each has its own little space: z = 0 is where it stands."""
import json
from g import *
import g
REG=json.load(open('out/tex/regions.json'))
def uv(n):return tuple(REG[n][1:])
def mats():
    mat('ahsap','wood',(214,170,120),.32,.9);mat('ceviz','wood',(128,86,56),.40,.9);mat('koyu','wood',(84,58,42),.42,.9);mat('acik','wood',(250,226,190),.25,.9)
    mat('metal','metal',(200,202,206),.75,.5);mat('krom',PLAIN,(210,212,216),.92,1);mat('siyah',PLAIN,(40,40,44),.45,1);mat('beyaz',PLAIN,(244,242,236),.35,1);mat('porselen',PLAIN,(250,248,242),.8,1);mat('duz',PLAIN,(255,255,255),.25,1);mat('parlak',PLAIN,(255,255,255),.75,1);mat('mat',PLAIN,(255,255,255),.05,1)
    mat('kumas','kumas',(255,255,255),.05,.30);mat('deri','deri',(255,255,255),.42,.7);mat('hasir','hasir',(255,255,255),.12,.42)
    mat('resim','resim',(255,255,255),.12,1);mat('paket','paket',(255,255,255),.45,1);mat('ekmek','ekmek',(255,255,255),.15,.30);mat('meyve','meyve',(255,255,255),.42,.25)
    mat('cam',GLASS,(235,245,245),.95,1);mat('isik',GLOW,(255,240,214),.2,1);mat('ekran',SCREEN,(255,255,255),.6,1);mat('pano',PANO,(255,255,255),0,1)
    mat('parke','parke',(255,255,255),.34,1.6);mat('tahta','tahta',(255,255,255),.28,1.3);mat('karo','karo',(255,255,255),.38,.9);mat('mozaik','mozaik',(255,255,255),.42,1.2);mat('fayans','fayans',(255,255,255),.72,.62);mat('seramik','seramik',(255,255,255),.5,1.0)
    mat('siva','siva',(255,255,255),.05,1.8);mat('eski','eski',(255,255,255),.14,2.2);mat('kareli','kareli',(255,255,255),.06,.6);mat('dantel','dantel',(255,255,255),.05,.5);mat('kagit','duvarkagidi',(255,255,255),.05,1.3);mat('hali','hali',(255,255,255),.03,1);mat('kilim','kilim',(255,255,255),.03,1)
    mat('mermer','mermer',(255,255,255),.72,1.4);mat('beton','beton',(255,255,255),.12,1.6);mat('asfalt','asfalt',(255,255,255),.10,1.6);mat('cim','cim',(255,255,255),.05,1.1);mat('sentetik','hali_cim',(255,255,255),.05,1.6);mat('parke_tasi','parke_tasi',(255,255,255),.12,1.5);mat('toprak','toprak',(255,255,255),.03,1.6);mat('tugla','tugla',(255,255,255),.08,1.0);mat('kabuk','kabuk',(255,255,255),.05,.6)
mats()
P={}
def prop(f):P[f.__name__]=f;return f
def make(n,*a,**k):m=Mesh(3);P[n](m,*a,**k);return m
# ------------------------------------------------------------------ to sit on (front is +x, like a person)
@prop
def sandalye(m,w='ceviz',seat='hasir',c=None):
    """kahvehane chair, turned legs, woven seat"""
    for y in(-.17,.17):
        m.tube([(.175,y*1.02,0),(.17,y,.44)],[.014,.019],w,8);m.tube([(-.21,y,0),(-.185,y,.42),(-.20,y,.62),(-.255,y,.88)],[.014,.019,.018,.014],w,8,smooth=3)
        m.tube([(.172,y,.18),(-.192,y,.18)],.010,w,6)
    for x in(.172,-.192):m.tube([(x,-.17,.24 if x>0 else .26),(x,.17,.24 if x>0 else .26)],.010,w,6)
    m.box(-.205,-.195,.415,.20,.195,.452,w,bev=.010);m.pillow(0,0,.456,.345,.33,.022,seat,e=.25)
    for z,h in((.80,.075),(.655,.045)):m.sheet(lambda u,v:(-.232-.02*(z>.7)-(v-.5)*h*.25-.028*(1-(2*u-1)**2),(u-.5)*.345,z+(v-.5)*h*(1+.35*(1-(2*u-1)**2)*(z>.7))),8,2,w,uv=(0,0,.2,.05))
@prop
def sandalye_kafe(m):
    for y in(-.18,.18):m.tube([(.20,y,0),(.15,y*.85,.445)],[.011,.015],'ahsap',7);m.tube([(-.22,y,0),(-.15,y*.85,.445)],[.011,.015],'ahsap',7)
    def shell(u,v):
        a=(u-.5)*2;t=v*1.0
        if t<.5:q=t*2;return(.21-.38*q,a*(.215-.02*q),.462+.030*a*a+.012*(1-q)**2*-1+.02*q*q)
        q=(t-.5)*2;return(-.17-.075*q-.035*(1-a*a)*0+.05*a*a*(.4+.6*q),a*(.195+.015*q-.05*q*q),.482+.33*q+.02*a*a*(1-q))
    m.sheet(shell,10,12,'duz',col=(238,236,230),gloss=.35)
@prop
def tabure(m):
    for a in range(4):
        x,y=math.cos(a*1.571+.785),math.sin(a*1.571+.785);m.tube([(x*.17,y*.17,0),(x*.12,y*.12,.40)],[.013,.018],'ceviz',7)
    m.tube([(.15*math.cos(t),.15*math.sin(t),.16) for t in np.linspace(0,6.283,17)[:-1]],.008,'ceviz',5,close=True);m.lathe([(0,.39),(.155,.39),(.17,.405),(.17,.425),(.155,.437),(0,.442)],'hasir',18)
@prop
def sandalye_plastik(m):
    c=dict(col=(240,240,236),gloss=.4)
    for x,y in((.20,.21),(.20,-.21),(-.23,.21),(-.23,-.21)):m.tube([(x*1.12,y*1.08,0),(x*.92,y*.95,.43)],[.016,.022],'duz',6,**c)
    m.sheet(lambda u,v:(.22-.42*v,(u-.5)*.44*(1-.06*v),.445+.02*(2*u-1)**2-.012*math.sin(v*3.1)),8,6,'duz',**c)
    for i in range(6):
        y=(i-2.5)*.066;m.sheet(lambda u,v:(-.205-.10*v-.02*math.cos(y*7),y*(1+.10*v)+(u-.5)*.046,.46+.42*v),1,6,'duz',**c)
    m.tube([(-.31+.02*math.cos(t*7)*0,t,.875+.02*math.cos(t*7)) for t in np.linspace(-.20,.20,9)],.016,'duz',6,**c)
    for s in(-1,1):m.tube([(-.265,s*.215,.70),(-.05,s*.262,.665),(.16,s*.255,.655),(.205,s*.235,.56),(.20,s*.215,.44)],.016,'duz',6,smooth=3,**c)
@prop
def sandalye_yemek(m):
    for y in(-.18,.18):m.tube([(.185,y,0),(.18,y,.42)],[.016,.021],'koyu',4);m.tube([(-.235,y,0),(-.20,y,.43),(-.245,y,.93)],[.016,.021,.016],'koyu',4)
    m.box(-.215,-.205,.39,.205,.205,.43,'koyu',bev=.006);m.pillow(0,0,.452,.42,.41,.065,'kumas',e=.28,col=(196,176,146));m.sheet(lambda u,v:(-.205-.045*v-.016*(1-(2*u-1)**2),(u-.5)*.34,.52+.37*v),6,5,'kumas',col=(196,176,146));m.box(-.262,-.19,.89,-.232,.19,.945,'koyu',bev=.008)
# ------------------------------------------------------------------ on the table
@prop
def cay(m):
    """the waisted tea glass on its saucer, full"""
    m.lathe([(0,.002),(.026,.002),(.048,.010),(.052,.014),(.047,.012),(.026,.006),(0,.006)],'porselen',18)
    m.lathe([(0,.0075),(.017,.0075),(.0215,.016),(.0215,.030),(.0165,.046),(.0185,.060),(.0215,.064),(0,.064)],'parlak',14,col=(178,52,14),gloss=.9);m.lathe([(.0185,.007),(.0235,.016),(.0235,.030),(.0185,.046),(.0215,.066),(.0262,.082)],'cam',14)
    m.tube([(.036,-.020,.012),(.012,.050,.017)],[.0032,.0018],'krom',5);m.box(-.043,-.012,.010,-.031,0,.019,'beyaz',bev=.002)
@prop
def cay_bardak(m):
    m.lathe([(0,.0005),(.017,.0005),(.0215,.009),(.0215,.023),(.0165,.039),(.0185,.053),(.0205,.055),(0,.055)],'parlak',14,col=(178,52,14),gloss=.9);m.lathe([(.0185,0),(.0235,.009),(.0235,.023),(.0185,.039),(.0215,.059),(.0262,.075)],'cam',14)
@prop
def tabak_cay(m):m.lathe([(0,.002),(.026,.002),(.048,.010),(.052,.014),(.047,.012),(.026,.006),(0,.006)],'porselen',18);m.tube([(.030,-.030,.012),(.012,.050,.017)],[.0032,.0018],'krom',5)
@prop
def cay_bos(m):
    m.lathe([(0,.002),(.026,.002),(.048,.010),(.052,.014),(.047,.012),(.026,.006),(0,.006)],'porselen',18);m.lathe([(0,.0075),(.017,.0075),(.0205,.013),(0,.013)],'parlak',12,col=(140,40,14));m.lathe([(.0185,.007),(.0235,.016),(.0235,.030),(.0185,.046),(.0215,.066),(.0262,.082)],'cam',14);m.tube([(.004,.004,.012),(.016,.018,.115)],[.003,.002],'krom',5)
@prop
def kahve_fincan(m):
    m.lathe([(0,.002),(.026,.002),(.054,.011),(.058,.014),(.050,.012),(0,.007)],'porselen',18);m.lathe([(0,.007),(.018,.007),(.026,.022),(.031,.050),(.0335,.054),(.030,.052),(.0285,.046),(0,.046)],'porselen',16);m.lathe([(0,.0475),(.0282,.0475)],'duz',14,col=(74,44,26),flip=True);m.tube([(.030,0,.045),(.047,0,.043),(.046,0,.026),(.027,0,.020)],.0032,'porselen',6,smooth=3)
@prop
def kupa(m):
    c=dict(col=(70,110,120));m.lathe([(0,0),(.036,0),(.040,.006),(.040,.092),(.037,.095),(.035,.090),(.035,.080),(0,.080)],'parlak',18,**c);m.lathe([(0,.0815),(.0348,.0815)],'duz',14,col=(120,80,50),flip=True);m.tube([(.038,0,.078),(.066,0,.072),(.064,0,.034),(.038,0,.024)],.006,'parlak',6,smooth=3,**c)
@prop
def latte(m):m.lathe([(0,0),(.030,0),(.040,.120),(0,.120)],'parlak',14,col=(206,164,120));m.lathe([(.0315,0),(.0425,.135)],'cam',14);m.lathe([(0,.1205),(.0398,.1205)],'duz',14,col=(244,232,212),flip=True)
@prop
def su(m):m.lathe([(0,0),(.028,0),(.031,.070),(0,.070)],'parlak',12,col=(206,222,226),gloss=.9);m.lathe([(.030,0),(.034,.105)],'cam',12)
@prop
def limonata(m):m.lathe([(0,0),(.030,0),(.036,.110),(0,.110)],'parlak',12,col=(244,220,110),gloss=.7);m.lathe([(.032,0),(.0385,.135)],'cam',12);m.tube([(.01,0,.05),(-.03,.012,.19)],.003,'duz',5,col=(220,60,60))
def plate(m,r=.115,c=(250,248,242)):m.lathe([(0,.003),(r*.55,.003),(r*.95,.016),(r,.019),(r*.93,.019),(r*.58,.008),(0,.008)],'porselen',22,col=c)
@prop
def pasta(m):
    plate(m,.085)
    with m.at(-.01,-.035,.009,20):
        for z,c in((0,(120,70,40)),(.016,(248,238,214)),(.032,(120,70,40)),(.048,(248,238,214))):
            pts=np.array([(0,0),(.095,-.004),(.095,.062)]);G=[np.array([*q,z]) for q in pts];H=[q+np.array([0,0,.016]) for q in G]
            m.add([[H[0],H[1],H[2]]],None,None,'mat',col=c)
            for i in range(3):a,b=i,(i+1)%3;m.add([[G[a],G[b],H[b]],[G[a],H[b],H[a]]],None,None,'mat',col=c)
        m.ball(.072,.028,.070,.010,'parlak',n=10,k=6,col=(200,30,40))
@prop
def tost(m):
    plate(m,.10)
    for i,x in enumerate((-.03,.035)):m.pillow(x,0,.030,.060,.115,.036,'ekmek',e=.22,n=14,k=6);m.box(x-.031,-.056,.026,x+.031,.056,.032,'mat',col=(246,214,110))
@prop
def yemek(m):
    """rice and stew"""
    plate(m,.13);rng=np.random.default_rng(2);m.ball(-.045,.01,.008,.052,'meyve',.058,.034,14,6,0,90,col=(250,244,226));m.ball(.045,-.005,.008,.060,'meyve',.066,.020,14,5,0,90,col=(170,62,26))
    for i in range(12):x,y=rng.uniform(.0,.09),rng.uniform(-.05,.045);m.ball(x,y,.024,.010,'meyve',.012,.008,7,4,col=[(120,70,44),(90,130,50),(220,190,120)][i%3])
@prop
def corba(m):m.lathe([(0,0),(.035,0),(.040,.006),(.078,.045),(.082,.050),(.076,.047),(.066,.036),(0,.036)],'porselen',20);m.lathe([(0,.0375),(.0665,.0375)],'duz',18,col=(214,120,50),gloss=.6,flip=True);m.tube([(.02,.01,.045),(.105,.045,.062)],[.004,.003],'krom',5)
@prop
def salata(m):
    m.lathe([(0,0),(.05,0),(.105,.055),(.110,.060),(.100,.055),(0,.030)],'porselen',22);rng=np.random.default_rng(4)
    for i in range(46):a,r=rng.uniform(0,6.28),rng.uniform(0,.085);m.ball(r*math.cos(a),r*math.sin(a),.050+.018*(1-r/.085)+rng.uniform(-.004,.006),rng.uniform(.012,.020),'meyve',None,.007,7,4,col=[(200,40,30),(92,150,56),(120,176,70),(236,232,214),(70,120,46)][i%5])
@prop
def ekmek(m):
    n,k=18,14;G=[]
    for j in range(n+1):
        t=j/n*2-1;w=math.sqrt(max(0,1-abs(t)**2.6));row=[]
        for i in range(k+1):a=i/k*2*math.pi;q=.055*w*(1+.03*math.sin(j*2.6));row.append((t*.17,math.cos(a)*q,.045*w+math.sin(a)*(.050 if math.sin(a)>0 else .036)*w*(1+.10*math.sin(j*1.9)*(math.sin(a)>.3))))
        G.append(row)
    m.surf(np.array(G),'ekmek',closeu=True)
    for x in(-.09,-.02,.05,.115):m.tube([(x-.02,-.028,.090),(x,0,.0975),(x+.02,.028,.090)],[.002,.007,.002],'ekmek',5,col=(255,232,190),smooth=2)
@prop
def ekmek_dilim(m):
    m.lathe([(0,0),(.07,0),(.105,.045),(.110,.047),(.10,.043),(0,.012)],'hasir',18)
    for i in range(6):
        with m.at(-.055+i*.022,.004*(i%2),.045,8*(i%3-1),ry=22):m.pillow(0,0,0,.014,.085,.065,'mat',e=.4,n=10,k=6,col=(246,226,184) if i%2 else (240,214,168));m.tube([(0,math.cos(a)*.0425,math.sin(a)*.0325) for a in np.linspace(0,6.28,13)[:-1]],.0075,'ekmek',5,close=True)
@prop
def simit(m):
    m.tube([(.055*math.cos(t),.055*math.sin(t),.017+.004*math.sin(t*9)) for t in np.linspace(0,6.283,25)[:-1]],[.0155+.002*math.sin(q*1.57) for q in range(24)],'ekmek',8,close=True,col=(230,180,130))
@prop
def tepsi(m):
    m.lathe([(0,0),(.165,0),(.178,.014),(.182,.016),(.176,.012),(.163,.003),(0,.003)],'krom',28)
@prop
def tepsi_dolu(m):
    tepsi(m)
    for i in range(6):a=i*1.047;m.inst(make('cay'),.105*math.cos(a),.105*math.sin(a),.003,i*50)
    m.inst(make('cay'),0,0,.003)
@prop
def istaka(m):
    """okey rack, its row of tiles leaning, seen from the player's side (-x)"""
    m.box(-.035,-.185,0,.035,.185,.012,'ceviz',bev=.004);m.box(.012,-.185,.012,.030,.185,.052,'ceviz',bev=.004);m.box(-.028,-.185,.010,-.022,.185,.016,'ceviz');rng=np.random.default_rng(8);t=[(int(rng.integers(4)),int(rng.integers(9 if True else 13))) for _ in range(14)]
    for i,(k,n) in enumerate(t):
        y=-.175+i*.0252;row=0
        with m.at(-.012,y,.013,0,ry=20):
            m.box(0,0,0,.009,.0235,.036,'parlak',f='XYyZ',col=(248,242,224),gloss=.5);m.grid((0,.0235,0),(0,-.0235,0),(0,0,.036),'resim',uv=uv(f'okey{k}_{n}'),gloss=.5)
@prop
def okey_orta(m):
    """the pile in the middle and what has been thrown"""
    rng=np.random.default_rng(5)
    for i in range(15):
        x,y=(i%5-2)*.040,(i//5-1)*.052
        for z in range(1+int(rng.integers(0,4))):m.box(x-.0125,y-.018,z*.0095,x+.0125,y+.018,z*.0095+.009,'parlak',f='XxYyZ',col=(248,242,224),gloss=.5)
    for i in range(12):
        a=i*.55;r=.20+.03*(i%3);x,y=r*math.cos(a),r*math.sin(a)*.8;k,n=int(rng.integers(4)),int(rng.integers(9))
        with m.at(x,y,0,float(rng.uniform(-40,40))):m.box(-.0125,-.018,0,.0125,.018,.009,'parlak',f='XxYy',col=(248,242,224));m.grid((-.0125,-.018,.0091),(.025,0,0),(0,.036,0),'resim',uv=uv(f'okey{k}_{n}'),gloss=.5)
@prop
def okey_tas(m):m.box(-.0125,-.018,0,.0125,.018,.009,'parlak',f='XxYyz',col=(248,242,224));m.grid((-.0125,-.018,.0091),(.025,0,0),(0,.036,0),'resim',uv=uv('okey0_6'),gloss=.5)
@prop
def tavla(m):
    m.box(-.24,-.24,0,.24,.24,.022,'ceviz');m.grid((-.225,-.225,.0225),(.45,0,0),(0,.45,0),'resim',uv=uv('tavla'))
    for a in((-.24,-.24,.24,-.225),(-.24,.225,.24,.24),(-.24,-.225,-.225,.225),(.225,-.225,.24,.225),(-.012,-.225,.012,.225)):m.box(a[0],a[1],.022,a[2],a[3],.055,'ceviz',bev=.003)
    rng=np.random.default_rng(9)
    for c,col in((0,(240,232,212)),(1,(50,30,24))):
        for i in range(15):s=[(-.20,.0),(-.09,1),(.05,0),(.19,1),(.12,0)][i%5];x=s[0]+c*.032-.016;y=(1 if (s[1]+c)%2 else -1)*(.205-.029*(i//5));m.lathe([(0,.0225),(.012,.0225),(.0135,.026),(.012,.031),(0,.030)],'parlak',10,cx=x,cy=y,col=col)
    for x,y in((.09,.01),(.13,-.02)):
        with m.at(x,y,.0225,x*300):m.box(0,0,0,.013,.013,.013,'parlak',col=(250,248,240),bev=.002)
@prop
def kartlar(m):
    """a hand of cards, held up; faces -x"""
    for i in range(7):
        a=(i-3)*11
        with m.at(.0006*i,0,0,A=np.array([[1,0,0],[0,math.cos(math.radians(a)),-math.sin(math.radians(a))],[0,math.sin(math.radians(a)),math.cos(math.radians(a))]])):m.grid((-.0004,.029,.05),(0,-.058,0),(0,0,.086),'resim',uv=uv(f'kart{i%4}'));m.grid((.0004,-.029,.05),(0,.058,0),(0,0,.086),'resim',uv=uv('kart'))
@prop
def kart_orta(m):
    for i in range(6):
        with m.at(.03*math.sin(i*3),.03*math.cos(i*2.3),.0015*i,i*47):m.grid((-.029,-.043,0),(.058,0,0),(0,.086,0),'resim',uv=uv(f'kart{i%4}'))
@prop
def gazete(m):
    """open newspaper: he holds it by both sides, reading side is -x"""
    for s in(-1,1):
        f=lambda u,v:(.05*abs(u-(0 if s>0 else 1))**1.0*1.+.012*math.sin(v*3.1+u*2),(u*.27 if s>0 else -(1-u)*.27),-.02+v*.38)
        G=np.array([[f(i/8,j/6) for i in range(9)] for j in range(7)]);a=uv('gazete1' if s>0 else 'gazete2');b=uv('gazete2');m.surf(G,'resim',uv=a);m.surf(G,'resim',uv=(b[2],b[1],b[0],b[3]),flip=True)
@prop
def gazete_katli(m):m.box(-.10,-.14,0,.10,.14,.008,'mat',f='XxYy',col=(214,210,196));m.grid((.10,-.14,.0085),(0,.28,0),(-.20,0,0),'resim',uv=(uv('gazete1')[0],(uv('gazete1')[1]+uv('gazete1')[3])/2,uv('gazete1')[2],uv('gazete1')[3]))
@prop
def telefon(m):m.box(-.0045,-.036,-.075,.0045,.036,.075,'parlak',col=(26,26,30),bev=.003);m.grid((-.0047,.033,-.071),(0,-.066,0),(0,0,.142),'isik',col=(150,190,230))
@prop
def telefon_masa(m):m.box(-.075,-.036,0,.075,.036,.009,'parlak',col=(26,26,30),bev=.003);m.grid((-.071,-.033,.0092),(.142,0,0),(0,.066,0),'parlak',col=(40,46,60),gloss=.95)
@prop
def kitap(m):
    """open book, reading side up/-x"""
    for s in(-1,1):
        m.sheet(lambda u,v:((v-.5)*.20,s*u*.135,.018*math.sin(min(1,u*1.6)*3.14*.6)),6,1,'mat',col=(244,238,222));m.grid((-.10,0 if s>0 else -.135,-.002),(.20,0,0),(0,.135,0),'mat',col=(150,40,46))
@prop
def defter(m):m.box(-.105,-.15,0,.105,.15,.004,'mat',col=(250,248,240));[m.box(-.09+i*.018,-.13,.0041,-.0885+i*.018,.13-.03*(i%3),.0043,'mat',f='Z',col=(60,80,150)) for i in range(7)];m.tube([(.02,.06,.010),(.13,.10,.012)],.0036,'duz',6,col=(240,180,40))
@prop
def laptop(m):
    m.box(-.115,-.165,0,.115,.165,.014,'metal',col=(170,172,176),bev=.004);m.grid((-.09,-.15,.0143),(.13,0,0),(0,.30,0),'duz',col=(36,36,40))
    with m.at(.112,0,.010,ry=18):m.box(0,-.165,0,.008,.165,.215,'metal',col=(170,172,176),bev=.003);m.grid((-.0004,.157,.010),(0,-.314,0),(0,0,.195),'isik',col=(214,226,240))
@prop
def kalem(m):m.tube([(0,0,0),(.0,0,.15)],.0038,'duz',6,col=(30,70,170))
@prop
def kepce(m):m.tube([(0,0,-.02),(0,0,.26)],.006,'ahsap',6);m.ball(0,0,-.03,.024,'ahsap',.018,.014,10,6)
@prop
def bez(m):m.pillow(0,0,.010,.20,.16,.020,'kumas',e=.6,puff=.3,col=(236,226,150))
@prop
def poset(m):
    """a full shopping bag hanging from the hand, grip at 0"""
    G=[]
    for j in range(9):
        t=j/8;w=.05+.115*math.sin(min(1,t*1.25)*1.5708);d=.02+.075*math.sin(min(1,t*1.2)*1.5708)
        if t>.9:w*=.86;d*=.8
        G.append([(math.cos(a)*d*(1+.05*math.sin(a*7+j)),math.sin(a)*w*(1+.05*math.sin(a*5+j*2)),-.10-.30*t) for a in np.linspace(0,6.283,17)])
    G.append([(0,0,-.402)]*17);m.surf(np.array(G),'parlak',closeu=True,flip=True,col=(236,240,244),gloss=.55)
    for s in(-1,1):m.tube([(s*.008,-.045,-.12),(s*.006,-.018,-.02),(0,0,0),(s*.006,.018,-.02),(s*.008,.045,-.12)],.004,'duz',5,col=(236,240,244))
    m.tube([(0,.05,-.16),(.02,.07,.02)],[.020,.022],'ekmek',8)
@prop
def file_(m):
    m.lathe([(0,-.42),(.09,-.40),(.12,-.32),(.09,-.20),(.03,-.10),(.006,0)],'hasir',14,col=(200,60,50));
    for i in range(5):m.ball(.05*math.cos(i*1.26),.05*math.sin(i*1.26),-.21,.036,'meyve',col=[(220,60,40),(240,170,40),(110,160,60)][i%3])
@prop
def sepet(m):
    m.lathe([(0,0),(.13,0),(.17,.17),(.175,.18),(.165,.175),(.125,.02),(0,.02)],'hasir',18,sy=.75);m.tube([(0,-.128,.17),(0,-.12,.33),(0,0,.40),(0,.12,.33),(0,.128,.17)],.009,'hasir',6,smooth=4)
@prop
def top_futbol(m):
    m.ball(0,0,0,.11,'parlak',n=24,k=14,col=(244,244,240),gloss=.45)
    ph=(1+5**.5)/2;V=[(0,s*1,t*ph) for s in(-1,1) for t in(-1,1)];V+=[(s*1,t*ph,0) for s in(-1,1) for t in(-1,1)]+[(t*ph,0,s*1) for s in(-1,1) for t in(-1,1)]
    for v in V:
        v=unit(np.array(v,float));a=unit(np.cross(v,[.3,.5,.81]));b=np.cross(v,a);r=.040;c=v*.1108;p=[unit(c+a*r*math.cos(i*1.2566)+b*r*math.sin(i*1.2566))*.1108 for i in range(5)];m.add([[c,p[i],p[(i+1)%5]] for i in range(5)],[[v,v,v]]*5,None,'parlak',col=(30,30,34))
@prop
def top_basket(m):
    m.ball(0,0,0,.12,'deri',n=26,k=16,col=(224,116,50),gloss=.25)
    for A in(rot(0),rot(0,90),rot(0,0,90)):m.tube([A@np.array([.1195*math.cos(t),.1195*math.sin(t),0]) for t in np.linspace(0,6.283,33)[:-1]],.0025,'siyah',4,close=True)
@prop
def araba(m):
    c=dict(col=(214,50,40));m.box(-.075,-.034,.012,.075,.034,.042,'parlak',bev=.010,**c);m.box(-.045,-.029,.040,.030,.029,.070,'parlak',bev=.012,**c)
    for x in(-.045,.045):
        for y in(-.034,.034):m.cyl((x,y-.006,.016),(x,y+.006,.016),.016,'siyah',n=12)
@prop
def kamyon(m):
    m.box(-.13,-.055,.035,.13,.055,.055,'parlak',col=(40,80,170),bev=.006);m.box(.05,-.052,.055,.128,.052,.13,'parlak',col=(40,80,170),bev=.014);m.box(-.128,-.054,.056,.035,.054,.115,'parlak',f='XxYyz',col=(250,190,40));m.box(-.12,-.046,.057,.027,.046,.10,'mat',col=(120,92,62));m.grid((.1285,-.040,.09),(0,.08,0),(0,0,.03),'parlak',col=(150,190,210))
    for x in(-.075,.08):
        for y in(-.055,.055):m.cyl((x,y-.012,.030),(x,y+.012,.030),.030,'siyah',n=14)
@prop
def kupler(m):
    rng=np.random.default_rng(3);C=[(214,60,50),(250,196,50),(60,130,200),(80,160,80)]
    for i,(x,y,z) in enumerate(((0,0,0),(.045,.005,0),(.022,.0,.042),(-.08,.05,0),(.10,-.08,0),(-.05,-.09,0),(.12,.06,0),(-.12,-.03,0))):
        with m.at(x,y,z,float(rng.uniform(-30,30)) if z==0 and i>1 else 0):m.box(-.02,-.02,0,.02,.02,.04,'parlak',bev=.004,col=C[i%4],gloss=.35)
@prop
def bebek(m):
    m.ball(0,0,.045,.036,'kumas',.040,.050,12,8,col=(230,120,150));m.ball(0,0,.115,.034,'duz',.033,.034,14,9,col=(240,206,180));m.ball(-.006,0,.122,.037,'kumas',.037,.036,14,8,-10,90,col=(150,80,40))
    for s in(-1,1):m.tube([(.01,s*.03,.075),(.03,s*.055,.045)],.010,'duz',6,col=(240,206,180));m.tube([(.02,s*.018,.02),(.075,s*.024,.012)],.012,'duz',6,col=(250,250,250));m.ball(.031,s*.012,.119,.0045,'siyah',n=6,k=4)
def cat(m,c1,c2,sleep):
    f=dict(gloss=.05)
    if sleep:
        G=[]
        for j in range(15):t=j/14;a=t*4.6-.9;r=.105-.01*t;w=.062*math.sin(math.pi*(.12+.80*t))**.6;C_=np.array([r*math.cos(a),r*math.sin(a),0]);o=np.array([math.cos(a),math.sin(a),0]);G.append([C_+o*math.cos(q)*w+np.array([0,0,w*.9+math.sin(q)*w*.9]) for q in np.linspace(0,6.283,15)])
        m.surf(np.array(G),'kumas',closeu=True,flip=True,col=c1,**f);h=(.105*math.cos(3.7),.105*math.sin(3.7),.062);m.tube([(.13*math.cos(a),.13*math.sin(a),.022) for a in np.linspace(-1.2,2.6,14)],[.016*(1-.3*i/13) for i in range(14)],'kumas',7,col=c2,**f)
    else:
        m.ball(-.03,0,.10,.085,'kumas',.070,.105,16,10,col=c1,**f);m.ball(.03,0,.17,.055,'kumas',.052,.085,14,9,col=c1,**f);h=(.055,0,.275);m.ball(.062,0,.14,.035,'kumas',.036,.07,12,8,col=(250,246,236),**f)
        for s in(-1,1):m.tube([(.07,s*.028,.13),(.085,s*.030,.012)],[.022,.018],'kumas',7,col=(250,246,236),**f);m.ball(-.02,s*.055,.05,.06,'kumas',.03,.05,12,7,col=c1,**f)
        m.tube([(-.10,0,.03),(-.15,.05,.018),(-.10,.13,.016),(.0,.14,.016)],[.018,.016,.015,.010],'kumas',7,smooth=3,col=c2,**f)
    x,y,z=h;m.ball(x,y,z,.047,'kumas',.045,.041,16,10,col=c1,**f);m.ball(x+.034,y,z-.012,.020,'kumas',.024,.016,12,7,col=(250,246,236),**f);m.ball(x+.053,y,z-.006,.005,'duz',n=6,k=4,col=(220,130,130))
    for s in(-1,1):
        a,b,c=(x+.012,y+s*.012,z+.032),(x-.012,y+s*.042,z+.020),(x-.004,y+s*.032,z+.074);m.add([[a,b,c],[a,c,b]],None,None,'kumas',col=c2,**f)
        if not sleep:m.ball(x+.040,y+s*.018,z+.008,.0075,'parlak',n=8,k=5,col=(170,190,70));m.ball(x+.0455,y+s*.018,z+.008,.0035,'siyah',n=6,k=4)
@prop
def kedi_oturan(m):cat(m,(224,150,82),(190,110,54),False)
@prop
def kedi_uyuyan(m):cat(m,(150,146,142),(96,92,90),True)
@prop
def anahtar(m):m.tube([(.012*math.cos(t),.012*math.sin(t),.002) for t in np.linspace(0,6.28,11)[:-1]],.0015,'krom',4,close=True);m.box(.01,-.003,.001,.045,.003,.004,'metal',col=(220,190,110))
@prop
def tuzluk(m):[m.lathe([(0,0),(.016,0),(.014,.045),(0,.045)],'cam',10,cx=x)or m.lathe([(0,0),(.0145,0),(.013,.032),(0,.032)],'duz',10,cx=x,col=c)or m.lathe([(.0145,.045),(.013,.058),(0,.062)],'krom',10,cx=x) for x,c in((-.02,(250,250,248)),(.02,(60,50,44)))]
@prop
def sekerlik(m):m.lathe([(0,0),(.034,0),(.045,.02),(.045,.05),(.040,.055),(.036,.05),(0,.030)],'porselen',16);[m.box(x-.007,y-.007,.034+z,x+.007,y+.007,.046+z,'beyaz',bev=.0015) for x,y,z in((0,0,0),(.017,.004,.002),(-.016,.008,0),(.004,-.018,.001),(-.01,-.012,.006),(.01,.017,.004),(.003,.002,.014))]
@prop
def kul_tablasi(m):m.lathe([(0,.003),(.05,.003),(.058,.028),(.052,.028),(.045,.010),(0,.009)],'krom',16)
@prop
def cicek_vazo(m):
    m.lathe([(0,0),(.028,0),(.034,.03),(.022,.085),(.026,.10),(.020,.10),(.016,.085),(0,.08)],'parlak',14,col=(110,150,160));rng=np.random.default_rng(6)
    for i in range(6):
        a=i*1.05;x,y=.045*math.cos(a),.045*math.sin(a);h=.19+.02*(i%3);m.tube([(0,0,.09),(x*.6,y*.6,h*.8),(x,y,h)],.002,'mat',4,col=(70,120,50))
        for q in range(6):b=q*1.047;m.ball(x+.012*math.cos(b),y+.012*math.sin(b),h,.009,'mat',None,.004,6,4,col=[(250,250,244),(230,90,110),(250,200,80)][i%3])
        m.ball(x,y,h+.003,.006,'mat',n=6,k=4,col=(240,180,40))
@prop
def kumanda(m):m.box(-.07,-.018,0,.07,.018,.014,'siyah',bev=.004);m.lathe([(0,.0142),(.004,.0142)],'duz',6,cx=.055,flip=True,col=(220,40,40))
@prop
def tencere(m):m.lathe([(0,0),(.115,0),(.12,.008),(.12,.125),(.124,.128),(.116,.126),(.114,.012),(0,.090)],'krom',22);m.lathe([(0,.085),(.113,.085)],'duz',18,col=(196,86,40),gloss=.6,flip=True);[m.tube([(.12*s,-.03,.10),(.155*s,-.02,.105),(.155*s,.02,.105),(.12*s,.03,.10)],.006,'siyah',6,smooth=2) for s in(-1,1)]
@prop
def caydanlik(m):
    """two pots, one on the other"""
    m.lathe([(0,0),(.085,0),(.098,.02),(.090,.085),(.060,.105),(.055,.108)],'krom',20);m.lathe([(0,.108),(.055,.108),(.070,.125),(.062,.175),(.040,.190),(.012,.195),(.012,.205),(0,.208)],'krom',18)
    for z,r,k in((.05,.09,1.),(.145,.066,.75)):m.tube([(r*.95,0,z),(r+.05*k,0,z+.03*k),(r+.07*k,0,z+.065*k)],[.014*k,.010*k,.007*k],'krom',8,smooth=2);m.tube([(-r*.9,0,z+.035*k),(-r-.055*k,0,z+.04*k),(-r-.05*k,0,z-.02*k),(-r*.95,0,z-.022*k)],.006,'siyah',6,smooth=3)
@prop
def domates(m):m.ball(0,0,.032,.036,'meyve',.036,.031,14,9,col=(214,44,30),gloss=.7);m.ball(0,0,.062,.010,'mat',.010,.003,7,4,col=(70,120,44))
@prop
def elma(m):m.ball(0,0,.034,.036,'meyve',.036,.034,14,9,col=(200,50,40),gloss=.65);m.tube([(0,0,.064),(.004,0,.08)],.0018,'mat',4,col=(90,60,30))
@prop
def paket_cay(m):
    m.box(-.03,-.045,0,.03,.045,.13,'paket',f='YyZz',uv=None,col=(180,20,28),layer=PLAIN);m.grid((.03,-.045,0),(0,.09,0),(0,0,.13),'paket',uv=uv('kutu0'));m.grid((-.03,.045,0),(0,-.09,0),(0,0,.13),'paket',uv=uv('kutu0'))
@prop
def dondurma(m):m.lathe([(0,-.09),(.022,0),(.024,.004),(0,.004)],'hasir',10);m.ball(0,0,.018,.026,'meyve',col=(250,220,200));m.ball(0,0,.045,.021,'meyve',col=(200,90,110))
@prop
def supurge(m):m.tube([(0,0,0),(0,0,1.15)],.011,'ahsap',6);m.lathe([(0,-.28),(.11,-.28),(.05,-.02),(.014,.03),(0,.03)],'hasir',12,sx=.4)
if __name__=='__main__':
    t=0
    for n in P:
        m=make(n);A=m.arrays();b=A[0].reshape(-1,3);t+=len(A[0]);print(f'{n:18s} {len(A[0]):6d}',np.round(b.min(0),2),np.round(b.max(0),2))
    print(t)
