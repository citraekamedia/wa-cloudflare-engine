// Update Center: review-only client-side workflow. No network, persistent storage or execution.
export const updateHtml = `<section id="page-update" class="workspace-page" hidden>
<section class="panel section-gap"><div class="section-head"><h2>Update Center</h2><span class="pill warn">Simulasi saja</span></div>
<p id="update-live" class="muted" role="status">Versi backend belum terverifikasi.</p>
<p>Impor hasil review lokal <code>npm run client:release</code> dan backup bisnis terenkripsi. Tidak ada pemeriksaan rilis lewat internet, deploy, restore atau reset sesi.</p>
<label for="update-plan-file">File review rilis JSON</label><input id="update-plan-file" type="file" accept=".json,application/json">
<label for="update-backup-file">File backup bisnis terenkripsi (maks. 12 MB)</label><input id="update-backup-file" type="file" accept=".json,application/json"><label for="update-backup-password">Frasa sandi backup</label><input id="update-backup-password" type="password" autocomplete="off" maxlength="128">
<button id="update-validate" type="button" class="primary">Periksa berkas lokal</button>
<p id="update-plan-status" class="muted" role="status"></p><p id="update-backup-status" class="muted" role="status"></p>
</section><section class="panel section-gap"><h2>Persetujuan simulasi</h2>
<p class="muted">Review JSON tidak memiliki signature sendiri. Verifikasi ulang manifest dan artefak dengan CLI terpercaya. Checksum backup bukan bukti kepemilikan, kelengkapan atau kemampuan restore.</p>
<label><input id="update-attest" type="checkbox"> Saya telah mencocokkan akun, Worker, commit aktif, sumber review dan backup milik klien ini.</label>
<label for="update-confirm">Ketik SIMULASI UPDATE atau SIMULASI ROLLBACK sesuai mode review</label><input id="update-confirm" autocomplete="off" maxlength="17">
<button id="update-simulate" type="button" class="primary" disabled>Simulasikan</button>
<p id="update-result" class="muted" role="status"></p></section>
<section class="panel"><h2>Riwayat simulasi</h2><p class="muted">Maksimal 20 hasil dalam sesi dashboard ini; hilang setelah keluar atau reload. Bukan riwayat deployment.</p><p id="update-history" class="update-history" role="status">Belum ada simulasi.</p></section></section>`;

