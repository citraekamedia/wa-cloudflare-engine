// Read-only HTTP readiness: never call probe, send, start, stop, reset,
// backup/restore or webhook. No body content or secrets are printed.
import assert from 'node:assert/strict';
import {ENGINE_VERSION} from '../src/version.ts';
const AUTH_REVIEWED_VERSIONS=new Set(['0.9.8',ENGINE_VERSION]);
import {pathToFileURL} from 'node:url';
export function smokeOrigin(input){
 let u;try{u=new URL(input)}catch{throw Error('WA_ENGINE_URL tidak valid.')}
 if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||!(u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))throw Error('Gunakan origin HTTPS atau HTTP loopback lokal tanpa path, query, atau credential.');
 return u.origin;
}
export async function readOnlySmoke({base,token,expectedVersion,mode='full',fetcher=fetch,log=console.log}){
 const origin=smokeOrigin(base);
 if(!['full','public','auth'].includes(mode))throw Error('WA_ENGINE_SMOKE_MODE harus full, public atau auth.');
 if(mode!=='public'&&(typeof token!=='string'||token.length<32))throw Error('Set WA_ENGINE_TOKEN minimal 32 karakter.');
 if(expectedVersion!==undefined&&!/^\d+\.\d+\.\d+$/.test(expectedVersion))throw Error('Versi target tidak valid.');
 // Public/auth modes terminate at Worker-level routes; they never request
 // the SESSION Durable Object on reviewed 0.9.8 and candidate backends. Auth mode
 // checks that version before sending a token; older versions may forward
 // unknown authenticated paths to SESSION. Full retains v0.9.7 compatibility.
 const paths=mode==='public'?[['/health',false,200],['/__internal/watchdog',false,404]]:
  mode==='auth'?[['/health',false,200],['/__internal/watchdog',false,404],['/api/v1/auth/check',false,401],['/api/v1/auth/check',true,200]]:
  [['/health',false,200],['/status',false,401],['/__internal/watchdog',true,404],['/status',true,200]];
 for(const [path,auth,status] of paths){
  const r=await fetcher(origin+path,{method:'GET',redirect:'error',cache:'no-store',headers:auth?{Authorization:'Bearer '+token}:{}});
  assert.equal(r.status,status,path);
  assert.equal(r.headers.get('cache-control'),'no-store',path);
  if(path==='/health'||path==='/status'&&auth||path==='/api/v1/auth/check'&&auth){
   const data=await r.json();
   if(path==='/health'){assert.equal(data.ok,true);assert.match(data.version??'',/^\d+\.\d+\.\d+$/,'health version format');if(expectedVersion)assert.equal(data.version,expectedVersion,'health version');if(mode==='auth')assert.ok(AUTH_REVIEWED_VERSIONS.has(data.version),'auth-only requires reviewed backend');log('Worker version '+data.version)}
   else if(path==='/api/v1/auth/check'){assert.equal(data.authenticated,true,'auth check')}
   else{assert.equal(typeof data.status,'string');if(expectedVersion)assert.equal(data.backendVersion,expectedVersion,'backend version')}
  }else await r.body?.cancel();
  log(path+' '+status+' PASS');
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{await readOnlySmoke({base:process.env.WA_ENGINE_URL??'http://127.0.0.1:8787',token:process.env.WA_ENGINE_TOKEN,expectedVersion:process.env.WA_ENGINE_EXPECT_VERSION,mode:process.env.WA_ENGINE_SMOKE_MODE??'full'})}
 catch{console.error('Readiness smoke gagal. Periksa origin HTTPS, mode, token (jika diperlukan), versi target dan status respons. Tidak ada pesan atau perubahan sesi yang dikirim.');process.exitCode=1}
}
