// Wires strung by hand: which square holds the one walked into, and what it takes to notice it.
import fs from "node:fs"; import path from "node:path"; const s=fs.readFileSync(path.join(process.argv[2],"module/snares.mjs"),"utf8"); const m=n=>s.match(new RegExp("export (function "+n+"[\\s\\S]*?\\n}|const "+n+" = [^\\n]*)"))[1];
const {crossedAt,noticeDc}=new Function("SAGA",m("crossedAt")+";"+m("noticeDc")+";return {crossedAt,noticeDc}")({wire:{watched:10}});
const a={x:200,y:0},b={x:200,y:300},eq=(x,y,w)=>{if(x!==y){console.log("FAIL",w,x,y);process.exitCode=1}};
eq(crossedAt([{x:50,y:50},{x:150,y:50},{x:250,y:50}],a,b),2,"across");eq(crossedAt([{x:50,y:350},{x:350,y:350}],a,b),-1,"past the end");
eq(crossedAt([{x:200,y:50},{x:300,y:50}],a,b),-1,"steps off");eq(crossedAt([{x:100,y:50},{x:200,y:50}],a,b),1,"onto it");eq(crossedAt([{x:50,y:50},{x:50,y:250}],a,b),-1,"along");
eq(crossedAt([{x:350,y:50},{x:250,y:50},{x:150,y:50}],{x:220,y:0},{x:220,y:300}),1,"in the square before");eq(noticeDc({dc:20,watched:["x"]},"x"),10,"seen set");eq(noticeDc({dc:20,watched:[]},"x"),20,"not seen"); if(!process.exitCode)console.log("ok");
