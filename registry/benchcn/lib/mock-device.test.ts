import { describe, expect, it } from "vitest";

import { isCanFrame } from "./can";
import {
  createMockDevice,
  createRandom,
  DRIVE_WATCHDOG_MS,
  mockAttitude,
  type MockDeviceOptions,
  psuOutput,
  type RobotState,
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
    // #given
    const a = createRandom(3);
    const b = createRandom(3);

    // #then
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("should differ between seeds", () => {
    // #then
    expect(createRandom(4)()).not.toBe(createRandom(3)());
  });
});

describe("createMockDevice", () => {
  describe("start", () => {
    it("should announce itself with a hello", () => {
      // #given
      const { dev, messages } = device();

      // #when
      dev.start();

      // #then
      expect(messages.some(isHello)).toBe(true);
    });

    it("should emit one sample per sensor every interval", () => {
      // #given
      const { dev, clock, messages } = device({ sampleInterval: 1000 });
      dev.start();
      const perTick = messages.filter(isSample).length;

      // #when
      clock.advance(3000);

      // #then
      expect(messages.filter(isSample).length).toBe(perTick * 4);
    });

    it("should expose the latest reading per channel", () => {
      // #given
      const { dev } = device();

      // #when
      dev.start();

      // #then
      expect(dev.readings().temp).toMatchObject({ ch: "temp", u: "°C" });
    });

    it("should log its boot line once however often the link comes back", () => {
      // #given a device that was started and stopped, as a strict-mode remount or a dropped link does
      const { dev, messages } = device();
      dev.start();
      dev.stop();

      // #when
      dev.start();

      // #then
      expect(messages.filter(isLog).filter((m) => m.log.startsWith("boot"))).toHaveLength(1);
    });

    it("should say hello again each time the link comes back", () => {
      // #given
      const { dev, messages } = device();
      dev.start();
      dev.stop();

      // #when
      dev.start();

      // #then
      expect(messages.filter(isHello)).toHaveLength(2);
    });
  });

  describe("stop", () => {
    it("should stop sampling", () => {
      // #given
      const { dev, clock, messages } = device();
      dev.start();
      dev.stop();
      const before = messages.length;

      // #when
      clock.advance(5000);

      // #then
      expect(messages.length).toBe(before);
    });
  });

  describe("send set", () => {
    it("should mark the actuator commanded and pending immediately", () => {
      // #given
      const { dev } = device({ faultRate: 0 });
      dev.start();

      // #when
      dev.send(setCommand("pump", true));

      // #then
      expect(dev.actuator("pump")).toMatchObject({
        commanded: true,
        confirmed: false,
        pending: true,
      });
    });

    it("should not acknowledge before the latency has elapsed", () => {
      // #given
      const { dev, clock, messages } = device({ faultRate: 0, ackLatency: [200, 200] });
      dev.start();
      dev.send(setCommand("pump", true));

      // #when
      clock.advance(199);

      // #then
      expect(messages.filter(isAck)).toHaveLength(0);
    });

    it("should acknowledge with the matching nonce after the latency", () => {
      // #given
      const { dev, clock, messages } = device({ faultRate: 0, ackLatency: [200, 200] });
      dev.start();
      const command = setCommand("pump", true);
      dev.send(command);

      // #when
      clock.advance(200);

      // #then
      expect(messages.filter(isAck)[0]).toMatchObject({
        ack: command.n,
        ok: true,
        id: "pump",
        v: true,
      });
    });

    it("should confirm the actuator once acknowledged", () => {
      // #given
      const { dev, clock } = device({ faultRate: 0, ackLatency: [200, 200] });
      dev.start();
      dev.send(setCommand("pump", true));

      // #when
      clock.advance(200);

      // #then
      expect(dev.actuator("pump")).toMatchObject({ confirmed: true, pending: false });
    });

    it("should raise soil moisture while the pump is on", () => {
      // #given
      const { dev, clock } = device({ faultRate: 0, ackLatency: [0, 0] });
      dev.start();
      const dry = dev.readings().soil.v as number;

      // #when the pump runs for 20 s
      dev.send(setCommand("pump", true));
      clock.advance(20_000);

      // #then
      expect(dev.readings().soil.v as number).toBeGreaterThan(dry + 10);
    });

    it("should drop commands at the fault rate without acknowledging", () => {
      // #given
      const { dev, clock, messages } = device({ faultRate: 1, ackLatency: [10, 10] });
      dev.start();

      // #when
      dev.send(setCommand("led", true));
      clock.advance(1000);

      // #then
      expect(messages.filter(isAck)).toHaveLength(0);
    });

    it("should leave a dropped command unconfirmed and not pending", () => {
      // #given
      const { dev, clock } = device({ faultRate: 1, ackLatency: [10, 10] });
      dev.start();

      // #when
      dev.send(setCommand("led", true));
      clock.advance(1000);

      // #then
      expect(dev.actuator("led")).toMatchObject({
        commanded: true,
        confirmed: false,
        pending: false,
      });
    });

    it("should reject unknown actuators", () => {
      // #given
      const { dev, clock, messages } = device({ faultRate: 0, ackLatency: [5, 5] });
      dev.start();

      // #when
      dev.send(setCommand("nope", 1));
      clock.advance(10);

      // #then
      expect(messages.filter(isAck)).toContainEqual(
        expect.objectContaining({ ok: false, err: "unknown id" }),
      );
    });
  });

  describe("send ping", () => {
    it("should answer with an ok ack", () => {
      // #given
      const { dev, clock, messages } = device({ ackLatency: [5, 5] });
      dev.start();

      // #when
      dev.send({ cmd: "ping", n: 999 });
      clock.advance(10);

      // #then
      expect(messages.filter(isAck)).toContainEqual(
        expect.objectContaining({ ack: 999, ok: true }),
      );
    });
  });

  describe("waveform", () => {
    it("should be deterministic for the same window", () => {
      // #given
      const { dev } = device();

      // #when
      const a = dev.waveform("ch1", 0, 1000, 100_000);
      const b = dev.waveform("ch1", 0, 1000, 100_000);

      // #then
      expect(Array.from(a)).toEqual(Array.from(b));
    });

    it("should span the configured amplitude", () => {
      // #given
      const { dev } = device();

      // #when
      const samples = dev.waveform("ch1", 0, 1000, 100_000);

      // #then
      expect([Math.min(...samples), Math.max(...samples)].map((v) => Math.round(v))).toEqual([
        -1, 1,
      ]);
    });

    it("should sweep ch5 up to 10 kHz a quarter of the way through its period", () => {
      // #given
      const { dev } = device();

      // #when
      const samples = dev.waveform("ch5", 1450, 10_000, 100_000);

      // #then
      expect(risingCrossings(samples) * 10).toBeCloseTo(10_000, -2);
    });

    it("should sweep ch5 down to 2 kHz three quarters of the way through its period", () => {
      // #given
      const { dev } = device();

      // #when
      const samples = dev.waveform("ch5", 4450, 10_000, 100_000);

      // #then
      expect(risingCrossings(samples) * 10).toBeCloseTo(2000, -2);
    });

    it("should keep ch5 unbroken from one sample to the next while it sweeps", () => {
      // #given
      const { dev } = device();

      // #when
      const samples = dev.waveform("ch5", 0, 600_000, 100_000);
      let largest = 0;
      for (let i = 1; i < samples.length; i += 1) {
        largest = Math.max(largest, Math.abs(samples[i] - samples[i - 1]));
      }

      // #then a 10 kHz sine moves at most 2π × 10 kHz / 100 kHz of its amplitude per sample
      expect(largest).toBeLessThan(0.63);
    });

    it("should return zeros for an unknown channel", () => {
      // #given
      const { dev } = device();

      // #then
      expect(dev.waveform("missing", 0, 4, 10)).toEqual(new Float32Array(4));
    });
  });

  describe("thermalFrame", () => {
    it("should hold one temperature per cell", () => {
      // #given
      const { dev } = device();

      // #then
      expect(dev.thermalFrame(0, 24, 32)).toHaveLength(768);
    });

    it("should be deterministic for the same instant", () => {
      // #given
      const { dev } = device();

      // #when
      const a = dev.thermalFrame(4200, 8, 8);
      const b = dev.thermalFrame(4200, 8, 8);

      // #then
      expect(Array.from(a)).toEqual(Array.from(b));
    });

    it("should show a hand about twelve degrees warmer than the wall", () => {
      // #given
      const { dev } = device();

      // #when
      const frame = dev.thermalFrame(0, 24, 32);

      // #then
      expect(Math.max(...frame) - Math.min(...frame)).toBeCloseTo(12, -1);
    });

    it("should put the hand in the same place on a coarse grid and a fine one", () => {
      // #given
      const { dev } = device();

      // #when the hottest cell of each, as a column of the coarse grid
      const coarse = hottest(dev.thermalFrame(9000, 8, 8)) % 8;
      const fine = Math.floor((hottest(dev.thermalFrame(9000, 24, 32)) % 32) / 4);

      // #then
      expect(fine).toBe(coarse);
    });

    it("should move the hand as time passes", () => {
      // #given
      const { dev } = device();

      // #when
      const before = hottest(dev.thermalFrame(0, 24, 32));
      const after = hottest(dev.thermalFrame(6000, 24, 32));

      // #then
      expect(after).not.toBe(before);
    });

    it("should leave the sensor readings as they were", () => {
      // #given two devices on one seed, one of which is asked for frames first
      const plain = device();
      const imaged = device();
      imaged.dev.thermalFrame(0, 24, 32);

      // #when
      plain.dev.start();
      imaged.dev.start();

      // #then
      expect(imaged.dev.readings()).toEqual(plain.dev.readings());
    });
  });

  describe("canFrames", () => {
    it("should send the fastest identifier a hundred times a second", () => {
      // #given
      const { dev } = device();

      // #when
      const frames = dev.canFrames(0, 1000);

      // #then
      expect(frames.filter((frame) => frame.id === 0x0c1)).toHaveLength(100);
    });

    it("should list frames oldest first", () => {
      // #given
      const { dev } = device();

      // #when
      const times = dev.canFrames(0, 1000).map((frame) => frame.time ?? 0);

      // #then
      expect(times).toEqual([...times].sort((a, b) => a - b));
    });

    it("should be deterministic for the same window", () => {
      // #given
      const { dev } = device();

      // #then
      expect(dev.canFrames(4000, 4200)).toEqual(dev.canFrames(4000, 4200));
    });

    it("should give the same frames in two windows as in one", () => {
      // #given
      const { dev } = device();

      // #when
      const split = [...dev.canFrames(1000, 1037), ...dev.canFrames(1037, 1100)];

      // #then
      expect(split).toEqual(dev.canFrames(1000, 1100));
    });

    it("should give nothing for an empty window", () => {
      // #given
      const { dev } = device();

      // #then
      expect(dev.canFrames(500, 500)).toEqual([]);
    });

    it("should count up by one in the last byte of the motor frame", () => {
      // #given
      const { dev } = device();

      // #when
      const counters = dev
        .canFrames(0, 100)
        .filter((frame) => frame.id === 0x1a0)
        .map((frame) => frame.data[7]);

      // #then
      expect(counters).toEqual([1, 2, 3, 4, 5]);
    });

    it("should close the brake switch for the first two seconds of every eight", () => {
      // #given
      const { dev } = device();

      // #when the first byte of the switch frame just after 1 s, 3 s and 9 s
      const brake = [1000, 3000, 9000].map(
        (t) => dev.canFrames(t, t + 50).find((frame) => frame.id === 0x3d0)?.data[0],
      );

      // #then
      expect(brake).toEqual([1, 0, 1]);
    });

    it("should hear from the door only once every six seconds", () => {
      // #given
      const { dev } = device();

      // #when
      const door = dev.canFrames(0, 12_000).filter((frame) => frame.id === 0x5b2);

      // #then
      expect(door.map((frame) => frame.time)).toEqual([6000, 12_000]);
    });

    it("should carry one frame format with 29 bits", () => {
      // #given
      const { dev } = device();

      // #when
      const extended = dev.canFrames(0, 1000).filter((frame) => frame.extended);

      // #then
      expect(new Set(extended.map((frame) => frame.id))).toEqual(new Set([0x18ff50e5]));
    });

    it("should send only frames that fit classic CAN", () => {
      // #given
      const { dev } = device();

      // #then
      expect(dev.canFrames(0, 12_000).every(isCanFrame)).toBe(true);
    });

    it("should leave the sensor readings as they were", () => {
      // #given two devices on one seed, one of which is asked for frames first
      const plain = device();
      const bussed = device();
      bussed.dev.canFrames(0, 1000);

      // #when
      plain.dev.start();
      bussed.dev.start();

      // #then
      expect(bussed.dev.readings()).toEqual(plain.dev.readings());
    });
  });
});

