// 记账接口的外壳：口令校验、请求大小、把结果换成 HTTP 回复。路由文件只负责把依赖传进来，方便测试。
// 两个接口共用：Apple Pay（第 1 小步）、银行短信（第 3 小步）。
//
// 口令（身份认证）：快捷指令在请求头里带 Authorization: Bearer <口令>。
// 口令是 .env.local 里的 CARD_PILOT_INGEST_TOKEN（至少 32 个字符的随机串），只有你自己的快捷指令知道。
// 没配口令时接口直接关着，不会"没口令也能写"。比对用固定时长的比较，免得靠响应快慢一位一位猜出口令。

import { createHash, timingSafeEqual } from "node:crypto";
import { fillCategory, type CategoryGuesser } from "./category";
import { ingestApplePay, type ApplePayInput, type IngestDeps } from "./ingest";
import { ingestSms, type SmsDeps, type SmsInput } from "./ingest-sms";
import type { TransactionStore } from "./store";

const MAX_BODY = 4_000; // 一笔交易或一条短信，4KB 绰绰有余
const MIN_TOKEN = 32;

const json = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status });

const digest = (value: string) => createHash("sha256").update(value).digest();

export function tokenOk(header: string | null, expected: string): boolean {
  const given = header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";
  // 两边先算成同样长度的摘要再比，长度不同也不会提前返回
  return timingSafeEqual(digest(given), digest(expected));
}

type Guarded<D> = Omit<D, "store"> & {
  store: TransactionStore | null;
  token: string | undefined;
  // 记好以后补商户类别（第 4 小步）：表里没有的交给模型猜。不传就不猜（测试）
  guessCategory?: CategoryGuesser;
};

// 口令、存储、请求体：三样都没问题才交回解析好的 JSON；有问题直接交回该回的 HTTP 回复
async function guard(
  request: Request,
  token: string | undefined,
  store: TransactionStore | null,
): Promise<
  | { ok: true; input: Record<string, unknown>; store: TransactionStore }
  | { ok: false; response: Response }
> {
  if (!token || token.length < MIN_TOKEN)
    return {
      ok: false,
      response: json(503, {
        ok: false,
        error: "记账接口还没配口令（.env.local 里的 CARD_PILOT_INGEST_TOKEN）",
      }),
    };
  if (!tokenOk(request.headers.get("authorization"), token))
    return { ok: false, response: json(401, { ok: false, error: "口令不对" }) };
  if (!store)
    return {
      ok: false,
      response: json(503, {
        ok: false,
        error: "线上还没接数据库（M4 第 6 小步），现在只能在本机开发时记账",
      }),
    };
  const raw = await request.text();
  if (raw.length > MAX_BODY)
    return { ok: false, response: json(413, { ok: false, error: "请求太大" }) };
  try {
    const input = JSON.parse(raw) as unknown;
    if (input && typeof input === "object" && !Array.isArray(input))
      return { ok: true, input: input as Record<string, unknown>, store };
  } catch {}
  return {
    ok: false,
    response: json(400, { ok: false, error: "请求不是 JSON 对象" }),
  };
}

export async function handleApplePay(
  request: Request,
  deps: Guarded<IngestDeps>,
): Promise<Response> {
  const checked = await guard(request, deps.token, deps.store);
  if (!checked.ok) return checked.response;
  const result = await ingestApplePay(checked.input as ApplePayInput, {
    ...deps,
    store: checked.store,
  });
  // 服务器日志只记结果，不记商户、金额（部署后日志在 Vercel 上，不放个人消费记录）
  console.info(
    `[ingest] apple_pay ${result.ok ? (result.duplicate ? "duplicate" : "added") : "rejected"}`,
  );
  if (!result.ok) return json(400, { ok: false, error: result.error });
  const t = result.duplicate
    ? result.transaction
    : await fillCategory(checked.store, result.transaction, deps.guessCategory);
  return json(result.duplicate ? 200 : 201, {
    ok: true,
    duplicate: result.duplicate,
    id: t.id,
    status: t.status,
    cardId: t.cardId,
    message: result.message,
  });
}

export async function handleSms(
  request: Request,
  deps: Guarded<SmsDeps>,
): Promise<Response> {
  const checked = await guard(request, deps.token, deps.store);
  if (!checked.ok) return checked.response;
  const result = await ingestSms(checked.input as SmsInput, {
    ...deps,
    store: checked.store,
  });
  // 只记结果类型；短信原文、金额、商户一律不进日志
  console.info(
    `[ingest] sms ${result.ok ? result.outcome : `rejected:${result.reason}`}`,
  );
  // 认不出、验证码这类不是"请求错了"，快捷指令照常弹出 message，所以也回 200
  if (!result.ok)
    return json(200, {
      ok: false,
      reason: result.reason,
      message: result.error,
    });
  if (
    result.transaction &&
    (result.outcome === "added" || result.outcome === "matched")
  )
    await fillCategory(checked.store, result.transaction, deps.guessCategory);
  return json(
    result.outcome === "added" || result.outcome === "rebate_unmatched"
      ? 201
      : 200,
    {
      ok: true,
      outcome: result.outcome,
      id: result.transaction?.id ?? null,
      status: result.transaction?.status ?? null,
      cardId: result.transaction?.cardId ?? null,
      message: result.message,
    },
  );
}
