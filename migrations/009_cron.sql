alter table job_state add column if not exists last_cron_at timestamptz;