describe("mockAttitude", () => {
  it("should give the same attitude for the same instant", () => {
    // #then
    expect(mockAttitude(1234.5)).toEqual(mockAttitude(1234.5));
  });

  it("should stay within 24 degrees of roll and 11 of pitch", () => {
    // #when the widest lean over ten minutes, sampled ten times a second
    let roll = 0;
    let pitch = 0;
    for (let t = 0; t < 600; t += 0.1) {
      const attitude = mockAttitude(t);
      roll = Math.max(roll, Math.abs(attitude.roll));
      pitch = Math.max(pitch, Math.abs(attitude.pitch));
    }

    // #then
    expect({ roll: roll > 20 && roll <= 24, pitch: pitch > 9 && pitch <= 11 }).toEqual({
      roll: true,
      pitch: true,
    });
  });

  it("should move less than three degrees between samples a tenth of a second apart", () => {
    // #when
    let largest = 0;
    for (let t = 0; t < 60; t += 0.1) {
      largest = Math.max(largest, Math.abs(mockAttitude(t + 0.1).roll - mockAttitude(t).roll));
    }

    // #then
    expect(largest).toBeLessThan(3);
  });
});

describe("createMockDevice attitude", () => {
  it("should report roll and pitch in degrees with every sweep", () => {
    // #given
    const { dev } = device();

    // #when
    dev.start();

    // #then
    expect([dev.readings().roll, dev.readings().pitch]).toMatchObject([
      { ch: "roll", u: "°" },
      { ch: "pitch", u: "°" },
    ]);
  });

  it("should read the same roll on any seed", () => {
    // #given two devices on one clock and different seeds
    const one = device({ seed: 1 });
    const two = device({ seed: 2 });

    // #when
    one.dev.start();
    two.dev.start();

    // #then
    expect(two.dev.readings().roll.v).toBe(one.dev.readings().roll.v);
  });

  it("should list both as sensor channels", () => {
    // #given
    const { dev } = device();

    // #when
    const kinds = dev.channels
      .filter((c) => c.id === "roll" || c.id === "pitch")
      .map((c) => c.kind);

    // #then
    expect(kinds).toEqual(["sensor", "sensor"]);
  });
});

