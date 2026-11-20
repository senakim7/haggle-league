import { createHouseBot, type LlmCallLog } from "@haggle/agents";
import type { Agent, AgentView } from "@haggle/engine";

// 개발·시연 전용. 따라하기형 봇이 LLM처럼 잠깐 뜸을 들이고 답한다. 무료 쿼터를 쓰지 않고 실시간 관전을 확인하려고 둔다.
const THINKING_MS = 900;

export function createFakeLlmAgent(onCall: (call: LlmCallLog) => void, delayMs = THINKING_MS): Agent {
  const bot = createHouseBot("mirror");
  return async (view: AgentView) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    onCall({
      turnNo: view.turnNo,
      role: view.role,
      isRetry: view.retryError !== undefined,
      attempt: 0,
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: delayMs,
      result: "ok",
    });
    return bot(view);
  };
}
