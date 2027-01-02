import test from 'node:test';
import assert from 'node:assert/strict';
import {probeNodeDelay,detectMihomoController} from '../lib/mihomo.mjs';

test('missing controller returns offline status and never forwards a configured secret to a fallback',async t=>{
  const seen=[];
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    seen.push([url,init.headers.Authorization]);return new Response('',{status:503});
  });
  const connected=await detectMihomoController({controllerUrl:'http://127.0.0.1:10000',secret:'offline-sample'},50);
  assert.deepEqual(connected,{ctrlBase:'',proxiesData:null,authHeaders:{}});
  assert.equal(seen[0][1],'Bearer offline-sample');
  assert.ok(seen.length>1&&seen.slice(1).every(([,auth])=>auth===undefined));
});

const controller='http://127.0.0.1:9090';
const auth={Authorization:'Bearer local-fixture'};
const name='[Sample] A / B & C';
const url='https://example.invalid/health?test=one&more=two';
const now=Date.parse('2027-01-03T00:00:00.000Z');
const stamp=delta=>new Date(now+delta).toISOString();
const record=(ms=0,delay=41)=>({time:stamp(ms),delay});
const leaf=(history=[],alive=true)=>({name,type:'Trojan',id:'fictional',alive:true,history:[record()],
  extra:{[url]:{alive,history}}});

// Every request is intercepted in memory. Never contact a proxy or a service.
function mock(t,callback){
  const calls=[];
  t.mock.method(Date,'now',()=>now);
  t.mock.method(globalThis,'fetch',async (request,init)=>{
    const u=new URL(request),path=decodeURIComponent(u.pathname);
    const event={origin:u.origin,path,query:u.searchParams,init};
    calls.push(event);
    const result=await callback(event,calls.length);
    return {ok:true,json:async()=>structuredClone(result),...result?.$response};
  });
  return calls;
}
const probe=(expected='200-399')=>probeNodeDelay(controller,auth,name,url,expected,4000);

test('non-status telemetry keeps a single request and does not pass controller credentials to the target',async t=>{
  const calls=mock(t,()=>({delay:41}));
  assert.equal(await probe(''),41);
  assert.equal(calls.length,1);
  assert.equal(calls[0].path,'/proxies/'+name+'/delay');
  assert.equal(calls[0].query.has('expected'),false);
  assert.equal(calls[0].query.get('url'),url);
  assert.equal(calls[0].init.redirect,'error');
});

test('positive status requires a fresh receipt on the same leaf and the exact URL',async t=>{
  const calls=mock(t,(_,i)=>[leaf(),{delay:41},leaf([record()])][i-1]);
  assert.equal(await probe(),41);
  assert.deepEqual(calls.map(x=>x.path),['/proxies/'+name,'/proxies/'+name+'/delay','/proxies/'+name]);
  assert.equal(calls[1].query.get('url'),url);
  assert.equal(calls[1].query.get('expected'),'200-399');
  assert.ok(calls.every(x=>x.origin===controller && x.init.redirect==='error' &&
    x.init.headers.Authorization===auth.Authorization && !x.query.toString().includes('local-fixture')));
});

test('HTTP 403 and 429 can have positive transport timings and a failed URL-specific receipt',async t=>{
  const denied=leaf([record(0,0)],false);
  mock(t,(_,i)=>[leaf(),{delay:41},denied][(i-1)%3]);
  assert.equal(await probe(),0);
  assert.equal(await probe('200'),0);
});

test('missing evidence, stale or future timestamps, mismatched delays and changed identities are rejected',async t=>{
  const good=leaf([record()]);
  let after;
  mock(t,(_,i)=>[leaf(),{delay:41},after][(i-1)%3]);
  for(after of [
    {...good,extra:undefined},{...good,extra:{[url+'/']:good.extra[url]}},leaf(),
    leaf([record(-1)]),leaf([record(1)]),leaf([{time:'invalid',delay:41}]),
    leaf([record(0,42)]),leaf([record(0,'41')]),leaf([record()],false),leaf([record()],'true'),
    {...good,name:'other'},{...good,id:'new'},{...good,type:'Selector'},{...good,all:['DIRECT']},
    {...good,type:'Vmess'},{...good,'provider-name':'other'},{...good,$response:{redirected:true}},
    leaf([record(-1),record()]),leaf([record(),record()]),
  ])assert.equal(await probe(),0);
});

test('groups, malformed responses, path traversal and invalid timing values never qualify',async t=>{
  let current=leaf();
  const calls=mock(t,event=>event.path.endsWith('/delay')?{delay:0}:current);
  for(current of [{...leaf(),type:'Direct'},{...leaf(),type:'Fallback'},{...leaf(),all:['A']},
    {...leaf(),name:'wrong'},{$response:{ok:false}},{$response:{redirected:true}}]){
    assert.equal(await probe(),0);
  }
  assert.equal(calls.length,6);
  assert.equal(await probeNodeDelay(controller,auth,'..',url),0);
  assert.equal(await probeNodeDelay('http://foo:bar@localhost:123',auth,name,url),0);
  assert.equal(calls.length,6);
  current=leaf();
  assert.equal(await probe(),0);
  assert.equal(calls.length,8);
});

test('repeated concurrent tests of one URL are serialized and handle a rolling history at nanosecond precision',async t=>{
  const history=[record(-1)];
  let i=0;
  const calls=mock(t,async event=>{
    if(!event.path.endsWith('/delay'))return leaf(history);
    i++;
    const time='2027-01-03T00:00:00.00000000'+i+'Z';
    history.push({time,delay:41});
    if(history.length>2)history.shift();
    return {delay:41};
  });
  assert.deepEqual(await Promise.all([probe(),probe(),probe(),probe()]),[41,41,41,41]);
  assert.deepEqual(calls.map(x=>x.path.endsWith('/delay')?1:0),[0,1,0,0,1,0,0,1,0,0,1,0]);
});

test('unchanged or overwritten history cannot be reused; a new append is accepted after a failed result',async t=>{
  const prior=[record(-1),record(0,0)];
  let before=leaf([record()]),after=leaf([record()]);
  mock(t,(_,i)=>[before,{delay:41},after][(i-1)%3]);
  assert.equal(await probe(),0);
  before=leaf(prior,false);
  after=leaf([record(-2),record(0,0),record()]);
  assert.equal(await probe(),0);
  after=leaf([...prior,record()]);
  assert.equal(await probe(),41);
});
