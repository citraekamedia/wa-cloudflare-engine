import {test} from 'node:test';
import assert from 'node:assert/strict';
import {effectivePrice} from '../src/pricing.ts';
test('legacy price, percent, nominal and promo boundaries',()=>{
 const p={price:100000,discountType:'percent' as const,discountValue:20,promoStart:100,promoEnd:200};
 assert.equal(effectivePrice({price:100000}),100000);
 assert.equal(effectivePrice(p,99),100000);
 assert.equal(effectivePrice(p,100),80000);
 assert.equal(effectivePrice(p,199),80000);
 assert.equal(effectivePrice(p,200),100000);
 assert.equal(effectivePrice({...p,discountType:'amount',discountValue:15000},150),85000);
 assert.equal(effectivePrice({...p,priceMode:'ask'},150),100000);
});
