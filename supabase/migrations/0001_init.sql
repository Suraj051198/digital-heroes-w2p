-- =====================================================================
-- Digital Heroes Web-to-Print · initial schema
-- Run once in a NEW Supabase project: SQL Editor -> paste -> Run.
-- Money is stored in integer paise. Sizes are in millimetres.
-- =====================================================================

-- gen_random_uuid() is built into Postgres 13+ (Supabase), no extension needed.

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type public.user_role      as enum ('customer', 'admin');
create type public.order_status   as enum ('quote', 'order', 'artwork', 'proof', 'production', 'completed');
create type public.payment_status as enum ('unpaid', 'paid', 'refunded');
create type public.proof_status   as enum ('pending', 'changes_requested', 'approved');
create type public.pricing_model  as enum ('area', 'unit');
create type public.modifier_type  as enum ('multiplier', 'flat');
create type public.design_source  as enum ('editor', 'upload');
create type public.file_kind      as enum ('pdf', 'png', 'zip', 'invoice');

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end; $$;

-- ---------------------------------------------------------------------
-- Profiles (role lives here)
-- ---------------------------------------------------------------------
create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  full_name  text,
  company    text,
  phone      text,
  role       public.user_role not null default 'customer',
  org_id     uuid,                       -- future corporate / multi-account ordering
  created_at timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Every new auth user gets a customer profile.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end; $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Customers can edit their profile but never their role.
-- (auth.uid() is null in the SQL editor / service role, which is trusted.)
create or replace function public.protect_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role and auth.uid() is not null and not public.is_admin() then
    raise exception 'Only admins can change roles';
  end if;
  return new;
end; $$;

create trigger profiles_protect_role
  before update on public.profiles
  for each row execute function public.protect_role();

-- ---------------------------------------------------------------------
-- Catalogue: divisions, parameter-driven products, options, tiers, templates
-- ---------------------------------------------------------------------
create table public.divisions (
  id         uuid primary key default gen_random_uuid(),
  slug       text unique not null,
  name       text not null,
  tagline    text,
  sort_order int not null default 0,
  cover_url  text,
  created_at timestamptz not null default now()
);

create table public.products (
  id                  uuid primary key default gen_random_uuid(),
  division_id         uuid not null references public.divisions(id) on delete restrict,
  slug                text unique not null,
  name                text not null,
  description         text,
  pricing_model       public.pricing_model not null default 'area',
  base_price_paise    int not null default 0 check (base_price_paise >= 0),
  price_per_cm2_paise numeric(10, 2) not null default 0 check (price_per_cm2_paise >= 0),
  min_width_mm        int not null default 10,
  max_width_mm        int not null default 1000,
  min_height_mm       int not null default 10,
  max_height_mm       int not null default 1000,
  default_width_mm    int not null default 50,
  default_height_mm   int not null default 50,
  min_qty             int not null default 1 check (min_qty > 0),
  bleed_mm            numeric(4, 1) not null default 3,
  dpi                 int not null default 300,
  supports_csv        boolean not null default false,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  check (min_width_mm <= max_width_mm and min_height_mm <= max_height_mm)
);
create index products_division_idx on public.products(division_id);

create table public.option_groups (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  key        text not null,            -- material | finish | ink | height ...
  label      text not null,
  required   boolean not null default true,
  sort_order int not null default 0,
  unique (product_id, key)
);

create table public.option_values (
  id             uuid primary key default gen_random_uuid(),
  group_id       uuid not null references public.option_groups(id) on delete cascade,
  label          text not null,
  modifier_type  public.modifier_type not null default 'multiplier',
  modifier_value numeric(10, 3) not null default 1,  -- multiplier, or flat paise per unit
  is_default     boolean not null default false,
  sort_order     int not null default 0
);

create table public.quantity_tiers (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid references public.products(id) on delete cascade,  -- null = global tier
  min_qty      int not null check (min_qty > 0),
  discount_pct numeric(5, 2) not null check (discount_pct >= 0 and discount_pct < 100)
);
create unique index quantity_tiers_unique
  on public.quantity_tiers (coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid), min_qty);

