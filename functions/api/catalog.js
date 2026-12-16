
/**
 * Cloudflare Pages Function: GET /api/catalog
 * Public, read-only product catalog. Never returns reseller prices.
 */
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=60, s-maxage=300',
      ...corsHeaders,
      ...extraHeaders,
    },
  });
}

function cleanVariant(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  return {
    name: typeof v.name === 'string' ? v.name : '',
    normal_price: Number.isFinite(Number(v.normal_price)) && v.normal_price !== null && v.normal_price !== ''
      ? Number(v.normal_price) : null,
  };
}

function cleanProduct(p) {
  const photos = Array.isArray(p.photos)
    ? p.photos.filter((u) => typeof u === 'string' && /^https:\/\//i.test(u))
    : [];
  const variants = Array.isArray(p.variants)
    ? p.variants.map(cleanVariant).filter((v) => v && v.name)
    : [];
  return {
    id: p.id,
    name: p.name || '',
    category: p.category || '',
    description: p.description || '',
    photos,
    normal_price: p.normal_price === null || p.normal_price === '' || p.normal_price === undefined
      ? null : Number(p.normal_price),
    variants,
    updated_at: p.updated_at || null,
  };
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

export async function onRequestGet({ request, env }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    return json({ error: 'API belum dikonfigurasi. Atur SUPABASE_URL dan SUPABASE_ANON_KEY di Cloudflare Pages.' }, 503);
  }

  const incoming = new URL(request.url);
  const limit = Math.min(Math.max(Number.parseInt(incoming.searchParams.get('limit') || '100', 10) || 100, 1), 500);
  const offset = Math.max(Number.parseInt(incoming.searchParams.get('offset') || '0', 10) || 0, 0);
  const search = (incoming.searchParams.get('search') || '').trim().slice(0, 100);
  const category = (incoming.searchParams.get('category') || '').trim().slice(0, 100);
  const id = (incoming.searchParams.get('id') || '').trim().slice(0, 100);

  const select = 'id,name,category,description,photos,normal_price,variants,updated_at';
  const query = new URLSearchParams({
    select,
    order: 'sort_order.asc,name.asc',
    limit: String(limit),
    offset: String(offset),
  });
  if (id) query.set('id', `eq.${id}`);
  if (category) query.set('category', `ilike.*${category.replace(/[,*()]/g, '')}*`);
  if (search) query.set('or', `(name.ilike.*${search.replace(/[,*()]/g, '')}*,description.ilike.*${search.replace(/[,*()]/g, '')}*)`);

  const base = env.SUPABASE_URL.replace(/\/+$/, '');
  let upstream;
  try {
    upstream = await fetch(`${base}/rest/v1/products?${query.toString()}`, {
      headers: {
        apikey: env.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
        Accept: 'application/json',
      },
    });
  } catch {
    return json({ error: 'Tidak dapat terhubung ke database katalog.' }, 502);
  }

  if (!upstream.ok) {
    const detail = await upstream.text();
    return json({ error: 'Database menolak permintaan katalog.', status: upstream.status, detail: detail.slice(0, 500) }, 502);
  }

  const rows = await upstream.json();
  const products = Array.isArray(rows) ? rows.map(cleanProduct) : [];
  return json({
    store: 'Timeless tunes',
    count: products.length,
    limit,
    offset,
    has_more: products.length === limit,
    currency: 'IDR',
    price_policy: 'Harga normal saja. Harga reseller dan data rahasia tidak disediakan oleh API publik.',
    products,
  });
}
