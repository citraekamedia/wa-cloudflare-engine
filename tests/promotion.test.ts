import {test} from 'node:test';
import assert from 'node:assert/strict';
import {promotionPrice,validPromotion,type Promotion} from '../src/promotion.ts';
const promotion:Promotion={id:'promo-1',kind:'percent',value:20,startsAt:100,endsAt:200,quota:20,used:2};
test('percentage discount applies only within period and quota',()=>{
 const p={price:1500000,promotion};
 assert.equal(promotionPrice(p,1,99).unitPrice,1500000);
 assert.equal(promotionPrice(p,1,100).unitPrice,1200000);
 assert.equal(promotionPrice(p,18,199).unitPrice,1200000);
 assert.equal(promotionPrice(p,19,199).unitPrice,1500000);
 assert.equal(promotionPrice(p,1,200).unitPrice,1500000);
});
test('nominal discounts cannot exceed original price',()=>{
 assert.equal(validPromotion({...promotion,kind:'nominal',value:101},100),false);
 assert.equal(promotionPrice({price:100,promotion:{...promotion,kind:'nominal',value:25}},1,150).unitPrice,75);
});
test('legacy products and nonfixed prices remain unchanged',()=>{
 assert.equal(promotionPrice({price:100},1,150).unitPrice,100);
 assert.equal(promotionPrice({price:100,priceMode:'from',promotion},1,150).unitPrice,100);
});
