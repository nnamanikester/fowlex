// The marketing site's one palette (9.7): every 3D asset is coloured by UV-mapping its faces onto a
// swatch of this atlas, so the whole world shares one material and one texture. Built from Fowlex's
// brand (brand/README.md, the app's tokens in globals.css) and the colours of a Nigerian poultry farm.
// Locked: changing or reordering a swatch moves every asset's colours, so add new ones at the end.

export type Swatch = { name: string; hex: string; use: string };

export const PALETTE: Swatch[] = [
  // Brand
  { name: "charcoal", hex: "#0e212a", use: "Fowlex charcoal: night sky, deep shadow, the pickup's tyres" },
  { name: "charcoal-mid", hex: "#16303c", use: "night ground, mesh in shadow" },
  { name: "comb-red", hex: "#ba2234", use: "Fowlex comb red: tube feeders, bell drinkers, combs and wattles" },
  { name: "cream", hex: "#fbf6ee", use: "Fowlex cream: broilers' highlights, paper, the office walls" },
  { name: "brand-teal", hex: "#3a7a92", use: "Fowlex accent: the pickup, the office door, phone screens" },
  { name: "teal-light", hex: "#c3d7df", use: "dawn haze, water in drinkers" },
  // Red earth (laterite)
  { name: "laterite-deep", hex: "#8e3b1f", use: "wet earth, shadowed ground, ruts" },
  { name: "laterite", hex: "#b5532b", use: "the ground: compound and roads" },
  { name: "laterite-light", hex: "#d27a4a", use: "sunlit ground, dust" },
  { name: "dust", hex: "#e3a877", use: "dry paths, dust on walls" },
  // Litter and feed
  { name: "litter", hex: "#c8ae84", use: "deep litter in use" },
  { name: "shavings", hex: "#e8d9b5", use: "fresh wood shavings, egg trays' pulp" },
  { name: "feed", hex: "#c99a4b", use: "feed in pans, grain" },
  // Savanna
  { name: "leaf-dark", hex: "#3f5a2a", use: "tree crowns in shadow" },
  { name: "leaf", hex: "#6b8a3a", use: "tree crowns, shrubs" },
  { name: "dry-grass", hex: "#b89b4e", use: "dry-season grass, thatch" },
  { name: "bark", hex: "#5a3e2b", use: "tree trunks, timber in shadow" },
  // Buildings
  { name: "zinc", hex: "#b9c1c4", use: "zinc roofs in light" },
  { name: "zinc-shade", hex: "#8c979b", use: "zinc roofs in shade, steel posts" },
  { name: "zinc-rust", hex: "#9a5a3a", use: "rust streaks on old zinc" },
  { name: "block", hex: "#a8a39a", use: "hollow-block walls" },
  { name: "block-light", hex: "#cfcac0", use: "rendered blocks, concrete floor" },
  { name: "timber", hex: "#8a6241", use: "posts, rafters, doors" },
  { name: "mesh", hex: "#4a5458", use: "wire mesh, gates" },
  { name: "tarpaulin", hex: "#2f6fa8", use: "blue tarpaulin curtains" },
  // Birds, eggs and bags
  { name: "broiler", hex: "#f2eee6", use: "white broilers" },
  { name: "layer-brown", hex: "#9c5a2e", use: "brown layers" },
  { name: "beak", hex: "#e0b040", use: "beaks, legs, chicks' down" },
  { name: "egg", hex: "#c99a6b", use: "brown eggs" },
  { name: "bag-green", hex: "#2e7d4f", use: "the stripe on woven feed bags, plastic egg crates" },
  // Light
  { name: "sky-noon", hex: "#9cc7de", use: "noon sky" },
  { name: "lamp", hex: "#ffd27a", use: "lamps at night, golden-hour highlights" },
];

/** Swatches across and down the atlas: 8 × 4 cells, each 128 × 256 pixels in a 1024² texture. */
export const ATLAS = { size: 1024, columns: 8, rows: 4 };

export function swatch(name: string): Swatch & { index: number } {
  const index = PALETTE.findIndex((s) => s.name === name);
  if (index < 0) throw new Error(`no swatch named ${name}`);
  return { ...PALETTE[index], index };
}

/**
 * The UV coordinates of a swatch's centre (glTF convention: v grows downwards from the top). Mapping
 * every vertex of a face there paints the face that colour, and stays inside the cell when the
 * texture is downsized or mipmapped.
 */
export function uvOf(name: string): [number, number] {
  const { index } = swatch(name);
  const column = index % ATLAS.columns;
  const row = Math.floor(index / ATLAS.columns);
  return [(column + 0.5) / ATLAS.columns, (row + 0.5) / ATLAS.rows];
}

export function rgbOf(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The atlas as RGB pixels, row by row from the top; cells with no swatch are magenta, to stand out. */
export function atlasPixels(palette: Swatch[] = PALETTE): Uint8Array {
  const { size, columns, rows } = ATLAS;
  const cellW = size / columns;
  const cellH = size / rows;
  const pixels = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = Math.floor(y / cellH) * columns + Math.floor(x / cellW);
      const [r, g, b] = rgbOf(palette[index]?.hex ?? "#ff00ff");
      pixels.set([r, g, b], (y * size + x) * 3);
    }
  }
  return pixels;
}
