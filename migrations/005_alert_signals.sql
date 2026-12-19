create table if not exists alert_signals (
  trade_date text not null,
  symbol text not null,
  signal_key text not null,
  severity numeric not null,
  updated_at timestamptz not null default now(),
  primary key (trade_date, symbol, signal_key)
);
