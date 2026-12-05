// 记账接口的外壳：口令校验、请求大小、把结果换成 HTTP 回复。路由文件只负责把依赖传进来，方便测试。
//
// 口令（身份认证）：快捷指令在请求头里带 Authorization: Bearer <口令>。
// 口令是 .env.local 里的 CARD_PILOT_INGEST_TOKEN（至少 32 个字符的随机串），只有你自己的快捷指令知道。
// 没配口令时接口直接关着，不会"没口令也能写"。比对用固定时长的比较，免得靠响应快慢一位一位猜出口令。

import { createHash, timingSafeEqual } from "node:crypto";
import { ingestApplePay, type ApplePayInput, type IngestDeps } from "./ingest";
import type { TransactionStore } from "./store";

const MAX_BODY = 4_000; // 一笔交易的几个字段，4KB 绰绰有余
const MIN_TOKEN = 32;

const json = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status });

const digest = (value: string) => createHash("sha256").update(value).digest();

export function tokenOk(header: string | null, expected: string): boolean {
  const given = header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";
  // 两边先算成同样长度的摘要再比，长度不同也不会提前返回
  return timingSafeEqual(digest(given), digest(expected));
}

export async function handleApplePay(
  request: Request,
  deps: Omit<IngestDeps, "store"> & {
    store: TransactionStore | null;
    token: string | undefined;
  },
): Promise<Response> {
  if (!deps.token || deps.token.length < MIN_TOKEN)
    return json(503, {
      ok: false,
      error: "记账接口还没配口令（.env.local 里的 CARD_PILOT_INGEST_TOKEN）",
    });
  if (!tokenOk(request.headers.get("authorization"), deps.token))
    return json(401, { ok: false, error: "口令不对" });
  if (!deps.store)
    return json(503, {
      ok: false,
      error: "线上还没接数据库（M4 第 6 小步），现在只能在本机开发时记账",
    });

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json(413, { ok: false, error: "请求太大" });
  let input: ApplePayInput;
  try {
    input = JSON.parse(raw) as ApplePayInput;
  } catch {
    return json(400, { ok: false, error: "请求不是 JSON" });
  }
  if (!input || typeof input !== "object")
    return json(400, { ok: false, error: "请求不是 JSON 对象" });

  const result = await ingestApplePay(input, { ...deps, store: deps.store });
  // 服务器日志只记结果，不记商户、金额（部署后日志在 Vercel 上，不放个人消费记录）
  console.info(
    `[ingest] apple_pay ${result.ok ? (result.duplicate ? "duplicate" : "added") : "rejected"}`,
  );
  if (!result.ok) return json(400, { ok: false, error: result.error });
  const t = result.transaction;
  return json(result.duplicate ? 200 : 201, {
    ok: true,
    duplicate: result.duplicate,
    id: t.id,
    status: t.status,
    cardId: t.cardId,
    message: result.message,
  });
}
