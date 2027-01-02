import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  authorize, blankWork, fresh, groupName, isBusiness, profileFor as buildProfile, reason,
  rejectOnly, reviewWork, scopes, viewWork, workCatalog,
} from '../lib/work-lines.mjs';

// Synthetic data only. Both the subscription reader and the clock are injected.
const now = Date.parse('2027-01-01T00:00:00Z');
const profileFor=(id,plans,nodes,yaml)=>buildProfile(id,plans,nodes,yaml,now);
const at = (ms=0) => new Date(now+ms).toISOString();
const sign = (kind,value) => createHmac('sha256','only-for-local-tests').update(kind+'\0'+value).digest('hex');
function example({labels=['A','B','C'],props='type: trojan',multiline=false}={}) {
  const state={airports:[],nodePurityMap:{},serviceChecks:{}};
  const rows = labels.map((label,i)=>{
    const name = '[Test] '+label;
    const block = multiline
      ? '  - name: '+JSON.stringify(name)+'\n    '+props+'\n    server: fictional.invalid\n    port: 443\n    password: sample-private-'+i
      : '  - {name: '+JSON.stringify(name)+', '+props+', server: fictional.invalid, port: 443, password: sample-private-'+i+'}';
    state.airports.push({id:'ap'+i,name:'Test',enabled:true,manualSubUrl:'https://source.invalid/private-'+i,
      status:{ok:true},lastCheckedAt:at()});
    state.nodePurityMap[name]={nodeName:name,checkedAt:at(),country:'US',countries:['US'],countryConflict:false,
      isBlockedCountry:false,isFakeResidential:false,isAbuser:false,isResidentialVerified:true,resVotes:2,dcVotes:0,
      homeSources:['ipinfo.io','api.ip.sb'],homeConflict:false,
      exitSources:2,exitConflict:false,exitProof:sign('exit','proof-'+i),geminiOk:true,chatgptOk:true,claudeOk:true};
    state.serviceChecks[name]={at:at(),geminiOk:1,chatgptOk:1,claudeOk:1};
    return {name,yamlBlock:block};
  });
  const yaml = () => [
    'mode: rule','proxies:',...rows.map(n=>n.yamlBlock),'proxy-groups:',
    '  - name: "Daily"', '    type: select', '    proxies:', '      - "DIRECT"',
    'rules:','  - DOMAIN-SUFFIX,claude.ai,DIRECT','  - PROCESS-NAME,Claude.exe,DIRECT','  - MATCH,Daily','',
  ].join('\n');
  const input = {state,readCache:id=>rows[Number(id.slice(2))],parse:row=>[row],quota:()=>({}),sign,now};
  const read = (overrides={})=>workCatalog({...input,yaml:yaml(),...overrides});
  const attest = ()=>{for(const n of read())state.nodePurityMap[n.name].lineProof=n.digest};
  attest();
  return {state,read,yaml,rows,attest,ap:state.airports[0],rec:state.nodePurityMap[rows[0].name],
    check:state.serviceChecks[rows[0].name]};
}
const approve=(doc,nodes,keys=[nodes[0].key],extra={})=>authorize(doc,nodes,{
  revision:doc.revision,service:'claude',mode:'strict',keys,requireHome:true,...extra,
},now);

test('service names are explicit and unsupported profiles reject everything',()=>{
  for(const id of ['constructor','__proto__','toString','all','',null,{},['claude']])assert.equal(isBusiness(id),false);
  for(const id of ['unknown','all',...Object.keys(scopes)])assert.equal(profileFor(id,{},[],''),rejectOnly);
  assert.match(rejectOnly,/^  - MATCH,REJECT$/m);
  assert.doesNotMatch(rejectOnly,/DIRECT|fallback|url-test/);
});

