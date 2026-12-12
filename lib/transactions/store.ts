// 交易记录存在哪：写成一层可替换的接口（项目主人定，2026-12-05）。
// 第 1 到 5 小步先存本机文件 data/private/transactions.json（不提交，只在本机开发时能用）；
// 第 6 小步加了 Supabase（supabase-store.ts），实现同一个接口，记账、去重、进度的逻辑都不用改。

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { supabaseFromEnv } from "./supabase-store";
import type { MerchantExclusion } from "../recommend/exclusion";
import type { Reconciliation } from "../types";
import type { Transaction } from "./types";

export interface TransactionStore {
  list(userId: string): Promise<Transaction[]>;
  add(tx: Transaction): Promise<void>;
  update(tx: Transaction): Promise<void>;
  remove(id: string): Promise<void>; // 只用来删用户自己说错了的"待匹配"（第 5 小步）
  // 用户以前选过的"钱包卡名 → 卡"（认不出卡时让用户选一次，之后记住）
  cardLabels(userId: string): Promise<Record<string, string>>;
  rememberCardLabel(userId: string, key: string, cardId: string): Promise<void>;
  // 账单核对（M5 第 5 小步）：存下来的核对报告；用户确认过"这家不在活动范围"的店
  saveReconciliation(rec: Reconciliation): Promise<void>; // 新建，或者确认后整条覆盖
  reconciliation(userId: string, id: string): Promise<Reconciliation | null>;
  exclusions(userId: string): Promise<MerchantExclusion[]>;
  addExclusions(userId: string, list: MerchantExclusion[]): Promise<void>; // 同一家店同一个活动只留一条
  lastReconciled(userId: string): Promise<Record<string, string>>; // 每张卡上次确认核对的时间（第 6 小步提醒用）
}

// 每张卡最近一次确认过的核对时间（只上传、没确认的不算）
export function latestApplied(list: Reconciliation[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of list)
    if (r.applied && (!out[r.cardId] || r.applied.at > out[r.cardId]))
      out[r.cardId] = r.applied.at;
  return out;
}

// 同一家店同一个活动只留一条，后来的盖掉先来的
export function mergeExclusions(
  old: MerchantExclusion[],
  more: MerchantExclusion[],
): MerchantExclusion[] {
  const key = (e: MerchantExclusion) => `${e.campaignId}|${e.merchantKey}`;
  const fresh = new Set(more.map(key));
  return [...old.filter((e) => !fresh.has(key(e))), ...more];
}

interface FileData {
  transactions: Transaction[];
  cardLabels: Record<string, Record<string, string>>;
  reconciliations?: Reconciliation[]; // M5 第 5 小步加的，老文件没有
  exclusions?: Record<string, MerchantExclusion[]>;
}

// 路径写成相对路径（相对项目文件夹），不要用 process.cwd() 拼：开发服务器（Turbopack）看到"process.cwd() + 变量"，
// 会把整个项目文件夹都当成这个接口的依赖，它自己写开发日志也会触发重新编译，交易页就一直整页刷新（M4 第 2 小步试用时遇到）。
// 对话日志（lib/chat/log.ts）一直是这么写的，没出过这个问题
const DEFAULT_FILE = "data/private/transactions.json";

// 本机文件。单用户、一次一个请求，够用；写的时候先写临时文件再改名，写到一半断电也不会把原文件写坏
export class FileTransactionStore implements TransactionStore {
  constructor(private readonly file = DEFAULT_FILE) {}

  private read(): FileData {
    try {
      return JSON.parse(readFileSync(this.file, "utf8")) as FileData;
    } catch {
      return { transactions: [], cardLabels: {} };
    }
  }

  private write(data: FileData) {
    mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    writeFileSync(temp, JSON.stringify(data, null, 2));
    renameSync(temp, this.file);
  }

  async list(userId: string) {
    return this.read().transactions.filter((t) => t.userId === userId);
  }

  async add(tx: Transaction) {
    const data = this.read();
    data.transactions.push(tx);
    this.write(data);
  }

