/**
 * @module api/domain/security
 * @requirement M1
 * @why  Uses Node's built-in crypto (scryptSync + timingSafeEqual + randomBytes + SHA-256)
 *       so auth has strong hashing with zero native addon compile issues on Windows/CI.
 * @failure-mode Raw bearer tokens are never persisted or logged; only SHA-256 hashes live in DB.
 */

import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const TOKEN_PREFIX = "tw_";

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(hexKey, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export function generateBearerToken(): { raw: string; hash: string } {
  const raw = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { raw, hash: hashToken(raw) };
}

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}
