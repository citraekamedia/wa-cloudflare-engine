// Offline version comparison and release review plan. No fetch, Git write,
// command execution, backup/restore, credential access, or deployment.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {validateDedicatedConfig} from './client-preflight.mjs';

function versionParts(version){
 if(typeof version!=='string'||!/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(version))throw Error('Versi harus major.minor.patch');
 return version.split('.').map(Number);
}
export function compareVersions(current,target){
 const a=versionParts(current),b=versionParts(target);
 for(let i=0;i<3;i++){if(b[i]>a[i])return 'upgrade';if(b[i]<a[i])return 'downgrade'}
 return 'same';
}
export function reviewUpdate({config,currentVersion,target}){
 validateDedicatedConfig(config);
 if(!target||typeof target!=='object'||Array.isArray(target)||Object.keys(target).sort().join(',')!=='channel,commit,version'||!['draft','release'].includes(target.channel)||typeof target.commit!=='string'||!/^[a-f0-9]{40}$/.test(target.commit)||/^0+$/.test(target.commit))throw Error('Manifest target harus berisi versi, commit SHA lengkap, dan channel draft/release.');
 const relation=compareVersions(currentVersion,target.version);
 return {worker:config.name,currentVersion,targetVersion:target.version,targetCommit:target.commit,channel:target.channel,relation,configFingerprint:createHash('sha256').update(JSON.stringify(config)).digest('hex'),canDeploy:false,reviewRequired:true,
  reason:target.channel==='draft'?'Target masih draft.':relation==='downgrade'?'Downgrade ditahan; kompatibilitas skema belum diverifikasi.':relation==='same'?'Versi sama; periksa SHA yang terpasang.':'Versi target lebih baru; metadata belum membuktikan persetujuan rilis.',
  checklist:['Verifikasi commit dan sumber manifest dengan maintainer; konfirmasi CI, Cloudflare dan gate rilis.','Konfirmasi akun, Worker, sesi, binding, migration, branding dan secret klien tetap sama.','Buat backup bisnis privat dan verifikasi checksum; catat commit serta Version ID aktif untuk rencana pemulihan.','Review perubahan skema; rollback kode bukan restore data atau reset sesi.','Minta persetujuan klien dan jalankan audit/monitoring 72 jam setelah update yang disetujui.']};
}
export function runUpdateCheck(manifest,root=new URL('../',import.meta.url),out=console.log){
 const config=JSON.parse(readFileSync(new URL('wrangler.jsonc',root),'utf8')),pkg=JSON.parse(readFileSync(new URL('package.json',root),'utf8'));
 const plan=reviewUpdate({config,currentVersion:pkg.version,target:manifest});out(JSON.stringify(plan,null,2));return plan;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--check')throw Error('Hanya --check <manifest.json> tersedia');
  const manifest=JSON.parse(readFileSync(args[1],'utf8'));runUpdateCheck(manifest);
 }catch{console.error('Pemeriksaan update gagal. Gunakan repo dedicated dan manifest lokal yang valid. Tidak ada deployment.');process.exitCode=1}
}
