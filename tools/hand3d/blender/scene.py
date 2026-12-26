import bpy,sys,math,numpy as np
from mathutils import Vector
S=.01 # mm -> scene units (1 unit = 100mm)
fret=lambda n:-648*(1-2**(-n/12))
sy=lambda s,x:(s-3.5)*(7.2+(-x)/648*3.2)
hw=lambda x:22+max(0,-x)/648*8
def mat(name,col,rough=.5,metal=0,**k):
  m=bpy.data.materials.new(name);m.use_nodes=True;b=m.node_tree.nodes['Principled BSDF']
  b.inputs['Base Color'].default_value=(*col,1);b.inputs['Roughness'].default_value=rough;b.inputs['Metallic'].default_value=metal
  for a,v in k.items(): b.inputs[a.replace('_',' ')].default_value=v
  return m
def ramp(m,vec,c1,c2,scale,detail=6,stretch=(1,1,1),bump=0,lo=.35,hi=.65):
  t=m.node_tree;n=t.nodes;l=t.links;b=n['Principled BSDF']
  tc=n.new('ShaderNodeTexCoord');mp=n.new('ShaderNodeMapping');mp.inputs['Scale'].default_value=stretch
  nz=n.new('ShaderNodeTexNoise');nz.inputs['Scale'].default_value=scale;nz.inputs['Detail'].default_value=detail
  r=n.new('ShaderNodeValToRGB');r.color_ramp.elements[0].color=(*c1,1);r.color_ramp.elements[1].color=(*c2,1);r.color_ramp.elements[0].position=lo;r.color_ramp.elements[1].position=hi
  l.new(tc.outputs['Object'],mp.inputs[0]);l.new(mp.outputs[0],nz.inputs['Vector']);l.new(nz.outputs[0],r.inputs[0]);l.new(r.outputs[0],b.inputs['Base Color'])
  if bump:
    bp=n.new('ShaderNodeBump');bp.inputs['Strength'].default_value=bump;bp.inputs['Distance'].default_value=.004;l.new(nz.outputs[0],bp.inputs['Height']);l.new(bp.outputs[0],b.inputs['Normal'])
def mesh(name,v,f,m,smooth=True):
  me=bpy.data.meshes.new(name);me.from_pydata([[c*S for c in p] for p in v],[],[list(map(int,x)) for x in f]);me.update()
  o=bpy.data.objects.new(name,me);bpy.context.collection.objects.link(o);me.materials.append(m)
  if smooth: me.shade_smooth()
  return o
def loft(name,secs,m,smooth=True):
  n=len(secs[0]);v=[p for s in secs for p in s];f=[]
  for i in range(len(secs)-1):
    for j in range(n):f.append([i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j])
  f+=[list(range(n))[::-1],[(len(secs)-1)*n+j for j in range(n)]];o=mesh(name,v,f,m,smooth)
  bpy.context.view_layer.objects.active=o;o.select_set(True);bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.normals_make_consistent();bpy.ops.object.mode_set(mode='OBJECT');o.select_set(False)
  if smooth:o.data.shade_auto_smooth(use_auto_smooth=True,angle=.6) if hasattr(o.data,'shade_auto_smooth') else None
  return o
def tube(name,pts,r,m,n=10):
  secs=[];
  for i,p in enumerate(pts):
    d=Vector(pts[min(i+1,len(pts)-1)])-Vector(pts[max(i-1,0)]);d.normalize();u=d.cross(Vector((0,0,1)) if abs(d.z)<.9 else Vector((0,1,0))).normalized();w=d.cross(u)
    secs.append([tuple(Vector(p)+(u*math.cos(a)+w*math.sin(a))*r) for a in [2*math.pi*k/n for k in range(n)]])
  return loft(name,secs,m)
