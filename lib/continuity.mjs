// Pure simulation. No network, storage, timers, credential access or controller changes.
// Each sample is a normalized point-in-time input from the verifier. A service change
// must use new evidence. ruleVersion describes only the protected policy and dependencies.
export function decideContinuity(policy, sample, now) {
  const stop = (code,action='block') => ({action, index:-1,code});
  const pick = (index,code) => ({action:'allow',index,code});
  const id = value=>typeof value==='string' && value.trim()!=='' && value===value.trim();
  const mode=policy?.mode;
  if(!['strict','approved','auto'].includes(mode)||!id(policy.service)||!Number.isFinite(now)
    ||!Number.isFinite(policy.maxAgeMs)||policy.maxAgeMs<=0||typeof policy.requireHome!=='boolean')
    return stop('policy');
  if(!Array.isArray(sample?.nodes)||!sample.nodes.length)return stop('empty');
  if(sample.synced!==true)return stop('sync','review');
  if(mode!=='auto'&&(!id(policy.ruleVersion)||policy.ruleVersion!==sample.ruleVersion))return stop('rules','review');
  if(sample.service!==undefined&&sample.service!==policy.service)return stop('service');
  if(('profileVerified' in sample&&sample.profileVerified!==true)||('incompatible' in sample&&sample.incompatible!==false))return stop('sync','review');
  const quality=(n)=>{
    if(!n||!id(n.airportId)||!id(n.digest))return 'identity';
    if('sourceOK' in n&&n.sourceOK!==true)return 'source';
    if(n.verifiedTLS!==true)return 'tls';
    if(n.alive!==true)return 'offline';
    if(n.conflict!==false)return 'conflict';
    if(policy.requireHome&&n.homeProof!==true)return 'home';
    if(n.serviceOk!==true||n.service!==undefined&&n.service!==policy.service)return 'service';
    if(!Number.isSafeInteger(n.checkedAt)||n.checkedAt<=0||now<n.checkedAt||now-n.checkedAt>=policy.maxAgeMs)return 'expired';
    if(('denied' in n&&n.denied!==false)||('revoked' in n&&n.revoked!==false))return 'denied';
    return '';
  };
  if(mode==='auto'){
    let best=-1, fastest=Infinity;
    sample.nodes.forEach((n,i)=>{
      if(quality(n))return;
      const d=Number.isFinite(n.delay)&&n.delay>0?n.delay:Infinity;
      if(best<0||d<fastest){best=i;fastest=d}
    });
    return best<0?stop('empty'):pick(best,'fastest');
  }
  if(!Array.isArray(policy.bindings)||!policy.bindings.length)return stop('unbound');
  if('suspended' in policy&&policy.suspended!==false)return stop('latched','review');
  const bindings=mode==='strict'?[policy.bindings[0]]:policy.bindings;
  let cause='';
  for(const [rank,b] of bindings.entries()){
    if(!id(b?.airportId)||!id(b?.digest)||!id(b?.exitId))return stop('unbound');
    const matches=[];
    sample.nodes.forEach((n,i)=>{if(n?.airportId===b.airportId&&n?.digest===b.digest)matches.push(i)});
    if(matches.length!==1){
      cause ||= matches.length?'ambiguous':'identity';
      continue;
    }
    const i=matches[0],n=sample.nodes[i];
    const reason=quality(n)||(n.exitId!==b.exitId?'exit':'');
    if(reason){cause ||= reason;continue}
    return pick(i,rank?'backup':'bound');
  }
  return stop(cause||'empty');
}

// Once a protected session fails a check, new green probes alone do not re-arm it.
export function continuityStep(policy, sample, now, prior) {
  const guarded=policy?.mode==='strict'||policy?.mode==='approved';
  const held=guarded&&((prior!==undefined&&prior?.held!==false)||('suspended' in policy&&policy.suspended!==false));
  const review=code=>({action:'review',index:-1,code,held:true});
  if(held)return review('latched');
  if(guarded && (sample?.profileVerified!==true || sample.incompatible!==false ||
    sample.scopeIsolated!==true || sample.sessionsCleared!==true || sample.udpGuarded!==true ||
    sample.service!==policy.service || !Number.isSafeInteger(sample.version) ||
    !Number.isSafeInteger(policy.approvedVersion) || sample.version<policy.approvedVersion))
      return review('unconfirmed');
  const result=decideContinuity(held?{...policy,suspended:true}:policy,sample,now);
  if(guarded && result.action==='allow'){
    const n=sample.nodes[result.index];
    if(n.sourceOK!==true||n.denied!==false||n.revoked!==false||n.service!==policy.service||
       n.attestedDigest!==n.digest||n.attestedVersion!==sample.version||
       n.attestedAirportId!==n.airportId||n.attestedExitId!==n.exitId||
       n.exitStable!==true||n.receiptMatches!==true)return review('unconfirmed');
  }
  return {...result,held:!!guarded&&result.action!=='allow'};
}

// Model of request handling by an isolated, single-service policy. Deliberately
// returns abstract actions only. A prediction never constitutes a client receipt.
export function forecastPath(verdict, protocol, node){
  if(verdict?.action!=='allow'||!Number.isSafeInteger(verdict.index)||verdict.index<0||!node
    ||!['tcp','udp'].includes(protocol)||protocol==='udp'&&node.udp!==true)return 'REJECT';
  return 'BOUND';
}
