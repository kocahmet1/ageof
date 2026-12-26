# Sign boards, flag, clock face, posters
import numpy as np, math
from PIL import Image, ImageDraw, ImageFont
GF='/usr/share/fonts/truetype/google-fonts/'
import glob
def font(sz,w=0):
    fs=[GF+'Poppins-Bold.ttf','/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf','/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf','/usr/share/fonts/truetype/crosextra/Carlito-Bold.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf']
    return ImageFont.truetype(fs[w%len(fs)],sz)
AW,AH=2048,2048
CW,CH=400,72
RED=(200,22,28);WH=(250,248,240);BL=(22,62,140);YE=(250,205,30);GR=(18,110,60);BK=(30,28,28);OR=(230,110,20);CR=(244,232,205);TU=(0,130,150);BO=(120,24,40);BR=(92,56,34)
SHOPS=[('BAKKAL',RED,WH,0),('MANAV',GR,WH,1),('KASAP',WH,RED,2),('EKMEK FIRINI',OR,WH,0),('ECZANE',WH,RED,0),('BERBER',BL,WH,1),('TERZİ',CR,BK,4),('NALBUR',YE,BK,2),
 ('LOKANTA',RED,YE,0),('KIRAATHANE',BR,CR,4),('KIRTASİYE',BL,YE,2),('TUHAFİYE',BO,WH,1),('ZÜCCACİYE',TU,WH,0),('SAATÇİ',BK,YE,4),('ELEKTRİK',YE,RED,1),('EMLAK',BL,WH,0),
 ('KUYUMCU',BK,(235,190,60),4),('PASTANE',(214,120,150),WH,0),('DÖNER',RED,WH,2),('ÇAY OCAĞI',GR,CR,1),('OTO TAMİR',BL,WH,2),('LASTİKÇİ',YE,BK,0),('TOHUM - GÜBRE',GR,YE,2),('BEYAZ EŞYA',WH,BL,0),
 ('MOBİLYA',BR,WH,1),('GİYİM',BK,WH,0),('AYAKKABI',WH,BK,2),('PİDE - LAHMACUN',RED,WH,2),('KURUYEMİŞ',(120,70,20),YE,0),('ÇEYİZ',(150,30,90),WH,4),('FOTOĞRAF',BL,WH,1),('BALIKÇI',TU,WH,2)]
WIDE=[('BELEDİYE',(236,230,216),(60,50,44),4),('HÜKÜMET KONAĞI',(236,228,206),(96,30,26),4),('İLKOKUL',WH,BL,0),('OTOGAR',BL,WH,0),('PAZAR YERİ',GR,WH,0),('OTEL',(30,40,70),(240,214,120),4),('DÜĞÜN SALONU',(150,24,60),WH,4),('SAĞLIK OCAĞI',WH,RED,1),('TARIM KREDİ',GR,WH,2),('İSTASYON',BL,WH,2),('ÇAY BAHÇESİ',GR,WH,0),('PTT',YE,BL,0)]
WIDE[-1]=('POSTANE',YE,BL,0)
WIDE+=[('KARAKOL',BL,WH,0),('İLÇE AVM',(190,30,50),WH,0),('İŞ MERKEZİ',(40,60,90),WH,0),('SİNEMA',(60,20,70),YE,0),('MARKET',YE,RED,0)]
UVR={}
def draw_sign(t,bg,fg,f,w,h):
    S=2;im=Image.new('RGB',(w*S,h*S),bg);d=ImageDraw.Draw(im);sz=int(h*S*.72)
    while True:
        ft=font(sz,f);b=d.textbbox((0,0),t,font=ft)
        if b[2]-b[0]<w*S*.90 and b[3]-b[1]<h*S*.70:break
        sz-=2
    d.rectangle([3*S,3*S,w*S-3*S,h*S-3*S],outline=tuple(int(a*.7+b_*.3) for a,b_ in zip(bg,fg)),width=2)
    d.text(((w*S-(b[2]-b[0]))/2-b[0],(h*S-(b[3]-b[1]))/2-b[1]),t,font=ft,fill=fg)
    return im.resize((w,h),Image.LANCZOS)
