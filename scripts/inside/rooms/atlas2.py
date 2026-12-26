"""Pictures, packets, books, tiles: things with something printed on them. All names are invented."""
from tex import *
R={} # name -> u0,v0,u1,v1 (v up)
def reg(sheet,name,x,y,w,h):R[name]=(sheet,round((x+1)/N,5),round(1-(y+h-1)/N,5),round((x+w-1)/N,5),round(1-(y+1)/N,5))
def text(d,xy,t,f,fill,anchor='mm',**k):d.text(xy,t,font=f,fill=fill,anchor=anchor,**k)
def fit(d,t,w,sz,f=0):
    while sz>6 and d.textlength(t,font=font(sz,f))>w:sz-=2
    return font(sz,f)
def grad(w,h,a,b):
    t=np.linspace(0,1,h)[:,None,None];return Image.fromarray(np.broadcast_to(np.array(a)*(1-t)+np.array(b)*t,(h,w,3)).astype(np.uint8))
def landscape(w,h,k):
    S=2;W,H=w*S,h*S;rng=np.random.default_rng(100+k)
    if k==0: # lake and mountains
        im=grad(W,H,(120,170,214),(240,214,180));d=ImageDraw.Draw(im)
        for j,(c,b,a) in enumerate((((132,144,170),.50,.22),((96,116,130),.56,.14))):
            x=np.linspace(0,W,40);y=H*b-a*H*np.abs(np.sin(x/W*7+j*2)+.4*np.sin(x/W*17+j))*.8;d.polygon([(0,H)]+list(zip(x,y))+[(W,H)],fill=c)
        d.rectangle([0,H*.6,W,H],fill=(92,140,164))
        for i in range(60):yy=rng.uniform(H*.61,H);xx=rng.uniform(0,W);d.line([xx,yy,xx+rng.uniform(10,60),yy],fill=(150,186,198),width=2)
        d.polygon([(0,H*.72),(W*.32,H*.80),(W*.2,H),(0,H)],fill=(62,92,46))
    elif k==1: # village with a minaret
        im=grad(W,H,(250,214,160),(246,236,210));d=ImageDraw.Draw(im);d.ellipse([W*.62,H*.14,W*.74,H*.14+W*.12],fill=(255,240,200));d.polygon([(0,H*.62),(W*.4,H*.46),(W,H*.60),(W,H),(0,H)],fill=(150,150,86))
        for i in range(9):x=W*(.08+.1*i);y=H*(.58+.05*math.sin(i*2.1));s=W*.055;d.rectangle([x,y,x+s,y+s*.8],fill=(236,222,196));d.polygon([(x-4,y),(x+s/2,y-s*.5),(x+s+4,y)],fill=(170,74,48))
        d.rectangle([W*.52,H*.26,W*.535,H*.62],fill=(240,236,226));d.polygon([(W*.515,H*.26),(W*.5275,H*.14),(W*.54,H*.26)],fill=(90,100,116));d.pieslice([W*.55,H*.44,W*.68,H*.64],180,360,fill=(110,122,138))
    elif k==2: # sailing boat
        im=grad(W,H,(150,196,226),(222,234,236));d=ImageDraw.Draw(im);d.rectangle([0,H*.58,W,H],fill=(36,98,130));d.polygon([(W*.36,H*.60),(W*.64,H*.60),(W*.59,H*.67),(W*.41,H*.67)],fill=(120,60,36));d.polygon([(W*.5,H*.16),(W*.5,H*.58),(W*.66,H*.58)],fill=(250,246,236));d.polygon([(W*.48,H*.24),(W*.48,H*.58),(W*.37,H*.58)],fill=(236,226,208))
        for i in range(50):yy=rng.uniform(H*.6,H);xx=rng.uniform(0,W);d.line([xx,yy,xx+rng.uniform(10,50),yy],fill=(110,160,180),width=2)
    elif k==3: # vase of flowers
        im=grad(W,H,(94,70,58),(60,44,38));d=ImageDraw.Draw(im)
        for i in range(26):
            x,y,r_=W*rng.normal(.5,.17),H*rng.normal(.38,.13),W*rng.uniform(.045,.085);c=[(214,70,70),(240,200,90),(236,226,214),(200,110,150)][i%4]
            for q in range(6):a=q*1.047+i;d.ellipse([x+math.cos(a)*r_*.6-r_*.5,y+math.sin(a)*r_*.6-r_*.5,x+math.cos(a)*r_*.6+r_*.5,y+math.sin(a)*r_*.6+r_*.5],fill=c)
            d.ellipse([x-r_*.25,y-r_*.25,x+r_*.25,y+r_*.25],fill=(120,80,30))
        d.polygon([(W*.38,H*.62),(W*.62,H*.62),(W*.57,H*.92),(W*.43,H*.92)],fill=(70,110,130))
    elif k==4: # children's drawing
        im=Image.new('RGB',(W,H),(248,246,238));d=ImageDraw.Draw(im);d.rectangle([W*.2,H*.45,W*.55,H*.8],outline=(200,40,40),width=8);d.line([W*.16,H*.46,W*.375,H*.22,W*.59,H*.46],fill=(200,40,40),width=8);d.ellipse([W*.7,H*.08,W*.9,H*.08+W*.2],outline=(240,180,20),width=9)
        for i in range(10):a=i*.628;d.line([W*.8+math.cos(a)*W*.12,H*.08+W*.1+math.sin(a)*W*.12,W*.8+math.cos(a)*W*.16,H*.08+W*.1+math.sin(a)*W*.16],fill=(240,180,20),width=7)
        d.line([0,H*.82,W,H*.82],fill=(60,150,60),width=10);d.ellipse([W*.70,H*.52,W*.78,H*.52+W*.08],outline=(40,60,180),width=7);d.line([W*.74,H*.62,W*.74,H*.74],fill=(40,60,180),width=7);d.line([W*.67,H*.66,W*.81,H*.66],fill=(40,60,180),width=7);d.line([W*.68,H*.82,W*.74,H*.74,W*.80,H*.82],fill=(40,60,180),width=7)
    else: # abstract
        im=Image.new('RGB',(W,H),(232,224,208));d=ImageDraw.Draw(im)
        for i in range(7):x,y,r_=rng.uniform(.15,.85)*W,rng.uniform(.15,.85)*H,rng.uniform(.12,.3)*W;c=[(196,92,60),(40,70,90),(222,170,80),(120,140,110)][i%4];d.ellipse([x-r_,y-r_,x+r_,y+r_],fill=c)
    im=im.resize((w,h),Image.LANCZOS);a=np.asarray(im).astype(np.float32);n=noise(1.6,200+k,n=256);n=cv2.resize(n,(w,h));return Image.fromarray(np.clip(a*(1+.05*n[...,None]),0,255).astype(np.uint8))
