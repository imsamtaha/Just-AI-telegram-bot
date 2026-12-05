import test from 'node:test';
import assert from 'node:assert/strict';
import { requirePrivateChat, createCallbackHandler, SESSION_MS } from '../tgcloud/lib/access.js';
import { createHandler } from '../tgcloud/lib/core.js';

function harness(){
  const messages=[],sessions=new Map(),acks=[],seen=new Set();let clock=0,privateReads=0,aiCalls=0;
  const api={sendMessage:async p=>messages.push(p),sendChatAction:async()=>{},answerCallbackQuery:async p=>acks.push(p)};
  const store={
    session:async o=>sessions.get(o),login:async(o,created,expires)=>sessions.set(o,{owner:o,created,expires}),logout:async o=>sessions.delete(o),
    seen:async i=>seen.has(i),mark:async i=>seen.add(i),lock:async()=>true,unlock:async()=>{},
    context:async()=>{privateReads++;return {history:[],notes:[]};},reminders:async()=>{privateReads++;return [];},turn:async()=>{},
  };
  const handler=createHandler({api,store,config:{provider:'openai',model:'m',apiKey:'test',systemPrompt:'Base'},now:()=>clock,
    fetch:async()=>{aiCalls++;return {ok:true,json:async()=>({output_text:'Hello'})};}});
  let id=0;
  const message=(text,owner=1,type='private',from=owner)=>({message_id:++id,chat:{id:owner,type},from:{id:from},text});
  return {api,store,messages,sessions,acks,handler,message,clock:n=>{clock=n;},privateReads:()=>privateReads,aiCalls:()=>aiCalls,
    gate:async(command,owner=1,arabic=false)=>requirePrivateChat({message:message(command,owner),command,arabic,api,store,now:clock})};
}
test('a verified first message works without an extra sign-in',async()=>{
  const h=harness();
  await h.handler(h.message('Hello'));
  assert.equal(h.aiCalls(),1);
  assert.equal(h.messages.at(-1).text,'Hello');
  assert.equal(h.sessions.get('1').expires,SESSION_MS);
  await h.handler(h.message('/start',2));
  assert.equal(h.sessions.get('2').expires,SESSION_MS);
  const buttons=h.messages.at(-1).reply_markup.inline_keyboard.flat();
  assert.ok(buttons.some(b=>b.text==='العربية'));
  assert.ok(buttons.some(b=>b.text==='English'));
  assert.ok(buttons.some(b=>b.text==='Privacy'));
  assert.ok(buttons.every(b=>!/login|logout|sign.in/i.test(b.callback_data+' '+b.text)));
});

test('only verified private Telegram senders may access memory or AI',async()=>{
  const h=harness();
  await h.handler(h.message('/memory',-100,'group',1));
  assert.equal(h.messages.at(-1).reply_markup.inline_keyboard[0][0].url,'https://t.me/JustAI_chatbot');
  await h.handler(h.message('/memory',1,'private',2));
  const missing=h.message('Hello');delete missing.from;await h.handler(missing);
  const bot=h.message('Hello');bot.from.is_bot=true;await h.handler(bot);
  assert.equal(h.sessions.size,0);
  assert.equal(h.privateReads(),0);
  assert.equal(h.aiCalls(),0);
});

test('expired or paused reminder eligibility resumes on a new verified message',async()=>{
  const h=harness();
  assert.equal(await h.gate('/start'),true);
  h.clock(SESSION_MS);
  assert.equal(await h.gate('/memory'),true);
  assert.equal(h.sessions.get('1').expires,2*SESSION_MS);
  assert.equal(await h.gate('/logout'),false);
  assert.equal(h.sessions.size,0);
  assert.equal(await h.gate('/privacy'),false);
  assert.equal(h.sessions.size,0);
  assert.equal(await h.gate('/memory'),true);
});

test('old sign-in commands and buttons go straight to the correct home',async()=>{
  const h=harness(),callback=createCallbackHandler({api:h.api,handleMessage:h.handler});
  await h.handler(h.message('/login 999'));
  assert.equal(h.sessions.has('1'),true);
  assert.equal(h.sessions.has('999'),false);
  const query={id:'q',data:'justai_login_ar',from:{id:7},message:{message_id:40,chat:{id:7,type:'private'}}};
  await callback(query,{update:{update_id:100}});
  assert.equal(h.sessions.has('7'),true);
  assert.equal(h.acks[0].callback_query_id,'q');
  assert.match(h.messages.at(-1).text,/أهلا فيك/);
  await callback(query,{update:{update_id:100}});
  assert.equal(h.messages.length,2);
});

