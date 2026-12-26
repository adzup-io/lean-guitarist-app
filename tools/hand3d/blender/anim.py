import sys;sys.argv=['x','Em']
from solve import *
import json
C=['Em','Am','C','G','D'];Q={c:np.load(f'poses/pose_{c}.npz')['q'] for c in C};F=9;out={}
def enc(q):
  r=[]
  for m in fk(q):
    o=R.from_matrix(m[:3,:3]).as_quat();r+=[round(float(v),4) for v in m[:3,3]*.01]+[round(float(v),4) for v in o]
  return r
for i,a in enumerate(C):
  for b in C[i+1:]:
    fr=[]
    for n in range(F):
      k=n/(F-1);q=Q[a]*(1-k)+Q[b]*k;l=np.sin(np.pi*k)**.7
      for j in range(4):q[6+3*j]-=.30*l;q[8+3*j]-=.22*l
      fr.append(enc(q))
    out[a+b]=fr
tips={f:[ix(f'{f}-finger-phalanx-distal'),*(np.round((H[S[f][4]]-10*P)*.01,3).tolist())] for f in fs}
json.dump({'bones':len(N),'pairs':out,'tips':tips},open('../web/moves.json','w'),separators=(',',':'))
