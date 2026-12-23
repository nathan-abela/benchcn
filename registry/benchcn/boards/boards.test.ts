// benchcn.dev · boards
import { describe, expect, it } from "vitest";

import {
  arduinoUnoR3,
  boards,
  esp32DevkitcV4,
  raspberryPi40Pin,
  raspberryPiPico,
} from "@/registry/benchcn/boards";
import type { BoardDefinition, PinDefinition } from "@/registry/benchcn/boards/types";

function allPins(board: BoardDefinition): PinDefinition[] {
  return board.headers.flatMap((header) => header.pins);
}

function findPin(board: BoardDefinition, name: string): PinDefinition {
  const pin = allPins(board).find((candidate) => candidate.name === name);
  if (!pin) throw new Error(`${board.id} has no pin named ${name}`);
  return pin;
}

function i2cRoles(board: BoardDefinition): Map<number, { sda: number; scl: number }> {
  const buses = new Map<number, { sda: number; scl: number }>();
  for (const pin of allPins(board)) {
    for (const entry of pin.alt ?? []) {
      if (!("i2c" in entry)) continue;
      const bus = buses.get(entry.i2c.bus) ?? { sda: 0, scl: 0 };
      bus[entry.i2c.role] += 1;
      buses.set(entry.i2c.bus, bus);
    }
  }
  return buses;
}

describe.each(boards.map((board) => [board.id, board] as const))("%s", (_id, board) => {
  it("numbers pins uniquely within each header", () => {
    const headers = board.headers;

    const duplicates = headers.filter(
      (header) => new Set(header.pins.map((pin) => pin.number)).size !== header.pins.length,
    );

    expect(duplicates.map((header) => header.id)).toEqual([]);
  });

  it("has as many pins per header as its geometry", () => {
    const headers = board.headers;

    const mismatched = headers.filter(
      (header) => header.pins.length !== header.rows * header.columns,
    );

    expect(mismatched.map((header) => header.id)).toEqual([]);
  });

  it("pairs every I2C bus role as sda/scl", () => {
    const buses = i2cRoles(board);

    const unpaired = [...buses.entries()].filter(([, roles]) => roles.sda !== roles.scl);

    expect(unpaired).toEqual([]);
  });

  it("states a voltage, or documents the range, on every power pin", () => {
    const powerPins = allPins(board).filter((pin) => pin.kind === "power");

    const unspecified = powerPins.filter((pin) => pin.voltage === undefined && !pin.note);

    expect(unspecified.map((pin) => pin.name)).toEqual([]);
  });
});

describe("raspberry-pi-40pin", () => {
  it("has eight ground pins", () => {
    const pins = allPins(raspberryPi40Pin);

    const grounds = pins.filter((pin) => pin.kind === "ground");

    expect(grounds).toHaveLength(8);
  });

  it("carries I2C1 SDA on GP2 and SCL on GP3", () => {
    const sda = findPin(raspberryPi40Pin, "GP2");
    const scl = findPin(raspberryPi40Pin, "GP3");

    const roles = [sda.alt, scl.alt];

    expect(roles).toEqual([[{ i2c: { bus: 1, role: "sda" } }], [{ i2c: { bus: 1, role: "scl" } }]]);
  });
});

describe("raspberry-pi-pico", () => {
  it("maps GP26-GP28 to ADC channels 0-2", () => {
    const names = ["GP26", "GP27", "GP28"];

    const channels = names.map((name) =>
      findPin(raspberryPiPico, name).alt?.flatMap((entry) =>
        "adc" in entry ? [entry.adc.channel] : [],
      ),
    );

    expect(channels).toEqual([[0], [1], [2]]);
  });
});

describe("esp32-devkitc-v4", () => {
  it("has 38 pins across both headers", () => {
    const headers = esp32DevkitcV4.headers;

    const total = headers.reduce((sum, header) => sum + header.pins.length, 0);

    expect(total).toBe(38);
  });
});

describe("arduino-uno-r3", () => {
  it("has PWM on D3, D5, D6, D9, D10 and D11", () => {
    const pins = allPins(arduinoUnoR3);

    const pwmPins = pins
      .filter((pin) => pin.alt?.some((entry) => "pwm" in entry))
      .map((pin) => pin.name)
      .sort();

    expect(pwmPins).toEqual(["D10", "D11", "D3", "D5", "D6", "D9"]);
  });
});
