import QRCode from 'qrcode';
const base=process.env.WA_ENGINE_URL??'http://127.0.0.1:8787';
const token=process.env.WA_ENGINE_TOKEN;
if(!token)throw Error('Set WA_ENGINE_TOKEN first');
const r=await fetch(new URL('/qr',base),{headers:{Authorization:'Bearer '+token}});
if(!r.ok)throw Error('QR request failed: '+r.status);
const {qr,status}=await r.json();
if(!qr){console.log('No QR available; status:',status);process.exit(1)}
console.log(await QRCode.toString(qr,{type:'terminal',small:true}));
