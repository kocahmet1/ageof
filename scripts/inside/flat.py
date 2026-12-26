import glob,os,cv2,numpy as np
D='/home/claude/game/public/assets/inside/tex/'
for f in glob.glob(D+'*.webp'):
    if f.endswith('.h.webp'):continue
    h=f[:-5]+'.h.webp'
    if not os.path.exists(h):cv2.imwrite(h,np.full((8,8,3),128,np.uint8));print('flat',os.path.basename(h))