test('expired or future checks cannot grant permission, including exact endpoints',()=>{
  assert.equal(fresh(at(-86400000+1),now),true);
  for(const time of [at(-86400000),at(1),'',undefined,'bad'])assert.equal(fresh(time,now),false);
  for(const field of ['checkedAt','lastCheckedAt','at']){
    for(const delta of [1,field==='lastCheckedAt'?-7200000:-86400000]){
      const x=example();
      (field==='checkedAt'?x.rec:field==='lastCheckedAt'?x.ap:x.check)[field]=at(delta);
      assert.throws(()=>approve(blankWork(),x.read()));
    }
  }
});

test('subscriptions must be enabled, synced, funded, present in cache and in the aggregate',()=>{
  const x=example(),first=x.read()[0];
  assert.ok(!first.issue);
  for(const q of [{isExpired:true},{isExhausted:true}]){
    assert.ok(reason(x.read({quota:()=>q})[0],'claude',false));
  }
  x.ap.status.ok=false;
  assert.throws(()=>approve(blankWork(),x.read()));
  assert.equal(x.read({readCache:()=>null}).length,0);
  assert.equal(x.read({yaml:x.yaml().replace(x.rows[0].yamlBlock,'')}).length,2);
  x.ap.enabled=false;
  assert.ok(!x.read().some(n=>n.key===first.key));
  x.ap.enabled=true;x.ap.id='../outside';
  x.read({readCache:id=>{assert.match(id,/^ap\d+$/);return null}});
});

test('no stale eligibility when country, score evidence or origin is missing or inconsistent',()=>{
  for(const override of [
    {country:'CN'},{country:'--'},{countries:['US','CA']},{countryConflict:true},
    {isBlockedCountry:true},{isAbuser:true},{isFakeResidential:true},{resVotes:1,dcVotes:1},
    {exitConflict:true},{exitConflict:undefined},{exitProof:''},{exitProof:'x'.repeat(64)},
    {exitSources:1},{exitSources:2.5},{exitSources:5},{lineProof:undefined},{lineProof:sign('line','old')},
  ]){
    const x=example();
    Object.assign(x.rec,override);
    assert.throws(()=>approve(blankWork(),x.read(),undefined,{requireHome:false}),JSON.stringify(override));
  }
});

test('residential requirement and individual AI checks are evaluated independently',()=>{
  const x=example();
  x.rec.homeSources=['api.ipapi.is'];
  assert.throws(()=>approve(blankWork(),x.read()));
  approve(blankWork(),x.read(),undefined,{requireHome:false});
  x.rec.homeSources=['api.ipapi.is','ipinfo.io'];x.rec.claudeOk=false;x.check.chatgptOk=0;
  for(const service of ['chatgpt','claude'])assert.throws(()=>approve(blankWork(),x.read(),undefined,{service}));
  for(const service of ['gemini','store','pay'])approve(blankWork(),x.read(),undefined,{service});
});

test('blocklist, prior manual exclusion, failed probes and ambiguous names never qualify',()=>{
  const x=example(),name=x.rows[0].name;
  for(const props of [{aiNodeMemory:{nodes:{[name]:{manualLock:'blocked'}}}},
    {settings:{routing:{purityRouting:{blockedPurityNodes:[name]}}}},{lastProbeReport:{deadNodes:[name]}}]){
    assert.throws(()=>approve(blankWork(),x.read({state:{...x.state,...props}})));
  }
  const same=example({labels:['X','X']}).read();
  assert.ok(same.every(n=>n.issue));
});

test('reject unsafe transport, link indirection and nested section injection',()=>{
  for(const props of ['type: trojan, skip-cert-verify: true','type: trojan, "insecure": "yes"',
    'type: trojan, skip-cert-verify: !!bool true','type: trojan, skip-cert-verify: *other',
    'type: trojan, dialer-proxy: Daily','type: trojan, routing-mark: 5',
    'type: trojan, interface-name: test','type: trojan, <<: *other','type: direct',
    'type: direct, plugin-opts: {type: http}','type: trojan\nrules:\n  - MATCH,DIRECT']){
    const x=example({props,labels:['special type: trojan test']});
    assert.ok(x.read().every(n=>n.issue),props);
  }
  const x=example({props:'type: trojan, skip-cert-verify: false'});
  approve(blankWork(),x.read());
  const unsafe=example({labels:['fake\nname']});
  assert.ok(unsafe.read().every(n=>n.issue));
});