def flag(h):
    S=4;H=h*S;W=int(1.5*H);im=Image.new('RGB',(W,H),(222,14,26));d=ImageDraw.Draw(im);c=lambda x,y,r,f:d.ellipse([(x-r)*H,(y-r)*H,(x+r)*H,(y+r)*H],fill=f)
    c(.5,.5,.25,(255,255,255));c(.5625,.5,.2,(222,14,26));cx=.8208;pts=[]
    for i in range(10):
        a=math.pi+i*math.pi/5;r=.125 if i%2==0 else .125*.381966;pts.append(((cx+r*math.cos(a))*H,(.5+r*math.sin(a))*H))
    d.polygon(pts,fill=(255,255,255));return im.resize((int(1.5*h),h),Image.LANCZOS)
def build(fn='atlas.bin'):
    A=Image.new('RGB',(AW,AH),(200,200,200));x=y=0;M=4
    def put(name,im):
        nonlocal x,y
        global _rowh
        w,h=im.size
        if x+w+M>AW:x=0;y+=_rowh+M
        A.paste(im,(x,y));UVR[name]=((x+1)/AW,(y+1)/AH,(x+w-1)/AW,(y+h-1)/AH);x+=w+M;_rowh=h
    global _rowh;_rowh=0
    for i,(t,b,f,fo) in enumerate(SHOPS):put('s%d'%i,draw_sign(t,b,f,fo,CW,CH))
    x=AW
    for t,b,f,fo in WIDE:put(t,draw_sign(t,b,f,fo,480,80))
    x=AW;put('flag',flag(160))
    fl=flag(160).rotate(-90,expand=True);put('flagv',fl)
    # clock
    S=4;c=Image.new('RGB',(160*S,160*S),(238,232,214));d=ImageDraw.Draw(c);C=80*S
    d.ellipse([4*S,4*S,156*S,156*S],fill=(250,247,236),outline=(60,44,30),width=6*S)
    for i in range(12):
        a=i*math.pi/6;d.line([C+math.cos(a)*58*S,C+math.sin(a)*58*S,C+math.cos(a)*70*S,C+math.sin(a)*70*S],fill=(30,26,24),width=5*S)
    for a,l,w in((math.radians(150),36,8),(math.radians(-90+4.2*30-30),56,5)):d.line([C,C,C+math.cos(a)*l*S,C+math.sin(a)*l*S],fill=(20,18,18),width=w*S)
    put('clock',c.resize((160,160),Image.LANCZOS))
    # pharmacy E sign
    e=Image.new('RGB',(120,120),(252,252,252));d=ImageDraw.Draw(e);d.rectangle([2,2,117,117],outline=RED,width=6);ft=font(100,2);b=d.textbbox((0,0),'E',font=ft);d.text((60-(b[2]+b[0])/2,60-(b[3]+b[1])/2),'E',font=ft,fill=RED);put('E',e)
    # posters
    rg=np.random.default_rng(3)
    for k in range(4):
        p=Image.new('RGB',(100,140),tuple(int(v) for v in rg.integers(60,240,3)));d=ImageDraw.Draw(p)
        for j in range(6):d.rectangle([10,12+j*20,10+int(rg.integers(40,80)),12+j*20+int(rg.integers(5,13))],fill=tuple(int(v) for v in rg.integers(20,255,3)))
        put('post%d'%k,p)
    # checkered cloth
    ck=np.zeros((128,128,3),np.uint8)+245;g=np.add.outer((np.arange(128)//16)%2,(np.arange(128)//16)%2);ck[g==1]=(230,120,120);ck[g==2]=(196,30,36);put('check',Image.fromarray(ck))
    A.save('atlas.png');a=np.asarray(A)
    with open(fn,'wb') as f:np.array([AW,AH],np.int32).tofile(f);a.tofile(f)
    return UVR
if __name__=='__main__':print(len(build()),_rowh)
