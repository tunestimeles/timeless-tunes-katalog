
export async function onRequest({ request, env }) {
  const headers = {
    "Content-Type": "text/html; charset=UTF-8",
    "Cache-Control": "no-store"
  };

  const page = (message = "") => `<!doctype html>
<html lang="id">
<head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tes Telegram Timeless Tunes</title>
</head>
<body style="font-family:Arial,sans-serif;max-width:440px;margin:40px auto;padding:20px">
  <h2>Tes Bot Telegram</h2>
  <p>Timeless Tunes</p>
  <p style="color:#b45309">${message}</p>
  <form method="POST">
    <label>Kunci pengujian:</label>
    <input name="key" type="password" required
      autocomplete="off"
      style="display:block;width:100%;padding:12px;margin:12px 0;box-sizing:border-box">
    <button type="submit" style="padding:12px 18px">
      Kirim pesan tes
    </button>
  </form>
</body>
</html>`;

  if (request.method === "GET") {
    return new Response(page(), { headers });
  }

  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  if (!env.TELEGRAM_TEST_KEY ||
      !env.TELEGRAM_BOT_TOKEN ||
      !env.TELEGRAM_CHAT_ID) {
    return new Response("Konfigurasi Telegram belum lengkap.", {
      status: 500
    });
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return new Response("Data formulir tidak valid.", { status: 400 });
  }

  const key = form.get("key");

  if (typeof key !== "string" ||
      key !== env.TELEGRAM_TEST_KEY) {
    return new Response(page("Kunci pengujian salah."), {
      status: 403,
      headers
    });
  }

  let telegramResponse;

  try {
    telegramResponse = await fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          chat_id: env.TELEGRAM_CHAT_ID,
          text: "Tes berhasil! Bot Telegram Timeless Tunes sudah terhubung."
        })
      }
    );
  } catch {
    return new Response(
      page("Tidak dapat menghubungi server Telegram. Coba lagi."),
      { status: 502, headers }
    );
  }

  let data;
  try {
    data = await telegramResponse.json();
  } catch {
    return new Response(
      page("Respons dari Telegram tidak dapat dibaca."),
      { status: 502, headers }
    );
  }

  if (!telegramResponse.ok || !data.ok) {
    const description = String(
      data.description || "Telegram menolak pengiriman pesan."
    );

    return new Response(
      page("Gagal: " + description),
      { status: 502, headers }
    );
  }

  return new Response(
    page("Berhasil! Pesan sudah dikirim. Silakan periksa Telegram kamu."),
    { status: 200, headers }
  );
}
