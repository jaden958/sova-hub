-- SOVA Creative Studio — initial schema
-- Run in Supabase: SQL Editor → paste → Run (or `supabase db push` with the CLI).

create extension if not exists pgcrypto;

-- ───────────── Users and roles ─────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  role text not null default 'creator' check (role in ('admin','creator')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email) on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid());
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- ───────────── Brand profile (single row) ─────────────
create table public.brand_profile (
  id int primary key default 1 check (id = 1),
  description text not null default '',
  direction text not null default '',
  audience text not null default '',
  tone text not null default '',
  pillars text[] not null default '{}',
  colours text[] not null default '{}',
  fragrances text not null default '',
  restrictions text not null default '',
  ai_rules jsonb not null default '[]',
  logo_paths text[] not null default '{}',
  monthly_budget numeric,
  batch_limit numeric,
  currency text not null default 'USD',
  updated_at timestamptz not null default now()
);

-- ───────────── Higgsfield models (editable registry) ─────────────
-- kind: 'reference' = image_urls[] (reference-to-video), 'image' = single image_url (image-to-video), 'text' = prompt only
create table public.gen_models (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  endpoint text not null,                 -- path after https://api.higgsfield.ai/
  kind text not null check (kind in ('reference','image','text')),
  durations int[] not null default '{}',  -- allowed values; empty = free integer within min/max in extra
  aspect_ratios text[] not null default '{}', -- empty = model has no aspect_ratio parameter
  supports_negative boolean not null default false,
  price_per_second numeric,               -- enter from your Higgsfield console; null = unknown
  price_per_generation numeric,
  extra jsonb not null default '{}',      -- fixed extra fields sent with every request
  active boolean not null default true,
  notes text not null default '',
  sort int not null default 0
);

-- ───────────── Media ─────────────
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('image','video')),
  origin text not null default 'original' check (origin in ('original','ai')),
  title text not null default '',
  description text not null default '',
  category text,
  tags text[] not null default '{}',
  collection text,
  favourite boolean not null default false,
  high_performing boolean not null default false,
  storage_path text not null,
  thumb_path text,
  frame_paths text[] not null default '{}',
  mime text,
  size_bytes bigint,
  duration_s numeric,
  width int,
  height int,
  source_asset_ids uuid[] not null default '{}',
  concept_id uuid,
  job_id uuid,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index on public.assets (origin, created_at desc);
-- One output asset per generation job (guards against webhook + poll finishing the same job twice)
create unique index assets_one_per_job on public.assets (job_id) where job_id is not null;

