import {isIPv4} from 'node:net';

export function publicAddress(value) {
  if (typeof value !== 'string' || !isIPv4(value.trim())) return '';
  const ip=value.trim();
  const [a,b,c]=ip.split('.').map(Number);
  if ([0,10,127].includes(a) || a>=224 || (a===100 && b>=64 && b<=127)
    || (a===169 && b===254) || (a===172 && b>=16 && b<=31)
    || (a===192 && (b===168 || b===0 && (c===0 || c===2) || b===88 && c===99))
    || (a===198 && (b===18 || b===19 || b===51 && c===100))
    || (a===203 && b===0 && c===113)) return '';
  return ip;
}

export async function lookupAddress(input,request=fetch) {
  const ip=publicAddress(input);
  if (!ip) return {ok:false,error:'请输入单个公网 IPv4 地址，不能包含网址或端口。'};
  const sources=[
    ['RIPEstat','https://stat.ripe.net/data/network-info/data.json?resource='+ip,j=>({
      asn:j.data?.asns?.[0],prefix:j.data?.prefix
    })],
    ['IPinfo','https://ipinfo.io/'+ip+'/json',j=>j.ip===ip && ({
      asn:j.org?.split(' ')[0],org:j.org?.replace(/^AS\d+\s*/,''),country:j.country,city:j.city
    })],
    ['IPWho','https://ipwho.is/'+ip,j=>j.success && j.ip===ip && ({
      asn:j.connection?.asn,org:j.connection?.org,country:j.country_code,city:j.city,type:j.connection?.type
    })],
    ['ProxyCheck','https://proxycheck.io/v2/'+ip+'?vpn=1&asn=1',j=>{
      const r=j[ip];
      return r && {asn:r.asn,org:r.provider,country:r.isocode,city:r.city,type:r.type,proxy:r.proxy};
    }]
  ];
  const rows=await Promise.all(sources.map(async ([name,url,parse])=>{
    try {
      const r=await request(url,{signal:AbortSignal.timeout(5500),redirect:'error'});
      if (!r.ok) return {name};
      const x=parse(await r.json());
      if (!x || !/^(\d+|AS\d+)$/i.test(String(x.asn))) return {name};
      return {...x,name,asn:'AS'+String(x.asn).replace(/^AS/i,'')};
    } catch {return {name};}
  }));
  const valid=rows.filter(x=>x.asn);
  if (!valid.length) return {ok:false,error:'所有查询源均未返回有效归属，请稍后重试。'};
  const conflict=['country','asn'].some(k=>new Set(valid.map(x=>x[k]).filter(Boolean)).size>1);
  const has=re=>valid.some(x=>re.test(x.type||''));
  const verdict=conflict ? '归属信息有冲突，家宽未证实'
    :valid.some(x=>x.proxy==='yes') ? '有代理标记，家宽未证实'
    :has(/hosting|datacenter|data center/i) ? '机房倾向，家宽未证实'
    :has(/business|corporate/i) ? '商业网络倾向，家宽未证实'
    :has(/residential/i) ? '有住宅网络标记，实际接入方式待核实'
    :has(/^isp$/i) ? '运营商网络，家宽未证实' : '接入类型未知，家宽未证实';
  return {ok:true,ip,verdict,rows};
}
