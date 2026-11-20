import { createHouseBot, type LlmCallLog } from "@haggle/agents";
import { agentVersions, type Db, matches, scenarios, turns } from "@haggle/db";
import { type Agent, type MatchResult, runMatch, type TurnRecord } from "@haggle/engine";
import { type HouseBotKind, type MatchEvent, Scenario, type Side, type StrategyCard } from "@haggle/schema";
import { and, eq } from "drizzle-orm";

export interface ExecuteDeps {
  // 에이전트 버전의 전략으로 LLM 에이전트를 만든다. 테스트에서는 목 모델로 바꾼다.
  createVersionAgent(strategy: StrategyCard, onCall: (call: LlmCallLog) => void): Agent;
  modelKey: string;
  // 관전 이벤트 발행. 발행이 실패해도 경기는 계속한다(관전자는 DB에서 다시 받는다).
  publish?: (matchId: string, event: MatchEvent) => Promise<void>;
}

export type ExecuteOutcome =
  | { status: "done"; result: MatchResult }
  | { status: "void"; reason: string }
  | { status: "skipped"; current: string };

// 같은 작업이 두 번 실행돼도(워커 재시작, 중복 전달) 결과가 한 번만 반영되게 한다.
// 상태는 조건부 UPDATE로만 queued → running → done(또는 void) 순서로 바뀐다.
// 턴은 기록되는 즉시 저장·발행한다. 무효가 된 경기에도 그때까지의 턴은 남는다.
export async function executeMatch(db: Db, matchId: string, deps: ExecuteDeps): Promise<ExecuteOutcome> {
  const publish = async (event: MatchEvent) => {
    try {
      await deps.publish?.(matchId, event);
    } catch (error) {
      console.error(`관전 이벤트 발행 실패 ${matchId}:`, error);
    }
  };

  const [claimed] = await db
    .update(matches)
    .set({ status: "running", startedAt: new Date(), modelKey: deps.modelKey })
    .where(and(eq(matches.id, matchId), eq(matches.status, "queued")))
    .returning();

  if (!claimed) {
    const [current] = await db.select({ status: matches.status }).from(matches).where(eq(matches.id, matchId));
    if (current?.status === "running") {
      // 이전 워커가 경기 도중 죽었다. 반쯤 돈 경기를 이어 붙이지 않고 무효로 끝낸다.
      const reason = "워커가 경기 도중 중단됨";
      await markVoid(db, matchId, reason);
      await publish({ type: "end", status: "void" });
      return { status: "void", reason };
    }
    return { status: "skipped", current: current?.status ?? "missing" };
  }

  const calls: LlmCallLog[] = [];
  const usage = (side: Side, turnNo: number) => {
    const mine = calls.filter((c) => c.role === side && c.turnNo === turnNo);
    return {
      tokensIn: sum(mine.map((c) => c.inputTokens)),
      tokensOut: sum(mine.map((c) => c.outputTokens)),
      latencyMs: sum(mine.map((c) => c.latencyMs)),
    };
  };

  const saveTurn = async (t: TurnRecord) => {
    const action = t.action?.type ?? null;
    const price = t.action?.type === "offer" ? t.action.price : null;
    await db
      .insert(turns)
      .values({
        matchId,
        turnNo: t.turnNo,
        side: t.side,
        message: t.message,
        privateNote: t.privateNote,
        action,
        price,
        valid: t.valid,
        retries: t.retries,
        error: t.error ?? null,
        ...usage(t.side, t.turnNo),
      })
      .onConflictDoNothing();
    // 속마음은 발행하지 않는다. 경기가 끝난 뒤 조회 API에서만 공개된다.
    await publish({ type: "turn", turnNo: t.turnNo, side: t.side, message: t.message, action, price, valid: t.valid });
  };

  let result: MatchResult;
  try {
    const [scenarioRow] = await db.select().from(scenarios).where(eq(scenarios.id, claimed.scenarioId));
    const scenario = Scenario.parse(scenarioRow);
    const agentFor = async (side: Side): Promise<Agent> => {
      const versionId = side === "seller" ? claimed.sellerVersionId : claimed.buyerVersionId;
      const bot = side === "seller" ? claimed.sellerHouseBot : claimed.buyerHouseBot;
      if (bot) return createHouseBot(bot as HouseBotKind);
      const [version] = await db.select().from(agentVersions).where(eq(agentVersions.id, versionId!));
      if (!version) throw new Error(`에이전트 버전이 없습니다: ${versionId}`);
      return deps.createVersionAgent({ prompt: version.strategyPrompt, params: version.params }, (call) => calls.push(call));
    };
    result = await runMatch({
      scenario,
      // 한도는 경기를 만들 때 정해 DB에 저장한 값을 쓴다. 다시 뽑지 않는다.
      limits: { sellerFloor: claimed.sellerFloor, buyerCeiling: claimed.buyerCeiling },
      seller: await agentFor("seller"),
      buyer: await agentFor("buyer"),
      onTurn: saveTurn,
    });
  } catch (error) {
    // LLM 장애·쿼터 소진이면 경기를 무효로 하고 점수에 반영하지 않는다.
    const reason = error instanceof Error ? error.message : String(error);
    await markVoid(db, matchId, reason);
    await publish({ type: "end", status: "void" });
    return { status: "void", reason };
  }

  const updated = await db
    .update(matches)
    .set({
      status: "done",
      outcome: result.outcome,
      finalPrice: result.finalPrice,
      sellerScore: result.sellerScore,
      buyerScore: result.buyerScore,
      forfeitedBy: result.forfeitedBy,
      llmCalls: calls.length,
      tokensIn: sum(calls.map((c) => c.inputTokens)),
      tokensOut: sum(calls.map((c) => c.outputTokens)),
      finishedAt: new Date(),
    })
    .where(and(eq(matches.id, matchId), eq(matches.status, "running")))
    .returning({ id: matches.id });
  // 그사이 다른 쪽이 경기를 무효로 바꿨다면 결과를 덮어쓰지 않는다.
  if (updated.length === 0) return { status: "skipped", current: "changed" };
  await publish({ type: "end", status: "done" });
  return { status: "done", result };
}

async function markVoid(db: Db, matchId: string, reason: string) {
  await db
    .update(matches)
    .set({ status: "void", voidReason: reason.slice(0, 500), finishedAt: new Date() })
    .where(and(eq(matches.id, matchId), eq(matches.status, "running")));
}

function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}