export const updateJs = String.raw`
let updateVersion=null,updateVersionAt=0,updateRevision=0,updateBusy=false,updateReview=null,updateBackup=null,updateHistory=[];
const updateVersionParts=v=>typeof v==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(v)?v.split('.').map(Number):null;
function updateRelation(a,b){const x=updateVersionParts(a),y=updateVersionParts(b);if(!x||!y)throw Error('Versi review tidak valid.');for(let i=0;i<3;i++){if(y[i]>x[i])return 'upgrade';if(y[i]<x[i])return 'downgrade'}return 'same'}
const updateHex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s)&&!/^0+$/.test(s);
function inspectUpdatePlan(p){
 if(!p||typeof p!=='object'||Array.isArray(p)||!['check','rollback'].includes(p.mode)||!['stable','beta'].includes(p.channel)||!['stable','beta'].includes(p.targetChannel)||p.channel==='stable'&&p.targetChannel!=='stable'||typeof p.worker!=='string'||!/^wa-client-[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(p.worker))throw Error('Format review dedicated tidak valid.');
 if(p.canDeploy!==false||p.canRollback!==false||p.reviewRequired!==true||p.signatureVerified!==true||p.artifactsVerified!==true||p.compatibilityDeclared!==true||p.liveVersionVerified!==false||!Number.isSafeInteger(p.storageEpoch)||p.storageEpoch<1)throw Error('Review belum memenuhi kontrak CLI read-only.');
 for(const k of ['currentCommit','targetCommit'])if(!updateHex(p[k],40))throw Error('Commit review tidak valid.');
 for(const k of ['currentArtifactSha256','targetArtifactSha256','keyFingerprint','configFingerprint'])if(!updateHex(p[k],64))throw Error('Fingerprint review tidak valid.');
 const relation=updateRelation(p.currentVersion,p.targetVersion);
 if(relation!==p.relation||p.mode==='check'&&relation!=='upgrade'||p.mode==='rollback'&&relation!=='downgrade')throw Error('Arah versi tidak cocok atau tidak ada perubahan.');
 // Only retain validated display fields; never render commands or arbitrary text from the import.
 return {mode:p.mode,worker:p.worker,channel:p.channel,targetChannel:p.targetChannel,currentVersion:p.currentVersion,targetVersion:p.targetVersion,currentCommit:p.currentCommit,targetCommit:p.targetCommit};
}
async function inspectUpdateBackup(b,now=Date.now()){
 if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).sort().join(',')!=='checksum,createdAt,format,rows,version'||b.format!=='wa-sales-business'||b.version!==2||!updateHex(b.checksum,64)||!Number.isSafeInteger(b.createdAt)||b.createdAt<1||b.createdAt>now+300000||now-b.createdAt>86400000||!Array.isArray(b.rows)||b.rows.length>2000)throw Error('Backup harus JSON v2 dengan checksum, maksimal 2000 entri dan dibuat dalam 24 jam terakhir.');
 const seen=new Set();
 for(const row of b.rows){
  if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||row[0].length>450||row[1]===null||seen.has(row[0]))throw Error('Entri backup tidak valid.');
  const k=row[0];if(!(k.startsWith('msg:')||k==='outgoing:v1'||k.startsWith('ec:')&&!k.startsWith('ec:maintenance:')&&!['ec:ai-budget','ec:media-budget','ec:fu-quota','ec:fu-queue'].includes(k)&&!k.startsWith('ec:ai-consent:')&&!k.startsWith('ec:ai-memory:')))throw Error('Kunci backup tidak diizinkan.');
  seen.add(k);
 }
 const bytes=new TextEncoder().encode(JSON.stringify({format:b.format,version:b.version,createdAt:b.createdAt,rows:b.rows}));
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 if(hash!==b.checksum)throw Error('Checksum backup tidak cocok.');
 return {createdAt:b.createdAt,count:b.rows.length};
}
function updateFresh(){return updateVersion!==null&&Date.now()-updateVersionAt<=120000}
function updateEligible(){return active&&!updateBusy&&updateReview&&updateBackup&&updateFresh()&&updateReview.currentVersion===updateVersion&&Date.now()-updateBackup.createdAt<=86400000}
function updatePhrase(){return updateReview?.mode==='rollback'?'SIMULASI ROLLBACK':'SIMULASI UPDATE'}
function renderUpdateCenter(){
 $('update-live').textContent=updateFresh()?'Versi backend teramati: '+updateVersion+' · commit dan Version ID live belum diverifikasi.':'Versi backend belum terverifikasi. Gunakan Refresh status.';
 $('update-validate').disabled=updateBusy;
 $('update-simulate').disabled=!(updateEligible()&&$('update-attest').checked&&$('update-confirm').value===updatePhrase());
}
function updateObservedVersion(v){
 const next=updateVersionParts(v)?v:null;
 if(next!==updateVersion){$('update-attest').checked=false;$('update-confirm').value='';$('update-result').textContent='';}
 updateVersion=next;updateVersionAt=next?Date.now():0;renderUpdateCenter();
}
function invalidateUpdateFiles(){
 updateRevision++;updateBusy=false;updateReview=null;updateBackup=null;
 $('update-attest').checked=false;$('update-confirm').value='';$('update-backup-password').value='';$('update-plan-status').textContent='';$('update-backup-status').textContent='';$('update-result').textContent='';renderUpdateCenter();
}
function resetUpdateCenter(){
 updateVersion=null;updateVersionAt=0;updateHistory=[];$('update-plan-file').value='';$('update-backup-file').value='';$('update-history').textContent='Belum ada simulasi.';invalidateUpdateFiles();
}
async function validateUpdateFiles(){
 if(!active||updateBusy)return;
 const passphrase=$('update-backup-password').value;invalidateUpdateFiles();const rev=updateRevision,g=generation;updateBusy=true;renderUpdateCenter();
 const planFile=$('update-plan-file').files?.[0],backupFile=$('update-backup-file').files?.[0];
 const stillCurrent=()=>active&&generation===g&&updateRevision===rev;
 try{
  if(!planFile||!backupFile||planFile.size<1||planFile.size>32768||backupFile.size<1||backupFile.size>BACKUP_MAX_ENVELOPE)throw Error('Pilih review JSON maksimal 32 KB dan backup terenkripsi maksimal 12 MB.');
  const plan=inspectUpdatePlan(JSON.parse(await planFile.text()));if(!stillCurrent())return;
  const backup=await inspectUpdateBackup(await readEncryptedBackup(backupFile,passphrase));if(!stillCurrent())return;
  updateReview=plan;updateBackup=backup;
  $('update-plan-status').textContent=plan.worker+' · '+plan.targetChannel+' · '+plan.currentVersion+' → '+plan.targetVersion+' · target '+plan.targetCommit+' · struktur review diterima, signature tidak diverifikasi ulang di dashboard.';
  $('update-backup-status').textContent='Enkripsi dibuka dan checksum lokal cocok · '+backup.count+' entri · '+new Date(backup.createdAt).toLocaleString('id-ID')+' · bukan validasi restore.';
  $('update-result').textContent=updateFresh()&&plan.currentVersion===updateVersion?'Cocokkan identitas klien dan konfirmasi untuk simulasi.':'Versi backend belum diketahui atau berbeda dari review.';
 }catch{if(stillCurrent())$('update-result').textContent='Validasi gagal. Periksa format review, arah versi, checksum, ukuran dan usia backup. Tidak ada perubahan.';}
 finally{if(stillCurrent()){updateBusy=false;renderUpdateCenter()}}
}
function simulateUpdate(){
 if(!updateEligible()||!$('update-attest').checked||$('update-confirm').value!==updatePhrase()){renderUpdateCenter();return false}
 const p=updateReview;
 updateHistory.unshift(new Date().toISOString()+' · '+p.worker+' · '+(p.mode==='rollback'?'Rollback':'Update')+' '+p.currentVersion+' → '+p.targetVersion+' · '+p.targetCommit+' · SIMULASI');
 updateHistory=updateHistory.slice(0,20);$('update-history').textContent=updateHistory.join('\n');
 $('update-attest').checked=false;$('update-confirm').value='';
 $('update-result').textContent='Simulasi dicatat. Tidak ada kode, backup, data, session, deployment atau rollback yang dijalankan. Gate produksi tetap terkunci.';
 renderUpdateCenter();return true;
}
for(const id of ['update-plan-file','update-backup-file'])$(id).addEventListener('change',invalidateUpdateFiles);
$('update-validate').addEventListener('click',validateUpdateFiles);
$('update-attest').addEventListener('change',renderUpdateCenter);
$('update-confirm').addEventListener('input',renderUpdateCenter);
$('update-simulate').addEventListener('click',simulateUpdate);
`;
