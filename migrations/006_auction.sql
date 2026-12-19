alter table settings add column if not exists open_auction_enabled boolean not null default true;
alter table settings add column if not exists close_auction_enabled boolean not null default true;
alter table job_state add column if not exists last_open_auction_date text;
alter table job_state add column if not exists last_close_auction_date text;
