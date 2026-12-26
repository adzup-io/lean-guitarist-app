import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as R
d=np.load('hand.npz');V,W,H=d['V'],d['W'],d['H'];N=list(d['names']);ix=N.index
P=np.array([1.,0,0])
fs=['index','middle','ring','pinky']
seg=lambda f:[ix(f'{f}-finger-{s}') for s in('metacarpal','phalanx-proximal','phalanx-intermediate','phalanx-distal','tip')]
S={f:seg(f) for f in fs};T=[ix(x) for x in('thumb-metacarpal','thumb-phalanx-proximal','thumb-phalanx-distal','thumb-tip')]
def unit(v):return v/np.linalg.norm(v)
def tipw(js):return W[:,js].sum(1)
def pad(tip,dist,pal,js):   # vertex at finger pad, between tip end and palm side
  c=np.where(tipw(js)>.8)[0];ax=unit(H[tip]-H[dist]);return c[np.argmax((V[c]-H[tip])@unit(ax*.8+pal*.6))]
PAD={f:pad(S[f][4],S[f][3],P,S[f][3:]) for f in fs}
# thumb flexion axis/palmar side
tm,tp,td,tt=[H[i] for i in T]
tdir=unit(td-tp);tpal=unit(np.array([.55,-.75,-.35])-np.array([.55,-.75,-.35])@tdir*tdir)
PAD['thumb']=pad(T[3],T[2],tpal,T[2:])
c=np.where(W[:,T[2:]].sum(1)>.8)[0];PAD['thumb']=c[np.argmax((V[c]-(H[T[2]]*.4+H[T[3]]*.6))@tpal)]
def rot(ax,a,c):M=np.eye(4);M[:3,:3]=R.from_rotvec(ax*a).as_matrix();M[:3,3]=c-M[:3,:3]@c;return M
def fk(q):
  G=np.eye(4);r=R.from_rotvec(q[:3]).as_matrix()@R0;w=H[ix('middle-finger-phalanx-proximal')]
  G[:3,:3]=r;G[:3,3]=q[3:6]*100-r@w
  M=[None]*len(N);M[ix('wrist')]=G;k=6
  for f in fs:
    s=S[f];M[s[0]]=G;A=G
    a,b,c=q[k:k+3];k+=3
    dirs=unit(H[s[2]]-H[s[1]]);fx=unit(np.cross(dirs,P))
    A=A@rot(P,b,H[s[1]])@rot(fx,a,H[s[1]]);M[s[1]]=A
    A=A@rot(fx,c,H[s[2]]);M[s[2]]=A
    A=A@rot(fx,.62*c,H[s[3]]);M[s[3]]=A;M[s[4]]=A
  A=G@(lambda m:m)(np.vstack([np.c_[R.from_rotvec(q[k:k+3]).as_matrix(),H[T[0]]-R.from_rotvec(q[k:k+3]).as_matrix()@H[T[0]]],[0,0,0,1]]));M[T[0]]=A
  fx=unit(np.cross(tdir,tpal))
  A=A@rot(fx,q[k+3],H[T[1]]);M[T[1]]=A
  A=A@rot(fx,q[k+4],H[T[2]]);M[T[2]]=A;M[T[3]]=A
  return np.array(M)
def skin(M,vi=slice(None)):
  A=np.einsum('vb,bij->vij',W[vi],M[:,:3,:]);return np.einsum('vij,vj->vi',A[:,:,:3],V[vi])+A[:,:,3]
fv=np.array([0,.6,.8]);pv=np.array([0,.8,-.6])
R0=np.c_[np.cross(pv,fv),pv,fv]@np.c_[np.array([0,1.,0]),P,np.array([0,0,-1.])].T
fret=lambda n:-648*(1-2**(-n/12))
sy=lambda s,x:(3.5-s)*(7.2+(-x)/648*3.2)   # s: 1=high e..6 low E ; +y = low E
sy=lambda s,x:(s-3.5)*(7.2+(-x)/648*3.2)
CH={'Em':{'middle':(5,-54),'ring':(4,-65)},'Am':{'index':(2,-29),'middle':(4,-53),'ring':(3,-65)},'C':{'index':(2,-29),'middle':(4,-60),'ring':(5,-95)},'D':{'index':(3,-60),'middle':(1,-60),'ring':(2,-95)},'G':{'index':(5,-60),'middle':(6,-94),'ring':(1,-96)}}
jt=lambda M,i:M[i][:3,:3]@H[i]+M[i][:3,3]
lo=np.array([-.9]*3+[-3,-3,-3]+[-.35,-.32,.0]*4+[-1.1]*3+[-.5,-.4]);hi=np.array([.9]*3+[3,3,3]+[1.5,.32,1.75]*4+[1.1]*3+[.9,1.2])
def cap(a,b,c,d_,n=6):
  t=np.linspace(0,1,n)[:,None];x=a*(1-t)+b*t;y=c*(1-t)+d_*t
  return np.sqrt(((x[:,None]-y[None])**2).sum(-1)).min()
