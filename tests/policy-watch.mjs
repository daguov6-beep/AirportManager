import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pageSignal,policyWatcher,readCatalog,validatePolicy} from '../lib/policy-watch.mjs';

// All page responses and cache writes are in memory. No live page is requested.
const day=86400000,start=Date.parse('2027-01-02T18:00:00Z');
const file='offline-test-cache';
const url=i=>'https://help.openai.com/en/articles/example-'+i;
const body='Reference text long enough for public page comparison. '.repeat(6);
const page=(text=body,status=200,type='text/html; charset=utf-8')=>
  new Response(text,{status,headers:{'content-type':type}});
function catalog(count=1){
  return {schema:2,version:'test-only',reviewedAt:new Date(start).toISOString(),
    products:Array.from({length:count},(_,i)=>({
      id:'app'+i,label:'Sample '+i,category:'ai',hosts:['app'+i+'.invalid'],
      regions:{US:'listed',DE:'unknown'},url:url(i),note:'Fixture'
    })),sources:[]};
}
function disk(t){
  const files=new Map();
  t.mock.method(fs,'existsSync',p=>files.has(p));
  t.mock.method(fs,'readFileSync',p=>files.get(p));
  t.mock.method(fs,'writeFileSync',(p,content)=>files.set(p,content));
  t.mock.method(fs,'renameSync',(a,b)=>{files.set(b,files.get(a));files.delete(a)});
  return files;
}
function fixture(options={}){
  let time=start;
  const calls=[],logs=[];
  const cfg={catalog:catalog(),now:()=>time,log:value=>logs.push(value),...options};
  cfg.fetcher=async (uri,init)=>{
    calls.push({uri,init});
    return options.fetcher?options.fetcher(uri,init):page();
  };
  const make=()=>policyWatcher(cfg);
  return {watch:make(),make,calls,logs,at:t=>{time=t}};
}

test('the packaged policy validates without checking any live source',()=>{
  const data=readCatalog();
  assert.ok(data.products.length);
  const w=policyWatcher({catalog:data,now:()=>data.baseline?.last||start,fetcher:()=>assert.fail('offline')});
  assert.equal(w.snapshot().watch.total,new Set([...data.products,...data.sources].map(x=>x.url)).size);
  if(data.baseline?.last)assert.equal(w.snapshot().watch.last,data.baseline.last);
});

test('unknown origins, credentials, unsafe destinations and malformed catalogs are rejected before fetch',async()=>{
  let count=0;
  for(const target of ['http://help.openai.com/a','https://help.openai.com.evil.invalid/',
    'https://help.openai.com@evil.invalid/','https://account:secret@help.openai.com/',
    'https://127.0.0.1/','https://help.openai.com:8443/a','https://help.openai.com/?token=private',
    'https://help.openai.com/?API_KEY=private','data:text/html,example',null,[url(0)]]){
    assert.deepEqual(await pageSignal(target,()=>{count++}),{status:'invalid'});
  }
  assert.equal(count,0);
  for(const change of [
    d=>{d.schema=0},d=>{d.products=[]},d=>{d.reviewedAt='invalid'},d=>{d.products[0].id='__proto__'},
    d=>{d.products[0].category='custom'},d=>{d.products[0].hosts=null},d=>{d.products[0].regions=[]},
    d=>{d.products[0].regions={US:'invented'}},d=>{d.products[0].regions={usa:'listed'}},
    d=>{d.sources=[{...d.products[0]}]},d=>{d.sources=[{id:'source',label:'source',note:'note',url:'https://bad.invalid/'}]},
  ]){
    const data=catalog();change(data);assert.throws(()=>validatePolicy(data));
  }
});

