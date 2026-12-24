// benchcn.dev · i2c-scan
// What an I2C address scan means: which of the parts you wired answered, which did not, which
// answered at another address they can be strapped to, and what answered that nobody expected.
// Also reads the text printed by i2cdetect and by the Arduino i2c_scanner sketch.

/** Addresses are 7-bit, as `Wire.beginTransmission` and `i2cdetect` use them. */
export type I2cScan = {
  /** Addresses that acknowledged. */
  found: readonly number[];
  /** Addresses a kernel driver holds, which `i2cdetect` prints as UU. */
  inUse?: readonly number[];
  /** Addresses where the bus failed with something other than a missing acknowledge. */
  errors?: readonly number[];
  /** Addresses the scan tried. Defaults to 0x08 to 0x77, every address that is not reserved. */
  probed?: readonly number[];
};

/** A part you wired to the bus. */
export type I2cDevice = {
  name: string;
  /** The address your code talks to. */
  address: number;
  /** Other addresses the part can be strapped to. */
  alternates?: readonly number[];
};

export type I2cStatus =
  | "found"
  | "in-use"
  | "moved"
  | "missing"
  | "unexpected"
  | "conflict"
  | "error"
  | "unscanned";

export type I2cRow = {
  address: number;
  /** Names of the expected parts at this address. More than one is a conflict. */
  names: string[];
  status: I2cStatus;
  /** Where a moved part answered instead. */
  movedTo?: number;
};

export type I2cReport = {
  /** One row per address that matters, lowest first. */
  rows: I2cRow[];
  probed: ReadonlySet<number>;
  /** Addresses that answered or that a driver holds. */
  answered: number;
  missing: number;
  /**
   * Every address answered. An acknowledge is SDA held low, so this is what a scan reads from a
   * bus whose SDA never goes high, not 112 devices.
   */
  stuckLow: boolean;
};

export const I2C_ADDRESSES = 0x80;

const isAddress = (n: number): boolean => Number.isInteger(n) && n >= 0 && n < I2C_ADDRESSES;

/** What an address is set aside for. NXP UM10204 rev. 7.0, section 3.1.12, table 4. */
export function reservedI2cPurpose(address: number): string | null {
  if (address === 0x00) return "General call";
  if (address === 0x01) return "CBUS address";
  if (address === 0x02) return "Different bus format";
  if (address === 0x03) return "Future purposes";
  if (address >= 0x04 && address <= 0x07) return "Hs-mode controller code";
  if (address >= 0x78 && address <= 0x7b) return "10-bit addressing";
  if (address >= 0x7c && address <= 0x7f) return "Device ID";
  return null;
}

const DEFAULT_PROBED = Array.from({ length: I2C_ADDRESSES }, (_, address) => address).filter(
  (address) => reservedI2cPurpose(address) === null,
);

/** A narrow scan can have every address answer honestly, ex. an EEPROM that takes up eight. */
const STUCK_LOW_MIN = 64;