def flag(w,h):
    S=4;H=h*S;W=w*S;im=Image.new('RGB',(W,H),(214,12,24));d=ImageDraw.Draw(im);c=lambda x,y,r,f:d.ellipse([(x-r)*H,(y-r)*H,(x+r)*H,(y+r)*H],fill=f);c(.5,.5,.25,(250,248,246));c(.5625,.5,.2,(214,12,24));cx=.8208;p=[]
    for i in range(10):a=math.pi+i*math.pi/5;r=.125 if i%2==0 else .125*.381966;p.append(((cx+r*math.cos(a))*H,(.5+r*math.sin(a))*H))
    d.polygon(p,fill=(250,248,246));return im.resize((w,h),Image.LANCZOS)
def pictures():
    A=Image.new('RGB',(N,N),(230,226,216));d=ImageDraw.Draw(A);x=0
    def put(n,im,x,y):A.paste(im,(x,y));reg('resim',n,x,y,*im.size)
    for k in range(6):put(f'tablo{k}',landscape(250,180,k),(k%4)*256,(k//4)*186)
    put('bayrak',flag(255,170),512,190)
    # clock
    S=4;c=Image.new('RGB',(170*S,170*S),(90,60,36));q=ImageDraw.Draw(c);q.ellipse([4*S,4*S,166*S,166*S],fill=(248,244,232));C=85*S
    for i in range(60):a=i*math.pi/30;r=62 if i%5==0 else 70;q.line([C+math.cos(a)*r*S,C+math.sin(a)*r*S,C+math.cos(a)*76*S,C+math.sin(a)*76*S],fill=(30,26,24),width=(4 if i%5==0 else 1)*S)
    for i in range(12):a=(i+1)*math.pi/6-math.pi/2;text(q,(C+math.cos(a)*50*S,C+math.sin(a)*50*S),str(i+1),font(17*S,2),(30,26,24))
    put('saat',c.resize((170,170),Image.LANCZOS),770,190)
    # calendar with a leaf for the day
    c=Image.new('RGB',(150,220),(246,244,238));q=ImageDraw.Draw(c);q.rectangle([0,0,150,58],fill=(26,90,60));text(q,(75,20),'YURT',font(24,0),(250,240,210));text(q,(75,44),'TAKVİMİ',font(13,2),(250,240,210));q.rectangle([12,68,138,210],outline=(160,30,30),width=2);text(q,(75,120),'26',font(66,2),(180,20,24));text(q,(75,176),'ARALIK',font(20,2),(30,30,34));text(q,(75,196),'CUMARTESİ',font(13,6),(80,80,84));put('takvim',c,0,376)
    # price board of the kahvehane
    c=Image.new('RGB',(250,330),(34,58,46));q=ImageDraw.Draw(c);q.rectangle([4,4,245,325],outline=(180,140,90),width=6);text(q,(125,32),'FİYAT LİSTESİ',font(24,4),(244,236,210))
    for i,(a,b) in enumerate((('Çay','15'),('Duble çay','25'),('Türk kahvesi','50'),('Oralet','20'),('Ihlamur','30'),('Soda','25'),('Ayran','30'),('Su','10'),('Tost','90'))):yy=66+i*28;text(q,(20,yy),a,font(18,5),(240,236,222),'lm');text(q,(230,yy),b+' ₺',font(18,6),(250,214,120),'rm');q.line([20,yy+13,230,yy+13],fill=(64,90,76))
    put('fiyat',c,154,376)
    # blackboard of the café
    c=Image.new('RGB',(330,330),(30,32,34));q=ImageDraw.Draw(c);text(q,(165,34),'günaydın',font(36,4),(250,246,236));q.line([60,62,270,62],fill=(240,190,120),width=3)
    for i,(a,b) in enumerate((('Türk kahvesi','70'),('Latte','110'),('Filtre kahve','95'),('Sıcak çikolata','110'),('Limonata','90'),('Cheesecake','160'),('Tiramisu','150'),('Tost','120'))):yy=88+i*29;text(q,(24,yy),a,font(20,5),(238,236,230),'lm');text(q,(308,yy),b,font(20,0),(250,206,140),'rm')
    put('karatahta',c,408,376)
    # newspaper: front and inside
    for n,xx in(('gazete1',742),('gazete2',884)):
        c=Image.new('RGB',(140,200),(226,222,208));q=ImageDraw.Draw(c);rng=np.random.default_rng(len(n)+xx)
        if n=='gazete1':q.rectangle([6,6,134,30],fill=(176,24,28));text(q,(70,18),'İLÇE POSTASI',font(16,4),(250,248,240));text(q,(70,44),'Buğday',font(20,2),(30,28,28));text(q,(70,62),'yüz güldürdü',font(16,2),(30,28,28));q.rectangle([8,76,86,128],fill=(170,160,110));q.rectangle([8,76,86,100],fill=(150,180,200))
        else:text(q,(70,16),'SPOR',font(20,2),(20,90,50));q.rectangle([50,30,132,86],fill=(80,130,70))
        for col_ in range(3):
            for y in range(34 if n!='gazete1' else 80,194,4):
                x0=8+col_*43
                if n=='gazete1' and col_<2 and y<132:continue
                if n!='gazete1' and col_>0 and y<90:continue
                q.line([x0,y,x0+rng.integers(28,39),y],fill=(96,92,88))
        put(n,c,xx,376)
    # posters
    P=[('PAZAR','her salı',(214,60,40),(250,236,200)),('KONSER','cumartesi 20.00',(40,40,90),(250,200,90)),('KAYIP KEDİ','adı: Boncuk',(248,246,238),(40,40,44)),('OKUMA','YAZMA KURSU',(30,110,130),(250,250,240))]
    for i,(a,b,bg,fg) in enumerate(P):
        c=Image.new('RGB',(120,170),bg);q=ImageDraw.Draw(c);text(q,(60,26),a,fit(q,a,106,30,0),fg);text(q,(60,52),b,fit(q,b,106,16,2),fg)
        if i==2:q.ellipse([36,74,84,118],fill=(230,150,70));q.polygon([(38,88),(42,64),(56,78)],fill=(230,150,70));q.polygon([(82,88),(78,64),(64,78)],fill=(230,150,70));q.ellipse([48,90,54,98],fill=(30,60,30));q.ellipse([66,90,72,98],fill=(30,60,30));text(q,(60,140),'0555 000 00 00',font(13,2),fg)
        else:
            for j in range(5):q.rectangle([22+j*16,120-14-(j*37)%31,32+j*16,122],fill=fg)
            q.line([16,140,104,140],fg,2);q.line([26,150,94,150],fg,2)
        if i<3:put(f'afis{i}',c,742+i*124 if i<2 else 0,580 if i<2 else 600)
    # okey tiles
    CO=[(200,24,28),(24,24,28),(24,70,170),(216,150,10)];w,h=38,52
    for k in range(4):
        for n in range(13):
            c=Image.new('RGB',(w*3,h*3),(246,240,222));q=ImageDraw.Draw(c);text(q,(w*1.5,h*1.15),str(n+1),font(66,2),CO[k]);q.ellipse([w*1.5-15,h*2.2-15,w*1.5+15,h*2.2+15],outline=CO[k],width=8);put(f'okey{k}_{n}',c.resize((w,h),Image.LANCZOS),(n%26)*39+ (k%2)*507 if False else n*39+(k%2)*510,758+(k//2)*54)
    # playing cards back and a few faces
    c=Image.new('RGB',(60,86),(250,250,250));q=ImageDraw.Draw(c);q.rectangle([4,4,55,81],fill=(170,30,40))
    for i in range(0,60,6):q.line([4,4+i,4+i,4],fill=(230,190,190));q.line([55-i,81,55,81-i],fill=(230,190,190))
    put('kart',c,0,910)
    for i,(a,cc) in enumerate((('A',(20,20,24)),('7',(190,20,24)),('K',(20,20,24)),('10',(190,20,24)))):
        c=Image.new('RGB',(60,86),(250,250,248));q=ImageDraw.Draw(c);text(q,(14,14),a,font(18,2),cc);text(q,(30,46),'♠♥♣♦'[i],ImageFont.truetype(FT[6],38),cc);put(f'kart{i}',c,64+i*64,910)
    # backgammon board (tavla)
    c=Image.new('RGB',(190,190),(150,100,58));q=ImageDraw.Draw(c);q.rectangle([6,6,183,183],fill=(196,150,98));q.rectangle([91,0,99,190],fill=(120,76,42))
    for i in range(12):
        x0=8+i*14+(8 if i>5 else 0);cc=[(110,60,34),(232,208,166)][i%2];q.polygon([(x0,8),(x0+13,8),(x0+6.5,82)],fill=cc);q.polygon([(x0,182),(x0+13,182),(x0+6.5,108)],fill=[(110,60,34),(232,208,166)][1-i%2])
    put('tavla',c.resize((158,158),Image.LANCZOS),862,866)
    # labels
    L=[('ÇIKIŞ',(20,120,60),(250,250,250)),('AÇIK',(20,120,60),(250,250,250)),('SİGARA İÇİLMEZ',(250,250,250),(190,20,24)),('VERESİYE YOKTUR',(250,240,190),(150,20,20)),('PEŞİN',(20,60,140),(250,250,250)),('TAZE EKMEK',(222,120,20),(255,250,236)),('SICAK',(190,30,30),(255,240,200))]
    for i,(t,b,f) in enumerate(L):
        c=Image.new('RGB',(200,44),b);q=ImageDraw.Draw(c);q.rectangle([2,2,197,41],outline=f,width=2);text(q,(100,22),t,fit(q,t,180,26,0),f);put('yazi'+str(i),c,330+(i%2)*206 if i<4 else (150,347,541)[i-4],908+(i//2)*48 if i<4 else 712)
    save('resim',np.asarray(A),None,90)
def packets():
    A=Image.new('RGB',(N,N),(200,200,200));rng=np.random.default_rng(12)
    B=[('KIRMIZI','ÇAY',(180,20,28),(255,236,190),'tea'),('KARADAĞ','çay 1 kg',(20,90,50),(255,230,120),'tea'),('ŞENTAT','makarna',(24,60,150),(255,220,60),'pasta'),('ANADOLU','un 1 kg',(238,232,214),(150,40,30),'wheat'),('TARLA','pirinç',(230,240,230),(20,100,60),'rice'),('KÜP','şeker',(240,244,250),(30,80,170),'cube'),('PIRIL','çamaşır',(20,120,200),(255,255,255),'swirl'),('KÖPÜK','bulaşık',(250,190,20),(20,90,60),'swirl'),
       ('ÇITIR','bisküvi',(240,150,30),(90,40,20),'round'),('KAKAOLU','gofret',(90,46,28),(255,220,150),'bar'),('SÜTLÜ','çikolata',(110,40,120),(255,230,180),'bar'),('NEŞE','mısır gevreği',(250,210,50),(200,40,40),'round'),('BAHAR','bulgur',(200,150,80),(60,30,20),'wheat'),('KÖY','tarhana',(200,90,40),(255,240,210),'round'),('YILDIZ','tuz',(30,60,120),(255,255,255),'cube'),('FİDAN','mendil',(220,240,250),(40,140,180),'swirl')]
    def art(q,k,x,y,s,f,b):
        if k in('round','tea'):q.ellipse([x-s,y-s*.8,x+s,y+s*.8],fill=f);q.ellipse([x-s*.7,y-s*.55,x+s*.7,y+s*.55],fill=b if k=='tea' else tuple(int(v*.8) for v in f))
        elif k=='wheat':
            for i in range(7):q.ellipse([x-9+(i%2)*10,y-s+i*s*.26,x+1+(i%2)*10,y-s+i*s*.26+14],fill=f)
        elif k=='rice':
            for i in range(30):a,c=rng.uniform(-s,s),rng.uniform(-s*.6,s*.6);q.ellipse([x+a,y+c,x+a+9,y+c+4],fill=f)
        elif k=='cube':
            for i in range(3):q.rectangle([x-s+i*s*.65,y-s*.3+(i%2)*10,x-s+i*s*.65+s*.55,y+s*.3+(i%2)*10],fill=f)
        elif k=='swirl':
            for i in range(4):q.arc([x-s+i*8,y-s+i*8,x+s-i*8,y+s-i*8],20+i*40,250+i*40,fill=f,width=6)
        elif k=='pasta':
            for i in range(9):q.line([x-s,y-s*.5+i*7,x+s,y-s*.6+i*7+8],fill=f,width=4)
        else:q.rectangle([x-s,y-s*.35,x+s,y+s*.35],fill=f);[q.line([x-s+i*s*.5,y-s*.35,x-s+i*s*.5,y+s*.35],fill=b,width=3) for i in range(1,4)]
    for i,(a,b,bg,fg,k) in enumerate(B):
        w,h=124,170;c=Image.new('RGB',(w,h),bg);q=ImageDraw.Draw(c);q.rectangle([0,h*.70,w,h],fill=tuple(int(v*.82) for v in bg));q.rectangle([8,10,w-8,58],fill=fg);text(q,(w/2,34),a,fit(q,a,w-26,30,0),bg);art(q,k,w/2,92,30,fg,bg);text(q,(w/2,h*.85),b,fit(q,b,w-18,20,1),fg if sum(abs(p-v) for p,v in zip(bg,fg))>200 else (30,30,30));A.paste(c,((i%8)*128,(i//8)*174));reg('paket',f'kutu{i}',(i%8)*128,(i//8)*174,w,h)
    C=[('DOMATES','salça',(190,24,24),(255,240,200)),('BEZELYE','konserve',(30,120,50),(255,255,240)),('PORTAKAL','gazoz',(240,130,20),(255,255,255)),('ÇAĞLAYAN','soda',(20,130,90),(240,250,240)),('KOLA','serin',(120,16,24),(255,255,255)),('AYÇİÇEK','yağı',(250,200,40),(40,90,40)),('AYRAN','yayla',(240,246,250),(30,90,160)),('VİŞNE','suyu',(130,16,50),(255,230,220)),('BAL','çam',(230,160,40),(90,40,10)),('SÜT','günlük',(236,244,252),(30,80,170)),('TURŞU','ev usulü',(120,140,40),(255,250,220)),('SU','kaynak',(120,180,220),(255,255,255))]
    for i,(a,b,bg,fg) in enumerate(C):
        w,h=250,104;c=Image.new('RGB',(w,h),bg);q=ImageDraw.Draw(c);q.rectangle([0,8,w,13],fill=fg);q.rectangle([0,h-14,w,h-9],fill=fg)
        for o in(0,125):text(q,(o+62,44),a,fit(q,a,108,32,0),fg);text(q,(o+62,74),b,fit(q,b,100,17,1),fg)
        A.paste(c,((i%4)*256,352+(i//4)*108));reg('paket',f'teneke{i}',(i%4)*256,352+(i//4)*108,w,h)
    # crisps
    for i,(a,b,bg,fg) in enumerate((('ÇITÇIT','tuzlu',(214,40,36),(255,226,60)),('DALGA','baharatlı',(30,110,60),(255,240,120)),('ÇEREZ','fıstık',(30,60,150),(255,200,60)),('CIPSO','peynirli',(250,170,30),(170,20,30)))):
        w,h=150,196;c=Image.new('RGB',(w,h),bg);q=ImageDraw.Draw(c)
        for j in range(0,w,5):q.line([j,0,j,12],fill=tuple(min(255,int(v*1.25)) for v in bg));q.line([j,h-12,j,h],fill=tuple(min(255,int(v*1.25)) for v in bg))
        q.ellipse([12,30,w-12,98],fill=fg);text(q,(w/2,64),a,fit(q,a,w-44,34,0),bg)
        for j in range(5):q.ellipse([20+j*20,112+8*(j%2),62+j*20,146+8*(j%2)],fill=(240,190,80),outline=(200,140,40),width=2)
        text(q,(w/2,170),b,font(18,1),fg);A.paste(c,(i*154,680));reg('paket',f'cips{i}',i*154,680,w,h)
    # book spines
    x=620
    for i in range(22):
        w=int(rng.integers(13,24));bg=tuple(int(v) for v in rng.choice([(120,30,34),(30,50,90),(34,80,60),(200,180,140),(60,44,40),(170,110,40),(90,90,100)]));c=Image.new('RGB',(w,196),bg);q=ImageDraw.Draw(c);f=(236,214,150) if sum(bg)<380 else (60,40,30);q.rectangle([0,14,w,18],fill=f);q.rectangle([0,170,w,174],fill=f);t=Image.new('L',(140,w),0);ImageDraw.Draw(t).text((70,w/2),['MASALLAR','ROMAN','TARİH','ŞİİR','ANSİKLOPEDİ','BAHÇE','ÖYKÜLER'][i%7],font=font(max(8,w*.55),4),fill=255,anchor='mm');t=t.rotate(90,expand=True);c.paste(Image.new('RGB',t.size,f),(0,28),t);A.paste(c,(x,680));x+=w
    reg('paket','kitap',620,680,x-620,196)
    # crate label, eggs, magazine
    for i,(a,bg,fg) in enumerate((('dergi',(210,70,90),(255,255,255)),('bulmaca',(40,120,190),(255,240,120)),('defter',(60,60,70),(230,230,230)))):
        c=Image.new('RGB',(100,136),bg);q=ImageDraw.Draw(c);text(q,(50,22),a,fit(q,a,86,26,0),fg);q.rectangle([10,40,90,126],fill=tuple(int(v*.7+60) for v in bg));q.ellipse([26,52,74,112],fill=fg);A.paste(c,(i*104,882));reg('paket',a,i*104,882,100,136)
    save('paket',np.asarray(A),None,90)
def main():
    pictures();packets();json.dump(R,open('out/tex/regions.json','w'))
