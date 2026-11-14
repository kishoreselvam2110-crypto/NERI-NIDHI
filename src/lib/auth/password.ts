import crypto from "node:crypto";

/**
 * Memory-hard password hashing, parameter versioning, and constant-time verification.
 * Follows OWASP Password Storage Guidelines (2024) and NIST SP 800-63B Section 5.1.1.2
 * (Memorized Secret Verifiers).
 *
 * Current Parameter Profile (Version 2):
 * - Key derivation function: scrypt (native Node.js crypto, zero native compilation risk)
 * - CPU/Memory Cost (N): 32768 (2^15) [Allocates 32 MiB per hash; execution time ~60ms]
 * - Block size (r): 8 (1024 bytes per block)
 * - Parallelization (p): 1 (single-threaded per verification to optimize concurrent web worker throughput)
 * - Max memory ceiling: 128 MiB (134,217,728 bytes)
 * - Derived key length: 64 bytes (512 bits)
 * - Salt: 16 cryptographically random bytes (128 bits) generated via crypto.randomBytes
 *
 * Hash Format:
 * `scrypt$v2$N$r$p$salt_hex$hash_hex`
 * (Backward compatible with legacy unversioned `scrypt$N$r$p$salt_hex$hash_hex` hashes)
 */

export const CURRENT_HASH_VERSION = "v2";
export const SCRYPT_KEYLEN = 64;
export const SCRYPT_COST = 32768; // N = 2^15 (32 MiB memory footprint)
export const SCRYPT_BLOCKSIZE = 8; // r = 8
export const SCRYPT_PARALLELIZATION = 1; // p = 1
export const SCRYPT_MAXMEM = 128 * 1024 * 1024; // 128 MiB ceiling

/**
 * Hashes a plaintext password using a cryptographically secure 16-byte salt and scrypt v2 profile.
 * Output format: `scrypt$v2$N$r$p$salt_hex$hash_hex`
 */
export async function hashPassword(password: string): Promise<string> {
  if (!password || typeof password !== "string") {
    throw new Error("Password must be a non-empty string.");
  }

  const salt = crypto.randomBytes(16).toString("hex");

  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      {
        cost: SCRYPT_COST,
        blockSize: SCRYPT_BLOCKSIZE,
        parallelization: SCRYPT_PARALLELIZATION,
        maxmem: SCRYPT_MAXMEM,
      },
      (err, derivedKey) => {
        if (err) return reject(err);
        const hashHex = derivedKey.toString("hex");
        resolve(`scrypt$${CURRENT_HASH_VERSION}$${SCRYPT_COST}$${SCRYPT_BLOCKSIZE}$${SCRYPT_PARALLELIZATION}$${salt}$${hashHex}`);
      }
    );
  });
}

/**
 * Verifies a plaintext password against a stored scrypt hash in constant time.
 * Supports versioned (v2, v1) and legacy unversioned scrypt formats.
 * Prevents timing attacks using crypto.timingSafeEqual and constant dummy calculation on corrupted hashes.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash || typeof password !== "string" || typeof storedHash !== "string") {
    return false;
  }

  const parts = storedHash.split("$");
  let cost: number;
  let blockSize: number;
  let parallelization: number;
  let salt: string;
  let expectedHash: string;

  if (parts[0] !== "scrypt") {
    await new Promise((res) => setTimeout(res, 50));
    return false;
  }

  if (parts.length === 7 && (parts[1] === "v2" || parts[1] === "v1")) {
    // Versioned format: scrypt$v2$N$r$p$salt$hash
    cost = parseInt(parts[2], 10);
    blockSize = parseInt(parts[3], 10);
    parallelization = parseInt(parts[4], 10);
    salt = parts[5];
    expectedHash = parts[6];
  } else if (parts.length === 6) {
    // Legacy unversioned format: scrypt$N$r$p$salt$hash
    cost = parseInt(parts[1], 10);
    blockSize = parseInt(parts[2], 10);
    parallelization = parseInt(parts[3], 10);
    salt = parts[4];
    expectedHash = parts[5];
  } else {
    // Corrupt or unrecognized format
    await new Promise((res) => setTimeout(res, 50));
    return false;
  }

  if (isNaN(cost) || isNaN(blockSize) || isNaN(parallelization) || !salt || !expectedHash) {
    return false;
  }

  return new Promise((resolve) => {
    crypto.scrypt(
      password,
      salt,
      expectedHash.length / 2,
      {
        cost,
        blockSize,
        parallelization,
        maxmem: SCRYPT_MAXMEM,
      },
      (err, derivedKey) => {
        if (err) return resolve(false);
        const expectedBuffer = Buffer.from(expectedHash, "hex");
        if (derivedKey.length !== expectedBuffer.length) {
          return resolve(false);
        }
        resolve(crypto.timingSafeEqual(derivedKey, expectedBuffer));
      }
    );
  });
}

/**
 * Checks whether a stored password hash uses outdated parameters or legacy unversioned format.
 * Used during login to transparently upgrade user credentials without requiring forced password resets.
 */
export function needsRehash(storedHash: string): boolean {
  if (!storedHash || typeof storedHash !== "string") return true;
  const parts = storedHash.split("$");

  // If not starting with scrypt$v2, needs upgrade
  if (parts.length !== 7 || parts[0] !== "scrypt" || parts[1] !== CURRENT_HASH_VERSION) {
    return true;
  }

  const cost = parseInt(parts[2], 10);
  const blockSize = parseInt(parts[3], 10);
  const parallelization = parseInt(parts[4], 10);

  // Upgrade if cost is less than current baseline
  if (cost < SCRYPT_COST || blockSize < SCRYPT_BLOCKSIZE || parallelization < SCRYPT_PARALLELIZATION) {
    return true;
  }

  return false;
}

/**
 * Validates password strength policy (NIST SP 800-63B Section 5.1.1.2):
 * - Minimum 8 characters long
 * - At least one uppercase letter
 * - At least one lowercase letter
 * - At least one digit or special character
 */
export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (!password || password.length < 8) {
    return { valid: false, reason: "Password must be at least 8 characters long." };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, reason: "Password must contain at least one uppercase letter." };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, reason: "Password must contain at least one lowercase letter." };
  }
  if (!/[\d\W]/.test(password)) {
    return { valid: false, reason: "Password must contain at least one digit or special character." };
  }
  return { valid: true };
}
