import sys,time,json,os,base64;sys.path.insert(0,'.')
from scene import *
from chords import CH
import cv2
HERE=os.path.dirname(os.path.abspath(__file__));os.chdir(HERE);os.makedirs('out',exist_ok=True)
ch=sys.argv[1];first=ch=='Em'
bpy.ops.wm.read_factory_settings(use_empty=True)
guitar(pressed={s:(x,n) for s,x,n in CH[ch]})
D=bpy.data.objects;pick=lambda *p:[o for o in D if o.type=='MESH' and o.name.startswith(p)]
def join(objs,name):
  bpy.ops.object.select_all(action='DESELECT')
  for o in objs:o.select_set(True)
  bpy.context.view_layer.objects.active=objs[0];bpy.ops.object.join();o=bpy.context.active_object;o.name=name;return o
d=np.load('hand.npz');names=list(d['names']);nb=len(names)
# rest-pose hand with weights, subdivided; nails and sleeve taken from the E minor pose and moved back to rest
h=hand('poses/pose_Em.npz');extras('Em')
# weights survive merge-by-distance through matching positions
X=np.load('poses/pose_Em.npz')['X'];from scipy.spatial import cKDTree
co=np.array([v.co[:] for v in h.data.vertices])/S;_,ii=cKDTree(X).query(co)
for v,i in zip(h.data.vertices,ii):v.co=Vector(d['V'][i]*S)
for j,n in enumerate(names):
  g=h.vertex_groups.new(name=n)
  for v,i in zip(h.data.vertices,ii):
    if d['W'][i,j]>.001:g.add([v.index],float(d['W'][i,j]),'REPLACE')
M=np.load('poses/pose_Em.npz')['M']
def back(o,bone):
  inv=np.linalg.inv(M[names.index(bone)]);g=o.vertex_groups.new(name=bone)
  for v in o.data.vertices:p=np.array(v.co)/S;v.co=Vector((inv[:3,:3]@p+inv[:3,3])*S);g.add([v.index],1,'REPLACE')
for f in('index','middle','ring','pinky'):back(D['nail_'+f],f+'-finger-tip')
back(D['nail_thumb'],'thumb-tip');back(D['sleeve'],'wrist')
bpy.context.view_layer.objects.active=h
with bpy.context.temp_override(object=h,active_object=h):bpy.ops.object.modifier_apply(modifier='s')
H=join([h]+pick('nail_','sleeve'),'handset')
while H.data.uv_layers:H.data.uv_layers.remove(H.data.uv_layers[0])
H.data.uv_layers.new(name='uv');bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.uv.smart_project(angle_limit=1.15,island_margin=.006);bpy.ops.object.mode_set(mode='OBJECT')
me=H.data;nv=len(me.vertices);V=np.array([v.co[:] for v in me.vertices])/S;W=np.zeros((nv,nb));gi=[names.index(g.name) for g in H.vertex_groups]
for v in me.vertices:
  for g in v.groups:W[v.index,gi[g.group]]=g.weight
o4=np.argsort(-W,1)[:,:4];w4=np.take_along_axis(W,o4,1);w4/=w4.sum(1,keepdims=True)
if first:
  me.calc_loop_triangles();uv=np.array([u.uv[:] for u in me.uv_layers[0].data]);nr=np.array([v.normal[:] for v in me.vertices])
  key={};idx=[];pv=[];pu=[]
  for t in me.loop_triangles:
    for li in t.loops:
      vi=me.loops[li].vertex_index;k=(vi,*np.round(uv[li],4));
      if k not in key:key[k]=len(pv);pv.append(vi);pu.append(uv[li])
      idx.append(key[k])
  pv=np.array(pv);pu=np.clip(np.array(pu),0,1);P=V[pv]*S;lo,hi=P.min(0),P.max(0);w8=np.round(w4[pv]*255).astype(int);w8[:,0]+=255-w8.sum(1)
  b=lambda a:base64.b64encode(a.tobytes()).decode()
  json.dump({'lo':lo.tolist(),'hi':hi.tolist(),'n':len(pv),'p':b(np.round((P-lo)/(hi-lo)*65535).astype('<u2')),'nr':b(np.round(nr[pv]*127).astype('i1')),'uv':b(np.round(pu*65535).astype('<u2')),'si':b(o4[pv].astype('u1')),'sw':b(w8.astype('u1')),'i':b(np.array(idx,'<u4'))},open('../web/hand.json','w'))
  print('hand',len(pv),len(idx)//3)
at=me.attributes.new('rest','FLOAT_VECTOR','POINT');at.data.foreach_set('vector',(V*S).astype('f4').ravel())
for m in me.materials:
  t=m.node_tree
  for n in list(t.nodes):
    if n.type=='TEX_COORD':
      a=t.nodes.new('ShaderNodeAttribute');a.attribute_name='rest';l=[x.to_socket for x in n.outputs['Object'].links]
      for s in l:t.links.new(a.outputs['Vector'],s)
M=np.load(f'poses/pose_{ch}.npz')['M'];A=np.einsum('vk,vkij->vij',w4,M[o4][:,:,:3,:]);Y=np.einsum('vij,vj->vi',A[:,:,:3],V)+A[:,:,3]
me.vertices.foreach_set('co',(Y*S).astype('f4').ravel());me.update()
B=join([D['board'],D['neck']]+pick('nut','headstock','veneer','dot'),'body');G=join(pick('fret','post','shaft','key'),'metal')
bpy.ops.object.select_all(action='DESELECT');B.select_set(True);bpy.context.view_layer.objects.active=B
while B.data.uv_layers:B.data.uv_layers.remove(B.data.uv_layers[0])
B.data.uv_layers.new(name='uv');bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.uv.smart_project(angle_limit=1.15,island_margin=.006);bpy.ops.object.mode_set(mode='OBJECT')
light();setup(64,64,18);sc=bpy.context.scene
for o,sz,nm in((H,1024,'hand'),(B,1536,'body')):
  jp=f'../web/{nm}_{ch}.jpg'
  t=time.time();bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o;im=bpy.data.images.new(nm,sz,sz)
  for m in o.data.materials:n=m.node_tree.nodes.new('ShaderNodeTexImage');n.image=im;m.node_tree.nodes.active=n
  b=sc.render.bake;b.use_pass_glossy=False;b.use_pass_emit=False;b.margin=8;bpy.ops.object.bake(type='COMBINED')
  im.filepath_raw=f'{HERE}/out/{ch}_{nm}.png';im.file_format='PNG';im.save()
  a=cv2.fastNlMeansDenoisingColored(cv2.imread(im.filepath_raw)[:,:,:3],None,3,3,5,9);cv2.imwrite(jp,a,[1,86]);print(ch,nm,round(time.time()-t))
if first:
  for o in(B,):
    m=bpy.data.materials.new('body');o.data.materials.clear();o.data.materials.append(m)
  bpy.ops.object.select_all(action='DESELECT');B.select_set(True);G.select_set(True)
  bpy.ops.export_scene.gltf(filepath=HERE+'/out/guitar.glb',use_selection=True,export_yup=False)
  json.dump({'glb':base64.b64encode(open(HERE+'/out/guitar.glb','rb').read()).decode()},open('../web/guitar.json','w'))