-- ───────────── Creative briefs ─────────────
create table public.batches (
  id uuid primary key default gen_random_uuid(),
  mode text not null,
  settings jsonb not null default '{}',
  reference_ids uuid[] not null default '{}',
  analysis jsonb,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.concepts (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references public.batches(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft','approved','rejected')),
  mode text not null,
  title text not null default '',
  rationale text not null default '',
  pillar text not null default '',
  visual text not null default '',
  hook text not null default '',
  shots text not null default '',
  camera text not null default '',
  lighting text not null default '',
  environment text not null default '',
  on_screen_text text not null default '',
  caption text not null default '',
  audio text not null default '',
  prompt text not null default '',
  negative_prompt text not null default '',
  duration_s int,
  aspect_ratio text,
  product_visibility text,
  model_id uuid references public.gen_models(id),
  reference_ids uuid[] not null default '{}',
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.concepts (batch_id);

-- ───────────── Generation jobs (written by the server only) ─────────────
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  concept_id uuid not null references public.concepts(id) on delete cascade,
  model_id uuid references public.gen_models(id),
  status text not null default 'queued' check (status in ('queued','processing','completed','failed','cancelled','nsfw')),
  hf_request_id text unique,
  request_body jsonb,
  est_cost numeric,
  confirmed_cost numeric,
  error text,
  output_asset_id uuid references public.assets(id),
  expires_at timestamptz,
  submitted_at timestamptz not null default now(),
  completed_at timestamptz,
  last_polled_at timestamptz,
  created_by uuid references auth.users(id)
);
-- One live job per concept: prevents duplicate paid submissions.
create unique index jobs_one_live_per_concept on public.jobs (concept_id)
  where status in ('queued','processing','completed');

create table public.webhook_events (
  id text primary key,
  received_at timestamptz not null default now()
);

-- ───────────── Review, publishing, performance ─────────────
create table public.reels (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null unique references public.assets(id) on delete cascade,
  concept_id uuid references public.concepts(id),
  job_id uuid references public.jobs(id),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  caption text not null default '',
  hook text not null default '',
  checks jsonb not null default '{}',
  reject_reasons text[] not null default '{}',
  reject_note text not null default '',
  post_type text not null default 'trial' check (post_type in ('trial','regular')),
  publish_status text not null default 'not_published' check (publish_status in ('not_published','scheduled','published')),
  publish_date date,
  suggested_audio text not null default '',
  instagram_url text not null default '',
  ai_label boolean not null default false,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.performance (
  id uuid primary key default gen_random_uuid(),
  reel_id uuid not null references public.reels(id) on delete cascade,
  period text not null check (period in ('24h','72h','7d')),
  views int, reach int, avg_watch_s numeric, likes int, comments int, shares int, saves int, follows int,
  recorded_at timestamptz not null default now(),
  unique (reel_id, period)
);

create table public.activity (
  id uuid primary key default gen_random_uuid(),
  message text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);

-- ───────────── Row Level Security ─────────────
alter table public.profiles enable row level security;
alter table public.brand_profile enable row level security;
alter table public.gen_models enable row level security;
alter table public.assets enable row level security;
alter table public.batches enable row level security;
alter table public.concepts enable row level security;
alter table public.jobs enable row level security;
alter table public.webhook_events enable row level security;
alter table public.reels enable row level security;
alter table public.performance enable row level security;
alter table public.activity enable row level security;

create policy "profiles: read own or admin" on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy "profiles: admin updates" on public.profiles for update using (public.is_admin());

create policy "brand: members read" on public.brand_profile for select using (public.is_member());
create policy "brand: admin writes" on public.brand_profile for update using (public.is_admin());

create policy "models: members read" on public.gen_models for select using (public.is_member());
create policy "models: admin insert" on public.gen_models for insert with check (public.is_admin());
create policy "models: admin update" on public.gen_models for update using (public.is_admin());
create policy "models: admin delete" on public.gen_models for delete using (public.is_admin());

-- Shared working tables: any member reads and writes
do $$ declare t text; begin
  foreach t in array array['assets','batches','concepts','reels','performance','activity'] loop
    execute format('create policy "%1$s: members read" on public.%1$s for select using (public.is_member())', t);
    execute format('create policy "%1$s: members insert" on public.%1$s for insert with check (public.is_member())', t);
    execute format('create policy "%1$s: members update" on public.%1$s for update using (public.is_member())', t);
    execute format('create policy "%1$s: members delete" on public.%1$s for delete using (public.is_member())', t);
  end loop;
end $$;

-- Jobs: members read; only admins may record a confirmed cost. Inserts and status changes come from the server (service role).
create policy "jobs: members read" on public.jobs for select using (public.is_member());
create policy "jobs: admin cost" on public.jobs for update using (public.is_admin());
-- webhook_events: no policies (service role only)

-- ───────────── Storage ─────────────
insert into storage.buckets (id, name, public) values ('media', 'media', false) on conflict do nothing;

create policy "media: members read" on storage.objects for select using (bucket_id = 'media' and public.is_member());
create policy "media: members upload" on storage.objects for insert with check (bucket_id = 'media' and public.is_member());
create policy "media: members update" on storage.objects for update using (bucket_id = 'media' and public.is_member());
create policy "media: members delete" on storage.objects for delete using (bucket_id = 'media' and public.is_member());

-- ───────────── Seed ─────────────
insert into public.brand_profile (id, description, direction, audience, tone, pillars, colours, fragrances, restrictions, ai_rules)
values (1,
 'SOVA is a luxury home fragrance and lifestyle brand from Ontario: small-batch soy candles with premium fragrance blends and natural wooden wicks.',
 'Understated luxury, aspirational lifestyles, cinematic storytelling, editorial photography, architectural interiors, warm intimate environments, natural textures, subtle film grain, sophisticated fashion and design, intentional living, European and contemporary influences. Sell the lifestyle and atmosphere rather than the product. Not every video needs a candle.',
 'Design-literate adults 25 to 45 who invest in their homes and daily rituals.',
 'Refined. Intentional. Timeless. Quiet confidence; never pushy.',
 array['Evening rituals','Morning rituals','Architectural interiors','Fashion & design','Travel & escape','Fragrance stories'],
 array['#f6f5f0','#141414','#4e5a22','#b7bf8e','#c9b49a'],
 E'Mango · Eucalyptus\nVanilla · Amber\nBamboo · Teak\nMahogany Teakwood\nFruit · Vanilla\nMaple · Espresso',
 'No generic AI aesthetics, no excessive product placement, no distorted packaging, no aggressive sales messaging, no wholesale-related content.',
 '[{"text":"Show the product only from real footage; never AI-rendered candles or packaging","on":true},{"text":"No AI hands or faces in close-up","on":true},{"text":"No AI people presented as real customers, reviews or testimonials","on":true},{"text":"Use AI for environments, light, interiors and mood","on":true},{"text":"Post fully AI-generated reels with Instagram''s AI label","on":true},{"text":"Release AI reels as Trial Reels first; only the best go to followers","on":true}]'
) on conflict (id) do nothing;

-- Models verified against docs.higgsfield.ai (Dec 2026). Prices left empty on purpose: enter them from your Higgsfield console.
insert into public.gen_models (name, endpoint, kind, durations, aspect_ratios, supports_negative, extra, notes, sort) values
 ('Seedance 2.5 · Reference to video', 'bytedance/seedance-2.5/reference-to-video', 'reference',
  '{4,5,6,8,10,12,15}', '{9:16,3:4,1:1,4:3,16:9,21:9}', false,
  '{"resolution":"1080p","generate_audio":false}',
  'Takes 1–30 reference images. Supports 9:16. No negative prompt.', 1),
 ('Kling 2.5 Turbo Pro · Image to video', 'kling-video/v2.5-turbo/pro/image-to-video', 'image',
  '{5,10}', '{}', true, '{}',
  'Animates one image. No aspect ratio setting: use a 9:16 reference image for vertical output.', 2),
 ('Hailuo 2.3 · Image to video', 'minimax/hailuo-2.3/standard/image-to-video', 'image',
  '{6,10}', '{}', false, '{"prompt_optimizer":true}',
  'Animates one image. No aspect ratio setting: use a 9:16 reference image.', 3),
 ('Kling 2.5 Turbo Pro · Text to video', 'kling-video/v2.5-turbo/pro/text-to-video', 'text',
  '{5,10}', '{}', true, '{}',
  'Prompt only. No aspect ratio setting, so output may not be vertical.', 4);
