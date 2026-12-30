import {test} from 'node:test';
import assert from 'node:assert/strict';
import {incomingText,catalogButtonText,isCatalogRequest} from '../src/incoming-text.ts';
test('ordinary catalog commands are independent of malformed interactive payload',()=>{
 assert.equal(incomingText({conversation:'KATALOG FOTO'}),'KATALOG FOTO');
 assert.equal(incomingText({extendedTextMessage:{text:'KATALOG FOTO'},interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:'{'}}}),'KATALOG FOTO');
 assert.equal(incomingText({ephemeralMessage:{message:{conversation:'KATALOG FOTO'}}}),'KATALOG FOTO');
 assert.equal(incomingText({interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:'{'}}}),undefined);
 assert.equal(isCatalogRequest('KATALOG FOTO'),true);
});
test('only our bounded catalog actions are read from native responses',()=>{
 const id='waec:add:'+'a'.repeat(32)+':2';
 const msg=(paramsJson:string)=>({interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson}}});
 assert.equal(catalogButtonText(msg(JSON.stringify({id}))),id);
 assert.equal(catalogButtonText(msg(JSON.stringify({id:'unrelated'}))),undefined);
 assert.equal(catalogButtonText(msg(' '.repeat(2049))),undefined);
 assert.equal(incomingText({ephemeralMessage:{message:msg(JSON.stringify({id}))}}),id);
});
