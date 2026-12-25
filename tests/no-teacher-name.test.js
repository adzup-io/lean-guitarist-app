/* No teacher is named in anything a player sees (Cliff, 4 Dec 2026: the teacher may change).
   Success: no file the app serves names a teacher outside a code comment. One line is left out on
   purpose: the weekly board's list of names a player may not take (js/board.js), which no one sees.
   Lesson text comes from the lesson cards (Baserow table 876) and is not in this repo.
   Run: node tests/no-teacher-name.test.js */
const fs=require("fs"), path=require("path"), root=path.join(__dirname,"..");
const NAMES=/joakim|groesvik|kenjy/i;
const walk=d=>fs.readdirSync(path.join(root,d),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):[path.join(d,e.name)]);
const files=["index.html","manifest.webmanifest","sw.js"].concat(walk("js"),walk("css")).filter(f=>/\.(html|js|css|webmanifest)$/.test(f));
const hits=(file,text)=>text
  .replace(/\/\*[\s\S]*?\*\//g,m=>m.replace(/[^\n]/g," ")).replace(/<!--[\s\S]*?-->/g,m=>m.replace(/[^\n]/g," ")).replace(/^\s*\/\/.*$/gm,"")
  .split("\n").map((l,i)=>[file+":"+(i+1),l.trim()]).filter(([,l])=>NAMES.test(l))
  .filter(([,l])=>!(file===path.join("js","board.js")&&/^'lean guitarist','joakim'/.test(l)));
let bad=0;
const ok=(n,c,d)=>{ if(!c) bad++; console.log((c?"PASS  ":"FAIL  ")+n+(d?"  "+d:"")); };
ok("the check itself catches a name",hits("x.js","a='Joakim\\'s lessons';").length===1);
ok("the check itself passes a comment",hits("x.js","/* Joakim */ a=1;").length===0);
const found=files.flatMap(f=>hits(f,fs.readFileSync(path.join(root,f),"utf8")));
ok("no teacher's name in "+files.length+" served files",files.length>30&&!found.length,found.map(x=>x.join(" ")).join(" | "));
process.exit(bad?1:0);
