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
const media=base+'/lib/Utils/messages-media.js';
let mediaSource=fs.readFileSync(media,'utf8');
if(!mediaSource.includes('/* WA_CF_MEDIA */')){
 const detector="const hasNodeHttpClient = () => typeof process !== 'undefined' && !!process.versions?.node && typeof globalThis.Deno === 'undefined';";
 const stream="body: Readable.toWeb(createReadStream(filePath)),";
 if(!mediaSource.includes(detector)||!mediaSource.includes(stream))throw Error('Media patch anchor missing');
 mediaSource=mediaSource.replace(detector,'/* WA_CF_MEDIA */ const hasNodeHttpClient = () => false;');
 mediaSource=mediaSource.replace(stream,'body: await (async()=>{const stat=await fs.stat(filePath);if(stat.size>1024*1024)throw Error("Cloudflare media size limit");return fs.readFile(filePath)})(),');
 fs.writeFileSync(media,mediaSource);
}
