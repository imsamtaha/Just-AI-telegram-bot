import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const { commit } = JSON.parse(readFileSync(new URL("../bot-release.json", import.meta.url), "utf8"));
const destination = fileURLToPath(new URL("../bot-source", import.meta.url));
const repository = fileURLToPath(new URL("../../../", import.meta.url));
const archive = execFileSync("git", ["-C", repository, "archive", commit, "cloud", "server"]);

rmSync(destination, { recursive: true, force: true });
mkdirSync(destination);
execFileSync("tar", ["-x", "-C", destination], { input: archive });

const storagePath = resolve(destination, "server/storage.mjs");
const storage = readFileSync(storagePath, "utf8");
const wal = "PRAGMA journal_mode=WAL;";
if (storage.split(wal).length !== 2) {
  throw new Error("Review the SQLite journal settings in the pinned bot release before deploying it on EFS.");
}
// SQLite's WAL mode does not support network file systems.
writeFileSync(storagePath, storage.replace(wal, "PRAGMA journal_mode=DELETE;"));
writeFileSync(resolve(destination, ".dockerignore"), "**/tests\n**/docs\n**/.env*\n**/node_modules\n");

const botPath = resolve(destination, "server/bot.mjs");
const bot = readFileSync(botPath, "utf8");
const pollingCatch = "console.warn('Telegram polling interrupted; retrying.');await wait(5000);";
const diagnosticCatch = `const retryAfter = Number.isFinite(e?.retryAfter) ? Math.max(1, Math.min(e.retryAfter, 60)) : 0;
        const details = { name: e?.name || "Error" };
        if (Number.isInteger(e?.code)) details.telegramCode = e.code;
        if (retryAfter) details.retryAfterSeconds = retryAfter;
        if (typeof e?.message === "string") details.message = e.message.slice(0, 160);
        console.warn("Telegram polling interrupted; retrying.", JSON.stringify(details));
        await wait(retryAfter ? retryAfter * 1000 : 5000);`;
if (bot.split(pollingCatch).length !== 2) {
  throw new Error("Expected exactly one Telegram polling retry handler in the pinned bot release.");
}
writeFileSync(botPath, bot.replace(pollingCatch, diagnosticCatch));