  async update(tx: Transaction) {
    const data = this.read();
    data.transactions = data.transactions.map((t) => (t.id === tx.id ? tx : t));
    this.write(data);
  }

  async remove(id: string) {
    const data = this.read();
    data.transactions = data.transactions.filter((t) => t.id !== id);
    this.write(data);
  }

  async cardLabels(userId: string) {
    return this.read().cardLabels[userId] ?? {};
  }

  async rememberCardLabel(userId: string, key: string, cardId: string) {
    const data = this.read();
    data.cardLabels[userId] = { ...data.cardLabels[userId], [key]: cardId };
    this.write(data);
  }

  async saveReconciliation(rec: Reconciliation) {
    const data = this.read();
    data.reconciliations = [
      ...(data.reconciliations ?? []).filter((r) => r.id !== rec.id),
      rec,
    ];
    this.write(data);
  }

  async reconciliation(userId: string, id: string) {
    return (
      this.read().reconciliations?.find(
        (r) => r.id === id && r.userId === userId,
      ) ?? null
    );
  }

  async exclusions(userId: string) {
    return this.read().exclusions?.[userId] ?? [];
  }

  async lastReconciled(userId: string) {
    return latestApplied(
      (this.read().reconciliations ?? []).filter((r) => r.userId === userId),
    );
  }

  async addExclusions(userId: string, list: MerchantExclusion[]) {
    const data = this.read();
    data.exclusions = {
      ...data.exclusions,
      [userId]: mergeExclusions(data.exclusions?.[userId] ?? [], list),
    };
    this.write(data);
  }
}

// 测试用：存在内存里
export class MemoryTransactionStore implements TransactionStore {
  transactions: Transaction[] = [];
  labels: Record<string, Record<string, string>> = {};

  async list(userId: string) {
    return this.transactions.filter((t) => t.userId === userId);
  }
  async add(tx: Transaction) {
    this.transactions.push(tx);
  }
  async update(tx: Transaction) {
    this.transactions = this.transactions.map((t) => (t.id === tx.id ? tx : t));
  }
  async remove(id: string) {
    this.transactions = this.transactions.filter((t) => t.id !== id);
  }
  async cardLabels(userId: string) {
    return this.labels[userId] ?? {};
  }
  async rememberCardLabel(userId: string, key: string, cardId: string) {
    this.labels[userId] = { ...this.labels[userId], [key]: cardId };
  }
  reconciliations: Reconciliation[] = [];
  excluded: Record<string, MerchantExclusion[]> = {};
  async saveReconciliation(rec: Reconciliation) {
    this.reconciliations = [
      ...this.reconciliations.filter((r) => r.id !== rec.id),
      structuredClone(rec),
    ];
  }
  async reconciliation(userId: string, id: string) {
    const found = this.reconciliations.find(
      (r) => r.id === id && r.userId === userId,
    );
    return found ? structuredClone(found) : null;
  }
  async exclusions(userId: string) {
    return this.excluded[userId] ?? [];
  }
  async addExclusions(userId: string, list: MerchantExclusion[]) {
    this.excluded[userId] = mergeExclusions(this.excluded[userId] ?? [], list);
  }
  async lastReconciled(userId: string) {
    return latestApplied(
      this.reconciliations.filter((r) => r.userId === userId),
    );
  }
}

// 用哪一份存储（第 6 小步）：
// 1. 设了 CARD_PILOT_TX_FILE：用这个本机文件（试跑脚本用，免得测试数据混进你自己的记录）；
// 2. 配了 Supabase（SUPABASE_URL 和 SUPABASE_SECRET_KEY）：用 Supabase，线上就是这样；
// 3. 本机开发：用 data/private/transactions.json；
// 4. 线上又没配 Supabase：不开放记账（Vercel 的文件系统不能长期写），页面显示示例。
export function defaultStore(): TransactionStore | null {
  if (process.env.CARD_PILOT_TX_FILE)
    return new FileTransactionStore(process.env.CARD_PILOT_TX_FILE);
  const supabase = supabaseFromEnv();
  if (supabase) return supabase;
  if (process.env.NODE_ENV === "production") return null;
  return new FileTransactionStore(DEFAULT_FILE);
}
