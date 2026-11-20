# AGENTS.md

흥정 리그(Haggle League)에서 일하는 AI 코딩 에이전트와 사람이 같이 지키는 규칙이다. 설계서와 다르면 설계서를 고치거나 이 문서를 고친다. 둘이 어긋난 채로 두지 않는다.

## 폴더 구조

```
apps/
  sim/          하우스 봇 리그 시뮬레이터 CLI (pnpm sim)
  web/          Next.js: 로그인, 전략 편집기, 연습 경기 실시간 관전. /api는 rewrites로 API에 프록시
  mobile/       (7주차) Expo
  api/          Hono: Better Auth 로그인, 에이전트·버전 CRUD, 연습 경기 요청, 경기 조회
  worker/       BullMQ: 큐에서 경기를 꺼내 실행하고 턴·결과를 저장
packages/
  schema/       zod 스키마와 공유 타입. 다른 패키지에 의존하지 않는다
  engine/       규칙·점수·한도 추출·경기 진행. LLM과 I/O 없이 순수 TS
  agents/       하우스 봇, 프롬프트 조립과 LLM 호출, 무료 모델 허용 목록과 쿼터 차단기
  scenarios/    개발용 시나리오 10개. 시즌용 비공개 풀은 레포에 넣지 않는다
  db/           Drizzle 스키마와 마이그레이션. 테스트는 PGlite(메모리 Postgres)로 Docker 없이 돈다
docs/
  ai-log/       AI에게 맡긴 일, AI가 틀린 사례, 테스트로 잡은 과정
  case-studies/ 직무별 케이스 스터디
```

의존 방향: `schema ← engine ← agents ← apps`, `schema ← db ← apps`. 거꾸로 import하지 않는다. `engine`은 `agents`와 `db`를 모른다.

## 명령

```bash
pnpm install
pnpm check          # 전체 타입 검사 + 테스트 (turbo)
pnpm sim --matches 100 --seed 1 --out out/sim.jsonl
pnpm match --seller llm --buyer conceder --out out/match.json   # LLM 한 경기 (.env에 무료 키 필요)
```

로컬에서 API와 워커를 띄우려면 `.env.example`을 `.env`로 복사해 채운 뒤:

```bash
docker compose up -d   # Postgres, Redis
pnpm db:migrate
pnpm db:seed           # 개발용 시나리오. 운영 DB에는 넣지 않는다
pnpm api               # http://localhost:8787
pnpm worker            # LLM 키가 없으면 DEV_FAKE_LLM=1로 하우스 봇이 대신 말한다
pnpm web               # http://localhost:3000
```

스키마를 바꾸면 `pnpm db:generate`로 마이그레이션을 만들고 함께 커밋한다.

`pnpm match`의 하루 호출 수는 `.quota/usage.json`에 쌓인다. 지우면 자체 차단기가 초기화되므로 지우지 않는다.

엔진 속성 테스트의 경기 수는 `FC_MATCH_RUNS`로 바꾼다(기본 30,000경기, 행동 약 11만 개).

## 코딩 규칙

- TypeScript strict, `noUncheckedIndexedAccess`. `any` 대신 `unknown`을 받고 zod로 좁힌다.
- 패키지는 빌드 없이 `src/index.ts`를 바로 내보낸다. import 경로에 확장자를 붙이지 않는다.
- 의존성 버전은 `pnpm-workspace.yaml`의 `catalog:`에서만 정한다.
- 주석은 한국어로, "왜"를 적는다. 코드를 그대로 읽어 주는 주석은 쓰지 않는다.
- 금액은 원 단위 정수다. 점수만 실수다.

## 지켜야 할 불변식

이 항목을 건드리는 변경은 반드시 테스트를 같이 바꾼다.

