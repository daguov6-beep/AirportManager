import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import tls from 'node:tls';
import { runPurityNodeScan } from '../lib/purity.mjs';
import { scopes } from '../lib/work-lines.mjs';

// All controller reads, CONNECTs and TLS responses are synthetic. No listening sockets.
const group='🩺 体检专用通道', marker='AM-Source-'+'a'.repeat(24);
const a='[Sample] Alpha', b='[Other] Bravo';
const hosts=['ipinfo.io','api.ipapi.is','api.ip.sb','speed.cloudflare.com'];
const ctrl='http://127.0.0.1:9090', alt='http://127.0.0.1:9097';
function client(port=7890){
  return {
    config:{mode:'rule','mixed-port':port,port:0,'socks-port':7891},
    proxies:{
      [a]:{type:'Trojan'},[b]:{type:'Shadowsocks'},
      [group]:{type:'Selector',all:[a,b],now:b},
      [marker]:{type:'Selector',all:['REJECT'],now:'REJECT'},
      daily:{type:'Selector',all:[b],now:b},
    },
    rules:[...hosts.map(payload=>({type:'Domain',payload,proxy:group})),{type:'Match',proxy:'daily',payload:''}],
  };
}
async function run(t,edit=()=>{}) {
  const calls=[],writes=[],tunnels=[],votes=[],unexpected=[];
  const state={
    airports:[{name:'Sample',enabled:true},{name:'Other',enabled:true}],
    lastAggregation:{nodesByAirport:[{name:'Sample',nodes:[a]},{name:'Other',nodes:[b]}]},
    settings:{localProxyPorts:[7897,7890,7891],mihomoApi:{controllerUrl:ctrl,secret:'fixture-token'}}
  };
  const active=client();
  const controls=new Map([[ctrl,active]]);
  const input={state,controls,active,detect:async ports=>ports[0]};
  edit(input);
  const patch=(object,method,fn)=>t.mock.method(object,method,fn);
  patch(globalThis,'fetch',async (url,opts)=>{
    const {origin,pathname,searchParams}=new URL(url);
    const route=decodeURIComponent(pathname),method=opts?.method||'GET';
    calls.push({origin,route,method,auth:opts?.headers?.Authorization,redirect:opts?.redirect});
    const c=controls.get(origin);
    const response=value=>({ok:true,json:async()=>structuredClone(value)});
    if(!c)return {ok:false};
    if(route==='/proxies')return response({proxies:c.proxies});
    if(route==='/configs')return response(c.config);
    if(route==='/rules')return response({rules:c.rules});
    if(route==='/proxies/'+a)return response({name:a,...c.proxies[a]});
    if(route==='/proxies/'+a+'/delay'){
      const target=searchParams.get('url');
      const ok=searchParams.get('expected')==='200-299'&&!input.deny?.includes(target);
      const extra=(c.proxies[a].extra??={});
      extra[target]={alive:ok,history:[{time:new Date().toISOString(),delay:ok?40:0}]};
      return response({delay:40});
    }
    if(route==='/connections'){
      let rows=tunnels.map(({host,port})=>({
        metadata:{network:'tcp',host,sourceIP:'127.0.0.1',sourcePort:String(port),
          inboundPort:'7890',destinationPort:'443'},
        chains:[a,group]
      }));
      if(input.connections)rows=input.connections(rows);
      input.during?.(c);
      return response({connections:rows});
    }
    if(method==='PUT'&&route==='/proxies/'+group){
      const name=JSON.parse(opts.body).name;
      writes.push({origin,name});
      c.proxies[group].now=name;
      input.afterSelect?.(c);
      return response({});
    }
    unexpected.push(route);
    return {ok:false};
  });
  const stream=()=>Object.assign(new EventEmitter(),{destroy(){},setEncoding(){}});
  patch(http,'request',(options,cb)=>{
    const req=stream();
    req.end=()=>queueMicrotask(()=>{
      if(options.method==='CONNECT'){
        const host=options.path.split(':')[0],port=41020+tunnels.length;
        assert.equal(options.host,'127.0.0.1');
        assert(hosts.includes(host));
        tunnels.push({host,port,proxyPort:options.port});
        req.emit('connect',{statusCode:200},Object.assign(stream(),{localPort:port}));
      }else{
        const resp=Object.assign(stream(),{statusCode:200});
        cb(resp);
        const ip='8.8.8.8';
        const data=options.host==='speed.cloudflare.com'?'loc=US\nip='+ip+'\n':
          JSON.stringify({ip,country:'US',country_code:'US',location:{country_code:'US'}});
        resp.emit('data',data);resp.emit('end');
      }
    });
    return req;
  });
  patch(tls,'connect',opts=>{
    assert.equal(opts.rejectUnauthorized,true);
    const secure=Object.assign(stream(),{localPort:opts.socket.localPort});
    queueMicrotask(()=>secure.emit('secureConnect'));
    return secure;
  });
  const result=await runPurityNodeScan(state,{
    targetAirport:'Sample',marker,detectActiveProxyPort:input.detect,
    signExit(ip){votes.push(ip);return 'b'.repeat(64)}
  });
  t.mock.restoreAll();
  assert.deepEqual(unexpected,[]);
  assert(calls.every(x=>x.redirect==='error'));
  assert(calls.every(x=>x.origin===ctrl||!x.auth));
  assert.equal(active.proxies.daily.now,b);
  return {result,calls,writes,tunnels,votes};
}

