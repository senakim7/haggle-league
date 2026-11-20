import { createAuthClient } from "better-auth/react";

// baseURL을 비워 두면 현재 출처의 /api/auth로 요청한다(rewrites로 API에 전달).
export const authClient = createAuthClient();
