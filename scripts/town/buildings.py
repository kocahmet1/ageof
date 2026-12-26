from parts import *
PASTEL=[(236,222,192),(230,198,168),(218,210,194),(240,230,208),(196,212,188),(188,206,216),(226,180,148),(236,208,146),(212,190,178),(242,234,222),(206,174,152),(232,192,186),(246,224,170),(204,196,176),(222,164,130)]
TILES=[(176,108,80),(168,100,74),(184,118,88),(158,98,76),(188,122,92),(170,110,86),(152,96,78),(180,112,80)]
_shopi=[0]
def nextshop():
    _shopi[0]=(_shopi[0]+1)%len(atlas.SHOPS);return SHOPSEQ[_shopi[0]]
SHOPSEQ=list(np.random.default_rng(11).permutation(len(atlas.SHOPS)))
def roofz(x,y,w,d,ov,ze,sl):
    r=min(w+2*ov,d+2*ov)/2;return ze+sl*min(x+ov,w+ov-x,y+ov,d+ov-y,r)
def body(m,w,d,z0,z1,col,seed,age,mat=PLASTER):   # hidden sides
    with m.fnx(0,0):rects(m,[(0,d,z0,z1)],0,col,mat,seed,age)
    with m.fny(0,0):rects(m,[(0,w,z0,z1)],0,col,mat,seed,age)
def upper_face(m,W,zs,fh,pat,rng,col,seed,age,trim,rail,railc,st):
    """facade of the upper floors: zs = floor base heights"""
    nb=len(pat);bw=(W-.5)/nb;ops=[];jobs=[];z0,z1=zs[0],zs[-1]+fh;dep=.16;fr=st['fr'];wh=st.get('wh',1.35);ww=st.get('ww',1.8)
    for fi,z in enumerate(zs):
        i=0
        while i<nb:
            t=pat[i];a=.25+i*bw;b=a+bw
            if t=='B' and fi==0 and st.get('nob1'):t='W'
            if t=='W':
                q=min(bw-.8,ww);c=(a+b)/2;o=(c-q/2,c+q/2,z+.92,z+.92+wh);ops.append(o);jobs.append(('win',o))
                if rng.random()<.16 and not(fi==0 and st.get('nob1')):jobs.append(('ac',c-q/2+rng.uniform(0,max(.05,q-.9)),z+.18))
            elif t=='w':
                c=(a+b)/2;o=(c-.38,c+.38,z+1.4,z+2.15);ops.append(o);jobs.append(('win1',o))
            elif t=='V':   # two narrow windows
                for c in(a+bw*.3,a+bw*.7):o=(c-.45,c+.45,z+.92,z+.92+wh);ops.append(o);jobs.append(('win',o))
            elif t=='B':
                j=i
                while j+1<nb and pat[j+1]=='B':j+=1
                bb=.25+(j+1)*bw;pd=st['pd'];cl=rng.random()<st.get('closed',.16)
                for k in range(i,j+1):
                    ka=.25+k*bw;dr=rng.random()<.5;q=min(bw-1.75,1.5)
                    dx=ka+.40 if dr else ka+bw-.40-.85;o=(dx,dx+.85,z+.06,z+.92+wh);ops.append(o);jobs.append(('door',o))
                    if q>.5:
                        wx=dx+.95 if dr else dx-.10-q;o=(wx,wx+q,z+.92,z+.92+wh);ops.append(o);jobs.append(('win',o))
                jobs.append(('bal',a+.12,bb-.12,z,pd,cl));i=j
            i+=1
    wall(m,0,W,z0,z1,ops,col,st.get('mat',PLASTER),seed,age,dep)
    for J in jobs:
        if J[0]in('win','win1'):
            a,b,c,d=J[1];window(m,a,b,c,d,rng,dep,fr=fr if rng.random()<.86 else pick(rng,[WHITE,(120,76,44),(150,150,150)]),shut=rng.uniform(.2,.75) if rng.random()<st.get('shut',.16) else 0,top=st.get('top',False),div=1 if J[0]=='win1' else None)
        elif J[0]=='door':
            a,b,c,d=J[1];door(m,a,b,d,rng,glass=True,c=c,dep=dep);rects(m,[(a,b,c,c+.75)],-dep+.055,fr)
        elif J[0]=='ac':ac(m,J[1],J[2])
        else:
            _,a,b,z,pd,cl=J;balcony(m,a,b,z,pd,rng,'closed' if cl else rail,trim if st.get('balt',True) else col,railc,seed,age,fh=fh,slabc=st.get('slab'))
    if st.get('bands',True):
        for z in zs+([z1-.12] if st.get('topband',True) else []):m.box(0,0,z-.20,W,.045,z+.05,trim,SMOOTHPL,seed,age*.8,f='XxYZz')
    if st.get('pil'):
        for u in(0,W-.35):m.box(u,0,z0,u+.35,.05,z1,trim,SMOOTHPL,seed,age*.8,f='XxY')
    if rng.random()<.8:
        u=rng.choice([.10,W-.10]);m.beam((u,.09,z0),(u,.09,z1-.05),.05,pick(rng,[(214,212,204),(150,150,150),(170,120,90)]),n=6)
