-- Card Pilot 账单核对（M5 第 5 小步）：存下来的核对报告，和用户确认过"这家店不在这个活动范围"的记录。
--
-- reconciliations：一次核对一行。整条存成 JSON（data 列：报告里读出来的日期、商户、金额、比对结果，用户的选择），
-- 截图不存（CLAUDE.md 红线：账单截图用完即删，只保存识别出的字段）。拆出用户、卡、时间，第 6 小步要查"上次核对是哪天"。
-- merchant_exclusions：用户确认过不在活动范围的店，一家店一个活动一行；以后推荐、算预计返现都不算（只排除这一个活动）。
--
-- 安全：和交易表一样，打开行级安全（RLS）、一条放行规则都不写；只有服务器上的私密密钥能读写。

create table if not exists public.reconciliations (
  id text primary key,
  user_id text not null,
  card_id text not null,
  created_at timestamptz not null,
  applied_at timestamptz,
  data jsonb not null
);

create index if not exists reconciliations_user_card_idx
  on public.reconciliations (user_id, card_id, created_at desc);

alter table public.reconciliations enable row level security;

create table if not exists public.merchant_exclusions (
  user_id text not null,
  campaign_id text not null,
  merchant_key text not null,
  merchant text not null,
  report_id text not null,
  created_at timestamptz not null,
  primary key (user_id, campaign_id, merchant_key)
);

alter table public.merchant_exclusions enable row level security;
