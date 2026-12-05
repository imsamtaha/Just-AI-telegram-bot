# Deploy the Telegram bot to AWS

The CDK stack deploys one Telegram poller on ECS Fargate in Frankfurt (`eu-central-1`). The task has outbound internet access and no inbound rules. An encrypted EFS access point retains SQLite when ECS replaces the task. Fargate, the public IPv4 address, EFS, backups, logs, ECR, and OpenAI usage can incur charges.

The container uses the Special Edition runtime pinned in `bot-release.json`. The build stages that release and selects SQLite's rollback journal for EFS.

## Prepare and validate

1. Authenticate an AWS CLI profile using short-lived credentials. Check the intended account with `aws sts get-caller-identity`.
2. In AWS Secrets Manager in Frankfurt, store the Telegram bot token and OpenAI API key as whole plaintext secret values under `just-ai-telegram-bot/telegram-token` and `just-ai-telegram-bot/openai-key`. Use the default Secrets Manager encryption key. The CDK app takes the full secret ARNs.
3. Choose an OpenAI Responses API model that the API key can access. Install Node.js 24, npm, Git, tar, Docker, and AWS CLI v2. Run these commands from this directory on a clean full-history checkout.

```sh
npm ci
npm run build
npm test
npm run cdk -- synth --strict --quiet
account=$(aws sts get-caller-identity --query Account --output text)
npm run cdk -- bootstrap "aws://$account/eu-central-1"
npm run cdk -- diff just-ai-telegram-aws
```

## Cut over

Pause the current host before starting AWS. If the current host uses a webhook, disable it while preserving pending updates. There should be a single receiver for the bot token. In Telegram, confirm the current bot identity before switching.

The new EFS file system starts empty. To migrate from a compatible Special Edition SQLite source, pause the old poller, make a consistent SQLite backup, and use a one-off authorized task with the same EFS access point to copy it to `/data/bot.sqlite3` while `PollerCount=0`. Verify database integrity and expected record counts before starting the poller. A Codex Cloud data export may need conversion to the Special Edition schema.

Set `OPENAI_MODEL` to your chosen model and run this block after reviewing the diff. For the pre-migration deployment, use `PollerCount=0`, then rerun with `PollerCount=1` after verifying the import.

```sh
set -eu
test -z "$(git status --porcelain)"
branch=$(git symbolic-ref --quiet --short HEAD)
telegram_arn=$(aws secretsmanager describe-secret --region eu-central-1 \
  --secret-id just-ai-telegram-bot/telegram-token --query ARN --output text)
openai_arn=$(aws secretsmanager describe-secret --region eu-central-1 \
  --secret-id just-ai-telegram-bot/openai-key --query ARN --output text)
npm run cdk -- deploy just-ai-telegram-aws \
  -c "gitCommit=$(git rev-parse HEAD)" -c "branchName=$branch" \
  --parameters "TelegramSecretArn=$telegram_arn" \
  --parameters "OpenAiSecretArn=$openai_arn" \
  --parameters "OpenAiModel=${OPENAI_MODEL:?Set OPENAI_MODEL to your chosen model}" \
  --parameters PollerCount=1
```

Verify the ECS service has one running task and review the startup logs. Send `/start` and a short AI prompt in Telegram and confirm both replies. To verify reminders, schedule one for a minute later and confirm delivery. For rollback, set desired count to zero, wait for ECS to stop the task, then restart the previous receiver. EFS and the log group are retained if the stack is deleted.

## Trace a deployment

`SourceRepository`, `SourceBranch`, `SourceCommit`, `SourceCommitUrl`, `DeploymentMethod`, and `DeploymentRunUrl` in CloudFormation identify the infrastructure deployment source. `BotSourceCommit` and `BotSourceCommitUrl` identify the bot release. Compare the stack's task definition and image to the running task in ECS.

## Enable GitHub Actions deployment

1. Create or reuse the AWS OIDC provider for `https://token.actions.githubusercontent.com` with audience `sts.amazonaws.com`.
2. Create `GitHubActionsOIDCRole`. Restrict trust to audience `sts.amazonaws.com` and subject `repo:imsamtaha/Just-AI-telegram-bot:environment:prod`. Grant access to assume the target CDK bootstrap roles, describe the two bot secrets, and read the deployed stack and ECS service. The workflow does not need to read the secret values.
3. Configure the GitHub `prod` environment to allow only `main` and require a reviewer for the first cutover. Set environment variables `AWS_ACCOUNT_ID`, `AWS_REGION` (`eu-central-1`), `AWS_ROLE_NAME` (`GitHubActionsOIDCRole`), and `OPENAI_MODEL`.
4. After bootstrap and cutover preparation, dispatch the workflow from `main`. Set repository variable `AWS_DEPLOY_ENABLED=true` to also deploy automatically on pushes to `main`. Pull requests run validation without AWS access.

The workflow uses short-lived AWS credentials, synthesizes the triggering commit with source metadata, deploys that assembly, and verifies the CloudFormation source and the running ECS task definition.
