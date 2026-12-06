/** Raw PQBox objects, interoperable with the PQBox CLI. */
import { kemKeygen, open, seal } from "pqbox";
import { fail } from "../_shared";
import { armor, dearmor } from "./logic";

export const MAX_PUBLIC_KEY_PAYLOAD = 16 * 1024 * 1024;
const OPTIONS = { allowSuites: ["pqbox-max" as const] };

function limited(bytes: Uint8Array, max: number): void {
  if (bytes.length > max)
    fail(
      "Input is too large (16 MiB limit).",
      "Entrée trop volumineuse (limite de 16 Mio).",
      "Eingabe zu groß (16 MiB Limit).",
    );
}

export function generateKeyPair(): { publicKey: string; privateKey: string } {
  const pair = kemKeygen("pqbox-max");
  try {
    return { publicKey: armor(pair.publicKey), privateKey: armor(pair.secretKey) };
  } finally {
    pair.secretKey.fill(0);
  }
}

function keyBytes(text: string): Uint8Array {
  if (text.length > 32_768)
    fail("Invalid PQBox key.", "Clé PQBox invalide.", "Ungültiger PQBox-Schlüssel.");
  return dearmor(text);
}

export function sealTo(publicKey: string, plaintext: Uint8Array): Uint8Array {
  limited(plaintext, MAX_PUBLIC_KEY_PAYLOAD);
  try {
    return seal(keyBytes(publicKey), plaintext, OPTIONS);
  } catch {
    return fail(
      "Invalid pqbox-max public key.",
      "Clé publique pqbox-max invalide.",
      "Ungültiger öffentlicher pqbox-max-Schlüssel.",
    );
  }
}

export function openWith(privateKey: string, ciphertext: Uint8Array): Uint8Array {
  limited(ciphertext, MAX_PUBLIC_KEY_PAYLOAD + 4096);
  let key: Uint8Array | undefined;
  try {
    key = keyBytes(privateKey);
    const plaintext = open(key, ciphertext, OPTIONS);
    if (plaintext.length > MAX_PUBLIC_KEY_PAYLOAD) {
      plaintext.fill(0);
      limited(plaintext, MAX_PUBLIC_KEY_PAYLOAD);
    }
    return plaintext;
  } catch {
    return fail(
      "Wrong private key, or invalid or modified PQBox data.",
      "Mauvaise clé privée, ou données PQBox invalides ou modifiées.",
      "Falscher privater Schlüssel oder ungültige oder veränderte PQBox-Daten.",
    );
  } finally {
    key?.fill(0);
  }
}
