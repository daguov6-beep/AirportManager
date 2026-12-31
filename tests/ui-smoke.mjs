import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import vm from 'node:vm';

const web=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
const desktop=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
for(const html of [web,desktop]){
  for(const [,attrs,source] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)){
    if(!source.trim())continue;
    const checked=spawnSync(process.execPath,['--check',attrs.includes('module')?'--input-type=module':'--input-type=commonjs'],{input:source,encoding:'utf8'});
    assert.equal(checked.status,0,checked.stderr);
  }
}
const output={};
const ctx=vm.createContext({document:{getElementById(id){return output[id]??={}}}});
const functions=web.slice(web.indexOf('    function extractProxiesFromContent'),web.indexOf('    function compileAggregatedYaml'));
vm.runInContext(web.match(/const HIGH_RATE_REGEX = .+;/)[0]+'\n'+functions,ctx);
ctx.renderReview([{content:'proxies:\n  - {name: "JP 2x", network: ws, skip-cert-verify: true}\n  - name: "SG"\n    type: trojan\n    skip-cert-verify: false'}]);
assert.deepEqual(['count','tls','ws','rate'].map(k=>output['rev-'+k].textContent),[2,1,1,1]);
assert.ok(desktop.includes('id="ah-sources"') && desktop.includes('id="ah-events"'));
console.log('Desktop and web scripts compile. Static subscription review counts pass.');

vm.runInContext(web.match(/const LOW_RATE_REGEX = .+;/)[0]+'\nfunction roleSceneBonus(){return 0}',ctx);
const safe={uniqName:'safe',rawName:'JP',obj:{'skip-cert-verify':false}};
const unsafe={uniqName:'bad',rawName:'0.1x',role:'bulk_download',flowLine:'{skip-cert-verify: true}'};
assert.deepEqual([...ctx.downloadCandidates([unsafe,safe])],['safe']);
assert.deepEqual([...ctx.downloadCandidates([unsafe,{...safe,costProtect:true}])],['REJECT']);
assert.ok(web.includes('opts.dlSplit && dlKeys.includes(p.key) ? [`      skip-cert-verify: false`]'));
