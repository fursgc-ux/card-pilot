// 交易记录存进 Supabase（M4 第 6 小步）：实现和本机文件同一个接口（store.ts 的 TransactionStore），
// 记账、去重、进度、对话的代码一行都不用改。表结构见 supabase/migrations/。
//
// 只在服务器上用，用的是私密密钥（SUPABASE_SECRET_KEY）：它能绕过表上的行级安全，所以绝不能发到浏览器。
// 这个文件只被接口（app/api/...）和服务器组件引用，页面上的代码碰不到它。

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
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
