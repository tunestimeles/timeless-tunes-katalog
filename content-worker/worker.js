
const CATALOG_URL = "https://timeless-tunes-katalog.pages.dev/api/catalog";
const TELEGRAM_API = "https://api.telegram.org";
const MODEL = "@cf/google/gemma-4-26b-a4b-it";

async function createCaption(env, product) {
  const prompt = `
Buat caption media sosial berbahasa Indonesia untuk Timeless Tunes.

Nama produk: ${product.name}
Kategori: ${product.category || "Alat musik"}
Deskripsi: ${product.description || "Tidak ada deskripsi."}

Aturan:
- Caption menarik dan natural.
- Jangan mencantumkan harga atau diskon.
- Jangan mengarang spesifikasi.
- Ajak pembaca melihat katalog Timeless Tunes.
- Sertakan 5 sampai 8 hashtag relevan.
- Hasil hanya caption.
`;

  const result = await env.AI.run(MODEL, {
    messages: [
      {
        role: "user",
        content: prompt
      }
    ],
    chat_template_kwargs: {
      enable_thinking: false
    },
    max_tokens: 350
  });

  const caption =
    result.response ||
    result.choices?.[0]?.message?.content ||
    "";

  if (typeof caption !== "string" || !caption.trim()) {
    console.error("Respons AI kosong atau tidak dikenal:", JSON.stringify(result));
    throw new Error("AI tidak menghasilkan teks caption. Periksa log Worker.");
  }

  return caption.trim().slice(0, 950);
}

async function sendTelegramDraft(env, product) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    throw new Error("Konfigurasi Telegram belum lengkap.");
  }

  if (!product.photos?.length) {
    throw new Error("Produk tidak memiliki foto asli.");
  }

  const caption = await createCaption(env, product);

  const response = await fetch(
    `${TELEGRAM_API}/bot${env.TELEGRAM_BOT_TOKEN}/sendPhoto`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        photo: product.photos[0],
        caption: `DRAF KONTEN TIMELESS TUNES\n\n${product.name}\n\n${caption}\n\nFoto asli dari katalog.`
      })
    }
  );

  const result = await response.json();

  if (!response.ok || !result.ok) {
    throw new Error("Telegram gagal: " + (result.description || response.status));
  }
}

async function makeDailyDraft(env) {
  if (!env.AI) throw new Error("Binding AI belum dipasang.");
  if (!env.TIMELESS_CONTENT) throw new Error("Binding TIMELESS_CONTENT belum dipasang.");

  const response = await fetch(CATALOG_URL, {
    headers: { Accept: "application/json" },
    cf: { cacheTtl: 0 }
  });

  if (!response.ok) {
    throw new Error("Gagal mengambil katalog: " + response.status);
  }

  const catalog = await response.json();
  const products = (catalog.products || []).filter(
    p => Array.isArray(p.photos) && p.photos.length > 0
  );

  if (!products.length) throw new Error("Tidak ada produk dengan foto.");

  const savedIndex = await env.TIMELESS_CONTENT.get("NEXT_PRODUCT_INDEX");
  const index = Number(savedIndex || 0) % products.length;
  const product = products[index];

  await sendTelegramDraft(env, product);

  await env.TIMELESS_CONTENT.put(
    "NEXT_PRODUCT_INDEX",
    String((index + 1) % products.length)
  );

  return product.name;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/") {
      return new Response("Timeless Tunes Content Worker aktif.");
    }

    if (request.method === "POST" && url.pathname === "/test") {
      if (!env.TELEGRAM_TEST_KEY) {
        return new Response("Secret TELEGRAM_TEST_KEY belum dipasang.", {
          status: 500
        });
      }

      const form = await request.formData();

      if (form.get("key") !== env.TELEGRAM_TEST_KEY) {
        return new Response("Kunci pengujian salah.", { status: 403 });
      }

      try {
        const name = await makeDailyDraft(env);
        return new Response("Berhasil! Draf " + name + " dikirim ke Telegram.");
      } catch (error) {
        console.error(error);
        return new Response("Gagal: " + error.message, { status: 500 });
      }
    }

    return new Response("Not found.", { status: 404 });
  },

  async scheduled(controller, env, ctx) {
    if (controller.cron !== "0 1 * * *") return;

    ctx.waitUntil(
      makeDailyDraft(env).catch(error => {
        console.error("Gagal membuat draf harian:", error);
      })
    );
  }
};
