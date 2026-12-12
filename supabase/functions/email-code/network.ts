/** Cloudflare supplies one address on the hosted ingress; never fall back to XFF. */
export function networkPrefix(input: string | null): string | null {
  if (!input || input.includes(",") || input.length > 45) return null;
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(input)) {
    const parts = input.split(".").map(Number);
    return parts.every((part) => part <= 255) ? parts.join(".") : null;
  }
  if (!input.includes(":") || !/^[0-9a-f:.]+$/i.test(input)) return null;
  try {
    const ip = new URL(`http://[${input}]/`).hostname.slice(1,-1);
    const [head, tail] = ip.split("::");
    const leading = head ? head.split(":") : [];
    const trailing = tail ? tail.split(":") : [];
    const words = tail === undefined ? leading
      : [...leading, ...Array<string>(8-leading.length-trailing.length).fill("0"), ...trailing];
    // IPv4-mapped IPv6 must share the corresponding IPv4 bucket.
    if (words.slice(0,5).every((word) => word === "0") && words[5] === "ffff") {
      const [a,b] = words.slice(-2).map((part) => parseInt(part, 16));
      return [a >> 8, a & 255, b >> 8, b & 255].join(".");
    }
    return words.slice(0,4).join(":") + "/64";
  } catch { return null; }
}

export async function networkDigest(key: CryptoKey, prefix: string) {
  const message = new TextEncoder().encode(`airveek/email-network/v1:${prefix}`);
  const bytes = await crypto.subtle.sign("HMAC", key, message);
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2,"0")).join("");
}
