create table if not exists app_owner (
  id integer primary key default 1,
  owner_sub text not null,
  owner_user_id integer not null,
  constraint app_owner_singleton check (id = 1)
);

alter table job_state add column if not exists last_manual_sync_at timestamptz;
alter table job_state add column if not exists last_notify_test_at timestamptz;
