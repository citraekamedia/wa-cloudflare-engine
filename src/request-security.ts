// Request limits are applied while streaming, even without Content-Length.
export class BodyLimitError extends Error{}
export async function boundedText(req:Request,max:number){
 const declared=req.headers.get('Content-Length');
 if(declared!==null&&Number(declared)>max)throw new BodyLimitError('File terlalu besar');
 if(!req.body)return '';
 const reader=req.body.getReader(),decoder=new TextDecoder();let bytes=0,text='';
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>max){try{await reader.cancel()}catch{}throw new BodyLimitError('File terlalu besar');}text+=decoder.decode(value,{stream:true});}return text+decoder.decode();}
 finally{reader.releaseLock()}
}
// Apply privacy and framing protections to public and authenticated responses.
export function secureResponse(response:Response){
 const headers=new Headers(response.headers);
 headers.set('Cache-Control','no-store');headers.set('X-Content-Type-Options','nosniff');headers.set('Referrer-Policy','no-referrer');headers.set('X-Frame-Options','DENY');headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
 if(!headers.has('Content-Security-Policy'))headers.set('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}

// Fixed-size digest comparison avoids early exit on a matching token prefix.
// Do not log credentials, and do not allocate storage for failed requests.
export async function validBearer(header:string|null,token:string){
 if(!header||!header.startsWith('Bearer ')||header.length!==token.length+7)return false;
 const encoder=new TextEncoder();
 const [actual,expected]=await Promise.all([crypto.subtle.digest('SHA-256',encoder.encode(header.slice(7))),crypto.subtle.digest('SHA-256',encoder.encode(token))]);
 const a=new Uint8Array(actual),b=new Uint8Array(expected);let diff=0;
 for(let j=0;j<a.length;j++)diff|=a[j]^b[j];
 return diff===0;
}
