export const WEBHOOK_SECRET = `whsec_${btoa("a webhook secret, 32 bytes long!")}`;

/** A webhook signed as Resend signs one: Standard Webhooks, HMAC-SHA256 over id.timestamp.body. */
export async function signed(body: string, secret = WEBHOOK_SECRET) {
  const id = `msg_${crypto.randomUUID()}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey(
    "raw",
    Uint8Array.from(atob(secret.slice("whsec_".length)), (c) => c.charCodeAt(0)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${id}.${timestamp}.${body}`),
  );
  return {
    "svix-id": id,
    "svix-timestamp": timestamp,
    "svix-signature": `v1,${btoa(String.fromCharCode(...new Uint8Array(signature)))}`,
    "Content-Type": "application/json",
  };
}
