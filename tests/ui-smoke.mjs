import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import vm from 'node:vm';

const web=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
const desktop=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
// Both dashboard layouts must show brand marks without first contacting third parties.
const marks=[...desktop.matchAll(/data-unlock-id="(\w+)"><span class="brand-ico-box">([^]*?)<\/span>/g)];
const brandIds=['chatgpt','claude','gemini','copilot','cursor','antigravity','youtube','tiktok','netflix','samsungtv','twitch','spotify'];
for(const id of brandIds){
  const icons=marks.filter(m=>m[1]===id).map(m=>m[2]);
  assert.equal(icons.length,2,id);
  assert.equal(icons[0],icons[1],id);
  assert.match(icons[0],/^<img\b[^>]*src="data:image\/(?:png|svg\+xml|x-icon);base64,[A-Za-z0-9+/=]+"/,id);
}
assert.equal(new Set(marks.map(m=>m[2])).size,brandIds.length);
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

const timeFn=desktop.slice(desktop.indexOf('    function fmtTime('),desktop.indexOf('    function escapeHtml('));
vm.runInContext(timeFn,ctx);
assert.match(ctx.fmtTime('2026-12-31T09:00:00Z'),/2026/);
for(const invalid of [null,undefined,'','invalid'])assert.equal(ctx.fmtTime(invalid),'暂无时间');
const syncStart=desktop.indexOf('    async function runFullPoolSyncAndProbe(');
vm.runInContext(desktop.slice(syncStart,desktop.indexOf('\n    }',syncStart)+6),ctx);
let toast;
ctx.showToast=t=>toast=t;
ctx.fetch=async()=>({ok:true,json:async()=>({ok:true})});
ctx.refreshState=async()=>{throw new Error('render')};
const button={textContent:'同步'};
await ctx.runFullPoolSyncAndProbe(button);
assert.match(toast,/面板刷新失败/);
assert.equal(button.disabled,false);
ctx.fetch=async()=>({ok:false,json:async()=>({ok:false,error:'offline'})});
await ctx.runFullPoolSyncAndProbe(button);
assert.match(toast,/全量同步失败.*offline/);
