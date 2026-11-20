import { matches, scenarios, turns } from "@haggle/db";
import { createTestDb } from "@haggle/db/testing";
import { devScenarios } from "@haggle/scenarios";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { createAuth } from "../src/auth";
import { MemoryMatchEvents } from "../src/match-events";

const ORIGIN = "http://localhost:3000";
let db: Awaited<ReturnType<typeof createTestDb>>;
let app: ReturnType<typeof createApp>;
const events = new MemoryMatchEvents();

beforeAll(async () => {
  db = await createTestDb();
  await db.insert(scenarios).values(devScenarios);
  const auth = createAuth(db, { secret: "test-secret-test-secret-test-secret-0123", baseURL: "http://localhost:8787", webOrigin: ORIGIN, devLogin: true });
  app = createApp({ db, auth, webOrigin: ORIGIN, events, queue: { enqueue: async () => {} } });
});
afterAll(() => db.$close());

async function matchWithTurns(status: "running" | "done", turnCount: number) {
  const [m] = await db
    .insert(matches)
    .values({
      kind: "practice",
      status,
      scenarioId: "ipad-air-5-64",
      seed: 1,
      sellerHouseBot: "holdout",
      buyerHouseBot: "conceder",
      sellerFloor: 561_000,
      buyerCeiling: 627_000,
    })
    .returning();
  for (let n = 1; n <= turnCount; n++) {
    await db.insert(turns).values({
      matchId: m!.id,
      turnNo: n,
      side: n % 2 === 1 ? "seller" : "buyer",
      message: `${n}턴 메시지`,
      privateNote: "비밀 속마음",
      action: "offer",
      price: 600_000 + n,
      valid: true,
      retries: 0,
    });
  }
  return m!.id;
}

interface SseEvent {
  event: string;
  id?: string;
  data: string;
}

// SSE 본문을 이벤트 단위로 읽는다. 다음 이벤트가 올 때까지 기다리는 next()를 준다.
function sseReader(res: Response) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  return {
    async next(): Promise<SseEvent | null> {
      while (true) {
        const end = buffer.indexOf("\n\n");
        if (end >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (block.startsWith(":")) continue; // 하트비트
          const fields = Object.fromEntries(
            block.split("\n").map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1).trimStart()]),
          );
          return { event: fields.event ?? "message", data: fields.data ?? "", ...(fields.id && { id: fields.id }) };
        }
        const { value, done } = await reader.read();
        if (done) return null;
        buffer += decoder.decode(value, { stream: true });
      }
    },
    raw: () => buffer,
  };
}

async function readAll(res: Response): Promise<SseEvent[]> {
  const r = sseReader(res);
  const out: SseEvent[] = [];
  for (let e = await r.next(); e; e = await r.next()) out.push(e);
  return out;
}

describe("GET /api/matches/:id/stream", () => {
  it("replays a finished match and closes with an end event, without private notes", async () => {
    const id = await matchWithTurns("done", 3);
    const res = await app.request(`/api/matches/${id}/stream`);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const all = await readAll(res);
    expect(all.map((e) => [e.event, e.id])).toEqual([
      ["turn", "1"],
      ["turn", "2"],
      ["turn", "3"],
      ["end", undefined],
    ]);
    expect(JSON.parse(all[3]!.data)).toEqual({ type: "end", status: "done" });
    expect(all.map((e) => e.data).join()).not.toContain("비밀 속마음");
    expect(all.map((e) => e.data).join()).not.toContain("561000");
  });

  it("resumes after Last-Event-ID", async () => {
    const id = await matchWithTurns("done", 3);
    const all = await readAll(await app.request(`/api/matches/${id}/stream`, { headers: { "last-event-id": "2" } }));
    expect(all.map((e) => e.id ?? e.event)).toEqual(["3", "end"]);
  });

  it("streams turns as they are published, skipping ones it already sent, then unsubscribes", async () => {
    const id = await matchWithTurns("running", 1);
    const res = await app.request(`/api/matches/${id}/stream`);
    const r = sseReader(res);
    expect((await r.next())?.id).toBe("1");
    expect(events.subscriberCount(id)).toBe(1);

    const live = (turnNo: number) => ({ type: "turn" as const, turnNo, side: "buyer" as const, message: "라이브", action: "offer" as const, price: 600_100, valid: true });
    events.publish(id, live(1)); // DB에서 이미 보낸 턴이 다시 와도 한 번만 보낸다
    events.publish(id, live(2));
    events.publish(id, { type: "end", status: "done" });

    expect((await r.next())?.id).toBe("2");
    expect((await r.next())?.event).toBe("end");
    expect(await r.next()).toBeNull();
    expect(events.subscriberCount(id)).toBe(0);
  });

  it("answers 404 for unknown or malformed match ids", async () => {
    expect((await app.request("/api/matches/not-a-uuid/stream")).status).toBe(404);
    expect((await app.request("/api/matches/00000000-0000-4000-8000-000000000000/stream")).status).toBe(404);
  });

  it("keeps limits hidden from the stream even for a void match", async () => {
    const id = await matchWithTurns("running", 2);
    await db.update(matches).set({ status: "void" }).where(eq(matches.id, id));
    const all = await readAll(await app.request(`/api/matches/${id}/stream`));
    expect(JSON.parse(all.at(-1)!.data)).toEqual({ type: "end", status: "void" });
    expect(all.map((e) => e.data).join()).not.toContain("627000");
  });
});
