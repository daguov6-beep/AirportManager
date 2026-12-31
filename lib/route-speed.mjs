import http from 'node:http';
import tls from 'node:tls';

// CONNECT explicitly through the local proxy. Never fall back to the OS default route.
export function sampleDownload(port, bytes) {
  if (![524288,3000000].includes(bytes)) throw new RangeError('Invalid sample size');
  return new Promise((resolve,reject) => {
    const host = 'speed.cloudflare.com';
    let socket, secure, done = false;
    const req = http.request({host:'127.0.0.1',port,method:'CONNECT',path:host+':443',headers:{Host:host+':443'},agent:false});
    const finish = (err, result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      secure?.destroy();
      socket?.destroy();
      req.destroy();
      if (err) reject(err); else resolve(result);
    };
    const timer = setTimeout(() => finish(new Error('测速超时')),10000);
    req.on('error',finish);
    req.on('connect',(response, stream) => {
      socket = stream;
      if (done || response.statusCode !== 200) { stream.destroy(); return finish(new Error('代理连接失败')); }
      secure = tls.connect({socket,servername:host,rejectUnauthorized:true});
      secure.on('error',finish);
      secure.on('secureConnect',() => {
        const start = performance.now();
        const download = http.request({
          host, path:'/__down?bytes='+bytes, headers:{Host:host,'Accept-Encoding':'identity',Connection:'close'},
          createConnection: () => secure,
        }, res => {
          if (res.statusCode !== 200) return finish(new Error('测速服务响应异常'));
          let count = 0;
          res.on('data',chunk => {
            count += chunk.length;
            if (count > bytes) finish(new Error('测速响应过大'));
          });
          res.on('error',finish);
          res.on('end',() => {
            if (count !== bytes) return finish(new Error('测速响应不完整'));
            finish(null, Number((count * 8 / Math.max(1,performance.now()-start) / 1000).toFixed(1)));
          });
        });
        download.on('error',finish);
        download.end();
      });
    });
    req.end();
  });
}