test('no cookies, auth headers, referral URLs, selected region or subscription are sent',async()=>{
  const text='Subscription-Secret-Do-Not-Log';
  const data=catalog();data.products[0].note=text;
  const {watch,calls,logs}=fixture({catalog:data,fetcher:()=>{throw Error(text)}});
  await watch.run();
  const [{uri,init}]=calls;
  assert.equal(uri,url(0));
  assert.equal(init.method,'GET');
  assert.equal(init.redirect,'manual');
  assert.equal(init.credentials,'omit');
  assert.equal(init.referrerPolicy,'no-referrer');
  assert.equal(init.cache,'no-store');
  assert.deepEqual(Object.keys(init.headers).sort(),['Accept','Accept-Language']);
  assert.ok(init.signal instanceof AbortSignal);
  assert.doesNotMatch(JSON.stringify({calls,logs,watch:watch.snapshot().watch}),/Subscription-Secret|\bDE\b|"US":/);
  assert.doesNotMatch(logs.join(''),/https?:\/\//);
});

test('redirects, blocks, challenge pages, empty, oversized and unsupported content never establish a digest',async()=>{
  for(const [response,status] of [
    [page(body,302),'redirect'],[page(body,403),'failed'],[page(body,429),'failed'],
    [page(body,500),'failed'],[page(body,200,'application/json'),'failed'],
    [page(body,200,'image/nothtml'),'failed'],[page('short'),'unreadable'],
    [page('Checking your browser '+body),'unreadable'],[page('Captcha verification '+body),'unreadable'],
    [page('a'.repeat(3000001)),'unreadable'],[page('<script>'+body+'</script>'),'unreadable'],
  ]){
    const signal=await pageSignal(url(0),()=>response);
    assert.equal(signal.status,status);assert.equal(signal.fingerprint,undefined);
  }
  assert.deepEqual(await pageSignal(url(0),()=>{throw Error('not retained')}),{status:'failed'});
});

test('only normalized visible text changes the signal, not scripts, markup or whitespace',async()=>{
  const first=await pageSignal(url(0),()=>page(body));
  const next=await pageSignal(url(0),()=>page('<style>private</style><p>'+body.replaceAll(' ','  ')+'</p><script>changed</script>'));
  assert.match(first.fingerprint,/^[a-f0-9]{64}$/);
  assert.deepEqual(next,first);
  assert.notEqual((await pageSignal(url(0),()=>page(body+'new text',200,'text/markdown'))).fingerprint,first.fingerprint);
});

test('deduplicate shared public URLs, coalesce repeated runs, and bound workers at three',async()=>{
  const data=catalog(7);
  data.sources=[{id:'shared',url:url(1),label:'Same page',note:'Fixture'}];
  let active=0,peak=0,release;
  const gate=new Promise(resolve=>{release=resolve});
  const {watch,calls}=fixture({catalog:data,fetcher:async()=>{
    active++;peak=Math.max(peak,active);
    await gate;active--;return page();
  }});
  const run=watch.run();
  assert.equal(run,watch.run(true));
  assert.equal(watch.snapshot().watch.running,true);
  assert.equal(active,3);
  release();assert.equal(await run,true);
  const s=watch.snapshot().watch;
  assert.equal(s.running,false);assert.equal(s.done,0);
  assert.equal(s.read,7);assert.equal(s.total,7);assert.equal(calls.length,7);assert.equal(peak,3);
  assert.deepEqual(s.rows.app1,s.rows.shared);
});

test('manual checks have a five-minute cooldown; successful pages are scheduled weekly',async()=>{
  const {watch,at,calls}=fixture();
  assert.equal(await watch.run(),true);
  at(start+299999);assert.equal(await watch.run(true),false);
  at(start+300000);assert.equal(await watch.run(true),true);
  const due=start+300000+7*day;
  assert.equal(watch.snapshot().watch.next,due);
  at(due-1);assert.equal(await watch.run(),false);
  at(due);assert.equal(await watch.run(),true);
  assert.equal(calls.length,3);
  at(due+7*day+3600001);assert.equal(watch.snapshot().watch.overdue,true);
});

test('failed URLs retry after a day, fresh URLs are skipped, and previous success survives an outage',async()=>{
  let fail=true;
  const {watch,at,calls}=fixture({catalog:catalog(2),fetcher:uri=>page(body,fail&&uri===url(1)?403:200)});
  await watch.run();
  let s=watch.snapshot().watch;
  assert.equal(s.next,start+day);assert.equal(s.read,1);assert.equal(s.failed,1);
  assert.equal(s.rows.app1.code,403);assert.equal(s.rows.app1.lastOK,0);
  fail=false;at(start+day-1);assert.equal(await watch.run(),false);
  at(start+day);await watch.run();
  assert.deepEqual(calls.map(x=>x.uri),[url(0),url(1),url(1)]);
  s=watch.snapshot().watch;
  assert.equal(s.next,start+7*day);assert.equal(s.failed,0);assert.equal(s.rows.app1.lastOK,start+day);
  fail=true;at(start+day+300000);await watch.run(true);
  assert.equal(watch.snapshot().watch.rows.app1.lastOK,start+day);
});

test('changes are sticky across cache restarts and do not rewrite reviewed region decisions',async t=>{
  const files=disk(t),data=catalog();
  let text=body;
  const {watch,at,make,calls}=fixture({catalog:data,file,fetcher:()=>page(text)});
  await watch.run();
  assert.equal(files.has(file+'.next'),false);
  assert.doesNotMatch(files.get(file),/https:|Reference text|unknown|listed/);
  const second=make();assert.equal(await second.run(),false);assert.equal(calls.length,1);
  text+=' Fresh policy';at(start+300000);await second.run(true);
  assert.equal(second.snapshot().watch.changed,1);
  text=body;at(start+600000);const third=make();await third.run(true);
  assert.equal(third.snapshot().watch.changed,1);
  assert.equal(third.snapshot().products[0].regions.US,'listed');
  assert.doesNotMatch(JSON.stringify(third.snapshot()),/fingerprint|"first":|Fresh policy/);
});

test('wrong version, corrupt, future, forged or incomplete cache entries do not control URLs or expose arbitrary strings',async t=>{
  const files=disk(t),{watch,make,calls}=fixture({file});
  await watch.run();
  const json=files.get(file);
  files.set(file,'not valid JSON');
  assert.equal(make().snapshot().watch.last,0);
  for(const mutate of [
    (j,r)=>{j.key='unknown'},(j,r)=>{j.last=start+1},(j,r)=>{j.last=String(start)},
    (j,r)=>{j.rows={}},(j,r)=>{r.status='private-data'},(j,r)=>{r.code='private-data'},
    (j,r)=>{r.lastOK=start+1},(j,r)=>{r.first='private-data'},(j,r)=>{r.changed='private-data'},
  ]){
    const j=JSON.parse(json);mutate(j,Object.values(j.rows)[0]);files.set(file,JSON.stringify(j));
    const w=make();
    assert.equal(w.snapshot().watch.last,0);
    assert.doesNotMatch(JSON.stringify(w.snapshot()),/private-data/);
  }
  const j=JSON.parse(json);j.rows['https://bad.invalid/']={status:'read'};
  files.set(file,JSON.stringify(j));
  assert.equal(make().snapshot().watch.read,1);
  const different=catalog();different.version='new';
  const other=fixture({file,catalog:different});
  assert.equal(other.watch.snapshot().watch.last,0);
  await other.watch.run();
  assert.deepEqual([...calls,...other.calls].map(x=>x.uri),[url(0),url(0)]);
});

test('a packaged baseline has precedence over older local cache entries',async t=>{
  const files=disk(t),{watch,make,at}=fixture({file});
  await watch.run();
  const initial=JSON.parse(files.get(file)),data=catalog();
  at(start+300000);await make().run(true);
  data.baseline=JSON.parse(files.get(file));files.set(file,JSON.stringify(initial));
  const {watch:later}=fixture({file,catalog:data,now:()=>start+600000});
  assert.equal(later.snapshot().watch.last,start+300000);
  const future=fixture({catalog:data,now:()=>start});
  assert.equal(future.watch.snapshot().watch.last,0);
});

test('a clock rollback invalidates future observations and a stalled or invalid clock cannot start repeated requests',async()=>{
  const {watch,at,calls}=fixture();await watch.run();
  at(start-1);
  let s=watch.snapshot().watch;
  assert.equal(s.stale,true);assert.equal(s.last,0);assert.equal(s.rows.app0.status,'pending');
  assert.equal(await watch.run(),true);
  assert.equal(watch.snapshot().watch.rows.app0.lastOK,start-1);
  for(const time of [NaN,Infinity,-1]){
    at(time);assert.equal(watch.snapshot().watch.stale,true);assert.equal(await watch.run(true),false);
  }
  assert.equal(calls.length,2);
  at(start+30*day+1);assert.equal(watch.snapshot().watch.stale,true);
});

test('a failed cache write keeps the in-memory observation without disclosing filesystem errors',async t=>{
  const files=disk(t),{watch,logs}=fixture({file});
  files.set=()=>{throw Error('private write failure')};
  assert.equal(await watch.run(),true);
  const snapshot=watch.snapshot().watch;
  assert.equal(snapshot.writeError,true);assert.equal(snapshot.read,1);
  assert.doesNotMatch(JSON.stringify({snapshot,logs}),/private write failure/);
  assert.equal(await watch.run(true),false);
});
