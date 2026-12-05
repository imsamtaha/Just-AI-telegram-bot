import { test } from "node:test";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { STACK_NAME, TelegramBotStack } from "../lib/telegram-bot-stack";

const commit = "0123456789abcdef0123456789abcdef01234567";
const runUrl = "https://github.com/imsamtaha/Just-AI-telegram-bot/actions/runs/123/attempts/1";
const stack = new TelegramBotStack(new App(), STACK_NAME, {
  env: { account: "111111111111", region: "eu-central-1" },
  gitCommit: commit,
  branchName: "main",
  deploymentRunUrl: runUrl,
});
const template = Template.fromStack(stack);

test("runs a single poller with no inbound container port", () => {
  template.resourceCountIs("AWS::ECS::Service", 1);
  template.hasParameter("PollerCount", { Type: "Number", Default: 1, AllowedValues: ["0", "1"] });
  template.hasResourceProperties("AWS::ECS::Service", {
    DesiredCount: { Ref: "PollerCount" },
    DeploymentConfiguration: {
      MinimumHealthyPercent: 0,
      MaximumPercent: 100,
      DeploymentCircuitBreaker: { Enable: true, Rollback: true },
    },
    LoadBalancers: Match.absent(),
  });
  template.hasResourceProperties("AWS::ECS::TaskDefinition", {
    ContainerDefinitions: Match.arrayWith([Match.objectLike({
      Command: ["node", "server/bot.mjs"],
      StopTimeout: 120,
      PortMappings: Match.absent(),
      ReadonlyRootFilesystem: true,
      User: "10001:10001",
      Secrets: Match.arrayWith([
        { Name: "TELEGRAM_BOT_TOKEN", ValueFrom: { Ref: "TelegramSecretArn" } },
        { Name: "OPENAI_API_KEY", ValueFrom: { Ref: "OpenAiSecretArn" } },
      ]),
    })]),
  });
});

test("persists SQLite on a retained and encrypted EFS access point", () => {
  template.hasResource("AWS::EFS::FileSystem", {
    DeletionPolicy: "Retain",
    UpdateReplacePolicy: "Retain",
    Properties: { Encrypted: true },
  });
  template.hasResourceProperties("AWS::EFS::AccessPoint", {
    RootDirectory: { Path: "/bot", CreationInfo: { OwnerUid: "10001", OwnerGid: "10001", Permissions: "0700" } },
    PosixUser: { Uid: "10001", Gid: "10001" },
  });
  template.hasResourceProperties("AWS::ECS::TaskDefinition", {
    Volumes: Match.arrayWith([Match.objectLike({
      Name: "bot-data",
      EFSVolumeConfiguration: {
        TransitEncryption: "ENABLED",
        AuthorizationConfig: { AccessPointId: Match.anyValue(), IAM: "ENABLED" },
      },
    })]),
  });
  template.hasResource("AWS::Logs::LogGroup", { DeletionPolicy: "Retain" });
});

test("records the exact deployment source and the running image reference", () => {
  template.hasOutput("SourceBranch", { Value: "main" });
  template.hasOutput("SourceCommit", { Value: commit });
  template.hasOutput("SourceCommitUrl", {
    Value: `https://github.com/imsamtaha/Just-AI-telegram-bot/commit/${commit}`,
  });
  template.hasOutput("DeploymentMethod", { Value: "GitHub Actions" });
  template.hasOutput("DeploymentRunUrl", { Value: runUrl });
  template.hasOutput("BotTaskDefinitionArn", { Value: Match.anyValue() });
  template.hasOutput("BotContainerImage", { Value: Match.anyValue() });
  template.hasOutput("BotSourceCommit", { Value: "b621cb3a86431574b89fb1540b4db8e620ca6a9d" });
  template.resourceCountIs("AWS::SecretsManager::Secret", 0);
});
