/**
 * X25519 + HKDF-SHA256 + AES-256-GCM sealed-secret crypto for one-command
 * agent enrollment (`primitive agents request`).
 *
 * The CLI generates an ephemeral X25519 keypair locally and sends only the
 * 32-byte raw public key (base64url). On approval, the server seals the minted
 * API key secret to that public key with the request UUID bound as AAD.
 */
import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import type { SealedEnrollmentSecret } from "@primitivedotdev/api-core";

export const ENROLLMENT_SEAL_ALGORITHM =
  "x25519-hkdf-sha256-aes256gcm" as const;
const HKDF_INFO = Buffer.from("primitive-agent-enrollment-v1", "utf8");
const X25519_SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");
const X25519_PKCS8_PREFIX = Buffer.from(
  "302e020100300506032b656e04220420",
  "hex",
);
const GCM_TAG_BYTES = 16;
const GCM_NONCE_BYTES = 12;
const X25519_RAW_BYTES = 32;

function decodeBase64UrlExact(
  encoded: string,
  expectedBytes: number,
  label: string,
): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new Error(`Invalid base64url encoding for ${label}.`);
  }
  const buf = Buffer.from(encoded, "base64url");
  if (buf.length !== expectedBytes) {
    throw new Error(
      `Invalid ${label} length: expected ${expectedBytes} bytes, got ${buf.length}.`,
    );
  }
  return buf;
}

export function generateEnrollmentKeyPair(): {
  publicKey: string;
  privateKey: string;
} {
  const { publicKey, privateKey } = generateKeyPairSync("x25519");
  const spki = publicKey.export({ format: "der", type: "spki" }) as Buffer;
  const pkcs8 = privateKey.export({ format: "der", type: "pkcs8" }) as Buffer;
  return {
    publicKey: spki
      .subarray(spki.length - X25519_RAW_BYTES)
      .toString("base64url"),
    privateKey: pkcs8
      .subarray(pkcs8.length - X25519_RAW_BYTES)
      .toString("base64url"),
  };
}

export function sealEnrollmentSecret(
  requesterPubkeyBase64Url: string,
  secretPlaintext: string,
  requestId: string,
): SealedEnrollmentSecret {
  const requesterRaw = decodeBase64UrlExact(
    requesterPubkeyBase64Url,
    X25519_RAW_BYTES,
    "requester_pubkey",
  );
  if (requesterRaw.every((b) => b === 0)) {
    throw new Error("Invalid requester_pubkey: all-zero point.");
  }
  const requesterKeyObj = createPublicKey({
    key: Buffer.concat([X25519_SPKI_PREFIX, requesterRaw]),
    format: "der",
    type: "spki",
  });

  const eph = generateKeyPairSync("x25519");
  const ephSpki = eph.publicKey.export({
    format: "der",
    type: "spki",
  }) as Buffer;
  const ephRaw = ephSpki.subarray(ephSpki.length - X25519_RAW_BYTES);

  const shared = diffieHellman({
    privateKey: eph.privateKey,
    publicKey: requesterKeyObj,
  });
  if (shared.every((b) => b === 0)) {
    throw new Error("Invalid requester_pubkey: low-order Curve25519 point.");
  }
  const aad = Buffer.from(requestId, "utf8");
  const salt = Buffer.concat([ephRaw, requesterRaw]);
  const aesKey = Buffer.from(hkdfSync("sha256", shared, salt, HKDF_INFO, 32));

  const nonce = randomBytes(GCM_NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", aesKey, nonce);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([
    cipher.update(secretPlaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return {
    algorithm: ENROLLMENT_SEAL_ALGORITHM,
    ephemeral_pubkey: ephRaw.toString("base64url"),
    nonce: nonce.toString("base64url"),
    ciphertext: Buffer.concat([encrypted, tag]).toString("base64url"),
  };
}

export function openEnrollmentSecret(
  requesterPrivkeyBase64Url: string,
  requesterPubkeyBase64Url: string,
  sealed: SealedEnrollmentSecret,
  requestId: string,
): string {
  if (sealed.algorithm !== ENROLLMENT_SEAL_ALGORITHM) {
    throw new Error(`Unsupported seal algorithm: ${sealed.algorithm}`);
  }
  const privRaw = decodeBase64UrlExact(
    requesterPrivkeyBase64Url,
    X25519_RAW_BYTES,
    "requester_privkey",
  );
  const reqPubRaw = decodeBase64UrlExact(
    requesterPubkeyBase64Url,
    X25519_RAW_BYTES,
    "requester_pubkey",
  );
  const ephPubRaw = decodeBase64UrlExact(
    sealed.ephemeral_pubkey,
    X25519_RAW_BYTES,
    "ephemeral_pubkey",
  );
  if (ephPubRaw.every((b) => b === 0)) {
    throw new Error("Invalid ephemeral_pubkey: all-zero point.");
  }
  const nonce = decodeBase64UrlExact(sealed.nonce, GCM_NONCE_BYTES, "nonce");
  if (!/^[A-Za-z0-9_-]+$/.test(sealed.ciphertext)) {
    throw new Error("Invalid ciphertext encoding.");
  }
  const combined = Buffer.from(sealed.ciphertext, "base64url");
  if (combined.length <= GCM_TAG_BYTES) {
    throw new Error("Ciphertext too short.");
  }

  const privKeyObj = createPrivateKey({
    key: Buffer.concat([X25519_PKCS8_PREFIX, privRaw]),
    format: "der",
    type: "pkcs8",
  });
  const ephPubKeyObj = createPublicKey({
    key: Buffer.concat([X25519_SPKI_PREFIX, ephPubRaw]),
    format: "der",
    type: "spki",
  });

  const shared = diffieHellman({
    privateKey: privKeyObj,
    publicKey: ephPubKeyObj,
  });
  if (shared.every((b) => b === 0)) {
    throw new Error("Invalid X25519 shared secret.");
  }
  const aad = Buffer.from(requestId, "utf8");
  const salt = Buffer.concat([ephPubRaw, reqPubRaw]);
  const aesKey = Buffer.from(hkdfSync("sha256", shared, salt, HKDF_INFO, 32));

  const ciphertext = combined.subarray(0, combined.length - GCM_TAG_BYTES);
  const tag = combined.subarray(combined.length - GCM_TAG_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", aesKey, nonce);
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}
