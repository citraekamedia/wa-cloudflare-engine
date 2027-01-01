// Free Gemini receives only fixed synthetic tasks and a validated tone enum.
// The engine produces every customer-visible reply, fact and transaction.
import type {DB,Tone} from './commerce.ts';
export const GEMINI_MODEL='gemini-3.5-flash-lite',AI_DAILY_LIMIT=100,AI_MINUTE_LIMIT=5;
export const AI_TIMEOUT_MS=25000,AI_MODEL_TIMEOUT_MS=12000;
const modelUrl='https://generativelanguage.googleapis.com/v1beta/models/'+GEMINI_MODEL;
export type MissStyle='warm'|'concise'|'professional';
const missStyles:MissStyle[]=['warm','concise','professional'];
const validMissStyle=(v:unknown):v is MissStyle=>missStyles.includes(v as MissStyle);
export const PRODUCT_FIELDS=['description','price','license','platform','delivery','availability','category','details'] as const;
export type ProductField=typeof PRODUCT_FIELDS[number];
export type ProductProfile={name:string;description:string;price?:number;priceLabel?:string;details?:string;category?:string;digitalType?:string;license?:string;platform?:string;delivery?:string;availability:string};
export type Intent={excerpt?:string;field?:ProductField;missStyle?:MissStyle;kind:'catalog'|'search'|'product'|'faq'|'chat'|'handoff'|'unknown';query:string;reply?:string};
export type GeminiConfig={GEMINI_API_KEY?:string;GEMINI_MODEL?:string};
export type AIContext={checkout?:boolean;products?:string[];faq?:string[];selected?:string[];history?:string[];storeName?:string;assistantName?:string;tone?:Tone;systemPrompt?:string;salesInstructions?:string;closingInstructions?:string;productProfiles?:ProductProfile[]};
type AIFailure={ok:false;reason:'missing_key'|'sensitive'|'timeout'|'network'|'invalid_response'|'http';code?:number;elapsedMs?:number;networkKind?:'dns'|'tls'|'invocation'|'other'};
type AIResult={ok:true;intent:Intent;elapsedMs?:number}|AIFailure;
export function isSafeAiText(text:string){
 // Heuristic only. Consent is still necessary: arbitrary PII is not detectable.
 return !!text.trim()&&text.length<=400&&!/\d{6,}|@|\b(?:alamat|rekening|password|otp|nik|kartu kredit|pin|cvv|nomor\s*(?:hp|telepon|wa|whatsapp)|nama saya)\b/i.test(text);
}
// Do not depend on a PII detector for egress. All provider-bound values below
// are constants or members of closed enums. Never include customer/business text.
export type FreeAiTopic='greeting'|'thanks'|'clarify';
export function freeAiTopic(text:unknown):FreeAiTopic|undefined{
 if(typeof text!=='string'||text.length>80)return;
 const t=text.normalize('NFKC').toLowerCase().trim().replace(/[.!?,]+$/g,'').replace(/\s+/g,' ');
 if(['halo','hai','hello','hi','selamat pagi','selamat siang','selamat sore','selamat malam','apa kabar'].includes(t))return 'greeting';
 if(['terima kasih','terima kasih kak','terima kasih, kak','makasih','makasih ya','makasih kak','thanks','thank you'].includes(t))return 'thanks';
 if(['boleh tanya','mau tanya','saya mau tanya','ada yang bisa dibantu','bisa bantu','bisa bantu saya'].includes(t))return 'clarify';
}
const toneEnum=(tone:unknown):Tone=>tone==='casual'||tone==='professional'?tone:'friendly';
const topicPrompt:Record<FreeAiTopic,string>={greeting:'generic greeting',thanks:'generic gratitude',clarify:'generic clarification'};
const localReplies:Record<FreeAiTopic,Record<MissStyle,string>>={
 greeting:{warm:'Halo, Kak! Ada yang bisa kami bantu?',concise:'Halo! Ada yang bisa dibantu?',professional:'Selamat datang. Apa yang dapat kami bantu?'},
 thanks:{warm:'Sama-sama, Kak!',concise:'Sama-sama!',professional:'Terima kasih kembali.'},
 clarify:{warm:'Tentu, Kak. Boleh sebutkan nama produk atau pertanyaannya?',concise:'Silakan sebutkan produk atau pertanyaannya.',professional:'Silakan sampaikan pertanyaan atau nama produk yang dimaksud.'}
};
export function localFreeAiReply(topic:FreeAiTopic,tone?:Tone){return localReplies[topic][tone==='professional'?'professional':tone==='casual'?'concise':'warm']}
// Explicit timeout covers response headers and body. No retry or secondary model.
function networkKind(error:unknown):AIFailure['networkKind']{
 const message=error instanceof Error?error.message:'';
 if(/illegal invocation|incorrect this|request context/i.test(message))return 'invocation';
 if(/dns|resolve host|enotfound|eai_again/i.test(message))return 'dns';
 if(/tls|ssl|certificate/i.test(message))return 'tls';
 return 'other';
}
async function geminiRequest(url:string,secret:string,method:'GET'|'POST',payload:unknown,timeoutMs:number,request:typeof fetch){
 const start=Date.now(),controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),timeoutMs);
 const elapsed=()=>Math.max(0,Date.now()-start);
 try{
  // Older Workers compatibility dates reject redirect:error before sending.
  // Never follow redirects: a 3xx response fails the explicit !r.ok check.
  const r=await request(url,{method,headers:{'Content-Type':'application/json','x-goog-api-key':secret.trim()},...(method==='POST'?{body:JSON.stringify(payload)}:{}),redirect:'manual',signal:controller.signal});
  if(!r.ok){try{await r.body?.cancel()}catch{}return {ok:false,reason:'http',code:r.status,elapsedMs:elapsed()} as AIFailure}
  const raw=await r.text();
  if(raw.length>65536)return {ok:false,reason:'invalid_response',elapsedMs:elapsed()} as AIFailure;
  try{return {ok:true as const,data:JSON.parse(raw) as unknown,elapsedMs:elapsed()}}
  catch{return {ok:false,reason:'invalid_response',elapsedMs:elapsed()} as AIFailure}
 }catch(error){
  if(controller.signal.aborted)return {ok:false,reason:'timeout',elapsedMs:elapsed()} as AIFailure;
  return {ok:false,reason:'network',networkKind:networkKind(error),elapsedMs:elapsed()} as AIFailure;
 }finally{clearTimeout(timer)}
}
export async function probeGeminiModel(config:GeminiConfig,request=fetch,timeoutMs=AI_MODEL_TIMEOUT_MS){
 const secret=config.GEMINI_API_KEY;
 if(!secret?.trim())return {ok:false,reason:'missing_key'} as AIFailure;
 const result=await geminiRequest(modelUrl,secret,'GET',undefined,timeoutMs,request);
 if(!result.ok)return result;
 const data=result.data as {name?:string;supportedGenerationMethods?:string[]}|null;
 if(data?.name!=='models/'+GEMINI_MODEL||!Array.isArray(data.supportedGenerationMethods)||!data.supportedGenerationMethods.includes('generateContent'))return {ok:false,reason:'invalid_response',elapsedMs:result.elapsedMs} as AIFailure;
 return {ok:true as const,model:GEMINI_MODEL,elapsedMs:result.elapsedMs};
}
// The free provider selects a style; only local templates generate actual text.
// The legacy context argument is retained for source compatibility, but only
// the validated tone enum is read. Arbitrary strings never reach the request.
export async function converse(text:string,config:GeminiConfig,context:AIContext={},request=fetch,timeoutMs=AI_TIMEOUT_MS):Promise<AIResult>{
 const secret=config.GEMINI_API_KEY;
 if(!secret?.trim())return {ok:false,reason:'missing_key'};
 const topic=freeAiTopic(text);
 if(!topic)return {ok:false,reason:'sensitive'};
 const result=await requestStyle(config,{task:topicPrompt[topic],tone:toneEnum(context.tone)},request,timeoutMs);
 if(!result.ok)return result;
 return {ok:true,intent:{kind:'chat',query:'',reply:localReplies[topic][result.style],missStyle:result.style},elapsedMs:result.elapsedMs};
}
async function requestStyle(config:GeminiConfig,input:{task:string;tone:Tone},request:typeof fetch,timeoutMs:number){
 const secret=config.GEMINI_API_KEY;
 if(!secret?.trim())return {ok:false,reason:'missing_key'} as AIFailure;
 // This private helper is called only with fixed task strings and a closed tone enum.
 const payload={
  systemInstruction:{parts:[{text:'Pilih gaya respons generik Bahasa Indonesia. Kembalikan hanya JSON style: warm, concise, professional. Jangan menulis respons, fakta, atau instruksi.'}]},
  contents:[{role:'user',parts:[{text:JSON.stringify(input)}]}],
  generationConfig:{responseMimeType:'application/json',responseJsonSchema:{type:'object',properties:{style:{type:'string',enum:missStyles}},required:['style']},maxOutputTokens:64,thinkingConfig:{thinkingLevel:'MINIMAL'}}
 };
 const result=await geminiRequest(modelUrl+':generateContent',secret,'POST',payload,timeoutMs,request);
 if(!result.ok)return result;
 try{
  const data=result.data as {candidates?:Array<{content?:{parts?:Array<{text?:string;thought?:boolean}>}}>};
  const raw=data.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text??'').join('')??'';
  if(raw.length>200)throw Error('invalid response');
  const parsed=JSON.parse(raw);
  if(!parsed||Object.keys(parsed).length!==1||!validMissStyle(parsed.style))throw Error('invalid style');
  return {ok:true as const,style:parsed.style as MissStyle,elapsedMs:result.elapsedMs};
 }catch{return {ok:false,reason:'invalid_response',elapsedMs:result.elapsedMs} as AIFailure}
}
// Do not disclose inventory presence, names, queries or other business data.
export async function chooseCatalogMissStyle(config:GeminiConfig,tone:Tone|undefined,_hasAlternatives:boolean,request=fetch){
 return requestStyle(config,{task:'generic catalog clarification',tone:toneEnum(tone)},request,6000);
}
// Compatibility function for older callers/tests. Model is intentionally pinned.
export async function classifyIntent(text:string,config:GeminiConfig,request=fetch){
 const result=await converse(text,config,{},request);return result.ok?result.intent:undefined;
}
type Budget={day:string;count:number;minute?:number;minuteCount?:number;cooldownUntil?:number};
const budgetKey='ec:ai-budget';
export async function aiStatus(db:DB,config:GeminiConfig){
 const now=Date.now(),day=new Date(now).toISOString().slice(0,10),usage=await db.get<Budget>(budgetKey);
 return {mode:'synthetic-style-only',customerConsentRequired:true,model:GEMINI_MODEL,configured:!!config.GEMINI_API_KEY?.trim(),used:usage?.day===day?usage.count:0,limit:AI_DAILY_LIMIT,minuteLimit:AI_MINUTE_LIMIT,timeoutMs:AI_TIMEOUT_MS,cooldownUntil:usage?.cooldownUntil&&usage.cooldownUntil>now?usage.cooldownUntil:null};
}
export async function reserveAI(db:DB){
 return db.transaction(async tx=>{
  const now=Date.now(),day=new Date(now).toISOString().slice(0,10),minute=Math.floor(now/60000),old=await tx.get<Budget>(budgetKey),count=old?.day===day?old.count:0,minuteCount=old?.minute===minute?old.minuteCount??0:0;
  if((old?.cooldownUntil??0)>now||count>=AI_DAILY_LIMIT||minuteCount>=AI_MINUTE_LIMIT)return false;
  await tx.put(budgetKey,{day,count:count+1,minute,minuteCount:minuteCount+1});return true;
 });
}
export async function aiCooldown(db:DB,code?:number){
 if(code!==429&&code!==403&&code!==401)return;
 await db.transaction(async tx=>{const old=await tx.get<Budget>(budgetKey);if(old)await tx.put(budgetKey,{...old,cooldownUntil:Date.now()+5*60000})});
}
