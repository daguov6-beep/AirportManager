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
  const yaml=await (await local('/sub')).text();
  if(!yaml.includes('proxy-groups:')) throw Error('Unexpected subscription format');
  const changed=groupDrift(yaml,live);
  const count=health.rows.length;
  console.log(JSON.stringify({activeRows:count,staleRows:health.rows.filter(r=>r.score!=null && r.stale).length,
    aiServiceGroups:Object.keys(live).filter(n=>n.startsWith('AI · ')).length,changedGroups:changed.length,
    serverDrift:health.drift?.length??null}));
  if(changed.length || health.drift?.length!==0)process.exitCode=2;
} catch(e) {
  console.error('Local check unavailable. Verify AirportManager and the FlClash controller.');
  process.exitCode=1;
}