test('private topic buttons work without an update envelope and reply in the topic',async()=>{
  const h=harness(),callback=createCallbackHandler({api:h.api,handleMessage:h.handler});
  const topic={message_thread_id:13,is_topic_message:true};
  const start={...h.message('/start',7),...topic};
  await h.handler(start);
  assert.equal(h.messages.at(-1).message_thread_id,13);
  const message={message_id:start.message_id,chat:start.chat,...topic};
  const studio={id:'studio',data:'ed_studio',from:start.from,message};
  await callback(studio);
  assert.match(h.messages.at(-1).text,/JUST AI STUDIO/);
  assert.equal(h.messages.at(-1).message_thread_id,13);
  assert.deepEqual(h.acks.at(-1),{callback_query_id:'studio'});

  const responses = h.messages.length;
  await callback(studio,{update:{update_id:100}});
  assert.equal(h.messages.length,responses);
  await callback({...studio,id:'privacy',data:'justai_privacy'});
  assert.match(h.messages.at(-1).text,/private one-to-one/);
  assert.equal(h.messages.at(-1).message_thread_id,13);
});

test('quick buttons send normal commands in either language',async()=>{
  const h=harness();
  const msg=h.message('/start');
  msg.is_topic_message=true;msg.message_thread_id=99;
  await h.handler(msg);
  const keyboard=h.messages.at(-2);
  assert.equal(keyboard.message_thread_id,99);
  assert.ok(keyboard.reply_markup.keyboard.flat().some(button=>button.text==='/workspace'));
  assert.ok(h.messages.at(-1).reply_markup.inline_keyboard);
  await h.handler(h.message('/قائمة'));
  assert.ok(h.messages.at(-1).reply_markup.keyboard.flat().some(button=>button.text==='/مساحتي'));
  assert.equal(h.aiCalls(),0);
});

test('an expired callback acknowledgement does not block a verified action',async()=>{
  const h=harness();
  h.api.answerCallbackQuery=async()=>{throw new Error('Expired');};
  const callback=createCallbackHandler({api:h.api,handleMessage:h.handler});
  await callback({id:'q',data:'ed_workspace',from:{id:7},message:{message_id:40,chat:{id:7,type:'private'}}});
  assert.match(h.messages.at(-1).text,/YOUR PRIVATE WORKSPACE/);
  assert.equal(h.aiCalls(),0);
});

test('forged, group, inline and unknown callbacks cannot access owner data',async()=>{
  const h=harness(),callback=createCallbackHandler({api:h.api,handleMessage:h.handler});
  const q={id:'q',data:'ed_memory',from:{id:7},message:{message_id:40,chat:{id:8,type:'private'}}};
  await callback(q,{update:{update_id:100}});
  await callback({...q,message:{message_id:40,chat:{id:7,type:'group'}}},{update:{update_id:101}});
  await callback({...q,message:undefined,inline_message_id:'inline'});
  await callback({...q,data:'__proto__',message:{message_id:40,chat:{id:7,type:'private'}}});
  assert.ok(h.acks.every(ack=>Object.keys(ack).length===1));
  assert.equal(h.sessions.size,0);
  assert.equal(h.privateReads(),0);
});

test('unavailable session storage fails closed before any AI request',async()=>{
  const h=harness();
  h.store.session=async()=>{throw new Error('DB offline');};
  await assert.rejects(h.handler(h.message('Hello')),/DB offline/);
  assert.equal(h.aiCalls(),0);
  assert.equal(h.privateReads(),0);
});

test('Arabic devices get Arabic home and can explicitly switch to English',async()=>{
  const h=harness(),m=h.message('/start');
  m.from.language_code='ar-LB';
  await h.handler(m);
  assert.match(h.messages.at(-1).text,/أهلا فيك/);
  const callback=createCallbackHandler({api:h.api,handleMessage:h.handler});
  await callback({id:'en',data:'ed_home',from:{id:1,language_code:'ar'},message:{message_id:40,chat:{id:1,type:'private'}}},{update:{update_id:105}});
  assert.match(h.messages.at(-1).text,/Welcome!/);
  await h.handler(h.message('/خصوصية'));
  assert.match(h.messages.at(-1).text,/مش محادثة مشفّرة/);
});
