import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Execute the actual browser compiler with no browser, sockets or third-party parser.
const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
const script=[...html.matchAll(/<script type="module"[^>]*>([\s\S]*?)<\/script>/g)]
  .find(m=>m[1].includes('function compileAggregatedYaml'))[1];
const segment=(a,b)=>{
  const start=script.indexOf(a),end=script.indexOf(b,start+1);
  assert(start>=0&&end>start,a);
  return script.slice(start,end);
};
const defaults={stability:'sticky',preset:'asia_fast',isp:'all',aiIsolation:true,
  aiBlockedStr:'HK,CN',excludeStr:'',filterAds:true,adReject:false,dlSplit:true,
  dlStrategy:'smart_save',defaultMatch:'MAIN',socialIp:{platforms:{}}};
const url='https://feed.invalid/sub?token=sample-only&flag=0';
const item={url,label:'Sample',role:'monthly_main'};
const node='trojan://synthetic@node.invalid:443?sni=node.invalid#JP';
function compiler(){
  const fields={},calls=[];
  const getElementById=id=>fields[id]??={value:'',checked:false,addEventListener(){}};
  const ctx=vm.createContext({document:{getElementById,querySelectorAll(){return []}},
    fetch:async(...args)=>{calls.push(args);return new Response(node)},
    URL,URLSearchParams,TextEncoder,TextDecoder,AbortSignal,atob,btoa});
  const src=segment('const amRuleSyncInterval','const subRowsEl =')+
    segment('function checkUrl','const confirmDialog =');
  vm.runInContext(src,ctx);
  return {
    ctx,calls,getElementById,
    static:(content,opts={})=>ctx.compileAggregatedYaml([{...item,content}],{...defaults,...opts}).yaml,
    dynamic:(items=[item],opts={})=>ctx.compileDynamicProviderYaml(items,{...defaults,...opts})
  };
}

test('no background IP check, opaque status probe, remote font/icon, or automatic globe launch',()=>{
  assert.doesNotMatch(script,/no-cors|get\.geojs\.io|ipwho\.is|icons\.duckduckgo\.com|boot\(\);/);
  assert.doesNotMatch(html,/<link\b[^>]*fonts\.(googleapis|gstatic)\.com|<img\b[^>]*icons\.duckduckgo\.com/);
  assert.match(script,/setAttribute\('sandbox','allow-scripts'\)/);
  assert.match(html,/id="open-web-policies"/);
  assert.match(html,/id="btnConfirmExport" disabled/);
  assert.match(script,/!confirmPrivate\.checked\|\|!confirmDialog\.open/);
});

test('dynamic export never fetches input and requires TLS verification for every provider',()=>{
  const f=compiler();
  for(const dlSplit of [false,true]){
    const src=f.dynamic([item,{...item,label:'JP',url:url+'1',role:'ai_vip'}],{dlSplit});
    assert(src.includes(JSON.stringify(url)));
    assert.equal((src.match(/skip-cert-verify: false/g)||[]).length,2);
    assert.equal((src.match(/^    interval: 3600$/gm)||[]).length,2);
    assert.doesNotMatch(src,/skip-cert-verify: true/);
    assert.match(src,/内置策略变更须重新导出/);
  }
  assert.equal(f.calls.length,0);
});

test('invalid origins, credential-bearing URLs and control characters stop the export',()=>{
  const f=compiler();
  for(const loc of ['http://feed.invalid/sub','file:///input','https://127.0.0.1/','https://localhost/',
    'https://user:pass@feed.invalid','https://feed.invalid/sub#secret','https://feed.invalid/\nnext']){
    assert.throws(()=>f.dynamic([{...item,url:loc}]));
  }
  for(const label of ['demo\nrules: []','demo\u0085rules: []','demo\u2028rules: []']){
    assert.throws(()=>f.dynamic([{...item,label}]));
  }
  assert.equal(f.calls.length,0);
});

