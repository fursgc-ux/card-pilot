// 核对账单的接口外壳（M5 第 4 小步）：POST /api/reconcile，表单里带 cardId 和 1–5 张截图（images）。
// 读截图（read.ts，模型）→ 几张合成一份（merge.ts）→ 和交易记录逐笔对（reconcile.ts，代码）→ 交回核对报告。
// 截图只在这次请求的内存里：不存盘、不进日志；日志只记几张图、读出几行、报告几项。
// 这一步只出报告，不改记录（第 5 小步再按用户的确认改）。

import type { CampaignRecord } from "../card-schema";
import { computeProgress } from "../transactions/progress";
import type { ProgressContext } from "../transactions/service";
import type { TransactionStore } from "../transactions/store";
import { mergeScreens } from "./merge";
import { reconcileStatement } from "./reconcile";
import type { StatementReader } from "./types";

export const MAX_IMAGES = 5;
// 网页那边会先把截图压成 JPEG（一张几百 KB）；Vercel 一个请求最多 4.5MB，这里每张卡在 4MB，总共卡在 4.4MB
export const MAX_IMAGE_BYTES = 4_000_000;
const MAX_TOTAL_BYTES = 4_400_000;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export interface ReconcileDeps {
  read: StatementReader;
  store: TransactionStore | null;
  userId: string;
  cardIds: string[]; // 用户的卡：只能核对这几张
  progress: ProgressContext; // 每笔预计返多少，和交易页同一套
  campaigns: CampaignRecord[];
  now: Date;
}

const fail = (status: number, error: string) =>
  Response.json({ ok: false, error }, { status });

export async function handleReconcile(
  request: Request,
  deps: ReconcileDeps,
): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(400, "要用表单上传截图");
  }
  const cardId = String(form.get("cardId") ?? "");
  if (!deps.cardIds.includes(cardId)) return fail(400, "先选这是哪张卡的账单");
  const files = form
    .getAll("images")
    .filter(
      (f): f is File =>
        typeof f === "object" && f !== null && "arrayBuffer" in f,
    );
  if (files.length === 0) return fail(400, "至少传一张截图");
  if (files.length > MAX_IMAGES)
    return fail(400, `一次最多 ${MAX_IMAGES} 张截图`);
  if (files.some((f) => !IMAGE_TYPES.includes(f.type)))
    return fail(400, "只能传 JPEG、PNG 或 WebP 图片");
  const total = files.reduce((n, f) => n + f.size, 0);
  if (files.some((f) => f.size > MAX_IMAGE_BYTES) || total > MAX_TOTAL_BYTES)
    return fail(413, "截图太大了，少传几张或者截小一点");
  if (!deps.store) return fail(503, "线上还没接数据库，现在核对不了");

  const readings = await Promise.all(
    files.map(async (f) =>
      deps.read({
        data: new Uint8Array(await f.arrayBuffer()),
        mediaType: f.type,
      }),
    ),
  );
  const ok = readings.filter((r) => r !== null);
  if (ok.length === 0) return fail(422, "截图没读出来，换一张清楚点的再试");
  const rows = mergeScreens(ok.map((r) => r.rows));
  if (rows.length === 0)
    return fail(422, "截图里没读到交易，确认截的是账单明细那一页");

  const transactions = await deps.store.list(deps.userId);
  const { perTxn } = computeProgress({ ...deps.progress, transactions });
  const report = reconcileStatement({
    cardId,
    rows,
    transactions,
    perTxn,
    campaigns: deps.campaigns,
    fx: deps.progress.fx,
    now: deps.now,
    unread: readings.length - ok.length,
  });
  // 日志只记数量，不记截图内容、商户、金额
  console.info(
    `[reconcile] screens=${files.length} read=${ok.length} rows=${rows.length} items=${report.items.length}`,
  );
  return Response.json({ ok: true, report });
}
