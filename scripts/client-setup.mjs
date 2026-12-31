// Dedicated setup wizard: public branding, local preview/exclusive save only.
import {readFileSync,writeFileSync} from 'node:fs';
import {createInterface} from 'node:readline/promises';
import {pathToFileURL} from 'node:url';
import {dedicatedConfig,validateDedicatedConfig} from './client-preflight.mjs';
import {validateBranding} from '../src/branding.ts';

export function createClientSetup(master,slug,branding){
 const b=validateBranding(branding);
 const config={...dedicatedConfig(master,slug),vars:{BRAND_NAME:b.name,BRAND_OWNER:b.owner,BRAND_MARK:b.mark}};
 validateDedicatedConfig(config);
 return config;
}
export function runClientSetup({slug,branding,write=false},root=new URL('../',import.meta.url),out=console.log){
 const master=JSON.parse(readFileSync(new URL('wrangler.jsonc',root),'utf8'));
 const config=createClientSetup(master,slug,branding);
 const filename='wrangler.'+config.name+'.jsonc';
 if(write){
  writeFileSync(new URL(filename,root),JSON.stringify(config,null,2)+'\n',{flag:'wx',mode:0o600});
  out('Draft dibuat: '+filename+'. Belum provisioning/deploy.');
 }else out(JSON.stringify(config,null,2));
 return config;
}
export async function runSetupWizard(ask,root=new URL('../',import.meta.url),out=console.log){
 out('Wizard dedicated offline. Masukkan identitas publik saja; jangan masukkan token, API key atau data pelanggan.');
 const slug=(await ask('Slug klien: ')).trim(),name=await ask('Nama dashboard: '),owner=await ask('Nama usaha: '),mark=(await ask('Inisial logo (1–3 A-Z/0-9): ')).trim();
 const input={slug,branding:{name,owner,mark}};
 runClientSetup(input,root,out);
 if((await ask('Ketik SIMPAN untuk membuat draft baru; selain itu batal: '))!=='SIMPAN'){out('Dibatalkan. Tidak ada file dibuat.');return false}
 runClientSetup({...input,write:true},root,out);return true;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const args=process.argv.slice(2);
  if(!args.length){
   if(!process.stdin.isTTY)throw Error('Wizard membutuhkan terminal interaktif');
   const rl=createInterface({input:process.stdin,output:process.stdout});
   try{await runSetupWizard(q=>rl.question(q))}finally{rl.close()}
  }else{
   if(args.length!==4&&!(args.length===5&&args[4]==='--write'))throw Error('Argumen tidak valid');
   const [slug,name,owner,mark]=args;
   runClientSetup({slug,branding:{name,owner,mark},write:args.length===5});
  }
 }catch{console.error('Setup gagal. Periksa slug, branding publik, baseline dan file tujuan. Tidak ada deployment.');process.exitCode=1}
}
