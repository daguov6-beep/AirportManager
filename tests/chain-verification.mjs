import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {batchProbeChainNodes,compileChainResidentialYaml,mergeResidentialBatch,
  parseSingleResidentialLine,probeSingleChainNodeViaLocalProxy} from '../lib/chain-residential.mjs';

const base={id:'demo',name:'Fixture',type:'http',server:'proxy.invalid',enabled:true,port:443,tls:true};
const node={...base,username:'fictional',password:'password-fixture'};
const info={ip:'8.8.8.8',location:{country_code:'JP',city:'Tokyo'},company:{type:'isp',name:'Example Broadband'}};
const secret=Buffer.from(node.username+':'+node.password).toString('base64');

// Neither a socket nor a listener is created. CONNECT, TLS, SOCKS frames, and
// the status service are all synthetic streams with observable boundaries.
function simulate(t){
  const ctx={calls:[],layers:[],writes:[],dial:[],resources:[],info};
  function stream(){
    const s=new Readable({read(){}});
    s.write=bytes=>{
      ctx.writes.push(bytes);
      const greeting=bytes.length===3;
      const reply=greeting?[5,0]:[5,ctx.badSocks?1:0,0,1,0,0,0,0,0,0];
      queueMicrotask(()=>s.push(Buffer.from(reply.slice(0,1))));
      setImmediate(()=>{if(!s.destroyed)s.push(Buffer.from(reply.slice(1)))});
    };
    ctx.resources.push(s);
    return s;
  }
  t.mock.method(net,'connect',opts=>{
    const s=stream();
    ctx.dial.push(opts);
    if(!ctx.stall)queueMicrotask(()=>ctx.error?s.emit('error',Error(ctx.error)):s.emit('connect'));
    return s;
  });
  t.mock.method(tls,'connect',opts=>{
    const s=stream();ctx.layers.push(opts);
    s.authorized=ctx.refuse!==opts.host;
    s.layer=opts.host;
    queueMicrotask(()=>s.emit('secureConnect'));
    return s;
  });
  t.mock.method(http,'request',opts=>{
    const req=new EventEmitter(),socket=opts.createConnection();
    ctx.calls.push({...opts,layer:socket.layer});
    req.destroy=()=>{req.destroyed=true};
    req.end=()=>queueMicrotask(()=>{
      if(opts.method==='CONNECT'){
        req.emit('connect',{statusCode:ctx.proxyCode||200},socket,Buffer.alloc(0));
        return;
      }
      const raw=ctx.text??JSON.stringify(ctx.info);
      const res=Readable.from([Buffer.from(raw.slice(0,15)),Buffer.from(raw.slice(15))]);
      res.statusCode=ctx.code||200;
      res.complete=!ctx.incomplete;
      res.headers={'content-type':ctx.type||'application/json; charset=utf-8',...ctx.headers};
      req.emit('response',res);
    });
    return req;
  });
  return ctx;
}
test('proxy and exit TLS identity are verified; only the authenticated proxy sees its credentials',async t=>{
  const ctx=simulate(t),r=await probeSingleChainNodeViaLocalProxy(node,7890);
  assert.equal(r.ok,true,r.error);
  assert.equal(r.country,'JP');assert.equal(r.city,'Tokyo');
  assert.equal(r.isResidential,null);assert.equal(r.isResidentialVerified,false);
  assert.equal(r.residentialVerdict,'isp_hint');
  assert.deepEqual(ctx.dial.map(x=>x.host),['127.0.0.1']);
  assert.deepEqual(ctx.layers.map(x=>x.servername),['proxy.invalid','api.ipapi.is']);
  assert.ok(ctx.layers.every(x=>x.rejectUnauthorized===true&&typeof x.checkServerIdentity==='function'));
  assert.deepEqual(ctx.calls.map(x=>[x.method,x.path]),[
    ['CONNECT','proxy.invalid:443'],['CONNECT','api.ipapi.is:443'],['GET','/']]);
  assert.equal(ctx.calls[1].headers['Proxy-Authorization'],'Basic '+secret);
  assert.equal(ctx.calls[1].layer,'proxy.invalid');
  assert.equal(ctx.calls[2].layer,'api.ipapi.is');
  for(const x of [ctx.calls[0],ctx.calls[2]])assert.equal(x.headers['Proxy-Authorization'],undefined);
  assert.ok(ctx.resources.every(s=>s.destroyed));
  assert.doesNotMatch(JSON.stringify(r),/password-fixture|fictional|8\.8\.8\.8/);
});
test('untrusted proxy receives no authentication and untrusted exit receives no HTTP request',async t=>{
  const ctx=simulate(t);
  ctx.refuse='proxy.invalid';
  assert.equal((await probeSingleChainNodeViaLocalProxy(node,0)).ok,false);
  assert.equal(ctx.calls.length,0);
  ctx.refuse='api.ipapi.is';
  assert.equal((await probeSingleChainNodeViaLocalProxy(node,0)).ok,false);
  assert.ok(ctx.calls.every(x=>x.method==='CONNECT'));
});
test('unsupported protocols and unprotected login do not report an online residential line',async t=>{
  const ctx=simulate(t);
  for(const type of ['trojan','http','socks5']){
    const result=await probeSingleChainNodeViaLocalProxy({...node,type,tls:false,country:'US'},7890);
    assert.equal(result.protocolOnly,true);assert.equal(result.ok,null);
    assert.equal(result.isResidential,null);assert.equal(result.country,'--');
  }
  assert.equal((await probeSingleChainNodeViaLocalProxy({...node,server:'bad\r\nX: test'},7890)).ok,false);
  assert.equal(ctx.dial.length,0);
});
test('fragmented SOCKS5 frames establish an HTTPS tunnel, with no plaintext exit request',async t=>{
  const ctx=simulate(t),sample={...base,type:'socks5',tls:false};
  const r=await probeSingleChainNodeViaLocalProxy(sample,7890);
  assert.equal(r.ok,true,r.error);
  assert.deepEqual([...ctx.writes[0]],[5,1,0]);
  assert.equal(ctx.writes[1].subarray(5,-2).toString(),'api.ipapi.is');
  assert.equal(ctx.writes[1].readUInt16BE(ctx.writes[1].length-2),443);
  assert.deepEqual(ctx.layers.map(x=>x.host),['api.ipapi.is']);
  ctx.badSocks=true;
  assert.equal((await probeSingleChainNodeViaLocalProxy(sample,7890)).ok,false);
  assert.equal(ctx.layers.length,1);
});
test('missing information never defaults to the label or the United States; negative signals stay negative',async t=>{
  const ctx=simulate(t);
  for(const [value,verdict] of [[{ip:info.ip},'unknown'],[{...info,is_datacenter:true},'datacenter'],
    [{...info,is_vpn:true},'proxy'],[{...info,asn:{type:'hosting'}},'datacenter']]){
    ctx.info=value;
    const r=await probeSingleChainNodeViaLocalProxy({...node,country:'US'},0);
    assert.equal(r.ok,true);assert.equal(r.residentialVerdict,verdict);
    assert.equal(r.isResidential,verdict==='unknown'?null:false);
    if(!value.location)assert.equal(r.country,'--');
  }
});
test('redirects, provider errors, truncated or oversized data never become usable evidence',async t=>{
  const ctx=simulate(t);
  for(const edit of [{proxyCode:407},{code:302},{code:403},{type:'text/html'},{incomplete:true},
    {text:'<html>'+JSON.stringify(info)+'</html>'},{headers:{'content-length':'9999999'}},
    {text:JSON.stringify({...info,payload:'x'.repeat(66000)})},{info:{}},{info:{...info,ip:'127.0.0.1'}}]){
    Object.assign(ctx,edit);
    const result=await probeSingleChainNodeViaLocalProxy(node,7890);
    assert.equal(result.ok,false);
    assert.equal(result.country,'--');
    for(const key of Object.keys(edit))delete ctx[key];
    ctx.info=info;
  }
});
test('one total deadline, cleanup and sanitized failures even before the first handshake',async t=>{
  const ctx=simulate(t);
  ctx.stall=true;
  const result=await probeSingleChainNodeViaLocalProxy(node,0,10);
  assert.equal(result.ok,false);assert.match(result.error,/超时/);
  ctx.stall=false;ctx.error='password-fixture '+secret+' proxy.invalid';
  const failed=await probeSingleChainNodeViaLocalProxy(node,0);
  assert.equal(failed.ok,false);
  assert.doesNotMatch(JSON.stringify(failed),/password-fixture|proxy\.invalid/);
  assert.ok(!JSON.stringify(failed).includes(secret));
  assert.ok(ctx.resources.every(s=>s.destroyed));
});
test('generated HTTPS and imported protocols cannot disable certificate checks',()=>{
  const shared={...base,name:'shared',type:'trojan',extraProxyFields:{
    type:'trojan',server:base.server,port:base.port,'skip-cert-verify':true,
    'plugin-opts':{insecure:true,skipCertVerify:true},'allowInsecure':'true',
    'unsafe\n    skip-cert-verify':true,
  }};
  const parsed=parseSingleResidentialLine('https://proxy.invalid:443');
  assert.equal(parsed.port,443);assert.equal(parsed.tls,true);
  const result=compileChainResidentialYaml({enabled:true,nodes:[node,shared]},{
    allNodes:[{name:'Fixture front'}],AI_MASTER_GROUP:'Fallback',DAILY_FAST_GROUP:'Daily',
  });
  assert.equal(result.active,true);
  assert.equal(result.extraProxyBlocks.length,2);
  for(const block of result.extraProxyBlocks){
    assert.match(block,/skip-cert-verify: false/);
    assert.doesNotMatch(block,/skip-cert-verify: true|unsafe|insecure":true|skipCertVerify":true/i);
  }
  assert.equal(shared.extraProxyFields['skip-cert-verify'],true);
});
test('legacy probes and changed credentials never reuse an earlier residential verdict',async t=>{
  const ctx=simulate(t);
  const legacy={...base,country:'US',city:'stale',lastProbe:{ok:true,isResidential:true}};
  ctx.info={ip:info.ip};
  const [updated]=await batchProbeChainNodes([legacy],0,{onlyUnchecked:true});
  assert.equal(updated.country,'--');assert.equal(updated.city,'');
  assert.equal(updated.lastProbe.isResidential,null);
  const line='https://account:first@proxy.invalid:443';
  const {nodes}=mergeResidentialBatch([],line);
  nodes[0].lastProbe=updated.lastProbe;
  assert.equal(mergeResidentialBatch(nodes,line).nodes[0].lastProbe,updated.lastProbe);
  assert.equal(mergeResidentialBatch(nodes,line.replace('first','second')).nodes[0].lastProbe,null);
});
