import { describe, expect, it } from "vitest";

import { isCanFrame } from "./can";
import {
  createMockDevice,
  createRandom,
  DRIVE_WATCHDOG_MS,
  MIN_EXTRUDE_TEMPERATURE,
  mockAttitude,
  type MockDeviceOptions,
  PRINT_SECONDS,
  PRINT_TEMPERATURES,
  type PrinterState,
  type PrinterTargets,
  printerPhase,
  psuOutput,
  type RobotState,
  stepPrinter,
  stepRobot,
} from "./mock-device";
import { isAck, isHello, isLog, isSample, setCommand, type WireMessage } from "./wire";

function fakeClock(start = 1_700_000_000_000) {
  let t = start;
  const queue: { at: number; fn: () => void; id: number }[] = [];
  let id = 0;
  return {
    now: () => t,
    setTimeout: (fn: () => void, ms: number) => {
      const handle = { at: t + ms, fn, id: id++ };
      queue.push(handle);
      return handle.id;
    },
    clearTimeout: (h: unknown) => {
      const i = queue.findIndex((q) => q.id === h);
      if (i >= 0) queue.splice(i, 1);
    },
    advance(ms: number) {
      const until = t + ms;
      for (;;) {
        queue.sort((a, b) => a.at - b.at);
        const next = queue[0];
        if (!next || next.at > until) break;
        queue.shift();
        t = next.at;
        next.fn();
      }
      t = until;
    },
  };
}

function device(options: MockDeviceOptions = {}) {
  const clock = fakeClock();
  const messages: WireMessage[] = [];
  const dev = createMockDevice({ seed: 7, ...clock, ...options });
  dev.subscribe((m) => messages.push(m));
  return { dev, clock, messages };
}

function hottest(frame: Float32Array): number {
  return frame.indexOf(Math.max(...frame));
}

function risingCrossings(samples: Float32Array): number {
  let count = 0;
  for (let i = 1; i < samples.length; i += 1) {
    if (samples[i - 1] < 0 && samples[i] >= 0) count += 1;
  }
  return count;
}

