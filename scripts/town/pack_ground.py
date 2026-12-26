import os;GAME=os.environ.get('GAME',os.path.abspath('../..'))
import cv2,glob,os
from PIL import Image
O=GAME+'/public/assets/town/ground/';os.makedirs(O,exist_ok=True);t=0
for f in sorted(glob.glob('out/ground/*.png')):
    a=cv2.cvtColor(cv2.imread(f),cv2.COLOR_BGR2RGB);n=O+os.path.basename(f)[:-4]+'.webp';Image.fromarray(a).save(n,quality=80 if 'm_' in f else 74,method=5);t+=os.path.getsize(n)
print(round(t/1e6,1),'MB')
