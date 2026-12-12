// 交易记录存进 Supabase（M4 第 6 小步）：实现和本机文件同一个接口（store.ts 的 TransactionStore），
// 记账、去重、进度、对话的代码一行都不用改。表结构见 supabase/migrations/。
//
// 只在服务器上用，用的是私密密钥（SUPABASE_SECRET_KEY）：它能绕过表上的行级安全，所以绝不能发到浏览器。
// 这个文件只被接口（app/api/...）和服务器组件引用，页面上的代码碰不到它。

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { MerchantExclusion } from "../recommend/exclusion";
import type { Reconciliation } from "../types";
import type { TransactionStore } from "./store";
import type { Transaction } from "./types";

interface TransactionRow {
  id: string;
  user_id: string;
  local_date: string;
  data: Transaction;
  updated_at?: string;
}

// 一笔交易 ↔ 表里的一行：整条存进 data，另外拆出 id、用户、日期方便查
export const toRow = (tx: Transaction): TransactionRow => ({
  id: tx.id,
  user_id: tx.userId,
  local_date: tx.localDate,
  data: tx,
});
export const fromRow = (row: Pick<TransactionRow, "data">): Transaction =>
  row.data;

function check<T>(result: { data: T; error: { message: string } | null }): T {
  // 出错时只报 Supabase 给的原因，不带交易内容（日志里不出现商户、金额）
  if (result.error) throw new Error(`Supabase：${result.error.message}`);
  return result.data;
}

export class SupabaseTransactionStore implements TransactionStore {
  constructor(private readonly db: SupabaseClient) {}

  async list(userId: string) {
    const rows = check(
      await this.db
        .from("transactions")
        .select("data")
        .eq("user_id", userId)
        .order("local_date", { ascending: false })
        .limit(2000),
    );
    return (rows ?? []).map(fromRow);
  }

  async add(tx: Transaction) {
    check(await this.db.from("transactions").insert(toRow(tx)));
  }

  async update(tx: Transaction) {
    check(
      await this.db
        .from("transactions")
        .update({ ...toRow(tx), updated_at: new Date().toISOString() })
        .eq("id", tx.id),
    );
  }

  async remove(id: string) {
    check(await this.db.from("transactions").delete().eq("id", id));
  }

  async cardLabels(userId: string) {
    const rows = check(
      await this.db
        .from("card_labels")
        .select("label_key, card_id")
        .eq("user_id", userId),
    );
    return Object.fromEntries(
      (rows ?? []).map((r) => [r.label_key as string, r.card_id as string]),
    );
  }

  async rememberCardLabel(userId: string, key: string, cardId: string) {
    check(
      await this.db.from("card_labels").upsert({
        user_id: userId,
        label_key: key,
        card_id: cardId,
        updated_at: new Date().toISOString(),
      }),
    );
  }

  // 核对报告：整条存进 data，拆出用户、卡、时间方便查（第 6 小步要查"上次核对是哪天"）
  async saveReconciliation(rec: Reconciliation) {
    check(
      await this.db.from("reconciliations").upsert({
        id: rec.id,
        user_id: rec.userId,
        card_id: rec.cardId,
        created_at: rec.createdAt,
        applied_at: rec.applied?.at ?? null,
        data: rec,
      }),
    );
  }

  async reconciliation(userId: string, id: string) {
    const rows = check(
      await this.db
        .from("reconciliations")
        .select("data")
        .eq("user_id", userId)
        .eq("id", id)
        .limit(1),
    );
    return (rows?.[0]?.data as Reconciliation | undefined) ?? null;
  }

  async exclusions(userId: string) {
    const rows = check(
      await this.db
        .from("merchant_exclusions")
        .select("campaign_id, merchant_key, merchant, report_id, created_at")
        .eq("user_id", userId),
    );
    return (rows ?? []).map((r): MerchantExclusion => ({
      campaignId: r.campaign_id as string,
      merchantKey: r.merchant_key as string,
      merchant: r.merchant as string,
      reportId: r.report_id as string,
      at: r.created_at as string,
    }));
  }

  // 每张卡最近一次确认过的核对时间：按确认时间从新到旧，每张卡取第一条
  async lastReconciled(userId: string) {
    const rows = check(
      await this.db
        .from("reconciliations")
        .select("card_id, applied_at")
        .eq("user_id", userId)
        .not("applied_at", "is", null)
        .order("applied_at", { ascending: false })
        .limit(200),
    );
    const out: Record<string, string> = {};
    for (const r of rows ?? []) {
      const cardId = r.card_id as string;
      if (!out[cardId])
        out[cardId] = new Date(r.applied_at as string).toISOString();
    }
    return out;
  }

  async addExclusions(userId: string, list: MerchantExclusion[]) {
    if (list.length === 0) return;
    check(
      await this.db.from("merchant_exclusions").upsert(
        list.map((e) => ({
          user_id: userId,
          campaign_id: e.campaignId,
          merchant_key: e.merchantKey,
          merchant: e.merchant,
          report_id: e.reportId,
          created_at: e.at,
        })),
      ),
    );
  }
}

// 环境变量都配了才连：网址和私密密钥
export function supabaseFromEnv(): SupabaseTransactionStore | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  return new SupabaseTransactionStore(
    createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  );
}
