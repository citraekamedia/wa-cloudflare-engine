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

test('quantity buttons parse bounded IDs, wrapped or legacy responses remain supported',()=>{
 const base='waec:add:'+'a'.repeat(32)+':1',id=base+':3';
 const native={interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify({id})}}};
 assert.equal(incomingText({viewOnceMessage:{message:native}}),id);
 assert.equal(incomingText({buttonsResponseMessage:{selectedButtonId:id}}),id);
 assert.equal(catalogButtonText({interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify({id:base+':4'})}}}),undefined);
 assert.equal(isCatalogRequest('KATALOG TEKS'),true);
});

test('digital demo and buy buttons decode only bounded selection IDs',()=>{
 const base='a'.repeat(32);
 for(const action of ['buy','demo']){
  const id='waec:'+action+':'+base+':1';
  assert.equal(catalogButtonText({buttonsResponseMessage:{selectedButtonId:id}}),id);
  assert.equal(catalogButtonText({buttonsResponseMessage:{selectedButtonId:id+':2'}}),undefined);
 }
});
