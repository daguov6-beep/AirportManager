// Offline regression fixtures. Never call a controller, profile or subscription.
// Run: node --test tests/continuity.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {decideContinuity} from '../lib/continuity.mjs';

const now = Date.UTC(2027, 0, 2, 12);
const maxAgeMs = 24 * 3600000;
const hex = i => i.toString(16).padStart(64, '0');
const identity = i => ({airportId: 'airport-'+i, digest: hex(i), exitId: hex(1000+i)});
function node(i, extra={}) {
  return {...identity(i), checkedAt:now-1000, alive:true, verifiedTLS:true, serviceOk:true,
    homeProof:true, conflict:false, delay:10, ...extra};
}
function policy(mode, ids=[3], extra={}) {
  return {mode, service:'claude', bindings:ids.map(identity), maxAgeMs, requireHome:true, ruleVersion:'r1', ...extra};
}
function sample(nodes, extra={}) {
  return {nodes, synced:true, ruleVersion:'r1', ...extra};
}
function verify(p, s, index=-1) {
  const result = decideContinuity(p,s,now);
  assert.ok(result && typeof result==='object');
  assert.equal(typeof result.code,'string');
  assert.ok(result.code.trim());
  if(index===-1) assert.ok(['block','review'].includes(result.action),'must withhold selection');
  else assert.equal(result.action,'allow');
  assert.equal(result.index,index,'index must refer to the original sample');
}
function without(obj, key) {
  const copy={...obj};
  delete copy[key];
  return copy;
}

test('100 imports: only the named first binding is eligible even if it is slowest',()=>{
  const nodes=Array.from({length:100},(_,i)=>node(i+1,{delay:i+1}));
  const p=policy('strict',[100,1]), s=sample(nodes);
  const before=structuredClone([p,s]);
  verify(p,s,99);
  assert.deepEqual([p,s],before);
  verify(p,sample(nodes.slice().reverse()),0);
  verify(p,sample(nodes.slice(0,99)));
  verify(p,sample([...nodes.slice(0,99),node(100,{alive:false})]));
  verify(p,sample([...nodes.slice(0,99),node(100,{checkedAt:now-maxAgeMs})]));
});
test('a new node, a reused display name and an unapproved source cannot replace a disappeared node',()=>{
  const impostors=[node(2,{name:'Trusted'}),node(3,{digest:hex(501),name:'Trusted'}),
    node(4,{digest:hex(3),exitId:hex(1003),name:'Trusted'})];
  for(const mode of ['strict','approved'])verify(policy(mode),sample(impostors));
});
test('strict never promotes its second binding when the first is absent or unsafe',()=>{
  for(const first of [[],[node(3,{conflict:true})],[node(3,{exitId:hex(7777)})],[node(3,{verifiedTLS:false})]]) {
    verify(policy('strict',[3,2]),sample([...first,node(2)]));
  }
});
test('approved selection uses binding order, never speed or array order',()=>{
  const s=sample([node(1,{delay:1}),node(2,{delay:5}),node(3,{delay:500})]);
  verify(policy('approved',[3,2]),s,2);
  verify(policy('approved',[2,3]),s,1);
  verify(policy('approved',[3,2]),sample([node(1),node(2)]),1);
  verify(policy('approved',[3,2]),sample([node(1),node(2),node(3,{alive:false})]),1);
  verify(policy('approved',[3,2]),sample([node(1),node(2,{serviceOk:false}),node(3,{alive:false})]));
});
test('auto ignores the list and chooses only a qualified low-delay candidate',()=>{
  const nodes=[node(1,{delay:2,verifiedTLS:false}),node(2,{delay:3,serviceOk:false}),
    node(3,{delay:110}),node(4,{delay:4,conflict:true}),node(5,{delay:8}),
    node(6,{delay:1,homeProof:false}),node(7,{delay:5,alive:false}),
    node(8,{delay:1,checkedAt:now-maxAgeMs-1})];
  verify(policy('auto',[3]),sample(nodes),4);
  verify(policy('auto',[]),sample(nodes),4);
  verify(policy('auto',[],{requireHome:false}),sample(nodes),5);
  verify(policy('auto'),sample(nodes.filter(n=>n.delay<8)));
});
for(const mode of ['strict','approved','auto']) {
  test(mode+' never selects empty, offline, TLS-unverified, conflicting, untested or non-residential candidates',()=>{
    const p=policy(mode);
    verify(p,sample([]));
    for(const key of ['alive','verifiedTLS','serviceOk','homeProof','conflict']){
      for(const value of [key==='conflict',null,undefined,'false']) {
        verify(p,sample([node(3,{[key]:value})]));
      }
      verify(p,sample([without(node(3),key)]));
    }
  });
  test(mode+' respects exact freshness boundaries, future and absent timestamps',()=>{
    const p=policy(mode);
    verify(p,sample([node(3,{checkedAt:now-maxAgeMs+1})]),0);
    verify(p,sample([node(3,{checkedAt:now})]),0);
    for(const checkedAt of [now-maxAgeMs,now-maxAgeMs-1,now+1,NaN,Infinity,undefined,null]){
      verify(p,sample([node(3,{checkedAt})]));
    }
  });
}
for(const mode of ['strict','approved']) {
  test(mode+' rejects a missing, stale or changed protected policy snapshot',()=>{
    const p=policy(mode),s=sample([node(3)]);
    for(const synced of [false,null,undefined,'true',1])verify(p,{...s,synced});
    verify(p,without(s,'synced'));
    for(const version of ['r2','',null,undefined])verify(p,{...s,ruleVersion:version});
    verify(without(p,'ruleVersion'),without(s,'ruleVersion'));
    verify({...p,ruleVersion:''},{...s,ruleVersion:''});
  });
  test(mode+' withholds selection on missing bindings and malformed inventory',()=>{
    const p=policy(mode),s=sample([node(3)]);
    for(const bindings of [null,undefined,[],[null],[{}],'invalid'])verify({...p,bindings},s);
    for(const nodes of [null,undefined,{},[null],[{}],'invalid'])verify(p,{...s,nodes});
  });
  test(mode+' requires the source, full node identity and observed exit to match independently',()=>{
    const p=policy(mode),binding=identity(3),good=node(3);
    for(const key of ['airportId','digest','exitId']){
      verify(p,sample([{...good,[key]:identity(88)[key]}]));
      verify(p,sample([without(good,key)]));
      verify({...p,bindings:[without(binding,key)]},sample([good]));
      for(const value of [null,undefined,'','   ']){
        verify({...p,bindings:[{...binding,[key]:value}]},sample([{...good,[key]:value}]));
      }
    }
  });
  test(mode+' rejects ambiguous matches before filtering by health or speed',()=>{
    const p=policy(mode);
    for(const extra of [{},{delay:1},{alive:false},{checkedAt:now-maxAgeMs}]) {
      verify(p,sample([node(3),node(3,extra)]));
    }
  });
  test(mode+' will not borrow a result from a different airport with the same digest',()=>{
    const same=node(3,{airportId:'another-provider',delay:1});
    verify(policy(mode),sample([same,node(3)]),1);
    verify(policy(mode),sample([same]));
  });
}
test('unknown mode must not silently fall back to auto',()=>{
  for(const mode of [undefined,null,'','STRICT?','manual','__proto__']){
    verify(policy(mode),sample([node(4)]));
  }
});

