// Set AM_TEST_MIHOMO to a separately verified Mihomo binary. Never touches the
// desktop controller, a system proxy, production files or a public destination.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {once} from 'node:events';
import {execFileSync,spawn} from 'node:child_process';
import {createHash,createHmac,randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {authorize,blankWork,reviewWork,rejectOnly} from '../lib/work-lines.mjs';
import {createGate,guardedProfile,makeChannel} from '../lib/work-gateway.mjs';

const bin=process.env.AM_TEST_MIHOMO;
if(!bin){console.log('Set AM_TEST_MIHOMO and AM_TEST_MIHOMO_SHA256 to run the optional core test.');process.exit(0)}
assert(path.isAbsolute(bin));
assert.equal(createHash('sha256').update(fs.readFileSync(bin)).digest('hex'),process.env.AM_TEST_MIHOMO_SHA256);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'am-core-check-'));
const file=path.join(dir,'config.yaml'),host='127.0.0.1',key=randomBytes(32);
const sign=(l,x)=>createHmac('sha256',key).update(l+'\0'+x).digest('hex');
const asyncShell={cwd:dir,windowsHide:true,env:{SystemRoot:process.env.SystemRoot,TEMP:dir,TMP:dir,HOME:dir,USERPROFILE:dir}};
const servers=[],sockets=new Set(),hits=[],log=[];
let child,gate;
function track(s){sockets.add(s);s.on('error',()=>{});s.once('close',()=>sockets.delete(s))}
async function serve(handler){
 const server=http.createServer();server.on('connection',track);
 if(handler)server.on('connect',handler);
 server.listen(0,host);await once(server,'listening');servers.push(server);return server;
}
async function freePort(){
 const s=await serve();const p=s.address().port;await new Promise(r=>s.close(r));return p;
}
async function waitFor(fn,ms=5000){
 const end=Date.now()+ms;while(!await fn()){if(Date.now()>=end)throw Error('Core timeout');await sleep(40)}
}
function start(port,control,secret,source){
 const config=['port: '+port,'allow-lan: false','bind-address: 127.0.0.1','external-controller: 127.0.0.1:'+control,
   'secret: "'+secret+'"','geo-auto-update: false','tun:','  enable: false','dns:','  enable: false','log-level: warning',
   source.replace(/^allow-lan: false\n/m,'')].join('\n');
 fs.writeFileSync(file,config);
 execFileSync(bin,['-t','-d',dir,'-f',file],{...asyncShell,timeout:10000,stdio:'pipe'});
 child=spawn(bin,['-d',dir,'-f',file],{...asyncShell,stdio:['ignore','pipe','pipe']});
 for(const stream of [child.stdout,child.stderr])stream.on('data',buf=>{if(log.length<40)log.push(buf.toString())});
}
async function stop(){
 if(!child||child.exitCode!==null||child.signalCode)return;
 const end=once(child,'exit');child.kill();await end;
}
function request(port,hostName='work-sample.invalid'){
 return new Promise((resolve,reject)=>{
   const dest=hostName+':443';
   const req=http.request({host,port,path:dest,method:'CONNECT',headers:{Host:dest},agent:false});
   req.on('error',reject);
   req.on('connect',(r,socket)=>{
     track(socket);
     const result={socket,text:''};
     socket.on('data',buf=>result.text+=buf.toString());
     if(r.statusCode===200)socket.write('offline-echo');
     resolve(result);
   });
   req.setTimeout(3000,()=>req.destroy(Error('client timeout')));req.end();
 });
}
try{
 const now=Date.now(),doc=blankWork(),nodes=[];
 for(const leaf of ['Alpha','Bravo','Forbidden']){
   const s=await serve((req,socket)=>{
     hits.push(leaf);socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
     socket.on('data',buf=>socket.write(buf));
   });
   const name='[Test] '+leaf;
   nodes.push({name,key:sign('id',name),digest:sign('line',name),country:'US',home:true,pass:{claude:true,chatgpt:true},
      observedAt:now-500,validUntil:now+90000,serviceUntil:now+90000,
      yamlBlock:'  - {name: "'+name+'", type: http, server: 127.0.0.1, port: '+s.address().port+'}'});
 }
 const yaml=['mode: rule','proxies:',...nodes.map(n=>n.yamlBlock),'proxy-groups:',
  '  - name: "Daily"','    type: select','    proxies:','      - "REJECT"','rules:','  - MATCH,REJECT',''].join('\n');
 const snap={doc,nodes,yaml,evidence:new Map(nodes.map(n=>[n.key,sign('exit','8.8.8.8')]))};
 const approve=(id,mode,idx)=>{
   authorize(doc,nodes,{revision:doc.revision,service:id,mode,requireHome:true,keys:idx.map(i=>nodes[i].key)});
   Object.assign(doc.plans[id],{target:id==='chatgpt'?'chatgpt.com':'claude.ai',approval:randomBytes(32).toString('hex')});
   snap.decisions=reviewWork(doc,nodes);
 };
 let verified='ok',attempts=0;
 gate=createGate({resolve:(s,k)=>makeChannel(snap,s,k,sign),verify:async()=>verified,
  exclude(c){doc.plans[c.id].excluded=[...(doc.plans[c.id].excluded||[]),c.nodeKey];snap.decisions=reviewWork(doc,nodes)}});
 const panel=await serve((req,socket,head)=>{attempts++;gate.accept(req,socket,head)});
 const secret=randomBytes(12).toString('hex');
 for(const type of ['strict','approved','combined']){
   approve('claude',type==='approved'?'approved':'strict',type==='approved'?[0,1]:[0]);
   if(type==='combined')approve('chatgpt','strict',[1]);
   const source=guardedProfile(type==='combined'?'all':'claude',snap,sign,panel.address().port);
   assert.notEqual(source,rejectOnly);
   const port=await freePort(),control=await freePort();
   start(port,control,secret,source);
   const query=async name=>{
     const r=await fetch('http://'+host+':'+control+name,{headers:{Authorization:'Bearer '+secret},redirect:'error',signal:AbortSignal.timeout(500)});
     assert.ok(r.ok);return r.json();
   };
   await waitFor(async()=>{try{return !!(await query('/version')).version}catch{return false}});
   const info=await query('/rules');
   assert(info.rules.length>=2);
   if(type==='combined'){
     if(process.env.AM_SHOW_RULE_SHAPE)console.log(JSON.stringify(info.rules.filter(r=>/^(and|processname)$/i.test(r.type)).filter((v,i,a)=>i<2||/processname/i.test(v.type)||v.payload.includes('UDP')).slice(0,3).concat(info.rules.filter(r=>/processname/i.test(r.type)).slice(0,1))));
     assert(info.rules.some(r=>r.type==='AND'||r.type?.toLowerCase()==='and'));
     assert(info.rules.some(r=>r.payload==='claude.ai'&&r.proxy.startsWith('AM-Work-claude-')));
     console.log('Combined profile with two services and conflict rules loaded.');await stop();continue;
   }
   const before=hits.length;
   if(process.env.AM_SHOW_RULE_SHAPE)console.log(info.rules.map(r=>[r.type,r.payload]),(await query('/proxies')).proxies[info.rules[1].proxy].type);
   const req=await request(port);
   await waitFor(()=>req.text==='offline-echo',4000);
   assert.deepEqual(hits.slice(before),['Alpha']);
   doc.plans.claude.excluded=[nodes[0].key];snap.decisions=reviewWork(doc,nodes);
   gate.invalidate();
   await waitFor(()=>req.socket.destroyed);
   const next=await request(port);
   if(type==='strict'){
     await waitFor(()=>next.socket.destroyed);
     assert.equal(next.text,'');
     assert.deepEqual(hits.slice(before),['Alpha']);
     approve('claude','strict',[0]);
     const stale=await request(port);
     await waitFor(()=>stale.socket.destroyed);
     assert.equal(stale.text,'');
     assert.deepEqual(hits.slice(before),['Alpha']);
     console.log('Strict: TCP echo A, revoke terminates live connection, old file stays blocked even after reapproval.');
   }else{
     await waitFor(()=>next.text==='offline-echo');
     assert.deepEqual(hits.slice(before),['Alpha','Bravo']);
     console.log('Approved: revoked A, unchanged profile uses B only.');
   }
   await stop();
 }
 assert(attempts>=5);assert(!hits.includes('Forbidden'));
 console.log('Real core offline test passed, no public destinations, controller and listeners loopback only.');
}catch(e){
 const safe=([e.stdout?.toString(),e.stderr?.toString(),...log].filter(Boolean).join('\n')).replace(/[a-fA-F0-9]{20,}/g,'<redacted>');
 console.error('Core diagnostics:',safe.slice(-1100),'attempts and target counts',hits.length);
 throw e;
}finally{
 gate?.stop();for(const s of sockets)s.destroy();
 for(const s of servers)if(s.listening)s.close();
 await stop();
 assert.equal(path.dirname(dir),os.tmpdir());assert(/^am-core-check-[\w-]+$/.test(path.basename(dir)));
 fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
}
