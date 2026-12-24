create table if not exists public.solutions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  prompt text not null,
  answer text not null,
  created_at timestamptz not null default now()
);
alter table public.solutions enable row level security;
create policy "Users read own solutions" on public.solutions for select to authenticated using (auth.uid() = user_id);
create policy "Users insert own solutions" on public.solutions for insert to authenticated with check (auth.uid() = user_id);
