// node --test tests/work-hotfix.mjs. No app process, network or production data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import child from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {createHotfixManager} from '../lib/hotfix.mjs';

const server = (v=1) => [
  "import * as WorkNet from './lib/work-gateway.mjs';",
  "import * as Work from './lib/work-lines.mjs';",
  "throw Error('Preflight must never run candidate code!');",
  'const runtimeGate=WorkNet.createGate({});',
  "if(!isCloudMode)server.on('connect',runtimeGate.accept);",
  'view.gatewayVersion='+v+';',
  'text=WorkNet.guardedProfile(sub,snap,sign,port);',
].join('\n');
const ui = (v=1) => '<script id="work-lines-ui" data-work-gateway="'+v+'">void 0;</script>';
const ordinary = 'export const baseVersion="3.3.4";';
const deps = {
  'lib/work-gateway.mjs':[
    "import {collectExitEvidence} from './purity.mjs';",
    "import {randomBytes} from 'node:crypto';",
    "export function guardedProfile(){}",
    "export function makeChannel(){}",
    "export function allowedDestination(){}",
    "export function verifyChannel(){}",
    "export function createGate(){return {accept(){}}}",
  ].join('\n'),
  'lib/work-lines.mjs':'export function reviewWork(){} export function workCatalog(){} export function authorize(){} export function profileFor(){}',
  'lib/purity.mjs':"export {collectExitEvidence} from './evidence.mjs';",
  'lib/evidence.mjs':'export function collectExitEvidence(){}',
};
const sha = s=>crypto.createHash('sha256').update(s).digest('hex');

function fixture(t,{current=server(),html=ui(),hasWorkPlans}={}){
  const tmp=fs.realpathSync(os.tmpdir());
  const root=fs.mkdtempSync(path.join(tmp,'am-work-test-'));
  const appDir=path.join(root,'bundle'),dataDir=path.join(root,'mock-data'),baseAppDir=path.join(root,'base');
  const ptr=path.join(dataDir,'hotfix-active.json');
  const previous=JSON.stringify({hotfixId:'3.3.4+hot1',dir:appDir,serverPath:path.join(appDir,'server.mjs')});
  const target=path.join(dataDir,'hot-releases','3.3.4_hot2');
  const oldFetch=globalThis.fetch,oldSpawn=child.spawn;
  let attempts=0,updates={};
  const logs=[];
  t.after(()=>{
    globalThis.fetch=oldFetch;
    child.spawn=oldSpawn;
    syncBuiltinESMExports();
    const resolved=fs.realpathSync(root);
    assert.equal(path.dirname(resolved),tmp);
    assert.match(path.basename(resolved),/^am-work-test-[a-z0-9]{6}$/i);
    fs.rmSync(resolved,{recursive:true,force:true});
  });
  const write=(file,contents)=>{
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,contents);
  };
  for(const [file,contents] of Object.entries({'server.mjs':current,'public/index.html':html,...deps})){
    write(path.join(appDir,file),contents);
  }
  write(path.join(baseAppDir,'server.mjs'),ordinary);
  write(ptr,previous);
  write(path.join(target,'keep.txt'),'unrelated');
  child.spawn=()=>{attempts++;return {unref(){}}};
  syncBuiltinESMExports();
  globalThis.fetch=async url=>{
    if(url.includes('hotfix-manifest.json')){
      const files=Object.entries(updates).map(([path,content])=>({path,sha256:sha(content)}));
      return new Response(JSON.stringify({hotfixId:'3.3.4+hot2',requiresRestart:false,commitSha:'a'.repeat(40),files}));
    }
    const file=Object.keys(updates).find(x=>url.endsWith('/'+x));
    assert.ok(file,'unexpected request');
    return new Response(updates[file]);
  };
  const manager=createHotfixManager({appDir,baseAppDir,dataDir,appVersion:'3.3.4',port:0,hasWorkPlans,pushLog:m=>logs.push(m)});
  return {manager,appDir,baseAppDir,ptr,dataDir,write,attempts:()=>attempts,
    async apply(files){updates=files;return manager.applyHotfix({force:true})},
    preserved(){
      assert.equal(attempts,0);
      assert.equal(fs.readFileSync(ptr,'utf8'),previous);
      assert.equal(fs.readFileSync(path.join(target,'keep.txt'),'utf8'),'unrelated');
      assert.deepEqual(fs.readdirSync(path.dirname(target)),['3.3.4_hot2']);
      assert.match(manager.getStatus().error,/工作线路/);
      assert.match(logs.at(-1),/已保留当前版本/);
    },
  };
}

