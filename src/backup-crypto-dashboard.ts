// Browser-only backup envelope. No passphrase, key, or plaintext persistence.
// The same source is embedded in dashboard.js (no CDN or external JS).
export const backupCryptoJs=String.raw`
const BACKUP_MAX_PLAIN=8*1024*1024,BACKUP_MAX_ENVELOPE=12*1024*1024,BACKUP_KDF_ROUNDS=600000;
const backupFormat='wa-sales-encrypted',backupAad=()=>new TextEncoder().encode('wa-sales-encrypted/v1/PBKDF2-SHA256/AES-256-GCM');
function backupPassword(value){
 if(typeof value!=='string'||value.length<16||value.length>128)throw Error('Gunakan frasa sandi backup minimal 16 dan maksimal 128 karakter.');
 if(!globalThis.crypto?.subtle)throw Error('Enkripsi membutuhkan browser HTTPS yang mendukung Web Crypto.');
 return value;
}
function backupB64(bytes){
 let out='';for(let i=0;i<bytes.length;i+=32768)out+=String.fromCharCode(...bytes.subarray(i,i+32768));
 return btoa(out);
}
function backupUnb64(value,max,exact){
 if(typeof value!=='string'||!value.length||value.length>Math.ceil(max/3)*4||value.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))throw Error('Format backup terenkripsi tidak valid.');
 const raw=atob(value);if(raw.length>max||(exact!==undefined&&raw.length!==exact)||btoa(raw)!==value)throw Error('Ukuran atau encoding backup tidak valid.');
 return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
async function backupKey(passphrase,salt){
 const bytes=new TextEncoder().encode(backupPassword(passphrase));
 try {
  const material=await crypto.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveKey']);
  return await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:BACKUP_KDF_ROUNDS},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 }finally{bytes.fill(0)}
}
function backupPlain(text){
 if(typeof text!=='string'||text.length>BACKUP_MAX_PLAIN)throw Error('Backup bisnis melebihi 8 MB.');
 const bytes=new TextEncoder().encode(text);
 if(bytes.length>BACKUP_MAX_PLAIN){bytes.fill(0);throw Error('Backup bisnis melebihi 8 MB.')}
 try{
  const value=JSON.parse(text);
  if(!value||value.format!=='wa-sales-business'||value.version!==2||!Array.isArray(value.rows)||value.rows.length>2000||typeof value.checksum!=='string'||!/^[a-f0-9]{64}$/.test(value.checksum))throw Error('Hanya backup bisnis JSON v2 dengan checksum yang didukung.');
  return {value,bytes};
 }catch(e){bytes.fill(0);throw e}
}
async function encryptBusinessBackup(text,passphrase){
 backupPassword(passphrase);const {bytes}=backupPlain(text);
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 try{
  const key=await backupKey(passphrase,salt);
  const result=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:backupAad(),tagLength:128},key,bytes));
  return JSON.stringify({format:backupFormat,version:1,kdf:'PBKDF2-SHA256',iterations:BACKUP_KDF_ROUNDS,cipher:'AES-256-GCM',salt:backupB64(salt),iv:backupB64(iv),ciphertext:backupB64(result)});
 }finally{bytes.fill(0)}
}
async function decryptBusinessBackup(text,passphrase){
 backupPassword(passphrase);
 if(typeof text!=='string'||text.length>BACKUP_MAX_ENVELOPE)throw Error('Backup terenkripsi melebihi 12 MB.');
 try{
  const e=JSON.parse(text);
  if(!e||Array.isArray(e)||Object.keys(e).sort().join(',')!=='cipher,ciphertext,format,iterations,iv,kdf,salt,version'||e.format!==backupFormat||e.version!==1||e.kdf!=='PBKDF2-SHA256'||e.iterations!==BACKUP_KDF_ROUNDS||e.cipher!=='AES-256-GCM')throw Error('format');
  const salt=backupUnb64(e.salt,16,16),iv=backupUnb64(e.iv,12,12),ciphertext=backupUnb64(e.ciphertext,BACKUP_MAX_PLAIN+16);
  if(ciphertext.length<17)throw Error('length');
  const key=await backupKey(passphrase,salt);
  const plaintext=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:backupAad(),tagLength:128},key,ciphertext));
  try{
   const decoded=backupPlain(new TextDecoder('utf-8',{fatal:true}).decode(plaintext));
   decoded.bytes.fill(0);return decoded.value;
  }finally{plaintext.fill(0)}
 }catch{throw Error('Backup tidak dapat dibuka. Periksa frasa sandi, format, dan integritas berkas.')}
}
async function readEncryptedBackup(file,passphrase){
 if(!file||file.size<1||file.size>BACKUP_MAX_ENVELOPE)throw Error('Pilih backup terenkripsi maksimal 12 MB.');
 return decryptBusinessBackup(await file.text(),passphrase);
}
`;