1. **규칙은 코드가, 말은 LLM이.** 한도 검사, 수락 가능 여부, 점수 계산은 `engine`이 한다. LLM 출력은 `TurnOutput.safeParse` → `checkAction` 두 단계를 모두 통과해야 기록된다.
2. **상대 한도는 에이전트에게 가지 않는다.** `AgentView`에 필드를 추가하면 `match.test.ts`의 키 목록 테스트가 깨지도록 되어 있다. 깨지면 그 필드가 정말 공개해도 되는지 먼저 따진다.
3. **한도 밖 거래 0건.** `properties.test.ts`와 `pnpm sim`의 독립 재계산이 둘 다 지킨다.
4. **같은 시드면 같은 경기.** `Math.random`, `Date.now`를 엔진과 하우스 봇에서 쓰지 않는다. 난수는 `createRng(seed)`로만 만든다.
5. **두 한도는 서로 독립으로 뽑는다.** 한쪽에서 다른 쪽을 계산하면 상대 한도를 추론할 수 있다.
6. **시즌 시나리오는 비공개.** 레포에 들어간 시나리오는 공개된 것으로 본다.
7. **LLM은 무료 티어만 쓴다.** 요금이 나올 수 있는 경로를 코드와 계정 양쪽에서 막는다. 아래 "LLM 무료 티어 원칙"을 따른다.
8. **한도와 속마음은 경기가 끝나기 전 어떤 API 응답에도 없다.** 관전 이벤트(SSE)에는 끝난 뒤에도 담지 않는다. 전략 프롬프트는 주인 전용 경로에서만 나간다.
9. **남의 리소스는 404로 답한다.** 모든 API가 요청자와 소유자를 대조하고, 존재 여부도 알려 주지 않는다. `api.test.ts`에 다른 사용자로 요청하는 테스트가 있다.
10. **경기 반영은 한 번만.** 상태는 조건부 UPDATE로만 `queued → running → done/void`로 바뀌고, 턴은 `(match_id, turn_no)` 유니크로 막는다. 도중에 죽은 경기는 이어 붙이지 않고 무효로 한다. 턴은 기록되는 즉시 DB에 넣은 뒤 발행한다. 그래야 늦게 붙은 관전자가 DB에서 같은 턴을 받고, 무효가 된 경기에도 그때까지의 턴이 남는다.
11. **쓰기 요청은 우리 출처와 JSON만 받는다.** 다른 Origin의 쓰기와 `application/json`이 아닌 본문은 거부한다. `AUTH_DEV_LOGIN`은 운영에서 켜면 API가 시작되지 않는다.
12. **개발용 우회는 운영에서 켜지지 않는다.** `AUTH_DEV_LOGIN`, `DEV_FAKE_LLM`은 `NODE_ENV=production`이면 시작 단계에서 실패한다.

## LLM 무료 티어 원칙

2026-10-27 결정. 요금 폭탄 위험을 없애는 것이 비용 절감보다 우선이다.

**계정 쪽 (사람이 한다)**

- 결제 수단을 등록한 계정의 키는 쓰지 않는다. Gemini는 Cloud Billing이 연결되지 않은 AI Studio 프로젝트의 키만 쓴다. 결제를 연결하면 같은 키가 유료 티어로 바뀐다.
- OpenRouter는 크레딧을 충전하지 않는다. 크레딧이 있으면 `:free`가 아닌 모델 호출이 과금된다.
- 쿼터를 늘리려고 계정·프로젝트를 여러 개 만들지 않는다(약관 위반 위험).
- 키는 `.env`와 배포 환경 변수에만 둔다. 레포에 넣지 않는다.

**코드 쪽 (AI가 구현할 때 지킨다)**

- 호출 가능한 공급사·모델은 코드에 박힌 허용 목록으로만 정한다. 목록 밖 모델은 환경 변수로 지정해도 시작 단계에서 실패한다. OpenRouter는 `:free`로 끝나는 모델만 허용한다.
- 공급사가 막기 전에 우리가 먼저 멈춘다. 모델별 일일 호출·토큰 카운터를 Redis에 두고, 공식 한도의 80%에서 연습 경기부터 멈춘다.
- 쿼터 초과(429)는 재시도로 밀어붙이지 않는다. 지수 백오프 후에도 실패하면 경기를 무효 처리하고 다음 날로 미룬다.
- 연습 경기는 하우스 봇 상대로만, 심판 호출 없이, 하루 3회로 제한한다.
- 비용 지표는 "경기당 원"이 아니라 "경기당 호출 수·토큰"으로 잰다.

무료 티어는 입력을 학습에 쓸 수 있다(Gemini 무료 티어, Mistral 무료 플랜). 전략 프롬프트가 학습에 쓰일 수 있다는 사실을 이용 안내에 적고, 닉네임·계정 ID는 LLM에 보내지 않는다.

## AI에게 맡기는 일과 직접 하는 일

| AI에게 맡긴다 | 직접 한다 |
|---|---|
| 보일러플레이트, 설정 파일, 테스트 초안 | 게임 규칙과 점수 정의 변경 |
| 하우스 봇 대사, 시나리오 초안 | 시나리오 시세 확인(실제 거래가 조회) |
| 속성 테스트의 생성기 작성 | 테스트가 무엇을 보장하는지 검토 |
| 리팩터링, 타입 오류 수정 | 보안 경계(한도·전략 공개 범위) 결정 |
| 리포트·문서 초안 | API 키 발급, 비용 한도 설정, 배포 승인 |

AI가 만든 변경은 `pnpm check`가 통과해야 받는다. AI가 틀렸던 사례는 `docs/ai-log/`에 남긴다.

## AI 로그 쓰는 법

`docs/ai-log/YYYY-MM-DD-주제.md` 한 파일에 하나의 작업. 맡긴 일 → AI가 낸 결과 → 틀린 점과 잡아낸 방법 → 내가 내린 결정 순서로 쓴다.
