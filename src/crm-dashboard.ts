import {ENGINE_VERSION} from './version.ts';
// Smart CRM UI uses the existing authenticated dashboard session and CSS.
// No background polling of contacts, orders or history.
const stages=[['prospect','Prospek'],['interested','Tertarik'],['negotiation','Negosiasi'],['closing','Closing'],['customer','Pelanggan']];
const stageOptions=stages.map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('');
export const crmHtml=`<section id="page-crm" class="workspace-page" hidden>
<div class="crm-pipeline" aria-label="Filter pipeline">${stages.map(([key,label])=>'<button type="button" class="crm-stage-card" id="crm-count-'+key+'"><span>'+label+'</span><strong id="crm-num-'+key+'">0</strong></button>').join('')} </div>
<p class="crm-caption muted">Jumlah berdasarkan kontak yang dimuat dan filter aktif, bukan total database.</p>
<div class="crm-workspace">
<section class="panel crm-directory">
<div class="section-head crm-directory-head"><h2>Kontak</h2><div class="crm-toolbar"><button id="crm-refresh" type="button" class="ghost small">Muat ulang</button><button id="crm-export" type="button" class="ghost small">Export CSV</button><button id="crm-import-toggle" type="button" class="ghost small">Import CSV</button><button id="crm-add-toggle" type="button" class="primary small" aria-controls="crm-add-box" aria-expanded="false">+ Tambah kontak</button></div></div>
<div id="crm-add-box" class="crm-add-box" hidden><form id="crm-add-form" class="crm-grid"><label>Nomor WhatsApp<input id="crm-add-phone" inputmode="tel" maxlength="16" required placeholder="6281234567890"></label><label>Nama<input id="crm-add-name" maxlength="120" placeholder="Nama pelanggan"></label><label>Tahap pipeline<select id="crm-add-stage">${stageOptions}</select></label><label>Tag (pisahkan dengan koma)<input id="crm-add-tags" maxlength="395" placeholder="VIP, Lead IG"></label><div class="crm-form-tail"><button type="submit" class="primary small">Simpan kontak</button><button type="button" id="crm-add-cancel" class="ghost small">Batal</button></div></form><small class="muted">Kontak disimpan tanpa mengirim pesan.</small></div>
<div id="crm-import-box" class="crm-add-box" hidden><h3>Import kontak CSV</h3><p class="muted">Kolom: phone,name,stage,tags. Gunakan nomor internasional atau 08. Tag dipisahkan koma dalam tanda kutip. Maksimal 200 kontak per file. Nomor yang sudah ada dilewati.</p><a href="data:text/csv;charset=utf-8,phone%2Cname%2Cstage%2Ctags%0A6281234567890%2CContoh%2Cprospect%2C%22Digital%2CVIP%22%0A" download="template-kontak.csv">Unduh template CSV</a><form id="crm-import-form"><label>File CSV<input id="crm-import-file" type="file" accept=".csv,text/csv" required></label><div class="crm-form-tail"><button type="submit" class="primary small">Import kontak</button><button id="crm-import-cancel" type="button" class="ghost small">Tutup</button></div></form><p id="crm-import-result" role="status" class="muted"></p><div id="crm-import-errors" class="feed"></div></div><form id="crm-search-form" class="crm-filter"><label>Pencarian<input id="crm-search" maxlength="120" placeholder="Nama, nomor, tag"></label><label>Tahap<select id="crm-filter-stage"><option value="">Semua tahap</option>${stageOptions}</select></label><label>Tag<input id="crm-filter-tag" maxlength="32" placeholder="Semua tag"></label><div class="crm-form-tail"><button type="submit" class="primary small">Cari</button><button type="button" id="crm-clear" class="ghost small">Reset filter</button></div></form>
<div class="crm-table-wrap"><table class="crm-table"><thead><tr><th scope="col">Kontak</th><th scope="col">Tahap</th><th scope="col">Tag</th><th scope="col">Aktivitas</th><th scope="col">Aksi</th></tr></thead><tbody id="crm-feed"></tbody></table></div>
<div class="crm-list-footer"><p id="crm-list-result" class="muted" role="status"></p><button type="button" class="ghost small" id="crm-more" hidden>Muat berikutnya</button></div></section>
<section class="panel crm-profile" id="crm-detail" hidden><div class="crm-profile-head"><div class="crm-avatar" id="crm-profile-avatar" aria-hidden="true">WA</div><div class="crm-profile-identity"><h2 id="crm-detail-heading">Profil pelanggan</h2><p id="crm-contact-id" class="muted"></p></div><button id="crm-close" type="button" class="ghost small" aria-label="Tutup profil">Tutup</button></div>
<p id="crm-contact-dates" class="muted crm-profile-dates"></p><div class="crm-profile-shortcuts"><button id="crm-followup" type="button" class="ghost small">Follow-up</button></div>
<nav class="crm-tabs" aria-label="Detail kontak"><button type="button" id="crm-tab-profile" class="crm-tab" aria-pressed="true">Profil</button><button type="button" id="crm-tab-history" class="crm-tab" aria-pressed="false">Interaksi</button><button type="button" id="crm-tab-orders" class="crm-tab" aria-pressed="false">Transaksi</button></nav>
<div id="crm-pane-profile"><form id="crm-profile-form"><div class="crm-profile-grid"><label>Nama<input id="crm-name" maxlength="120"></label><label>Tahap pipeline<select id="crm-stage">${stageOptions}</select></label></div><label>Tag (pisahkan dengan koma)<input id="crm-tags" maxlength="395" placeholder="VIP, Lead IG"></label><label>Catatan internal<textarea id="crm-notes" rows="3" maxlength="600"></textarea></label><label class="check"><input type="checkbox" id="crm-lock"> Kunci tahap pipeline</label><button class="primary" type="submit" id="crm-save">Simpan profil</button><p id="crm-profile-result" class="muted" role="status"></p></form>
<details class="crm-danger-zone" id="crm-danger-zone"><summary>Kelola data kontak</summary><p class="muted">Reset mengosongkan profil dan mengembalikan tahap ke Prospek. Hapus mengeluarkan kontak dari CRM sampai pesan baru masuk atau ditambahkan lagi. Riwayat, invoice dan follow-up tetap tersimpan.</p><div class="crm-contact-actions"><button type="button" class="ghost small" id="crm-reset-contact">Reset data kontak</button><button type="button" class="danger small" id="crm-delete-contact">Hapus kontak</button></div></details></div>
<section id="crm-pane-history" hidden><label>Arah pesan<select id="crm-history-direction"><option value="in">Pesan masuk</option><option value="out">Balasan bot / admin / order</option></select></label><p class="muted">Riwayat keluar tersedia jika perekaman diaktifkan. Media berupa ringkasan.</p><button id="crm-history-load" class="ghost small" type="button">Muat riwayat</button><div id="crm-history-feed" class="feed crm-history"></div><p id="crm-history-result" class="muted"></p><button id="crm-history-more" class="ghost small" type="button" hidden>Muat berikutnya</button></section>
<section id="crm-pane-orders" hidden><button id="crm-orders-load" class="ghost small" type="button">Muat transaksi</button><div id="crm-orders-feed" class="feed crm-history"></div><p id="crm-orders-result" class="muted"></p><button id="crm-orders-more" class="ghost small" type="button" hidden>Muat berikutnya</button></section></section>
</div>
<details class="panel crm-settings" id="crm-settings-box"><summary>Pengaturan CRM</summary><div class="crm-settings-inner"><div class="section-head"><p class="muted">Perkenalan pelanggan dan otomasi pipeline.</p><button type="button" id="crm-settings-load" class="ghost small">Muat pengaturan</button></div><form id="crm-settings-form">
<label class="check"><input type="checkbox" id="crm-ask-name"> Tanya nama pada sapaan awal sampai pelanggan menjawab atau memilih LEWATI</label><label>Pertanyaan nama<input id="crm-name-prompt" required maxlength="240"></label>
<p class="muted">Pelanggan dapat membalas Budi, NAMA Budi, atau LEWATI. Gunakan {nama} di pesan sambutan AI Sales Assistant untuk sapaan personal.</p>
<label class="check"><input type="checkbox" id="crm-auto-stage"> Pindahkan tahap otomatis berdasarkan katalog, keranjang, order dan verifikasi</label>
<label class="check"><input type="checkbox" id="crm-save-outgoing"> Simpan riwayat balasan keluar (menambah database write)</label>
<button type="submit" class="primary" id="crm-settings-save" disabled>Simpan pengaturan CRM</button><p id="crm-settings-result" class="muted" role="status"></p></form></div></details></section>`;
export const crmCss=`
#page-crm .crm-pipeline{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin:0 0 6px}
#page-crm .crm-stage-card{display:flex;flex-direction:column;align-items:flex-start;gap:6px;background:#fff;color:#215440;border:1px solid #d9e5dc;border-top:3px solid var(--stage-color,#7c9b89);border-radius:10px;padding:12px 14px;text-align:left;min-width:0}
#page-crm .crm-stage-card:nth-child(2){--stage-color:#4387ba}#page-crm .crm-stage-card:nth-child(3){--stage-color:#b68b34}#page-crm .crm-stage-card:nth-child(4){--stage-color:#8b70b5}#page-crm .crm-stage-card:nth-child(5){--stage-color:#228756}
#page-crm .crm-stage-card strong{font-size:26px;line-height:1.1;color:#17382a}#page-crm .crm-stage-card span{font-size:12px;font-weight:650}
#page-crm .crm-stage-card[aria-pressed=true]{background:#e4f4ea;border-color:#178450;box-shadow:0 0 0 1px #178450}
.crm-caption{font-size:11px;margin:0 0 15px}
.crm-workspace{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:16px}
@media(min-width:1320px){.crm-workspace:has(#crm-detail:not([hidden])){grid-template-columns:minmax(0,1.35fr) minmax(360px,1fr)}}
#page-crm .panel{padding:16px;min-width:0}
.crm-directory-head{margin-bottom:14px}.crm-toolbar,.crm-form-tail,.crm-contact-actions,.crm-profile-shortcuts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.crm-add-box{background:#f4f9f5;border:1px solid #dce7df;padding:12px;border-radius:10px;margin-bottom:14px}
.crm-grid,.crm-filter{display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr));align-items:end;margin:0 0 12px}
.crm-filter{grid-template-columns:minmax(120px,1.5fr) minmax(100px,1fr) minmax(90px,1fr);padding-bottom:12px;border-bottom:1px solid #e7ede9}
.crm-filter .crm-form-tail{grid-column:1/-1}.crm-grid label,.crm-filter label,.crm-profile label{margin:0}.crm-grid input,.crm-filter input,.crm-filter select{width:100%;min-width:0}
.crm-table-wrap{overflow:auto;max-height:clamp(240px,52vh,620px);scrollbar-width:thin}.crm-table{width:100%;border-collapse:collapse;font-size:13px;text-align:left}.crm-table th{position:sticky;top:0;z-index:1;background:#f5f8f6;color:#526b5c;font-size:11px;font-weight:650;padding:10px 8px;white-space:nowrap}.crm-table td{padding:12px 8px;vertical-align:middle;border-bottom:1px solid #e5ede7;overflow-wrap:anywhere}.crm-table tbody tr[data-selected=true]{background:#eaf6ee}.crm-table tbody tr:hover{background:#f5faf6}.crm-table th:last-child,.crm-table td:last-child{text-align:right}
.crm-person{display:flex;align-items:center;gap:9px;min-width:130px}.crm-avatar{display:grid;place-items:center;flex:0 0 36px;width:36px;height:36px;border-radius:50%;background:#dcefe4;color:#17643e;font-size:13px;font-weight:750}.crm-person-info{min-width:0;display:grid;gap:3px}.crm-person-info button{padding:0;border:0;background:none;color:#1a4432;font-weight:700;text-align:left;white-space:normal;overflow-wrap:anywhere;line-height:1.25}.crm-person-info small{font-size:11px}.crm-stage-pill{display:inline-block;border-radius:999px;padding:4px 8px;background:#edf4ef;color:#385846;font-size:11px;font-weight:650;white-space:nowrap}.crm-stage-pill[data-stage=interested]{background:#e8f1fa;color:#225b8c}.crm-stage-pill[data-stage=negotiation]{background:#fff4db;color:#815d14}.crm-stage-pill[data-stage=closing]{background:#f1eafa;color:#674c8a}.crm-stage-pill[data-stage=customer]{background:#def4e5;color:#17643e}.crm-tag{display:inline-block;border-radius:5px;background:#f0f3f1;color:#536a5b;padding:3px 6px;margin:2px;font-size:11px;overflow-wrap:anywhere}.crm-table-actions{display:flex;gap:5px;justify-content:flex-end;white-space:nowrap}.crm-table-actions button{padding:6px 8px;font-size:11px}.crm-list-footer{display:flex;justify-content:space-between;gap:8px;align-items:center;padding-top:8px}.crm-list-footer p{margin:0;font-size:12px}.crm-table-empty{text-align:center!important;color:#6b8174;padding:28px 10px!important}
.crm-profile-head{display:flex;gap:10px;align-items:center}.crm-profile-head .crm-avatar{flex-basis:46px;width:46px;height:46px;font-size:17px}.crm-profile-identity{flex:1;min-width:0;overflow-wrap:anywhere}.crm-profile-identity h2{margin:0;font-size:17px}.crm-profile-identity p{margin:3px 0 0}.crm-profile-dates{font-size:11px;margin:10px 0;overflow-wrap:anywhere}.crm-tabs{display:flex;gap:5px;border-bottom:1px solid #dce7df;margin:14px 0}.crm-tab{flex:1;border:0;background:none;color:#576f61;border-radius:6px 6px 0 0;padding:10px 7px;border-bottom:2px solid transparent;font-size:12px}.crm-tab[aria-pressed=true]{color:#17643e;background:#edf8f0;border-bottom-color:#178450;font-weight:700}.crm-profile-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.crm-profile form>label,.crm-profile form>.crm-profile-grid{margin-bottom:12px}.crm-profile input,.crm-profile select,.crm-profile textarea{min-width:0;width:100%}.crm-profile input[type=checkbox],.crm-settings input[type=checkbox]{width:auto;flex:0 0 auto}.crm-profile label.check,.crm-settings label.check{display:flex;align-items:center;justify-content:flex-start;gap:8px;text-align:left}.crm-danger-zone{border-top:1px solid #e6ebe7;padding-top:12px;margin-top:14px}.crm-danger-zone summary,.crm-settings summary{cursor:pointer;font-weight:650}.crm-danger-zone p{font-size:12px}.crm-history{max-height:350px;overflow:auto;margin-top:10px}.crm-history p{white-space:pre-wrap;overflow-wrap:anywhere}
.crm-settings{margin-top:16px}.crm-settings-inner{margin-top:12px}.crm-settings-inner form{max-width:740px}.crm-settings-inner .section-head p{margin:0}
@media(min-width:1100px){.crm-workspace:not(:has(#crm-detail:not([hidden]))) .crm-filter{grid-template-columns:minmax(170px,1.5fr) minmax(130px,1fr) minmax(110px,1fr) auto}.crm-workspace:not(:has(#crm-detail:not([hidden]))) .crm-filter .crm-form-tail{grid-column:auto;flex-wrap:nowrap}}@media(min-width:1320px){.crm-profile{position:sticky;top:84px;max-height:calc(100vh - 105px);overflow:auto;scrollbar-width:thin}}@media(max-width:900px){#page-crm .crm-pipeline{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:600px){#page-crm .crm-pipeline{grid-template-columns:repeat(2,minmax(0,1fr))}#page-crm .crm-stage-card strong{font-size:22px}.crm-filter,.crm-grid,.crm-profile-grid{grid-template-columns:1fr}.crm-table th:nth-child(4),.crm-table td:nth-child(4){display:none}.crm-table{min-width:410px}.crm-person{min-width:120px}.crm-table td,.crm-table th{padding:8px 5px}.crm-list-footer{flex-wrap:wrap}}
`;
export const crmJs=String.raw`
const crmStages={prospect:'Prospek',interested:'Tertarik',negotiation:'Negosiasi',closing:'Closing',customer:'Pelanggan'};
const crmBase='/api/v1/crm/';
let crmRows=[],crmCursor=null,crmQuery='',crmSelected=null,crmHistoryCursor=null,crmOrdersCursor=null,crmHistoryRows=[],crmOrderRows=[];
const crmAlive=g=>active&&g===generation;
const crmPath=(kind,id)=>crmBase+kind+'/'+encodeURIComponent(id);
const crmDate=n=>n?new Date(n).toLocaleString('id-ID'):'Belum tercatat';
const crmLine=(tag,text,cls)=>{const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el};
const crmButton=(text,fn)=>{const b=crmLine('button',text,'ghost');b.type='button';b.addEventListener('click',()=>action(fn));return b};
function resetCrm(){$('crm-import-box').hidden=true;$('crm-import-form').reset();$('crm-import-result').textContent='';$('crm-import-errors').replaceChildren();crmAddBox(false);crmSelectTab('profile');$('crm-settings-box').open=false;$('crm-danger-zone').open=false;crmRows=[];crmCursor=null;crmQuery='';crmSelected=null;crmHistoryRows=[];crmOrderRows=[];crmHistoryCursor=null;crmOrdersCursor=null;$('crm-feed').replaceChildren?.();$('crm-detail').hidden=true;$('crm-settings-save').disabled=true;for(const id of ['crm-settings-form','crm-profile-form','crm-add-form','crm-search-form'])$(id).reset?.();for(const id of ['crm-history-feed','crm-orders-feed'])$(id).replaceChildren?.();for(const id of ['crm-list-result','crm-settings-result','crm-profile-result','crm-history-result','crm-orders-result','crm-contact-id','crm-contact-dates','crm-detail-heading'])$(id).textContent='';for(const key of Object.keys(crmStages))$('crm-num-'+key).textContent='0';for(const id of ['crm-more','crm-history-more','crm-orders-more'])$(id).hidden=true}
function crmInitial(name){return String(name||'').trim().split(/\s+/).filter(Boolean).slice(0,2).map(w=>Array.from(w)[0]).join('').toUpperCase()||'WA'}
function crmSelectTab(tab){
 if(!['profile','history','orders'].includes(tab))return;
 for(const key of ['profile','history','orders']){$('crm-pane-'+key).hidden=key!==tab;$('crm-tab-'+key).setAttribute?.('aria-pressed',String(key===tab))}
}
function crmAddBox(open){$('crm-add-box').hidden=!open;$('crm-add-toggle').setAttribute?.('aria-expanded',String(open));if(open)$('crm-add-phone').focus?.()}
function crmRenderRows(){
 const feed=$('crm-feed');feed.replaceChildren();
 if(!crmRows.length){const row=document.createElement('tr'),cell=crmLine('td',crmCursor?'Tidak ada hasil. Coba muat berikutnya.':'Tidak ada kontak sesuai pencarian.','crm-table-empty');cell.setAttribute?.('colspan','5');row.append(cell);feed.append(row)}
 for(const c of crmRows){
  const row=document.createElement('tr');row.setAttribute?.('data-selected',String(c.id===crmSelected));
  const contact=document.createElement('td'),person=document.createElement('div'),info=document.createElement('div');person.className='crm-person';info.className='crm-person-info';
  info.append(crmLine('strong',c.name||'Nama belum diisi'),crmLine('small',c.phone?'+'+c.phone:'LID: '+c.id.slice(4),'muted'));person.append(crmLine('span',crmInitial(c.name),'crm-avatar'),info);contact.append(person);
  const stage=document.createElement('td'),pill=crmLine('span',(crmStages[c.crm.stage]||'Prospek')+(c.crm.stageLocked?' · Dikunci':''),'crm-stage-pill');pill.setAttribute?.('data-stage',c.crm.stage);stage.append(pill);
  const tags=document.createElement('td');if(c.crm.tags.length)for(const tag of c.crm.tags)tags.append(crmLine('span',tag,'crm-tag'));else tags.append(crmLine('small','—','muted'));
  const activity=crmLine('td',crmDate(c.updatedAt),'muted');
  const actions=document.createElement('td'),buttons=document.createElement('div');buttons.className='crm-table-actions';
  const open=crmButton('Buka',()=>crmOpen(c.id)),remove=crmButton('Hapus',()=>crmDeleteContact(c.id,c.name||c.phone||c.id));open.className='ghost small';remove.className='danger small';buttons.append(open,remove);actions.append(buttons);
  row.append(contact,stage,tags,activity,actions);feed.append(row);
 }
 for(const key of Object.keys(crmStages)){$('crm-num-'+key).textContent=String(crmRows.filter(c=>c.crm.stage===key).length);$('crm-count-'+key).setAttribute?.('aria-pressed',String($('crm-filter-stage').value===key))}
 $('crm-more').hidden=!crmCursor;$('crm-list-result').textContent=crmRows.length+' kontak dimuat'+(crmCursor?' · masih ada halaman berikutnya':'');
}
async function loadCrmRows(more=false){
 if(more&&!crmCursor)return;const g=generation;
 if(!more)crmQuery='?limit=30&q='+encodeURIComponent($('crm-search').value.trim())+'&stage='+encodeURIComponent($('crm-filter-stage').value)+'&tag='+encodeURIComponent($('crm-filter-tag').value.trim());
 const page=await data(crmBase+'customers'+crmQuery+(more?'&cursor='+encodeURIComponent(crmCursor):''));
 if(!crmAlive(g))return;crmRows=[...new Map([...(more?crmRows:[]),...(page.items||[])].map(c=>[c.id,c])).values()];crmCursor=page.nextCursor||null;crmRenderRows();
}
function crmFillProfile(c){
 crmSelected=c.id;$('crm-detail').hidden=false;$('crm-profile-avatar').textContent=crmInitial(c.name);$('crm-detail-heading').textContent=c.name||'Profil pelanggan';$('crm-contact-id').textContent=c.phone?'+'+c.phone:'LID: '+c.id.slice(4);$('crm-contact-dates').textContent='Pertama tercatat: '+crmDate(c.firstSeenAt)+' · Aktivitas tersimpan: '+crmDate(c.updatedAt);
 $('crm-name').value=c.name||'';$('crm-stage').value=c.crm.stage;$('crm-tags').value=c.crm.tags.join(', ');$('crm-notes').value=c.crm.notes;$('crm-lock').checked=!!c.crm.stageLocked;$('crm-profile-result').textContent='';
}
function crmClearHistory(){crmHistoryRows=[];crmOrderRows=[];crmHistoryCursor=null;crmOrdersCursor=null;$('crm-history-direction').value='in';for(const kind of ['history','orders']){$('crm-'+kind+'-feed').replaceChildren();$('crm-'+kind+'-result').textContent='Klik Muat untuk membaca data.';$('crm-'+kind+'-more').hidden=true}}
async function crmOpen(id){const g=generation,c=await data(crmPath('customers',id));if(!crmAlive(g))return;crmFillProfile(c);crmClearHistory();crmSelectTab('profile');$('crm-danger-zone').open=false;crmRenderRows();if(window.matchMedia?.('(max-width: 1319px)').matches)$('crm-detail').scrollIntoView?.({block:'start'})}
async function crmBackend(g){const v=await data('/status');if(!crmAlive(g))return false;if(v.backendVersion!=='${ENGINE_VERSION}')throw Error('Tunggu backend v${ENGINE_VERSION} sebelum menyimpan CRM.');return true}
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

function crmNormalizePhone(value){let p=value.trim().replace(/[\s()+-]/g,'');if(p.startsWith('08'))p='62'+p.slice(1);return p}
function crmParseCsv(text){
 text=text.replace(/^\uFEFF/,'');const first=text.split(/\r?\n/,1)[0],sep=first.includes(';')&&!first.includes(',')?';':',';const rows=[];let row=[],field='',quoted=false,closed=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++}else{quoted=false;closed=true}}else field+=c;continue}
 if(c===sep){row.push(field);field='';closed=false;continue}
 if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(v=>v.trim()))rows.push(row);row=[];field='';closed=false;continue}
 if(c==='"'&&!field&&!closed){quoted=true;continue}if(closed||c==='"')throw Error('Format kutipan CSV tidak valid.');field+=c}
 if(quoted)throw Error('Kutipan CSV belum ditutup.');row.push(field);if(row.some(v=>v.trim()))rows.push(row);return rows;
}
async function crmImport(){
 const g=generation,file=$('crm-import-file').files[0],result=$('crm-import-result'),errors=$('crm-import-errors');if(!file||file.size>256*1024)throw Error('Pilih CSV maksimal 256 KB.');
 const rows=crmParseCsv(await file.text());if(!crmAlive(g))return;const header=(rows.shift()||[]).map(v=>v.trim().toLowerCase());if(!header.includes('phone')||!header.includes('name')||new Set(header).size!==header.length)throw Error('Header wajib phone,name; stage,tags opsional.');
 if(!rows.length||rows.length>200)throw Error('File harus berisi 1–200 kontak.');
 const stageMap={prospek:'prospect',tertarik:'interested',negosiasi:'negotiation',pelanggan:'customer'};const contacts=rows.map((row,i)=>{const get=k=>row[header.indexOf(k)]?.trim()||'',stage=get('stage').toLowerCase()||'prospect';return {line:i+2,valid:row.length===header.length,phone:crmNormalizePhone(get('phone')),name:get('name'),stage:stageMap[stage]||stage,tags:get('tags').split(',').map(t=>t.trim()).filter(Boolean)}});
 if(!confirm('Import '+contacts.length+' kontak? Nomor yang sudah ada dilewati. Tidak ada pesan WhatsApp dikirim.'))return;
 if(!await crmBackend(g))return;let saved=0,failed=0;errors.replaceChildren();const submit=$('crm-import-form').querySelector('button[type=submit]');submit.disabled=true;
 try{for(const c of contacts){if(!crmAlive(g))return;try{if(!c.valid||!/^[1-9]\d{7,14}$/.test(c.phone)||!Object.hasOwn(crmStages,c.stage))throw Error('Kolom, nomor atau tahap tidak valid.');await data(crmBase+'customers','POST',{phone:c.phone,name:c.name,stage:c.stage,tags:c.tags});saved++}catch(e){if(!crmAlive(g))return;failed++;errors.append(crmLine('p','Baris '+c.line+': '+apiError(e)))}if(!crmAlive(g))return;result.textContent=saved+' tersimpan · '+failed+' dilewati/gagal · '+(saved+failed)+'/'+contacts.length}await loadCrmRows();if(crmAlive(g))notice('Import selesai: '+saved+' tersimpan, '+failed+' dilewati/gagal.')}finally{submit.disabled=false}
}
$('crm-import-toggle').addEventListener('click',()=>{$('crm-import-box').hidden=!$('crm-import-box').hidden});
$('crm-import-cancel').addEventListener('click',()=>{$('crm-import-box').hidden=true});
$('crm-import-form').addEventListener('submit',e=>{e.preventDefault();return action(crmImport)});
$('crm-import-file').addEventListener('change',()=>{$('crm-import-result').textContent='';$('crm-import-errors').replaceChildren()});

async function crmAdd(){const g=generation,v={phone:crmNormalizePhone($('crm-add-phone').value),name:$('crm-add-name').value.trim(),stage:$('crm-add-stage').value,tags:$('crm-add-tags').value.split(',').map(t=>t.trim()).filter(Boolean)};if(!await crmBackend(g))return;const c=await data(crmBase+'customers','POST',v);if(!crmAlive(g))return;$('crm-add-form').reset();crmAddBox(false);await loadCrmRows();if(crmAlive(g))await crmOpen(c.id);if(crmAlive(g))notice('Pelanggan ditambahkan tanpa mengirim pesan.')}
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
$('crm-export').addEventListener('click',()=>action(async()=>{
 const g=generation,rows=[],seen=new Set();let cursor=null,skipped=0;
 do{
  const page=await data(crmBase+'customers?limit=50'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
  if(!crmAlive(g))return;
  for(const c of page.items||[]){if(c.phone)rows.push([c.phone,c.name||'',c.crm?.stage||'prospect',(c.crm?.tags||[]).join(',')]);else skipped++}
  cursor=page.nextCursor||null;if(cursor&&seen.has(cursor))throw Error('Cursor export berulang');if(cursor)seen.add(cursor);
 }while(cursor);
 const cell=v=>{let t=String(v);if(/^[\s]*[=+@-]/.test(t)||/^[\t\r\n]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"'};
 const csv='phone,name,stage,tags\r\n'+rows.map(row=>row.map(cell).join(',')).join('\r\n');
 const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download='kontak-'+new Date().toISOString().slice(0,10)+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notice(rows.length+' kontak diekspor; '+skipped+' tanpa nomor dilewati.');
}));
$('crm-refresh').addEventListener('click',()=>action(()=>loadCrmRows()));
$('crm-more').addEventListener('click',()=>action(()=>loadCrmRows(true)));
$('crm-add-form').addEventListener('submit',e=>{e.preventDefault();return action(crmAdd)});
$('crm-close').addEventListener('click',()=>{crmSelected=null;$('crm-detail').hidden=true;crmClearHistory();crmSelectTab('profile');crmRenderRows()});
for(const tab of ['profile','history','orders'])$('crm-tab-'+tab).addEventListener('click',()=>crmSelectTab(tab));
$('crm-add-toggle').addEventListener('click',()=>crmAddBox($('crm-add-box').hidden));
$('crm-add-cancel').addEventListener('click',()=>crmAddBox(false));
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
