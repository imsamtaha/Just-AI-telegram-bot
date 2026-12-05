import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CfnOutput, CfnParameter, Duration, RemovalPolicy, Stack, StackProps } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecrAssets from "aws-cdk-lib/aws-ecr-assets";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as efs from "aws-cdk-lib/aws-efs";
import * as iam from "aws-cdk-lib/aws-iam";
import * as logs from "aws-cdk-lib/aws-logs";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import { Construct } from "constructs";

export const STACK_NAME = "just-ai-telegram-aws";
const SOURCE_REPOSITORY = "https://github.com/imsamtaha/Just-AI-telegram-bot";
const BOT_UID = "10001";
const DATA_PATH = "/data";
const PROJECT_ROOT = resolve(__dirname, "../..");
const { commit: BOT_RELEASE } = JSON.parse(readFileSync(resolve(PROJECT_ROOT, "bot-release.json"), "utf8"));

interface TelegramBotStackProps extends StackProps {
  readonly gitCommit?: string;
  readonly branchName?: string;
  readonly deploymentRunUrl?: string;
}

export class TelegramBotStack extends Stack {
  constructor(scope: Construct, id: string, props: TelegramBotStackProps = {}) {
    super(scope, id, props);

    const telegramSecretArn = new CfnParameter(this, "TelegramSecretArn", {
      description: "Full ARN of just-ai-telegram-bot/telegram-token in Frankfurt.",
      allowedPattern: "arn:aws:secretsmanager:eu-central-1:[0-9]{12}:secret:just-ai-telegram-bot/telegram-token-[A-Za-z0-9]{6}",
      noEcho: true,
    });
    const openAiSecretArn = new CfnParameter(this, "OpenAiSecretArn", {
      description: "Full ARN of just-ai-telegram-bot/openai-key in Frankfurt.",
      allowedPattern: "arn:aws:secretsmanager:eu-central-1:[0-9]{12}:secret:just-ai-telegram-bot/openai-key-[A-Za-z0-9]{6}",
      noEcho: true,
    });
    const model = new CfnParameter(this, "OpenAiModel", {
      description: "An OpenAI Responses API model available to this API key.",
      allowedPattern: "[A-Za-z0-9][A-Za-z0-9._:-]*",
    });
    const pollerCount = new CfnParameter(this, "PollerCount", {
      type: "Number",
      allowedValues: ["0", "1"],
      default: 1,
      description: "Set to 0 to pause polling during migration or rollback.",
    });
    const telegramSecret = secretsmanager.Secret.fromSecretCompleteArn(
      this, "TelegramSecret", telegramSecretArn.valueAsString,
    );
    const openAiSecret = secretsmanager.Secret.fromSecretCompleteArn(
      this, "OpenAiSecret", openAiSecretArn.valueAsString,
    );

    const vpc = new ec2.Vpc(this, "BotVpc", {
      maxAzs: 2,
      natGateways: 0,
      restrictDefaultSecurityGroup: true,
      subnetConfiguration: [{ name: "Public", subnetType: ec2.SubnetType.PUBLIC }],
    });
    const botSecurityGroup = new ec2.SecurityGroup(this, "BotSecurityGroup", {
      vpc,
      allowAllOutbound: false,
      description: "Outbound HTTPS for Telegram, OpenAI, ECR and AWS APIs.",
    });
    botSecurityGroup.addEgressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443));
    const storageSecurityGroup = new ec2.SecurityGroup(this, "StorageSecurityGroup", {
      vpc,
      allowAllOutbound: false,
    });
    storageSecurityGroup.addIngressRule(botSecurityGroup, ec2.Port.tcp(2049));
    botSecurityGroup.addEgressRule(storageSecurityGroup, ec2.Port.tcp(2049));

    const storage = new efs.FileSystem(this, "BotStorage", {
      vpc,
      securityGroup: storageSecurityGroup,
      encrypted: true,
      enableAutomaticBackups: true,
      allowAnonymousAccess: false,
      throughputMode: efs.ThroughputMode.BURSTING,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const accessPoint = storage.addAccessPoint("BotData", {
      path: "/bot",
      createAcl: { ownerUid: BOT_UID, ownerGid: BOT_UID, permissions: "0700" },
      posixUser: { uid: BOT_UID, gid: BOT_UID },
    });

    const task = new ecs.FargateTaskDefinition(this, "BotTask", {
      cpu: 256,
      memoryLimitMiB: 512,
      runtimePlatform: {
        cpuArchitecture: ecs.CpuArchitecture.X86_64,
        operatingSystemFamily: ecs.OperatingSystemFamily.LINUX,
      },
    });
    task.taskRole.addToPrincipalPolicy(new iam.PolicyStatement({
      actions: ["elasticfilesystem:ClientMount", "elasticfilesystem:ClientWrite"],
      resources: [storage.fileSystemArn],
      conditions: {
        StringEquals: { "elasticfilesystem:AccessPointArn": accessPoint.accessPointArn },
        Bool: { "elasticfilesystem:AccessedViaMountTarget": "true" },
      },
    }));
    task.addVolume({
      name: "bot-data",
      efsVolumeConfiguration: {
        fileSystemId: storage.fileSystemId,
        transitEncryption: "ENABLED",
        authorizationConfig: { accessPointId: accessPoint.accessPointId, iam: "ENABLED" },
      },
    });
    const logGroup = new logs.LogGroup(this, "BotLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const image = new ecrAssets.DockerImageAsset(this, "BotImage", {
      directory: resolve(PROJECT_ROOT, "bot-source"),
      file: "server/Dockerfile",
      platform: ecrAssets.Platform.LINUX_AMD64,
    });
    const container = task.addContainer("TelegramBot", {
      image: ecs.ContainerImage.fromDockerImageAsset(image),
      command: ["node", "server/bot.mjs"],
      user: `${BOT_UID}:${BOT_UID}`,
      readonlyRootFilesystem: true,
      stopTimeout: Duration.seconds(120),
      environment: {
        AI_PROVIDER: "openai",
        OPENAI_MODEL: model.valueAsString,
        BOT_MEMORY_PATH: `${DATA_PATH}/bot.sqlite3`,
      },
      secrets: {
        TELEGRAM_BOT_TOKEN: ecs.Secret.fromSecretsManager(telegramSecret),
        OPENAI_API_KEY: ecs.Secret.fromSecretsManager(openAiSecret),
      },
      logging: ecs.LogDrivers.awsLogs({ logGroup, streamPrefix: "telegram" }),
    });
    container.addMountPoints({ sourceVolume: "bot-data", containerPath: DATA_PATH, readOnly: false });

    const cluster = new ecs.Cluster(this, "BotCluster", { vpc });
    const service = new ecs.FargateService(this, "BotService", {
      cluster,
      taskDefinition: task,
      desiredCount: pollerCount.valueAsNumber,
      assignPublicIp: true,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      securityGroups: [botSecurityGroup],
      minHealthyPercent: 0,
      maxHealthyPercent: 100,
      circuitBreaker: { rollback: true },
    });
    // The first task needs an available EFS mount target in its subnet.
    service.node.addDependency(storage.mountTargetsAvailable);

    const outputs = {
      SourceRepository: SOURCE_REPOSITORY,
      SourceBranch: props.branchName ?? "unrecorded",
      SourceCommit: props.gitCommit ?? "unrecorded",
      SourceCommitUrl: props.gitCommit ? `${SOURCE_REPOSITORY}/commit/${props.gitCommit}` : "unrecorded",
      DeploymentMethod: props.deploymentRunUrl ? "GitHub Actions" : "manual",
      DeploymentRunUrl: props.deploymentRunUrl ?? "not-applicable",
      BotSourceCommit: BOT_RELEASE,
      BotSourceCommitUrl: `${SOURCE_REPOSITORY}/commit/${BOT_RELEASE}`,
      BotTaskDefinitionArn: task.taskDefinitionArn,
      BotContainerImage: image.imageUri,
      BotClusterName: cluster.clusterName,
      BotServiceName: service.serviceName,
      BotLogGroup: logGroup.logGroupName,
      BotFileSystemId: storage.fileSystemId,
      BotAccessPointId: accessPoint.accessPointId,
    };
    for (const [key, value] of Object.entries(outputs)) {
      new CfnOutput(this, key, { value });
    }
  }
}