describe("createMockDevice heater setpoint", () => {
  it("should clamp a setpoint outside the channel range and acknowledge the applied value", () => {
    // #given the heater accepts 15 to 35 °C
    const { dev, clock, messages } = device({ faultRate: 0, ackLatency: [100, 100] });
    dev.start();

    // #when
    dev.send(setCommand("heater", 50));
    clock.advance(100);

    // #then
    expect(messages.filter(isAck)[0]).toMatchObject({ ok: true, id: "heater", v: 35 });
  });

  it("should move the chamber temperature towards the setpoint", () => {
    // #given the chamber starts at 20 °C
    const { dev, clock } = device({ faultRate: 0, ackLatency: [0, 0] });
    dev.start();

    // #when the setpoint goes to 30 °C for 20 seconds
    dev.send(setCommand("heater", 30));
    clock.advance(20_000);

    // #then it has closed most of the gap without overshooting
    const chamber = dev.readings().chamber.v as number;
    expect(chamber > 27 && chamber < 30.2).toBe(true);
  });
});

describe("psuOutput", () => {
  it("should hold the set voltage while the load draws less than the limit", () => {
    // #when 5 V into 10 ohms with a 1 A limit
    const out = psuOutput(true, 5, 1, 10);

    // #then
    expect(out).toEqual({ v: 5, i: 0.5, mode: "CV" });
  });

  it("should hold the current limit and let the voltage fall under a heavy load", () => {
    // #when 5 V into 4 ohms would draw 1.25 A against a 1 A limit
    const out = psuOutput(true, 5, 1, 4);

    // #then
    expect(out).toEqual({ v: 4, i: 1, mode: "CC" });
  });

  it("should output nothing while disabled", () => {
    // #when / #then
    expect(psuOutput(false, 5, 1, 10)).toEqual({ v: 0, i: 0, mode: "OFF" });
  });
});

