/**
 * Counts in words, browser-safe: "1 farm", "3 farms", "1 person", "6 people". The plural is the
 * word with an s unless given.
 */
export const counted = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-NG")} ${n === 1 ? one : many}`;