def guitar(xend=-330,pressed={}):
  O=[]
  wood=mat('neckwood',(.42,.2,.09),.38,Coat_Weight=.4);ramp(wood,0,(.23,.09,.035),(.42,.19,.08),5,8,(.35,4,4))
  rose=mat('rosewood',(.05,.02,.012),.5);ramp(rose,0,(.018,.008,.005),(.085,.034,.018),6,10,(.4,7,7),bump=.15)
  ni=mat('nickel',(.75,.73,.68),.22,1);st=mat('string',(.8,.76,.68),.3,1);br=mat('bronze',(.72,.47,.24),.34,1);bone=mat('bone',(.8,.74,.6),.4);pearl=mat('pearl',(.85,.87,.84),.2);blk=mat('head',(.012,.009,.008),.45)
  xs=np.linspace(0,xend,24)
  O.append(loft('neck',[[(x,hw(x)*math.cos(a)*(1.0),-6-15*abs(math.sin(a))**.85) for a in np.linspace(math.pi,2*math.pi,28)]+[(x,hw(x),-4.5),(x,-hw(x),-4.5)][:2] for x in xs],wood))
  O.append(loft('board',[[(x,-hw(x),-4.6),(x,hw(x),-4.6),(x,hw(x),-.7)]+[(x,y,-.7*(y/hw(x))**2) for y in np.linspace(hw(x)-.8,-hw(x)+.8,12)]+[(x,-hw(x),-.7)] for x in xs],rose,False))
  for n in range(1,9):
    if fret(n)>xend:
      h=hw(fret(n))-.3;O.append(tube(f'fret{n}',[(fret(n),y,.1-.7*(y/h)**2) for y in np.linspace(-h,h,16)],1.05,ni))
  for n in(3,5,7):
    x=(fret(n)+fret(n-1))/2
    if x>xend: O.append(loft(f'dot{n}',[[(x+3*math.cos(a),3*math.sin(a),z) for a in np.linspace(0,2*math.pi,28,endpoint=False)] for z in(-1,.06)],pearl,False))
  O.append(loft('nut',[[(x,-21.5,-4),(x,21.5,-4),(x,21.5,2.2),(x,-21.5,2.2)] for x in(0,2.5,5)],bone,False))
  # headstock tilted back
  hp=[(5,22),(22,25),(38,34),(170,36),(178,30),(180,0),(178,-30),(170,-36),(38,-34),(22,-25),(5,-22)]
  hz=lambda x:-3-(x-5)*.2
  O.append(loft('headstock',[[(x,y,hz(x)+dz) for x,y in hp] for dz in(0,-14)],wood,False))
  O.append(loft('veneer',[[(x,y*.995,hz(x)+dz) for x,y in hp] for dz in(.5,0)],blk,False))
  pegs={6:(58,20),5:(98,20),4:(138,20),3:(138,-20),2:(98,-20),1:(58,-20)};gau={1:.17,2:.22,3:.33,4:.42,5:.55,6:.7}
  for s in range(1,7):
    g=gau[s];zz=lambda x:2.3+(-x)/648*2.6;px,py=pegs[s]
    pts=[(x,sy(s,x),zz(x)) for x in np.linspace(xend,0,60)]
    if s in pressed:
      fx,fn=pressed[s];fr=fret(fn);z0=1.15+g*.9;pts=[(x,sy(s,x),z0+(zz(xend)-z0)*(fr-x)/(fr-xend)) for x in np.linspace(xend,fr,40)]+[(fx,sy(s,fx),.95+g*.6)]+[(x,sy(s,x),1.2+(zz(0)-1.2)*(x-fx)/(-fx)) for x in np.linspace(fx+6,0,14)]
    pts+=[(4,sy(s,0),2.35),(px,py*.86,hz(px)+7)]
    O.append(tube(f'string{s}',pts,g,br if s>2 else st,8))
    O.append(loft(f'post{s}',[[(px+r*math.cos(a),py+r*math.sin(a),hz(px)+z) for a in np.linspace(0,2*math.pi,20,endpoint=False)] for r,z in((5,0),(5,1.5),(3,1.6),(2.4,6),(3,10),(2.4,10.6))],ni))
    sg=1 if py>0 else -1
    O.append(tube(f'shaft{s}',[(px,sg*30,hz(px)-9),(px,sg*46,hz(px)-9)],1.8,ni));O.append(loft(f'key{s}',[[(px+rx*math.cos(a),sg*yy,hz(px)-9+rz*math.sin(a)) for a in np.linspace(0,2*math.pi,20,endpoint=False)] for yy,rx,rz in((44,3,2),(47,7,3.4),(55,8.5,3.2),(60,7,2.4),(61,4,1.2))],ni))
  return O
def hand(pose):
  X=np.load(pose)['X'];d=np.load('hand.npz');m=mat('skin',(.75,.42,.29),.46)
  ramp(m,0,(.60,.29,.19),(.78,.47,.34),9,6,(1,1,1),bump=.12,lo=.3,hi=.7);b=m.node_tree.nodes['Principled BSDF']
  b.inputs['Subsurface Weight'].default_value=.22;b.inputs['Subsurface Radius'].default_value=(.06,.022,.012);b.inputs['Subsurface Scale'].default_value=.5
  F=d['F'];o=mesh('hand',X,F,m);uv=o.data.uv_layers.new(name='UVMap');uv.data.foreach_set('uv',d['uv'].ravel())
  import bmesh
  bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-4);bm.to_mesh(o.data);bm.free();o.data.shade_smooth()
  s=o.modifiers.new('s','SUBSURF');s.levels=s.render_levels=2
  return o
