// Run with node tests/work-lines-http.mjs. Uses only synthetic data and an ephemeral loopback port.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import child from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fs.realpathSync(path.dirname(fileURLToPath(import.meta.url)));
const repo = path.resolve(here,'..');
const base = fs.mkdtempSync(path.join(here, 'fixture-worklines-'));
const data = path.join(base, 'data');
const legacy = path.join(data, 'aggregated-sub.yaml');
const host = '127.0.0.1';
const endpoint = '/api/work-lines';
const oldYaml = [
  'proxies:', '  - name: "FixtureLegacy"', '    type: trojan', '    server: example.invalid',
  '    port: 443', '    password: "synthetic-password"', 'proxy-groups: []', 'rules:',
  '  - MATCH,DIRECT', ''
].join('\n');
let server, port;
let blocked = 0;

function snapshot(root = data) {
  const files = {};
  for (const dirent of fs.readdirSync(root, {withFileTypes:true})) {
    const file = path.join(root, dirent.name);
    if (dirent.isDirectory()) files[dirent.name] = snapshot(file);
    else {
      assert(dirent.isFile(), 'Unexpected fixture file type');
      files[dirent.name] = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    }
  }
  return files;
}

function request(route, body, override = {}) {
  assert(['/sub',endpoint,endpoint+'/sub/claude',endpoint+'/sub/chatgpt',endpoint+'/sub/all',
    '/api/policy-checks','/api/region-policy/check','/api/learned-rules/probe','/api/learned-rules/save','/api/unlock-check',
    '/api/check-ai-routes','/api/ai-node-audit'].includes(route));
  const headers = body ? {
    Origin: 'http://' + host + ':' + port, 'Sec-Fetch-Site':'same-origin',
    'Content-Type':'application/json', 'X-Work-Lines':'1', ...override
  } : {};
  for (const k of Object.keys(headers)) if (headers[k] === null) delete headers[k];
  return new Promise((resolve,reject) => {
    const req = http.request({host,port,path:route,method:body?'POST':'GET',headers,agent:false,
      signal:AbortSignal.timeout(4000)}, res => {
      let text = '';
      res.setEncoding('utf8').on('data', x => {text += x;});
      res.on('error',reject).on('end',() => resolve({
        status:res.statusCode, type:res.headers['content-type'] || '', cache:res.headers['cache-control'], text
      }));
    });
    req.on('error',reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

async function checkEmpty() {
  const r = await request(endpoint);
  assert.equal(r.status,200,'Work lines endpoint must be present');
  assert.match(r.type,/^application\/json\b/i);
  assert.doesNotMatch(r.text,/synthetic-password|FixtureLegacy/);
  const state = JSON.parse(r.text);
  for (const [field,expected] of Object.entries({
    ok:true,version:1,revision:0,nodes:[],plans:{},history:[]
  })) assert.deepEqual(state[field],expected,field);
}

async function checkDeny() {
  for (const name of ['claude','all']) {
    const r = await request(endpoint+'/sub/'+name);
    assert.equal(r.status,200,name);
    assert.match(r.type,/^text\/yaml(?:;|$)/i,name);
    assert.match(r.text,/^\s*-\s*["']?MATCH,REJECT["']?\s*$/m,name);
    assert.doesNotMatch(r.text,/\bDIRECT\b|FixtureLegacy|synthetic-password|example\.invalid/i,name);
  }
}

async function openFixture(entry, pass) {
  if(server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  const app = await import(pathToFileURL(entry).href+'?pass='+pass);
  server = app.startServer();
  await once(server,'listening');
  assert.equal(server.address().address,host);
  port = server.address().port;
  assert(port > 0);
  return app;
}

async function approvals(app,entry) {
  const planFile = path.join(data,'work-lines.v1.enc.json');
  const cache = path.join(data,'cache','sample.yaml');
  const at = (hours=0) => new Date(Date.now()-hours*3600000).toISOString();
  const secrets = new Set();
  let original;
  function supply({expired=[], firstName='Alpha', firstHost='alpha', address='exit-a'} = {}) {
    const state = app.loadVault();
    state.airports = [{id:'sample',name:'Demo',enabled:true,status:{ok:true},
      manualSubUrl:'https://fixture.invalid/private-feed-012',lastCheckedAt:at()}];
    const tags = [firstName,'Bravo','Charlie'];
    const servers = [firstHost,'bravo','charlie'];
    const feed = ['proxies:',...tags.map((name,i) =>
      '  - {name: "'+name+'", type: trojan, server: '+servers[i]+'.example.invalid, port: 443, password: "node-secret-'+i+'"}'
    ),''].join('\n');
    fs.writeFileSync(cache,feed);
    const rows = app.extractAndPrefixProxyBlocks(feed,'Demo');
    assert.equal(rows.length,3);
    original = ['mode: rule','proxies:',...rows.map(x=>x.yamlBlock),'proxy-groups:',
      '  - name: "Daily"','    type: select','    proxies:','      - "DIRECT"','rules:',
      '  - DOMAIN-SUFFIX,claude.ai,DIRECT','  - MATCH,Daily',''].join('\n');
    original=app.addSourceMarker(original);
    const stamp=app.sourceMarker(original,app.workSigner());
    assert(stamp&&original.includes(stamp));
    assert(original.indexOf(stamp)>original.indexOf('"Daily"')&&original.indexOf(stamp)<original.indexOf('rules:'));
    assert.notEqual(stamp,app.sourceMarker(original.replace('node-secret-0','modified'),app.workSigner()));
    fs.writeFileSync(legacy,original);
    state.nodePurityMap = {};
    state.serviceChecks = {};
    const sign = app.workSigner();
    for(const [i,n] of rows.entries()) {
      const exitProof = sign('exit',i ? 'exit-'+i : address);
      secrets.add(exitProof);
      state.nodePurityMap[n.name] = {nodeName:n.name,checkedAt:at(expired.includes(i)?25:0),
        country:'US',countries:['US'],countryConflict:false,isResidentialVerified:true,
        isBlockedCountry:false,isAbuser:false,isFakeResidential:false,resVotes:2,dcVotes:0,
        exitSources:2,exitConflict:false,exitProof,claudeOk:true,chatgptOk:true,homeSources:['ipinfo.io','api.ip.sb'],homeConflict:false};
      state.serviceChecks[n.name] = {at:at(),claudeOk:1,chatgptOk:1};
    }
    const lines = app.workSource(state,sign).nodes;
    assert.equal(lines.length,3);
    for(const n of lines) {
      state.nodePurityMap[n.name].lineProof = n.digest;
      secrets.add(n.digest);
    }
    app.saveVault(state);
    app.reviewWorkAfterSync(state);
  }
  async function view(body,expected=200) {
    const r=await request(endpoint,body);
    assert.equal(r.status,expected,'API status');
    assert.equal(r.cache,'no-store');
    assert.match(r.type,/^application\/json\b/);
    assert.doesNotMatch(r.text,/private-feed|\.invalid|node-secret|lineProof|exitProof|yamlBlock|manualSubUrl|"digest"/);
    for(const secret of secrets) assert(!r.text.includes(secret),'response exposed private evidence');
    const state = JSON.parse(r.text);
    assert.equal(state.ok,expected===200);
    return state;
  }
  async function getYaml(service) {
    const r = await request(endpoint+'/sub/'+service);
    assert.equal(r.status,200);
    assert.equal(r.cache,'no-store');
    assert.match(r.type,/^text\/yaml/);
    assert.doesNotMatch(r.text,/private-feed|lineProof|exitProof/);
    for(const secret of secrets) assert(!r.text.includes(secret),'subscription exposed private evidence');
    return r.text;
  }
  async function unchanged() {
    assert.equal(fs.readFileSync(legacy,'utf8'),original);
    assert.equal((await request('/sub')).text,original);
  }
  async function denied(s='claude') {
    const text = await getYaml(s);
    assert.match(text,/^  - MATCH,REJECT$/m);
    assert.doesNotMatch(text,/node-secret|DIRECT|AM-Work-/);
  }
  async function dedicated(s,key,index) {
    const text = await getYaml(s);
    assert.equal(text.match(/node-secret-\d+/g)?.[0],'node-secret-'+index);
    assert.doesNotMatch(text,/node-secret-2/);
    assert.match(text,/^listeners:\n.*AM-Loop-/m);
    assert.match(text,/^    listen: 127\.0\.0\.1$/m);
    assert.match(text,/^      - "AM-Guard-/m);
    assert.match(text,/^  - NETWORK,UDP,REJECT$/m);
    assert(text.includes('  - MATCH,AM-Work-'+s+'-'+key.slice(0,16)+'\n'));
    assert.doesNotMatch(text,/DIRECT|fallback|url-test|MATCH,REJECT/);
  }
  async function combined(target) {
    const all = await getYaml('all');
    assert(all.includes('  - MATCH,Daily'));
    const order=all.split('\n').filter(x=>x.startsWith('  - DOMAIN-SUFFIX,claude.ai,'));
    assert.equal(order[0],'  - DOMAIN-SUFFIX,claude.ai,'+target);
    assert.equal(order.at(-1),'  - DOMAIN-SUFFIX,claude.ai,DIRECT');
    assert(all.includes('  - PROCESS-NAME,Claude.exe,'+target));
    if(target==='REJECT')assert(!all.includes('AM-Work-claude-'));
    await unchanged();
  }

  supply();
  let state=await view();
  assert.equal(state.revision,0);
  assert.equal(state.nodes.length,3);
  assert(state.nodes.every(x=>x.home&&x.pass.claude&&x.pass.chatgpt&&!x.issue));
  const [a,b,c]=state.nodes.map(n=>n.key);
  const strict = {service:'claude',mode:'strict',keys:[a],revision:0,requireHome:true};
  const allow = {service:'chatgpt',mode:'approved',keys:[a,b],revision:1,requireHome:true};
  state=await view(strict);
  assert.equal(state.revision,1);
  assert.equal(state.plans.claude.picked,a);
  assert.equal(state.history.length,1);
  const g='AM-Work-claude-'+a.slice(0,16);
  const tag='AM-Guard-claude-0123456789abcdef';
  const group={type:'Selector',all:[tag],now:tag};
  const core={ctrlBase:'http://mock.invalid',proxiesData:{[g]:group}};
  const actual={rules:[{type:'Network',payload:'UDP',proxy:'REJECT'},{type:'Match',proxy:g}]};
  const response=async url=>({ok:true,json:async()=>url.endsWith('/configs')?{mode:'rule'}:actual});
  const result=()=>app.readWorkReceipt({},state.plans,state.nodes,{claude:[tag]},async()=>core,response);
  assert.deepEqual(await result(),{claude:'dedicated'});
  actual.rules[0].proxy='DIRECT';
  assert.notEqual((await result()).claude,'dedicated');
  actual.rules[0].proxy='REJECT';
  group.now=group.all[0]='other leaf';
  assert.deepEqual(await result(),{});
  await dedicated('claude',a,0);
  await denied('chatgpt');
  await combined('AM-Work-claude-'+a.slice(0,16));
  await view(strict,409);
  state=await view(allow);
  assert.equal(state.revision,2);
  assert.equal(state.plans.chatgpt.picked,a);
  await dedicated('chatgpt',a,0);
  const saved=fs.readFileSync(planFile,'utf8');
  for(const k of [a,b,c,'claude','chatgpt','node-secret'])assert(!saved.includes(k),'plan file not encrypted');
  supply();
  assert.deepEqual((await view()).history,state.history,'routine refresh created an event');
  assert.equal(fs.readFileSync(planFile,'utf8'),saved);

  supply({expired:[0]});
  await denied();
  await combined('REJECT');
  await dedicated('chatgpt',b,1);
  state=await view();
  assert(state.plans.claude.held);
  for(const route of ['/api/check-ai-routes','/api/ai-node-audit']){
    assert.equal((await request(route,{})).status,409,'paused approval must block old bulk route tests');
  }
  assert.equal(state.plans.claude.picked,'');
  assert.equal(state.plans.chatgpt.picked,b);
  assert.equal(state.revision,4);
  assert(state.history.some(x=>x.service==='claude'&&x.event.includes('暂停')));
  assert(state.history.some(x=>x.service==='chatgpt'&&x.event.includes('切换')));
  const revision=state.revision;
  await view({...strict,revision},409);
  supply({expired:[0,1]});
  await denied('chatgpt');
  const paused=await view();
  assert(paused.plans.chatgpt.held);
  assert.equal(paused.revision,revision+1);
  assert.notEqual(paused.plans.chatgpt.picked,c);
  await unchanged();
  app=await openFixture(entry,2);
  state=await view();
  assert.deepEqual(state.history,paused.history,'history did not survive restart');
  assert.deepEqual(state.plans,paused.plans,'approval status did not survive restart');
  supply();
  await denied();
  await denied('chatgpt');
  await combined('REJECT');
  state=await view();
  assert.deepEqual(state.history,paused.history,'refresh silently reauthorized old plans');
  await view({...strict,revision},409);
  for(const change of [{firstHost:'replacement'},{firstName:'Renamed'},{address:'another-exit'}]) {
    state=await view({...strict,revision:state.revision});
    await dedicated('claude',a,0);
    const before=state.revision;
    supply(change);
    await denied();
    await combined('REJECT');
    state=await view();
    assert.equal(state.revision,before+1);
    assert(state.plans.claude.held);
    assert.notEqual(state.nodes[0].key,a);
    assert(!state.nodes[0].issue,'signed replacement should be eligible only after review');
    await view({...strict,revision:state.revision},409);
    supply();
    await denied();
    assert.equal((await view()).revision,state.revision);
  }
  state=await view({...strict,revision:state.revision});
  await dedicated('claude',a,0);
  for(const service of ['claude','chatgpt']) {
    state=await view({service,mode:'auto',keys:[],requireHome:false,revision:state.revision});
    await denied(service);
  }
  assert.deepEqual(state.plans,{});
  await denied('all');
  await unchanged();
  assert.equal(state.history.length,state.revision);
  console.log('Synthetic approvals passed. Strict + approved, profile precedence, revocation, expiry, refresh, restart, source/exit change, manual recovery, encrypted history and redaction.');
}

try {
  // Copy source files only. This tree never contains the installed app, caches or real credentials.
  for (const dir of ['lib','rules']) {
    fs.mkdirSync(path.join(base,dir));
    for (const e of fs.readdirSync(path.join(repo,dir),{withFileTypes:true})) {
      if (e.isFile()) fs.copyFileSync(path.join(repo,dir,e.name),path.join(base,dir,e.name),fs.constants.COPYFILE_EXCL);
    }
  }
  fs.copyFileSync(path.join(repo,'package.json'),path.join(base,'package.json'),fs.constants.COPYFILE_EXCL);
  Object.assign(process.env, {
    AIRPORT_MANAGER_DATA_DIR:data,AIRPORT_MANAGER_BASE_DIR:base,
    PORT:'0',SUB_PANEL_HOST:host
  });
  for (const k of ['ADMIN_PASSWORD','ALLOW_LAN_ADMIN','AIRPORT_MANAGER_HOTFIX_ID']) delete process.env[k];
  // Drop the entire boot callback (watchers, upgrades and recompile). Skip Windows ACL subprocesses.
  const source = fs.readFileSync(path.join(repo,'server.mjs'),'utf8');
  const marker = '  server.listen(PORT, bindHost, () => {';
  assert.equal(source.split(marker).length,2,'Verify server startup boundary before running this fixture');
  const code = source.slice(0,source.indexOf(marker))
    .replace('function hardenPrivateFile(filePath) {','function hardenPrivateFile(filePath) { return;')
    .replace('async function readWorkReceipt(settings,decisions,nodes,channels){',
        'export async function readWorkReceipt(settings,decisions,nodes,channels,detectMihomoController=async()=>({}),fetch){')
    .replace('function startServer() {','export function startServer() {');
  assert(code.includes('function hardenPrivateFile(filePath) { return;'));
  assert(code.includes('export async function readWorkReceipt('));
  assert(code.includes('export function startServer() {'));
  assert(!code.includes('startBackgroundWatchers();'));
  const entry = path.join(base,'server.mjs');
  fs.writeFileSync(entry,code+"  return server.listen(0, '127.0.0.1');\n}\n"+
    "export {loadVault,saveVault,workSigner,workSource,reviewWorkAfterSync,sourceMarker,addSourceMarker};\n",{flag:'wx'});
  const deny = () => { blocked++; throw Error('Disabled in offline fixture'); };
  globalThis.fetch = async () => deny();
  globalThis.setInterval = deny;
  for (const key of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']) child[key] = deny;
  syncBuiltinESMExports();
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function(...args) {
    const opts = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (!port || opts?.host !== host || Number(opts.port) !== port || opts.path) return deny();
    return connect.apply(this,args);
  };
  const app = await openFixture(entry,1);
  await checkEmpty();
  const evidence = JSON.parse((await request('/api/policy-checks')).text);
  assert.equal(evidence.policy.schema,2);
  assert.ok(evidence.policy.watch.total>=50);
  assert.equal((await request('/api/region-policy/check',{})).status,403);
  assert.equal((await request('/api/learned-rules/probe',{domain:'fixture.invalid'})).status,410);
  assert.equal((await request('/api/learned-rules/save',{domain:'www.example.com'})).status,400);
  assert.equal((await request('/api/learned-rules/save',{domain:'127.0.0.1',confirm:true,localOnly:true,target:'DIRECT'})).status,400);
  assert.equal((await request('/api/unlock-check',{})).status,400);
  assert.equal((await request('/sub')).status,404);
  await checkDeny();
  assert(!fs.existsSync(legacy));
  fs.writeFileSync(legacy,oldYaml,{flag:'wx'});
  assert.equal((await request('/sub')).text,oldYaml);
  const before = snapshot();
  const strict = {service:'claude',mode:'strict',keys:['unknown'],revision:0,requireHome:true};
  const auto = {...strict,mode:'auto',keys:[],requireHome:false};
  for (const [name,body,headers,expected] of [
    ['cross-origin',auto,{Origin:'https://example.invalid'},[403]],
    ['cross-site',auto,{'Sec-Fetch-Site':'cross-site'},[403]],
    ['foreign referer',auto,{Origin:null,Referer:'https://example.invalid/'},[403]],
    ['missing version',auto,{'X-Work-Lines':null},[400,403,409,412,422,428]],
    ['unknown version',auto,{'X-Work-Lines':'2'},[400,403,409,412,422,428]],
    ['wrong revision',{...auto,revision:1},{},[400,409,412,422]],
    ['unknown node',strict,{},[400,409,422]],
    ['empty strict',{...strict,keys:[]},{},[400,409,422]]
  ]) {
    const result = await request(endpoint,body,headers);
    assert(expected.includes(result.status),name+' returned '+result.status);
    assert.deepEqual(snapshot(),before,name+' changed fixture storage');
    await checkEmpty();
  }
  await checkDeny();
  const previous = await request('/sub');
  assert.equal(previous.status,200);
  assert.equal(previous.text,oldYaml);
  assert.deepEqual(snapshot(),before,'readback changed fixture storage');
  await approvals(app,entry);
  assert.equal(blocked,0,'Unexpected network or system task was blocked');
  console.log('Work lines HTTP passed. Empty state, CSRF, version, revision, unknown and empty keys, deny-only subscriptions, unchanged storage and legacy subscription.');
} finally {
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  const resolved = fs.realpathSync(base);
  assert.equal(path.dirname(resolved),here);
  assert(/^fixture-worklines-[A-Za-z0-9]{6}$/.test(path.basename(resolved)));
  fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3});
}
