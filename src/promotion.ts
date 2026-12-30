// Pure promotion pricing helpers. Dates are UTC epoch milliseconds.
export type Promotion={id:string;kind:'percent'|'nominal';value:number;startsAt?:number;endsAt?:number;quota?:number;used:number};
export type PromotionProduct={price:number;priceMode?:string;promotion?:Promotion};
export function validPromotion(p:unknown,price:number):p is Promotion{
 if(!p||typeof p!=='object')return false;
 const x=p as Promotion;
 const integer=(n:unknown,min:number,max:number)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
 return typeof x.id==='string'&&x.id.length>0&&x.id.length<=80&&
 (x.kind==='percent'?integer(x.value,1,100):x.kind==='nominal'&&integer(x.value,1,price))&&
 (x.startsAt===undefined||integer(x.startsAt,0,8640000000000000))&&
 (x.endsAt===undefined||integer(x.endsAt,0,8640000000000000))&&
 (x.startsAt===undefined||x.endsAt===undefined||x.startsAt<x.endsAt)&&
 (x.quota===undefined||integer(x.quota,1,1000000))&&integer(x.used,0,Number.MAX_SAFE_INTEGER);
}
export function promotionPrice(p:PromotionProduct,quantity=1,now=Date.now()){
 const promo=p.promotion;
 const active=!!promo&&p.priceMode!=='ask'&&p.priceMode!=='from'&&validPromotion(promo,p.price)&&
 (promo.startsAt===undefined||now>=promo.startsAt)&&(promo.endsAt===undefined||now<promo.endsAt)&&
 (promo.quota===undefined||promo.quota-promo.used>=quantity);
 const discount=active&&promo?Math.min(p.price,promo.kind==='percent'?Math.round(p.price*promo.value/100):promo.value):0;
 return {originalPrice:p.price,unitPrice:p.price-discount,discount,...(discount&&promo?{promotionId:promo.id}:{})};
}
