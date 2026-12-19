alter table settings add column if not exists llm_share_holdings boolean not null default false;
alter table job_state add column if not exists last_manual_monitor_at timestamptz;
alter table job_state add column if not exists last_manual_auction_at timestamptz;
