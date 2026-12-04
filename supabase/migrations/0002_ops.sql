-- =====================================================================
-- Digital Heroes Web-to-Print · 0002 operations
-- Run after 0001_init.sql (and seed.sql). Safe to re-run.
--  * profiles.email (kept in sync with auth) so staff can search by customer
--  * admin_search_orders(): the production dashboard's job database
--  * admin_report(): richer totals for the reports page
-- =====================================================================

-- ---------------------------------------------------------------------
-- Customer email on the profile (read-only for customers)
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists email text;

update public.profiles p
   set email = u.email
  from auth.users u
 where u.id = p.id and p.email is distinct from u.email;

create index if not exists profiles_email_idx on public.profiles (lower(email));

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), new.email);
  return new;
end; $$;

-- Keep profiles.email in step when a user changes their login email.
create or replace function public.sync_profile_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end; $$;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function public.sync_profile_email();

-- Customers may edit their profile, but never their role or the synced email.
create or replace function public.protect_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Only admins can change roles';
    end if;
    new.email := old.email;
  end if;
  return new;
end; $$;

-- ---------------------------------------------------------------------
-- Indexes used by reorder and the job database
-- ---------------------------------------------------------------------
create index if not exists order_items_design_idx on public.order_items (design_id);
create index if not exists orders_reorder_idx     on public.orders (reorder_of);
create index if not exists proofs_item_idx        on public.proofs (order_item_id, version desc);
create index if not exists files_item_idx         on public.production_files (order_item_id);

-- ---------------------------------------------------------------------
-- Production dashboard: searchable job database.
-- SQL function (no plpgsql variable clashes); returns nothing to non-admins.
-- files_unlocked = latest proof approved (the approval gate is open).
-- ---------------------------------------------------------------------
drop function if exists public.admin_search_orders(text, public.order_status, text, date, date, boolean, boolean, int);
create function public.admin_search_orders(
  p_q          text default null,
  p_status     public.order_status default null,
  p_division   text default null,
  p_from       date default null,
  p_to         date default null,
  p_archived   boolean default false,
  p_ready_only boolean default false,
  p_limit      int default 100
) returns table (
  id              uuid,
  order_number    text,
  status          public.order_status,
  payment_status  public.payment_status,
  total_paise     int,
  created_at      timestamptz,
  archived        boolean,
  reorder_of      uuid,
  customer_name   text,
  customer_email  text,
  product_name    text,
  division_slug   text,
  division_name   text,
  quantity        int,
  has_csv         boolean,
  proof_version   int,
  proof_status    public.proof_status,
  files_unlocked  boolean,
  file_count      int
)
language sql stable security definer set search_path = public as $$
  select o.id, o.order_number, o.status, o.payment_status, o.total_paise, o.created_at, o.archived, o.reorder_of,
         pr.full_name, pr.email, p.name, d.slug, d.name, oi.quantity, oi.csv_path is not null,
         lp.version, lp.status, coalesce(lp.status = 'approved', false), coalesce(f.n, 0)::int
    from orders o
    left join profiles pr on pr.id = o.user_id
    left join lateral (
      select i.id, i.product_id, i.quantity, i.csv_path from order_items i
       where i.order_id = o.id order by i.created_at limit 1
    ) oi on true
    left join products p  on p.id = oi.product_id
    left join divisions d on d.id = p.division_id
    left join lateral (
      select pf.version, pf.status from proofs pf
       where pf.order_item_id = oi.id order by pf.version desc limit 1
    ) lp on true
    left join lateral (
      select count(*) as n from production_files x where x.order_item_id = oi.id
    ) f on true
   where public.is_admin()
     and o.archived = coalesce(p_archived, false)
     and (p_status   is null or o.status = p_status)
     and (p_division is null or d.slug = p_division)
     and (p_from     is null or o.created_at >= p_from::timestamptz)
     and (p_to       is null or o.created_at <  (p_to + 1)::timestamptz)
     and (coalesce(p_q, '') = ''
          or o.order_number ilike '%' || p_q || '%'
          or pr.email       ilike '%' || p_q || '%'
          or pr.full_name   ilike '%' || p_q || '%'
          or p.name         ilike '%' || p_q || '%')
     and (not coalesce(p_ready_only, false) or lp.status = 'approved')
   order by o.created_at desc
   limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;
revoke execute on function public.admin_search_orders(text, public.order_status, text, date, date, boolean, boolean, int)
  from public, anon;
grant execute on function public.admin_search_orders(text, public.order_status, text, date, date, boolean, boolean, int)
  to authenticated;

