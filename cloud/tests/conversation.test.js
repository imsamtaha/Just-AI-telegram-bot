import test from 'node:test';
import assert from 'node:assert/strict';
import {answer,AIError} from '../tgcloud/lib/ai.js';
import {createHandler} from '../tgcloud/lib/core.js';

test('follow-up messages retain supplied history, notes and exact requested formatting for both providers',async()=>{
 const history=[{role:'user',content:'Help me write a message to my client'},{role:'assistant',content:'What is the key point?'}];
 const notes=['My business is JUST AI'];
 for(const provider of ['claude','openai']){
  let payload;
  const text='  literal formatted text\n';
  const result=await answer(async(_url,init)=>{payload=JSON.parse(init.body);return {ok:true,json:async()=>provider==='claude'?{content:[{type:'text',text}]}:{output_text:text}};},
   {provider,model:'fixture-model',apiKey:'fixture-key',systemPrompt:'Base'},history,notes,null,'Tell them it launches Friday');
  assert.deepEqual((payload.messages||payload.input).slice(0,2),history);
  assert.equal((payload.messages||payload.input).at(-1).content,'Tell them it launches Friday');
  assert.ok((payload.system||payload.instructions).includes(notes[0]));
  assert.equal(result,text);
 }
});

test('blank provider content is rejected rather than sent as an empty conversation reply',async()=>{
 for(const provider of ['claude','openai'])await assert.rejects(answer(async()=>({ok:true,json:async()=>provider==='claude'?{content:[{type:'text',text:' \n ' }]}:{output_text:' \n '}}),
  {provider,model:'m',apiKey:'fixture',systemPrompt:'Base'},[],[],null,'hello'),e=>e instanceof AIError&&e.status===502);
});

test('ordinary Arabic conversation gets a friendly failure without operational credential details',async()=>{
 const sent=[],actions=[];
 const handler=createHandler({api:{sendMessage:async m=>sent.push(m),sendChatAction:async m=>actions.push(m)},
  store:{seen:async()=>false,lock:async()=>true,unlock:async()=>{},mark:async()=>{},session:async()=>({expires:Number.MAX_SAFE_INTEGER}),reminders:async()=>[],context:async()=>({history:[],notes:[]})},
  config:{provider:'claude',model:'m',apiKey:'private-fixture-secret',systemPrompt:'Base'},fetch:async()=>({ok:false,status:401})});
 await handler({message_id:1,chat:{id:1,type:'private'},from:{id:1},text:'كيف فيك تساعدني اليوم؟'});
 assert.match(sent.at(-1).text,/هلّق/);
 assert.doesNotMatch(sent.at(-1).text,/HTTP|API|private-fixture-secret|Replace/);
 assert.equal(actions[0].action,'typing');
});