test('explicit remote read omits cookies, redirects, cache and referrer',async()=>{
  const f=compiler();
  assert.equal(await f.ctx.readRemote(url),node);
  assert.equal(f.calls.length,1);
  const [actual,opts]=f.calls[0];
  assert.equal(actual,url);
  assert.equal(opts.mode,'cors');
  assert.equal(opts.credentials,'omit');
  assert.equal(opts.redirect,'error');
  assert.equal(opts.cache,'no-store');
  assert.equal(opts.referrerPolicy,'no-referrer');
  await assert.rejects(f.ctx.readRemote('https://127.0.0.1:443/'));
  assert.equal(f.calls.length,1);
});

test('static importer reconstructs flow maps, nested block fields and share links without splicing other sections',()=>{
  const f=compiler();
  const src=f.static([
    'proxies:', '  - {name: "JP, 1", type: trojan, server: a.invalid, port: 443, password: "demo, x"}',
    '  - name: "Tokyo $&"','    type: trojan','    server: b.invalid','    port: 443','    password: "secret"',
    '    network: ws','    ws-opts:','      headers:','        Host: a.invalid','      path: /index',
    '    alpn:','      - h2','      - http/1.1',
    'proxy-groups: []','rules:', '  - DOMAIN,should-never-appear.invalid,DIRECT'
  ].join('\n'));
  const proxies=src.split('\nproxies:\n')[1].split('\nproxy-groups:\n')[0].split('\n').map(x=>JSON.parse(x.trim().slice(2)));
  assert.equal(proxies.length,2);
  assert.equal(proxies.find(n=>n.name==='JP, 1').password,'demo, x');
  const ws=proxies.find(n=>n.name==='Tokyo $&');
  assert.deepEqual(ws.alpn,['h2','http/1.1']);
  assert.equal(ws['ws-opts'].headers.Host,'a.invalid');
  assert.equal(ws['skip-cert-verify'],false);
  assert.doesNotMatch(src,/should-never-appear/);
  assert.equal(f.static(node),f.static(btoa(node)));
  assert.equal(f.calls.length,0);
});

test('skip-verification flags, ambiguous data, reserved types and injected control fields never enter YAML',()=>{
  const f=compiler();
  const base='proxies:\n  - name: Test\n    server: host.invalid\n    port: 443\n    type: trojan\n    password: demo';
  for(const bad of ['skip-cert-verify: true','skip-cert-verify: yes','allowInsecure: "1"','insecure: on',
    'network: ws\n    ws-opts:\n      insecure: true','type: direct','name: shadow','<<: *other',
    'dialer-proxy: DIRECT','rules: []','password: !!str name','other: *alias','another: |','__proto__: 1']){
    assert.throws(()=>f.static(base+'\n    '+bad),bad);
  }
  for(const bad of [node.replace('#JP','&allowInsecure=1#JP'),node.replace('#JP','&insecure=true#JP'),
    node.replace('#JP','#bad%0Arules%3A'),node.replace('#JP','#DIRECT'),base.replace('type: trojan','type: direct'),
    base+'\nproxies:\n  - name: Duplicate']){
    assert.throws(()=>f.static(bad));
  }
});

test('cost-protected and AI-only providers are excluded from download groups',()=>{
  const f=compiler();
  const y=f.dynamic([{...item,costProtect:true},{...item,url:url+'2',role:'ai_vip'}]);
  const dl=y.split('  - name: "⬇️ 大文件下载专用"')[1].split('\n  - name:')[0];
  assert.match(dl,/REJECT/);
  assert.doesNotMatch(dl,/ap_\d/);
  const sources=[{...item,role:'unlimited_main'},{...item,url:url+'2',role:'bulk_download'}];
  for(const [dlStrategy,name] of [['follow_primary','ap_1'],['smart_save','ap_2']]){
    const group=f.dynamic(sources,{dlStrategy}).split('  - name: "⬇️ 大文件下载专用"')[1].split('\n  - name:')[0];
    assert(group.includes(name));
  }
});
