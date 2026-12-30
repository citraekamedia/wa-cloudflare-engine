// Version-locked build-time adaptations. No external source is modified.
import fs from 'node:fs';
const base='node_modules/@whiskeysockets/baileys';
const core='node_modules/baileys-core';
for(const [path,version] of [[base,'7.3.1'],[core,'0.6.1']]){
 if(JSON.parse(fs.readFileSync(path+'/package.json','utf8')).version!==version) throw Error('Unexpected upstream version: '+path)
}
const wasm=core+'/dist/index.js';
let source=fs.readFileSync(wasm,'utf8');
if(!source.includes('/* WA_CF_WASM */')){
 const old='var __wasmSimdActive = initializeWasm(resolveWasm);';
 if(!source.includes(old)) throw Error('WASM patch anchor missing');
 source=source.replace(old,'/* WA_CF_WASM */\nimport cfWasm from "./wasm/nosimd.wasm";\ninitSync({ module: cfWasm });\nvar __wasmSimdActive = false;');
 fs.writeFileSync(wasm,source);
}
const client=base+'/lib/Socket/Client/websocket.js';
const original=fs.readFileSync(client,'utf8');
if(!original.includes('/* WA_CF_SOCKET */')&&!original.includes("import WebSocket from 'ws'"))throw Error('Socket patch anchor missing');
fs.writeFileSync(client,fs.readFileSync('scripts/websocket-adapter.js','utf8'));
console.log('Pinned patches applied');
