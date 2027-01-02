// Read-only local diagnostics. Print counts only, never export subscription contents.
import {groupDrift} from '../lib/route-health.mjs';
const root='http://127.0.0.1:25599';
async function local(path) {
  const r = await fetch(root+path,{redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!r.ok) throw Error('Local endpoint unavailable: '+path+' HTTP '+r.status);
  return r;
}
try {
  const health = await (await local('/api/route-health')).json();
  if(!health.ok) throw Error('No live routing data');
  const groups = await (await local('/api/mihomo/proxies')).json();
  if(!groups.connected || !groups.groups?.length) throw Error('No connected controller');
  const live=Object.fromEntries(groups.groups.map(g=>[g.name,{all:g.members.map(m=>m.name)}]));
  const response=await fetch(root+'/api/route-review',{redirect:'error',signal:AbortSignal.timeout(8000)});
  let changed, audit=null;
  if(response.status===404){
    const yaml=await (await local('/sub')).text();
    if(!yaml.includes('proxy-groups:')) throw Error('Unexpected subscription format');
    changed=groupDrift(yaml,live).length;
  }else{
    if(!response.ok)throw Error('No route review');
    const data=await response.json();
    if(!data.ok||!data.review)throw Error('Missing route review');
    audit=data.review;
    changed=audit.drift;
  }
  const count=health.rows.length;
  console.log(JSON.stringify({activeRows:count,staleRows:health.rows.filter(r=>r.score!=null && r.stale).length,
    aiServiceGroups:Object.keys(live).filter(n=>n.startsWith('AI · ')).length,changedGroups:changed,
    scope:audit?'rules-groups-providers':'legacy-group-subset',
    groups:audit?.groupCount??null,ruleCount:audit?.ruleCount??null,ruleDifferences:audit?.mismatches??null,
    referencedSources:audit?.sources.length??null,loadedSources:audit?.loaded??null,
    serverDrift:health.drift?.length??null}));
  if(audit&&[audit.drift,audit.mismatches,audit.loaded].some(x=>!Number.isInteger(x)))process.exitCode=1;
  else if(changed || health.drift?.length!==0 || (audit&&(audit.mismatches||audit.loaded!==audit.sources.length)))process.exitCode=2;
} catch(e) {
  console.error('Local check unavailable. Verify AirportManager and the FlClash controller.');
  process.exitCode=1;
}
