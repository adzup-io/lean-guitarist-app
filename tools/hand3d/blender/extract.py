import bpy,sys,numpy as np
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='source/left.glb')
o=bpy.data.objects['l_handMeshNode'];a=bpy.data.objects['Armature'];me=o.data
print('uv',[u.name for u in me.uv_layers],'mats',[ (n.type,n.name) for n in bpy.data.materials['Default_Material'].node_tree.nodes])
V=np.array([o.matrix_world@v.co for v in me.vertices])*1000
names=[b.name for b in a.data.bones];H=np.array([a.matrix_world@b.head_local for b in a.data.bones])*1000
W=np.zeros((len(V),len(names)))
for v in me.vertices:
  for g in v.groups:
    n=o.vertex_groups[g.group].name
    if n in names: W[v.index,names.index(n)]=g.weight
W/=W.sum(1,keepdims=True)
F=[list(p.vertices) for p in me.polygons]
uv=np.array([d.uv for d in me.uv_layers[0].data]) if me.uv_layers else np.zeros((0,2))
np.savez('hand.npz',V=V,W=W,H=H,names=names,F=np.array(F),uv=uv)
print(V.shape,len(F),V.min(0),V.max(0))
