"use client";

import { MatchEvent, type Side } from "@haggle/schema";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, type MatchDetail, type MatchStatus } from "@/lib/api";
import { HOUSE_BOT_NAME, SIDE_NAME, won } from "@/lib/format";

type Turn = MatchDetail["turns"][number];

const STATUS_LABEL: Record<MatchStatus, string> = { queued: "대기 중", running: "진행 중", done: "종료", void: "무효" };

export default function MatchPage() {
  const { id } = useParams<{ id: string }>();
  const [match, setMatch] = useState<MatchDetail | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [status, setStatus] = useState<MatchStatus>("queued");
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    api.match(id).then(
      (m) => {
        if (cancelled) return;
        setMatch(m);
        setStatus((s) => (s === "done" || s === "void" ? s : m.status === "queued" && s === "running" ? s : m.status));
      },
      (e: Error) => setError(e.message),
    );

    // 지난 턴은 서버가 DB에서 먼저 보내 주고, 끊기면 브라우저가 Last-Event-ID로 이어 붙는다.
    const source = new EventSource(`/api/matches/${id}/stream`);
    source.addEventListener("turn", (e) => {
      const parsed = MatchEvent.safeParse(JSON.parse((e as MessageEvent<string>).data));
      if (!parsed.success || parsed.data.type !== "turn") return;
      const { type: _type, ...turn } = parsed.data;
      setStatus((s) => (s === "queued" ? "running" : s));
      setTurns((prev) => (prev.some((t) => t.turnNo === turn.turnNo) ? prev : [...prev, turn].sort((a, b) => a.turnNo - b.turnNo)));
    });
    source.addEventListener("end", async (e) => {
      source.close();
      const parsed = MatchEvent.safeParse(JSON.parse((e as MessageEvent<string>).data));
      if (parsed.success && parsed.data.type === "end") setStatus(parsed.data.status);
      // 끝난 뒤에야 한도와 속마음이 공개된다.
      const full = await api.match(id);
      if (cancelled) return;
      setMatch(full);
      setTurns(full.turns);
    });
    return () => {
      cancelled = true;
      source.close();
    };
  }, [id]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, status]);

  const label = (side: Side) => {
    const bot = side === "seller" ? match?.sellerHouseBot : match?.buyerHouseBot;
    return bot ? HOUSE_BOT_NAME[bot] : "내 에이전트";
  };
  const live = status === "queued" || status === "running";
  const nextSide: Side = turns.at(-1)?.side === "seller" ? "buyer" : "seller";

  return (
    <div className="mx-auto max-w-2xl">
      <div className="flex items-center justify-between">
        <div>
          <Link href="/" className="text-sm text-stone-500 hover:text-stone-900">
            ← 내 에이전트
          </Link>
          <h1 className="mt-1 text-xl font-bold tracking-tight">
            <span className="text-seller">판매자 {label("seller")}</span>
            <span className="mx-2 text-stone-400">vs</span>
            <span className="text-buyer">구매자 {label("buyer")}</span>
          </h1>
        </div>
        <span
          aria-live="polite"
          className={`rounded-full px-3 py-1 text-xs font-medium ${
            live ? "bg-amber-100 text-amber-800" : status === "void" ? "bg-stone-200 text-stone-600" : "bg-emerald-100 text-emerald-800"
          }`}
        >
          {STATUS_LABEL[status]}
        </span>
      </div>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      <ol className="mt-6 grid gap-3" aria-live="polite">
        {turns.map((t) => (
          <li key={t.turnNo} className={`animate-turn-in flex ${t.side === "buyer" ? "justify-end" : ""}`}>
            <div className={`max-w-[80%] ${t.side === "buyer" ? "text-right" : ""}`}>
              <div className="text-xs text-stone-400">
                {t.turnNo}턴 · {SIDE_NAME[t.side]}
              </div>
              <div
                className={`mt-1 inline-block rounded-2xl px-4 py-2.5 text-left leading-relaxed ${
                  t.side === "seller" ? "rounded-tl-sm bg-white ring-1 ring-stone-200" : "rounded-tr-sm bg-buyer/10 ring-1 ring-buyer/20"
                }`}
              >
                {t.message || <span className="text-stone-400">(말 없음)</span>}
              </div>
              <div className="mt-1">
                <ActionBadge turn={t} />
              </div>
              {t.privateNote && <div className="mt-1 text-xs italic text-stone-500">속마음: {t.privateNote}</div>}
            </div>
          </li>
        ))}
        {live && (
          <li className={`flex ${nextSide === "buyer" ? "justify-end" : ""}`}>
            <div className="rounded-2xl bg-stone-100 px-4 py-2.5 text-sm text-stone-500">
              {status === "queued" ? "경기 시작을 기다리는 중…" : `${SIDE_NAME[nextSide]}가 생각하는 중…`}
            </div>
          </li>
        )}
      </ol>

      {!live && match && <Result match={match} />}
      <div ref={bottom} />
    </div>
  );
}