test('strict membership never expands when 99 other choices are available',()=>{
  const x=example({labels:Array.from({length:100},(_,i)=>'Line '+i)}),doc=blankWork(),nodes=x.read();
  approve(doc,nodes);
  const decisions=reviewWork(doc,nodes,now);
  assert.equal(decisions.claude.picked,nodes[0].key);
  const other=nodes.slice(1);
  assert.equal(profileFor('claude',decisions,other,x.yaml()),rejectOnly);
  const lost=reviewWork(doc,other,now);
  assert.ok(lost.claude.held);
  assert.equal(lost.claude.picked,'');
  assert.equal(profileFor('claude',lost,nodes,x.yaml()),rejectOnly);
  const version=doc.revision;
  assert.ok(reviewWork(doc,nodes,now).claude.held);
  assert.equal(doc.revision,version);
  assert.throws(()=>approve(doc,nodes,undefined,{revision:version-1}));
  approve(doc,nodes);
  assert.equal(reviewWork(doc,nodes,now).claude.picked,nodes[0].key);
});

test('approved mode respects approval order, logs changes once and holds after all approved choices fail',()=>{
  const x=example(),nodes=x.read(),doc=blankWork(),[a,b,c]=nodes;
  approve(doc,nodes,[b.key,a.key],{mode:'approved'});
  assert.equal(reviewWork(doc,nodes,now).claude.picked,b.key);
  const others=[c,a],next=reviewWork(doc,others,now);
  assert.equal(next.claude.picked,a.key);
  assert.equal(doc.revision,2);
  reviewWork(doc,others,now);
  assert.equal(doc.revision,2);
  const one=profileFor('claude',next,others,x.yaml());
  assert.ok(one.includes(a.yamlBlock)&&!one.includes(b.yamlBlock)&&!one.includes(c.yamlBlock));
  assert.ok(reviewWork(doc,[c],now).claude.held);
  assert.ok(reviewWork(doc,nodes,now).claude.held);
});

test('service updates, subscription source changes, parameter changes and exit changes invalidate approvals',()=>{
  for(const alter of [
    x=>{x.ap.manualSubUrl+='-new'},x=>{x.rec.exitProof=sign('exit','other')},
    x=>{x.rec.country='JP';x.rec.countries=['JP']},
    x=>{x.rows[0].yamlBlock=x.rows[0].yamlBlock.replace('port: 443','port: 8443')},
    x=>{x.check.claudeOk=0},x=>{x.rec.homeSources=['ipinfo.io']},
  ]){
    const x=example(),doc=blankWork(),nodes=x.read();
    approve(doc,nodes);alter(x);x.attest();
    const refreshed=x.read();
    assert.throws(()=>approve(blankWork(),refreshed,[nodes[0].key]));
    assert.ok(reviewWork(doc,refreshed,now).claude.held);
  }
  const x=example(),doc=blankWork(),nodes=x.read();
  approve(doc,nodes);
  doc.plans.claude.scope='outdated';
  assert.ok(reviewWork(doc,nodes,now).claude.held);
});

test('single profile quotes names containing YAML and replacement characters and includes only its chosen leaf',()=>{
  const name='East, #1 : "quoted" $& $1 $$ \\ station';
  for(const multiline of [false,true]){
    const x=example({labels:[name,'B'],multiline}),nodes=x.read(),doc=blankWork();
    approve(doc,nodes);
    const plans=reviewWork(doc,nodes,now),profile=profileFor('claude',plans,nodes,x.yaml());
    assert.ok(profile.includes(nodes[0].yamlBlock));
    assert.ok(profile.includes('      - '+JSON.stringify(nodes[0].name)+'\n'));
    assert.ok(!profile.includes(nodes[1].yamlBlock));
    assert.doesNotMatch(profile,/DIRECT|fallback|url-test|Daily/);
    assert.ok(profile.endsWith('  - NETWORK,UDP,REJECT\n  - MATCH,'+groupName('claude',plans.claude)+'\n'));
  }
});

