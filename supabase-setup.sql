-- Jalankan di Supabase Dashboard > SQL Editor.
create table if not exists public.products (
  id text primary key,
  name text not null,
  category text not null default '',
  description text not null default '',
  normal_price bigint,
  reseller_price bigint,
  photos jsonb not null default '[]'::jsonb,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.products enable row level security;
drop policy if exists "Public can read products" on public.products;
create policy "Public can read products" on public.products for select using (true);
drop policy if exists "Owner can insert products" on public.products;
create policy "Owner can insert products" on public.products for insert to authenticated with check (true);
drop policy if exists "Owner can update products" on public.products;
create policy "Owner can update products" on public.products for update to authenticated using (true) with check (true);
drop policy if exists "Owner can delete products" on public.products;
create policy "Owner can delete products" on public.products for delete to authenticated using (true);

-- Bucket foto publik: pengunjung boleh melihat foto, hanya akun login yang boleh mengunggah/mengubah/menghapus.
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do update set public = true;
drop policy if exists "Public can view product images" on storage.objects;
create policy "Public can view product images" on storage.objects for select using (bucket_id = 'product-images');
drop policy if exists "Authenticated can upload product images" on storage.objects;
create policy "Authenticated can upload product images" on storage.objects for insert to authenticated with check (bucket_id = 'product-images');
drop policy if exists "Authenticated can update product images" on storage.objects;
create policy "Authenticated can update product images" on storage.objects for update to authenticated using (bucket_id = 'product-images') with check (bucket_id = 'product-images');
drop policy if exists "Authenticated can delete product images" on storage.objects;
create policy "Authenticated can delete product images" on storage.objects for delete to authenticated using (bucket_id = 'product-images');
