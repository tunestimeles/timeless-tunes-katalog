
const CATALOG_URL = "https://timeless-tunes-katalog.pages.dev/api/catalog";
const TELEGRAM_API = "https://api.telegram.org";

async function createCaption(env, product) {
  const prompt = `
Buat caption media sosial berbahasa Indonesia untuk brand Timeless Tunes.

Nama produk: ${product.name}
Kategori: ${product.category || "Alat musik"}
Deskripsi katalog: ${product.description || "Tidak ada deskripsi tambahan."}

Ketentuan:
- Buat caption promosi yang menarik, natural, dan tidak berlebihan.
- Jangan mencantumkan harga atau diskon.
- Jangan mengarang bahan, ukuran, manfaat, atau spesifikasi yang tidak tersedia.
- Ajak pembaca melihat katalog atau menghubungi Timeless Tunes.
- Sertakan 5 sampai 8 hashtag yang relevan.
- Hasil hanya caption, tanpa penjelasan tambahan.
`;

  const result = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
    prompt,
    max_tokens: 350
  });

  const caption = result.response?.trim();

  if (!caption) {
    throw new Error("AI tidak menghasilkan caption.");
  }

  return caption.slice(0, 950);
}

async function sendTelegramDraft(env, product) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    throw new Error("Secret Telegram belum lengkap.");
  }

  if (!product.photos || product.photos.length === 0) {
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
        caption: `DRAF KONTEN TIMELESS TUNES\n\n${product.name}\n\n${caption}\n\nFoto: foto asli dari katalog.`,
      }),
    }
  );

  const result = await response.json();

  if (!response.ok || !result.ok) {
    throw new Error("Telegram gagal mengirim foto: " +
      (result.description || response.status));
  }

  return true;
}

async function makeDailyDraft(env) {
  if (!env.AI) {
    throw new Error("Workers AI binding bernama AI belum dipasang.");
  }

  if (!env.TIMELESS_CONTENT) {
    throw new Error("KV binding TIMELESS_CONTENT belum terpasang.");
  }

  const catalogResponse = await fetch(CATALOG_URL, {
    headers: { "Accept": "application/json" },
    cf: { cacheTtl: 0 }
  });

  if (!catalogResponse.ok) {
    throw new Error("Gagal mengambil katalog: " + catalogResponse.status);
  }

  const catalog = await catalogResponse.json();

  if (!Array.isArray(catalog.products) || catalog.products.length === 0) {
    throw new Error("Produk katalog tidak ditemukan.");
  }

  // Hanya pilih produk yang memiliki foto asli.
  const products = catalog.products.filter(
    product => Array.isArray(product.photos) && product.photos.length > 0
  );

  if (products.length === 0) {
    throw new Error("Tidak ada produk dengan foto.");
  }

  const savedIndex = await env.TIMELESS_CONTENT.get("NEXT_PRODUCT_INDEX");
  const index = Number(savedIndex || 0) % products.length;
  const product = products[index];

  await sendTelegramDraft(env, product);

  // Pindah ke produk berikutnya setelah pengiriman berhasil.
  const nextIndex = (index + 1) % products.length;
  await env.TIMELESS_CONTENT.put(
    "NEXT_PRODUCT_INDEX",
    String(nextIndex)
  );

  return product.name;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET") {
      return new Response(
        "Timeless Tunes Content Worker aktif. Draf dikirim melalui Telegram.",
        { headers: { "Content-Type": "text/plain; charset=utf-8" } }
      );
    }

    if (url.pathname === "/test" && request.method === "POST") {
      if (!env.TELEGRAM_TEST_KEY) {
        return new Response("Secret TELEGRAM_TEST_KEY belum dipasang.", {
          status: 500
        });
      }

      const form = await request.formData();
      const key = form.get("key");

      if (key !== env.TELEGRAM_TEST_KEY) {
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
    // Hanya jalankan jadwal pukul 08.00 WIB (01.00 UTC).
    // Jadwal lama pukul 00.00 WIB akan diabaikan.
    if (controller.cron !== "0 1 * * *") {
      console.log("Jadwal ini dilewati:", controller.cron);
      return;
    }

    ctx.waitUntil(
      makeDailyDraft(env).catch(error => {
        console.error("Gagal membuat draf harian:", error);
      })
    );
  }
};