test('combined profile enforces guarded rules ahead of daily overrides and rejects only the affected service',()=>{
  const x=example(),nodes=x.read(),doc=blankWork();
  for(const service of Object.keys(scopes))approve(doc,nodes,[nodes[service==='claude'?0:1].key],{service});
  x.check.claudeOk=0;
  const freshNodes=x.read(),plans=reviewWork(doc,freshNodes,now);
  const profile=profileFor('all',plans,freshNodes,x.yaml().replaceAll('\n','\r\n'));
  const rules=profile.split('\nrules:\n')[1].split('\n');
  const ordinary=rules.indexOf('  - DOMAIN-SUFFIX,claude.ai,DIRECT');
  assert.ok(ordinary>0);
  for(const [s,[domains,processes]] of Object.entries(scopes)){
    const target=s==='claude'?'REJECT':groupName(s,plans[s]);
    const predicates=[...domains.map(d=>'DOMAIN-SUFFIX,'+d),...processes.map(p=>'PROCESS-NAME,'+p)];
    for(const t of predicates){
      const idx=rules.indexOf('  - '+t+','+target);
      assert.ok(idx>=0&&idx<ordinary,t);
      if(target!=='REJECT'){
        const udp=rules.indexOf('  - AND,((NETWORK,UDP),('+t+')),REJECT');
        assert.ok(udp>=0&&udp<idx);
      }
    }
  }
  assert.equal(profileFor('claude',plans,freshNodes,x.yaml()),rejectOnly);
  assert.ok(profile.includes('  - MATCH,Daily'));
});

test('reject corrupt, repeated or already modified base profiles',()=>{
  const x=example(),nodes=x.read(),doc=blankWork();approve(doc,nodes);
  const plans=reviewWork(doc,nodes,now),ok=x.yaml();
  for(const bad of ['',ok+'rules:\n',ok+'proxy-groups:\n',ok+'proxies:\n',
    ok.replace('mode: rule','mode: global'),ok.replace('Daily','AM-Work-old'),ok.replace('rules:','missing:')]){
    assert.equal(profileFor('all',plans,nodes,bad),rejectOnly);
  }
});

test('malformed or stale submissions cannot partially change an existing approval',()=>{
  const x=example(),nodes=x.read(),doc=blankWork();
  approve(doc,nodes);const before=structuredClone(doc);
  for(const extra of [{service:'__proto__'},{service:'all'},{revision:0},{mode:'random'},{requireHome:'false'},
    {keys:[]},{keys:[nodes[0].key,nodes[1].key]},{mode:'auto'},{mode:'approved',keys:[nodes[0].key,nodes[0].key]},
    {mode:'approved',keys:Array.from({length:9},(_,i)=>sign('k',''+i))},{keys:[sign('k','unknown')]}]){
    assert.throws(()=>approve(doc,nodes,undefined,extra));
    assert.deepEqual(doc,before);
  }
  approve(doc,nodes,[],{mode:'auto'});
  assert.deepEqual(reviewWork(doc,nodes,now),{});
  assert.equal(profileFor('claude',{},nodes,x.yaml()),rejectOnly);
});

test('invalid stored plans and repeated approvals fail closed',()=>{
  const x=example(),nodes=x.read(),doc=blankWork();approve(doc,nodes);
  for(const override of [{mode:'auto'},{keys:['bad']},{requireHome:'yes'},{keys:[]},
    {mode:'approved',keys:[nodes[0].key,nodes[0].key]}]){
    const bad=structuredClone(doc);
    Object.assign(bad.plans.claude,override);
    assert.throws(()=>reviewWork(bad,nodes,now));
  }
  for(const override of [{version:2},{revision:'0'},{plans:null},{history:null}]){
    assert.throws(()=>reviewWork({...doc,...override},nodes,now));
  }
});

