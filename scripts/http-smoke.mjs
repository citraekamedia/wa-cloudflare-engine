import assert from 'node:assert/strict';
const base=process.env.WA_ENGINE_URL??'http://127.0.0.1:8787';
const token=process.env.WA_ENGINE_TOKEN;
if(!token)throw Error('Set WA_ENGINE_TOKEN');
for(const [path,auth,status] of [['/health',false,200],['/status',false,401],['/status',true,200],['/probe',true,200],['/inbox',true,200]]){
  const r=await fetch(new URL(path,base),{headers:auth?{Authorization:'Bearer '+token}:{}});
  assert.equal(r.status,status,path);const data=await r.json();
  if(path==='/probe'){assert.equal(data.crypto,true);assert.equal(data.storage,true)}
  console.log(path,r.status,'PASS');
}
const status=await fetch(new URL('/status',base),{headers:{Authorization:'Bearer '+token}}).then(r=>r.json());
if(status.status==='offline'){
  const r=await fetch(new URL('/send',base),{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({phone:'6281234567890',text:'test'})});
  assert.equal(r.status,409);console.log('offline-send rejected PASS');
}
