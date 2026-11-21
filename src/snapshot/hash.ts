/** Zero-dep content hash. Uses Web Crypto when available, else simple fallback. */

const textEncoder = new TextEncoder();

export async function hashString(input: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", textEncoder.encode(input));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .slice(0, 16); // short hash is enough for identity
  }
  // fallback for environments without subtle
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (Math.imul(31, h) + input.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export async function hashFile(content: string | Uint8Array): Promise<string> {
  const str = typeof content === "string" ? content : new TextDecoder().decode(content);
  return hashString(str);
}