describe("createMockDevice bench supply", () => {
  it("should report zero output until the output is enabled", () => {
    // #given
    const { dev, clock } = device({ faultRate: 0, ackLatency: [0, 0] });
    dev.start();
    const off = dev.readings()["psu-vout"].v;

    // #when
    dev.send(setCommand("psu-out", true));
    clock.advance(1000);

    // #then the output follows the 5 V setpoint, or falls under it in current limit
    const on = dev.readings()["psu-vout"].v as number;
    expect({ off, on: on > 0 && on <= 5.02 }).toEqual({ off: 0, on: true });
  });

  it("should report the regulation mode as a sample", () => {
    // #given
    const { dev, clock } = device({ faultRate: 0, ackLatency: [0, 0] });
    dev.start();

    // #when
    dev.send(setCommand("psu-out", true));
    clock.advance(1000);

    // #then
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
    // #when commanded 0.5 m/s for a tenth of a second
    const next = stepRobot(parked, { v: 0.5, w: 0 }, 0.1, 1050);

    // #then it has only reached 0.12 m/s and moved forward along +x
    expect({ v: next.v.toFixed(2), moved: next.x > 0 }).toEqual({ v: "0.12", moved: true });
  });

  it("should slow to a halt once drive commands stop arriving", () => {
    // #given a robot moving at 0.4 m/s
    const moving = { ...parked, v: 0.4 };

    // #when the last drive command is older than the watchdog allows
    const next = stepRobot(moving, { v: 0.4, w: 0 }, 0.1, 1000 + DRIVE_WATCHDOG_MS + 1);

    // #then it decelerates instead of holding speed
    expect(next.v).toBeLessThan(0.4);
  });

  it("should stop dead when the e-stop is engaged", () => {
    // #when
    const next = stepRobot({ ...parked, v: 0.4, w: 1, estop: true }, { v: 0.4, w: 1 }, 0.1, 1050);

    // #then
    expect({ v: next.v, w: next.w }).toEqual({ v: 0, w: 0 });
  });
});

