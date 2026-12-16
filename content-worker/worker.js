
const CATALOG_URL = "https://timeless-tunes-katalog.pages.dev/api/catalog";
const TELEGRAM_API = "https://api.telegram.org";
const MODEL = "@cf/google/gemma-4-26b-a4b-it";

async function telegram(env, method, data) {
  const response = await fetch(
    `${TELEGRAM_API}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    }
  );

  const result = await response.json();

  if (!response.ok || !result.ok) {
    throw new Error(result.description || "Telegram API gagal.");
  }

  return result;
}

async function createCaption(env, product) {
  const prompt = `
Buat caption promosi bahasa Indonesia untuk Timeless Tunes.
Produk: ${product.name}
Kategori: ${product.category || "Alat musik"}
Deskripsi: ${product.description || "Tidak tersedia."}

Jangan tulis harga atau diskon.
Jangan mengarang spesifikasi.
Ajak pembaca melihat katalog Timeless Tunes.
Tambahkan 5-8 hashtag relevan.
Hasil hanya caption.
`;

  const result = await env.AI.run(MODEL, {
    messages: [{ role: "user", content: prompt }],
    chat_template_kwargs: { enable_thinking: false },
    max_tokens: 350
  });

  const caption =
    result.response ||
    result.choices?.[0]?.message?.content ||
    "";

  if (typeof caption !== "string" || !caption.trim()) {
    throw new Error("AI tidak menghasilkan caption.");
  }

  return caption.trim().slice(0, 850);
}

async function sendDraft(env, product) {
  const id = crypto.randomUUID();

  const caption = await createCaption(env, product);

  const messageCaption =
    `DRAF KONTEN TIMELESS TUNES\n\n${product.name}\n\n${caption}\n\nFoto asli dari katalog.`;

  await env.TIMELESS_CONTENT.put(
    `DRAFT:${id}`,
    JSON.stringify({
      id,
      product: product.name,
      caption: messageCaption,
      status: "pending",
      createdAt: new Date().toISOString()
    })
  );

  try {
    await telegram(env, "sendPhoto", {
      chat_id: env.TELEGRAM_CHAT_ID,
      photo: product.photos[0],
      caption: messageCaption,
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "✅ SETUJUI",
              callback_data: `approve:${id}`
            },
            {
              text: "❌ TOLAK",
              callback_data: `reject:${id}`
            }
          ]
        ]
      }
    });
  } catch (error) {
    await env.TIMELESS_CONTENT.delete(`DRAFT:${id}`);
    throw error;
  }

  return product.name;
}

async function makeDailyDraft(env) {
  if (!env.AI) throw new Error("Binding AI belum dipasang.");
  if (!env.TIMELESS_CONTENT) throw new Error("Binding KV belum dipasang.");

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

  if (!products.length) throw new Error("Produk dengan foto tidak ditemukan.");

  const savedIndex = await env.TIMELESS_CONTENT.get("NEXT_PRODUCT_INDEX");
  const index = Number(savedIndex || 0) % products.length;
  const product = products[index];

  await sendDraft(env, product);

  await env.TIMELESS_CONTENT.put(
    "NEXT_PRODUCT_INDEX",
    String((index + 1) % products.length)
  );

  return product.name;
}

async function handleApproval(env, update) {
  const query = update.callback_query;
  if (!query) return;

  const [action, id] = (query.data || "").split(":");

  if (!["approve", "reject"].includes(action) || !id) {
    await telegram(env, "answerCallbackQuery", {
      callback_query_id: query.id,
      text: "Tombol tidak dikenali."
    });
    return;
  }

  const key = `DRAFT:${id}`;
  const saved = await env.TIMELESS_CONTENT.get(key);

  if (!saved) {
    await telegram(env, "answerCallbackQuery", {
      callback_query_id: query.id,
      text: "Draf tidak ditemukan."
    });
    return;
  }

  const draft = JSON.parse(saved);

  if (draft.status !== "pending") {
    await telegram(env, "answerCallbackQuery", {
      callback_query_id: query.id,
      text: "Draf ini sudah diproses."
    });
    return;
  }

  draft.status = action === "approve" ? "approved" : "rejected";
  draft.decidedAt = new Date().toISOString();

  await env.TIMELESS_CONTENT.put(key, JSON.stringify(draft));

  const statusText = action === "approve"
    ? "\n\n✅ DISETUJUI oleh pemilik."
    : "\n\n❌ DITOLAK oleh pemilik.";

  await telegram(env, "editMessageCaption", {
    chat_id: query.message.chat.id,
    message_id: query.message.message_id,
    caption: (query.message.caption || draft.caption) + statusText,
    reply_markup: { inline_keyboard: [] }
  });

  await telegram(env, "answerCallbackQuery", {
    callback_query_id: query.id,
    text: action === "approve"
      ? "Draf berhasil disetujui!"
      : "Draf berhasil ditolak."
  });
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

    if (request.method === "POST" && url.pathname === "/setup-webhook") {
      const form = await request.formData();

      if (form.get("key") !== env.TELEGRAM_TEST_KEY) {
        return new Response("Kunci pengujian salah.", { status: 403 });
      }

      if (!env.TELEGRAM_WEBHOOK_SECRET) {
        return new Response("Secret TELEGRAM_WEBHOOK_SECRET belum dipasang.", {
          status: 500
        });
      }

      try {
        const result = await telegram(env, "setWebhook", {
          url: `${url.origin}/webhook`,
          secret_token: env.TELEGRAM_WEBHOOK_SECRET
        });

        return new Response(
          result.result ? "Webhook Telegram berhasil dipasang." : "Gagal memasang webhook."
        );
      } catch (error) {
        return new Response("Gagal: " + error.message, { status: 500 });
      }
    }

    if (request.method === "POST" && url.pathname === "/webhook") {
      if (
        request.headers.get("X-Telegram-Bot-Api-Secret-Token") !==
        env.TELEGRAM_WEBHOOK_SECRET
      ) {
        return new Response("Unauthorized", { status: 403 });
      }

      try {
        const update = await request.json();
        await handleApproval(env, update);
        return new Response("OK");
      } catch (error) {
        console.error(error);
        return new Response("Webhook error", { status: 500 });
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
