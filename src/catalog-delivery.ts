// A media submission replaces the redundant summary. Only fall back before
// any message has been attempted; an uncertain relay is not retried.
export type MediaOutcome='not_sent'|'submitted'|'uncertain';
export async function deliverCatalogReply(text:string,hasMedia:boolean,sendMedia:()=>Promise<MediaOutcome>,sendText:(text:string)=>Promise<void>){
 const outcome=hasMedia?await sendMedia():'not_sent';
 if(outcome==='not_sent'){await sendText(text);return 'text' as const}
 return outcome;
}
