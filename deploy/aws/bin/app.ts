import { App } from "aws-cdk-lib";
import { TelegramBotStack, STACK_NAME } from "../lib/telegram-bot-stack";

const app = new App();
new TelegramBotStack(app, STACK_NAME, {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: "eu-central-1" },
  gitCommit: app.node.tryGetContext("gitCommit"),
  branchName: app.node.tryGetContext("branchName"),
  deploymentRunUrl: app.node.tryGetContext("deploymentRunUrl"),
});
