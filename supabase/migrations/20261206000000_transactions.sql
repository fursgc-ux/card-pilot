-- Card Pilot 交易记录（M4 第 6 小步）：线上把交易存进 Supabase（Postgres）。
-- 和本机的 data/private/transactions.json 存的是同一份东西：每笔交易整条存成 JSON（data 列），
-- 另外拆出几列方便按用户、按日期查。卡名和卡的对应关系单独一张表。
--
-- 安全：两张表都打开行级安全（RLS），而且一条放行规则都不写。
-- 这样浏览器能拿到的公开密钥（publishable key）读不到、也写不进任何一行；
-- 只有服务器上的私密密钥（secret key，只放在 Vercel 的环境变量里）能读写。
-- 第一版只有一个用户，user_id 先留着（项目主人定，2026-12-05），M6 加登录后按用户分开。

create table if not exists public.transactions (
  id text primary key,
  user_id text not null,
  local_date date not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists transactions_user_date_idx
  on public.transactions (user_id, local_date desc);

alter table public.transactions enable row level security;

create table if not exists public.card_labels (
  user_id text not null,
  label_key text not null,
  card_id text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, label_key)
);

alter table public.card_labels enable row level security;
