// Manual shipping domain: no external API or paid service.
export type FulfillmentMethod='delivery'|'pickup'|'cod';
export type ProductFulfillment={delivery?:boolean;pickup?:boolean;cod?:boolean};
export type FulfillmentSelection={method:FulfillmentMethod;address?:ShippingAddress};
export type FulfillmentChoice={method:FulfillmentMethod;basis:string};
// Customer-facing label: the customer pays the delivery charge on arrival, not the product invoice.
export function fulfillmentMethodLabel(method:FulfillmentMethod):string{return ({delivery:'Kirim ke Alamat',pickup:'Ambil Sendiri',cod:'Ongkir Bayar Di Tempat'} as const)[method];}
// Pickup and COD never ask the customer to quote, approve, or pay a shipping fee.
export function availableFulfillment(methods:ProductFulfillment):FulfillmentMethod[]{
 const result:FulfillmentMethod[]=[];
 if(methods.delivery!==false)result.push('delivery');
 if(methods.pickup===true)result.push('pickup');
 if(methods.cod===true)result.push('cod');
 return result;
}
export function validateFulfillment(method:unknown,allowed:readonly FulfillmentMethod[],address?:unknown):FulfillmentSelection{
 if(method!=='delivery'&&method!=='pickup'&&method!=='cod')throw Error('Pilih pengiriman yang valid');
 if(!allowed.includes(method))throw Error('Metode pengiriman tidak tersedia untuk produk ini');
 if(method==='delivery'||method==='cod')return {method,address:shippingAddress(address)};
 return {method:'pickup'};
}
export function fulfillmentNeedsShippingQuote(method:FulfillmentMethod){return method==='delivery';}
export function fulfillmentInvoiceShippingFee(method:FulfillmentMethod){return method==='delivery'?undefined:0;}
export type ShippingAddress={recipient:string;phone:string;address:string;district:string;city:string;province:string;postalCode:string};
export type ShippingBasis={items:{productId:string;quantity:number;unitPrice:number}[];cartUpdatedAt:number;moduleRevision:number};
export type ShippingRequest={id:string;customerId:string;address:ShippingAddress;basis:string;createdAt:number;updatedAt:number;offer?:{courier:string;fee:number;estimate:string;token:string;expiresAt:number}};
export function shippingAddress(value:unknown):ShippingAddress{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Alamat tidak valid');
 const input=value as Record<string,unknown>;
 const field=(k:string,min:number,max:number)=>{const v=input[k];if(typeof v!=='string'||v.trim().length<min||v.trim().length>max||/[\x00-\x1f\x7f]/.test(v))throw Error('Lengkapi '+k);return v.trim();};
 const recipient=field('recipient',2,100),phone=field('phone',8,20),address=field('address',8,500),district=field('district',2,100),city=field('city',2,100),province=field('province',2,100),postalCode=field('postalCode',5,5);
 if(!/^\+?\d{8,16}$/.test(phone)||!/^\d{5}$/.test(postalCode))throw Error('Nomor telepon atau kode pos tidak valid');
 return {recipient,phone,address,district,city,province,postalCode};
}
export function shippingBasis(value:ShippingBasis):string{
 return JSON.stringify([value.moduleRevision,value.cartUpdatedAt,[...value.items].sort((a,b)=>a.productId.localeCompare(b.productId)).map(i=>[i.productId,i.quantity,i.unitPrice])]);
}
export function requiresShipping(modules:readonly (string|undefined)[]):boolean{return modules.some(m=>m==='retail'||m==='restaurant');}
export function newShippingRequest(customerId:string,address:unknown,basis:ShippingBasis,now=Date.now()):ShippingRequest{
 return {id:crypto.randomUUID(),customerId,address:shippingAddress(address),basis:shippingBasis(basis),createdAt:now,updatedAt:now};
}
export function offerShipping(request:ShippingRequest,input:{courier:unknown;fee:unknown;estimate?:unknown},now=Date.now()):ShippingRequest{
 if(typeof input.courier!=='string'||!input.courier.trim()||input.courier.length>100||/[\x00-\x1f\x7f]/.test(input.courier))throw Error('Ekspedisi tidak valid');
 if(typeof input.fee!=='number'||!Number.isSafeInteger(input.fee)||input.fee<0||input.fee>100000000)throw Error('Ongkir tidak valid');
 const estimate=input.estimate??'';
 if(typeof estimate!=='string'||estimate.length>100||/[\x00-\x1f\x7f]/.test(estimate))throw Error('Estimasi tidak valid');
 return {...request,updatedAt:now,offer:{courier:input.courier.trim(),fee:input.fee,estimate:estimate.trim(),token:crypto.randomUUID(),expiresAt:now+24*60*60*1000}};
}
export function acceptedShipping(request:ShippingRequest|undefined,customerId:string,basis:ShippingBasis,token:string,now=Date.now()){
 if(!request||request.customerId!==customerId||request.basis!==shippingBasis(basis)||!request.offer||request.offer.token!==token||request.offer.expiresAt<=now)throw Error('Penawaran ongkir tidak berlaku; cek ulang ongkir');
 return {address:request.address,courier:request.offer.courier,fee:request.offer.fee,estimate:request.offer.estimate,requestId:request.id};
}
export function shippingTotal(subtotal:number,fee:number):number{
 if(!Number.isSafeInteger(subtotal)||subtotal<0||!Number.isSafeInteger(fee)||fee<0||!Number.isSafeInteger(subtotal+fee))throw Error('Total tidak valid');
 return subtotal+fee;
}
