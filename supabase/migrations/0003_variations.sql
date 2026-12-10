-- Variations: edit plans built from real footage (no generative video).

-- Edited videos are a third kind of asset, next to originals and AI generations.
alter table public.assets drop constraint if exists assets_origin_check;
alter table public.assets add constraint assets_origin_check check (origin in ('original','ai','edit'));

-- Per-second frames of a video, cached so Claude can plan edits against a timeline: [{ "t": 1.0, "path": "timeline/<id>/t-001.jpg" }]
alter table public.assets add column if not exists timeline jsonb;

create table public.variation_batches (
  id uuid primary key default gen_random_uuid(),
  goal text not null default '',
  source_ids uuid[] not null default '{}',
  settings jsonb not null default '{}',
  summary text not null default '',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.variations (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references public.variation_batches(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft','approved','rejected','rendered')),
  title text not null default '',
  hypothesis text not null default '',
  variable text not null default '',      -- what this version tests: hook, cut, length, crop, speed, grade, combine
  test_group text not null default '',    -- versions sharing a group are posted against each other
  hook text not null default '',
  caption text not null default '',
  audio_note text not null default '',
  spec jsonb not null default '{}',       -- segments, crop, grade, overlays (see lib/types.ts EditSpec)
  output_asset_id uuid references public.assets(id) on delete set null,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.variations (batch_id);

alter table public.variation_batches enable row level security;
alter table public.variations enable row level security;

do $$ declare t text; begin
  foreach t in array array['variation_batches','variations'] loop
    execute format('create policy "%1$s: members read" on public.%1$s for select using (public.is_member())', t);
    execute format('create policy "%1$s: members insert" on public.%1$s for insert with check (public.is_member())', t);
    execute format('create policy "%1$s: members update" on public.%1$s for update using (public.is_member())', t);
    execute format('create policy "%1$s: members delete" on public.%1$s for delete using (public.is_member())', t);
  end loop;
end $$;

grant select, insert, update, delete on public.variation_batches, public.variations to authenticated;
grant all on public.variation_batches, public.variations to service_role;
