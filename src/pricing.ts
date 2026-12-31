export type DiscountType='none'|'percent'|'amount';
export type Pricing={price:number;priceMode?:string;discountType?:DiscountType;discountValue?:number;promoStart?:number;promoEnd?:number};
export function effectivePrice(p:Pricing,now=Date.now()):number{
 if(p.priceMode==='ask'||(p.promoStart&&now<p.promoStart)||(p.promoEnd&&now>=p.promoEnd))return p.price;
 const v=p.discountValue??0;
 if(!Number.isSafeInteger(v)||v<=0)return p.price;
 const discount=p.discountType==='percent'&&v<=100?Math.round(p.price*v/100):p.discountType==='amount'&&v<=p.price?v:0;
 return Math.max(0,p.price-discount);
}
