// Offline, read-only release review. Never downloads, extracts, executes or deploys an artifact.
import {openSync,closeSync,fstatSync,readSync,constants} from 'node:fs';
import {createHash,createPublicKey,verify} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {validateDedicatedConfig} from './client-preflight.mjs';
import {compareVersions} from './client-update.mjs';

const PRODUCT='wa-cloudflare-engine';
const MAX_ARTIFACT=100*1024*1024;
const FIELDS=['schema','product','version','commit','channel','minFrom','maxFrom','storageEpoch','artifactBytes','artifactSha256'];
function version(v){compareVersions(v,v);return v}
function hex(v,n){return typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)&&!/^0+$/.test(v)}
function channel(v){if(v!=='stable'&&v!=='beta')throw Error('Channel harus stable atau beta.');return v}
function exactKeys(o,keys){return o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...keys].sort().join(',')}
export function canonicalManifest(m){
 if(!exactKeys(m,FIELDS)||m.schema!==1||m.product!==PRODUCT||!hex(m.commit,40)||!hex(m.artifactSha256,64)||
 !Number.isSafeInteger(m.artifactBytes)||m.artifactBytes<1||m.artifactBytes>MAX_ARTIFACT||
 !Number.isSafeInteger(m.storageEpoch)||m.storageEpoch<1)throw Error('Manifest rilis tidak valid.');
 version(m.version);version(m.minFrom);version(m.maxFrom);channel(m.channel);
 if(compareVersions(m.minFrom,m.maxFrom)==='downgrade'||compareVersions(m.maxFrom,m.version)==='downgrade')throw Error('Rentang kompatibilitas tidak valid.');
 // Fixed field order and domain separation. Signature covers every field.
 return Buffer.from(JSON.stringify(['wa-cloudflare-engine/release/v1',...FIELDS.map(k=>m[k])]),'utf8');
}
function readRegular(path,max,consume){
 const fd=openSync(path,constants.O_RDONLY|constants.O_NONBLOCK);
 try{
  const before=fstatSync(fd);
  if(!before.isFile()||before.size<1||before.size>max)throw Error('File lokal bukan file reguler atau ukurannya tidak valid.');
  const buf=Buffer.alloc(64*1024);let total=0;
  for(;;){
   const n=readSync(fd,buf,0,buf.length,null);if(!n)break;
   total+=n;if(total>max||total>before.size)throw Error('Ukuran file berubah.');
   consume(buf.subarray(0,n));
  }
  const after=fstatSync(fd);
  if(total!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)throw Error('File berubah saat diperiksa.');
  return total;
 }finally{closeSync(fd)}
}
function readText(path,max=16*1024){
 const chunks=[];readRegular(path,max,b=>chunks.push(Buffer.from(b)));return Buffer.concat(chunks).toString('utf8');
}
function artifactDigest(path){
 const hash=createHash('sha256');const bytes=readRegular(path,MAX_ARTIFACT,b=>hash.update(b));return {bytes,sha256:hash.digest('hex')};
}
function trustedKey(pem){
 // An independently distributed SPKI public key only; never accept a key embedded in a manifest.
 if(typeof pem!=='string'||!/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\r?\n?$/.test(pem))throw Error('Public key SPKI terpercaya diperlukan.');
 const key=createPublicKey(pem);if(key.asymmetricKeyType!=='ed25519')throw Error('Public key harus Ed25519.');
 return key;
}
export function verifyRelease(manifest,publicPem,artifactPath){
 if(!exactKeys(manifest,[...FIELDS,'signature']))throw Error('Field manifest bertanda tangan tidak valid.');
 const {signature,...payload}=manifest;
 const message=canonicalManifest(payload),key=trustedKey(publicPem);
 if(typeof signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(signature))throw Error('Format signature tidak valid.');
 const sig=Buffer.from(signature,'base64');
 if(sig.length!==64||sig.toString('base64')!==signature||!verify(null,message,key,sig))throw Error('Signature rilis gagal diverifikasi.');
 const actual=artifactDigest(artifactPath);
 if(actual.bytes!==payload.artifactBytes||actual.sha256!==payload.artifactSha256)throw Error('Integritas artefak tidak cocok.');
 return {...payload,keyFingerprint:createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex')};
}
function inRange(v,m){return compareVersions(m.minFrom,v)!=='downgrade'&&compareVersions(v,m.maxFrom)!=='downgrade'}
export function reviewRelease({config,currentVersion,selectedChannel,mode,current,target,publicPem,currentArtifact,targetArtifact}){
 validateDedicatedConfig(config);channel(selectedChannel);version(currentVersion);
 if(mode!=='check'&&mode!=='rollback')throw Error('Mode tidak didukung.');
 const from=verifyRelease(current,publicPem,currentArtifact),to=verifyRelease(target,publicPem,targetArtifact);
 if(from.version!==currentVersion)throw Error('Versi paket lokal berbeda dari manifest saat ini.');
 if(selectedChannel==='stable'&&to.channel!=='stable')throw Error('Channel Stable tidak menerima Beta.');
 if(from.storageEpoch!==to.storageEpoch)throw Error('Kontrak storage berbeda; perlu review migrasi manual.');
 const relation=compareVersions(from.version,to.version);
 if(mode==='check'){
  if(relation==='downgrade')throw Error('Downgrade ditolak dalam mode update.');
  if(relation==='same'&&(from.commit!==to.commit||from.artifactSha256!==to.artifactSha256))throw Error('Versi sama tetapi commit/artefak berbeda.');
  if(!inRange(from.version,to))throw Error('Versi saat ini di luar rentang kompatibilitas target.');
 }else{
  if(relation!=='downgrade'||!inRange(to.version,from))throw Error('Rollback kandidat tidak sesuai rentang upgrade asal.');
 }
 return {mode,worker:config.name,channel:selectedChannel,relation,currentVersion:from.version,currentCommit:from.commit,currentArtifactSha256:from.artifactSha256,targetVersion:to.version,targetCommit:to.commit,targetChannel:to.channel,targetArtifactSha256:to.artifactSha256,storageEpoch:to.storageEpoch,keyFingerprint:to.keyFingerprint,
  configFingerprint:createHash('sha256').update(JSON.stringify(config)).digest('hex'),
  signatureVerified:true,artifactsVerified:true,compatibilityDeclared:true,liveVersionVerified:false,canDeploy:false,canRollback:false,reviewRequired:true,
  checklist:['Cocokkan fingerprint kunci dengan sumber maintainer independen, dan verifikasi status CI, gate Cloudflare serta persetujuan rilis.','Cocokkan akun, Worker, Version ID, commit aktif dan fingerprint config; manifest lokal bukan bukti versi live.','Tinjau perubahan data/session dan kontrak storage; kesamaan epoch bukan bukti kompatibilitas migrasi aktual.','Simpan artefak dan manifest sebelumnya, catat Version ID serta verifikasi backup privat klien tanpa menyalin session master.','Rollback hanya kandidat kode yang sebelumnya aktif dan disetujui; jangan restore data/reset sesi secara otomatis.','Minta izin terpisah, verifikasi Free quota dan pantau 72 jam. Tidak ada apply atau deployment dalam alat ini.']};
}
export function runReleaseReview(args,root=new URL('../',import.meta.url),out=console.log){
 if(args.length!==7||!['--check','--rollback'].includes(args[0]))throw Error('Gunakan --check/--rollback <stable|beta> <public.pem> <current.json> <current-artifact> <target.json> <target-artifact>.');
 const [mode,selectedChannel,key,current,currentArtifact,target,targetArtifact]=args;
 const config=JSON.parse(readText(new URL('wrangler.jsonc',root),64*1024));
 const pkg=JSON.parse(readText(new URL('package.json',root),64*1024));
 const plan=reviewRelease({config,currentVersion:pkg.version,mode:mode.slice(2),selectedChannel,publicPem:readText(key),current:JSON.parse(readText(current)),target:JSON.parse(readText(target)),currentArtifact,targetArtifact});
 out(JSON.stringify(plan,null,2));return plan;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{runReleaseReview(process.argv.slice(2))}catch{console.error('Review rilis ditolak. Periksa channel, manifest, signature, artefak, versi, dan konfigurasi dedicated. Tidak ada deployment atau rollback.');process.exitCode=1}
}
