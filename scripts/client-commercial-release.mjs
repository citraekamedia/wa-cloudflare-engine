// Detached Ed25519 signature for a reviewed source ZIP + actual notice evidence.
// No keys generated, network, publish, deploy, or commercial authorization.
import {createPublicKey,createPrivateKey,sign,verify} from 'node:crypto';
import {realpathSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {readCommercialArchive,matchClientArchiveToMaster} from './client-archive.mjs';
import {sha256,jsonBytes} from './client-sbom.mjs';
import {readPrivateReviewFile,writePrivateReviewFile,verifyNoticeReport,MAX_NOTICE_REPORT} from './client-notices.mjs';
const defaultRoot=fileURLToPath(new URL('../',import.meta.url));
const FIELDS=['schema','kind','version','storageEpoch','masterCommit','masterInventoryDigest','workerName','clientInventoryDigest','archiveBytes','archiveSha256','lockSha256','sbomSha256','noticesIndexSha256','noticeReportSha256','upstreamEvidenceSha256','nativeSbomSha256','upstreamNoticesSha256','keyFingerprint'];
const fail=()=>{throw Error('Commercial signature review failed');};
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)&&!/^0+$/.test(v);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&isDeepStrictEqual(Object.keys(o).sort(),[...keys].sort());
const actions={commercialClearance:false,canDeploy:false,canPublish:false,canMerge:false,canTag:false,reviewRequired:true};
function canonical(v){
 if(!exact(v,FIELDS)||v.schema!==2||v.kind!=='wa-cloudflare-commercial-review'||typeof v.version!=='string'||!/^\d+\.\d+\.\d+$/.test(v.version)||!Number.isSafeInteger(v.storageEpoch)||v.storageEpoch<1||!/^wa-client-[a-z0-9-]+$/.test(v.workerName)||!Number.isSafeInteger(v.archiveBytes)||v.archiveBytes<22||v.archiveBytes>36*1024*1024||!hex(v.masterCommit,40)||FIELDS.filter(k=>/Digest$|Sha256$|Fingerprint$/.test(k)).some(k=>!hex(v[k],64)))fail();
 return Buffer.from(JSON.stringify(['wa-cloudflare-engine/commercial-review/v2',...FIELDS.map(k=>v[k])]));
}
export function publicFingerprint(key){if(key.asymmetricKeyType!=='ed25519')fail();return sha256(key.export({type:'spki',format:'der'}))}
function publicKey(pem){
 if(!/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\r?\n?$/.test(pem.toString('utf8')))fail();
 const key=createPublicKey(pem);publicFingerprint(key);return key;
}
function candidate(a,notice,keyFingerprint){
 return {schema:2,kind:'wa-cloudflare-commercial-review',version:a.sourceVersion,storageEpoch:a.storageEpoch,masterCommit:a.sourceCommit,masterInventoryDigest:a.masterInventoryDigest,workerName:a.workerName,clientInventoryDigest:a.inventoryDigest,archiveBytes:a.archiveBytes,archiveSha256:a.archiveSha256,lockSha256:a.lockSha256,sbomSha256:a.sbomSha256,noticesIndexSha256:a.noticesIndexSha256,noticeReportSha256:notice.noticeReportSha256,upstreamEvidenceSha256:a.upstreamEvidenceSha256,nativeSbomSha256:a.nativeSbomSha256,upstreamNoticesSha256:a.upstreamNoticesSha256,keyFingerprint};
}
function inspect(archivePath,noticeBytes,expected){
 const {result:a,lockBytes,sourceMappedPaths}=readCommercialArchive(archivePath,expected),notice=verifyNoticeReport(noticeBytes,lockBytes);
 const sourceMappedLegalTextGaps=notice.gaps.missingLegalText.filter(p=>sourceMappedPaths.includes(p)),unmappedLegalTextGaps=notice.gaps.missingLegalText.filter(p=>!sourceMappedPaths.includes(p));
 if(notice.missingRequired||notice.metadataMismatches||unmappedLegalTextGaps.length)fail();
 return {a,notice:{...notice,sourceMappedLegalTextGaps,unmappedLegalTextGaps}};
}
export function signCommercialReview({archivePath,archiveSha256,noticeBytes,privatePem,expectedFingerprint,root=defaultRoot}){
 if(!hex(archiveSha256,64)||!hex(expectedFingerprint,64)||!/^-----BEGIN PRIVATE KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PRIVATE KEY-----\r?\n?$/.test(privatePem.toString('utf8')))fail();
 const key=createPrivateKey(privatePem),fingerprint=publicFingerprint(createPublicKey(key));if(fingerprint!==expectedFingerprint)fail();
 // Match exact reviewed master commit and inventory before signing. Verify bytes from
 // the second read against the same independently supplied digest to prevent substitution.
 const matched=matchClientArchiveToMaster(archivePath,archiveSha256,root);
 const {a,notice}=inspect(archivePath,noticeBytes,archiveSha256);
 if(matched.sourceCommit!==a.sourceCommit||matched.masterInventoryDigest!==a.masterInventoryDigest||matched.inventoryDigest!==a.inventoryDigest||notice.missingRequired>0)fail();
 const payload=candidate(a,notice,fingerprint);
 return jsonBytes({...payload,signature:sign(null,canonical(payload),key).toString('base64')});
}
export function verifyCommercialReview({archivePath,noticeBytes,manifestBytes,publicPem,expectedFingerprint,expectedArchiveSha256}){
 if(!Buffer.isBuffer(manifestBytes)||manifestBytes.length>16384||!hex(expectedFingerprint,64))fail();
 const m=JSON.parse(manifestBytes);
 if(!exact(m,[...FIELDS,'signature'])||!manifestBytes.equals(jsonBytes(m)))fail();
 const {signature,...payload}=m,key=publicKey(publicPem),fingerprint=publicFingerprint(key);
 if(fingerprint!==expectedFingerprint||payload.keyFingerprint!==fingerprint||typeof signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(signature))fail();
 const sig=Buffer.from(signature,'base64');if(sig.length!==64||sig.toString('base64')!==signature||!verify(null,canonical(payload),key,sig))fail();
 if(expectedArchiveSha256!==undefined&&payload.archiveSha256!==expectedArchiveSha256)fail();
 const {a,notice}=inspect(archivePath,noticeBytes,payload.archiveSha256);
 if(!isDeepStrictEqual(candidate(a,notice,fingerprint),payload)||notice.missingRequired>0)fail();
 return {...payload,signatureVerified:true,signatureEvidenceDigest:sha256(manifestBytes),noticeSummary:notice,sourceMatchedMaster:false,...actions};
}
export function runCommercialSignature(args,root=defaultRoot,out=console.log){
 root=realpathSync(root);
 let result;
 if(args.length===7&&args[0]==='--sign'){
  const [,archivePath,archiveSha256,noticePath,keyPath,expectedFingerprint,destination]=args;
  const noticeBytes=readPrivateReviewFile(noticePath,root,MAX_NOTICE_REPORT),privatePem=readPrivateReviewFile(keyPath,root,16384,{privateKey:true});
  try{
   const bytes=signCommercialReview({archivePath,archiveSha256,noticeBytes,privatePem,expectedFingerprint,root});
   // Self-verify with derived key before saving any output.
   const publicPem=createPublicKey(createPrivateKey(privatePem)).export({type:'spki',format:'pem'});
   result=verifyCommercialReview({archivePath,noticeBytes,manifestBytes:bytes,publicPem,expectedFingerprint,expectedArchiveSha256:archiveSha256});
   writePrivateReviewFile(destination,root,bytes);result={...result,sourceMatchedMaster:true,status:'signed-review-only'};
  }finally{privatePem.fill(0)}
 }else if(args.length===6&&args[0]==='--verify'){
  const [,archivePath,noticePath,manifestPath,keyPath,expectedFingerprint]=args;
  result={...verifyCommercialReview({archivePath,noticeBytes:readPrivateReviewFile(noticePath,root,MAX_NOTICE_REPORT),manifestBytes:readPrivateReviewFile(manifestPath,root,16384),publicPem:readPrivateReviewFile(keyPath,root,16384),expectedFingerprint}),status:'signature-verified-review-only'};
 }else fail();
 out(JSON.stringify(result,null,2));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{runCommercialSignature(process.argv.slice(2))}catch{console.error('Commercial signature rejected. Check exact ZIP, notices, trusted Ed25519 fingerprint and private paths. No release authorized.');process.exitCode=1}
}