import {continuityStep,forecastPath} from '../lib/continuity.mjs';
function protectedSample(){
 const n=node(3,{service:'claude',sourceOK:true,denied:false,revoked:false,udp:true,exitStable:true,
   receiptMatches:true,attestedVersion:7,attestedAirportId:identity(3).airportId,attestedDigest:identity(3).digest,attestedExitId:identity(3).exitId});
 return [policy('strict',[3],{approvedVersion:7}),sample([n],{service:'claude',version:7,profileVerified:true,incompatible:false,
  scopeIsolated:true,sessionsCleared:true,udpGuarded:true})];
}
test('a client receipt for another version or an unguarded protocol cannot pass',()=>{
 const [p,s]=protectedSample();
 assert.equal(continuityStep(p,s,now).action,'allow');
 for(const [k,v] of Object.entries({version:6,synced:null,udpGuarded:undefined,incompatible:'false',profileVerified:null,sessionsCleared:false,scopeIsolated:undefined,service:'other'})){
   const x=continuityStep(p,{...s,[k]:v},now);assert(x.held&&x.index===-1,k)
 }
});
test('evidence must describe this exact subscription, version, node, service and exit',()=>{
 const [p,s]=protectedSample();
 for(const [k,v] of Object.entries({checkedAt:BigInt(6),attestedAirportId:'another',attestedExitId:null,
  attestedVersion:8,attestedDigest:'changed',sourceOK:null,exitStable:false,receiptMatches:false,denied:'false',revoked:1,service:'other'})){
   const x=continuityStep(p,{...s,nodes:[{...s.nodes[0],[k]:v}]},now);assert(x.held&&x.index===-1,k)
 }
});
test('positive retests cannot silently rearm a suspended workload',()=>{
 const [p,s]=protectedSample();
 const last=continuityStep(p,{...s,nodes:[]},now);
 assert(last.held);
 assert.equal(continuityStep(p,s,now,last).code,'latched');
 assert.equal(continuityStep({...p,suspended:'no'},s,now).index,-1);
});
test('an unsupported protocol has no alternate path in the model',()=>{
 const [p,s]=protectedSample(),x=continuityStep(p,s,now);
 assert.equal(forecastPath(x,'tcp',s.nodes[0]),'BOUND');
 assert.equal(forecastPath(x,'udp',{...s.nodes[0],udp:false}),'REJECT');
 assert.equal(forecastPath(x,'other',s.nodes[0]),'REJECT');
 assert.equal(forecastPath(continuityStep(p,{...s,synced:false},now),'tcp',s.nodes[0]),'REJECT');
});
