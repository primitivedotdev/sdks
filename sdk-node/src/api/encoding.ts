/**
 * Web-standard byte encoding helpers.
 *
 * The `/client` and `/api` entries must run on edge runtimes (Cloudflare
 * Workers, Deno, browsers) where Node's `Buffer` global does not exist, so
 * these helpers use only `Uint8Array`, `String.fromCharCode`, and `btoa`.
 */

// `String.fromCharCode(...bytes)` spreads every byte as a call argument, which
// overflows the call stack for large inputs. Encoding in fixed-size windows
// keeps each call well below engine argument limits.
const BASE64_CHUNK_BYTES = 0x8000;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK_BYTES) {
    binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK_BYTES));
  }
  return btoa(binary);
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new TypeError("invalid hex string");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