create table public.templates (
  id             uuid primary key default gen_random_uuid(),
  product_id     uuid not null references public.products(id) on delete cascade,
  name           text not null,
  width_mm       numeric(8, 2) not null,
  height_mm      numeric(8, 2) not null,
  print_area     jsonb not null,                    -- {x, y, w, h} in mm from trim top-left
  placeholders   jsonb not null default '[]'::jsonb, -- DesignDoc text elements with placeholderKey
  background_url text,
  is_default     boolean not null default false,
  created_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Customer data: designs, orders, items, proofs, logs, files
-- ---------------------------------------------------------------------
create table public.designs (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  product_id     uuid not null references public.products(id),
  template_id    uuid references public.templates(id) on delete set null,
  name           text not null default 'Untitled design',
  config         jsonb not null default '{}'::jsonb,  -- {widthMm, heightMm, quantity, options:{key:valueId}}
  design_doc     jsonb,                                -- DesignDoc (lib/design/schema.ts)
  source         public.design_source not null default 'editor',
  upload_path    text,
  thumbnail_path text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index designs_user_idx on public.designs(user_id);
create trigger designs_touch before update on public.designs
  for each row execute function public.touch_updated_at();

create sequence public.order_number_seq start 1001;

create table public.orders (
  id                uuid primary key default gen_random_uuid(),
  order_number      text unique not null
                    default ('DH-' || lpad(nextval('public.order_number_seq')::text, 6, '0')),
  user_id           uuid not null references auth.users(id) on delete restrict,
  org_id            uuid,
  status            public.order_status not null default 'quote',
  payment_status    public.payment_status not null default 'unpaid',
  currency          text not null default 'INR',
  subtotal_paise    int not null default 0,
  discount_paise    int not null default 0,
  vat_paise         int not null default 0,   -- VAT/GST included in total
  total_paise       int not null default 0,
  stripe_session_id text unique,
  reorder_of        uuid references public.orders(id),
  archived          boolean not null default false,
  paid_at           timestamptz,
  completed_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index orders_user_idx    on public.orders(user_id);
create index orders_status_idx  on public.orders(status);
create index orders_created_idx on public.orders(created_at desc);
create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();

create table public.order_items (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references public.orders(id) on delete cascade,
  product_id       uuid not null references public.products(id),
  design_id        uuid references public.designs(id) on delete set null,
  config           jsonb not null,           -- snapshot of size/options at purchase
  quantity         int not null check (quantity > 0),
  unit_price_paise int not null,
  line_total_paise int not null,
  csv_path         text,
  csv_rows         int,
  created_at       timestamptz not null default now()
);
create index order_items_order_idx on public.order_items(order_id);

create table public.proofs (
  id              uuid primary key default gen_random_uuid(),
  order_item_id   uuid not null references public.order_items(id) on delete cascade,
  version         int not null check (version > 0),
  design_snapshot jsonb not null,
  preview_path    text,
  status          public.proof_status not null default 'pending',
  customer_note   text,
  created_by      uuid references auth.users(id),
  created_at      timestamptz not null default now(),
  unique (order_item_id, version)
);

create table public.approval_logs (
  id         uuid primary key default gen_random_uuid(),
  proof_id   uuid not null references public.proofs(id) on delete cascade,
  action     text not null check (action in ('submitted', 'approved', 'changes_requested', 'reorder_preapproved')),
  actor_id   uuid references auth.users(id),
  note       text,
  created_at timestamptz not null default now()
);

create table public.production_files (
  id            uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  proof_id      uuid references public.proofs(id),
  kind          public.file_kind not null,
  row_index     int,
  storage_path  text not null,
  created_at    timestamptz not null default now()
);

create table public.order_status_history (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  from_status public.order_status,
  to_status   public.order_status not null,
  changed_by  uuid references auth.users(id),
  note        text,
  created_at  timestamptz not null default now()
);

create table public.app_settings (
  key   text primary key,
  value jsonb not null
);
insert into public.app_settings (key, value) values
  ('vat_rate_pct', '18'),
  ('currency', '"INR"'),
  ('csv_max_rows', '500');

-- Approval gate at DB level: print files cannot exist without an approved proof.
create or replace function public.require_approved_proof() returns trigger
language plpgsql as $$
begin
  if new.kind <> 'invoice' and not exists (
    select 1 from public.proofs p
    where p.order_item_id = new.order_item_id and p.status = 'approved'
  ) then
    raise exception 'Print files are locked until a proof is approved';
  end if;
  return new;
end; $$;

create trigger production_files_gate
  before insert on public.production_files
  for each row execute function public.require_approved_proof();

-- ---------------------------------------------------------------------
-- Pipeline helpers + customer RPCs (security definer, ownership-checked)
-- ---------------------------------------------------------------------
create or replace function public._set_order_status(
  p_order_id uuid, p_to public.order_status, p_actor uuid, p_note text
) returns void
language plpgsql security definer set search_path = public as $$
declare v_from public.order_status;
begin
  select status into v_from from orders where id = p_order_id for update;
  update orders
     set status = p_to,
         completed_at = case when p_to = 'completed' then now() else completed_at end
   where id = p_order_id;
  insert into order_status_history (order_id, from_status, to_status, changed_by, note)
  values (p_order_id, v_from, p_to, p_actor, p_note);
end; $$;
revoke execute on function public._set_order_status(uuid, public.order_status, uuid, text)
  from public, anon, authenticated;

-- Customer approves the latest pending proof -> order moves to production.
create or replace function public.approve_proof(p_proof_id uuid, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_order_id uuid; v_owner uuid; v_order_status public.order_status;
  v_status public.proof_status; v_version int; v_item uuid; v_latest int;
begin
  select o.id, o.user_id, o.status, p.status, p.version, p.order_item_id
    into v_order_id, v_owner, v_order_status, v_status, v_version, v_item
    from proofs p
    join order_items oi on oi.id = p.order_item_id
    join orders o on o.id = oi.order_id
   where p.id = p_proof_id;

  if v_order_id is null then raise exception 'Proof not found'; end if;
  if v_owner is distinct from auth.uid() then raise exception 'Not allowed'; end if;
  if v_order_status <> 'proof' then raise exception 'Order is not waiting for proof approval'; end if;
  select max(version) into v_latest from proofs where order_item_id = v_item;
  if v_version <> v_latest then raise exception 'Only the latest proof version can be approved'; end if;
  if v_status <> 'pending' then raise exception 'Proof is not awaiting approval'; end if;

  update proofs set status = 'approved' where id = p_proof_id;
  insert into approval_logs (proof_id, action, actor_id, note)
  values (p_proof_id, 'approved', auth.uid(), p_note);
  perform public._set_order_status(v_order_id, 'production', auth.uid(), 'Proof v' || v_version || ' approved');
end; $$;

-- Customer asks for changes -> order goes back to artwork.
create or replace function public.request_proof_changes(p_proof_id uuid, p_note text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_order_id uuid; v_owner uuid; v_order_status public.order_status;
  v_status public.proof_status; v_version int; v_item uuid; v_latest int;
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'Please describe the changes you need'; end if;

  select o.id, o.user_id, o.status, p.status, p.version, p.order_item_id
    into v_order_id, v_owner, v_order_status, v_status, v_version, v_item
    from proofs p
    join order_items oi on oi.id = p.order_item_id
    join orders o on o.id = oi.order_id
   where p.id = p_proof_id;

  if v_order_id is null then raise exception 'Proof not found'; end if;
  if v_owner is distinct from auth.uid() then raise exception 'Not allowed'; end if;
  if v_order_status <> 'proof' then raise exception 'Order is not waiting for proof approval'; end if;
  select max(version) into v_latest from proofs where order_item_id = v_item;
  if v_version <> v_latest or v_status <> 'pending' then raise exception 'Only the latest pending proof can be changed'; end if;

  update proofs set status = 'changes_requested', customer_note = p_note where id = p_proof_id;
  insert into approval_logs (proof_id, action, actor_id, note)
  values (p_proof_id, 'changes_requested', auth.uid(), p_note);
  perform public._set_order_status(v_order_id, 'artwork', auth.uid(), 'Changes requested on v' || v_version);
end; $$;

-- Customer submits revised artwork -> new proof version, order back to proof.
create or replace function public.submit_revised_proof(
  p_order_item_id uuid, p_design_snapshot jsonb, p_preview_path text default null
) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_order_id uuid; v_owner uuid; v_order_status public.order_status;
  v_latest_status public.proof_status; v_next int; v_proof_id uuid;
begin
  select o.id, o.user_id, o.status into v_order_id, v_owner, v_order_status
    from order_items oi join orders o on o.id = oi.order_id
   where oi.id = p_order_item_id;

  if v_order_id is null then raise exception 'Order item not found'; end if;
  if v_owner is distinct from auth.uid() then raise exception 'Not allowed'; end if;
  if v_order_status <> 'artwork' then raise exception 'Order is not open for artwork changes'; end if;

  select status, version + 1 into v_latest_status, v_next
    from proofs where order_item_id = p_order_item_id
   order by version desc limit 1;
  if v_latest_status is distinct from 'changes_requested' then raise exception 'No change request is open'; end if;

  insert into proofs (order_item_id, version, design_snapshot, preview_path, created_by)
  values (p_order_item_id, v_next, p_design_snapshot, p_preview_path, auth.uid())
  returning id into v_proof_id;
  insert into approval_logs (proof_id, action, actor_id) values (v_proof_id, 'submitted', auth.uid());
  perform public._set_order_status(v_order_id, 'proof', auth.uid(), 'Proof v' || v_next || ' submitted');
  return v_next;
end; $$;

-- Admin report (orders, revenue, status counts, division throughput).
create or replace function public.admin_report() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return json_build_object(
    'paid_orders',   (select count(*) from orders where payment_status = 'paid'),
    'revenue_paise', (select coalesce(sum(total_paise), 0) from orders where payment_status = 'paid'),
    'by_status',     (select coalesce(json_object_agg(status, n), '{}'::json)
                        from (select status, count(*) as n from orders group by status) s),
    'by_division',   (select coalesce(json_agg(d), '[]'::json) from (
                        select dv.name as division, count(*) as orders, sum(oi.line_total_paise) as revenue_paise
                          from order_items oi
                          join orders o on o.id = oi.order_id
                          join products p on p.id = oi.product_id
                          join divisions dv on dv.id = p.division_id
                         where o.payment_status = 'paid'
                         group by dv.name
                         order by 2 desc) d)
  );
end; $$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles             enable row level security;
alter table public.divisions            enable row level security;
alter table public.products             enable row level security;
alter table public.option_groups        enable row level security;
alter table public.option_values        enable row level security;
alter table public.quantity_tiers       enable row level security;
alter table public.templates            enable row level security;
alter table public.designs              enable row level security;
alter table public.orders               enable row level security;
alter table public.order_items          enable row level security;
alter table public.proofs               enable row level security;
alter table public.approval_logs        enable row level security;
alter table public.production_files     enable row level security;
alter table public.order_status_history enable row level security;
alter table public.app_settings         enable row level security;

-- Profiles
create policy "profiles: read own or admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy "profiles: update own or admin" on public.profiles
  for update using (id = auth.uid() or public.is_admin());

-- Catalogue: public read, admin write
create policy "divisions: public read" on public.divisions for select using (true);
create policy "divisions: admin write" on public.divisions for all
  using (public.is_admin()) with check (public.is_admin());

create policy "products: public read active" on public.products
  for select using (is_active or public.is_admin());
create policy "products: admin write" on public.products for all
  using (public.is_admin()) with check (public.is_admin());

create policy "option_groups: public read" on public.option_groups for select using (true);
create policy "option_groups: admin write" on public.option_groups for all
  using (public.is_admin()) with check (public.is_admin());

create policy "option_values: public read" on public.option_values for select using (true);
create policy "option_values: admin write" on public.option_values for all
  using (public.is_admin()) with check (public.is_admin());

create policy "quantity_tiers: public read" on public.quantity_tiers for select using (true);
create policy "quantity_tiers: admin write" on public.quantity_tiers for all
  using (public.is_admin()) with check (public.is_admin());

create policy "templates: public read" on public.templates for select using (true);
create policy "templates: admin write" on public.templates for all
  using (public.is_admin()) with check (public.is_admin());

create policy "app_settings: public read" on public.app_settings for select using (true);
create policy "app_settings: admin write" on public.app_settings for all
  using (public.is_admin()) with check (public.is_admin());

-- Designs: owner or admin
create policy "designs: owner or admin" on public.designs for all
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- Orders: customer reads own, creates unpaid quotes; only admin (or service role) updates
create policy "orders: read own or admin" on public.orders
  for select using (user_id = auth.uid() or public.is_admin());
create policy "orders: customer creates quote" on public.orders
  for insert with check (user_id = auth.uid() and status = 'quote' and payment_status = 'unpaid');
create policy "orders: admin update" on public.orders
  for update using (public.is_admin()) with check (public.is_admin());

-- Order items
create policy "order_items: read own or admin" on public.order_items
  for select using (
    public.is_admin() or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid())
  );
create policy "order_items: customer adds to own quote" on public.order_items
  for insert with check (
    exists (select 1 from public.orders o
             where o.id = order_id and o.user_id = auth.uid() and o.status = 'quote')
  );
create policy "order_items: admin write" on public.order_items for update
  using (public.is_admin()) with check (public.is_admin());

-- Proofs + approval logs + history: read own or admin; writes by admin or the RPCs above
create policy "proofs: read own or admin" on public.proofs
  for select using (
    public.is_admin() or exists (
      select 1 from public.order_items oi join public.orders o on o.id = oi.order_id
       where oi.id = order_item_id and o.user_id = auth.uid())
  );
create policy "proofs: admin write" on public.proofs for all
  using (public.is_admin()) with check (public.is_admin());

create policy "approval_logs: read own or admin" on public.approval_logs
  for select using (
    public.is_admin() or exists (
      select 1 from public.proofs p
        join public.order_items oi on oi.id = p.order_item_id
        join public.orders o on o.id = oi.order_id
       where p.id = proof_id and o.user_id = auth.uid())
  );
create policy "approval_logs: admin write" on public.approval_logs for insert
  with check (public.is_admin());

create policy "history: read own or admin" on public.order_status_history
  for select using (
    public.is_admin() or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid())
  );
create policy "history: admin write" on public.order_status_history for insert
  with check (public.is_admin());

-- Production files: admin only (customers never see production files)
create policy "production_files: admin only" on public.production_files for all
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- Storage buckets + policies
-- Paths: uploads/previews/invoices -> '{user_id}/...'; production -> '{order_number}/...'
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values
  ('uploads', 'uploads', false),
  ('previews', 'previews', false),
  ('production', 'production', false),
  ('invoices', 'invoices', false),
  ('gallery', 'gallery', true)
on conflict (id) do nothing;

create policy "storage: users read own files" on storage.objects
  for select to authenticated
  using (bucket_id in ('uploads', 'previews', 'invoices')
         and (storage.foldername(name))[1] = auth.uid()::text);

create policy "storage: users upload own files" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('uploads', 'previews')
              and (storage.foldername(name))[1] = auth.uid()::text);

create policy "storage: users update own files" on storage.objects
  for update to authenticated
  using (bucket_id in ('uploads', 'previews')
         and (storage.foldername(name))[1] = auth.uid()::text);

create policy "storage: admin all" on storage.objects
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "storage: gallery public read" on storage.objects
  for select using (bucket_id = 'gallery');
