import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {webcrypto,createHash} from 'node:crypto';
import {backupCryptoJs} from '../src/backup-crypto-dashboard.ts';
import {dashboardHtml,dashboardJs} from '../src/dashboard.ts';
const ctx={crypto:webcrypto,TextEncoder,TextDecoder,btoa,atob};
const api=runInNewContext(backupCryptoJs+';({encryptBusinessBackup,decryptBusinessBackup,readEncryptedBackup})',ctx);
const password='synthetic-strong-passphrase';
function fixture(){
 const payload={format:'wa-sales-business',version:2,createdAt:Date.now(),rows:[['ec:customer:synthetic',{name:'SYNTHETIC PRIVATE NAME'}]]};
 return JSON.stringify({...payload,checksum:createHash('sha256').update(JSON.stringify(payload)).digest('hex')});
}
test('encrypted browser backup uses random salt/IV and hides plaintext, decrypts only with matching password',async()=>{
 const plain=fixture(),one=await api.encryptBusinessBackup(plain,password),two=await api.encryptBusinessBackup(plain,password);
 assert.notEqual(one,two);assert.doesNotMatch(one,/SYNTHETIC PRIVATE NAME|synthetic-strong-passphrase|ec:customer/);
 const value=JSON.parse(one);assert.equal(value.iterations,600000);assert.equal(value.cipher,'AES-256-GCM');
 assert.notEqual(value.salt,JSON.parse(two).salt);assert.notEqual(value.iv,JSON.parse(two).iv);
 assert.equal(JSON.stringify(await api.decryptBusinessBackup(one,password)),plain);
 await assert.rejects(api.decryptBusinessBackup(one,'wrong-password-long-enough'),/tidak dapat dibuka/);
});
test('backup crypto rejects mutable fields, tampered ciphertext, raw JSON, weak password and oversized input',async()=>{
 const plain=fixture(),one=await api.encryptBusinessBackup(plain,password),e=JSON.parse(one);
 const tampered={...e,ciphertext:(e.ciphertext[0]==='A'?'B':'A')+e.ciphertext.slice(1)};
 for(const value of [tampered,{...e,iterations:1},{...e,version:2},{...e,extra:'x'},{...e,salt:e.iv},JSON.parse(plain)])await assert.rejects(api.decryptBusinessBackup(JSON.stringify(value),password));
 await assert.rejects(api.encryptBusinessBackup(plain,'short'));await assert.rejects(api.encryptBusinessBackup('x'.repeat(8*1024*1024+1),password));
 await assert.rejects(api.readEncryptedBackup({size:12*1024*1024+1,text(){throw Error('must not read')}},password),/maksimal 12 MB/);
});
test('dashboard only downloads encrypted envelope; passphrase cleared before use and not sent in API payload',()=>{
 assert.match(dashboardHtml,/Unduh Backup Terenkripsi/);
 assert.match(dashboardJs,/encryptBusinessBackup\(await r\.text\(\),p\)/);
 assert.match(dashboardJs,/data\('\/api\/v1\/data\/preview','POST',\{backup\}\)/);
 assert.match(dashboardJs,/data\('\/api\/v1\/data\/restore','POST',\{confirm:'RESTORE DATA',backup\}\)/);
 assert.match(dashboardJs,/\$\('backup-password'\)\.value='';\$\('backup-password-confirm'\)\.value='';/);
 assert.doesNotMatch(backupCryptoJs,/\bfetch\b|localStorage|sessionStorage/);
});
