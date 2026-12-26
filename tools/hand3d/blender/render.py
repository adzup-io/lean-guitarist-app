import sys,time;sys.path.insert(0,'.')
from scene import *
bpy.ops.wm.read_factory_settings(use_empty=True)
w,h,spp=map(int,sys.argv[1:4]);vs=sys.argv[4].split(',')
from chords import CH
import os
HERE=os.path.dirname(os.path.abspath(__file__));os.makedirs(HERE+'/out',exist_ok=True)
ch=sys.argv[5];guitar(pressed={s:(x,n) for s,x,n in CH[ch]});hand(f'poses/pose_{ch}.npz');extras(ch);light();setup(w,h,spp)
for v in vs:
  t=time.time();cam(*VIEWS[v]);bpy.context.scene.render.filepath=f'{HERE}/out/{ch}_{v}.png';bpy.ops.render.render(write_still=True);print(v,time.time()-t)
