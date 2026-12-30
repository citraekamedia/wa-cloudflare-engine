import {generationMatches} from './session-reset.ts';
// Compare the actual durable representation, not an in-memory guess. Never
// skip a changed key, and never allow a retired auth generation to write.
export async function persistChangedAuth(storage:DurableObjectStorage,generation:string,entries:()=>Iterable<[string,string|null]>){
 return storage.transaction(async tx=>{
  if(!await generationMatches(tx,generation))return 0;
  let avoided=0;
  for(const [key,next] of entries()){
   const previous=await tx.get<string>(key);
   if(next===null){
    if(previous===undefined)avoided++;else await tx.delete(key);
   }else if(previous===next)avoided++;else await tx.put(key,next);
  }
  return avoided;
 });
}