function ActionBadge({ turn }: { turn: Turn }) {
  if (!turn.valid) return <span className="text-xs font-medium text-red-600">규칙 위반</span>;
  if (turn.action === "offer" && turn.price !== null)
    return <span className="text-sm font-semibold tabular-nums">{won(turn.price)} 제시</span>;
  if (turn.action === "accept") return <span className="text-sm font-semibold text-emerald-700">수락</span>;
  if (turn.action === "walk_away") return <span className="text-sm font-semibold text-stone-500">결렬</span>;
  return null;
}

function Result({ match }: { match: MatchDetail }) {
  if (match.status === "void") {
    return (
      <div className="mt-8 rounded-xl border border-stone-200 bg-white p-5 text-sm text-stone-600">
        경기가 무효 처리됐어요. 점수에 반영되지 않아요.
        {match.voidReason && <div className="mt-1 text-xs text-stone-400">사유: {match.voidReason}</div>}
      </div>
    );
  }
  const headline =
    match.outcome === "deal" && match.finalPrice !== null
      ? `${won(match.finalPrice)}에 거래 성사`
      : match.outcome === "walk_away"
        ? "결렬"
        : match.outcome === "timeout"
          ? "12턴이 지나 결렬"
          : "기권";
  const limits = match.limits;

  return (
    <div className="mt-8 rounded-xl border border-stone-200 bg-white p-5">
      <div className="text-lg font-bold">{headline}</div>
      <div className="mt-2 flex gap-6 text-sm">
        <span>
          판매자 점수 <b className="tabular-nums">{(match.sellerScore ?? 0).toFixed(2)}</b>
        </span>
        <span>
          구매자 점수 <b className="tabular-nums">{(match.buyerScore ?? 0).toFixed(2)}</b>
        </span>
      </div>
      {limits && <LimitBand floor={limits.sellerFloor} ceiling={limits.buyerCeiling} price={match.finalPrice} />}
    </div>
  );
}

// 경기 뒤 공개되는 두 한도 사이에서 거래가가 어디에 떨어졌는지 보여 준다.
function LimitBand({ floor, ceiling, price }: { floor: number; ceiling: number; price: number | null }) {
  const pad = (ceiling - floor) * 0.25;
  const lo = floor - pad;
  const span = ceiling + pad - lo;
  const at = (v: number) => `${((v - lo) / span) * 100}%`;
  return (
    <figure className="mt-5">
      <figcaption className="text-xs font-medium text-stone-500">한도 공개</figcaption>
      <div className="relative mt-6 h-3 rounded-full bg-stone-100">
        <div className="absolute inset-y-0 rounded-full bg-emerald-200" style={{ left: at(floor), width: `${((ceiling - floor) / span) * 100}%` }} />
        {price !== null && (
          <div className="absolute -top-6 -translate-x-1/2 text-center" style={{ left: at(price) }}>
            <div className="text-xs font-semibold tabular-nums">{won(price)}</div>
            <div className="mx-auto mt-0.5 h-5 w-0.5 bg-stone-900" />
          </div>
        )}
      </div>
      {/* 좁은 화면에서도 겹치지 않게 막대 위치 대신 양 끝에 둔다. 초록 구간이 두 한도 사이다. */}
      <div className="mt-2 flex justify-between gap-4 text-xs tabular-nums text-stone-500">
        <span>판매자 최저 {won(floor)}</span>
        <span className="text-right">구매자 최고 {won(ceiling)}</span>
      </div>
    </figure>
  );
}