import sys
WR=float(sys.argv[2]) if len(sys.argv)>2 else .8
def res(q,ch,full=False):
  M=fk(q);X=skin(M);r=[]
  for f in fs:
    p=X[PAD[f]];dd=unit(jt(M,S[f][4])-jt(M,S[f][3]))
    if f in ch:
      s,x=ch[f];r+=list((p-[x,sy(s,x),1.2])*1.5);r+=[5*max(0,.62-(-dd[2])),]
    else:
      tgt={'index':(-26,2,17),'pinky':(min(x for _,x in ch.values())-27,-6,19)}[f];r+=list((p-np.array(tgt))*.12);r+=[1.5*max(0,.55-(-dd[2]))]
  p=X[PAD['thumb']];r+=[(p[0]-np.mean([x for _,x in ch.values()])-8)*.18,(p[1]+4)*.15,(p[2]+20.5)*1.0]
  # collisions with neck solid (rounded back) and fretboard top
  hw=22+(-X[:,0])/648*8;ins=np.minimum(hw-np.abs(X[:,1]),np.minimum(.8-X[:,2],X[:,2]+20.5*np.sqrt(np.clip(1-(X[:,1]/hw)**2*.75,0,1))))
  ins=np.where(X[:,0]<0,ins,-1);pen=np.clip(ins,0,None);r+=list(np.sort(pen)[-60:]*.9)
  for a,b in zip(fs,fs[1:]):
    for u,v_,m in((3,4,13.5),(2,3,15.5)):
      r.append(.8*max(0,m-1.5-cap(jt(M,S[a][u]),jt(M,S[a][v_]),jt(M,S[b][u]),jt(M,S[b][v_]))))
  k=6
  for f in fs: r+=[2.2*max(0,q[k]-.75)+.3*(q[k]-.6),1.0*q[k+1],.5*(q[k+2]-1.0)];k+=3
  r+=list(q[k:k+3]*.9)+[.5*q[k+3],.6*(q[k+4]-.25)];r+=list(q[:3]*WR)
  return np.array(r)
def solve(ch,n=10):
  rng=np.random.default_rng(1);best=None
  for i in range(n):
    q=np.zeros(23);q[3:6]=[-.60,-.38,.18];q[6:18]=[.6,0,1.1]*4;q+=rng.normal(size=23)*.12*(i>0);q=np.clip(q,lo+.01,hi-.01)
    s=least_squares(res,q,args=(ch,),bounds=(lo,hi),max_nfev=60)
    if best is None or s.cost<best.cost:best=s
    pass
  return best.x
if __name__=='__main__':
  for name,ch in [(k,CH[k]) for k in sys.argv[1].split(',')]:
    q=solve(ch,24);M=fk(q);X=skin(M)
    print(name,round(.5*(res(q,ch)**2).sum(),2),ch)
    for f in PAD:print(f,np.round(X[PAD[f]],1))
    hw=22+(-X[:,0])/648*8;ins=np.minimum(hw-np.abs(X[:,1]),np.minimum(.0-X[:,2],X[:,2]+20));print('maxpen',ins[X[:,0]<0].max())
    J={f:[jt(M,i) for i in S[f]] for f in fs};J['thumb']=[jt(M,i) for i in T];U={f:M[S[f][4]][:3,:3]@P for f in fs};U['thumb']=M[T[3]][:3,:3]@tpal
    np.savez(f'poses/xpose_{name}.npz',**{'J_'+k:np.array(v) for k,v in J.items()},**{'U_'+k:v for k,v in U.items()},G=M[ix('wrist')],Hw=H[ix('wrist')],**{'P_'+k:X[v] for k,v in PAD.items()})
    np.savez(f'poses/pose_{name}.npz',X=X,q=q,M=M)
