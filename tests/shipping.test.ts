import {test} from 'node:test';
import assert from 'node:assert/strict';
import {shippingAddress,shippingBasis,requiresShipping,newShippingRequest,offerShipping,acceptedShipping,shippingTotal} from '../src/shipping.ts';
const address={recipient:'Budi',phone:'081234567890',address:'Jalan Contoh nomor 10',district:'Kuta Alam',city:'Banda Aceh',province:'Aceh',postalCode:'23111'};
const basis={moduleRevision:1,cartUpdatedAt:100,items:[{productId:'p1',quantity:2,unitPrice:150000}]};
test('retail and mixed carts require shipping, digital only does not',()=>{
 assert.equal(requiresShipping(['digital']),false);
 assert.equal(requiresShipping(['digital','retail']),true);
});
test('validates shipping address',()=>{
 assert.deepEqual(shippingAddress(address),address);
 assert.throws(()=>shippingAddress({...address,postalCode:'123'}));
 assert.throws(()=>shippingAddress({...address,phone:'invalid'}));
 assert.throws(()=>shippingAddress({...address,address:''}));
});
test('manual quote is bound to customer, cart revision and expiry',()=>{
 const r=newShippingRequest('customer1',address,basis,1000);
 const q=offerShipping(r,{courier:'JNE REG',fee:25000},2000);
 const token=q.offer!.token;
 assert.equal(acceptedShipping(q,'customer1',basis,token,3000).fee,25000);
 assert.throws(()=>acceptedShipping(q,'customer2',basis,token,3000));
 assert.throws(()=>acceptedShipping(q,'customer1',{...basis,cartUpdatedAt:101},token,3000));
 assert.throws(()=>acceptedShipping(q,'customer1',{...basis,items:[{...basis.items[0],unitPrice:200000}]},token,3000));
 assert.throws(()=>acceptedShipping(q,'customer1',basis,'wrong',3000));
 assert.throws(()=>acceptedShipping(q,'customer1',basis,token,q.offer!.expiresAt));
 assert.throws(()=>acceptedShipping(r,'customer1',basis,token,3000));
 const updated=offerShipping(q,{courier:'POS',fee:20000},3000);
 assert.throws(()=>acceptedShipping(updated,'customer1',basis,token,4000));
});
test('validates amounts and permits explicitly free shipping',()=>{
 const r=newShippingRequest('customer1',address,basis,1000);
 assert.equal(offerShipping(r,{courier:'Gratis',fee:0}).offer!.fee,0);
 for(const fee of [-1,1.5,NaN,Infinity,'25000'])assert.throws(()=>offerShipping(r,{courier:'JNE',fee}));
 assert.equal(shippingTotal(300000,25000),325000);
 assert.throws(()=>shippingTotal(Number.MAX_SAFE_INTEGER,1));
 assert.throws(()=>shippingTotal(100,-1));
});
test('basis is independent of line ordering',()=>{
 const items=[...basis.items,{productId:'p2',quantity:1,unitPrice:10}];
 assert.equal(shippingBasis({...basis,items}),shippingBasis({...basis,items:[...items].reverse()}));
});


import {availableFulfillment,validateFulfillment,fulfillmentNeedsShippingQuote,fulfillmentInvoiceShippingFee,fulfillmentMethodLabel} from '../src/shipping.ts';
test('restaurant and retail both require a quote only for delivery flow',()=>{
 assert.equal(requiresShipping(['restaurant']),true);
 assert.equal(requiresShipping(['retail','digital']),true);
 assert.equal(requiresShipping(['digital']),false);
});
test('pickup creates a selection without address or shipping fee confirmation',()=>{
 const allowed=availableFulfillment({delivery:true,pickup:true,cod:true});
 assert.deepEqual(allowed,['delivery','pickup','cod']);
 assert.deepEqual(validateFulfillment('pickup',allowed),{method:'pickup'});
 assert.equal(fulfillmentNeedsShippingQuote('pickup'),false);
 assert.equal(fulfillmentInvoiceShippingFee('pickup'),0);
});
test('COD requires destination address but never requests shipping quote or fee confirmation',()=>{
 const allowed=availableFulfillment({delivery:true,pickup:true,cod:true});
 const selected=validateFulfillment('cod',allowed,address);
 assert.equal(selected.method,'cod');
 assert.deepEqual(selected.address,address);
 assert.equal(fulfillmentNeedsShippingQuote('cod'),false);
 assert.equal(fulfillmentInvoiceShippingFee('cod'),0);
});
test('disabled fulfillment choices cannot be selected',()=>{
 const allowed=availableFulfillment({delivery:true,pickup:false,cod:false});
 assert.deepEqual(allowed,['delivery']);
 assert.throws(()=>validateFulfillment('pickup',allowed));
 assert.throws(()=>validateFulfillment('cod',allowed,address));
});

test('customer-facing fulfillment labels use the requested wording',()=>{
 assert.equal(fulfillmentMethodLabel('delivery'),'Kirim ke Alamat');
 assert.equal(fulfillmentMethodLabel('pickup'),'Ambil Sendiri');
 assert.equal(fulfillmentMethodLabel('cod'),'Ongkir Bayar Di Tempat');
});

test('per-product fulfillment settings expose only enabled physical methods',()=>{
 assert.deepEqual(availableFulfillment({delivery:true,pickup:true,cod:true}),['delivery','pickup','cod']);
 assert.deepEqual(availableFulfillment({delivery:false,pickup:true,cod:true}),['pickup','cod']);
 assert.deepEqual(availableFulfillment({delivery:true,pickup:false,cod:false}),['delivery']);
 assert.deepEqual(availableFulfillment({delivery:false,pickup:false,cod:false}),[]);
});
