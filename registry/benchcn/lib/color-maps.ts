// benchcn.dev · color-maps
// Colour maps for the spectrogram and the thermal grid, and the lookup table a level is painted
// through.
//
// Inferno and viridis are by Nathaniel J. Smith, Stefan van der Walt and Eric Firing, released
// under CC0. The stops below are every fifth entry (0, 5, 10 up to 255) of `_inferno_data` and
// `_viridis_data` in matplotlib 3.10.0, rounded to 8 bits:
// https://github.com/matplotlib/matplotlib/blob/v3.10.0/lib/matplotlib/_cm_listed.py
// The tables there match the authors' own, which carry the CC0 notice:
// https://github.com/BIDS/colormap/blob/master/colormaps.py
// A straight line between two stops lands within 1/255 of every entry that was left out.
export type ColorMapName = "inferno" | "viridis";

/** A named map, or your own stops as `#rrggbb`, evenly spaced from the lowest level to the highest. */
export type ColorMap = ColorMapName | readonly string[];

const stops = (...lines: string[]): string[] => lines.join(" ").split(" ");

export const COLOR_MAPS: Record<ColorMapName, readonly string[]> = {
  inferno: stops(
    "#000004 #02020c #050417 #0a0722 #10092d #160b39 #1e0c45 #260c51 #2f0a5b #380962 #400a67",
    "#490b6a #510e6c #59106e #61136e #69166e #71196e #781c6d #801f6c #88226a #902568 #982766",
    "#a02a63 #a82e5f #b0315b #b73557 #bf3952 #c63d4d #cc4248 #d34743 #d94d3d #df5337 #e45a31",
    "#e9612b #ed6925 #f1711f #f47918 #f78212 #f98b0b #fa9407 #fb9d07 #fca60c #fcb014 #fbba1f",
    "#fac42a #f8cd37 #f6d746 #f4e156 #f2ea69 #f2f27d #f5f992 #fcffa4",
  ),
  viridis: stops(
    "#440154 #46085c #471063 #481769 #481d6f #482475 #472a7a #46307e #453781 #433d84 #414287",
    "#3f4889 #3d4e8a #3a538b #38598c #355e8d #33638d #31688e #2e6d8e #2c718e #2a768e #297b8e",
    "#27808e #25848e #23898e #218e8d #20928c #1f978b #1e9c89 #1fa188 #21a585 #24aa83 #28ae80",
    "#2eb37c #35b779 #3dbc74 #46c06f #50c46a #5ac864 #65cb5e #70cf57 #7cd250 #89d548 #95d840",
    "#a2da37 #b0dd2f #bddf26 #cae11f #d8e219 #e5e419 #f1e51d #fde725",
  ),
};

export const COLOR_LUT_SIZE = 256;

const FALLBACK: ColorMapName = "inferno";
const HEX = /^#[0-9a-f]{6}$/i;

/** The stops of a map. A list with fewer than two usable colours falls back to inferno. */
export function colorMapStops(map: ColorMap): readonly string[] {
  if (typeof map === "string") return COLOR_MAPS[map] ?? COLOR_MAPS[FALLBACK];
  return map.length >= 2 && map.every((stop) => HEX.test(stop)) ? map : COLOR_MAPS[FALLBACK];
}

/**
 * 256 opaque RGBA entries, drawn in a straight line from each stop to the next, which is also how
 * a CSS `linear-gradient` of the same stops is drawn.
 */
export function createColorLut(map: ColorMap): Uint8ClampedArray {
  const colors = colorMapStops(map).map((stop) => [
    Number.parseInt(stop.slice(1, 3), 16),
    Number.parseInt(stop.slice(3, 5), 16),
    Number.parseInt(stop.slice(5, 7), 16),
  ]);
  const lut = new Uint8ClampedArray(COLOR_LUT_SIZE * 4);
  for (let i = 0; i < COLOR_LUT_SIZE; i += 1) {
    const at = (i / (COLOR_LUT_SIZE - 1)) * (colors.length - 1);
    const low = Math.min(colors.length - 2, Math.floor(at));
    for (let channel = 0; channel < 3; channel += 1) {
      const from = colors[low][channel];
      lut[i * 4 + channel] = from + (colors[low + 1][channel] - from) * (at - low);
    }
    lut[i * 4 + 3] = 255;
  }
  return lut;
}

/** Where a level falls in the table: 0 at `floor` and below, 255 at `floor + range` and above. */
export function colorIndex(level: number, floor: number, range: number): number {
  const index = Math.round(((level - floor) / range) * (COLOR_LUT_SIZE - 1));
  return Math.min(COLOR_LUT_SIZE - 1, Math.max(0, index));
}