test('verified same controller, HTTP port, ordered rules, marker, selector and four tunnel receipts',async t=>{
  const {result,tunnels,writes,votes,calls}=await run(t);
  assert.equal(result.ok,true,result.reason);
  assert.equal(result.results[0].claudeOk,true);
  assert.equal(result.sourceConfirmed,true);
  assert.equal(result.results[0].exitProof,'b'.repeat(64));
  assert.deepEqual(votes,['8.8.8.8']);
  assert.equal(tunnels.length,4);
  assert(tunnels.every(x=>x.proxyPort===7890));
  assert.deepEqual(writes,[{origin:ctrl,name:a},{origin:ctrl,name:b}]);
  assert(calls.some(c=>c.origin===ctrl&&c.auth==='Bearer fixture-token'));
});

test('a successful transport timing cannot override failed service status receipts',async t=>{
  const {result}=await run(t,x=>{x.deny=['https://claude.ai','https://chatgpt.com']});
  assert.equal(result.ok,true,result.reason);
  const row=result.results[0];
  assert.equal(row.claudeOk,false);
  assert.equal(row.chatgptOk,false);
  assert.equal(row.geminiOk,true);
  assert.equal(row.cfOk,true);
});

test('a unique fallback controller can use its own port but never the configured secret',async t=>{
  const {result,writes}=await run(t,({controls,active})=>{
    const unrelated=client(7897);
    delete unrelated.proxies[marker];
    controls.set(ctrl,unrelated);
    controls.set(alt,active);
  });
  assert.equal(result.results[0].exitProof,'b'.repeat(64));
  assert.deepEqual(writes.map(x=>x.origin),[alt,alt]);
});

test('combined profiles support Mihomo TCP-disjoint exclusions, paused apps and protected process names',async t=>{
  const reject=payload=>({type:'AND',payload,proxy:'REJECT'});
  const rules=[
    reject('((ProcessName,ChatGPT.exe) && (DomainSuffix,claude.ai))'),
    reject('((Network,udp) && (DomainSuffix,claude.ai))'),
    reject('((Network,UDP) && (ProcessName,ChatGPT.exe))'),
    {type:'ProcessName',payload:'ChatGPT.exe',proxy:'AM-Work-chatgpt-a0b8c76b5f109852'},
    {type:'ProcessName',payload:'Claude.exe',proxy:'REJECT'}
  ];
  for(const [id,[domains,apps]] of Object.entries(scopes)){
    for(const payload of domains)rules.push(
      reject('((Network,udp) && (DomainSuffix,'+payload+'))'),
      {type:'DomainSuffix',payload,proxy:'AM-Work-'+id+'-a0b8c76b5f109852'}
    );
    for(const payload of apps){
      rules.push(reject('((Network,udp) && (ProcessName,'+payload+'))'),
        {type:'ProcessName',payload,proxy:'AM-Work-'+id+'-a0b8c76b5f109852'});
      for(const [other,[theirDomains]] of Object.entries(scopes))if(id!==other){
        for(const domain of theirDomains)rules.push(
          reject('((ProcessName,'+payload+') && (DomainSuffix,'+domain+'))')
        );
      }
    }
  }
  const {result,tunnels,votes}=await run(t,x=>x.active.rules.unshift(...rules));
  assert(result.ok,result.reason);
  assert.equal(result.sourceConfirmed,true);
  assert.equal(tunnels.length,4);
  assert.deepEqual(votes,['8.8.8.8']);
});

test('unknown, malformed or potentially matching predicates block a combined profile before any switch',async t=>{
  const gate='AM-Work-claude-a0b8c76b5f109852';
  for(const [type,payload,proxy='REJECT'] of [
    ['ProcessName','node.exe'],['ProcessName','node'],['ProcessName','other.exe'],
    ['ProcessName','Claude.exe','DIRECT'],['ProcessName','Claude.exe',gate+'x'],
    ['ProcessName','Claude.exe',['REJECT']],['ProcessName','ChatGPT.exe',gate],
    ['ProcessPath','Claude.exe',gate],['ProcessNameRegex','Claude.exe',gate],
    ['AND','((Network,tcp) && (DomainSuffix,claude.ai))'],
    ['AND','((Network,udp) && (DomainSuffix,unknown.invalid))'],
    ['AND','((Network,udp) && (ProcessName,node.exe))'],
    ['AND','((ProcessName,Claude.exe) && (DomainSuffix,ipinfo.io))'],
    ['AND','((ProcessName,node.exe) && (DomainSuffix,claude.ai))'],
    ['AND','((ProcessName,Claude.exe) && (DomainSuffix,claude.ai))'],
    ['AND','((Network,udp) && (DomainSuffix,claude.ai))','DIRECT'],
    ['AND','((Network,udp) && (DomainSuffix,claude.ai)) || (Network,tcp)'],
    ['AND','((Network,udp) && (DomainSuffix,claude.ai) && (ProcessName,Claude.exe))'],
    ['OR','((Network,udp) && (DomainSuffix,claude.ai))'],
    ['RuleSet','AM-Work-claude'],['DomainRegex','.*']
  ]){
    const {result,writes,tunnels,votes}=await run(t,x=>x.active.rules.unshift({type,payload,proxy}));
    assert.equal(result.ok,false,type+' '+payload);
    assert.deepEqual([writes,tunnels,votes],[[],[],[]]);
  }
});

