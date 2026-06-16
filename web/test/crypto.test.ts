import { beforeAll, describe, it, expect } from "vitest";
import { encryptSecret, decryptSecret, maskSecret } from "@/lib/settings/crypto";

beforeAll(() => {
  // 64 hex-символа = 32 байта для AES-256-GCM
  process.env.SETTINGS_ENCRYPTION_KEY = "a".repeat(64);
});

describe("crypto", () => {
  it("encrypt→decrypt round-trip", () => {
    const plaintext = "секретный ключ api";
    const encrypted = encryptSecret(plaintext);
    expect(decryptSecret(encrypted)).toBe(plaintext);
  });

  it("зашифрованный формат: iv:authTag:ciphertext (3 сегмента)", () => {
    const encrypted = encryptSecret("test");
    const parts = encrypted.split(":");
    expect(parts).toHaveLength(3);
  });

  it("все три сегмента — непустые hex-строки", () => {
    const encrypted = encryptSecret("данные");
    const [iv, tag, ciphertext] = encrypted.split(":");
    expect(iv.length).toBeGreaterThan(0);
    expect(tag.length).toBeGreaterThan(0);
    expect(ciphertext.length).toBeGreaterThan(0);
    // Только hex-символы
    expect(iv).toMatch(/^[0-9a-f]+$/i);
    expect(tag).toMatch(/^[0-9a-f]+$/i);
    expect(ciphertext).toMatch(/^[0-9a-f]+$/i);
  });

  it("недетерминированность — два шифрования дают разный результат", () => {
    const a = encryptSecret("same");
    const b = encryptSecret("same");
    expect(a).not.toBe(b);
  });

  it("decrypt с некорректным форматом бросает ошибку", () => {
    expect(() => decryptSecret("invalid:format")).toThrow();
  });

  it("maskSecret показывает первые 3 и последние 4 символа", () => {
    const masked = maskSecret("abcdefgh1234");
    expect(masked.startsWith("abc")).toBe(true);
    expect(masked.endsWith("1234")).toBe(true);
    expect(masked).toContain("••••");
  });

  it("maskSecret для коротких строк (<8) возвращает полную маску", () => {
    const masked = maskSecret("abc");
    expect(masked).toBe("••••");
  });

  it("round-trip для unicode строки", () => {
    const plain = "ключ-API-12345!@#$";
    expect(decryptSecret(encryptSecret(plain))).toBe(plain);
  });
});