-- ---------------------------------------------------------------------
-- Reports: orders, revenue, throughput per product family, last 30 days.
-- ---------------------------------------------------------------------
create or replace function public.admin_report() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return json_build_object(
    'paid_orders',      (select count(*) from orders where payment_status = 'paid'),
    'revenue_paise',    (select coalesce(sum(total_paise), 0) from orders where payment_status = 'paid'),
    'avg_order_paise',  (select coalesce(round(avg(total_paise)), 0) from orders where payment_status = 'paid'),
    'gst_paise',        (select coalesce(sum(vat_paise), 0) from orders where payment_status = 'paid'),
    'discount_paise',   (select coalesce(sum(discount_paise), 0) from orders where payment_status = 'paid'),
    'open_jobs',        (select count(*) from orders where payment_status = 'paid' and status <> 'completed'),
    'awaiting_proof',   (select count(*) from orders where status = 'proof'),
    'completed_orders', (select count(*) from orders where status = 'completed'),
    'reorders',         (select count(*) from orders where payment_status = 'paid' and reorder_of is not null),
    'unpaid_quotes',    (select count(*) from orders where payment_status = 'unpaid'),
    'by_status',        (select coalesce(json_object_agg(status, n), '{}'::json)
                           from (select status, count(*) as n from orders group by status) s),
    'by_division',      (select coalesce(json_agg(d order by d.sort_order), '[]'::json) from (
                           select dv.name as division, dv.slug, dv.sort_order,
                                  count(o.id) as orders,
                                  coalesce(sum(oi.quantity) filter (where o.id is not null), 0) as units,
                                  coalesce(sum(oi.line_total_paise) filter (where o.id is not null), 0) as revenue_paise
                             from divisions dv
                             left join products p on p.division_id = dv.id
                             left join order_items oi on oi.product_id = p.id
                             left join orders o on o.id = oi.order_id and o.payment_status = 'paid'
                            group by dv.name, dv.slug, dv.sort_order) d),
    'daily',            (select coalesce(json_agg(x order by x.day), '[]'::json) from (
                           select g.day::date as day,
                                  count(o.id) as orders,
                                  coalesce(sum(o.total_paise), 0) as revenue_paise
                             from generate_series(current_date - 29, current_date, interval '1 day') as g(day)
                             left join orders o on o.payment_status = 'paid' and o.paid_at::date = g.day::date
                            group by g.day) x)
  );
end; $$;

-- ---------------------------------------------------------------------
-- Integrity: what a customer can and cannot change through the API
-- ---------------------------------------------------------------------

-- A design's product, size and printable area are fixed when it is created
-- from a template. Customers edit the artwork, never the frame it sits in.
create or replace function public.protect_design_frame() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.product_id  is distinct from old.product_id
    or new.template_id is distinct from old.template_id
    or (new.config ->> 'productId')     is distinct from (old.config ->> 'productId')
    or (new.config ->> 'widthMm')       is distinct from (old.config ->> 'widthMm')
    or (new.config ->> 'heightMm')      is distinct from (old.config ->> 'heightMm')
    or (new.design_doc -> 'printArea')  is distinct from (old.design_doc -> 'printArea')
    or (new.design_doc ->> 'bleedMm')   is distinct from (old.design_doc ->> 'bleedMm')
    or (new.design_doc ->> 'widthMm')   is distinct from (old.design_doc ->> 'widthMm')
    or (new.design_doc ->> 'heightMm')  is distinct from (old.design_doc ->> 'heightMm') then
      raise exception 'The product, size and printable area of a design cannot be changed';
    end if;
  end if;
  return new;
end; $$;

drop trigger if exists designs_protect_frame on public.designs;
create trigger designs_protect_frame
  before update on public.designs
  for each row execute function public.protect_design_frame();

-- Revised proofs must keep the order's size and the design's printable area.
create or replace function public.submit_revised_proof(
  p_order_item_id uuid, p_design_snapshot jsonb, p_preview_path text default null
) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_order_id uuid; v_owner uuid; v_order_status public.order_status; v_config jsonb; v_frame jsonb;
  v_latest_status public.proof_status; v_next int; v_proof_id uuid;
begin
  select o.id, o.user_id, o.status, oi.config, d.design_doc
    into v_order_id, v_owner, v_order_status, v_config, v_frame
    from order_items oi
    join orders o on o.id = oi.order_id
    left join designs d on d.id = oi.design_id
   where oi.id = p_order_item_id;

  if v_order_id is null then raise exception 'Order item not found'; end if;
  if v_owner is distinct from auth.uid() then raise exception 'Not allowed'; end if;
  if v_order_status <> 'artwork' then raise exception 'Order is not open for artwork changes'; end if;
  if (p_design_snapshot ->> 'widthMm')::numeric  is distinct from (v_config ->> 'widthMm')::numeric
  or (p_design_snapshot ->> 'heightMm')::numeric is distinct from (v_config ->> 'heightMm')::numeric then
    raise exception 'The artwork size must match the order';
  end if;
  if v_frame is not null and (
       (p_design_snapshot -> 'printArea') is distinct from (v_frame -> 'printArea')
    or (p_design_snapshot ->> 'bleedMm')::numeric is distinct from (v_frame ->> 'bleedMm')::numeric) then
    raise exception 'The printable area cannot be changed';
  end if;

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

-- ---------------------------------------------------------------------
-- Storage limits (also checked in the app)
-- ---------------------------------------------------------------------
update storage.buckets set file_size_limit = 20971520 where id = 'uploads';    -- 20 MB artwork / CSV
update storage.buckets set file_size_limit = 5242880,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'gallery';