test('an unknown rule inserted after a recognized work rule still prevents selection and signing',async t=>{
  const {result,writes,tunnels,votes}=await run(t,x=>x.active.rules.unshift(
    {type:'AND',payload:'((Network,udp) && (DomainSuffix,claude.ai))',proxy:'REJECT'},
    {type:'ProcessName',payload:'node.exe',proxy:'daily'}
  ));
  assert.equal(result.ok,false);
  assert.deepEqual([writes,tunnels,votes],[[],[],[]]);
});

test('invalid, ambiguous, nonlocal or conflicting controller is never switched',async t=>{
  for(const change of [
    x=>x.state.settings.mihomoApi.controllerUrl='https://example.invalid:9090',
    x=>x.state.settings.mihomoApi.controllerUrl='http://127.0.0.1:9090/other',
    x=>x.controls.set(alt,client(7897)),
    x=>{const other=client();delete other.proxies[marker];x.controls.set(alt,other)},
    x=>x.active.config.mode='global',
    x=>x.active.config.mode='direct',
    x=>x.active.config={mode:'rule','socks-port':7890},
    x=>x.detect=async()=>7897,
    x=>x.active.proxies[group].type='Fallback',
    x=>x.active.proxies[group].all=[a,a],
    x=>x.active.proxies[group].all=[b],
    x=>x.active.proxies[marker].all=['REJECT',a],
    x=>x.active.proxies[marker].type='Direct',
    x=>x.active.proxies['AM-Source-duplicate']=x.active.proxies[marker],
    x=>x.active.proxies.daily.all.push(group),
    x=>x.active.rules.unshift({type:'Match',payload:'',proxy:'DIRECT'}),
    x=>x.active.rules.unshift({type:'RuleSet',payload:'unknown',proxy:'DIRECT'}),
    x=>x.active.rules.splice(0,4)
  ]){
    const {result,writes,tunnels,votes}=await run(t,change);
    assert.equal(result.ok,false,String(change));
    assert.deepEqual([writes,tunnels,votes],[[],[],[]]);
  }
});

test('legacy or partially shadowed probe rules may score only available hosts, never sign',async t=>{
  for(const change of [
    x=>delete x.active.proxies[marker],
    x=>x.active.rules[0].extra={disabled:true},
    x=>x.active.rules.unshift({type:'Domain',payload:'ipinfo.io',proxy:'DIRECT'}),
    x=>x.active.rules.unshift({type:'DomainSuffix',payload:'ip.sb',proxy:'daily'})
  ]){
    const {result,votes}=await run(t,change);
    assert.equal(result.ok,true,result.reason);
    assert.equal(result.sourceConfirmed,false);
    assert.equal(result.results[0].exitProof,'');
    assert.deepEqual(votes,[]);
  }
});

test('lost or ambiguous socket ownership never contributes to a signed vote',async t=>{
  for(const change of [
    ()=>[],rows=>rows.concat(rows),
    rows=>rows.map(x=>({...x,chains:[b,group]})),
    rows=>rows.map(x=>({...x,chains:[a,'daily']})),
    rows=>rows.map(x=>({...x,metadata:{...x.metadata,inboundPort:undefined}})),
    rows=>rows.map(x=>({...x,metadata:{...x.metadata,inboundPort:'7897'}})),
    rows=>rows.map(x=>({...x,metadata:{...x.metadata,host:'somewhere.invalid'}}))
  ]){
    const {result,votes}=await run(t,x=>x.connections=change);
    assert.equal(result.sourceConfirmed,false);
    assert.equal(result.results[0].exitProof,'');
    assert.deepEqual(votes,[]);
  }
});

test('selector change before first tunnel or during probes aborts without overwriting another selection',async t=>{
  for(const phase of ['afterSelect','during'])for(const change of [
    c=>c.proxies[group].now=b,
    c=>c.proxies[group].all=[b,a],
    c=>delete c.proxies[marker],
    c=>c.config.mode='global',
    c=>c.config['mixed-port']=7897,
    c=>c.rules[0].extra={disabled:true}
  ]){
    const {result,writes,tunnels,votes}=await run(t,x=>x[phase]=change);
    assert.equal(result.ok,false,phase+' '+String(change));
    assert.equal(result.nodePurityMap,undefined);
    assert.deepEqual(votes,[]);
    assert.deepEqual(writes,[{origin:ctrl,name:a}]);
    if(phase==='afterSelect')assert.deepEqual(tunnels,[]);
  }
});
