// Local-only release preflight. No Wrangler, network, account access, or deploy.
import {readFileSync,writeFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {pathToFileURL} from 'node:url';
import {validateBranding} from '../src/branding.ts';

const masterName='wa-cloudflare-engine';
// Reviewed candidate shape. Any change to a resource, binding, migration,
// schedule, logging or build command requires explicit review before cloning.
const reviewed={
  "name": "wa-cloudflare-engine",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-01",
  "compatibility_flags": [
    "nodejs_compat"
  ],
  "durable_objects": {
    "code_update_strategy": {
      "mode": "deferred",
      "max_delay": 60
    },
    "bindings": [
      {
        "name": "SESSION",
        "class_name": "WhatsAppSession"
      }
    ]
  },
  "migrations": [
    {
      "tag": "v1",
      "new_sqlite_classes": [
        "WhatsAppSession"
      ]
    }
  ],
  "workers_dev": true,
  "triggers": {
    "crons": [
      "*/2 * * * *"
    ]
  },
  "build": {
    "command": "npm run patch"
  },
  "observability": {
    "redact_query_string": true,
    "logs": {
      "enabled": true,
      "head_sampling_rate": 0.1,
      "invocation_logs": true,
      "persist": true
    },
    "traces": {
      "enabled": false
    }
  }
};

export function reviewedMasterConfig(){return structuredClone(reviewed)}
export function validateMasterConfig(config){
 if(!isDeepStrictEqual(config,reviewed))throw Error('Konfigurasi master berbeda dari baseline yang ditinjau. Periksa perubahan secara manual; jangan deploy.');
 return true;
}
export function dedicatedConfig(config,slug){
 validateMasterConfig(config);
 if(typeof slug!=='string'||!/^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(slug))throw Error('Slug klien harus 1–30 karakter huruf kecil, angka, dan tanda hubung; tidak boleh diawali/diakhiri tanda hubung.');
 const name='wa-client-'+slug;
 if(name===masterName)throw Error('Nama master tidak boleh digunakan.');
 return {...structuredClone(config),name};
}
// Accept only the named dedicated clone and the three public branding vars.
export function validateDedicatedConfig(config){
 if(!config||typeof config!=='object'||Array.isArray(config)||typeof config.name!=='string'||!config.name.startsWith('wa-client-'))throw Error('Gunakan konfigurasi dedicated klien, bukan master.');
 const {vars,...rest}=config,slug=config.name.slice('wa-client-'.length);
 const expected=dedicatedConfig(reviewed,slug);
 if(!isDeepStrictEqual(rest,expected))throw Error('Konfigurasi klien menyimpang dari baseline.');
 if(vars!==undefined){
  if(!vars||typeof vars!=='object'||Array.isArray(vars)||Object.keys(vars).sort().join(',')!=='BRAND_MARK,BRAND_NAME,BRAND_OWNER')throw Error('Hanya branding publik yang boleh ada di vars.');
  const b=validateBranding({name:vars.BRAND_NAME,owner:vars.BRAND_OWNER,mark:vars.BRAND_MARK});
  if(!isDeepStrictEqual(vars,{BRAND_NAME:b.name,BRAND_OWNER:b.owner,BRAND_MARK:b.mark}))throw Error('Branding belum dinormalisasi.');
 }
 return true;
}
// The same reviewed shape is valid in a clean client checkout; no arbitrary resources.
export function validateProjectConfig(config){
 if(config?.name===masterName){validateMasterConfig(config);return 'master'}
 validateDedicatedConfig(config);return 'dedicated';
}
export function parseOptions(args){
 if(args.length===0||args.length===1&&args[0]==='--check')return {mode:'check'};
 if((args.length===2||args.length===3&&args[2]==='--write')&&args[0]==='--client')return {mode:'client',slug:args[1],write:args.length===3};
 throw Error('Gunakan --check atau --client <slug> [--write]. Tidak ada opsi deploy.');
}
export function runPreflight(args,root=new URL('../',import.meta.url),out=console.log){
 const opts=parseOptions(args);
 const master=JSON.parse(readFileSync(new URL('wrangler.jsonc',root),'utf8'));
 if(opts.mode==='check'){const kind=validateProjectConfig(master);out('PASS: konfigurasi '+kind+' cocok dengan baseline. Free plan, kuota, nama dan akun aktual belum diverifikasi.');return}
 const config=dedicatedConfig(master,opts.slug);
 const name='wrangler.'+config.name+'.jsonc';
 if(opts.write){
  // Exclusive create: never replace the master, another client's config,
  // existing file or symlink. No credential generation or copy.
  writeFileSync(new URL(name,root),JSON.stringify(config,null,2)+'\n',{flag:'wx',mode:0o600});
  out('Konfigurasi lokal dibuat: '+name+'. Belum deploy.');return;
 }
 out(JSON.stringify(config,null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{runPreflight(process.argv.slice(2))}catch{console.error('Preflight gagal. Periksa argumen, baseline konfigurasi, atau file tujuan yang sudah ada. Tidak ada deployment.');process.exitCode=1}
}
