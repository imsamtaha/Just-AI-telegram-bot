// Update an already-linked Special Edition without reading or changing .tgcloud.
import {readFileSync,writeFileSync,existsSync,readdirSync,mkdirSync,mkdtempSync,rmSync,lstatSync,statSync,renameSync,unlinkSync,openSync,closeSync,realpathSync} from 'node:fs';
import {resolve,dirname,join,relative} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const source=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const tiger='https://atlas-tiger-shield-command-center.imsamtaha-ai.chatgpt.site/';
function atomic(path,bytes,mode=0o644){
 const temporary=path+'.justai-tmp-'+randomUUID();
 try{mkdirSync(dirname(path),{recursive:true});writeFileSync(temporary,bytes,{mode,flag:'wx'});renameSync(temporary,path);}
 finally{if(existsSync(temporary))unlinkSync(temporary);}
}
export function updateProject(input){
 if(!input)throw Error('Usage: node cloud/scripts/update.mjs /path/to/JustAI_chatbot [--deploy]');
 const target=realpathSync(resolve(input));
 if(target===source||!relative(source,target).startsWith('..'))throw Error('Choose the separate linked tgcloud project, not this repository.');
 for(const name of ['package.json','.env','tgcloud/schema.js','tgcloud/handlers/message.js','tgcloud/handlers/callback_query.js']){
  if(!existsSync(join(target,name))||lstatSync(join(target,name)).isSymbolicLink())throw Error('Missing or unsupported linked project file: '+name);
 }
 // Never silently migrate the database or overwrite a different handler.
 for(const name of ['tgcloud/schema.js','tgcloud/handlers/message.js','tgcloud/handlers/callback_query.js']){
  if(readFileSync(join(target,name),'utf8')!==readFileSync(join(source,name),'utf8'))throw Error('Custom or older '+name+' differs. Merge it before updating; nothing changed.');
 }
 const lock=join(target,'.justai-update.lock');let fd;
 try{fd=openSync(lock,'wx',0o600);}catch{throw Error('An update lock exists. Verify no updater is running before removing .justai-update.lock.');}
 let stage;
 try{
  const oldEnv=readFileSync(join(target,'.env'),'utf8');
  const nextEnv=oldEnv.split(/\r?\n/).filter(line=>!/^\s*ATLAS_DASHBOARD_URL\s*=/.test(line)).join('\n').replace(/\n*$/,'')+'\nATLAS_DASHBOARD_URL='+tiger+'\n';
  stage=mkdtempSync(join(tmpdir(),'justai-update-'));
  mkdirSync(join(stage,'tgcloud/lib'),{recursive:true});writeFileSync(join(stage,'.env'),nextEnv,{mode:0o600});
  const configured=spawnSync(process.execPath,[join(source,'scripts/configure.mjs')],{cwd:stage,encoding:'utf8'});
  if(configured.status!==0)throw Error('Configuration validation failed. Check .env syntax, AI provider, key and model. Nothing changed.');
  const files=new Map();
  for(const name of readdirSync(join(source,'tgcloud/lib')).filter(n=>n.endsWith('.js')&&n!=='private_config.js'))files.set('tgcloud/lib/'+name,readFileSync(join(source,'tgcloud/lib',name)));
  files.set('scripts/configure.mjs',readFileSync(join(source,'scripts/configure.mjs')));
  files.set('.env',Buffer.from(nextEnv));files.set('tgcloud/lib/private_config.js',readFileSync(join(stage,'tgcloud/lib/private_config.js')));
  const ignore=existsSync(join(target,'.gitignore'))?readFileSync(join(target,'.gitignore'),'utf8'):'';
  files.set('.gitignore',Buffer.from(ignore+'\n.env\n.env.*\n!.env.example\n.tgcloud/\ntgcloud/lib/private_config.js\n.justai-update.lock\n'));
  const originals=new Map();
  // Validate every destination before the first write.
  for(const name of files.keys()){
   const path=join(target,name);
   if(existsSync(path)&&(!lstatSync(path).isFile()||lstatSync(path).isSymbolicLink()))throw Error('Unsupported update destination: '+name);
   let parent=dirname(path);
   while(parent!==target){if(existsSync(parent)&&(!lstatSync(parent).isDirectory()||lstatSync(parent).isSymbolicLink()))throw Error('Linked directory is unsupported.');parent=dirname(parent);}
   originals.set(name,existsSync(path)?{bytes:readFileSync(path),mode:statSync(path).mode&0o777}:null);
  }
  const written=[];
  try{
   for(const [name,bytes] of files){atomic(join(target,name),bytes,name==='.env'||name.endsWith('/private_config.js')?0o600:0o644);written.push(name);}
  }catch(error){
   for(const name of written.reverse()){const old=originals.get(name);if(old)atomic(join(target,name),old.bytes,old.mode);else unlinkSync(join(target,name));}
   throw error;
  }
  return target;
 }finally{if(stage)rmSync(stage,{recursive:true,force:true});closeSync(fd);unlinkSync(lock);}
}
function main(){
 const args=process.argv.slice(2);
 if(args.length<1||args.length>2||(args[1]&&args[1]!=='--deploy'))throw Error('Usage: node cloud/scripts/update.mjs /path/to/JustAI_chatbot [--deploy]');
 const target=updateProject(args[0]);console.log('Special Edition updated with Tiger Shield and Council v3. Credentials were not printed. Database and CLI login were not changed.');
 if(args[1]==='--deploy'){
  for(const args of [['--no-install','tgcloud','push'],['--no-install','tgcloud','webhook','sync'],['--no-install','tgcloud','webhook']]){
   const result=spawnSync(process.platform==='win32'?'npx.cmd':'npx',args,{cwd:target,stdio:'inherit'});
   if(result.status!==0)throw Error('Cloud deployment command failed. Files are staged; deployment is not verified.');
  }
  console.log('Cloud push and webhook commands completed. Test /home, /atlas and /council_v3 in Telegram.');
 }else console.log('Nothing deployed. Use --deploy from your linked device to push and sync the webhook.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{main();}catch(error){console.error(error.message);process.exitCode=1;}
}
