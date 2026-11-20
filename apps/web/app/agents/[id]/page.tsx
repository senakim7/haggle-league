"use client";

import { type HouseBotKind, type Side, STRATEGY_PROMPT_MAX_LENGTH, StrategyCard } from "@haggle/schema";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { type AgentDetail, ApiError, api } from "@/lib/api";
import { HOUSE_BOT_HINT, HOUSE_BOT_NAME, SIDE_NAME } from "@/lib/format";

const EMPTY: StrategyCard = { prompt: "", params: { openingAggression: 50, concessionSpeed: 50 } };

export default function AgentEditorPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === "new";
  const router = useRouter();

  const [agent, setAgent] = useState<AgentDetail | null>(null);
  const [name, setName] = useState("");
  const [strategy, setStrategy] = useState<StrategyCard>(EMPTY);
  const [opponent, setOpponent] = useState<HouseBotKind>("conceder");
  const [role, setRole] = useState<Side>("seller");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (isNew) return;
    api.agent(id).then(
      (a) => {
        setAgent(a);
        const active = a.versions.find((v) => v.id === a.activeVersionId) ?? a.versions[0];
        if (active) setStrategy({ prompt: active.strategyPrompt, params: active.params });
      },
      (e: Error) => setMessage({ kind: "error", text: e.message }),
    );
  }, [id, isNew]);

  const valid = StrategyCard.safeParse(strategy).success && (!isNew || name.trim().length > 0);

  // 저장하고 그 버전의 에이전트 ID를 돌려준다. 내용이 같으면 서버가 새 버전을 만들지 않는다.
  async function save(): Promise<string> {
    if (isNew) {
      const created = await api.createAgent(name.trim(), strategy);
      return created.id;
    }
    const saved = await api.saveVersion(id, strategy);
    setMessage({ kind: "ok", text: saved.created ? `버전 ${saved.version}으로 저장했어요` : "바뀐 내용이 없어요" });
    if (saved.created) setAgent(await api.agent(id));
    return id;
  }

  async function run(action: "save" | "practice") {
    setBusy(true);
    setMessage(null);
    try {
      const agentId = await save();
      if (action === "practice") {
        const { matchId } = await api.practice(agentId, opponent, role);
        router.push(`/matches/${matchId}`);
        return;
      }
      if (isNew) router.replace(`/agents/${agentId}`);
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof ApiError ? e.message : "저장하지 못했어요" });
    } finally {
      setBusy(false);
    }
  }

  const setParam = (key: keyof StrategyCard["params"]) => (value: number) =>
    setStrategy((s) => ({ ...s, params: { ...s.params, [key]: value } }));

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_16rem]">
      <section>
        {isNew ? (
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={30}
            placeholder="에이전트 이름"
            className="w-full border-b border-stone-300 bg-transparent pb-2 text-2xl font-bold tracking-tight outline-none focus:border-stone-900"
          />
        ) : (
          <h1 className="text-2xl font-bold tracking-tight">{agent?.name ?? " "}</h1>
        )}

        <label className="mt-6 block">
          <span className="flex items-baseline justify-between text-sm font-medium">
            전략 프롬프트
            <span className={strategy.prompt.length > STRATEGY_PROMPT_MAX_LENGTH ? "text-red-600" : "text-stone-400"}>
              {strategy.prompt.length.toLocaleString()} / {STRATEGY_PROMPT_MAX_LENGTH.toLocaleString()}
            </span>
          </span>
          <textarea
            value={strategy.prompt}
            onChange={(e) => setStrategy((s) => ({ ...s, prompt: e.target.value }))}
            rows={10}
            placeholder={"예) 첫 제시는 시세 상단보다 10% 높게 부른다.\n상대가 양보한 폭의 절반만 양보한다.\n물건 정보에 있는 장점만 근거로 든다."}
            className="mt-2 w-full rounded-xl border border-stone-300 bg-white p-4 leading-relaxed outline-none focus:border-stone-900"
          />
        </label>
        <p className="mt-2 text-xs text-stone-500">
          무료 LLM으로 경기를 돌려서, 전략 프롬프트가 모델 공급사의 학습에 쓰일 수 있어요. 개인정보는 적지 마세요.
        </p>

        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          <Slider label="첫 제시 강도" left="시세 근처" right="아주 세게" value={strategy.params.openingAggression} onChange={setParam("openingAggression")} />
          <Slider label="양보 속도" left="거의 안 함" right="빠르게" value={strategy.params.concessionSpeed} onChange={setParam("concessionSpeed")} />
        </div>

        <div className="mt-8 rounded-xl border border-stone-200 bg-white p-4">
          <div className="text-sm font-medium">연습 경기</div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              <span className="text-stone-500">상대 하우스 봇</span>
              <select
                value={opponent}
                onChange={(e) => setOpponent(e.target.value as HouseBotKind)}
                className="mt-1 w-full rounded-md border border-stone-300 bg-white px-2 py-1.5"
              >
                {(Object.keys(HOUSE_BOT_NAME) as HouseBotKind[]).map((k) => (
                  <option key={k} value={k}>
                    {HOUSE_BOT_NAME[k]} · {HOUSE_BOT_HINT[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="text-stone-500">내 역할</span>
              <select value={role} onChange={(e) => setRole(e.target.value as Side)} className="mt-1 w-full rounded-md border border-stone-300 bg-white px-2 py-1.5">
                {(["seller", "buyer"] as const).map((s) => (
                  <option key={s} value={s}>
                    {SIDE_NAME[s]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="mt-2 text-xs text-stone-500">하루 3회까지 할 수 있어요.</p>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!valid || busy}
            onClick={() => run("practice")}
            className="rounded-lg bg-stone-900 px-5 py-2.5 font-medium text-white hover:bg-stone-700 disabled:opacity-40"
          >
            저장하고 연습 경기
          </button>
          <button
            type="button"
            disabled={!valid || busy}
            onClick={() => run("save")}
            className="rounded-lg border border-stone-300 px-5 py-2.5 font-medium hover:bg-stone-100 disabled:opacity-40"
          >
            저장
          </button>
          {message && (
            <span role="status" className={`text-sm ${message.kind === "error" ? "text-red-600" : "text-stone-600"}`}>
              {message.text}
            </span>
          )}
        </div>
      </section>

      {!isNew && agent && (
        <aside>
          <div className="text-sm font-medium">버전</div>
          <ol className="mt-3 grid gap-2">
            {agent.versions.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  onClick={() => setStrategy({ prompt: v.strategyPrompt, params: v.params })}
                  className="w-full rounded-lg border border-stone-200 bg-white p-3 text-left text-sm hover:border-stone-400"
                >
                  <div className="flex justify-between">
                    <span className="font-medium">v{v.version}</span>
                    {v.id === agent.activeVersionId && <span className="text-xs text-emerald-700">사용 중</span>}
                  </div>
                  <div className="mt-1 line-clamp-2 text-stone-500">{v.strategyPrompt || "(빈 전략)"}</div>
                </button>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-stone-400">버전을 누르면 편집기로 불러와요. 저장하면 새 버전이 돼요.</p>
        </aside>
      )}
    </div>
  );
}

function Slider(props: { label: string; left: string; right: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between font-medium">
        {props.label}
        <span className="tabular-nums text-stone-500">{props.value}</span>
      </span>
      <input
        type="range"
        min={0}
        max={100}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="mt-2 w-full accent-stone-900"
      />
      <span className="flex justify-between text-xs text-stone-400">
        <span>{props.left}</span>
        <span>{props.right}</span>
      </span>
    </label>
  );
}
