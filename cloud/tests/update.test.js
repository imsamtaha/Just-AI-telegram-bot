import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,cpSync,existsSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {updateProject} from '../scripts/update.mjs';
function project(){
 const target=mkdtempSync(join(tmpdir(),'justai-updater-test-'));
 cpSync(resolve('tgcloud'),join(target,'tgcloud'),{recursive:true});
 mkdirSync(join(target,'.tgcloud'));writeFileSync(join(target,'.tgcloud/sentinel'),'login-state');
 writeFileSync(join(target,'package.json'),'{"type":"module","scripts":{"custom":"preserved"}}');
 writeFileSync(join(target,'.env'),'# preserve comment\nAI_PROVIDER=openai\nOPENAI_API_KEY=fixture-not-a-real-key\nOPENAI_MODEL=fixture-model\nCUSTOM_VALUE=keep-me\nATLAS_DASHBOARD_URL=https://old.example/\n');
 writeFileSync(join(target,'tgcloud/lib/private_config.js'),'// original private config');
 return target;
}
test('updater applies Tiger Shield while preserving private project state',()=>{
 const target=project();try{
  const schema=readFileSync(join(target,'tgcloud/schema.js'),'utf8'),pkg=readFileSync(join(target,'package.json'),'utf8');
  assert.equal(updateProject(target),target);
  assert.equal(readFileSync(join(target,'.tgcloud/sentinel'),'utf8'),'login-state');
  assert.equal(readFileSync(join(target,'tgcloud/schema.js'),'utf8'),schema);
  assert.equal(readFileSync(join(target,'package.json'),'utf8'),pkg);
  const env=readFileSync(join(target,'.env'),'utf8');assert.match(env,/# preserve comment/);assert.match(env,/CUSTOM_VALUE=keep-me/);
  assert.equal((env.match(/ATLAS_DASHBOARD_URL=/g)||[]).length,1);assert.match(env,/atlas-tiger-shield-command-center/);
  const config=readFileSync(join(target,'tgcloud/lib/private_config.js'),'utf8');assert.match(config,/fixture-not-a-real-key/);assert.match(config,/atlas-tiger-shield/);
  assert.equal(statSync(join(target,'tgcloud/lib/private_config.js')).mode&0o777,0o600);
  assert.equal(existsSync(join(target,'.justai-update.lock')),false);
 }finally{rmSync(target,{recursive:true,force:true});}
});
test('invalid configuration leaves existing modules and secrets intact',()=>{
 const target=project();try{
  writeFileSync(join(target,'.env'),'AI_PROVIDER=unsupported\n');
  const before=readFileSync(join(target,'tgcloud/lib/core.js'),'utf8');
  assert.throws(()=>updateProject(target),/validation failed/);
  assert.equal(readFileSync(join(target,'.env'),'utf8'),'AI_PROVIDER=unsupported\n');
  assert.equal(readFileSync(join(target,'tgcloud/lib/core.js'),'utf8'),before);
  assert.equal(readFileSync(join(target,'tgcloud/lib/private_config.js'),'utf8'),'// original private config');
  assert.equal(existsSync(join(target,'.justai-update.lock')),false);
 }finally{rmSync(target,{recursive:true,force:true});}
});
test('custom handlers and schema differences stop without overwriting',()=>{
 for(const file of ['tgcloud/handlers/message.js','tgcloud/schema.js']){
  const target=project();try{
   writeFileSync(join(target,file),'// custom');const env=readFileSync(join(target,'.env'),'utf8');
   assert.throws(()=>updateProject(target),/differs/);assert.equal(readFileSync(join(target,file),'utf8'),'// custom');
   assert.equal(readFileSync(join(target,'.env'),'utf8'),env);
  }finally{rmSync(target,{recursive:true,force:true});}
 }
});
test('concurrent update lock is preserved',()=>{
 const target=project();try{
  writeFileSync(join(target,'.justai-update.lock'),'other-updater');assert.throws(()=>updateProject(target),/lock exists/);
  assert.equal(readFileSync(join(target,'.justai-update.lock'),'utf8'),'other-updater');
 }finally{rmSync(target,{recursive:true,force:true});}
});