export function formatI2cAddress(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(2, "0")}`;
}

function checkAddress(name: string, address: number): void {
  if (isAddress(address)) return;
  const halved = address >>> 1;
  const hint =
    Number.isInteger(address) && address > 0 && address <= 0xff
      ? ` Drop the read/write bit of an 8-bit address: ${formatI2cAddress(halved)}.`
      : "";
  throw new RangeError(`${name}: ${address} is not a 7-bit I2C address.${hint}`);
}

/**
 * Compares a scan with the parts you expect. Throws on an expected address that is not 7-bit, so a
 * wrong device list fails loudly in development. Addresses in the scan itself that are not 7-bit
 * are dropped.
 */
export function compareI2cScan(
  scan: I2cScan | null | undefined,
  devices: readonly I2cDevice[] = [],
): I2cReport {
  const found = new Set(scan?.found.filter(isAddress));
  const inUse = new Set(scan?.inUse?.filter(isAddress));
  const errors = new Set(scan?.errors?.filter(isAddress));
  const answered = new Set([...found, ...inUse]);
  const probed = new Set(
    scan ? [...(scan.probed ?? DEFAULT_PROBED).filter(isAddress), ...answered, ...errors] : [],
  );

  const stuckLow = probed.size >= STUCK_LOW_MIN && answered.size === probed.size;

  const expected = new Map<number, I2cDevice[]>();
  for (const device of devices) {
    checkAddress(device.name, device.address);
    for (const alternate of device.alternates ?? []) checkAddress(device.name, alternate);
    expected.set(device.address, [...(expected.get(device.address) ?? []), device]);
  }

  // An answer explains one moved part at most, and never one that another part is expected to give.
  const claimed = new Set<number>();
  const rows: I2cRow[] = [];
  for (const [address, parts] of expected) {
    const row: I2cRow = { address, names: parts.map((part) => part.name), status: "missing" };
    if (parts.length > 1) row.status = "conflict";
    // On a stuck bus an answer says nothing about the part.
    else if (stuckLow) row.status = "unscanned";
    else if (inUse.has(address)) row.status = "in-use";
    else if (found.has(address)) row.status = "found";
    else if (errors.has(address)) row.status = "error";
    else {
      const movedTo = parts[0].alternates?.find(
        (other) => answered.has(other) && !expected.has(other) && !claimed.has(other),
      );
      if (movedTo !== undefined) {
        claimed.add(movedTo);
        row.status = "moved";
        row.movedTo = movedTo;
      } else if (!probed.has(address)) row.status = "unscanned";
    }
    rows.push(row);
  }

  if (!stuckLow) {
    for (const address of new Set([...answered, ...errors])) {
      if (expected.has(address) || claimed.has(address)) continue;
      let status: I2cStatus = devices.length > 0 ? "unexpected" : "found";
      if (inUse.has(address)) status = "in-use";
      else if (!found.has(address)) status = "error";
      rows.push({ address, names: [], status });
    }
  }

  return {
    rows: rows.sort((a, b) => a.address - b.address),
    probed,
    answered: answered.size,
    missing: rows.filter((row) => row.status === "missing").length,
    stuckLow,
  };
}

/**
 * Reads the newest complete scan out of text printed by `i2cdetect` or by the Arduino
 * `i2c_scanner` sketch. Returns null until there is one, so it can run on a log as it arrives.
 */
export function parseI2cScan(text: string): I2cScan | null {
  return parseI2cdetect(text) ?? parseArduinoScan(text);
}

/** Each cell of an i2cdetect row is three characters wide, after a four character label. */
const LABEL_WIDTH = 4;
const CELL_WIDTH = 3;

function parseI2cdetect(text: string): I2cScan | null {
  let current = new Map<number, string>();
  let complete: Map<number, string> | null = null;
  for (const line of text.split(/\r?\n/)) {
    const label = /^([0-7])0:/.exec(line);
    if (!label) continue;
    const row = Number(label[1]);
    if (row === 0) current = new Map();
    current.set(row, line);
    if (row === 7 && current.size === 8) complete = current;
  }
  if (!complete) return null;

  const found: number[] = [];
  const inUse: number[] = [];
  const probed: number[] = [];
  for (const [row, line] of complete) {
    for (let column = 0; column < 16; column += 1) {
      const start = LABEL_WIDTH + column * CELL_WIDTH;
      const cell = line.slice(start, start + CELL_WIDTH).trim();
      // A blank cell is an address i2cdetect did not try.
      if (cell === "") continue;
      const address = row * 16 + column;
      probed.push(address);
      if (cell === "UU") inUse.push(address);
      else if (cell !== "--") found.push(address);
    }
  }
  return { found, inUse, probed };
}

/** The sketch tries 1 to 126. */
const ARDUINO_PROBED = Array.from({ length: 126 }, (_, i) => i + 1);

function parseArduinoScan(text: string): I2cScan | null {
  const pass = text
    .split(/^\s*Scanning/m)
    .slice(1)
    .filter((part) => /^\s*(done|No I2C devices found)/m.test(part))
    .at(-1);
  if (pass === undefined) return null;
  const addresses = (pattern: RegExp): number[] =>
    Array.from(pass.matchAll(pattern), (match) => Number.parseInt(match[1], 16));
  return {
    found: addresses(/device found at address 0x([0-9a-f]{1,2})/gi),
    errors: addresses(/error at address 0x([0-9a-f]{1,2})/gi),
    probed: ARDUINO_PROBED,
  };
}