test('UI and bounded history contain no raw connections, subscription secrets or proof digests',()=>{
  const x=example(),nodes=x.read(),doc=blankWork();
  for(let i=0;i<55;i++)approve(doc,nodes);
  const safe=viewWork(doc,nodes,reviewWork(doc,nodes,now));
  assert.equal(safe.history.length,50);
  const text=JSON.stringify(safe);
  for(const item of ['sample-private','source.invalid','fictional.invalid','yamlBlock',nodes[0].digest,x.rec.exitProof]){
    assert.ok(!text.includes(item));
  }
});

// Evaluate the exact predicates emitted at the head of a combined profile.
// A later REJECT cannot compensate for an earlier permissive match.
function firstRule(profile,process,host,network='TCP'){
  function applies(t){
    const [type,value]=t.split(',');
    if(type==='DOMAIN-SUFFIX')return host===value||host.endsWith('.'+value);
    if(type==='PROCESS-NAME')return process===value;
    if(type==='NETWORK')return network===value;
    return type==='MATCH';
  }
  for(const line of profile.split('\nrules:\n')[1].split('\n')){
    if(!line.startsWith('  - '))continue;
    const rule=line.slice(4),i=rule.lastIndexOf(','),cond=rule.slice(0,i);
    const terms=cond.match(/^AND,\(\(([^()]+)\),\(([^()]+)\)\)$/);
    if(terms?applies(terms[1])&&applies(terms[2]):applies(cond))return rule.slice(i+1);
  }
}

test('a paused domain or process takes precedence over an allowed process or domain for both orders',()=>{
  const x=example(),nodes=x.read();
  const profiles=[];
  for(const order of [['chatgpt','claude'],['claude','chatgpt']]){
    const doc=blankWork();
    for(const service of order)approve(doc,nodes,[nodes[service==='claude'?1:0].key],{service});
    const usable=nodes.slice(0,1),plans=reviewWork(doc,usable,now);
    const profile=profileFor('all',plans,usable,x.yaml());
    for(const network of ['TCP','UDP']){
      assert.equal(firstRule(profile,'ChatGPT.exe','api.claude.ai',network),'REJECT');
      assert.equal(firstRule(profile,'Claude.exe','chatgpt.com',network),'REJECT');
    }
    assert.equal(firstRule(profile,'ChatGPT.exe','chatgpt.com'),groupName('chatgpt',plans.chatgpt));
    assert.equal(firstRule(profile,'browser.exe','unrelated.test'),'Daily');
    profiles.push(profile);
  }
  assert.equal(profiles[0],profiles[1]);
});

test('conflicting active process and domain are denied, including UDP, independently of save order',()=>{
  const x=example(),nodes=x.read(),profiles=[];
  for(const order of [['chatgpt','claude','store'],['store','claude','chatgpt']]){
    const doc=blankWork();
    for(const service of order)approve(doc,nodes,[nodes[{chatgpt:0,claude:1,store:2}[service]].key],{service});
    const plans=reviewWork(doc,nodes,now);
    const profile=profileFor('all',plans,nodes,'find-process-mode: off\n'+x.yaml());
    assert.match(profile,/^find-process-mode: always$/m);
    assert.equal(profile.match(/^find-process-mode:/gm).length,1);
    for(const network of ['TCP','UDP']){
      for(const [proc,host] of [['ChatGPT.exe','api.claude.ai'],['codex.exe','api.anthropic.com'],
          ['Claude.exe','chatgpt.com'],['Claude.exe','sellercentral.amazon.com']]){
        assert.equal(firstRule(profile,proc,host,network),'REJECT',proc+' '+host);
      }
    }
    assert.equal(firstRule(profile,'Claude.exe','claude.ai'),groupName('claude',plans.claude));
    assert.equal(firstRule(profile,'Claude.exe','other.test'),groupName('claude',plans.claude));
    assert.equal(firstRule(profile,'browser.exe','sellercentral.amazon.com'),groupName('store',plans.store));
    assert.equal(firstRule(profile,'Claude.exe','other.test','UDP'),'REJECT');
    assert.equal(firstRule(profile,'browser.exe','sellercentral.amazon.com','UDP'),'REJECT');
    profiles.push(profile);
  }
  assert.equal(profiles[0],profiles[1]);
});

