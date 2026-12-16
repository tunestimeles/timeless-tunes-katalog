
export async function onRequest({ request, env }) {
  const html = `<!doctype html>
  <html>
  <head><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Telegram Test</title></head>
  <body style="font-family:Arial;padding:24px;max-width:420px;margin:auto">
    <h2>Timeless Tunes - Tes Telegram</h2>
    <form method="POST">
      <p>Masukkan kunci pengujian:</p>
      <input name="key" type="password" required
        style="width:100%;padding:12px;box-sizing:border-box">
      <button style="margin-top:14px;padding:12px">Kirim pesan tes</button>
    </form>
  </body></html>`;

  if (request.method === "GET") {
    return new Response(html, {
      headers: { "Content-Type": "text/html; charset=UTF-8" }
    });
  }

  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const form = await request.formData();
  const key = form.get("key");

  if (!env.TELEGRAM_TEST_KEY ||
      key !== env.TELEGRAM_TEST_KEY) {
    return new Response("Kunci salah", { status: 403 });
  }

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return new Response("Konfigurasi Telegram belum lengkap", {
      status: 500
    });
  }

  const result = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: "Tes berhasil! Bot Telegram Timeless Tunes sudah terhubung."
      })
    }
  );

  if (!result.ok) {
    return new Response("Telegram gagal mengirim pesan", {
      status: 502
    });
  }

  return new Response("Berhasil! Periksa Telegram kamu.");
}
