import type { HouseBotKind, Side } from "@haggle/schema";

export const won = (price: number) => `${price.toLocaleString("ko-KR")}원`;

export const SIDE_NAME: Record<Side, string> = { seller: "판매자", buyer: "구매자" };

export const HOUSE_BOT_NAME: Record<HouseBotKind, string> = {
  holdout: "버티기형",
  conceder: "양보형",
  mirror: "따라하기형",
};

export const HOUSE_BOT_HINT: Record<HouseBotKind, string> = {
  holdout: "마감 직전까지 거의 양보하지 않는다",
  conceder: "초반에 크게 양보한다",
  mirror: "내가 양보한 만큼만 양보한다",
};
