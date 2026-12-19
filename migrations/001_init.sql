create table if not exists settings (
  id integer primary key default 1,
  monitor_enabled boolean not null default true,
  monitor_interval_minutes integer not null default 30,
  trading_hours_only boolean not null default true,
  daily_report_enabled boolean not null default true,
  daily_report_time text not null default '15:30',
  alert_change_pct numeric not null default 3,
  send_quiet_digest boolean not null default true,
  feishu_webhook text,
  wecom_webhook text,
  dingtalk_webhook text,
  dingtalk_secret text,
  pushplus_token text,
  llm_base_url text not null default 'https://api.openai.com/v1',
  llm_model text not null default 'gpt-4o-mini',
  updated_at timestamptz not null default now(),
  constraint settings_singleton check (id = 1)
);

insert into settings (id) values (1) on conflict (id) do nothing;

create table if not exists holdings (
  id text primary key,
  source text not null,
  account_name text,
  code text not null,
  name text not null,
  market text not null,
  shares numeric not null,
  cost_price numeric,
  updated_at timestamptz not null default now()
);

create table if not exists broker_tokens (
  id integer primary key default 1,
  client_id text not null,
  access_token text not null,
  refresh_token text,
  expires_at timestamptz,
  redirect_uri text not null,
  constraint broker_tokens_singleton check (id = 1)
);

create table if not exists oauth_pending (
  state text primary key,
  client_id text not null,
  verifier text not null,
  redirect_uri text not null,
  created_at timestamptz not null default now()
);

create table if not exists job_state (
  id integer primary key default 1,
  last_monitor_at timestamptz,
  last_monitor_summary text,
  last_report_date text,
  last_error text,
  constraint job_state_singleton check (id = 1)
);

insert into job_state (id) values (1) on conflict (id) do nothing;

create table if not exists alerts (
  id text primary key,
  created_at timestamptz not null default now(),
  kind text not null,
  title text not null,
  body text not null,
  delivered text not null default ''
);

create table if not exists reports (
  id text primary key,
  created_at timestamptz not null default now(),
  report_date text not null,
  title text not null,
  body text not null,
  source text not null
);

create index if not exists alerts_created_at_idx on alerts (created_at desc);
create index if not exists reports_created_at_idx on reports (created_at desc);
