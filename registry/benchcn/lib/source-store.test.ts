import { describe, expect, it } from "vitest";

import { createSourceStore, type Transport } from "./source-store";
import { celsiusToFahrenheit } from "./units";
import type { WireMessage } from "./wire";

function fakeTransport() {
  const listeners = new Set<(m: WireMessage) => void>();
  const sent: WireMessage[] = [];
  let started = false;
  const transport: Transport = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send: (message) => sent.push(message),
    start() {
      started = true;
      return () => {
        started = false;
      };
    },
  };
  const emit = (message: WireMessage) => {
    for (const listener of listeners) listener(message);
  };
  return { transport, sent, emit, isStarted: () => started };
}

describe("createSourceStore", () => {
  it("should keep the latest reading and a bounded history per channel", () => {
    const fake = fakeTransport();
    const store = createSourceStore(fake.transport, { historyLength: 3 });
    store.start();

    for (const v of [1, 2, 3, 4]) fake.emit({ ch: "temp", v });

    const snapshot = store.getSnapshot();
    expect({ latest: snapshot.readings.temp.v, history: snapshot.history.temp }).toEqual({
      latest: 4,
      history: [2, 3, 4],
    });
  });

  it("should track actuators announced in hello and query their state", () => {
    const fake = fakeTransport();
    const store = createSourceStore(fake.transport);
    store.start();

    fake.emit({ hello: "benchcn/0", chs: [{ id: "pump", kind: "actuator" }] });

    expect({
      queried: fake.sent.filter((m) => "cmd" in m && m.cmd === "get").map((m) => "id" in m && m.id),
      tracked: Object.keys(store.getSnapshot().actuators),
    }).toEqual({ queried: ["pump"], tracked: ["pump"] });
  });

  it("should confirm a queried actuator from the get ack", () => {
    const fake = fakeTransport();
    const store = createSourceStore(fake.transport, { actuators: ["pump"] });
    store.start();
    const query = fake.sent.find((m) => "cmd" in m && m.cmd === "get");

    fake.emit({ ack: (query as { n: number }).n, ok: true, v: true });

    expect(store.getSnapshot().actuators.pump.confirmed).toBe(true);
  });

  it("should send a set command and resolve it from the matching ack", () => {
    const fake = fakeTransport();
    const store = createSourceStore(fake.transport, { actuators: ["pump"] });
    store.start();

    store.command("pump", true);
    const set = fake.sent.find((m) => "cmd" in m && m.cmd === "set") as { n: number };
    fake.emit({ ack: set.n, ok: true, v: true });

    expect(store.getSnapshot().actuators.pump).toMatchObject({
      commanded: true,
      confirmed: true,
      pending: false,
    });
  });

  it("should keep logs bounded and count every message", () => {
    const fake = fakeTransport();
    const store = createSourceStore(fake.transport, { logLimit: 2 });
    store.start();

    fake.emit({ log: "a" });
    fake.emit({ log: "b" });
    fake.emit({ log: "c" });

    const snapshot = store.getSnapshot();
    expect({ logs: snapshot.logs.map((l) => l.log), received: snapshot.received }).toEqual({
      logs: ["b", "c"],
      received: 3,
    });
  });

  it("should hand blocks to block listeners", () => {
    const fake = fakeTransport();
    const store = createSourceStore(fake.transport);
    const blocks: number[] = [];
    store.onBlock((block) => blocks.push(block.sr));
    store.start();

    fake.emit({ ch: "ch1", vs: [0, 1], sr: 1000 });

    expect(blocks).toEqual([1000]);
  });

  it("should keep tracking actuators after a stop and restart", () => {
    // A store that was started, stopped and started again, as React strict mode does
    const fake = fakeTransport();
    const store = createSourceStore(fake.transport, { actuators: ["pump"] });
    store.start()();
    store.start();

    store.command("pump", true);

    expect(store.getSnapshot().actuators.pump).toMatchObject({ commanded: true, pending: true });
  });

  it("should convert a channel's samples, history, blocks and hello unit with a transform", () => {
    const fake = fakeTransport();
    const store = createSourceStore(fake.transport, {
      transform: { temp: { convert: celsiusToFahrenheit, unit: "°F" } },
    });
    store.start();
    const blocks: number[][] = [];
    store.onBlock((block) => blocks.push(block.vs));

    fake.emit({ hello: "benchcn/0", chs: [{ id: "temp", u: "°C", min: 0, max: 100 }] });
    fake.emit({ ch: "temp", v: 20, u: "°C" });
    fake.emit({ ch: "humidity", v: 40, u: "%" });
    fake.emit({ ch: "temp", vs: [0, 100], sr: 1 });

    // Other channels pass through untouched
    const snapshot = store.getSnapshot();
    expect({
      temp: snapshot.readings.temp,
      history: snapshot.history.temp,
      humidity: snapshot.readings.humidity.v,
      hello: snapshot.hello?.chs?.[0],
      blocks,
    }).toEqual({
      temp: { ch: "temp", v: 68, u: "°F" },
      history: [68],
      humidity: 40,
      hello: { id: "temp", u: "°F", min: 32, max: 212 },
      blocks: [[32, 212]],
    });
  });

  it("should stop the transport when the returned function is called", () => {
    const fake = fakeTransport();
    const stop = createSourceStore(fake.transport).start();

    stop();

    expect(fake.isStarted()).toBe(false);
  });
});

describe("createSourceStore setpoints", () => {
  it("should track setpoints announced in hello and query them", () => {
    const fake = fakeTransport();
    const store = createSourceStore(fake.transport);
    store.start();

    fake.emit({
      hello: "benchcn/0",
      chs: [{ id: "heater", kind: "setpoint", u: "°C", min: 15, max: 35 }],
    });

    expect({
      queried: fake.sent.filter((m) => "cmd" in m && m.cmd === "get").map((m) => "id" in m && m.id),
      tracked: Object.keys(store.getSnapshot().setpoints),
    }).toEqual({ queried: ["heater"], tracked: ["heater"] });
  });

  it("should route a numeric command to the setpoint and confirm it from the ack", () => {
    const fake = fakeTransport();
    const store = createSourceStore(fake.transport, { setpoints: ["heater"] });
    store.start();

    store.command("heater", 24);
    const sent = fake.sent.find((m) => "cmd" in m && m.cmd === "set");
    fake.emit({ ack: sent && "n" in sent ? sent.n : -1, ok: true, v: 24 });

    // The setpoint is confirmed and no boolean actuator was created
    const snapshot = store.getSnapshot();
    expect({
      setpoint: snapshot.setpoints.heater,
      actuators: Object.keys(snapshot.actuators),
    }).toMatchObject({ setpoint: { commanded: 24, confirmed: 24, pending: false }, actuators: [] });
  });
});
