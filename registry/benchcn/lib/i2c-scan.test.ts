// benchcn.dev · i2c-scan
import { describe, expect, it } from "vitest";

import {
  compareI2cScan,
  formatI2cAddress,
  parseI2cScan,
  reservedI2cPurpose,
} from "@/registry/benchcn/lib/i2c-scan";

const BME280 = { name: "BME280", address: 0x76, alternates: [0x77] };
const OLED = { name: "SSD1306", address: 0x3c, alternates: [0x3d] };

const statuses = (report: ReturnType<typeof compareI2cScan>) =>
  report.rows.map((row) => [row.address, row.status]);

describe("compareI2cScan", () => {
  it("tells found, missing and unexpected apart, lowest address first", () => {
    const report = compareI2cScan({ found: [0x57, 0x3c] }, [BME280, OLED]);

    expect(statuses(report)).toEqual([
      [0x3c, "found"],
      [0x57, "unexpected"],
      [0x76, "missing"],
    ]);
  });

  it("follows a part to another address it can be strapped to", () => {
    const report = compareI2cScan({ found: [0x77] }, [BME280]);

    expect(report.rows).toEqual([
      { address: 0x76, names: ["BME280"], status: "moved", movedTo: 0x77 },
    ]);
  });

  it("does not count a moved part as missing", () => {
    const report = compareI2cScan({ found: [0x77] }, [BME280]);

    expect(report.missing).toBe(0);
  });

  it("does not give an answer to a moved part when another part is expected there", () => {
    const other = { name: "BMP180", address: 0x77 };

    const report = compareI2cScan({ found: [0x77] }, [BME280, other]);

    expect(statuses(report)).toEqual([
      [0x76, "missing"],
      [0x77, "found"],
    ]);
  });

  it("lets one answer explain one moved part only", () => {
    const second = { name: "Second", address: 0x75, alternates: [0x77] };

    const report = compareI2cScan({ found: [0x77] }, [BME280, second]);

    expect(statuses(report)).toEqual([
      [0x75, "missing"],
      [0x76, "moved"],
    ]);
  });

  it("calls two expected parts on one address a conflict, even before a scan", () => {
    const report = compareI2cScan(null, [
      { name: "A", address: 0x68 },
      { name: "B", address: 0x68 },
    ]);

    expect(report.rows).toEqual([{ address: 0x68, names: ["A", "B"], status: "conflict" }]);
  });

  it("does not call a part missing when its address was never tried", () => {
    const report = compareI2cScan({ found: [], probed: [0x50, 0x51] }, [BME280]);

    expect(statuses(report)).toEqual([[0x76, "unscanned"]]);
  });

  it("leaves parts unscanned until there is a scan", () => {
    const report = compareI2cScan(null, [BME280]);

    expect(statuses(report)).toEqual([[0x76, "unscanned"]]);
  });

  it("calls every answer found when no parts are listed", () => {
    const report = compareI2cScan({ found: [0x3c] });

    expect(statuses(report)).toEqual([[0x3c, "found"]]);
  });

  it("counts an address a driver holds as answered", () => {
    const report = compareI2cScan({ found: [], inUse: [0x3c] }, [OLED]);

    expect([statuses(report), report.answered]).toEqual([[[0x3c, "in-use"]], 1]);
  });

  it("reads a scan where every address answered as a stuck bus", () => {
    const everything = Array.from({ length: 0x70 }, (_, i) => i + 0x08);

    const report = compareI2cScan({ found: everything });

    expect([report.stuckLow, report.rows]).toEqual([true, []]);
  });

  it("does not call a part found on a stuck bus", () => {
    const everything = Array.from({ length: 0x70 }, (_, i) => i + 0x08);

    const report = compareI2cScan({ found: everything }, [BME280]);

    expect(statuses(report)).toEqual([[0x76, "unscanned"]]);
  });

  it("does not call a narrow scan stuck when all of it answered", () => {
    const eeprom = [0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57];

    const report = compareI2cScan({ found: eeprom, probed: eeprom });

    expect(report.stuckLow).toBe(false);
  });

  it("drops scanned addresses that are not 7-bit", () => {
    const report = compareI2cScan({ found: [0x3c, 0x1ff, -1, 1.5] });

    expect(statuses(report)).toEqual([[0x3c, "found"]]);
  });

  it("throws on an 8-bit expected address and names the 7-bit one", () => {
    const compare = () => compareI2cScan(null, [{ name: "BME280", address: 0xec }]);

    expect(compare).toThrow("0x76");
  });
});