describe("createRandom", () => {
  it("should be deterministic per seed", () => {
    const a = createRandom(3);
    const b = createRandom(3);

    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("should differ between seeds", () => {
    expect(createRandom(4)()).not.toBe(createRandom(3)());
  });
});

describe("createMockDevice", () => {
  describe("start", () => {
    it("should emit one sample per sensor every interval", () => {
      const { dev, clock, messages } = device({ sampleInterval: 1000 });
      dev.start();
      const perTick = messages.filter(isSample).length;

      clock.advance(3000);

      expect(messages.filter(isSample).length).toBe(perTick * 4);
    });

    it("should expose the latest reading per channel", () => {
      const { dev } = device();

      dev.start();

      expect(dev.readings().temp).toMatchObject({ ch: "temp", u: "°C" });
    });

    it("should log its boot line once however often the link comes back", () => {
      // A device that was started and stopped, as a strict-mode remount or a dropped link does
      const { dev, messages } = device();
      dev.start();
      dev.stop();

      dev.start();

      expect(messages.filter(isLog).filter((m) => m.log.startsWith("boot"))).toHaveLength(1);
    });

    it("should say hello again each time the link comes back", () => {
      const { dev, messages } = device();
      dev.start();
      dev.stop();

      dev.start();

      expect(messages.filter(isHello)).toHaveLength(2);
    });
  });

  describe("stop", () => {
    it("should stop sampling", () => {
      const { dev, clock, messages } = device();
      dev.start();
      dev.stop();
      const before = messages.length;

      clock.advance(5000);

      expect(messages.length).toBe(before);
    });
  });

  describe("send set", () => {
    it("should mark the actuator commanded and pending immediately", () => {
      const { dev } = device({ faultRate: 0 });
      dev.start();

      dev.send(setCommand("pump", true));

      expect(dev.actuator("pump")).toMatchObject({
        commanded: true,
        confirmed: false,
        pending: true,
      });
    });

    it("should not acknowledge before the latency has elapsed", () => {
      const { dev, clock, messages } = device({ faultRate: 0, ackLatency: [200, 200] });
      dev.start();
      dev.send(setCommand("pump", true));

      clock.advance(199);

      expect(messages.filter(isAck)).toHaveLength(0);
    });

    it("should acknowledge with the matching nonce after the latency", () => {
      const { dev, clock, messages } = device({ faultRate: 0, ackLatency: [200, 200] });
      dev.start();
      const command = setCommand("pump", true);
      dev.send(command);

      clock.advance(200);

      expect(messages.filter(isAck)[0]).toMatchObject({
        ack: command.n,
        ok: true,
        id: "pump",
        v: true,
      });
    });

    it("should confirm the actuator once acknowledged", () => {
      const { dev, clock } = device({ faultRate: 0, ackLatency: [200, 200] });
      dev.start();
      dev.send(setCommand("pump", true));

      clock.advance(200);

      expect(dev.actuator("pump")).toMatchObject({ confirmed: true, pending: false });
    });

    it("should raise soil moisture while the pump is on", () => {
      const { dev, clock } = device({ faultRate: 0, ackLatency: [0, 0] });
      dev.start();
      const dry = dev.readings().soil.v as number;

      // The pump runs for 20 s
      dev.send(setCommand("pump", true));
      clock.advance(20_000);

      expect(dev.readings().soil.v as number).toBeGreaterThan(dry + 10);
    });

    it("should drop commands at the fault rate without acknowledging", () => {
      const { dev, clock, messages } = device({ faultRate: 1, ackLatency: [10, 10] });
      dev.start();

      dev.send(setCommand("led", true));
      clock.advance(1000);

      expect(messages.filter(isAck)).toHaveLength(0);
    });

    it("should leave a dropped command unconfirmed and not pending", () => {
      const { dev, clock } = device({ faultRate: 1, ackLatency: [10, 10] });
      dev.start();

      dev.send(setCommand("led", true));
      clock.advance(1000);

      expect(dev.actuator("led")).toMatchObject({
        commanded: true,
        confirmed: false,
        pending: false,
      });
    });

    it("should reject unknown actuators", () => {
      const { dev, clock, messages } = device({ faultRate: 0, ackLatency: [5, 5] });
      dev.start();

      dev.send(setCommand("nope", 1));
      clock.advance(10);

      expect(messages.filter(isAck)).toContainEqual(
        expect.objectContaining({ ok: false, err: "unknown id" }),
      );
    });
  });

  describe("send ping", () => {
    it("should answer with an ok ack", () => {
      const { dev, clock, messages } = device({ ackLatency: [5, 5] });
      dev.start();

      dev.send({ cmd: "ping", n: 999 });
      clock.advance(10);

      expect(messages.filter(isAck)).toContainEqual(
        expect.objectContaining({ ack: 999, ok: true }),
      );
    });
  });

  describe("waveform", () => {
    it("should be deterministic for the same window", () => {
      const { dev } = device();

      const a = dev.waveform("ch1", 0, 1000, 100_000);
      const b = dev.waveform("ch1", 0, 1000, 100_000);

      expect(Array.from(a)).toEqual(Array.from(b));
    });

    it("should span the configured amplitude", () => {
      const { dev } = device();

      const samples = dev.waveform("ch1", 0, 1000, 100_000);

      expect([Math.min(...samples), Math.max(...samples)].map((v) => Math.round(v))).toEqual([
        -1, 1,
      ]);
    });

    it("should sweep ch5 up to 10 kHz a quarter of the way through its period", () => {
      const { dev } = device();

      const samples = dev.waveform("ch5", 1450, 10_000, 100_000);

      expect(risingCrossings(samples) * 10).toBeCloseTo(10_000, -2);
    });

    it("should sweep ch5 down to 2 kHz three quarters of the way through its period", () => {
      const { dev } = device();

      const samples = dev.waveform("ch5", 4450, 10_000, 100_000);

      expect(risingCrossings(samples) * 10).toBeCloseTo(2000, -2);
    });

    it("should keep ch5 unbroken from one sample to the next while it sweeps", () => {
      const { dev } = device();

      const samples = dev.waveform("ch5", 0, 600_000, 100_000);
      let largest = 0;
      for (let i = 1; i < samples.length; i += 1) {
        largest = Math.max(largest, Math.abs(samples[i] - samples[i - 1]));
      }

      // A 10 kHz sine moves at most 2π × 10 kHz / 100 kHz of its amplitude per sample
      expect(largest).toBeLessThan(0.63);
    });

    it("should return zeros for an unknown channel", () => {
      const { dev } = device();

      expect(dev.waveform("missing", 0, 4, 10)).toEqual(new Float32Array(4));
    });
  });

  describe("thermalFrame", () => {
    it("should hold one temperature per cell", () => {
      const { dev } = device();

      expect(dev.thermalFrame(0, 24, 32)).toHaveLength(768);
    });

    it("should be deterministic for the same instant", () => {
      const { dev } = device();

      const a = dev.thermalFrame(4200, 8, 8);
      const b = dev.thermalFrame(4200, 8, 8);

      expect(Array.from(a)).toEqual(Array.from(b));
    });

    it("should show a hand about twelve degrees warmer than the wall", () => {
      const { dev } = device();

      const frame = dev.thermalFrame(0, 24, 32);

      expect(Math.max(...frame) - Math.min(...frame)).toBeCloseTo(12, -1);
    });

    it("should put the hand in the same place on a coarse grid and a fine one", () => {
      const { dev } = device();

      // The hottest cell of each, as a column of the coarse grid
      const coarse = hottest(dev.thermalFrame(9000, 8, 8)) % 8;
      const fine = Math.floor((hottest(dev.thermalFrame(9000, 24, 32)) % 32) / 4);

      expect(fine).toBe(coarse);
    });

    it("should move the hand as time passes", () => {
      const { dev } = device();

      const before = hottest(dev.thermalFrame(0, 24, 32));
      const after = hottest(dev.thermalFrame(6000, 24, 32));

      expect(after).not.toBe(before);
    });

    it("should leave the sensor readings as they were", () => {
      // Two devices on one seed, one of which is asked for frames first
      const plain = device();
      const imaged = device();
      imaged.dev.thermalFrame(0, 24, 32);

      plain.dev.start();
      imaged.dev.start();

      expect(imaged.dev.readings()).toEqual(plain.dev.readings());
    });
  });

  describe("i2cScan", () => {
    it("loses the part on the loose wire for half of every ten seconds", () => {
      const dev = createMockDevice();

      const answers = [0, 5000, 10_000].map((t) => dev.i2cScan(t).found.includes(0x40));

      expect(answers).toEqual([false, true, false]);
    });
  });

  describe("canFrames", () => {
    it("should send the fastest identifier a hundred times a second", () => {
      const { dev } = device();

      const frames = dev.canFrames(0, 1000);

      expect(frames.filter((frame) => frame.id === 0x0c1)).toHaveLength(100);
    });

    it("should list frames oldest first", () => {
      const { dev } = device();

      const times = dev.canFrames(0, 1000).map((frame) => frame.time ?? 0);

      expect(times).toEqual([...times].sort((a, b) => a - b));
    });

    it("should give the same frames in two windows as in one", () => {
      const { dev } = device();

      const split = [...dev.canFrames(1000, 1037), ...dev.canFrames(1037, 1100)];

      expect(split).toEqual(dev.canFrames(1000, 1100));
    });

    it("should give nothing for an empty window", () => {
      const { dev } = device();

      expect(dev.canFrames(500, 500)).toEqual([]);
    });

    it("should count up by one in the last byte of the motor frame", () => {
      const { dev } = device();

      const counters = dev
        .canFrames(0, 100)
        .filter((frame) => frame.id === 0x1a0)
        .map((frame) => frame.data[7]);

      expect(counters).toEqual([1, 2, 3, 4, 5]);
    });

    it("should close the brake switch for the first two seconds of every eight", () => {
      const { dev } = device();

      // The first byte of the switch frame just after 1 s, 3 s and 9 s
      const brake = [1000, 3000, 9000].map(
        (t) => dev.canFrames(t, t + 50).find((frame) => frame.id === 0x3d0)?.data[0],
      );

      expect(brake).toEqual([1, 0, 1]);
    });

    it("should hear from the door only once every six seconds", () => {
      const { dev } = device();

      const door = dev.canFrames(0, 12_000).filter((frame) => frame.id === 0x5b2);

      expect(door.map((frame) => frame.time)).toEqual([6000, 12_000]);
    });

    it("should carry one frame format with 29 bits", () => {
      const { dev } = device();

      const extended = dev.canFrames(0, 1000).filter((frame) => frame.extended);

      expect(new Set(extended.map((frame) => frame.id))).toEqual(new Set([0x18ff50e5]));
    });

    it("should send only frames that fit classic CAN", () => {
      const { dev } = device();

      expect(dev.canFrames(0, 12_000).every(isCanFrame)).toBe(true);
    });

    it("should leave the sensor readings as they were", () => {
      // Two devices on one seed, one of which is asked for frames first
      const plain = device();
      const bussed = device();
      bussed.dev.canFrames(0, 1000);

      plain.dev.start();
      bussed.dev.start();

      expect(bussed.dev.readings()).toEqual(plain.dev.readings());
    });
  });
});

describe("mockAttitude", () => {
  it("should stay within 24 degrees of roll and 11 of pitch", () => {
    // The widest lean over ten minutes, sampled ten times a second
    let roll = 0;
    let pitch = 0;
    for (let t = 0; t < 600; t += 0.1) {
      const attitude = mockAttitude(t);
      roll = Math.max(roll, Math.abs(attitude.roll));
      pitch = Math.max(pitch, Math.abs(attitude.pitch));
    }

    expect({ roll: roll > 20 && roll <= 24, pitch: pitch > 9 && pitch <= 11 }).toEqual({
      roll: true,
      pitch: true,
    });
  });

  it("should move less than three degrees between samples a tenth of a second apart", () => {
    let largest = 0;
    for (let t = 0; t < 60; t += 0.1) {
      largest = Math.max(largest, Math.abs(mockAttitude(t + 0.1).roll - mockAttitude(t).roll));
    }

    expect(largest).toBeLessThan(3);
  });
});

describe("createMockDevice attitude", () => {
  it("should report roll and pitch in degrees with every sweep", () => {
    const { dev } = device();

    dev.start();

    expect([dev.readings().roll, dev.readings().pitch]).toMatchObject([
      { ch: "roll", u: "°" },
      { ch: "pitch", u: "°" },
    ]);
  });

  it("should read the same roll on any seed", () => {
    const one = device({ seed: 1 });
    const two = device({ seed: 2 });

    one.dev.start();
    two.dev.start();

    expect(two.dev.readings().roll.v).toBe(one.dev.readings().roll.v);
  });

  it("should list both as sensor channels", () => {
    const { dev } = device();

    const kinds = dev.channels
      .filter((c) => c.id === "roll" || c.id === "pitch")
      .map((c) => c.kind);

    expect(kinds).toEqual(["sensor", "sensor"]);
  });
});

describe("createMockDevice heater setpoint", () => {
  it("should clamp a setpoint outside the channel range and acknowledge the applied value", () => {
    // The heater accepts 15 to 35 °C
    const { dev, clock, messages } = device({ faultRate: 0, ackLatency: [100, 100] });
    dev.start();

    dev.send(setCommand("heater", 50));
    clock.advance(100);

    expect(messages.filter(isAck)[0]).toMatchObject({ ok: true, id: "heater", v: 35 });
  });

  it("should move the chamber temperature towards the setpoint", () => {
    // The chamber starts at 20 °C
    const { dev, clock } = device({ faultRate: 0, ackLatency: [0, 0] });
    dev.start();

    dev.send(setCommand("heater", 30));
    clock.advance(20_000);

    // Most of the gap is closed, without overshooting
    const chamber = dev.readings().chamber.v as number;
    expect(chamber > 27 && chamber < 30.2).toBe(true);
  });
});

describe("psuOutput", () => {
  it("should hold the set voltage while the load draws less than the limit", () => {
    // 5 V into 10 ohms with a 1 A limit
    const out = psuOutput(true, 5, 1, 10);

    expect(out).toEqual({ v: 5, i: 0.5, mode: "CV" });
  });

  it("should hold the current limit and let the voltage fall under a heavy load", () => {
    // 5 V into 4 ohms would draw 1.25 A against a 1 A limit
    const out = psuOutput(true, 5, 1, 4);

    expect(out).toEqual({ v: 4, i: 1, mode: "CC" });
  });

  it("should output nothing while disabled", () => {
    expect(psuOutput(false, 5, 1, 10)).toEqual({ v: 0, i: 0, mode: "OFF" });
  });
});

describe("createMockDevice bench supply", () => {
  it("should report zero output until the output is enabled", () => {
    const { dev, clock } = device({ faultRate: 0, ackLatency: [0, 0] });
    dev.start();
    const off = dev.readings()["psu-vout"].v;

    dev.send(setCommand("psu-out", true));
    clock.advance(1000);

    // The output follows the 5 V setpoint, or falls under it in current limit
    const on = dev.readings()["psu-vout"].v as number;
    expect({ off, on: on > 0 && on <= 5.02 }).toEqual({ off: 0, on: true });
  });

  it("should report the regulation mode as a sample", () => {
    const { dev, clock } = device({ faultRate: 0, ackLatency: [0, 0] });
    dev.start();

    dev.send(setCommand("psu-out", true));
    clock.advance(1000);

    expect(["CV", "CC"]).toContain(dev.readings()["psu-mode"].v);
  });
});

const parked: RobotState = {
  driveOn: true,
  estop: false,
  v: 0,
  w: 0,
  x: 0,
  y: 0,
  heading: 0,
  lastDrive: 1000,
  watchdogTripped: false,
};

describe("stepRobot", () => {
  it("should ramp toward the commanded speed at a limited acceleration", () => {
    const next = stepRobot(parked, { v: 0.5, w: 0 }, 0.1, 1050);

    expect({ v: next.v.toFixed(2), moved: next.x > 0 }).toEqual({ v: "0.12", moved: true });
  });

  it("should slow to a halt once drive commands stop arriving", () => {
    const moving = { ...parked, v: 0.4 };

    const next = stepRobot(moving, { v: 0.4, w: 0 }, 0.1, 1000 + DRIVE_WATCHDOG_MS + 1);

    expect(next.v).toBeLessThan(0.4);
  });

  it("should stop dead when the e-stop is engaged", () => {
    const next = stepRobot({ ...parked, v: 0.4, w: 1, estop: true }, { v: 0.4, w: 1 }, 0.1, 1050);

    expect({ v: next.v, w: next.w }).toEqual({ v: 0, w: 0 });
  });
});

describe("createMockDevice robot", () => {
  it("should refuse to enable the drive while the e-stop is engaged", () => {
    const { dev, clock, messages } = device({ faultRate: 0, ackLatency: [0, 0] });
    dev.start();
    dev.send(setCommand("estop", true));
    clock.advance(10);

    const enable = setCommand("drive", true);
    dev.send(enable);
    clock.advance(10);

    expect(messages.filter(isAck).find((a) => a.ack === enable.n)).toMatchObject({
      ok: false,
      err: "e-stop engaged",
    });
  });

  it("should drop the drive when the e-stop is engaged", () => {
    // An enabled drive
    const { dev, clock } = device({ faultRate: 0, ackLatency: [0, 0] });
    dev.start();
    dev.send(setCommand("drive", true));
    clock.advance(10);

    dev.send(setCommand("estop", true));
    clock.advance(10);

    expect(dev.actuator("drive")?.confirmed).toBe(false);
  });

  it("should move while drive commands keep arriving", () => {
    // An enabled drive at 100 ms samples
    const { dev, clock } = device({ faultRate: 0, ackLatency: [0, 0], sampleInterval: 100 });
    dev.start();
    dev.send(setCommand("drive", true));

    // Forward commands arrive every 100 ms for two seconds
    for (let i = 0; i < 20; i += 1) {
      dev.send(setCommand("linear", 0.3));
      clock.advance(100);
    }

    const speed = dev.readings().speed.v as number;
    const y = dev.readings()["pose-y"].v as number;
    expect({ speed: speed > 0.25, travelled: y > 0.3 }).toEqual({ speed: true, travelled: true });
  });
});

const cold: PrinterState = {
  printing: false,
  paused: false,
  progress: 0,
  hotend: 22,
  bed: 22,
  x: 0,
  y: 0,
  z: 0,
};
const hot: PrinterState = { ...cold, hotend: 210, bed: 60 };
const heatersOff: PrinterTargets = { hotend: 0, bed: 0, x: 0, y: 0, z: 0 };
const heatersOn: PrinterTargets = { ...heatersOff, ...PRINT_TEMPERATURES };

describe("stepPrinter", () => {
  it("should close about two thirds of the gap to the hotend target in one lag", () => {
    // 22 °C towards 210 °C over the 6 s lag
    const next = stepPrinter(cold, heatersOn, 6);

    expect(next.hotend > 138 && next.hotend < 143).toBe(true);
  });

  it("should cool towards the room once a heater is off", () => {
    const next = stepPrinter(hot, heatersOff, 60);

    expect(next.hotend < 23 && next.bed < 23).toBe(true);
  });

  it("should hold a job at nothing until the heaters are up to temperature", () => {
    const next = stepPrinter({ ...cold, printing: true }, heatersOn, 1);

    expect(next.progress).toBe(0);
  });

  it("should lay down a tenth of the job in a tenth of its time", () => {
    const next = stepPrinter({ ...hot, printing: true }, heatersOn, PRINT_SECONDS / 10);

    expect(next.progress).toBeCloseTo(10);
  });

  it("should raise the head as the job is laid down", () => {
    const next = stepPrinter({ ...hot, printing: true }, heatersOn, PRINT_SECONDS / 2);

    expect(next.z).toBeCloseTo(10);
  });

  it("should hold a paused job where it is", () => {
    const paused = { ...hot, printing: true, paused: true, progress: 40 };

    const next = stepPrinter(paused, heatersOn, 5);

    expect(next.progress).toBe(40);
  });

  it("should travel to a jog target at a limited feed", () => {
    // 50 mm away at 40 mm/s
    const next = stepPrinter(cold, { ...heatersOff, x: 50 }, 0.5);

    expect(next.x).toBe(20);
  });

  it("should stop on a jog target without passing it", () => {
    const next = stepPrinter(cold, { ...heatersOff, y: -5 }, 1);

    expect(next.y).toBe(-5);
  });
});

describe("printerPhase", () => {
  it("should be heating while a job waits for its temperatures", () => {
    expect(printerPhase({ ...cold, printing: true }, heatersOn)).toBe("heating");
  });

  it("should be printing once both heaters are up", () => {
    expect(printerPhase({ ...hot, printing: true }, heatersOn)).toBe("printing");
  });

  it("should be heating again when a heater is turned off under a job", () => {
    expect(printerPhase({ ...hot, printing: true }, { ...heatersOn, hotend: 0 })).toBe("heating");
  });

  it("should be done after a finished job and idle after a cancelled one", () => {
    const phases = [
      printerPhase({ ...hot, progress: 100 }, heatersOff),
      printerPhase({ ...hot, progress: 0 }, heatersOff),
    ];

    expect(phases).toEqual(["done", "idle"]);
  });
});

describe("createMockDevice printer", () => {
  const reliable = { faultRate: 0, ackLatency: [0, 0] as [number, number], sampleInterval: 500 };

  it("should set both heaters when a job starts", () => {
    const { dev, clock } = device(reliable);
    dev.start();

    dev.send(setCommand("print", true));
    clock.advance(10);

    expect([dev.actuator("hotend")?.confirmed, dev.actuator("bed")?.confirmed]).toEqual([
      PRINT_TEMPERATURES.hotend,
      PRINT_TEMPERATURES.bed,
    ]);
  });

  it("should report heating first and printing once warm", () => {
    const { dev, clock } = device(reliable);
    dev.start();
    dev.send(setCommand("print", true));

    clock.advance(2000);
    const early = dev.readings()["print-state"].v;
    clock.advance(58_000);
    const later = dev.readings()["print-state"].v;

    expect([early, later]).toEqual(["heating", "printing"]);
  });

  it("should finish the job, switch the heaters off and say so", () => {
    const { dev, clock, messages } = device(reliable);
    dev.start();
    dev.send(setCommand("print", true));

    // Long enough to heat and to print
    clock.advance((PRINT_SECONDS + 90) * 1000);

    expect({
      printing: dev.actuator("print")?.confirmed,
      hotend: dev.actuator("hotend")?.confirmed,
      state: dev.readings()["print-state"].v,
      progress: dev.readings().progress.v,
      logged: messages.filter(isLog).some((m) => m.log === "print: done, heaters off"),
    }).toEqual({ printing: false, hotend: 0, state: "done", progress: 100, logged: true });
  });

  it("should leave the jog targets where a cancelled job left the head", () => {
    const { dev, clock } = device(reliable);
    dev.start();
    dev.send(setCommand("print", true));
    clock.advance(60_000);

    dev.send(setCommand("print", false));
    clock.advance(1000);

    expect(dev.actuator("jog-z")?.confirmed).toBe(dev.readings()["pos-z"].v);
  });

  it("should refuse to extrude through a cold hotend", () => {
    const { dev, clock, messages } = device(reliable);
    dev.start();

    const extrude = setCommand("extrude", true);
    dev.send(extrude);
    clock.advance(10);

    expect(messages.filter(isAck).find((a) => a.ack === extrude.n)).toMatchObject({
      ok: false,
      err: "hotend cold",
    });
  });

  it("should extrude once the hotend is warm enough", () => {
    const { dev, clock } = device(reliable);
    dev.start();
    dev.send(setCommand("hotend", MIN_EXTRUDE_TEMPERATURE + 30));
    clock.advance(60_000);

    dev.send(setCommand("extrude", true));
    clock.advance(10);

    expect(dev.actuator("extrude")?.confirmed).toBe(true);
  });

  it("should refuse a jog while a job is running", () => {
    const { dev, clock, messages } = device(reliable);
    dev.start();
    dev.send(setCommand("print", true));
    clock.advance(10);

    const jog = setCommand("jog-x", 10);
    dev.send(jog);
    clock.advance(10);

    expect(messages.filter(isAck).find((a) => a.ack === jog.n)).toMatchObject({
      ok: false,
      err: "printing",
    });
  });

  it("should refuse to pause when nothing is printing", () => {
    const { dev, clock, messages } = device(reliable);
    dev.start();

    const pause = setCommand("pause", true);
    dev.send(pause);
    clock.advance(10);

    expect(messages.filter(isAck).find((a) => a.ack === pause.n)).toMatchObject({
      ok: false,
      err: "not printing",
    });
  });

  it("should abort the job and switch the heaters off when the e-stop is engaged", () => {
    const { dev, clock } = device(reliable);
    dev.start();
    dev.send(setCommand("print", true));
    clock.advance(30_000);

    dev.send(setCommand("estop", true));
    clock.advance(10);

    expect({
      printing: dev.actuator("print")?.confirmed,
      hotend: dev.actuator("hotend")?.confirmed,
      bed: dev.actuator("bed")?.confirmed,
    }).toEqual({ printing: false, hotend: 0, bed: 0 });
  });

  it("should refuse to start a job or a heater while the e-stop is engaged", () => {
    const { dev, clock, messages } = device(reliable);
    dev.start();
    dev.send(setCommand("estop", true));
    clock.advance(10);

    const print = setCommand("print", true);
    const heat = setCommand("hotend", 200);
    dev.send(print);
    dev.send(heat);
    clock.advance(10);

    const refused = messages
      .filter(isAck)
      .filter((a) => a.ack === print.n || a.ack === heat.n)
      .map((a) => a.err);
    expect(refused).toEqual(["e-stop engaged", "e-stop engaged"]);
  });

  it("should still let a heater be switched off while the e-stop is engaged", () => {
    const { dev, clock, messages } = device(reliable);
    dev.start();
    dev.send(setCommand("estop", true));
    clock.advance(10);

    const off = setCommand("bed", 0);
    dev.send(off);
    clock.advance(10);

    expect(messages.filter(isAck).find((a) => a.ack === off.n)?.ok).toBe(true);
  });
});
