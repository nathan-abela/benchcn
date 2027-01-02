export const CATEGORY_LABEL: Record<string, string> = {
  signals: "Signals",
  readouts: "Readouts",
  displays: "Displays",
  controls: "Controls",
  board: "Boards and docs",
  comms: "Comms",
  blocks: "Blocks",
};

/** Most reached-for first. Also the order of the docs sidebar and the catalog page. */
export const CATEGORY_ORDER = [
  "readouts",
  "controls",
  "displays",
  "signals",
  "comms",
  "board",
  "blocks",
];
