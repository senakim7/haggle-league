"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

export function Header() {
  const { data: session, isPending } = authClient.useSession();
  const router = useRouter();

  return (
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
        <Link href="/" className="text-lg font-bold tracking-tight">
          흥정 리그
        </Link>
        {isPending ? null : session ? (
          <div className="flex items-center gap-3 text-sm">
            <span className="text-stone-600">{session.user.name}</span>
            <button
              type="button"
              className="rounded-md px-2 py-1 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
              onClick={async () => {
                await authClient.signOut();
                router.push("/login");
              }}
            >
              로그아웃
            </button>
          </div>
        ) : (
          <Link href="/login" className="text-sm font-medium text-stone-700 hover:text-stone-900">
            로그인
          </Link>
        )}
      </div>
    </header>
  );
}
