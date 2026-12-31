// Diffs stay local. Never persist raw proxy bodies, endpoint addresses or credentials in events.
export function skipsVerification(body) {
  return /(?:^|[,{ \t-])["']?skip-cert-verify["']?\s*:\s*["']?(?:true|yes|1)\b/im.test(body);
}
function identity(node) {
  return node.yamlBlock.replace(/(?:^|[,{ \t-])["']?name["']?\s*:\s*(?:"(?:\\.|[^"\\])*"|'[^']*'|[^,}\r\n]+)/m,'')
    .split(/\r?\n/).map(x=>x.trim()).filter(Boolean).join('\n');
}
export function rateLabel(name) {
  const text=name.normalize('NFKC');
  const x=text.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:倍|[x×](?![a-z]))/i)
    || text.match(/(?:倍率|[x×])\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
  const cap=text.match(/(\d+(?:\.\d+)?)\s*([mg])(?:bps|b\/s|bit\/s|带宽|限速|\b)/i);
  return [x ? Number(x[1])+'×' : '',cap ? cap[1]+cap[2].toUpperCase() : ''].filter(Boolean).join(' ');
}

export function compareNodes(before, after) {
  const prev=new Map(before.map(n=>[n.name,n]));
  const unmatched=[], events=[];
  function record(kind,a,b) {
    events.push({kind,oldName:a?.name||'',name:b?.name||'',from:a?rateLabel(a.rawName):'',to:b?rateLabel(b.rawName):''});
  }
  for (const node of after) {
    const old=prev.get(node.name);
    if (!old) {unmatched.push(node); continue;}
    prev.delete(node.name);
    if (identity(old)!==identity(node)) record('参数变化',old,node);
  }
  const index=new Map();
  for (const old of prev.values()) {
    const k=identity(old);
    if (!index.has(k)) index.set(k,[]);
    index.get(k).push(old);
  }
  const counts=new Map();
  for(const n of unmatched) counts.set(identity(n),(counts.get(identity(n))||0)+1);
  for(const node of unmatched) {
    const body=identity(node), options=index.get(body);
    if(options?.length===1 && counts.get(body)===1) {
      const old=options[0];
      prev.delete(old.name);
      record(rateLabel(old.rawName)!==rateLabel(node.rawName)?'倍率或标称速率':'改名',old,node);
    } else record('新增',null,node);
  }
  for(const old of prev.values())record('移除',old,null);
  return events;
}

export function trend(previous, result) {
  const same=previous?.sampleBytes===result.sampleBytes && previous?.mbps>0
    && Date.parse(result.testedAt)-Date.parse(previous.testedAt)<7*86400000;
  const history=same?[...(previous.history||[]),previous.mbps].slice(-5):[];
  const baseline=history.length>=3 ? history.slice(0,-1).sort((a,b)=>a-b)[Math.floor((history.length-2)/2)] : null;
  return {...result,history,slow:!!(baseline && previous.mbps<baseline*0.55 && result.mbps<baseline*0.55)};
}

export function clearMeasurements(state,events) {
  const affected=new Set(events.flatMap(e=>[e.name,e.oldName]).filter(Boolean));
  for(const n of affected) {
    delete state.nodePurityMap?.[n];
    delete state.serviceChecks?.[n];
    const mem=state.aiNodeMemory?.nodes?.[n];
    if(mem) {
      if(mem.manualLock) state.aiNodeMemory.nodes[n]={manualLock:mem.manualLock};
      else delete state.aiNodeMemory.nodes[n];
    }
  }
  if(state.lastBandwidthAudit?.results) {
    const results=state.lastBandwidthAudit.results.filter(r=>!affected.has(r.name));
    state.lastBandwidthAudit={...state.lastBandwidthAudit,results,totalCached:results.length};
  }
  if(state.lastProbeReport?.deadNodes)state.lastProbeReport.deadNodes=state.lastProbeReport.deadNodes.filter(n=>!affected.has(n));
}
