// Smart CRM UI uses the existing authenticated dashboard session and CSS.
// No background polling of contacts, orders or history.
const stages=[['prospect','Prospek'],['interested','Tertarik'],['negotiation','Negosiasi'],['closing','Closing'],['customer','Pelanggan']];
const stageOptions=stages.map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('');
export const crmHtml=`<section id="page-crm" class="workspace-page" hidden>
<section class="panel"><div class="section-head"><div><h2>Smart CRM</h2><p>Kelola prospek, pelanggan, dan perjalanan penjualan.</p></div><button id="crm-refresh" type="button" class="ghost">Muat ulang</button></div>
<div class="crm-pipeline">${stages.map(([key,label])=>'<button type="button" class="crm-stage-card" id="crm-count-'+key+'"><span>'+label+'</span><strong id="crm-num-'+key+'">0</strong></button>').join('')}</div>
<small class="muted">Jumlah pada daftar pelanggan yang sudah dimuat (termasuk filter), bukan total database.</small>
<form id="crm-search-form" class="crm-grid"><label>Pencarian<input id="crm-search" maxlength="120" placeholder="Nama, nomor, tag"></label><label>Tahap<select id="crm-filter-stage"><option value="">Semua tahap</option>${stageOptions}</select></label><label>Tag<input id="crm-filter-tag" maxlength="32" placeholder="Contoh: VIP"></label><div class="crm-form-tail"><button type="submit">Cari</button><button type="button" id="crm-clear" class="ghost">Reset filter</button></div></form>
<div id="crm-feed" class="feed"></div><p id="crm-list-result" class="muted" role="status"></p><button type="button" class="ghost" id="crm-more" hidden>Muat pelanggan berikutnya</button>
<details class="crm-details"><summary>Tambah pelanggan manual</summary><form id="crm-add-form" class="crm-grid"><label>Nomor WhatsApp<input id="crm-add-phone" inputmode="tel" maxlength="16" required placeholder="6281234567890"></label><label>Nama<input id="crm-add-name" maxlength="120" placeholder="Nama pelanggan"></label><div class="crm-form-tail"><button type="submit">Tambah ke CRM</button></div></form><small class="muted">Menyimpan kontak tanpa mengirim pesan. Nomor tidak membuktikan akun WhatsApp aktif.</small></details></section>
<section class="panel" id="crm-detail" hidden><div class="section-head"><div><h2 id="crm-detail-heading">Profil pelanggan</h2><p id="crm-contact-id" class="muted"></p><p id="crm-contact-dates" class="muted"></p></div><div class="fu-actions"><button id="crm-followup" type="button" class="ghost">Follow-up</button><button id="crm-close" type="button" class="ghost">Tutup profil</button></div></div>
<form id="crm-profile-form"><div class="crm-grid"><label>Nama<input id="crm-name" maxlength="120"></label><label>Tahap pipeline<select id="crm-stage">${stageOptions}</select></label><label>Tag (pisahkan dengan koma)<input id="crm-tags" maxlength="395" placeholder="VIP, Lead IG"></label></div><label>Catatan internal<textarea id="crm-notes" rows="3" maxlength="600"></textarea></label><label class="check"><input type="checkbox" id="crm-lock"> Kunci tahap agar tidak dipindahkan otomatis</label><div class="crm-contact-actions"><button type="submit" id="crm-save">Simpan profil</button><button type="button" class="ghost" id="crm-reset-contact">Reset data kontak</button><button type="button" class="danger" id="crm-delete-contact">Hapus kontak</button></div><p class="muted">Reset mengosongkan nama, tag dan catatan serta mengembalikan pipeline ke Prospek. Hapus mengeluarkan kontak dari Smart CRM sampai pesan baru diterima atau kontak ditambahkan lagi. Riwayat, invoice, sesi WhatsApp dan pengaturan follow-up tetap utuh.</p><p id="crm-profile-result" class="muted" role="status"></p></form>
<div class="crm-columns"><section><h3>Riwayat interaksi</h3><label>Arah pesan<select id="crm-history-direction"><option value="in">Pesan masuk</option><option value="out">Balasan bot / admin / order</option></select></label><p class="muted">Riwayat keluar tersedia sejak perekaman diaktifkan. Media ditampilkan sebagai ringkasan, bukan salinan file.</p><button id="crm-history-load" class="ghost" type="button">Muat riwayat</button><div id="crm-history-feed" class="feed crm-history"></div><p id="crm-history-result" class="muted"></p><button id="crm-history-more" class="ghost" type="button" hidden>Muat berikutnya</button></section>
<section><h3>Riwayat transaksi</h3><p class="muted">Invoice dan pesanan dari data yang sudah tersimpan. Lanjutkan pemuatan jika halaman filter kosong.</p><button id="crm-orders-load" class="ghost" type="button">Muat transaksi</button><div id="crm-orders-feed" class="feed crm-history"></div><p id="crm-orders-result" class="muted"></p><button id="crm-orders-more" class="ghost" type="button" hidden>Muat berikutnya</button></section></div></section>
<section class="panel"><div class="section-head"><div><h2>Pengaturan CRM</h2><p>Atur perkenalan pelanggan dan otomasi pipeline.</p></div><button type="button" id="crm-settings-load" class="ghost">Muat pengaturan</button></div><form id="crm-settings-form">
<label class="check"><input type="checkbox" id="crm-ask-name"> Tanya nama satu kali saat pelanggan mengirim sapaan</label><label>Pertanyaan nama<input id="crm-name-prompt" required maxlength="240"></label>
<p class="muted">Pelanggan membalas NAMA Budi atau LEWATI. Gunakan {nama} di pesan sambutan AI Sales Assistant untuk sapaan personal.</p>
<label class="check"><input type="checkbox" id="crm-auto-stage"> Pindahkan tahap otomatis berdasarkan katalog, keranjang, order dan verifikasi</label>
<label class="check"><input type="checkbox" id="crm-save-outgoing"> Simpan riwayat balasan keluar (menambah database write)</label>
<p class="muted">Aktifkan perekaman keluar hanya jika diperlukan. Pesan masuk dan order menggunakan penyimpanan yang ada; tidak ada polling CRM tambahan.</p>
<button type="submit" id="crm-settings-save" disabled>Simpan pengaturan CRM</button><p id="crm-settings-result" class="muted" role="status"></p></form></section></section>`;
export const crmCss=`.crm-pipeline{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;margin:14px 0 6px}.crm-stage-card{display:flex;flex-direction:column;align-items:flex-start;gap:7px;background:#f1f8f3;color:#145b36;border:1px solid #d0e7d8;border-radius:12px;padding:12px;text-align:left}.crm-stage-card strong{font-size:24px}.crm-stage-card[aria-pressed=true]{background:#145b36;color:white}.crm-grid{display:grid;gap:12px;grid-template-columns:repeat(3,minmax(0,1fr));margin:14px 0;align-items:end}.crm-grid input,.crm-grid select{width:100%}.crm-form-tail{display:flex;flex-wrap:wrap;gap:8px}.crm-details{margin-top:18px;border-top:1px solid #dce7df;padding-top:12px}.crm-details summary{cursor:pointer;font-weight:650}.crm-columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin-top:18px}.crm-history{max-height:440px;overflow:auto;margin-top:10px}.crm-row-meta{display:block;margin:5px 0;overflow-wrap:anywhere}.crm-history p{white-space:pre-wrap;overflow-wrap:anywhere}.crm-customer{display:flex;align-items:center;justify-content:space-between;gap:12px}.crm-contact-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.crm-customer>div{min-width:0;overflow-wrap:anywhere}@media(max-width:760px){.crm-pipeline{grid-template-columns:repeat(2,minmax(0,1fr))}.crm-grid,.crm-columns{grid-template-columns:1fr}.crm-stage-card strong{font-size:20px}}`;
export const crmJs=String.raw`
const crmStages={prospect:'Prospek',interested:'Tertarik',negotiation:'Negosiasi',closing:'Closing',customer:'Pelanggan'};
const crmBase='/api/v1/crm/';
let crmRows=[],crmCursor=null,crmQuery='',crmSelected=null,crmHistoryCursor=null,crmOrdersCursor=null,crmHistoryRows=[],crmOrderRows=[];
const crmAlive=g=>active&&g===generation;
const crmPath=(kind,id)=>crmBase+kind+'/'+encodeURIComponent(id);
const crmDate=n=>n?new Date(n).toLocaleString('id-ID'):'Belum tercatat';
const crmLine=(tag,text,cls)=>{const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el};
const crmButton=(text,fn)=>{const b=crmLine('button',text,'ghost');b.type='button';b.addEventListener('click',()=>action(fn));return b};
function resetCrm(){crmRows=[];crmCursor=null;crmQuery='';crmSelected=null;crmHistoryRows=[];crmOrderRows=[];crmHistoryCursor=null;crmOrdersCursor=null;$('crm-feed').replaceChildren?.();$('crm-detail').hidden=true;$('crm-settings-save').disabled=true;for(const id of ['crm-settings-form','crm-profile-form','crm-add-form','crm-search-form'])$(id).reset?.();for(const id of ['crm-history-feed','crm-orders-feed'])$(id).replaceChildren?.();for(const id of ['crm-list-result','crm-settings-result','crm-profile-result','crm-history-result','crm-orders-result','crm-contact-id','crm-contact-dates','crm-detail-heading'])$(id).textContent='';for(const key of Object.keys(crmStages))$('crm-num-'+key).textContent='0';for(const id of ['crm-more','crm-history-more','crm-orders-more'])$(id).hidden=true}
function crmRenderRows(){
 const feed=$('crm-feed');feed.replaceChildren();
 if(!crmRows.length)empty(feed,crmCursor?'Tidak ada hasil pada halaman yang dimuat. Coba muat berikutnya.':'Tidak ada pelanggan sesuai pencarian.');
 for(const c of crmRows){const a=document.createElement('article'),left=document.createElement('div');a.className='crm-customer';
  left.append(crmLine('strong',c.name||'Nama belum diisi'),crmLine('small',c.phone?'+'+c.phone:'LID: '+c.id.slice(4),'crm-row-meta muted'),crmLine('small',(crmStages[c.crm.stage]||'Prospek')+(c.crm.stageLocked?' · Dikunci':'')+(c.crm.tags.length?' · '+c.crm.tags.join(', '):''),'crm-row-meta'));
  const buttons=document.createElement('div');buttons.className='crm-contact-actions';const remove=crmButton('Hapus',()=>crmDeleteContact(c.id,c.name||c.phone||c.id));remove.className='danger small';buttons.append(crmButton('Buka profil',()=>crmOpen(c.id)),remove);a.append(left,buttons);feed.append(a);
 }
 for(const key of Object.keys(crmStages)){$('crm-num-'+key).textContent=String(crmRows.filter(c=>c.crm.stage===key).length);$('crm-count-'+key).setAttribute?.('aria-pressed',String($('crm-filter-stage').value===key))}
 $('crm-more').hidden=!crmCursor;$('crm-list-result').textContent=crmRows.length+' pelanggan dimuat'+(crmCursor?' · masih ada halaman berikutnya':'');
}
async function loadCrmRows(more=false){
 if(more&&!crmCursor)return;const g=generation;
 if(!more)crmQuery='?limit=30&q='+encodeURIComponent($('crm-search').value.trim())+'&stage='+encodeURIComponent($('crm-filter-stage').value)+'&tag='+encodeURIComponent($('crm-filter-tag').value.trim());
 const page=await data(crmBase+'customers'+crmQuery+(more?'&cursor='+encodeURIComponent(crmCursor):''));
 if(!crmAlive(g))return;crmRows=[...new Map([...(more?crmRows:[]),...(page.items||[])].map(c=>[c.id,c])).values()];crmCursor=page.nextCursor||null;crmRenderRows();
}
function crmFillProfile(c){
 crmSelected=c.id;$('crm-detail').hidden=false;$('crm-detail-heading').textContent=c.name||'Profil pelanggan';$('crm-contact-id').textContent=c.phone?'+'+c.phone:'LID: '+c.id.slice(4);$('crm-contact-dates').textContent='Pertama tercatat: '+crmDate(c.firstSeenAt)+' · Aktivitas tersimpan: '+crmDate(c.updatedAt);
 $('crm-name').value=c.name||'';$('crm-stage').value=c.crm.stage;$('crm-tags').value=c.crm.tags.join(', ');$('crm-notes').value=c.crm.notes;$('crm-lock').checked=!!c.crm.stageLocked;$('crm-profile-result').textContent='';
}
function crmClearHistory(){crmHistoryRows=[];crmOrderRows=[];crmHistoryCursor=null;crmOrdersCursor=null;$('crm-history-direction').value='in';for(const kind of ['history','orders']){$('crm-'+kind+'-feed').replaceChildren();$('crm-'+kind+'-result').textContent='Klik Muat untuk membaca data.';$('crm-'+kind+'-more').hidden=true}}
async function crmOpen(id){const g=generation,c=await data(crmPath('customers',id));if(!crmAlive(g))return;crmFillProfile(c);crmClearHistory();$('crm-detail').scrollIntoView?.({block:'start'})}
async function crmBackend(g){const v=await data('/status');if(!crmAlive(g))return false;if(v.backendVersion!=='0.9.5')throw Error('Tunggu backend v0.9.5 sebelum menyimpan CRM.');return true}
async function crmSaveProfile(){if(!crmSelected)return;const g=generation,id=crmSelected,v={name:$('crm-name').value.trim(),stage:$('crm-stage').value,tags:$('crm-tags').value.split(',').map(t=>t.trim()).filter(Boolean),notes:$('crm-notes').value.trim(),stageLocked:$('crm-lock').checked};if(!await crmBackend(g))return;
 const saved=await data(crmPath('customers',id),'PUT',v);if(!crmAlive(g))return;const read=await data(crmPath('customers',id));if(!crmAlive(g)||crmSelected!==id)return;
 if(read.name!==saved.name||JSON.stringify(read.crm)!==JSON.stringify(saved.crm))throw Error('Profil berubah saat disimpan. Muat ulang profil dan periksa.');crmFillProfile(read);await loadCrmRows();if(crmAlive(g)){$('crm-profile-result').textContent='Profil tersimpan dan terverifikasi.';notice('Profil CRM tersimpan.')}
}
async function crmResetContact(){
 if(!crmSelected)return;const id=crmSelected,g=generation;
 if(!confirm('Reset data kontak ini? Nama, tag, catatan, tahap pipeline dan status perkenalan akan dikosongkan. Nomor, riwayat, invoice dan follow-up tetap tersimpan.'))return;
 if(!await crmBackend(g))return;const row=await data(crmPath('reset-contact',id),'POST',{confirm:'RESET_CRM_CONTACT'});if(!crmAlive(g)||crmSelected!==id)return;
 if(row.id!==id||row.name||row.crm?.stage!=='prospect'||row.crm?.tags?.length||row.crm?.notes||row.crm?.stageLocked||row.crm?.nameState)throw Error('Reset profil belum terverifikasi.');
 crmFillProfile(row);await loadCrmRows();if(crmAlive(g)){$('crm-profile-result').textContent='Data kontak direset ke Prospek.';notice('Data kontak berhasil direset.')}
}
async function crmDeleteContact(id,label){
 if(!id||!confirm('Hapus '+label+' dari Smart CRM? Nama, tag dan catatan dihapus dari profil. Riwayat, invoice, identitas pengiriman dan follow-up tetap ada. Kontak akan tampil kembali jika mengirim pesan baru atau ditambahkan manual.'))return;
 const g=generation;if(!await crmBackend(g))return;const result=await data(crmPath('customers',id),'DELETE',{confirm:'DELETE_CRM_CONTACT'});if(!crmAlive(g))return;
 if(result.id!==id||result.removedFromCrm!==true)throw Error('Hapus kontak belum terverifikasi.');
 if(crmSelected===id){crmSelected=null;$('crm-detail').hidden=true;$('crm-name').value='';$('crm-tags').value='';$('crm-notes').value='';crmClearHistory()}
 crmRows=crmRows.filter(c=>c.id!==id);crmRenderRows();await loadCrmRows();if(crmAlive(g))notice('Kontak dihapus dari Smart CRM.')
}
async function crmLoadSettings(){const g=generation,v=await data(crmBase+'settings');if(!crmAlive(g))return;$('crm-ask-name').checked=v.askName;$('crm-auto-stage').checked=v.autoStage;$('crm-save-outgoing').checked=v.saveOutgoing;$('crm-name-prompt').value=v.namePrompt;$('crm-settings-save').disabled=false;$('crm-settings-result').textContent='Pengaturan dimuat.'}
async function crmSaveSettings(){const g=generation,v={askName:$('crm-ask-name').checked,autoStage:$('crm-auto-stage').checked,saveOutgoing:$('crm-save-outgoing').checked,namePrompt:$('crm-name-prompt').value.trim()};if(!await crmBackend(g))return;await data(crmBase+'settings','PUT',v);if(!crmAlive(g))return;const read=await data(crmBase+'settings');if(!crmAlive(g))return;if(Object.keys(v).some(k=>v[k]!==read[k]))throw Error('Pengaturan CRM belum terverifikasi.');$('crm-settings-result').textContent='Pengaturan tersimpan dan terverifikasi.';notice('Pengaturan CRM tersimpan.')}
async function loadCrm(){const g=generation;await crmLoadSettings();if(crmAlive(g))await loadCrmRows()}
async function crmAdd(){const g=generation,v={phone:$('crm-add-phone').value.trim(),name:$('crm-add-name').value.trim()};if(!await crmBackend(g))return;const c=await data(crmBase+'customers','POST',v);if(!crmAlive(g))return;$('crm-add-form').reset();await loadCrmRows();if(crmAlive(g))await crmOpen(c.id);if(crmAlive(g))notice('Pelanggan ditambahkan tanpa mengirim pesan.')}
async function crmLoadHistory(more=false){
 if(!crmSelected||(more&&!crmHistoryCursor))return;const g=generation,id=crmSelected,dir=$('crm-history-direction').value;
 const page=await data(crmPath('history',id)+'?limit=30&direction='+encodeURIComponent(dir)+(more?'&cursor='+encodeURIComponent(crmHistoryCursor):''));
 if(!crmAlive(g)||crmSelected!==id||$('crm-history-direction').value!==dir)return;
 crmHistoryRows=[...new Map([...(more?crmHistoryRows:[]),...(page.items||[])].map(r=>[r.id,r])).values()].sort((a,b)=>b.at-a.at);crmHistoryCursor=page.nextCursor||null;
 const feed=$('crm-history-feed');feed.replaceChildren();if(!crmHistoryRows.length)empty(feed,crmHistoryCursor?'Belum ada pesan yang cocok pada halaman ini.':'Belum ada riwayat pada arah ini.');
 for(const m of crmHistoryRows){const a=document.createElement('article');a.append(crmLine('strong',m.direction==='in'?'Pelanggan':({bot:'Chatbot',admin:'Admin',order:'Notifikasi order',followup:'Follow-up'}[m.actor]||'Keluar')),crmLine('p',m.text||''),crmLine('small',crmDate(m.at)+(m.state?' · '+(m.state==='submitted'?'Diserahkan ke WhatsApp, belum bukti diterima':'Pengiriman belum pasti'):'')+(m.format==='media'?' · Ringkasan media':''),'muted'));feed.append(a)}
 $('crm-history-more').hidden=!crmHistoryCursor;$('crm-history-result').textContent=crmHistoryRows.length+' pesan dimuat';
}
async function crmLoadOrders(more=false){
 if(!crmSelected||(more&&!crmOrdersCursor))return;const g=generation,id=crmSelected,page=await data(crmPath('orders',id)+'?limit=30'+(more?'&cursor='+encodeURIComponent(crmOrdersCursor):''));
 if(!crmAlive(g)||crmSelected!==id)return;crmOrderRows=[...new Map([...(more?crmOrderRows:[]),...(page.items||[])].map(r=>[r.id,r])).values()].sort((a,b)=>b.createdAt-a.createdAt);crmOrdersCursor=page.nextCursor||null;
 const feed=$('crm-orders-feed');feed.replaceChildren();if(!crmOrderRows.length)empty(feed,crmOrdersCursor?'Belum ada transaksi pada halaman ini. Muat berikutnya.':'Belum ada transaksi.');
 for(const o of crmOrderRows){const a=document.createElement('article');a.append(crmLine('strong',o.code||o.id),crmLine('p',(o.items||[]).map(i=>i.name+' × '+i.quantity).join('\n')),crmLine('p','Rp'+Number(o.total||0).toLocaleString('id-ID')+' · '+({pending:'Menunggu verifikasi',confirmed:'Pembayaran terverifikasi',processing:'Diproses',fulfilled:'Selesai',cancelled:'Dibatalkan'}[o.status]||o.status)),crmLine('small',crmDate(o.createdAt),'muted'));feed.append(a)}
 $('crm-orders-more').hidden=!crmOrdersCursor;$('crm-orders-result').textContent=crmOrderRows.length+' transaksi dimuat';
}
for(const key of Object.keys(crmStages))$('crm-count-'+key).addEventListener('click',()=>action(async()=>{$('crm-filter-stage').value=($('crm-filter-stage').value===key?'':key);await loadCrmRows()}));
$('crm-search-form').addEventListener('submit',e=>{e.preventDefault();return action(()=>loadCrmRows())});
$('crm-clear').addEventListener('click',()=>action(async()=>{$('crm-search').value='';$('crm-filter-stage').value='';$('crm-filter-tag').value='';await loadCrmRows()}));
$('crm-refresh').addEventListener('click',()=>action(()=>loadCrmRows()));
$('crm-more').addEventListener('click',()=>action(()=>loadCrmRows(true)));
$('crm-add-form').addEventListener('submit',e=>{e.preventDefault();return action(crmAdd)});
$('crm-close').addEventListener('click',()=>{crmSelected=null;$('crm-detail').hidden=true;crmClearHistory()});
$('crm-profile-form').addEventListener('submit',e=>{e.preventDefault();return action(crmSaveProfile)});
$('crm-reset-contact').addEventListener('click',()=>action(crmResetContact));
$('crm-delete-contact').addEventListener('click',()=>action(()=>crmDeleteContact(crmSelected,$('crm-contact-id').textContent)));
$('crm-settings-load').addEventListener('click',()=>action(crmLoadSettings));
$('crm-settings-form').addEventListener('submit',e=>{e.preventDefault();return action(crmSaveSettings)});
$('crm-history-direction').addEventListener('change',()=>{crmHistoryRows=[];crmHistoryCursor=null;$('crm-history-feed').replaceChildren();$('crm-history-more').hidden=true;$('crm-history-result').textContent='Klik Muat riwayat.'});
$('crm-history-load').addEventListener('click',()=>action(()=>crmLoadHistory()));
$('crm-history-more').addEventListener('click',()=>action(()=>crmLoadHistory(true)));
$('crm-orders-load').addEventListener('click',()=>action(()=>crmLoadOrders()));
$('crm-orders-more').addEventListener('click',()=>action(()=>crmLoadOrders(true)));
`;
