create table if not exists public.community_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  prompt text not null check (char_length(prompt) between 1 and 5000),
  answer text not null check (char_length(answer) between 1 and 20000),
  created_at timestamptz not null default now()
);

alter table public.community_posts enable row level security;

create policy "Anyone can read community posts"
  on public.community_posts for select
  to anon, authenticated
  using (true);

create policy "Authenticated users can publish community posts"
  on public.community_posts for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Authors can delete own community posts"
  on public.community_posts for delete
  to authenticated
  using (auth.uid() = user_id);

create view public.community_posts_public
  with (security_barrier = true)
  as
  select id, prompt, answer, created_at, (auth.uid() = user_id) as is_owner
  from public.community_posts;

revoke select on public.community_posts from anon, authenticated;
grant select on public.community_posts_public to anon, authenticated;
grant insert, delete on public.community_posts to authenticated;
