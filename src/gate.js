// A simple door for the web version: asks once per device, then remembers.
// It keeps passers-by out. It is not real protection, because the page's code is public.
const SALT = 'b3c582b4ddfc01d5285ebe05f5214eb0', ROUNDS = 600000;
const PRINT = '85e6d7b89c8fd3f9a104a8a635458b3413f715ddfb5d8f5ea8b7b9f4cd73fb32'; // salted fingerprint of the password, never the password itself
const KEY = 'tofu.pass';
const bytes = (hex) => Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16));

export async function fingerprint(word, salt = SALT, rounds = ROUNDS) {
  const clean = word.normalize('NFKC').replace(/\s/g, ''); // full-width digits and stray spaces are fine
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(clean), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations: rounds }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function opened() { try { return localStorage.getItem(KEY) === PRINT; } catch { return false; } }
export async function tryOpen(word) {
  if (await fingerprint(word) !== PRINT) return false;
  try { localStorage.setItem(KEY, PRINT); } catch { /* private window: asks again next time */ }
  return true;
}