test('same leaf does not merge independently revocable services in cached profiles',()=>{
  const x=example(),nodes=x.read(),doc=blankWork();
  for(const service of ['claude','chatgpt'])approve(doc,nodes,[nodes[0].key],{service});
  const plans=reviewWork(doc,nodes,now),profile=profileFor('all',plans,nodes,x.yaml());
  assert.equal(firstRule(profile,'ChatGPT.exe','claude.ai'),'REJECT');
  assert.equal(firstRule(profile,'Claude.exe','claude.ai'),groupName('claude',plans.claude));
  assert.equal(firstRule(profile,'ChatGPT.exe','claude.ai','UDP'),'REJECT');
});

test('a fetched snapshot cannot outlive source, service or configured purity deadlines',()=>{
  for(const delta of ['source','service','purity']){
    const x=example();
    if(delta==='source')x.ap.lastCheckedAt=at(-7200000+1);
    if(delta==='service')x.check.at=at(-86400000+1);
    if(delta==='purity'){
      x.state.settings={routing:{purityRouting:{autoScanHours:6}}};
      x.rec.checkedAt=at(-21600000+1);
    }
    const nodes=x.read(),doc=blankWork();
    approve(doc,nodes);
    const plans=reviewWork(doc,nodes,now);
    assert.notEqual(profileFor('claude',plans,nodes,x.yaml()),rejectOnly);
    assert.equal(buildProfile('claude',plans,nodes,x.yaml(),now+1),rejectOnly);
    assert.ok(reviewWork(doc,nodes,now+1).claude.held);
    assert.throws(()=>authorize(blankWork(),nodes,{
      revision:0,service:'claude',mode:'strict',keys:[nodes[0].key],requireHome:true,
    },now+1));
  }
});

test('invalid, incomplete or mismatched records never authorize a guarded route',()=>{
  for(const [field,value] of [['isAbuser',undefined],['isBlockedCountry',null],['countryConflict',undefined],
    ['isFakeResidential',undefined],['countries',[]],['nodeName','[Test] Different'],
    ['resVotes','2'],['resVotes',5],['isResidentialVerified','true'],['residentialVerdict','fake_residential']]){
    const x=example();x.rec[field]=value;
    assert.throws(()=>approve(blankWork(),x.read()),field);
  }
  for(const value of ['1','Infinity',[],true,Infinity,null]){
    const x=example();x.check.claudeOk=value;
    assert.throws(()=>approve(blankWork(),x.read()));
  }
  const x=example();
  x.ap.status.ok='false';
  assert.throws(()=>approve(blankWork(),x.read()));
});

test('changed or duplicated named blocks cannot substitute an approved leaf while emitting a profile',()=>{
  const x=example(),nodes=x.read(),doc=blankWork();
  approve(doc,nodes);
  const plan=reviewWork(doc,nodes,now),source=x.yaml(),block=x.rows[0].yamlBlock;
  for(const yaml of [source.replace(block,block.replace('port: 443','port: 444')),
    source.replace(block,block+'\n'+block),source.replace(block,block+'\n'+block.replace('443','444'))]){
    assert.equal(profileFor('claude',plan,nodes,yaml),rejectOnly);
    const mixed=profileFor('all',plan,nodes,yaml);
    assert.ok(mixed===rejectOnly||firstRule(mixed,'browser.exe','claude.ai')==='REJECT');
  }
  for(const invalid of ['mode: global\n','"mode": global\n','find-process-mode: strict\nfind-process-mode: off\n',
    'rules: []\n','proxy-groups: []\n','proxies: []\n']){
    assert.equal(profileFor('all',plan,nodes,invalid+source),rejectOnly);
  }
});

