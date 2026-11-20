import type { HouseBotKind, Side, StrategyCard, StrategyParams } from "@haggle/schema";

// 모든 요청은 같은 출처의 /api로 보낸다. next.config의 rewrites가 API 서버로 넘긴다.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "include",
    ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `요청 실패 (${res.status})`);
  return data as T;
}

export interface AgentSummary {
  id: string;
  name: string;
  activeVersionId: string | null;
  version: number | null;
}

export interface AgentVersion {
  id: string;
  version: number;
  strategyPrompt: string;
  params: StrategyParams;
  createdAt: string;
}

export interface AgentDetail {
  id: string;
  name: string;
  activeVersionId: string | null;
  versions: AgentVersion[];
}

export type MatchStatus = "queued" | "running" | "done" | "void";

export interface MatchDetail {
  id: string;
  status: MatchStatus;
  scenarioId: string;
  sellerHouseBot: HouseBotKind | null;
  buyerHouseBot: HouseBotKind | null;
  outcome: "deal" | "walk_away" | "timeout" | "forfeit" | null;
  finalPrice: number | null;
  sellerScore: number | null;
  buyerScore: number | null;
  voidReason: string | null;
  limits?: { sellerFloor: number; buyerCeiling: number };
  turns: {
    turnNo: number;
    side: Side;
    message: string;
    action: "offer" | "accept" | "walk_away" | null;
    price: number | null;
    valid: boolean;
    privateNote?: string;
  }[];
}

export const api = {
  agents: () => request<AgentSummary[]>("GET", "/api/agents"),
  agent: (id: string) => request<AgentDetail>("GET", `/api/agents/${id}`),
  createAgent: (name: string, strategy: StrategyCard) =>
    request<{ id: string; version: number }>("POST", "/api/agents", { name, strategy }),
  saveVersion: (id: string, strategy: StrategyCard) =>
    request<{ id: string; version: number; created: boolean }>("POST", `/api/agents/${id}/versions`, { strategy }),
  practice: (agentId: string, opponent: HouseBotKind, role: Side) =>
    request<{ matchId: string }>("POST", "/api/practice", { agentId, opponent, role }),
  match: (id: string) => request<MatchDetail>("GET", `/api/matches/${id}`),
};