test('a normal 3.3.4 bundle with leftover modules and no gateway remains updatable',async t=>{
  const x=fixture(t,{current:ordinary,html:'<script>void 0;</script>'});
  const result=await x.apply({'public/style.css':'body{}'});
  assert.equal(result.ok,true);
  assert.equal(result.restarting,false);
  assert.equal(x.attempts(),0);
});
test('rule-only and style-only updates reuse a compatible gateway and never evaluate server code',async t=>{
  const x=fixture(t);
  const result=await x.apply({'rules/update.json':'{}','public/theme.css':'body{}'});
  assert.equal(result.ok,true,result.error);
  assert.equal(result.restarting,false);
  assert.equal(x.attempts(),0);
});
test('a compatible future protocol and matching interface pass preflight',async t=>{
  const x=fixture(t);
  const result=await x.apply({'server.mjs':server(2),'public/index.html':ui(2)});
  assert.equal(result.ok,true,result.error);
  assert.equal(result.restarting,true);
  assert.equal(x.attempts(),1);
});
for(const [description,files] of [
  ['server downgrade',{'server.mjs':ordinary}],
  ['profile only in a comment',{'server.mjs':server().replace('text=','// text=')}],
  ['profile only in a template string',{'server.mjs':ordinary+'\nconst t=\x60\n'+server()+'\n\x60;'}],
  ['no CONNECT handler',{'server.mjs':server().replace('runtimeGate.accept','otherHandler')}],
  ['gateway version only in a comment',{'server.mjs':server().replace('view.gatewayVersion=1;', '/*view.gatewayVersion=1;*/')}],
  ['interface marker removed',{'public/index.html':'<script id="work-lines-ui">void 0;</script>'}],
  ['marker only inside HTML comment',{'public/index.html':'<!--'+ui()+'--><script>void 0;</script>'}],
  ['interface needs newer backend',{'public/index.html':ui(2)}],
  ['gateway missing namespace export',{'lib/work-gateway.mjs':deps['lib/work-gateway.mjs'].replace('guardedProfile','deprecated')}],
  ['missing transitive module',{'lib/purity.mjs':"export {collectExitEvidence} from './missing.mjs';"}],
  ['version two without the destination guard',{'server.mjs':server(2),'public/index.html':ui(2),'lib/work-gateway.mjs':deps['lib/work-gateway.mjs'].replace('allowedDestination','missing')}],
  ['missing transitive named export',{'lib/evidence.mjs':'export const absent=1;'}],
]){
  test(description+' blocks even forced updates before final directory or pointer changes',async t=>{
    const x=fixture(t);
    const result=await x.apply(files);
    assert.equal(result.ok,false);
    assert.match(result.error,/已停止热更新/);
    x.preserved();
  });
}
test('a deployed newer gateway cannot be silently replaced by protocol 1',async t=>{
  const x=fixture(t,{current:server(2),html:ui(2)});
  const result=await x.apply({'server.mjs':server(),'public/index.html':ui()});
  assert.equal(result.ok,false);
  x.preserved();
});
test('manual downgrade checks plans before touching the current pointer',async t=>{
  const x=fixture(t,{hasWorkPlans:()=>true});
  const result=await x.manager.rollbackToBase();
  assert.equal(result.ok,false);
  assert.match(result.error,/已停止回退/);
  x.preserved();
});
test('unreadable work authorization blocks an unsafe rollback',async t=>{
  const x=fixture(t,{hasWorkPlans(){throw Error('unavailable')}});
  assert.equal((await x.manager.rollbackToBase()).ok,false);
  x.preserved();
});
test('legacy caller with an encrypted work file also blocks an unsafe rollback',async t=>{
  const x=fixture(t);
  x.write(path.join(x.dataDir,'work-lines.v1.enc.json'),'not interpreted');
  assert.equal((await x.manager.rollbackToBase()).ok,false);
  x.preserved();
});
test('explicit rollback without work plans is still supported',async t=>{
  const x=fixture(t,{hasWorkPlans:()=>false});
  const result=await x.manager.rollbackToBase();
  assert.equal(result.ok,true);
  assert.equal(x.attempts(),1);
});
test('safe rollback with active plans retains the gateway contract',async t=>{
  const x=fixture(t,{hasWorkPlans:()=>true});
  fs.cpSync(x.appDir,x.baseAppDir,{recursive:true});
  const result=await x.manager.rollbackToBase();
  assert.equal(result.ok,true,result.error);
  assert.equal(x.attempts(),1);
});
