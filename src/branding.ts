// Public display metadata only. Never accept secrets or HTML.
export type ClientBranding={name:string;owner:string;mark:string};
export const defaultBranding:Readonly<ClientBranding>=Object.freeze({name:'WA Chatbot AI Sales Assistant',owner:'Citra Eka Media',mark:'WA'});
function publicLabel(value:unknown){
 if(typeof value!=='string')throw Error('Branding tidak valid');
 const v=value.trim();
 if(!v||v.length>60||!/[\p{L}\p{N}]/u.test(v)||!/^[\p{L}\p{M}\p{N} .,&'’()_+-]+$/u.test(v))throw Error('Branding harus berupa teks publik 1–60 karakter');
 return v;
}
export function validateBranding(input:unknown):ClientBranding{
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Branding tidak valid');
 const v=input as Record<string,unknown>;
 if(Object.keys(v).sort().join(',')!=='mark,name,owner'||typeof v.mark!=='string'||!/^[A-Z0-9]{1,3}$/.test(v.mark))throw Error('Gunakan inisial 1–3 huruf kapital atau angka');
 return {name:publicLabel(v.name),owner:publicLabel(v.owner),mark:v.mark};
}
export function brandingFromEnv(env:{BRAND_NAME?:string;BRAND_OWNER?:string;BRAND_MARK?:string}):ClientBranding{
 try{return validateBranding({name:env.BRAND_NAME??defaultBranding.name,owner:env.BRAND_OWNER??defaultBranding.owner,mark:env.BRAND_MARK??defaultBranding.mark})}
 catch{return {...defaultBranding}}
}
const escaped:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const escapeText=(value:string)=>value.replace(/[&<>"']/g,m=>escaped[m]);
export function renderBranding(html:string,input:unknown){
 let b:ClientBranding;try{b=validateBranding(input)}catch{return html}
 const name=escapeText(b.name),owner=escapeText(b.owner),mark=escapeText(b.mark);
 return html.replace('<title>WA Chatbot AI Sales Assistant</title>',()=>'<title>'+name+'</title>')
 .replace('<strong>WA Chatbot AI Sales Assistant</strong>',()=>'<strong>'+name+'</strong>')
 .replace('<span class="logo">WA</span>',()=>'<span class="logo">'+mark+'</span>')
 .replace('<strong>Citra Eka Media</strong><small>© 2026 Citra Eka Media</small>',()=>'<strong>'+owner+'</strong><small>© 2026 '+owner+'</small>')
 .replace('<footer>WA Chatbot AI Sales Assistant</footer>',()=>'<footer>'+name+'</footer>');
}
