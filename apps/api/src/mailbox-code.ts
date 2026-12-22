/** What every simulated mailbox check shares: drawing a code, keying it and limiting requests. */

export const MINUTE = 60_000;
const WINDOW = 15 * MINUTE;

export function drawCode() {
  // Discard the short final range rather than biasing the first digits.
  let n: number;
  do {
    n = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
  } while (n >= 4294000000);
  return String(n % 1000000).padStart(6, "0");
}

export async function signText(key: Promise<CryptoKey>, text: string) {
  const bytes = await crypto.subtle.sign("HMAC", await key, new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}

/** A key that lasts as long as this instance, for what it holds in memory alone. */
export const ephemeralKey = () =>
  crypto.subtle.importKey(
    "raw",
    crypto.getRandomValues(new Uint8Array(32)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

/** Each field once. A repeated one is refused rather than guessed at. */
export async function readFields(request: Request): Promise<Record<string, string> | null> {
  if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))
    return null;
  const fields: Record<string, string> = {};
  for (const [name, value] of new URLSearchParams(await request.text())) {
    if (name in fields) return null;
    fields[name] = value;
  }
  return fields;
}

/** Limits codes across mailboxes, network sources and places, over fifteen minutes. */
export class CodeLimits {
  private history: { at: number; network: string; addressKey: string; place: string }[] = [];
  private readonly challenges = new Map<string, { answer: string; until: number }>();

  challenge(network: string, answer: string | undefined, now: number) {
    this.history = this.history.filter((event) => now - event.at < WINDOW);
    for (const [key, value] of this.challenges) if (value.until <= now) this.challenges.delete(key);
    const volume = this.volume(network);
    if (volume < 4 || volume >= 8) return { volume };
    const expected = this.challenges.get(network);
    this.challenges.delete(network);
    if (expected && expected.answer === answer) return { volume };
    const pair = new Uint8Array(2);
    do {
      crypto.getRandomValues(pair);
    } while (pair[0] === pair[1]);
    this.challenges.set(network, { answer: String(Math.max(...pair)), until: now + 2 * MINUTE });
    return { volume, puzzle: `Enter the larger number: ${pair[0]} or ${pair[1]}.` };
  }
  volume(network: string) {
    return this.history.filter((event) => event.network === network).length;
  }
  limited(addressKey: string, place: string) {
    return (
      this.history.filter((event) => event.addressKey === addressKey).length >= 3 ||
      this.history.filter((event) => event.place === place).length >= 12
    );
  }
  record(event: { at: number; network: string; addressKey: string; place: string }) {
    this.history.push(event);
  }
}
