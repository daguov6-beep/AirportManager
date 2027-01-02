// Edit the dated entries in CHANGELOG.md. Use --write to refresh the offline dashboard.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8').replaceAll('\r\n','\n');
const text=read('../CHANGELOG.md').split('<!-- am-history-start -->')[1]?.split('<!-- am-history-end -->')[0]?.trim();
if(!text?.startsWith('## '))throw Error('No dated update entries');
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const entries=text.split(/\n+(?=## )/).map((section,i)=>{
  const [heading,...items]=section.replace(/^## /,'').split('\n').filter(Boolean);
  const [date,title,channel]=heading.split(' · ');
  if(!channel||!items.length)throw Error('Missing date, title or channel');
  const points=items.map(line=>{
    const m=line.match(/^- \*\*([^*]+)\*\* (.+)$/);
    if(!m)throw Error('Expected a labeled update item');
    return '<li><strong>'+escape(m[1])+'</strong><span>'+escape(m[2])+'</span></li>';
  });
  return '<details'+(i===0?' open':'')+'><summary><span>'+escape(title)+'</span><small>'+escape(date)+' · '+escape(channel)+'</small></summary><ul>'+points.join('\n')+'</ul></details>';
});
const fingerprint=createHash('sha256').update(text).digest('hex').slice(0,16);
const template=read('update-history.html').trim().replace('@@REV@@',fingerprint).replace('@@CARDS@@',()=>entries.join('\n'));
const path=new URL('../public/index.html',import.meta.url),src=fs.readFileSync(path,'utf8');
const range=/<!-- am-log-start -->[\s\S]*?<!-- am-log-end -->/;
if(!range.test(src))throw Error('Update view anchor missing');
const updated=src.replace(range,()=>'<!-- am-log-start -->\n'+template+'\n<!-- am-log-end -->');
const result=src.includes('\r\n')?updated.replace(/\r?\n/g,'\r\n'):updated;
if(result!==src){
  if(!process.argv.includes('--write'))throw Error('Run node scripts/sync-update-log.mjs --write to refresh the offline log.');
  fs.writeFileSync(path,result);
}
console.log(entries.length+' updates verified · '+fingerprint);
