# Telegram chat access

Open [@JustAI_chatbot](https://t.me/JustAI_chatbot) in a private chat and send
`/start` or a message. The bot starts with the Telegram account already in
use. The home screen supports English and Arabic and includes **Privacy**
(`/privacy` or `/خصوصية`). The retired sign-in commands and previously sent
sign-in buttons now open the home screen.

The bot accepts private actions only when Telegram provides a matching
private-chat sender and chat ID. Notes, AI conversation history, and reminders
are scoped to that account. Groups receive a direct link to the private bot.
`/privacy` explains storage, AI processing, and how to remove saved data.

The existing reminder session starts or renews automatically when a verified
user messages the bot. It lasts 30 days. Previously paused or expired reminders
stay paused until that user returns. The legacy `/logout` command pauses
delivery until the next message and preserves saved data. Use `/cancel <id>`
to cancel an individual reminder.

## Update an existing deployment

Use the approved Git revision containing this change. In the linked tgcloud
project, update `tgcloud/lib/{access,ai,arabic,core,edition}.js` from that revision,
then run `npx tgcloud push` and `npx tgcloud webhook`. Keep the existing configuration
and `justai_sessions` table. The update adds no migrations. For the native
deployment, rebuild and restart the bot from the same revision.

Verify `/start`, a normal message, and a button from the home menu in a private
chat. If private topics are enabled, verify that a menu button replies in the
same topic. Check that a second Telegram account has its own saved notes and
that a group command only receives the private-chat link.
