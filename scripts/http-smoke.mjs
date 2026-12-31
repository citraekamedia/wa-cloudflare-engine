// Read-only HTTP readiness: never call probe, send, start, stop, reset,
// backup/restore or webhook. No body content or secrets are printed.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
export function smokeOrigin(input){
 let u;try{u=new URL(input)}catch{throw Error('WA_ENGINE_URL tidak valid.')}
 if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||!(u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))throw Error('Gunakan origin HTTPS atau HTTP loopback lokal tanpa path, query, atau credential.');
 return u.origin;
}
export async function readOnlySmoke({base,token,expectedVersion,fetcher=fetch,log=console.log}){
 const origin=smokeOrigin(base);
 if(typeof token!=='string'||token.length<32)throw Error('Set WA_ENGINE_TOKEN minimal 32 karakter.');
 if(expectedVersion!==undefined&&!/^\d+\.\d+\.\d+$/.test(expectedVersion))throw Error('Versi target tidak valid.');
 const paths=[['/health',false,200],['/status',false,401],['/__internal/watchdog',true,404],['/status',true,200]];
 for(const [path,auth,status] of paths){
  const r=await fetcher(origin+path,{method:'GET',redirect:'error',cache:'no-store',headers:auth?{Authorization:'Bearer '+token}:{}});
  assert.equal(r.status,status,path);
  assert.equal(r.headers.get('cache-control'),'no-store',path);
  if(path==='/health'||path==='/status'&&auth){
   const data=await r.json();
   if(path==='/health'){assert.equal(data.ok,true);if(expectedVersion)assert.equal(data.version,expectedVersion,'health version')}
   else{assert.equal(typeof data.status,'string');if(expectedVersion)assert.equal(data.backendVersion,expectedVersion,'backend version')}
  }else await r.body?.cancel();
  log(path+' '+status+' PASS');
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{await readOnlySmoke({base:process.env.WA_ENGINE_URL??'http://127.0.0.1:8787',token:process.env.WA_ENGINE_TOKEN,expectedVersion:process.env.WA_ENGINE_EXPECT_VERSION})}
 catch{console.error('Readiness smoke gagal. Periksa origin HTTPS, token, versi target dan status respons. Tidak ada pesan atau perubahan sesi yang dikirim.');process.exitCode=1}
}
