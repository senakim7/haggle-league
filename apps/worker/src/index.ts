import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  apiKeyEnvName,
  createLanguageModel,
  createLlmAgent,
  DEFAULT_FREE_MODEL_KEY,
  QuotaGuard,
  resolveFreeModel,
} from "@haggle/agents";
import { createDb } from "@haggle/db";
import { MATCH_QUEUE, MatchJob, matchChannel } from "@haggle/schema";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { createFakeLlmAgent } from "./dev-fake-llm";
import { type ExecuteDeps, executeMatch } from "./execute-match";
import { RedisQuotaStore } from "./redis-quota-store";

const root = process.env.INIT_CWD ?? process.cwd();
const envPath = resolve(root, ".env");
if (existsSync(envPath)) process.loadEnvFile(envPath);

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name}이(가) 없습니다. .env를 확인하세요.`);
  return value;
}

const db = createDb(required("DATABASE_URL"));
const redisUrl = required("REDIS_URL");
const publisher = new Redis(redisUrl);

// 키 없이 실시간 관전을 개발·시연하려고 LLM 대신 하우스 봇이 천천히 말하게 한다. 운영에서는 켤 수 없다.
const fakeLlm = process.env.DEV_FAKE_LLM === "1";
if (fakeLlm && process.env.NODE_ENV === "production") throw new Error("DEV_FAKE_LLM은 운영 환경에서 켤 수 없습니다.");

function llmDeps(): Pick<ExecuteDeps, "createVersionAgent" | "modelKey"> {
  if (fakeLlm) return { modelKey: "dev/fake-llm", createVersionAgent: (_strategy, onCall) => createFakeLlmAgent(onCall) };
  // 허용 목록 밖의 모델이면 여기서 바로 실패한다(AGENTS.md 불변식 7).
  const freeModel = resolveFreeModel(process.env.LEAGUE_MODEL ?? DEFAULT_FREE_MODEL_KEY);
  const guard = new QuotaGuard(new RedisQuotaStore(new Redis(redisUrl)), freeModel);
  const model = process.env[apiKeyEnvName(freeModel)] ? createLanguageModel(freeModel, process.env) : null;
  return {
    modelKey: freeModel.key,
    createVersionAgent: (strategy, onCall) => {
      if (!model) throw new Error(`${freeModel.key}의 API 키가 없습니다.`);
      return createLlmAgent({ model, strategy, guard, onCall });
    },
  };
}

const deps: ExecuteDeps = {
  ...llmDeps(),
  publish: async (matchId, event) => {
    await publisher.publish(matchChannel(matchId), JSON.stringify(event));
  },
};

// 공급사 요청 한도에 맞춰 동시에 5경기까지만 돌린다.
const CONCURRENCY = 5;

const worker = new Worker<MatchJob>(
  MATCH_QUEUE,
  async (job) => {
    const { matchId } = MatchJob.parse(job.data);
    const outcome = await executeMatch(db, matchId, deps);
    console.log(`경기 ${matchId}: ${outcome.status}${outcome.status === "void" ? ` (${outcome.reason})` : ""}`);
    return outcome.status;
  },
  { connection: new Redis(redisUrl, { maxRetriesPerRequest: null }), concurrency: CONCURRENCY },
);

worker.on("failed", (job, err) => console.error(`작업 실패 ${job?.id}:`, err));
console.log(`워커 시작: ${MATCH_QUEUE} 큐, 동시 ${CONCURRENCY}경기, 모델 ${deps.modelKey}`);

const shutdown = async () => {
  await worker.close();
  await db.$close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
