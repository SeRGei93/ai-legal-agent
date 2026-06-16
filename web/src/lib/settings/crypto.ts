import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

function getKey(): Buffer {
  const hex = process.env.SETTINGS_ENCRYPTION_KEY;
  if (!hex) {
    throw new Error("SETTINGS_ENCRYPTION_KEY не задан");
  }
  const buf = Buffer.from(hex, "hex");
  if (buf.length !== 32) {
    throw new Error(
      `SETTINGS_ENCRYPTION_KEY должен быть 32 байта (64 hex-символа), получено ${buf.length} байт`,
    );
  }
  return buf;
}

/**
 * Шифрует строку AES-256-GCM.
 * Формат результата: `iv:authTag:ciphertext` (всё hex).
 */
export function encryptSecret(plain: string): string {
  const key = getKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

/**
 * Расшифровывает строку формата `iv:authTag:ciphertext`.
 */
export function decryptSecret(payload: string): string {
  const key = getKey();
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Неверный формат зашифрованной строки (ожидается iv:authTag:ciphertext)");
  }
  const [ivHex, authTagHex, ciphertextHex] = parts;
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const ciphertext = Buffer.from(ciphertextHex, "hex");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

/**
 * Маскирует секрет: первые 3 и последние 4 символа, остальное — `••••`.
 * Если длина < 8 — полная маскировка.
 */
export function maskSecret(plain: string): string {
  if (plain.length < 8) return "••••";
  const prefix = plain.slice(0, 3);
  const suffix = plain.slice(-4);
  return `${prefix}••••${suffix}`;
}
