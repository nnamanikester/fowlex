// Safe for the browser: an ObjectId made on the phone, for a record added with no signal.

let counter = Math.floor(Math.random() * 0xffffff);
const hex = (n: number, width: number) => n.toString(16).padStart(width, "0");

/**
 * A new ObjectId, as MongoDB makes them: four bytes of the time, five random, a three-byte count.
 * The server takes it as the record's id when it's free (`src/lib/offline/client-id.ts`).
 */
export function newObjectId(now = Date.now()): string {
  const random = new Uint8Array(5);
  if (typeof crypto !== "undefined" && "getRandomValues" in crypto) crypto.getRandomValues(random);
  else for (let i = 0; i < random.length; i++) random[i] = Math.floor(Math.random() * 256);
  counter = (counter + 1) % 0x1000000;
  return hex(Math.floor(now / 1000), 8) + [...random].map((b) => hex(b, 2)).join("") + hex(counter, 6);
}
