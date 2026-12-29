// Cloudflare Email Worker (draft, not deployed).
// Bind as the Email Routing action for support@kargo.software ONLY after approval.
// Env vars (names only): INBOUND_SUPPORT_URL, INBOUND_SUPPORT_SECRET
// Parses minimal headers/text; attachments are intentionally not forwarded in v1.
export default {
  async email(message, env) {
    const raw = await new Response(message.raw).text();
    const split = raw.indexOf("\r\n\r\n");
    const head = split >= 0 ? raw.slice(0, split) : "";
    const body = split >= 0 ? raw.slice(split + 4) : raw;
    const headers = {};
    for (const line of head.split(/\r?\n/)) {
      const i = line.indexOf(":");
      if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
    }
    const res = await fetch(env.INBOUND_SUPPORT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-kargo-inbound-secret": env.INBOUND_SUPPORT_SECRET,
      },
      body: JSON.stringify({
        from: message.from,
        to: message.to,
        subject: headers["subject"] || "(no subject)",
        text: body.slice(0, 20000),
        messageId: headers["message-id"] || "",
        headers,
      }),
    });
    if (!res.ok) throw new Error("inbound-support failed: " + res.status);
  },
};
