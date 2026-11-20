"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { authClient } from "@/lib/auth-client";

// 개발용 이메일 로그인은 API가 AUTH_DEV_LOGIN=1일 때만 받는다. 운영 빌드에서는 폼 자체를 숨긴다.
const showDevLogin = process.env.NODE_ENV !== "production";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"signIn" | "signUp">("signUp");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function social(provider: "kakao" | "github") {
    setError(null);
    const { error } = await authClient.signIn.social({ provider, callbackURL: `${window.location.origin}/` });
    if (error) setError(error.message ?? "로그인하지 못했어요");
  }

  async function devLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    const { error } =
      mode === "signUp"
        ? await authClient.signUp.email({ email, password, name: String(form.get("name")) })
        : await authClient.signIn.email({ email, password });
    setBusy(false);
    if (error) return setError(error.message ?? "로그인하지 못했어요");
    router.push("/");
  }

  return (
    <section className="mx-auto max-w-sm py-10">
      <h1 className="text-2xl font-bold tracking-tight">로그인</h1>
      <p className="mt-2 text-sm text-stone-500">닉네임과 계정 ID만 받아요. 이메일은 저장하지 않아요.</p>

      <div className="mt-6 grid gap-2">
        <button
          type="button"
          onClick={() => social("kakao")}
          className="rounded-lg bg-[#FEE500] px-4 py-2.5 font-medium text-[#191600] hover:brightness-95"
        >
          카카오로 시작하기
        </button>
        <button
          type="button"
          onClick={() => social("github")}
          className="rounded-lg bg-stone-900 px-4 py-2.5 font-medium text-white hover:bg-stone-700"
        >
          GitHub로 시작하기
        </button>
      </div>

      {showDevLogin && (
        <form onSubmit={devLogin} className="mt-8 grid gap-3 rounded-xl border border-dashed border-amber-400 bg-amber-50 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-800">개발용 로그인</span>
            <button
              type="button"
              className="text-xs text-amber-800 underline"
              onClick={() => setMode(mode === "signUp" ? "signIn" : "signUp")}
            >
              {mode === "signUp" ? "이미 계정이 있어요" : "새로 만들기"}
            </button>
          </div>
          {mode === "signUp" && (
            <input name="name" required placeholder="닉네임" className="rounded-md border border-stone-300 bg-white px-3 py-2" />
          )}
          <input name="email" type="email" required placeholder="이메일" className="rounded-md border border-stone-300 bg-white px-3 py-2" />
          <input
            name="password"
            type="password"
            required
            minLength={8}
            placeholder="비밀번호 (8자 이상)"
            className="rounded-md border border-stone-300 bg-white px-3 py-2"
          />
          <button disabled={busy} className="rounded-md bg-amber-600 px-3 py-2 font-medium text-white hover:bg-amber-700 disabled:opacity-50">
            {mode === "signUp" ? "가입하고 시작" : "로그인"}
          </button>
        </form>
      )}

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
    </section>
  );
}
