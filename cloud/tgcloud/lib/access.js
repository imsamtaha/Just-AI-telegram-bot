import { editionActions } from './edition.js';
// Trust identity only on Telegram updates delivered by tgcloud, never from command arguments.
export const SESSION_MS = 30 * 86400000;
export const BOT_URL = 'https://t.me/JustAI_chatbot';
export const privacyText = {
  en:'This is a private one-to-one bot chat, not end-to-end encrypted chat. Memory is separated by your Telegram account. The bot operator can access cloud storage, and your messages/context are sent to the configured AI provider. Avoid sending passwords or API keys. /forget clears saved notes and recent context; cancel reminders separately.',
  ar:'هيدي محادثة خاصة بينك وبين البوت، مش محادثة مشفّرة من الطرف للطرف. الذاكرة منفصلة حسب حسابك على تلغرام. مشغّل البوت فيه يوصل للتخزين بالسحابة، ورسائلك وسياق الحديث بينبعتوا لمزوّد الذكاء الاصطناعي. ما تبعت كلمات سر أو مفاتيح API. /انسى بيمسح الملاحظات وسياق الحديث؛ المتابعات إلغيها لحالها.',
};
const languageKeyboard = {
  inline_keyboard: [[
    {text:'العربية',callback_data:'justai_language_ar'},
    {text:'English',callback_data:'justai_language_en'},
  ]],
};

export async function requirePrivateChat({message,command,arabic,api,store,now}) {
  const chatId = message.chat.id;
  const say = (en,ar,reply_markup) => api.sendMessage({
    chat_id:chatId,text:arabic?ar:en,...(reply_markup?{reply_markup}:{}),
  });
  if(message.chat.type !== 'private'){
    await say('Open Just AI in a private chat to get started.',
      'افتح المحادثة الخاصة مع Just AI لتبلّش.',
      {inline_keyboard:[[{text:arabic?'افتح محادثة خاصة':'Open private chat',url:BOT_URL}]]});
    return false;
  }
  const userId = message.from?.id;
  if(!Number.isSafeInteger(userId) || userId <= 0 || userId !== chatId || message.from.is_bot){
    await say('Your Telegram identity could not be verified. Open the bot directly and try again.',
      'ما قدرنا نتأكّد من هويتك على تلغرام. افتح البوت مباشرة وجرّب من جديد.');
    return false;
  }
  const owner = String(userId);
  if(command === '/privacy'){
    await say(privacyText.en,privacyText.ar,languageKeyboard);
    return false;
  }
  if(command === '/logout'){
    await store.logout(owner);
    await say('Follow-ups are paused until you message the bot again. Your saved notes and reminders are still available.',
      'توقّفت المتابعات لحدّ ما تبعت رسالة جديدة للبوت. ملاحظاتك وتذكيراتك بعدها محفوظة.');
    return false;
  }

  // Keep background reminder eligibility scoped to people who have visited recently.
  const session = await store.session(owner);
  if(!session || session.expires <= now) await store.login(owner,now,now+SESSION_MS);
  return true;
}
export function createCallbackHandler({api,handleMessage}) {
  return async function(query,ctx={}){
    const commands={...editionActions,justai_language_ar:'/مساعدة',justai_language_en:'/help',justai_login:'/home',justai_login_ar:'/الرئيسية',ed_logout:'/logout',ed_logout_ar:'/خروج',justai_privacy:'/privacy',justai_privacy_ar:'/خصوصية'};
    const text=commands[query.data];
    if(!query.id)return;
    if(!text){await api.answerCallbackQuery({callback_query_id:query.id});return;}
    if(!ctx.update?.update_id||query.message?.chat?.type!=='private'||query.from?.id!==query.message.chat.id||query.from?.is_bot){
      await api.answerCallbackQuery({callback_query_id:query.id,text:'Open the bot in a private chat.',show_alert:true});return;
    }
    await api.answerCallbackQuery({callback_query_id:query.id});
    await handleMessage({message_id:query.message.message_id,chat:query.message.chat,from:query.from,text},ctx);
  };
}
