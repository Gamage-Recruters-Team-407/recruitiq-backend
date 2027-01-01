// DEV-08 | cv-management | private encrypted file storage
// CV files hold personal data, so they are:
//  - saved OUTSIDE the public /uploads folder (private_uploads/cv/<userId>/)
//  - encrypted with AES-256-GCM before they touch the disk
// Swap this file for S3 later without changing the service.
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const CV_STORAGE_ROOT = path.resolve(process.cwd(), "private_uploads", "cv");

let warned = false;

function getKey(): Buffer {
  const raw = process.env.CV_ENCRYPTION_KEY?.trim();
  if (raw) {
    const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
    if (key.length !== 32) throw new Error("CV_ENCRYPTION_KEY must be 32 bytes (64 hex characters)");
    return key;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("CV_ENCRYPTION_KEY is required in production");
  }
  if (!warned) {
    console.warn("[DEV-08] CV_ENCRYPTION_KEY is not set. Using a development-only key.");
    warned = true;
  }
  return crypto.createHash("sha256").update("recruitiq-dev-cv-key").digest();
}

export interface StoredFile {
  key: string; // relative path inside CV_STORAGE_ROOT
  iv: string;
  authTag: string;
}

function resolveKey(key: string): string {
  const full = path.resolve(CV_STORAGE_ROOT, key);
  // Never allow a key to point outside the storage folder
  if (!full.startsWith(CV_STORAGE_ROOT + path.sep)) throw new Error("Invalid storage key");
  return full;
}

export async function saveEncrypted(userId: string, ext: "pdf" | "docx", data: Buffer): Promise<StoredFile> {
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, "") || "unknown";
  const key = path.join(safeUser, `${crypto.randomUUID()}.${ext}.enc`);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  const full = resolveKey(key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, encrypted, { mode: 0o600 });
  return { key, iv: iv.toString("base64"), authTag: cipher.getAuthTag().toString("base64") };
}

export async function readDecrypted(file: StoredFile): Promise<Buffer> {
  const encrypted = await fs.readFile(resolveKey(file.key));
  const decipher = crypto.createDecipheriv("aes-256-gcm", getKey(), Buffer.from(file.iv, "base64"));
  decipher.setAuthTag(Buffer.from(file.authTag, "base64"));
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

export async function removeStored(key: string): Promise<void> {
  await fs.rm(resolveKey(key), { force: true });
}


/**
 * Copies an encrypted file to a new private key (for CV snapshots).
 * The bytes stay encrypted, so the same iv/authTag still open it.
 */
export async function copyStored(fromKey: string, userId: string): Promise<string> {
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, "") || "unknown";
  const ext = path.basename(fromKey).split(".").slice(1).join("."); // e.g. "pdf.enc"
  const key = path.join("snapshots", safeUser, `${crypto.randomUUID()}.${ext || "enc"}`);
  const full = resolveKey(key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.copyFile(resolveKey(fromKey), full);
  await fs.chmod(full, 0o600).catch(() => undefined);
  return key;
}