test('a failed strict connection stays paused until explicit reauthorization clears the exclusion',()=>{
  const x=example(),nodes=x.read(),doc=blankWork(),[a]=nodes;
  approve(doc,nodes);
  doc.plans.claude.excluded=[a.key];
  const held=reviewWork(doc,nodes,now);
  assert.equal(held.claude.held,'工作连接复核未通过，请重新确认');
  assert.equal(held.claude.picked,'');
  assert.equal(profileFor('claude',held,nodes,x.yaml()),rejectOnly);
  assert.equal(firstRule(profileFor('all',held,nodes,x.yaml()),'Claude.exe','claude.ai'),'REJECT');
  assert.equal(doc.revision,2);
  delete doc.plans.claude.excluded;
  assert.ok(reviewWork(doc,nodes,now).claude.held);
  assert.equal(doc.revision,2);
  doc.plans.claude.excluded=[a.key];
  approve(doc,nodes);
  assert.equal(doc.plans.claude.excluded,undefined);
  assert.equal(reviewWork(doc,nodes,now).claude.picked,a.key);
});

test('failed candidates roll over once within the approved set, never to an unapproved line',()=>{
  const x=example(),nodes=x.read(),[a,b,c]=nodes,doc=blankWork();
  approve(doc,nodes,[b.key,a.key],{mode:'approved'});
  doc.plans.claude.excluded=[b.key];
  let plans=reviewWork(doc,nodes,now);
  assert.equal(plans.claude.picked,a.key);
  assert.equal(doc.revision,2);
  assert.match(doc.history[0].event,/第 2 条/);
  assert.ok(!profileFor('claude',plans,nodes,x.yaml()).includes(c.name));
  assert.equal(reviewWork(doc,nodes,now).claude.picked,a.key);
  assert.equal(doc.revision,2);
  doc.plans.claude.excluded.push(a.key);
  plans=reviewWork(doc,nodes,now);
  assert.equal(plans.claude.held,'工作连接复核未通过，请重新确认');
  assert.equal(plans.claude.picked,'');
  assert.equal(doc.revision,3);
  assert.equal(profileFor('claude',plans,nodes,x.yaml()),rejectOnly);
});

test('persisted exclusions are unique lists of originally authorized keys only',()=>{
  const x=example(),nodes=x.read(),[a,b]=nodes;
  for(const excluded of ['not an array',null,[a.key,a.key],[b.key],[a.key,b.key],['bad'],[{}]]){
    const doc=blankWork();approve(doc,nodes);
    doc.plans.claude.excluded=excluded;
    assert.throws(()=>reviewWork(doc,nodes,now));
  }
});

test('authentication source changes and duplicate cache origins invalidate prior approval',()=>{
  const x=example(),doc=blankWork();
  x.ap.manualSubUrl='';
  x.ap.panelUrls=['https://panel-one.invalid','https://panel-two.invalid'];
  x.ap.email='first@example.invalid';
  x.attest();
  const first=x.read();
  approve(doc,first);
  x.ap.panelUrls.reverse();
  assert.equal(reviewWork(doc,x.read(),now).claude.picked,first[0].key);
  x.ap.email='second@example.invalid';
  x.attest();
  assert.ok(reviewWork(doc,x.read(),now).claude.held);
  x.state.airports.push(structuredClone(x.ap));
  assert.throws(()=>approve(blankWork(),x.read()));
});

test('two legacy votes from a single provider never meet the independent home requirement',()=>{
  for(const override of [
    {homeSources:undefined},{homeSources:[]},{homeSources:['api.ipapi.is']},{homeConflict:true},
    {homeConflict:undefined},{homeSources:['api.ipapi.is','api.ipapi.is']},
    {homeSources:['speed.cloudflare.com','ipinfo.io']},{homeSources:['ipinfo.io','api.ip.sb','api.ipapi.is']},
  ]){
    const x=example(),doc=blankWork();approve(doc,x.read());
    Object.assign(x.rec,override);
    const nodes=x.read();
    assert.equal(nodes[0].home,false);
    assert.throws(()=>approve(blankWork(),nodes));
    assert.ok(reviewWork(doc,nodes,now).claude.held);
    approve(blankWork(),nodes,undefined,{requireHome:false});
  }
  const x=example();
  x.rec.resVotes=1; // The former scoring model awards one shared org-name vote.
  approve(blankWork(),x.read());
});