def apartment(m,w,d,nf,rng,col=None,trim=None,shopY=True,shopX=False,roof='hip',sideX='full',over=1.0,rail=None,age=None,patY=None,patX=None,fh=2.85,st=None,open_=True,tile=None,roofst=True,overX=0.):
    col=col or vary(rng,pick(rng,PASTEL),7);seed=rng.random();age=rng.uniform(.35,.95) if age is None else age
    trim=trim or pick(rng,[(240,236,226),(206,196,180),tuple(int(v*.78) for v in col),(178,96,70),(244,240,232),(120,132,140),(150,84,60)])
    S=dict(fr=pick(rng,[WHITE,WHITE,WHITE,(122,78,46),(168,170,172)]),pd=float(rng.uniform(1.05,1.35)),bands=rng.random()<.62,pil=rng.random()<.25,nob1=(shopY or shopX) and over>0,wh=1.35,ww=float(rng.choice([1.5,1.8,2.1])),top=rng.random()<.3)
    if st:S.update(st)
    rail=rail or pick(rng,['iron','iron','solid','mixed','ironh','panel']);railc=pick(rng,RAILC) if rail!='panel' else pick(rng,[(190,170,60),(90,150,110),(180,190,190),(190,110,60)])
    shops=shopY or shopX;zg=3.45 if shops else .75;zs=[zg+i*fh for i in range(nf-1 if shops else nf)];top=zs[-1]+fh;ov=over if shopY else 0.;ox=overX if shopX else 0.
    # ground floor
    if shops:
        gy=d-ov;gx=w-ox
        body(m,gx,gy,0,zg,(190,182,168),seed,age);
        if ov>0 or ox>0:m.quad((0,0,zg),(w,0,zg),(w,d,zg),(0,d,zg),(190,184,172),SMOOTHPL)
        with m.fy(0,gy):
            if shopY:
                ent=1.5;k=max(1,round((gx-ent)/4.6));sw=(gx-ent)/k;e=int(rng.integers(0,k+1));u=0.
                for i in range(k+1):
                    if i==e:
                        wall(m,u,u+ent,0,zg,[(u+.2,u+ent-.2,0,2.4)],(200,192,178),SMOOTHPL,seed,age,.3);door(m,u+.2,u+ent-.2,2.4,rng,glass=True,dep=.3);u+=ent
                        if ov<=0:m.box(u-ent+.05,0,2.55,u-.05,.7,2.68,(200,196,186))
                    if i<k:shopfront(m,u,u+sw,zg,rng,nextshop(),open_=rng.random()<.86 if open_ else False,over=ov,aw=rng.random()<.72);u+=sw
            else:rects(m,[(0,gx,0,zg)],0,col,PLASTER,seed,age)
        with m.fx(gx,gy):
            if shopX:
                k=max(1,round(gy/4.6));sw=gy/k
                for i in range(k):shopfront(m,i*sw,(i+1)*sw,zg,rng,nextshop(),open_=rng.random()<.8,over=ox,aw=rng.random()<.72)
            else:
                ops=[(gy*.25-.7,gy*.25+.7,1.3,2.5),(gy*.7-.7,gy*.7+.7,1.3,2.5)] if sideX!='blind' else []
                wall(m,0,gy,0,zg,ops,col if sideX!='brick' else (176,92,62),PLASTER if sideX!='brick' else BRICK,seed,age)
                for o in ops:window(m,*o,rng,grille=True)
    else:
        for fr,W in((m.fy(0,d),w),(m.fx(w,d),d)):
            with fr:rects(m,[(0,W,0,zg)],0,(150,140,126),CONC,seed,age);m.box(0,0,zg-.10,W,.05,zg,(190,182,170),f='XxYZ')
        body(m,w,d,0,zg,(150,140,126),seed,age)
    body(m,w,d,zg,top,col if rng.random()<.5 else (170,100,72),seed,age,PLASTER)
    # upper faces
    PY={2:['WB','BW','WW'],3:['WBW','BWB','BWW'],4:['WBBW','BWWB','WBWB'],5:['WBWBW','BWWWB','WBBBW'],6:['WBWWBW','BWBBWB']}
    n=max(2,min(6,round((w-.5)/3.1)));pat=patY or pick(rng,PY[n])
    with m.fy(0,d):upper_face(m,w,zs,fh,pat,rng,col,seed,age,trim,rail,railc,S)
    n=max(2,min(6,round((d-.5)/3.1)))
    with m.fx(w,d):
        if patX or sideX=='full':
            S2=dict(S);S2['nob1']=shopX and ox>0;upper_face(m,d,zs,fh,patX or pick(rng,PY[n]),rng,col,seed+.31,age,trim,rail,railc,S2)
        elif sideX=='sparse':
            S2=dict(S,bands=S['bands'],pil=False);p=list(' '*n);p[int(rng.integers(n))]='w';p[int(rng.integers(n))]='W';upper_face(m,d,zs,fh,''.join(p),rng,col,seed+.31,age,trim,rail,railc,S2)
        else:
            c2,mt=((176,92,62),BRICK) if sideX=='brick' else((178,172,162),PLASTER);rects(m,[(0,d,zg,top)],0,c2,mt,seed,min(1.,age+.2))
            if sideX=='brick':
                for z in zs+[top]:m.box(0,0,z-.35,d,.03,z,(168,162,152),CONC,seed,.7,f='XxYZz')
                for u in(0,d/2-.18,d-.36):m.box(u,0,zg,u+.36,.03,top,(168,162,152),CONC,seed+.2,.7,f='XxY')
            for z in zs:
                if rng.random()<.55:window(m,d*.62,d*.62+.6,z+1.4,z+2.0,rng,dep=-.03,sill=False,div=1)
            if rng.random()<.6:dish(m,d*rng.uniform(.15,.5),.35,zs[-1]+rng.uniform(0,1.5),.45,az=150)
    # gas pipe
    if rng.random()<.6:
        with m.fy(0,d-ov):m.beams([(.2,.10,zg-.12 if not shops else zg-.05),(w*.5,.10,.3)],[(w-.2,.10,zg-.12 if not shops else zg-.05),(w*.5,.10,zg-.1)],.028,(236,190,30),n=5)
    if not shops:
        e=w/2 if len(pat)%2 else (w-.5)/len(pat)*(len(pat)//2)+.25
        with m.fy(0,d):
            m.quad((e-.75,.02,0),(e+.75,.02,0),(e+.75,.02,2.45),(e-.75,.02,2.45),(60,58,56),GLASS,seed=.2,par=0.);rects(m,[(e-.75,e-.67,0,2.45),(e+.67,e+.75,0,2.45),(e-.75,e+.75,2.37,2.45),(e-.04,e+.04,0,2.45)],.05,(130,60,40));m.box(e-1.1,0,2.55,e+1.1,1.2,2.70,(206,200,188),f='XxYZz');m.boxes([(e-1,0,0,e+1,.9,.16),(e-1,0,0,e+1,.6,.32)],(180,176,168),CONC)
    top_z(m,w,d,top,rng,roof,seed,age,tile,roofst,trim)
    return top
def top_z(m,w,d,top,rng,roof,seed,age,tile=None,stuff=True,trim=(230,226,216)):
    tc=tile or vary(rng,pick(rng,TILES),2.5);ms=min(w,d)
    if roof=='hip':
        h=ms/2*rng.uniform(.40,.48);ov=.55;zr,sl,ze=m.hip(0,0,w,d,top,h,ov,tc,seed,age);Z=lambda x,y:roofz(x,y,w,d,ov,ze,sl)
        if not stuff:return
        for _ in range(int(rng.integers(2,5))):
            x,y=rng.uniform(.18,.82)*w,rng.uniform(.22,.55)*d;chimney(m,x,y,Z(x,y)-.25,rng.uniform(1.0,1.6),rng.uniform(.4,.62),pick(rng,[(200,184,162),(176,92,62),(214,206,190)]),pick(rng,[PLASTER,BRICK,PLASTER]),rng)
        k=int(rng.integers(0,4)) if w>9 else int(rng.integers(0,3))
        for i in range(k):
            x=(i+.5+rng.uniform(-.12,.12))*w/max(k,1);y=d*rng.uniform(.66,.74)
            if 1.6<x<w-1.2:solar(m,x,y,Z(x,y)-.12,rng)
        for _ in range(int(rng.integers(1,5))):x,y=rng.uniform(.12,.9)*w,rng.uniform(.5,.92)*d;dish(m,x,y,Z(x,y)-.1,rng.choice([.38,.45,.6]),az=70,pole=.6)
        if rng.random()<.5:x,y=rng.uniform(.3,.7)*w,d*.5;antenna(m,x,y,Z(x,y)-.1,rng.uniform(1.8,2.8),rng.uniform(0,90))
    elif roof=='gable':
        ax=0 if w>=d else 1;h=ms/2*rng.uniform(.42,.52);m.gable(0,0,w,d,top,h,.5,tc,seed,age,ax=ax,wall=((186,120,90) if rng.random()<.35 else (214,204,188),BRICK if rng.random()<.35 else PLASTER,seed,age));sl=h/(ms/2)
        Z=lambda x,y:top+h-sl*abs((y-d/2) if ax==0 else (x-w/2))
        if not stuff:return
        for _ in range(int(rng.integers(1,4))):x,y=rng.uniform(.2,.8)*w,rng.uniform(.25,.55)*d;chimney(m,x,y,Z(x,y)-.25,rng.uniform(1.,1.5),rng=rng)
        for _ in range(int(rng.integers(1,4))):x,y=rng.uniform(.12,.9)*w,rng.uniform(.5,.92)*d;dish(m,x,y,Z(x,y)-.1,rng.choice([.38,.45,.6]),az=70,pole=.6)
        if rng.random()<.6 and w>7:x,y=w*rng.uniform(.35,.65),d*.72;solar(m,x,y,Z(x,y)-.12,rng)
    else:   # flat terrace, columns waiting for the next floor
        m.box(-.15,-.15,top-.18,w+.15,d+.15,top+.02,(196,190,178),CONC,seed,.8);ph=.75
        P=[(0,0,top,w,.14,top+ph),(0,d-.14,top,w,d,top+ph),(0,0,top,.14,d,top+ph),(w-.14,0,top,w,d,top+ph)];un=roof=='flatun'
        if not un:m.boxes(P,trim,PLASTER,seed,min(1,age+.1));m.boxes([(-.04,d-.18,top+ph,w+.04,d+.04,top+ph+.05),(w-.18,-.04,top+ph,w+.04,d+.04,top+ph+.05)],(214,208,196))
        if not stuff:return
        nx,ny=max(2,round(w/3.8))+1,max(2,round(d/3.8))+1
        if un or rng.random()<.5:
            for x in np.linspace(.2,w-.2,nx):
                for y in np.linspace(.2,d-.2,ny):
                    if un or (x<.3 or x>w-.3 or y<.3 or y>d-.3):rebar(m,x,y,top,rng.uniform(.7,1.1),rng=rng)
        if un:
            for q in range(3):
                a=rng.uniform(0,.6)*w;m.box(a,d-.2,top,min(w,a+rng.uniform(1.5,3.5)),d,top+rng.uniform(.4,1.4),(182,92,60),BRICK,seed+q*.1)
            for q in range(3):m.cbox(rng.uniform(.2,.8)*w,rng.uniform(.2,.7)*d,top,1.1,.8,rng.uniform(.5,1.0),(186,96,62),BRICK,seed=rng.random())
        sx,sy=w*.18,d*.16;m.box(sx,sy,top,sx+2.6,sy+3.0,top+2.35,(206,198,184),PLASTER,seed,age);m.box(sx-.2,sy-.2,top+2.35,sx+2.8,sy+3.2,top+2.5,(180,174,164),CONC)
        with m.fy(sx,sy+3.0,top):door(m,.8,1.65,1.95,rng,dep=-.03,col=(90,110,120))
        solar(m,w*.68,d*.42,top,rng,n=int(rng.integers(2,4)));
        if rng.random()<.8:watertank(m,sx+3.6,sy+.9,top,rng)
        for _ in range(int(rng.integers(2,5))):dish(m,rng.uniform(.1,.92)*w,rng.uniform(.55,.93)*d,top,rng.choice([.4,.5,.7]),az=70,pole=.6)
        if rng.random()<.8:
            y=d*.78;m.beams([(w*.2,y,top),(w*.85,y,top)],[(w*.2,y,top+1.9),(w*.85,y,top+1.9)],.03,(130,130,130));laundry(m,w*.2,w*.85,y,top+1.8,rng,(.5,1.2))
        if rng.random()<.5:antenna(m,w*.5,d*.2,top,2.6,rng.uniform(0,90))
WOODC=[(92,60,38),(74,50,34),(110,74,48),(64,46,36)]
def old2(m,w,d,rng,col=None,cumba='full',age=None,ground=None,tile=None,shopY=False):
    """old two-storey timber framed house with projecting upper floor"""
    col=col or pick(rng,[(238,230,212),(226,206,170),(196,212,220),(232,196,170),(214,190,150),(240,236,226)]);seed=rng.random();age=rng.uniform(.6,.98) if age is None else age;wc=pick(rng,WOODC);zg=2.75;fh=2.85;top=zg+fh;pj=.85
    gm=ground or pick(rng,[RUBBLE,RUBBLE,PLASTER]);gc=(176,164,146) if gm==RUBBLE else vary(rng,col,8)
    body(m,w,d,0,zg,gc,seed,age,gm);body(m,w,d,zg,top,col,seed,age)
    nb=max(2,round(w/2.0));bw=w/nb;di=int(rng.integers(0,nb))
    with m.fy(0,d):
        if shopY:
            k=max(1,round(w/4.2))
            for i in range(k):shopfront(m,i*w/k,(i+1)*w/k,zg,rng,nextshop(),signh=.62,aw=True)
        else:
            ops=[];J=[]
            for i in range(nb):
                c=(i+.5)*bw
                if i==di:ops.append((c-.7,c+.7,0,2.2));J.append(0)
                elif rng.random()<.8:ops.append((c-.38,c+.38,1.05,2.05));J.append(1)
                else:continue
            wall(m,0,w,0,zg,ops,gc,gm,seed,age,.28)
            for o,j in zip(ops,J):
                if j==0:door(m,*o[:2],o[3],rng,col=pick(rng,[(110,66,38),(60,96,120),(70,110,80),(90,54,34)]),dep=.28)
                else:window(m,*o,rng,dep=.28,fr=wc,grille=True,div=1)
        cs=[(0,w)] if cumba=='full' else [(w*.28,w*.72)] if cumba=='center' else []
    def tw(W,frm,windows=True,top=top,wt=2.32):
        with frm:
            k=max(1,round(W/1.45));q=W/k;ops=[];
            for i in range(k):
                if windows and rng.random()<.92:c=(i+.5)*q;ops.append((c-.40,c+.40,zg+.72,zg+wt))
            wall(m,0,W,zg,top,ops,col,PLASTER,seed,age,.10)
            for o in ops:
                window(m,*o,rng,dep=.10,fr=pick(rng,[(236,232,222),wc]) if age>.8 else (238,234,226),top=True,div=2,fw=.06)
                if rng.random()<.35:sc=pick(rng,[(70,96,74),(100,66,42),(80,60,46)]);m.boxes([(o[0]-.36,.03,o[2],o[0]-.03,.07,o[3]),(o[1]+.03,.03,o[2],o[1]+.36,.07,o[3])],sc,WOOD,seed,.08,f='XxYZ')
            t=.065;us=sorted({0.07,W-.07}|{(i)*q for i in range(1,k)});B=[(u-t,0,zg,u+t,.035,top) for u in us]+[(0,0,zg-.02,W,.05,zg+.14),(0,0,zg+.60,W,.03,zg+.68),(0,0,zg+wt+.04,W,.035,zg+wt+.13),(0,0,top-.14,W,.04,top)]
            m.boxes(B,wc,WOOD,seed,.3,f='XxYZz')
            if k>1:
                P0=[];P1=[]
                for u,s in((.07,1),(W-.07,-1)):P0.append((u,.018,zg+.62));P1.append((u+s*q*.42,.018,zg+.14))
                m.beams(P0,P1,.045,wc,WOOD)
    if cumba=='full':
        m.box(0,d,zg-.12,w,d+pj,zg,wc,WOOD,f='XxYZz');tw(w,m.fy(0,d+pj));tw(d+pj,m.fx(w,d+pj));body(m,w,d+pj,zg,top,col,seed,age);m.beams([(u,d+.02,zg-.95) for u in np.linspace(.1,w-.1,nb+1)],[(u,d+pj-.06,zg-.08) for u in np.linspace(.1,w-.1,nb+1)],.06,wc,WOOD);D=d+pj
    else:
        tw(w,m.fy(0,d),cumba!='center');tw(d,m.fx(w,d));D=d
        if cumba=='center':
            a,b=w*.26,w*.74;m.box(a,d,zg-.12,b,d+pj,zg,wc,WOOD,f='XxYZz')
            with m.at(a,0):tw(b-a,m.fy(0,d+pj),top=top-.42,wt=2.18);tw(pj,m.fx(b-a,d+pj),False,top=top-.42,wt=2.18)
            m.beams([(u,d+.02,zg-.95) for u in np.linspace(a+.1,b-.1,3)],[(u,d+pj-.06,zg-.08) for u in np.linspace(a+.1,b-.1,3)],.06,wc,WOOD)
            with m.fy(0,d):
                for c in(a*.5,(b+w)/2):window(m,c-.4,c+.4,zg+.72,zg+2.32,rng,dep=-.03,fr=wc,top=True,div=2)
    with m.fx(w,d):
        ops=[(d*.3-.38,d*.3+.38,1.05,2.05),(d*.72-.38,d*.72+.38,1.05,2.05)] if rng.random()<.8 else [];wall(m,0,d,0,zg,ops,gc,gm,seed+.2,age,.25)
        for o in ops:window(m,*o,rng,dep=.25,fr=wc,grille=True,div=1)
    tc=tile or vary(rng,pick(rng,[(158,98,74),(150,92,72),(166,106,80),(146,94,76)]),2.5);h=min(w,D)/2*.44;ov=.8 if cumba!='center' else 1.25;zr,sl,ze=m.hip(0,0,w,D,top,h,ov,tc,seed,min(1,age+.15),fascia=tuple(int(q*1.1) for q in wc),th=.16);Z=lambda x,y:roofz(x,y,w,D,ov,ze,sl)
    for _ in range(int(rng.integers(1,3))):x,y=rng.uniform(.2,.8)*w,rng.uniform(.25,.5)*D;chimney(m,x,y,Z(x,y)-.25,rng.uniform(1.0,1.5),.55,rng=rng,mat=pick(rng,[BRICK,PLASTER]),col=pick(rng,[(176,92,62),(206,196,180)]))
    if rng.random()<.75:x,y=rng.uniform(.2,.85)*w,D*.8;dish(m,x,y,Z(x,y)-.1,.45,az=70)
    return top
def house2(m,w,d,rng,col=None,age=None,roof=None,stair=True,stuff=True):
    """plain two-storey family house, full-width balcony, outside stair on +x"""
    col=col or vary(rng,pick(rng,PASTEL+[(150,196,206),(170,206,170),(236,176,140)]),7);seed=rng.random();age=rng.uniform(.45,.95) if age is None else age;zg=.35;fh=2.75;zs=[zg,zg+fh];top=zg+2*fh;fr=pick(rng,[WHITE,(122,78,46),(230,226,214)]);trim=pick(rng,[(240,236,226),(180,100,72),(120,140,150)])
    for f_,W in((m.fy(0,d),w),(m.fx(w,d),d)):
        with f_:m.box(0,0,0,W,.06,zg,(158,150,138),CONC,seed,.7,f='XxYZ')
    body(m,w,d,0,top,col,seed,age);nb=max(2,round((w-.4)/2.7));bw=(w-.4)/nb;dk=int(rng.integers(nb))
    with m.fy(0,d):
        ops=[];J=[]
        for f in(0,1):
            z=zs[f]
            for i in range(nb):
                c=.2+(i+.5)*bw
                if i==(dk if f==0 else nb-1):o=(c-.48,c+.48,z,z+2.15);J.append(('d',o))
                else:q=min(bw-.8,1.5);o=(c-q/2,c+q/2,z+.85,z+2.1);J.append(('w',o))
                ops.append(o)
        wall(m,0,w,zg,top,ops,col,PLASTER,seed,age)
        for t,o in J:
            if t=='w':window(m,*o,rng,fr=fr,grille=o[2]<2 and rng.random()<.7)
            else:door(m,o[0],o[1],o[3],rng,col=pick(rng,[(120,70,40),(70,110,130),(236,232,224)]),c=o[2])
        balcony(m,0.,w,zs[1],1.35,rng,pick(rng,['iron','ironh','solid','iron']),trim,pick(rng,RAILC),seed,age,fh=fh);m.boxes([(u-.09,1.12,0,u+.09,1.30,zs[1]-.17) for u in(.12,w/2,w-.12)],(204,198,186),CONC,seed,.6,f='XxYy')
    with m.fx(w,d):
        ops=[(d*.28-.6,d*.28+.6,zs[f]+.85,zs[f]+2.1) for f in(0,1)]+[(d*.72-.45,d*.72+.45,zs[0]+.85,zs[0]+2.1)];wall(m,0,d,zg,top,ops,col,PLASTER,seed+.2,age)
        for o in ops:window(m,*o,rng,fr=fr,grille=o[2]<2)
    if stair:
        n=14;R=zs[1]/n;T=.30;y0=d+1.1
        m.boxes([(w,y0-(i+1)*T,max(0,i*R-.25),w+1.0,y0-i*T,(i+1)*R) for i in range(n)],(196,190,178),CONC,seed,.6);m.box(w,y0-n*T-1.1,zs[1]-.18,w+1.0,y0-n*T,zs[1],(196,190,178),CONC)
        m.beams([(w+.95,y0,1.0),(w+.95,y0-n*T,zs[1]+1.)],[(w+.95,y0-n*T,zs[1]+1.0),(w+.95,y0-n*T-1.1,zs[1]+1.0)],.025,(70,72,76));m.beams([(w+.95,y0-i*T,i*R) for i in range(0,n+1,2)],[(w+.95,y0-i*T,i*R+1.0) for i in range(0,n+1,2)],.016,(70,72,76))
    top_z(m,w,d,top,rng,roof or pick(rng,['hip','gable','flat','hip']),seed,age,stuff=stuff);return top
def house1(m,w,d,rng,col=None,age=None,roof=None,porch=None,tile=None):
    """single storey village-town house"""
    col=col or pick(rng,[(244,242,234),(240,234,218),(170,204,220),(236,214,176),(196,216,190),(230,190,160),(246,244,238),(150,190,206)]);seed=rng.random();age=rng.uniform(.4,.95) if age is None else age;zg=.3;H=rng.uniform(2.6,2.9);top=zg+H;fr=pick(rng,[WHITE,(110,72,44),(60,110,140),(74,120,84)]);nb=max(2,round(w/2.5));bw=w/nb;dk=int(rng.integers(nb))
    base=pick(rng,[(120,118,112),(150,140,126),(96,120,140),(130,92,70)])
    body(m,w,d,0,top,col,seed,age)
    with m.fy(0,d):
        ops=[];J=[]
        for i in range(nb):
            c=(i+.5)*bw
            if i==dk:o=(c-.48,c+.48,zg,zg+2.1);J.append(('d',o))
            else:o=(c-.55,c+.55,zg+.85,zg+2.05);J.append(('w',o))
            ops.append(o)
        wall(m,0,w,0,top,ops,col,PLASTER,seed,age,.2);m.box(0,0,0,w,.05,.55,base,SMOOTHPL,seed,.7,f='XxYZ')
        for t,o in J:
            if t=='w':
                window(m,*o,rng,dep=.2,fr=fr,grille=rng.random()<.45,top=rng.random()<.5);
                if rng.random()<.45:rects(m,[(o[0]-.13,o[0],o[2]-.1,o[3]+.13),(o[1],o[1]+.13,o[2]-.1,o[3]+.13),(o[0]-.13,o[1]+.13,o[3],o[3]+.13)],.012,base)
                if rng.random()<.4:
                    for q in range(3):pot(m,o[0]+.2+q*.35,.03,o[2]+.02,rng,r=.08,h=.14,g=.16)
            else:door(m,o[0],o[1],o[3],rng,col=pick(rng,[(120,70,40),(60,110,140),(70,120,84),(150,60,44)]),dep=.2,c=o[2]);m.boxes([(o[0]-.2,0,0,o[1]+.2,.75,.15),(o[0]-.2,0,0,o[1]+.2,.42,.3)],(176,170,160),CONC)
    with m.fx(w,d):
        k=max(1,round(d/3));ops=[((i+.5)*d/k-.5,(i+.5)*d/k+.5,zg+.85,zg+2.05) for i in range(k) if rng.random()<.75];wall(m,0,d,0,top,ops,col,PLASTER,seed+.2,age,.2);m.box(0,0,0,d,.05,.55,base,SMOOTHPL,seed,.7,f='XxYZ')
        for o in ops:window(m,*o,rng,dep=.2,fr=fr,grille=rng.random()<.4)
    porch=rng.random()<.45 if porch is None else porch
    if porch:
        pd=2.0;tc=pick(rng,[(150,152,150),(120,80,60),(170,60,50)]);m.quad((-.1,d,top-.12),(w*.62,d,top-.12),(w*.62,d+pd,top-.62),(-.1,d+pd,top-.62),tc,CORR,[(0,0),(w*.62,0),(w*.62,pd),(0,pd)],seed,.4);m.beams([(u,d+pd-.1,0) for u in(0.05,w*.31,w*.60)],[(u,d+pd-.1,top-.62) for u in(.05,w*.31,w*.60)],.055,pick(rng,WOODC),WOOD);m.beam((-.05,d+pd-.1,top-.66),(w*.61,d+pd-.1,top-.66),.05,pick(rng,WOODC),WOOD)
    r=roof or pick(rng,['hip','gable','gable','gable','flat1']);tc=tile or vary(rng,pick(rng,TILES),2.5);ms=min(w,d);ax=0 if w>=d else 1
    if r=='hip':h=ms/2*.48;ov=.5;zr,sl,ze=m.hip(0,0,w,d,top,h,ov,tc,seed,min(1,age+.1));Z=lambda x,y:roofz(x,y,w,d,ov,ze,sl)
    elif r=='gable':h=ms/2*rng.uniform(.48,.58);m.gable(0,0,w,d,top,h,.45,tc,seed,min(1,age+.1),ax=ax,wall=(col,PLASTER,seed,age),fascia=(150,120,90) if rng.random()<.5 else (220,214,200));Z=lambda x,y:top+h-h/(ms/2)*abs((y-d/2) if ax==0 else (x-w/2))
    else:
        m.box(-.35,-.35,top,w+.35,d+.35,top+.2,(188,180,166),CONC,seed,.9);Z=lambda x,y:top+.2
        if rng.random()<.6:laundry(m,w*.15,w*.85,d*.6,top+2.0,rng);m.beams([(w*.15,d*.6,top),(w*.85,d*.6,top)],[(w*.15,d*.6,top+2.05),(w*.85,d*.6,top+2.05)],.03,(130,130,130))
    for _ in range(int(rng.integers(1,3))):x,y=rng.uniform(.2,.8)*w,rng.uniform(.25,.5)*d;chimney(m,x,y,Z(x,y)-.25,rng.uniform(.9,1.3),.45,rng=rng,mat=pick(rng,[BRICK,PLASTER]),col=pick(rng,[(176,92,62),(206,196,180)]))
    if rng.random()<.8:x,y=rng.uniform(.15,.85)*w,d*rng.uniform(.7,.95);dish(m,x,y,Z(x,y)-.1,rng.choice([.4,.5]),az=70)
    if rng.random()<.45 and w>7:x,y=w*rng.uniform(.3,.6),d*.72;solar(m,x,y,Z(x,y)-.12,rng)
    return top
def archpoly(m,u,z,w,h,n,col,mat=DIFF,pt=.0,seed=0.,par=0.,k=10):
    r=w/2;zs=z+h-r*(1+pt);t=np.linspace(0,np.pi,k+1);X=np.cos(t)*r;Zv=np.sin(t)*r*(1+pt);P=[(u+r,z)]+[(u+x,zs+q) for x,q in zip(X,Zv)]+[(u-r,z)]
    c=(u,zs);T=[];U=[]
    for a,b in zip(P,P[1:]+P[:1]):T.append([(c[0],n,c[1]),(a[0],n,a[1]),(b[0],n,b[1])]);U.append([c,a,b])
    m.add(T,U,col,mat,seed,par)
def archwin(m,u,z,w,h,n=.02,frame=(238,232,218),glass=(120,140,150),pt=.12,rng=None):
    archpoly(m,u,z-.10,w+.26,h+.23,n,frame,pt=pt);archpoly(m,u,z,w,h,n+.015,glass,GLASS,pt=pt,seed=.3 if rng is None else rng.random(),par=.12);r=[(u-.02,u+.02,z,z+h-.05)]+[(u-w/2,u+w/2,z+q,z+q+.035) for q in np.arange(.45,h-w*.4,.45)];rects(m,r,n+.03,(226,222,210))
def arcade(m,u0,u1,z0,zs,zt,nb,col,mat=STONE,cw=.42,th=.42,seed=0.,par=.2):
    q=(u1-u0)/nb;k=10
    for i in range(nb):
        a,b=u0+i*q+cw/2,u0+(i+1)*q-cw/2;r=(b-a)/2;c=(a+b)/2;t=np.linspace(np.pi,0,k+1);X=c+np.cos(t)*r;Z=zs+np.sin(t)*r*1.05
        for n in(0.,-th):
            for j in range(k):m.add([[(X[j],n,Z[j]),(X[j+1],n,Z[j+1]),(X[j+1],n,zt)],[(X[j],n,Z[j]),(X[j+1],n,zt),(X[j],n,zt)]],[[(X[j],Z[j]),(X[j+1],Z[j+1]),(X[j+1],zt)],[(X[j],Z[j]),(X[j+1],zt),(X[j],zt)]],col,mat,seed,par)
        for j in range(k):m.quad((X[j],0,Z[j]),(X[j+1],0,Z[j+1]),(X[j+1],-th,Z[j+1]),(X[j],-th,Z[j]),col)
    for i in range(nb+1):
        u=u0+i*q
        for n in(0.,-th):rects(m,[(u-cw/2,u+cw/2,zs,zt)],n,col,mat,seed,par)
        m.cyl((u,-th/2,z0+.25),(u,-th/2,zs-.25),cw*.42,(226,220,206),SMOOTHPL,12,seed=.1,par=.1);m.cbox(u,-th/2,z0,cw,cw,.25,(216,208,192));m.cbox(u,-th/2,zs-.25,cw+.08,cw+.08,.25,(216,208,192))
def alem(m,x,y,z,s=1.):
    g=(224,176,60)
    m.beam((x,y,z),(x,y,z+1.2*s),.035*s,g,METAL,6);m.ball(x,y,z+.25*s,.16*s,col=g,mat=METAL,n=8,k=5);m.ball(x,y,z+.55*s,.11*s,col=g,mat=METAL,n=8,k=5)
    t=np.linspace(-2.4,2.4,13);c=(x,z+1.35*s);p=lambda a,r:(c[0]+r*math.sin(a)*s*.71,y-r*math.sin(a)*s*.71,c[1]-r*math.cos(a)*s)
    m.beams([p(a,.26) for a in t[:-1]],[p(a,.26) for a in t[1:]],.04*s,g,METAL)
def dome(m,x,y,z,r,rz=None,n=48,np_=36,col=(158,160,161)):
    rz=rz or r;t=np.radians(np.linspace(0,90,15));m.lathe(np.stack([np.cos(t)*r,np.sin(t)*rz],1),x,y,z,n,col,LEAD,uvs=(np_/n,1/1.1),seed=.3)
def minaret(m,x,y,H=27.,col=(222,208,180)):
    zb=6.4;m.cbox(x,y,0,2.5,2.5,zb,col,STONE,seed=.2,par=.3);m.cbox(x,y,zb,2.7,2.7,.18,(230,220,200))
    m.lathe([(1.72,zb+.18),(1.0,zb+2.0)],x,y,0,8,col,STONE,uvs=(.9,1),smooth=False);z1=H-8.8
    m.lathe([(1.0,zb+2.0),(.98,zb+2.2),(.90,z1)],x,y,0,16,col,STONE,uvs=(.38,1),smooth=False,seed=.4,par=.35);m.lathe([(1.06,zb+2.0),(1.06,zb+2.2),(.98,zb+2.2)],x,y,0,16,(232,222,204),smooth=False)
    m.lathe([(.90,z1),(1.05,z1+.25),(1.05,z1+.38),(1.25,z1+.6),(1.25,z1+.72),(1.5,z1+.95),(1.72,z1+1.1),(1.72,z1+1.22),(.6,z1+1.22)],x,y,0,16,(230,220,198),SMOOTHPL,smooth=False,par=.3)
    m.lathe([(1.70,z1+1.22),(1.70,z1+2.15),(1.58,z1+2.15),(1.58,z1+1.22)],x,y,0,16,(236,226,206),SMOOTHPL,smooth=False,par=.3);m.lathe([(1.76,z1+2.12),(1.76,z1+2.24),(1.54,z1+2.24)],x,y,0,16,(216,204,182),smooth=False)
    m.lathe([(.78,z1+1.2),(.74,H-4.2)],x,y,0,16,col,STONE,uvs=(.3,1),smooth=False,par=.3)
    for a in(20,65,110,200):
        c,s=math.cos(math.radians(a)),math.sin(math.radians(a));m.cyl((x+c*.85,y+s*.85,z1+2.75),(x+c*1.35,y+s*1.35,z1+2.68),.09,(150,154,158),METAL,10,r1=.27,caps=False)
    m.lathe([(.98,H-4.2),(.98,H-4.05),(.90,H-3.9),(.02,H)],x,y,0,16,(146,150,154),LEAD,uvs=(1.,.9),seed=.6,smooth=False);alem(m,x,y,H-.1,.9)
def mosque(m,rng):
    """centered; front (entrance) on +y"""
    h=7.;col=(226,212,184);H=6.6;s=.17
    for a,b in(((m.fy(-h,h)),0),((m.fx(h,h)),1),((m.fnx(-h,-h)),2),((m.fny(-h,-h)),3)):
        with a:
            rects(m,[(0,2*h,0,H)],0,col,STONE,s,.35);m.box(-.06,0,0,2*h+.06,.10,.7,(196,182,156),STONE,s,.4,f='XxYZ');m.box(-.25,0,H-.35,2*h+.25,.25,H,(234,224,202),SMOOTHPL,s,.3);m.box(-.12,0,H-.6,2*h+.12,.12,H-.35,(226,214,190),SMOOTHPL,s,.3)
            for u in(1.9,4.7,9.3,12.1):
                if b!=0:archwin(m,u,1.5,1.05,2.1,.03)
                archwin(m,u,4.5,.85,1.3,.03)
            if b!=0:archwin(m,7.,1.5,1.05,2.1,.03);archwin(m,7.,4.5,.85,1.3,.03)
            for u in(0,3.3,2*h-3.3-.5,2*h-.5):m.box(u,0,0,u+.5,.14,H-.35,(216,202,174),STONE,s+.1,.35,f='XxYZ')
    m.quad((-h,-h,H),(h,-h,H),(h,h,H),(-h,h,H),(154,156,157),LEAD,[(0,0),(14,0),(14,14),(0,14)])
    m.lathe([(6.7,H),(6.35,H+.5),(6.35,H+1.75),(6.6,H+1.85),(6.6,H+2.0),(6.0,H+2.05)],0,0,0,16,(230,218,194),STONE,uvs=(2.4,1),smooth=False,seed=.5,par=.3,a0=11.25,a1=371.25)
    for i in range(16):
        a=22.5*i;c,q=math.cos(math.radians(a)),math.sin(math.radians(a));R=6.35*math.cos(math.radians(11.25))
        with m.at(R*c,R*q,0,A=[[-q,c,0],[c,q,0],[0,0,1]]):archwin(m,0,H+.62,.6,.95,.02)
    dome(m,0,0,H+2.0,6.0,5.0,64,48);alem(m,0,0,H+6.95,1.15)
    for x in(-5.7,5.7):
        for y in(-5.7,5.7):m.lathe([(.95,H),(.95,H+1.3),(1.05,H+1.35),(1.05,H+1.45)],x,y,0,8,(230,218,194),STONE,uvs=(.8,1),smooth=False,par=.3);dome(m,x,y,H+1.45,.98,.95,16,12);alem(m,x,y,H+2.35,.45)
    # portico
    pd=3.7;zt=4.1;W=2*h
    with m.fy(-h,h+pd):arcade(m,.25,W-.25,0.3,2.35,zt,5,col,seed=.3);m.box(-.1,-.55,zt,W+.1,.15,zt+.22,(234,224,202),SMOOTHPL,.2,.3)
    with m.fx(h,h+pd):arcade(m,.25,pd,0.3,2.35,zt,1,col,seed=.35);m.box(-.1,-.5,zt,pd,.15,zt+.22,(234,224,202),SMOOTHPL,.2,.3)
    m.box(-h,h,0,h,h+pd+.3,.3,(206,196,176),STONE,.3,.2);m.box(-h,h,zt,h,h+pd,zt+.2,(168,172,174),LEAD,.3);
    for i in range(3):m.box(-2,h+pd+.3+i*.32,0,2,h+pd+.62+i*.32,.3-i*.1,(200,190,170),STONE,.3,.2)
    for i in range(5):
        x=-h+.25+(i+.5)*(W-.5)/5;m.lathe([(1.22,zt+.2),(1.22,zt+.5)],x,h+pd/2,0,16,(228,216,192),smooth=False);dome(m,x,h+pd/2,zt+.5,1.22,1.05,24,16);alem(m,x,h+pd/2,zt+1.5,.42)
    with m.fy(-h,h,0):
        archpoly(m,7,.3,2.3,3.1,.05,(214,196,162),STONE);archpoly(m,7,.3,1.7,2.7,.08,(98,60,36),WOOD,par=.2)
        for u in(2.2,4.6,9.4,11.8):archwin(m,u,1.2,1.0,1.7,.03)
        for u in(3.4,10.6):m.box(u-.5,.02,.3,u+.5,.5,.75,(120,80,50),WOOD,par=.1)
    minaret(m,-h+.6,h+1.35)
def sadirvan(m,x,y):
    with m.at(x,y):
        m.lathe([(2.9,0),(2.9,.12),(0,.12)],0,0,0,8,(206,196,176),STONE,smooth=False);m.lathe([(1.15,.12),(1.15,1.15),(1.3,1.2),(1.3,1.3),(0,1.3)],0,0,0,8,(232,226,214),SMOOTHPL,smooth=False,par=.1)
        for i in range(8):
            a=math.radians(22.5+45*i);c,s=math.cos(a),math.sin(a);m.cyl((c*2.3,s*2.3,.12),(c*2.3,s*2.3,2.7),.10,(226,218,200),SMOOTHPL,8,par=.1);a=math.radians(45*i);c,s=math.cos(a),math.sin(a);m.beam((c*1.1,s*1.1,.8),(c*1.35,s*1.35,.78),.03,(210,170,70),METAL);m.cbox(c*1.75,s*1.75,.12,.34,.34,.32,(200,190,170))
        m.lathe([(2.45,2.7),(2.45,2.95)],0,0,0,8,(232,222,200),smooth=False);m.lathe([(3.1,2.85),(1.4,3.55),(1.0,3.95),(.5,4.3),(.02,4.45)],0,0,0,16,(156,158,160),LEAD,uvs=(1,1),smooth=False);alem(m,0,0,4.4,.5)
def flagpole(m,x,y,h=9.,fs=1.6,ang=-18.,base=True):
    if base:m.cbox(x,y,0,.9,.9,.35,(214,206,190),STONE,par=.1)
    m.cyl((x,y,0),(x,y,h),.055,(226,228,230),METAL,8,r1=.04);m.ball(x,y,h,.09,col=(224,180,70),mat=METAL,n=8,k=5)
    n=12;a=math.radians(ang);dx,dy=math.cos(a),math.sin(a);u0,v0,u1,v1=UVT['flag'];L=fs*1.5
    # screen-right is (+x,-y): fly end to the right
    dx,dy=.80,-.60;px,py=.6,.8;prev=None
    for i in range(n+1):
        t=i/n;q=t*L*.94;w=.16*fs*t*math.sin(t*7.5+x);dz=-.16*fs*t*t-.05*fs*math.sin(t*6);p=(x+dx*q+px*w,y+dy*q+py*w,h-.12+dz)
        if prev is not None:
            a_,ta=prev;m.quad((a_[0],a_[1],a_[2]-fs),(p[0],p[1],p[2]-fs),p,a_,(255,255,255),FLAGM,[(u0+(u1-u0)*ta,v1),(u0+(u1-u0)*t,v1),(u0+(u1-u0)*t,v0),(u0+(u1-u0)*ta,v0)])
        prev=(p,t)
def konak(m,w,d,rng):
    """government house: 3 floors, projecting centre with columns"""
    col=(238,224,190);st_=(206,190,160);seed=.41;age=.3;zg=.9;fh=3.35;nf=3;top=zg+nf*fh;body(m,w,d,0,top,col,seed,age)
    cw=8.4;ca,cb=w/2-cw/2,w/2+cw/2;pj=1.5
    def face(W,ops_u,fr,u0=0,u1=None,first=True):
        ops=[];
        for f in range(nf):
            z=zg+f*fh
            for u in ops_u:ops.append((u-.62,u+.62,z+.9,z+(2.75 if f else 2.6)))
        wall(m,u0,u1 or W,zg,top,ops,col,PLASTER,seed,age,.2)
        for o in ops:
            window(m,*o,rng,dep=.2,fr=WHITE,top=True,div=2,curt=float(rng.uniform(.2,.6)));rects(m,[(o[0]-.16,o[0],o[2]-.1,o[3]+.16),(o[1],o[1]+.16,o[2]-.1,o[3]+.16),(o[0]-.16,o[1]+.16,o[3],o[3]+.22)],.03,(246,240,226))
        m.box(u0,0,0,u1 or W,.10,zg,st_,STONE,seed,.3,f='XxYZ')
        for f in(1,2):m.box(u0,0,zg+f*fh-.16,u1 or W,.09,zg+f*fh+.10,(246,240,226),SMOOTHPL,seed,.2,f='XxYZz')
        m.box(u0,0,top-.4,u1 or W,.22,top,(246,240,226),SMOOTHPL,seed,.2,f='XxYZz')
    side=[u for u in np.arange(1.5,ca-.9,2.35)];us=side+[w-u for u in side]
    with m.fy(0,d):face(w,us,None,0,ca);face(w,[w-u for u in side],None,cb,w)
    with m.fy(0,d+pj):
        ops=[];Z1=zg+fh
        for f in(1,2):
            z=zg+f*fh
            for u in(ca+1.5,w/2,cb-1.5):ops.append((u-.7,u+.7,z+(.12 if f==1 else .9),z+2.75))
        wall(m,ca,cb,Z1,top,ops,(244,232,202),PLASTER,seed+.1,age,.22)
        for o in ops:window(m,*o,rng,dep=.22,fr=WHITE,top=True,div=2,curt=.3);rects(m,[(o[0]-.16,o[0],o[2]-.1,o[3]+.16),(o[1],o[1]+.16,o[2]-.1,o[3]+.16),(o[0]-.16,o[1]+.16,o[3],o[3]+.24)],.03,(250,244,230))
        m.box(ca-.1,0,top-.4,cb+.1,.24,top,(246,240,226),SMOOTHPL,f='XxYZz')
        texq(m,(ca+1.0,.05,Z1+fh-.42),(cb-1.0,.05,Z1+fh-.42),(cb-1.0,.05,Z1+fh+.62),(ca+1.0,.05,Z1+fh+.62),'HÜKÜMET KONAĞI')
        for u in(ca+.25,ca+2.85,cb-2.85,cb-.25):m.cyl((u,1.7,.9),(u,1.7,Z1-.35),.24,(244,238,224),SMOOTHPL,14,par=.1);m.cbox(u,1.7,Z1-.35,.7,.7,.18,(240,232,216));m.cbox(u,1.7,.72,.66,.66,.2,(230,220,200))
        balcony(m,ca-.1,cb+.1,Z1+.05,2.1,rng,'solid',(246,238,220),stuff=False,par=.15)
        m.box(ca,-pj,0,cb,2.2,.75,(210,198,172),STONE,.3,.2)
        for i in range(5):m.box(ca+.8-.0*i,2.2+i*.33,0,cb-.8,2.2+(i+1)*.33,.75-(i+1)*.125,(222,212,190),STONE,.3,.15)
        rects(m,[(ca,cb,.75,Z1)],-pj+.02,(226,212,180),PLASTER,seed,.2);door(m,w/2-1.2,w/2+1.2,3.4,rng,col=(110,64,36),dep=pj-.05,c=.75)
        for u in(ca+1.4,cb-1.4):archwin(m,u,1.5,1.0,2.0,-pj+.04)
    for x in(ca,cb):m.quad((x,d,Z1),(x,d+pj,Z1),(x,d+pj,top),(x,d,top),col,PLASTER,seed=seed,par=age)
    with m.fx(w,d):face(d,[u for u in np.arange(1.5,d-.9,2.35)],None)
    tc=(178,108,80);zr,sl,ze=m.hip(0,0,w,d,top+.16,d/2*.52,.7,tc,.7,.25);h2=1.75
    m.quad((ca-.1,0+d/2,top),(cb+.1,d/2,top),(cb+.1,d+pj+.24,top),(ca-.1,d+pj+.24,top),(230,220,200))
    # pediment
    Yp=d+pj+.25;xm=w/2;hp=1.9;m.add([[(ca-.3,Yp-.12,top),(cb+.3,Yp-.12,top),(xm,Yp-.12,top+hp)]],[[(0,0),(cw,0),(cw/2,hp)]],(244,232,202),PLASTER,.2,.2)
    for s,x in((0,ca-.5),(1,cb+.5)):
        L=math.hypot(xm-x,hp+.1);D=Yp+.2-d*.45;m.add([[(x,Yp+.2,top-.05),(xm,Yp+.2,top+hp+.08),(xm,d*.45,top+hp+.08)],[(x,Yp+.2,top-.05),(xm,d*.45,top+hp+.08),(x,d*.45,top-.05)]],[[(0,L),(0,0),(D,0)],[(0,L),(D,0),(D,L)]],tc,TILE,.72,.25);m.beam((x,Yp+.2,top-.08),(xm,Yp+.2,top+hp+.04),.09,(246,240,226))
    # flag banners
    for u in(ca-2.4,cb+.9):
        with m.fy(0,d):texq(m,(u,.16,zg+fh+.7),(u+1.5,.16,zg+fh+.7),(u+1.5,.16,zg+fh+2.95+.0),(u,.16,zg+fh+2.95),'flagv',FLAGM)
    for x in(w*.14,w*.86):chimney(m,x,d*.5,zr-.6,1.6,.7,rng=rng)
    return top
def belediye(m,w,d,rng):
    """1970s town hall: concrete fins, flat roof; long side +x"""
    col=(226,218,202);seed=.77;zg=3.9;fh=3.05;nf=3;top=zg+nf*fh;body(m,w,d,0,top,col,seed,.5)
    gi=1.6;gw,gd=w-gi,d-gi
    m.quad((0,0,zg-.02),(w,0,zg-.02),(w,d,zg-.02),(0,d,zg-.02),(206,200,188))
    for fr,W in((m.fy(0,gd),gw),(m.fx(gw,gd),gd)):
        with fr:
            k=max(2,round(W/2.6));q=W/k;ops=[((i+.12)*q,(i+.88)*q,.25 if i!=k//2 else 0.,3.1) for i in range(k)];wall(m,0,W,0,zg,ops,(214,204,184),STONE,seed,.3,.25)
            for i,o in enumerate(ops):window(m,*o,rng,dep=.25,fr=(96,70,50),sill=False,curt=.15,div=2,top=True)
    for u in np.arange(.3,w,3.4):m.cbox(u,d-.35,0,.42,.42,zg,(204,198,186),CONC,seed=u,par=.6)
    for v in np.arange(.3,d-.5,3.4):m.cbox(w-.35,v,0,.42,.42,zg,(204,198,186),CONC,seed=v,par=.6)
    for fr,W in((m.fy(0,d),w),(m.fx(w,d),d)):
        with fr:
            m.box(0,0,zg-.05,W,.35,zg+.55,(196,188,174),CONC,seed,.6,f='XxYZz')
            for f in range(nf):
                z=zg+f*fh;a,b=.35,W-.35;wall(m,0,W,z,z+fh,[(a,b,z+.95,z+2.45)],col,PLASTER,seed,.5,.35);k=round((b-a)/1.35);q=(b-a)/k
                for i in range(k):window(m,a+i*q+.05,a+(i+1)*q-.05,z+.95,z+2.45,rng,dep=.35,fr=(230,228,220),sill=False,div=1,top=rng.random()<.3,curt=float(rng.choice([0,.3,.6,.75])))
            m.boxes([(u-.09,-.02,zg+.55,u+.09,.55,top+.35) for u in np.linspace(.12,W-.12,round(W/1.35)+1)],(232,226,212),SMOOTHPL,seed,.55,f='XxYZz');m.box(-.05,0,top+.05,W+.05,.62,top+.75,(196,188,174),CONC,seed+.1,.7,f='XxYZz')
    m.box(-.1,-.1,top,w,d,top+.12,(176,170,160),CONC,.4,.8);m.boxes([(0,0,top,w,.2,top+.75),(0,0,top,.2,d,top+.75)],(196,188,174),CONC)
    m.box(1.2,3,top,w-3.0,9,top+2.5,(214,206,190),PLASTER,.2,.6);m.box(1.0,2.8,top+2.5,w-2.8,9.2,top+2.68,(180,174,164),CONC)
    for y in(12,15.5):ac(m,3,top+.2,y)
    watertank(m,3,12,top,rng);dish(m,w-2.5,d-3,top+.1,.9,az=70,pole=.9);dish(m,w-4.5,d-2.2,top+.1,.5,az=70);antenna(m,2.2,5,top+2.6,3.5,30)
    with m.fx(w,d):
        c=d/2;texq(m,(c-3.2,.64,top+.02),(c+3.2,.64,top+.02),(c+3.2,.64,top+1.09),(c-3.2,.64,top+1.09),'BELEDİYE');m.box(c-3.25,.30,top-.02,c+3.25,.63,top+1.12,(150,140,126),f='XxZz')
        balcony(m,c-3.4,c+3.4,zg+.02,1.9,rng,'solid',(226,214,190),stuff=False,par=.4);
        for u in(c-1.1,c+1.1-0):
            pass
        texq(m,(c-3.3,1.93,zg+.12),(c-1.95,1.93,zg+.12),(c-1.95,1.93,zg+1.02),(c-3.3,1.93,zg+1.02),'flag')
        texq(m,(c+1.95,1.93,zg+.12),(c+3.3,1.93,zg+.12),(c+3.3,1.93,zg+1.02),(c+1.95,1.93,zg+1.02),'flag')
    with m.fy(0,d):
        c=w/2;texq(m,(c-3.2,.64,top+.02),(c+3.2,.64,top+.02),(c+3.2,.64,top+1.09),(c-3.2,.64,top+1.09),'BELEDİYE');m.box(c-3.25,.30,top-.02,c+3.25,.63,top+1.12,(150,140,126),f='XxZz')
    return top
def clocktower(m,x,y,H=12.5):
    col=(214,196,160)
    with m.at(x,y):
        m.cbox(0,0,0,4.6,4.6,.25,(200,188,164),STONE,par=.2);m.cbox(0,0,.25,3.9,3.9,.25,(208,196,172),STONE,par=.2);m.cbox(0,0,.5,3.1,3.1,2.8,col,STONE,seed=.2,par=.3);m.cbox(0,0,3.3,3.4,3.4,.22,(232,220,194));m.cbox(0,0,3.52,2.6,2.6,H-7.4,col,STONE,seed=.3,par=.35);z=H-3.88
        m.cbox(0,0,z,3.0,3.0,.24,(232,220,194));m.cbox(0,0,z+.24,2.5,2.5,2.2,(224,208,174),STONE,seed=.4,par=.2);m.cbox(0,0,z+2.44,3.0,3.0,.22,(232,220,194))
        for fr in(m.fy(-1.25,1.25),m.fx(1.25,1.25)):
            with fr:
                u0,v0,u1,v1=UVT['clock'];n=28;P=[];U=[];c=(1.25,z+1.34);r=.95
                for i in range(n):
                    a,b=2*np.pi*i/n,2*np.pi*(i+1)/n;P.append([(c[0],.05,c[1]),(c[0]+r*math.cos(a),.05,c[1]+r*math.sin(a)),(c[0]+r*math.cos(b),.05,c[1]+r*math.sin(b))]);g=lambda t,k=1.:((u0+u1)/2+k*math.cos(t)*(u1-u0)*.485,(v0+v1)/2-k*math.sin(t)*(v1-v0)*.485);U.append([g(0,0),g(a),g(b)])
                m.add(P,U,(255,255,255),TEX);archwin(m,1.25,4.3,.6,1.2,-.03+.08);archwin(m,1.25,6.3,.5,1.0,-.03+.08) if H>11.5 else None
        with m.fy(-1.55,1.55):archpoly(m,1.55,.5,1.0,2.1,.03,(110,70,42),WOOD,par=.2)
        with m.fx(1.55,1.55):archwin(m,1.55,1.3,.7,1.2,.03)
        for i in(-1,1):
            for j in(-1,1):m.cbox(i*.85,j*.85,z+2.66,.34,.34,1.3,col,STONE)
        m.cbox(0,0,z+3.96,2.3,2.3,.18,(232,220,194));dome(m,0,0,z+4.14,1.1,1.25,24,16);m.beam((0,0,z+5.3),(0,0,z+6.3),.035,(224,180,70),METAL)
def school(m,w,d,rng):
    col=(244,214,140);tr=(176,92,60);zg=.6;fh=3.3;nf=3;top=zg+nf*fh;seed=.23;body(m,w,d,0,top,col,seed,.4)
    for fr,W,f0 in((m.fy(0,d),w,1),(m.fx(w,d),d,0)):
        with fr:
            k=round(W/2.9);q=W/k;ops=[(( i+.14)*q,(i+.86)*q,zg+f*fh+.95,zg+f*fh+2.6) for f in range(nf) for i in range(k) if not(f0 and f==0 and i in(k//2-1,k//2))]
            if f0:ops.append((W/2-q*.8,W/2+q*.8,0.15,2.9))
            wall(m,0,W,0,top,ops,col,PLASTER,seed,.45,.2);m.box(0,0,0,W if not f0 else W/2-q*.9,.06,zg,(150,142,130),CONC,.2,.5,f='XxYZ')
            if f0:m.box(W/2+q*.9,0,0,W,.06,zg,(150,142,130),CONC,.2,.5,f='XxYZ')
            for o in ops:
                if o[2]<.5:window(m,*o,rng,dep=.2,fr=(150,60,40),div=4,sill=False,curt=0)
                else:window(m,*o,rng,dep=.2,fr=WHITE,div=3,curt=float(rng.choice([.1,.4,.6])),grille=o[2]<2)
            for f in range(1,nf+1):m.box(0,0,zg+f*fh-.28,W,.05,zg+f*fh+.12,tr,SMOOTHPL,.3,.5,f='XxYZz')
            if f0:
                m.box(W/2-q*1.1,0,3.05,W/2+q*1.1,2.2,3.25,(210,204,192),f='XxYZz');m.boxes([(W/2+s*q-.1,1.9,0,W/2+s*q+.1,2.1,3.05) for s in(-1,1)],(230,224,210));texq(m,(W/2-q*1.05,2.22,3.25),(W/2+q*1.05,2.22,3.25),(W/2+q*1.05,2.22,3.25+q*.37),(W/2-q*1.05,2.22,3.25+q*.37),'İLKOKUL')
                texq(m,(W/2-1.0,.12,zg+2*fh-.1),(W/2+1.0,.12,zg+2*fh-.1),(W/2+1.0,.12,zg+2*fh+1.233),(W/2-1.0,.12,zg+2*fh+1.233),'flag')
    m.hip(0,0,w,d,top,d/2*.45,.6,(176,110,82),.4,.4)
    for x in(.25,.5,.75):chimney(m,w*x,d*.42,top+d*.17,1.5,.6,rng=rng)
    return top
def silo(m,rng,n=4,r=3.2,H=17.):
    c=(224,218,204)
    for j in(0,1):
        for i in range(n):
            x,y=(i+.5)*2*r,(j+.5)*2*r;m.lathe([(r*.995,0),(r*.995,H)],x,y,0,28,c,CONC,uvs=(.72,1),seed=.1*i+.37*j,par=.95)
            for q in(5.5,11):m.lathe([(r+.03,q),(r+.03,q+.18)],x,y,0,28,(196,190,178),smooth=True)
    W,D=n*2*r,4*r;m.box(-.2,-.2,H,W+.2,D+.2,H+.45,(206,200,188),CONC,.3,.8);m.box(.8,D*.24,H+.45,W-.8,D*.76,H+3.2,(230,224,210),CONC,.6,.8)
    with m.fy(.8,D*.76,H+.45):
        for u in np.arange(1.2,W-3,2.6):window(m,u,u+1.3,.9,1.9,rng,dep=-.03,div=2,sill=False,fr=(120,120,120))
    m.box(.5,D*.2,H+3.2,W-.5,D*.8,H+3.4,(180,174,164),CONC)
    # head house
    a=W+.1;m.box(a,D*.12,0,a+4.6,D*.72,H+6.5,(226,220,206),CONC,.8,.9);m.box(a-.2,D*.10,H+6.5,a+4.8,D*.74,H+6.8,(180,174,164),CONC)
    with m.fx(a+4.6,D*.72):
        for z in np.arange(2.5,H+5,3.1):
            for u in(1.3,4.3):window(m,u,u+1.1,z,z+1.3,rng,dep=-.03,div=2,sill=False,fr=(110,110,110))
    with m.fy(a,D*.72):
        for z in np.arange(2.5,H+5,3.1):window(m,1.6,2.9,z,z+1.3,rng,dep=-.03,div=2,sill=False,fr=(110,110,110))
def watertower(m,H=16.):
    c=(214,208,196);m.lathe([(2.6,0),(2.3,.4),(1.35,3.0),(1.15,H-6.2),(1.5,H-5.4),(4.4,H-3.3),(4.5,H-3.1),(4.5,H-.7),(4.3,H-.5),(1.2,H),(.0,H+.1)],0,0,0,28,c,CONC,uvs=(.62,1),seed=.21,par=.95)
    for q in(H-3.1,H-.75):m.lathe([(4.56,q),(4.62,q+.07),(4.56,q+.2)],0,0,0,28,(180,174,162))
    m.lathe([(4.53,H-2.35),(4.53,H-1.65)],0,0,0,28,(60,110,160),SMOOTHPL,par=.6)
    m.lathe([(1.0,H),(1.0,H+.9),(1.15,H+.95),(0,H+1.25)],0,0,0,12,(200,194,182),CONC);m.beam((0,0,H+1.2),(0,0,H+4.0),.04,(150,150,150));q=np.arange(0,H-6,.45);A=math.radians(60);cx,cy=math.cos(A),math.sin(A)
    m.beams([(cx*2.72-cy*s,cy*2.72+cx*s,0) for s in(-.25,.25)],[(cx*1.3-cy*s,cy*1.3+cx*s,H-5.8) for s in(-.25,.25)],.03,(90,60,44));m.boxes([(-.5,2.2,0,.5,2.5,1.9)],(80,110,130))
def construction(m,w,d,nf,rng):
    """unfinished frame building"""
    c=(178,172,162);fh=2.95;nx=round(w/3.9)+1;ny=round(d/3.9)+1;xs=np.linspace(.18,w-.18,nx);ys=np.linspace(.18,d-.18,ny)
    for f in range(nf+1):
        z=f*fh
        if f>0:m.box(-.1,-.1,z-.28,w+.1,d+.1,z,c,CONC,f*.17,.45,f='XxYyZz')
        if f<nf:m.boxes([(x-.2,y-.2,z,x+.2,y+.2,z+fh-.28) for x in xs for y in ys],c,CONC,.3+f*.1,.4,f='XxYy')
        else:
            for x in xs:
                for y in ys:rebar(m,x,y,z,1.0,.36,rng)
    br=(190,96,62)
    for f in range(nf-1):
        z=f*fh;full=f<nf-2
        with m.fy(0,d-.08):
            for i in range(nx-1):
                a,b=xs[i]+.2,xs[i+1]-.2
                if full or rng.random()<.6:
                    q=min(1.5,b-a-.8);cc=(a+b)/2;o=[(cc-q/2,cc+q/2,z+(.95 if (i+f)%2 or f==0 else .02),z+2.2)];h=fh-.28 if full else rng.uniform(.8,2.2);wall(m,a,b,z,z+h,[k for k in o if k[3]<z+h],br,BRICK,rng.random(),0,.19)
        with m.fx(w-.08,d):
            for i in range(ny-1):
                a,b=d-ys[i+1]+.2,d-ys[i]-.2
                if full or rng.random()<.5:wall(m,a,b,z,z+(fh-.28 if full else rng.uniform(.6,2.4)),[((a+b)/2-.6,(a+b)/2+.6,z+.95,z+2.2)] if full else [],br,BRICK,rng.random(),0,.19)
        for fr,W in((m.fnx(.05,0),d),(m.fny(0,.05),w)):
            with fr:rects(m,[(0,W,z,z+fh-.28)],0,br,BRICK,.4)
    z=(nf-1)*fh;P=[(x,y,z) for x in np.arange(.9,w,1.15) for y in np.arange(.9,d,1.15)];m.beams(P,[(p[0]+rng.normal(0,.04),p[1]+rng.normal(0,.04),z+fh-.3) for p in P],.045,(176,130,78),WOOD);m.box(-.35,-.35,nf*fh-.40,w+.35,d+.35,nf*fh-.27,(186,142,88),WOOD,.2,.2,f='XxYyz')
    # scaffold on +y
    s=(200,160,40);X=np.linspace(-.2,w+.2,max(3,round(w/2.2)+1));H=(nf-1)*fh+1.2
    m.beams([(x,d+q,0) for x in X for q in(.5,1.35)],[(x,d+q,H) for x in X for q in(.5,1.35)],.035,s);
    for k in range(1,nf):
        zz=k*fh-1.0;m.beams([(X[0],d+q,zz) for q in(.5,1.35)]+[(X[0],d+1.35,zz+.9)],[(X[-1],d+q,zz) for q in(.5,1.35)]+[(X[-1],d+1.35,zz+.9)],.03,s);m.box(X[0],d+.5,zz+.03,X[-1],d+1.35,zz+.09,(170,124,74),WOOD,.3,.28,f='XxYZ')
    m.beams([(X[i],d+1.37,0 if i%2 else fh) for i in range(len(X)-1)],[(X[i+1],d+1.37,fh if i%2 else 0) for i in range(len(X)-1)],.022,s)
def shed_shop(m,w,d,h,rng,idx=None,roofc=None,wallc=None,nd=2):
    """workshop with corrugated roof"""
    wallc=wallc or pick(rng,[(214,206,190),(196,206,210),(226,214,180)]);seed=rng.random();body(m,w,d,0,h,wallc,seed,.8);rc=roofc or pick(rng,[(70,110,150),(150,152,150),(160,70,50),(90,130,110)])
    with m.fy(0,d):
        q=w/nd;ops=[(i*q+.4,(i+1)*q-.4,0,min(h-.9,3.2)) for i in range(nd)];wall(m,0,w,0,h,ops,wallc,PLASTER,seed,.8,.25)
        for i,o in enumerate(ops):
            if rng.random()<.5:m.quad((o[0],-.24,0),(o[1],-.24,0),(o[1],-.24,o[3]),(o[0],-.24,o[3]),(36,34,34))
            else:m.quad((o[0],-.2,0),(o[1],-.2,0),(o[1],-.2,o[3]),(o[0],-.2,o[3]),pick(rng,[(60,100,150),(140,144,146),(150,60,44)]),CORR,[(0,o[0]),(0,o[1]),(o[3],o[1]),(o[3],o[0])],rng.random(),.5)
            signb(m,o[0],o[1],o[3]+.12,.72,'s%d'%(idx[i] if idx else nextshop()))
    with m.fx(w,d):ops=[(d*.5-.8,d*.5+.8,1.4,2.4)];wall(m,0,d,0,h,ops,wallc,PLASTER,seed,.85);window(m,*ops[0],rng,grille=True)
    m.gable(0,0,w,d,h,min(w,d)*.16,.35,rc,seed,.45,ax=1 if d>w else 0,wall=(wallc,PLASTER,seed,.8),mat=CORR)
def shoprow(m,w,d,n,rng,h=3.5,flat=True,idx=None):
    """single-storey row of shops"""
    col=pick(rng,PASTEL);seed=rng.random();body(m,w,d,0,h,col,seed,.7);q=w/n
    with m.fy(0,d):
        for i in range(n):shopfront(m,i*q,(i+1)*q,h,rng,idx[i] if idx else nextshop(),aw=rng.random()<.85)
    with m.fx(w,d):rects(m,[(0,d,0,h)],0,col,PLASTER,seed,.7)
    if flat:
        m.box(-.2,-.2,h,w+.2,d+.25,h+.22,(196,188,174),CONC,seed,.85);m.boxes([(0,0,h+.2,w,.15,h+.6),(0,d-.05,h+.2,w,d+.1,h+.6),(0,0,h+.2,.15,d,h+.6),(w-.15,0,h+.2,w,d,h+.6)],(208,200,186),PLASTER,seed,.8)
        for i in range(n):
            if rng.random()<.6:ac(m,i*q+.6,h+.25,d*.4)
            if rng.random()<.6:m.cyl((i*q+q*.6,d*.3,h+.2),(i*q+q*.6,d*.3,h+rng.uniform(1.0,1.9)),.13,(150,150,150),METAL,8)
            if rng.random()<.4:dish(m,i*q+q*.8,d*.6,h+.2,.42,az=70)
    else:m.gable(0,0,w,d,h,d/2*.5,.4,pick(rng,TILES),seed,.7,ax=0,wall=(col,PLASTER,seed,.7))
def trafo(m,rng):
    c=(230,222,200);m.box(0,0,0,3.0,3.0,5.6,c,PLASTER,.3,.7);m.box(-.2,-.2,5.6,3.2,3.2,5.8,(190,184,172),CONC)
    with m.fy(0,3.0):rects(m,[(.8,2.2,0,2.4)],.03,(110,120,126),CORR,par=.4);rects(m,[(1.2,1.8,1.4,1.9)],.05,(236,200,40))
    with m.fx(3.0,3.0):rects(m,[(.9,2.1,3.2,4.0)],.03,(70,74,78),CORR)