describe("createMockDevice robot", () => {
  it("should refuse to enable the drive while the e-stop is engaged", () => {
    // #given
    const { dev, clock, messages } = device({ faultRate: 0, ackLatency: [0, 0] });
    dev.start();
    dev.send(setCommand("estop", true));
    clock.advance(10);

    // #when
    const enable = setCommand("drive", true);
    dev.send(enable);
    clock.advance(10);

    // #then
    expect(messages.filter(isAck).find((a) => a.ack === enable.n)).toMatchObject({
      ok: false,
      err: "e-stop engaged",
    });
  });

  it("should drop the drive when the e-stop is engaged", () => {
    // #given an enabled drive
    const { dev, clock } = device({ faultRate: 0, ackLatency: [0, 0] });
    dev.start();
    dev.send(setCommand("drive", true));
    clock.advance(10);

    // #when
    dev.send(setCommand("estop", true));
    clock.advance(10);

    // #then
    expect(dev.actuator("drive")?.confirmed).toBe(false);
  });

  it("should move while drive commands keep arriving", () => {
    // #given an enabled drive at 100 ms samples
    const { dev, clock } = device({ faultRate: 0, ackLatency: [0, 0], sampleInterval: 100 });
    dev.start();
    dev.send(setCommand("drive", true));

    // #when forward commands arrive every 100 ms for two seconds
    for (let i = 0; i < 20; i += 1) {
      dev.send(setCommand("linear", 0.3));
      clock.advance(100);
    }

    // #then it reports speed near 0.3 m/s and has travelled
    const speed = dev.readings().speed.v as number;
    const y = dev.readings()["pose-y"].v as number;
    expect({ speed: speed > 0.25, travelled: y > 0.3 }).toEqual({ speed: true, travelled: true });
  });
});
