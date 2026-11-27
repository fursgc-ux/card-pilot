import { cacheLife } from "next/cache";
import { appToday } from "./dates";

// 服务端页面用的"今天"：结果缓存一小时。
// 页面可以照常预先生成，没固定演示日期时最多一小时就换成新的一天，过期活动按时消失
export async function cachedToday(): Promise<string> {
  "use cache";
  cacheLife("hours");
  return appToday();
}