def extras(name):
  # fingernails, projected onto the hand surface, plus a sleeve over the wrist
  h=bpy.data.objects['hand'];dg=bpy.context.evaluated_depsgraph_get();e=h.evaluated_get(dg);d=np.load(f'poses/xpose_{name}.npz')
  nm=mat('nail',(.80,.50,.42),.22,Coat_Weight=.25);out=[]
  for f in('index','middle','ring','pinky','thumb'):
    J=d['J_'+f];a=J[-1]-J[-2];a/=np.linalg.norm(a);n=-d['U_'+f];n=n-a*(n@a);n/=np.linalg.norm(n);s=np.cross(a,n);k={'pinky':.8,'thumb':1.25}.get(f,1.);w,l=4.9*k,6.0*k;c0=J[-1]+a*(-1.0 if f!='thumb' else -2)
    v=[];fc=[];nr,na=7,32
    for i in range(nr+1):
      for j in range(na):
        t=2*math.pi*j/na;r=i/nr;cu,su=math.cos(t),math.sin(t);px=w*r*math.copysign(abs(cu)**.75,cu);py=l*r*math.copysign(abs(su)**.75,su)
        o=c0+a*py+s*px+n*25;ok,p,_,_=e.ray_cast(Vector(o*S),Vector(-n));p=np.array(p)/S if ok else o-n*20
        v.append(p+n*(.38 if r<.95 else -.25))
    for i in range(nr):
      for j in range(na):fc.append([(i+1)*na+j,(i+1)*na+(j+1)%na,i*na+(j+1)%na,i*na+j])
    o=mesh('nail_'+f,v,fc,nm);out.append(o)
  cl=mat('cloth',(.035,.06,.11),.9);ramp(cl,0,(.02,.035,.07),(.05,.085,.15),60,4,(1,1,1),bump=.5)
  X=np.load(f'poses/pose_{name}.npz')['X'];G=d['G'];f=G[:3,:3]@np.array([0,0,-1.]);sx=G[:3,:3]@np.array([0,1.,0]);nx=np.cross(f,sx);rest=np.load('hand.npz')['V'];ring=X[rest[:,2]>66];c=ring.mean(0)
  secs=[]
  for t,k in((-2,.93),(-5,1.0),(-3,1.06),(4,1.08),(9,1.03),(30,1.06),(60,1.12),(100,1.2),(150,1.3)):
    secs.append([tuple(c-f*t+(sx*math.cos(q)*31+nx*math.sin(q)*24)*k*(1+.012*math.sin(5*q+t*.12))) for q in np.linspace(0,2*math.pi,40,endpoint=False)])
  out.append(loft('sleeve',secs,cl));return out
def light():
  sc=bpy.context.scene;w=bpy.data.worlds.new('w');sc.world=w;w.use_nodes=True;w.node_tree.nodes['Background'].inputs[0].default_value=(.75,.8,.9,1);w.node_tree.nodes['Background'].inputs[1].default_value=.45
  t=w.node_tree;lp=t.nodes.new('ShaderNodeLightPath');b2=t.nodes.new('ShaderNodeBackground');b2.inputs[0].default_value=(.21,.125,.07,1);b2.inputs[1].default_value=.7;mx=t.nodes.new('ShaderNodeMixShader');t.links.new(lp.outputs[0],mx.inputs[0]);t.links.new(t.nodes['Background'].outputs[0],mx.inputs[1]);t.links.new(b2.outputs[0],mx.inputs[2]);t.links.new(mx.outputs[0],t.nodes['World Output'].inputs[0])
  def area(p,e,s,c,t=(-.6,0,0)):
    l=bpy.data.lights.new('a','AREA');l.energy=e;l.size=s;l.color=c;o=bpy.data.objects.new('a',l);sc.collection.objects.link(o);o.location=p;o.rotation_euler=(Vector(t)-Vector(p)).to_track_quat('-Z','Y').to_euler()
  area((-4,5,6),420,3,(1,.93,.84));area((5,1,5),130,4,(.8,.88,1));area((0,-2,-6),160,4,(1,.9,.8))
def cam(p,t,lens,dof=None,up=None):
  sc=bpy.context.scene;c=bpy.data.cameras.new('c');o=bpy.data.objects.new('c',c);sc.collection.objects.link(o);o.location=p
  z=(Vector(p)-Vector(t)).normalized();u=Vector(up or(0,1,0));x=u.cross(z).normalized();y=z.cross(x)
  from mathutils import Matrix
  o.matrix_world=Matrix(((x.x,y.x,z.x,p[0]),(x.y,y.y,z.y,p[1]),(x.z,y.z,z.z,p[2]),(0,0,0,1)));c.lens=lens
  if dof:c.dof.use_dof=True;c.dof.focus_distance=(Vector(p)-Vector(t)).length;c.dof.aperture_fstop=dof
  sc.camera=o
VIEWS={'front':((-.6,.1,5.2),(-.5,-.3,0),62,None,None),'player':((-.75,4.1,1.7),(-.6,-.1,0),62,None,(0,-.1,1)),'thumb':((-.2,1.6,-5),(-.55,-.2,0),60,None,None),'close':((1.6,.9,2.0),(-.58,.05,.05),75,None,None)}
def setup(w,h,spp):
  sc=bpy.context.scene;sc.render.engine='CYCLES';sc.cycles.device='CPU';sc.cycles.samples=spp;sc.cycles.use_denoising=True;sc.render.resolution_x=w;sc.render.resolution_y=h;sc.view_settings.view_transform='AgX';sc.view_settings.look='AgX - Medium High Contrast';sc.view_settings.exposure=.1;sc.render.threads_mode='AUTO'
