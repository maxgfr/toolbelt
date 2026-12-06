import { expect, test } from "bun:test";
import { open, seal } from "pqbox";
import { utf8 } from "../_shared";
import { dearmor } from "./logic";
import { generateKeyPair, MAX_PUBLIC_KEY_PAYLOAD, openWith, sealTo } from "./public-key";

test("PQBox demo round-trips Unicode and arbitrary binary data through native raw boxes", () => {
  const keys = generateKeyPair();
  const pub = dearmor(keys.publicKey);
  const priv = dearmor(keys.privateKey);
  try {
    for (const bytes of [utf8("Bonjour 👋"), new Uint8Array([0, 255, 128, 1]), new Uint8Array()]) {
      const box = sealTo(keys.publicKey, bytes);
      expect(box.subarray(0, 3)).toEqual(utf8("PQB"));
      expect(openWith(keys.privateKey, box)).toEqual(bytes);
      expect(open(priv, box)).toEqual(bytes);
      expect(openWith(keys.privateKey, seal(pub, bytes))).toEqual(bytes);
    }
  } finally {
    priv.fill(0);
  }
});

test("incorrect keys, malformed input and oversized payloads are rejected", () => {
  const keys = generateKeyPair();
  const other = generateKeyPair();
  const box = sealTo(keys.publicKey, utf8("test"));
  expect(() => openWith(other.privateKey, box)).toThrow();
  expect(() => sealTo("invalid", utf8("test"))).toThrow();
  expect(() => openWith(keys.privateKey, new Uint8Array([0]))).toThrow();
  expect(() => sealTo(keys.publicKey, new Uint8Array(MAX_PUBLIC_KEY_PAYLOAD + 1))).toThrow();
});