describe("reservedI2cPurpose", () => {
  it("reserves the first and last eight addresses only", () => {
    const reserved = Array.from({ length: 0x80 }, (_, i) => i).filter(reservedI2cPurpose);

    expect(reserved).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 120, 121, 122, 123, 124, 125, 126, 127]);
  });
});

describe("formatI2cAddress", () => {
  it("pads to two digits", () => {
    expect(formatI2cAddress(8)).toBe("0x08");
  });
});

const I2CDETECT = `     0  1  2  3  4  5  6  7  8  9  a  b  c  d  e  f
00:          -- -- -- -- -- -- -- -- -- -- -- -- --${" "}
10: -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- --${" "}
20: -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- --${" "}
30: -- -- -- -- -- -- -- -- -- -- -- -- 3c -- -- --${" "}
40: -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- --${" "}
50: -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- --${" "}
60: -- -- -- -- -- -- -- -- UU -- -- -- -- -- -- --${" "}
70: -- -- -- -- -- -- 76 --                        ${" "}
`;

describe("parseI2cScan with i2cdetect", () => {
  it("reads found and in-use addresses", () => {
    const scan = parseI2cScan(I2CDETECT);

    expect([scan?.found, scan?.inUse]).toEqual([[0x3c, 0x76], [0x68]]);
  });

  it("takes blank cells as addresses that were not tried", () => {
    const probed = parseI2cScan(I2CDETECT)?.probed ?? [];

    expect([probed[0], probed.at(-1), probed.length]).toEqual([0x03, 0x77, 0x75]);
  });

  it("reads the newest table when there are several", () => {
    const scan = parseI2cScan(I2CDETECT + I2CDETECT.replace("3c", "--"));

    expect(scan?.found).toEqual([0x76]);
  });

  it("keeps the last complete table while the next one prints", () => {
    const half = I2CDETECT.replace("3c", "--").split("\n").slice(0, 5).join("\n");

    const scan = parseI2cScan(I2CDETECT + half);

    expect(scan?.found).toEqual([0x3c, 0x76]);
  });
});

const ARDUINO = `
I2C Scanner
Scanning...
I2C device found at address 0x3C  !
Unknown error at address 0x05
I2C device found at address 0x76  !
done
`;

describe("parseI2cScan with the Arduino sketch", () => {
  it("reads found addresses and errors", () => {
    const scan = parseI2cScan(ARDUINO);

    expect([scan?.found, scan?.errors]).toEqual([[0x3c, 0x76], [0x05]]);
  });

  it("reads carriage returns as a serial port sends them", () => {
    const scan = parseI2cScan(ARDUINO.replaceAll("\n", "\r\n"));

    expect(scan?.found).toEqual([0x3c, 0x76]);
  });

  it("keeps the last complete pass while the next one prints", () => {
    const scan = parseI2cScan(`${ARDUINO}Scanning...\nI2C device found at address 0x20  !\n`);

    expect(scan?.found).toEqual([0x3c, 0x76]);
  });

  it("reads an empty bus as a scan that found nothing", () => {
    const scan = parseI2cScan("Scanning...\nNo I2C devices found\n");

    expect(scan?.found).toEqual([]);
  });

  it("returns null for text that holds no scan", () => {
    expect(parseI2cScan("boot ok\nwifi connected")).toBeNull();
  });
});
