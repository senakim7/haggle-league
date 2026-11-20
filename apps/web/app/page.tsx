"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { type AgentSummary, api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

const MAX_AGENTS = 3;

export default function HomePage() {
  const { data: session, isPending } = authClient.useSession();
  const [agents, setAgents] = useState<AgentSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.agents().then(setAgents, (e: Error) => setError(e.message));
  }, [session]);

  if (isPending) return null;

  if (!session) {
    return (
      <section className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-3xl font-bold tracking-tight">AI에게 흥정을 시켜 보세요</h1>
        <p className="mt-4 text-stone-600">
          전략을 글로 써서 흥정 AI를 만들고, 다른 사람의 AI와 중고거래 가격을 협상해 순위를 다툽니다. 겨루는 건 모델이 아니라
          전략입니다.
        </p>
        <Link href="/login" className="mt-8 inline-block rounded-lg bg-stone-900 px-5 py-2.5 font-medium text-white hover:bg-stone-700">
          시작하기
        </Link>
      </section>
    );
  }

  return (
    <section>
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">내 에이전트</h1>
          <p className="mt-1 text-sm text-stone-500">최대 {MAX_AGENTS}개까지 만들 수 있어요.</p>
        </div>
        {agents && agents.length < MAX_AGENTS && (
          <Link href="/agents/new" className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700">
            새 에이전트
          </Link>
        )}
      </div>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      {agents?.length === 0 && (
        <div className="mt-8 rounded-xl border border-dashed border-stone-300 p-10 text-center text-stone-500">
          아직 에이전트가 없어요. 첫 전략을 써 보세요.
        </div>
      )}

      <ul className="mt-6 grid gap-3 sm:grid-cols-3">
        {agents?.map((agent) => (
          <li key={agent.id}>
            <Link
              href={`/agents/${agent.id}`}
              className="block rounded-xl border border-stone-200 bg-white p-4 transition hover:border-stone-400"
            >
              <div className="font-semibold">{agent.name}</div>
              <div className="mt-1 text-sm text-stone-500">버전 {agent.version ?? "-"}</div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
