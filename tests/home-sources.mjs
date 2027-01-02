import test from 'node:test';
import assert from 'node:assert/strict';
import {collectHomeEvidence, scoreSingleNodePurity, summarizePurityMap} from '../lib/purity.mjs';

// Pure response fixtures. These addresses are only validation inputs.
const ip='8.8.8.8';
const trace={ip,exitCountry:'US'};
const ipInfo={ip,country:'US',org:'AS64501 Example Broadband'};
const ipSb={ip,country_code:'US',isp:'Example Broadband',organization:'Example Broadband',
  asn_organization:'Example Broadband',asn:64501};
const ipApiIs={ip,location:{country_code:'US'},company:{type:'isp',name:'Example Broadband'},
  asn:{asn:64501,type:'isp',org:'Example Broadband'}};
const all={trace,ipInfo,ipSb,ipApiIs};

test('company type, issuer name and ASN of one provider count only once',()=>{
  assert.deepEqual(collectHomeEvidence({trace,ipApiIs}),{homeConflict:false,homeSources:['api.ipapi.is']});
  assert.deepEqual(collectHomeEvidence({trace,ipSb}),{homeConflict:false,homeSources:['api.ip.sb']});
  const alias={...ipInfo,...ipSb};
  assert.equal(collectHomeEvidence({ipInfo:alias,ipSb:alias}).homeSources.length,1);
  assert.deepEqual(collectHomeEvidence({trace,unknown:ipInfo}),{homeConflict:false,homeSources:[]});
});

test('distinct providers must each report a public address, country and residential clue',()=>{
  assert.deepEqual(collectHomeEvidence({ipInfo,ipSb}),
    {homeConflict:false,homeSources:['ipinfo.io','api.ip.sb']});
  assert.deepEqual(collectHomeEvidence(all),
    {homeConflict:false,homeSources:['ipinfo.io','api.ip.sb','api.ipapi.is']});
  for(const bad of [{ip:undefined},{ip:'192.168.0.1'},{country:undefined},{country:'ZZ'},{org:'AS64501'}]){
    assert.ok(collectHomeEvidence({ipInfo:{...ipInfo,...bad},ipSb}).homeSources.length<2);
  }
});

test('a conflicting minority vetoes home eligibility, independent of nominal vote count',()=>{
  for(const disagree of [
    {trace:{...trace,ip:'1.1.1.1'}},{trace:{...trace,exitCountry:'JP'}},
    {ipInfo:{...ipInfo,org:'AS64502 Example Broadband'}},{ipSb:{...ipSb,asn:64502}},
    {ipInfo:{...ipInfo,privacy:{hosting:true}}},{ipInfo:{...ipInfo,privacy:{tor:true}}},
    {ipSb:{...ipSb,organization:'Cloudflare'}},{ipSb:{...ipSb,isp:'Example VPN'}},
    {ipApiIs:{...ipApiIs,company:{type:'hosting'}}},{ipApiIs:{...ipApiIs,is_proxy:true}},
    {ipApiIs:{...ipApiIs,is_vpn:true}},{ipApiIs:{...ipApiIs,is_datacenter:true}},
    {ipApiIs:{...ipApiIs,company:{type:'isp',abuser_score:'0.05'}}},
  ]){
    assert.deepEqual(collectHomeEvidence({...all,...disagree}),{homeConflict:true,homeSources:[]});
  }
});

test('equivalent IPv6 literals refer to one exit, two providers and zero stored addresses',()=>{
  const out=collectHomeEvidence({
    ipInfo:{...ipInfo,ip:'2606:4700:4700::abcd'},
    ipSb:{...ipSb,ip:'2606:4700:4700:0:0:0:0:ABCD'},
  });
  assert.deepEqual(out,{homeConflict:false,homeSources:['ipinfo.io','api.ip.sb']});
});

test('ordinary scores and descriptive tags are unchanged; evidence contains only provider IDs',()=>{
  const common={nodeName:'[Sample] A',claudeDelay:80,chatgptDelay:90};
  const original={exitCountry:'US',sourcesHit:4,resVotes:2,dcVotes:0,isResidential:true};
  const base=scoreSingleNodePurity({...common,exitInfo:original});
  for(const reports of [all,{ipApiIs},{...all,ipApiIs:{...ipApiIs,is_proxy:true}}]){
    const evidence=collectHomeEvidence(reports);
    const current=scoreSingleNodePurity({...common,exitInfo:{...original,...evidence}});
    for(const field of ['score','tier','summary','resVotes','dcVotes','residentialVerdict']){
      assert.equal(current[field],base[field]);
    }
    assert.deepEqual(current.homeSources,evidence.homeSources);
    assert.equal(current.homeConflict,evidence.homeConflict);
    const text=JSON.stringify(summarizePurityMap({sample:current}));
    assert.ok(!text.includes(ip)&&!text.includes('AS64501'));
  }
  assert.deepEqual(base.homeSources,[]);
  const contaminated=scoreSingleNodePurity({...common,exitInfo:{...original,homeConflict:false,
    homeSources:['ipinfo.io','ipinfo.io','unrecognized','8.8.8.8']}});
  assert.deepEqual(contaminated.homeSources,['ipinfo.io']);
});
