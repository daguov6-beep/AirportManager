// Keep the public dashboard and self-contained GitHub Pages edition in sync.
// Run after reviewing rules/region_policy.json. No fetch or app startup.
import fs from 'node:fs';
import {readCatalog,policyWatcher} from '../lib/policy-watch.mjs';
const desk=new URL('../public/index.html',import.meta.url),web=new URL('../web/index.html',import.meta.url);
const read=p=>fs.readFileSync(p,'utf8');
const start='<!-- am-policy-start -->',end='<!-- am-policy-end -->';
function bounds(s){
 const i=s.indexOf(start),j=s.indexOf(end);
 if(i<0||j<i||s.lastIndexOf(start)!==i||s.lastIndexOf(end)!==j)throw Error('Missing or ambiguous policy view');
 return [i,j+end.length];
}
const catalog=readCatalog();
const at=Math.max(Date.parse(catalog.reviewedAt),catalog.baseline?.last||0);
const data=policyWatcher({catalog,now:()=>at}).snapshot();
const snap=JSON.stringify(data).replaceAll('<','\\u003c');
const html=read(desk),[i,j]=bounds(html),src=html.slice(i,j).replaceAll('\r\n','\n');
const inject=(doc,desktop)=>{
 const [a,b]=bounds(doc);
 const x=src.indexOf('\npolicyCenter({'),y=src.lastIndexOf(')})();');
 if(x===-1||y<x)throw Error('Missing center initialization');
 const part=src.slice(0,x)+'\npolicyCenter('+snap+','+desktop+',false'+src.slice(y);
 return doc.slice(0,a)+(doc.includes('\r\n')?part.replaceAll('\n','\r\n'):part)+doc.slice(b);
};
for(const [path,desktop] of [[desk,true],[web,false]]){
 const before=read(path),after=inject(before,desktop);
 if(before===after)continue;
 if(!process.argv.includes('--write'))throw Error('Policy snapshot mismatch. Run node scripts/sync-policy-views.mjs --write after review.');
 fs.writeFileSync(path,after);
}
console.log('Policy views agree · '+catalog.version+' · '+catalog.products.length+' products · '+data.watch.total+' pages');
