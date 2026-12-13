# Telegram dashboard destination

The Special Edition `/atlas` command and its English/Arabic edition buttons open:

https://atlas-tiger-shield-command-center.imsamtaha-ai.chatgpt.site/

Tiger Shield remains a private Site with its own sign-in. A Telegram login does
not grant access to the Site. This is a dashboard link, not a shared session,
a Mini App authentication integration or a trading activation.

Update an existing tgcloud deployment's private `.env`:

```dotenv
ATLAS_DASHBOARD_URL=https://atlas-tiger-shield-command-center.imsamtaha-ai.chatgpt.site/
```

Keep the other values intact. Generate the server-side configuration with
`npm run justai:configure`, then deploy from the linked project using
`npx tgcloud push`. The default and examples now use Tiger Shield, but an
existing `.env` value or generated private configuration overrides the default
until regenerated. No schema migration is needed.

## Apply the complete release in one command

From an up-to-date checkout of `codex/aws-continuous-reminders`:

```bash
node cloud/scripts/update.mjs ~/JustAI_chatbot --deploy
```

The updater validates the existing known handlers/schema before changing files,
stages AI configuration privately, updates shared code and the Tiger Shield URL,
and regenerates private configuration while retaining all other `.env` values.
It never reads or changes `.tgcloud`, never migrates the database and never prints
credentials. A staging failure restores prior file contents. The `--deploy` flag
runs the locally installed tgcloud CLI to push and synchronize the webhook.
Without that flag it stages the update and deploys nothing.

If schema/handler contents differ, it stops for a manual merge. An interrupted
update can leave `.justai-update.lock`; first verify no updater is running before
removing that file. Verify `/home`, `/atlas` and `/council_v3` after deployment.
A successful source update is separate from live Telegram deployment, and Council
research availability still depends on a configured evidence service.

## Natural conversation update

The shared OpenAI/Claude response policy now favors short, direct Telegram
conversation, continuity from supplied private history, one essential follow-up
at a time, and natural Lebanese Arabic. It avoids repetitive greetings and
report-style formatting for everyday chat. Explicit formats and detailed tasks
are still honored. The assistant stays honest about its AI identity, available
memory and actual tool capabilities. This does not add human impersonation,
artificial delays or claims of completed trades and deployments.

AI connection failures use brief localized messages rather than asking customers
to replace operator credentials. Operator diagnostics retain a status code without
logging provider bodies or keys. The existing typing action remains enabled.
Both providers share these instructions, but actual model wording depends on the
configured model; unit tests do not independently measure conversational quality.
Apply using the existing updater with `--deploy` from your linked tgcloud device.
