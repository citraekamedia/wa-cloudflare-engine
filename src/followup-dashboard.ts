import {ENGINE_VERSION} from './version.ts';
// Smart Follow-Up & Automation — authenticated same-origin dashboard.
const ruleLabels=[['prospect','Prospek baru','Setelah sapaan atau percakapan prospek'],['interested','Minat produk','Setelah pelanggan mencari informasi produk'],['negotiation','Negosiasi','Setelah tahap keranjang atau quote'],['invoice','Invoice belum terverifikasi','Hanya invoice pending tanpa klaim pembayaran'],['after_sale','Purnajual','Setelah invoice terbaru selesai']];
export const followupHtml=`<section id="page-followup" class="workspace-page" hidden>
<section class="panel"><div class="section-head"><div><h2>Follow-Up &amp; Automation</h2><p>Pengingat personal untuk pelanggan yang menyetujui follow-up.</p></div><button type="button" id="fu-refresh" class="ghost">Muat ulang antrean</button></div>
<div class="fu-stats"><div><small class="muted">Otomasi</small><strong id="fu-status">—</strong></div><div><small class="muted">Antrean terjadwal</small><strong id="fu-queued">—</strong></div><div><small class="muted">Percobaan hari ini (WIB)</small><strong id="fu-used">—</strong></div></div>
<p id="fu-window" class="muted" role="status"></p><p class="muted">Pelanggan dapat membalas <strong>FOLLOWUP</strong> untuk membaca informasi persetujuan, <strong>SETUJU FOLLOWUP</strong> untuk mengizinkan, dan <strong>STOP FOLLOWUP</strong> untuk berhenti. Otomasi: satu pengingat per tahap/invoice. Semua percobaan mengikuti minimum 24 jam per pelanggan. Balasan sebelum jadwal membatalkan pengingat pada tahap itu.</p></section>
<section class="panel"><div class="section-head"><div><h2>Follow-up manual &amp; persetujuan</h2><p>Cari satu pelanggan CRM yang telah menghubungi toko.</p></div></div>
<form id="fu-search-form" class="crm-grid"><label>Cari pelanggan<input id="fu-search" maxlength="120" placeholder="Nama / nomor / tag"></label><div class="crm-form-tail"><button type="submit">Cari</button></div></form>
<div id="fu-contacts" class="feed"></div><p id="fu-contacts-result" class="muted"></p><button id="fu-contacts-more" type="button" class="ghost" hidden>Muat berikutnya</button>
<div id="fu-contact" class="fu-contact" hidden><div class="section-head"><div><h3 id="fu-contact-title">Pelanggan</h3><p id="fu-contact-id" class="muted"></p></div><button type="button" id="fu-contact-close" class="ghost">Tutup</button></div>
<p id="fu-contact-consent" role="status"></p><p id="fu-contact-rule" class="muted"></p><p id="fu-contact-pending" class="muted"></p><p id="fu-contact-last" class="muted"></p>
<form id="fu-consent-form"><label>Catatan bukti persetujuan (jika diberikan di luar chatbot)<input id="fu-note" maxlength="160" placeholder="Contoh: persetujuan melalui WA tanggal ..."></label><label class="check"><input type="checkbox" id="fu-confirm"> Saya telah menerima persetujuan eksplisit pelanggan untuk pengingat ini.</label><button type="submit" id="fu-grant">Catat persetujuan</button></form>
<div class="fu-actions"><button id="fu-revoke" type="button" class="ghost">Cabut persetujuan</button><button id="fu-schedule" type="button">Jadwalkan sesuai aturan</button><button id="fu-cancel" type="button" class="ghost">Batalkan jadwal</button></div><p id="fu-contact-result" class="muted" role="status"></p><section class="fu-manual"><h3>Follow-up manual</h3><p class="muted">Kirim pesan sendiri tanpa mengaktifkan aturan otomatis. Persetujuan, jam kirim, batas harian dan jeda 24 jam tetap berlaku.</p><form id="fu-manual-form"><label>Pesan<textarea id="fu-manual-text" rows="4" maxlength="600" required placeholder="Halo {nama}, apakah ada yang bisa kami bantu?"></textarea></label><small class="muted">Placeholder: {nama}, {toko}. Instruksi STOP ditambahkan otomatis.</small><div class="fu-manual-grid"><label>Waktu pengiriman<select id="fu-manual-mode"><option value="now">Kirim sekarang</option><option value="schedule">Jadwalkan manual</option></select></label><label id="fu-manual-date-wrap" hidden>Tanggal &amp; jam (WIB)<input id="fu-manual-date" type="datetime-local"></label></div><button id="fu-manual-send" class="primary" type="submit" disabled>Kirim sekarang</button><p id="fu-manual-result" class="muted" role="status"></p></form></section>
</div></section>
<section class="panel"><div class="section-head"><div><h2>Aturan otomatisasi</h2><p>Atur waktu dan template tanpa pemanggilan AI tambahan.</p></div><button type="button" id="fu-settings-load" class="ghost">Muat pengaturan</button></div>
<form id="fu-settings-form"><label class="check"><input type="checkbox" id="fu-enabled"> Aktifkan Smart Follow-Up</label>
<div class="crm-grid"><label>Batas percobaan per hari<input type="number" id="fu-limit" min="1" max="30" required></label><label>Jam mulai (WIB, 0–23)<input type="number" id="fu-start" min="0" max="23" required></label><label>Jam selesai (WIB, 1–24)<input type="number" id="fu-end" min="1" max="24" required></label></div>
<div class="fu-rules">${ruleLabels.map(([id,label,desc])=>`<fieldset class="fu-rule"><legend>${label}</legend><p class="muted">${desc}</p><label class="check"><input type="checkbox" id="fu-rule-${id}"> Aktifkan aturan</label><label>Jeda (menit)<input type="number" id="fu-delay-${id}" min="60" max="10080" required></label><label>Template pesan<textarea id="fu-template-${id}" rows="4" maxlength="600" required></textarea></label><small class="muted">Placeholder: {nama}, {toko}${id==='invoice'||id==='after_sale'?', {invoice}, {total}':''}. Instruksi STOP ditambahkan otomatis.</small></fieldset>`).join('')}</div>
<p class="muted">Mengubah pengaturan membatalkan semua antrean lama agar tidak terkirim dengan aturan yang berubah. Pelanggan yang telah setuju tetap tersimpan; jadwal baru dibuat dari percakapan berikutnya atau secara manual.</p>
<button id="fu-settings-save" type="submit" disabled>Simpan aturan</button><p id="fu-settings-result" class="muted" role="status"></p></form></section>
<section class="panel"><div class="section-head"><div><h2>Antrean follow-up</h2><p>Jadwal hanya dikirim jika pelanggan masih memenuhi semua kondisi.</p></div></div><div id="fu-queue" class="feed"></div></section>
<section class="panel"><div class="section-head"><div><h2>Riwayat follow-up</h2><p>Submitted berarti diserahkan ke WhatsApp, bukan bukti diterima. Hasil tidak pasti tidak dikirim ulang.</p></div><button id="fu-history-load" type="button" class="ghost">Muat riwayat</button></div><div id="fu-history" class="feed"></div><button id="fu-history-more" type="button" class="ghost" hidden>Muat berikutnya</button></section></section>`;
export const followupCss=`.fu-manual{margin-top:18px;padding:16px;background:#f4f9f5;border:1px solid #d0e7d8;border-radius:12px}.fu-manual h3{margin-top:0}.fu-manual-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:12px 0}.fu-manual textarea,.fu-manual select,.fu-manual input{width:100%;min-width:0}@media(max-width:760px){.fu-manual-grid{grid-template-columns:1fr}}.fu-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:14px 0}.fu-stats>div{padding:12px;background:#f1f8f3;border:1px solid #d0e7d8;border-radius:12px}.fu-stats strong{display:block;margin-top:6px;font-size:20px;color:#145b36}.fu-rules{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:16px 0}.fu-rule{border:1px solid #dce7df;border-radius:12px;padding:14px;min-width:0}.fu-rule legend{font-weight:650;padding:0 5px}.fu-rule textarea,.fu-rule input[type=number]{width:100%}.fu-contact{border:1px solid #dce7df;border-radius:12px;margin-top:16px;padding:16px}.fu-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.fu-row{display:flex;align-items:center;justify-content:space-between;gap:12px}.fu-row>div{min-width:0;overflow-wrap:anywhere}.fu-row small{display:block;margin-top:4px}.fu-row p{margin:5px 0}@media(max-width:760px){.fu-rules,.fu-stats{grid-template-columns:1fr}.fu-row{align-items:flex-start}.fu-row button{flex-shrink:0}}`;
export const followupJs=String.raw`
const fuBase='/api/v1/followup/',fuRules={prospect:'Prospek baru',interested:'Minat produk',negotiation:'Negosiasi',invoice:'Invoice belum terverifikasi',after_sale:'Purnajual'};
const fuRuleLabel=rule=>rule==='manual'?'Follow-up manual':fuRules[rule]||rule;
const fuStates={sending:'Sedang diserahkan',submitted:'Diserahkan ke WhatsApp',unknown:'Tidak pasti — tidak diulang',not_sent:'Tidak terkirim',cancelled:'Dibatalkan'};
const fuReasons={manual:'Dibatalkan admin',no_consent:'Persetujuan tidak aktif',handoff:'Sedang ditangani admin',phase_changed:'Tahap/invoice berubah',customer_activity:'Ada aktivitas baru',customer_replied:'Pelanggan telah membalas',recipient_unavailable:'Nomor tidak dapat dipastikan',bot_disabled:'Chatbot nonaktif',cooldown:'Batas jeda pelanggan',expired_or_changed:'Jadwal kedaluwarsa atau aturan berubah',already_attempted:'Sudah dicoba',offline:'Koneksi offline',interrupted:'Proses terhenti; hasil tidak pasti'};
let fuContactId=null,fuContactRows=[],fuContactCursor=null,fuContactQuery='',fuHistory=[],fuHistoryCursor=null,fuQueueCount=0,fuSettingsLoaded=false;
const fuAlive=g=>active&&g===generation;
const fuDate=n=>n?new Date(n).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB':'—';
const fuLine=(tag,text,cls)=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node};
const fuButton=(text,work)=>{const b=fuLine('button',text,'ghost');b.type='button';b.addEventListener('click',()=>action(work));return b};
const fuPath=(kind,id)=>fuBase+kind+'/'+encodeURIComponent(id);
function resetFollowup(){
 fuContactId=null;fuContactRows=[];fuContactCursor=null;fuHistory=[];fuHistoryCursor=null;fuContactQuery='';fuQueueCount=0;fuSettingsLoaded=false;
 for(const id of ['fu-contacts','fu-queue','fu-history'])$(id).replaceChildren?.();for(const id of ['fu-settings-form','fu-consent-form','fu-search-form','fu-manual-form'])$(id).reset?.();
 for(const id of ['fu-contact','fu-contacts-more','fu-history-more'])$(id).hidden=true;
 for(const id of ['fu-settings-save','fu-grant','fu-revoke','fu-schedule','fu-cancel','fu-manual-send'])$(id).disabled=true;
 for(const id of ['fu-status','fu-queued','fu-used','fu-window','fu-settings-result','fu-contacts-result','fu-contact-title','fu-contact-id','fu-contact-consent','fu-contact-rule','fu-contact-pending','fu-contact-last','fu-contact-result','fu-manual-result'])$(id).textContent='';
}
function fuFillSettings(v){$('fu-enabled').checked=v.enabled;$('fu-limit').value=String(v.dailyLimit);$('fu-start').value=String(v.startHour);$('fu-end').value=String(v.endHour);
 for(const rule of Object.keys(fuRules)){const r=v.rules[rule];$('fu-rule-'+rule).checked=r.enabled;$('fu-delay-'+rule).value=String(r.delayMinutes);$('fu-template-'+rule).value=r.template}
 fuSettingsLoaded=true;$('fu-settings-save').disabled=false;$('fu-settings-result').textContent='Pengaturan dimuat.';
}
async function fuLoadSettings(){const g=generation,v=await data(fuBase+'settings');if(fuAlive(g))fuFillSettings(v)}
function fuSettingsInput(){const rules={};for(const rule of Object.keys(fuRules))rules[rule]={enabled:$('fu-rule-'+rule).checked,delayMinutes:Number($('fu-delay-'+rule).value),template:$('fu-template-'+rule).value.trim()};return {enabled:$('fu-enabled').checked,dailyLimit:Number($('fu-limit').value),startHour:Number($('fu-start').value),endHour:Number($('fu-end').value),rules}}
async function fuBackend(g){const s=await data('/status');if(!fuAlive(g))return false;if(s.backendVersion!=='${ENGINE_VERSION}')throw Error('Tunggu backend v${ENGINE_VERSION} sebelum menyimpan otomatisasi.');return true}
async function fuSaveSettings(){
 if(!fuSettingsLoaded)return;const g=generation,settings=fuSettingsInput();
 if(!confirm('Simpan pengaturan follow-up? Perubahan aturan akan membatalkan antrean lama. Pengiriman hanya kepada pelanggan yang setuju.'))return;
 if(!await fuBackend(g))return;
 const saved=await data(fuBase+'settings','PUT',settings);if(!fuAlive(g))return;
 const read=await data(fuBase+'settings');if(!fuAlive(g))return;
 if(read.revision!==saved.settings.revision||Object.keys(settings).some(k=>k==='rules'?Object.keys(fuRules).some(r=>Object.keys(settings.rules[r]).some(f=>settings.rules[r][f]!==read.rules[r][f])):settings[k]!==read[k]))throw Error('Pengaturan follow-up belum terverifikasi.');
 fuFillSettings(read);await fuLoadQueue();if(fuAlive(g)&&fuContactId)await fuOpen(fuContactId);if(fuAlive(g)){$('fu-settings-result').textContent='Pengaturan tersimpan dan terverifikasi. '+saved.cleared+' jadwal lama dibatalkan.';notice('Pengaturan follow-up tersimpan.')}
}
async function fuLoadQueue(){
 const g=generation,v=await data(fuBase+'queue');if(!fuAlive(g))return;fuQueueCount=v.queued;
 $('fu-status').textContent=v.enabled?'Aktif':'Nonaktif';$('fu-queued').textContent=v.queued+' / '+v.capacity;$('fu-used').textContent=v.dailyAttempted+' / '+v.dailyLimit;
 $('fu-window').textContent=v.enabled?(v.insideWindow?'Dalam jam pengiriman (tetap perlu WhatsApp online dan kondisi pelanggan valid).':'Di luar jam pengiriman. Jadwal menunggu jendela berikutnya.'):'Otomasi nonaktif; follow-up manual masih dapat digunakan.';
 const feed=$('fu-queue');feed.replaceChildren();if(!v.items.length)empty(feed,'Belum ada jadwal follow-up.');
 for(const j of v.items){const a=document.createElement('article'),left=document.createElement('div');a.className='fu-row';left.append(fuLine('strong',fuRuleLabel(j.rule)),fuLine('small',j.customerId,'muted'),fuLine('p','Jadwal: '+fuDate(j.dueAt)),...(j.rule==='manual'&&j.text?[fuLine('p',j.text)]:[]),fuLine('small','Kedaluwarsa: '+fuDate(j.expiresAt),'muted'));a.append(left,fuButton('Batalkan',()=>fuCancel(j.customerId)));feed.append(a)}
}
function fuRenderContacts(){const feed=$('fu-contacts');feed.replaceChildren();if(!fuContactRows.length)empty(feed,fuContactCursor?'Tidak ada hasil pada halaman ini; muat berikutnya.':'Pelanggan tidak ditemukan.');
 for(const c of fuContactRows){const a=document.createElement('article'),left=document.createElement('div');a.className='fu-row';left.append(fuLine('strong',c.name||'Nama belum diisi'),fuLine('small',c.phone?'+'+c.phone:c.id,'muted'));a.append(left,fuButton('Pilih',()=>fuOpen(c.id)));feed.append(a)}
 $('fu-contacts-result').textContent=fuContactRows.length+' pelanggan dimuat';$('fu-contacts-more').hidden=!fuContactCursor}
async function fuSearch(more=false){if(more&&!fuContactCursor)return;const g=generation;if(!more)fuContactQuery='?limit=30&q='+encodeURIComponent($('fu-search').value.trim());const v=await data('/api/v1/crm/customers'+fuContactQuery+(more?'&cursor='+encodeURIComponent(fuContactCursor):''));if(!fuAlive(g))return;fuContactRows=[...new Map([...(more?fuContactRows:[]),...v.items].map(c=>[c.id,c])).values()];fuContactCursor=v.nextCursor||null;fuRenderContacts()}
async function fuOpen(id){
 const g=generation,v=await data(fuPath('contacts',id));if(!fuAlive(g))return;
 if(fuContactId!==id){$('fu-manual-form').reset?.();$('fu-manual-mode').value='now';$('fu-manual-text').value='';$('fu-manual-date').value='';fuManualMode()}
 fuContactId=id;$('fu-contact').hidden=false;$('fu-contact-title').textContent=v.name||'Pelanggan';$('fu-contact-id').textContent=v.phone?'+'+v.phone:v.id;
 $('fu-contact-consent').textContent=v.consentActive?'Persetujuan aktif hingga '+fuDate(v.consentExpiresAt)+' · '+(v.consent.source==='whatsapp'?'WhatsApp':'dicatat admin'):v.consent?.status==='revoked'?'Opt-out. Hanya pelanggan yang dapat mengaktifkan kembali melalui SETUJU FOLLOWUP.':v.consent?'Persetujuan kedaluwarsa.':'Belum ada persetujuan.';
 $('fu-contact-rule').textContent=(v.rule?'Aturan: '+fuRules[v.rule]+' · ':'')+(v.reasonMessage||'Memenuhi syarat jadwal.');
 $('fu-contact-pending').textContent=v.pending?'Jadwal aktif: '+fuDate(v.pending.dueAt):'Tidak ada jadwal aktif.';$('fu-contact-last').textContent='Percobaan terakhir: '+fuDate(v.lastAttemptAt);
 $('fu-grant').disabled=!v.eligibleRecipient||v.consent?.status==='revoked';$('fu-revoke').disabled=v.consent?.status==='revoked';$('fu-schedule').disabled=!!v.reason||!!v.pending;$('fu-cancel').disabled=!v.pending;$('fu-manual-send').disabled=!!v.manualReason||!v.consentActive||!v.eligibleRecipient||!!v.pending;$('fu-manual-result').textContent=v.manualReasonMessage||'';
 $('fu-note').value='';$('fu-confirm').checked=false;$('fu-contact-result').textContent='';
}
async function fuConsent(status){
 const id=fuContactId,g=generation;if(!id)return;const note=$('fu-note').value.trim(),confirmed=$('fu-confirm').checked;
 if(status==='granted'&&(!confirmed||!note))throw Error('Catat persetujuan pelanggan dan centang konfirmasi.');
 if(status==='revoked'&&!confirm('Cabut izin dan batalkan jadwal pelanggan ini?'))return;
 if(!await fuBackend(g))return;
 await data(fuPath('contacts',id),'PUT',{status,...(status==='granted'?{note,confirm:true}:{})});if(!fuAlive(g))return;
 await fuOpen(id);if(!fuAlive(g))return;await fuLoadQueue();if(fuAlive(g))$('fu-contact-result').textContent=status==='granted'?'Persetujuan tercatat. Jadwal belum dikirim.':'Persetujuan dicabut.';
}
async function fuSchedule(){const id=fuContactId,g=generation;if(!id)return;if(!await fuBackend(g))return;
 const job=await data(fuPath('schedule',id),'POST',{});if(!fuAlive(g))return;await fuOpen(id);if(!fuAlive(g))return;await fuLoadQueue();if(fuAlive(g))$('fu-contact-result').textContent='Dijadwalkan pada '+fuDate(job.dueAt)+'. Tidak dikirim sekarang.'}
function fuManualMode(){const scheduled=$('fu-manual-mode').value==='schedule';$('fu-manual-date-wrap').hidden=!scheduled;$('fu-manual-date').required=scheduled;$('fu-manual-send').textContent=scheduled?'Simpan jadwal':'Kirim sekarang'}
async function fuManual(){
 const id=fuContactId,g=generation,mode=$('fu-manual-mode').value,text=$('fu-manual-text').value.trim();if(!id||!text||!['now','schedule'].includes(mode))return;
 const dueAt=mode==='schedule'?new Date($('fu-manual-date').value+'+07:00').getTime():undefined;
 if(mode==='schedule'&&(!Number.isFinite(dueAt)||dueAt<=Date.now()))throw Error('Pilih jadwal masa depan (WIB).');
 if(!confirm(mode==='now'?'Kirim satu pesan follow-up kepada pelanggan ini sekarang?':'Jadwalkan satu pesan follow-up pada '+fuDate(dueAt)+'?'))return;
 if(!await fuBackend(g))return;
 const result=await data(fuPath('manual',id),'POST',{mode,text,requestId:crypto.randomUUID(),...(mode==='schedule'?{dueAt}:{})});if(!fuAlive(g)||fuContactId!==id)return;
 if(!['scheduled','submitted','not_sent','unknown'].includes(result.state))throw Error('Status follow-up belum diketahui.');
 $('fu-manual-text').value='';$('fu-manual-date').value='';await fuOpen(id);if(!fuAlive(g))return;await fuLoadQueue();if(!fuAlive(g))return;await fuLoadHistory();if(!fuAlive(g))return;
 const message=result.state==='scheduled'?'Dijadwalkan '+fuDate(result.job.dueAt)+'.':result.state==='submitted'?'Pesan diserahkan ke WhatsApp (belum bukti diterima).':result.state==='not_sent'?'Pesan tidak terkirim. Periksa koneksi dan riwayat.':'Hasil belum pasti. Jangan kirim ulang tanpa memeriksa chat.';
 $('fu-manual-result').textContent=message;notice(message,result.state==='not_sent'||result.state==='unknown')
}
async function fuCancel(id){const g=generation;if(!confirm('Batalkan jadwal follow-up pelanggan ini?'))return;if(!await fuBackend(g))return;await data(fuPath('cancel',id),'POST',{});if(!fuAlive(g))return;await fuLoadQueue();if(fuAlive(g)&&fuContactId===id)await fuOpen(id);if(fuAlive(g))notice('Jadwal dibatalkan.')}
async function fuLoadHistory(more=false){if(more&&!fuHistoryCursor)return;const g=generation,v=await data(fuBase+'history?limit=30'+(more?'&cursor='+encodeURIComponent(fuHistoryCursor):''));if(!fuAlive(g))return;
 fuHistory=[...new Map([...(more?fuHistory:[]),...v.items].map(h=>[h.id,h])).values()];fuHistoryCursor=v.nextCursor||null;const feed=$('fu-history');feed.replaceChildren();if(!fuHistory.length)empty(feed,'Belum ada riwayat percobaan atau pembatalan.');
 for(const h of fuHistory){const a=document.createElement('article');a.append(fuLine('strong',fuRuleLabel(h.rule)+' · '+(fuStates[h.state]||h.state)),fuLine('small',h.customerId+' · '+fuDate(h.at),'muted'));if(h.rule==='manual'&&h.text)a.append(fuLine('p',h.text));if(h.reason)a.append(fuLine('p',fuReasons[h.reason]||h.reason));feed.append(a)}
 $('fu-history-more').hidden=!fuHistoryCursor;
}
async function loadFollowupPage(){const g=generation;await fuLoadSettings();if(fuAlive(g))await fuLoadQueue();if(fuAlive(g))await fuLoadHistory()}
$('fu-refresh').addEventListener('click',()=>action(async()=>{await fuLoadQueue();if(fuContactId)await fuOpen(fuContactId)}));
$('fu-settings-load').addEventListener('click',()=>action(fuLoadSettings));
$('fu-settings-form').addEventListener('submit',e=>{e.preventDefault();return action(fuSaveSettings)});
$('fu-search-form').addEventListener('submit',e=>{e.preventDefault();return action(()=>fuSearch())});
$('fu-contacts-more').addEventListener('click',()=>action(()=>fuSearch(true)));
$('fu-contact-close').addEventListener('click',()=>{fuContactId=null;$('fu-contact').hidden=true;$('fu-note').value='';$('fu-confirm').checked=false});
$('fu-consent-form').addEventListener('submit',e=>{e.preventDefault();return action(()=>fuConsent('granted'))});
$('fu-revoke').addEventListener('click',()=>action(()=>fuConsent('revoked')));
$('fu-schedule').addEventListener('click',()=>action(fuSchedule));
$('fu-manual-mode').addEventListener('change',fuManualMode);
$('fu-manual-form').addEventListener('submit',e=>{e.preventDefault();return action(fuManual)});
$('fu-cancel').addEventListener('click',()=>action(()=>fuContactId?fuCancel(fuContactId):undefined));
$('fu-history-load').addEventListener('click',()=>action(()=>fuLoadHistory()));
$('fu-history-more').addEventListener('click',()=>action(()=>fuLoadHistory(true)));
$('crm-followup').addEventListener('click',()=>{if(!crmSelected)return;const id=crmSelected;showPage('followup',false);return action(async()=>{const g=generation;if(!loadedViews.has('followup')){await loadFollowupPage();if(fuAlive(g))loadedViews.add('followup')}if(fuAlive(g))await fuOpen(id)})});
`;
