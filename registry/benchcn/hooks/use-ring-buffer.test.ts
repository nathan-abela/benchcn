import { describe, expect, it } from "vitest";

import { RingBuffer } from "../lib/ring-buffer";
import { createSourceStore, type Transport } from "../lib/source-store";
import type { WireMessage } from "../lib/wire";
import { collectChannel } from "./use-ring-buffer";

function collecting(channel: string) {
  const listeners = new Set<(m: WireMessage) => void>();
  const transport: Transport = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send: () => {},
    start: () => () => {},
  };
  const store = createSourceStore(transport);
  store.start();
  const buffer = new RingBuffer({ capacity: 64 });
  const rates: number[] = [];
  let now = 1_700_000_000_000;
  const stop = collectChannel(
    store,
    channel,
    buffer,
    (rate) => rates.push(rate),
    () => now,
  );
  const emit = (message: WireMessage, elapsed = 0) => {
    now += elapsed;
    for (const listener of listeners) listener(message);
  };
  return { buffer, rates, emit, stop, values: () => [...buffer.tail().values] };
}

describe("collectChannel", () => {
  it("should add each sample of its channel once, however busy the other channels are", () => {
    const { emit, values } = collecting("temp");

    emit({ ch: "temp", v: 21 });
    emit({ ch: "humidity", v: 40 }, 5);
    emit({ ch: "pressure", v: 1013 }, 5);
    emit({ ch: "temp", v: 22 }, 5);

    expect(values()).toEqual([21, 22]);
  });

  it("should keep samples that share a whole-second timestamp", () => {
    const { emit, values } = collecting("temp");

    emit({ ch: "temp", v: 1, t: 1_700_000_000 });
    emit({ ch: "temp", v: 2, t: 1_700_000_000 });
    emit({ ch: "temp", v: 3, t: 1_700_000_001 });

    expect(values()).toEqual([1, 2, 3]);
  });

  it("should leave out the reading the store already held", () => {
    const first = collecting("temp");
    first.emit({ ch: "temp", v: 21 });
    first.stop();

    expect(first.values()).toEqual([21]);
  });

  it("should skip a sample that is not a number", () => {
    const { emit, values } = collecting("pump");

    emit({ ch: "pump", v: true });
    emit({ ch: "pump", v: 3 });

    expect(values()).toEqual([3]);
  });

  it("should report the rate of the block for blocks", () => {
    const { emit, rates, values } = collecting("ch1");

    emit({ ch: "ch1", vs: [1, 2, 3], sr: 10_000 });

    expect({ rates, values: values() }).toEqual({ rates: [10_000], values: [1, 2, 3] });
  });

  it("should report a rate from the spacing of single samples", () => {
    const { emit, rates } = collecting("temp");

    for (let i = 0; i < 5; i += 1) emit({ ch: "temp", v: i }, 20);

    expect(rates.at(-1)).toBeCloseTo(50, 9);
  });

  it("should stop adding once stopped", () => {
    const { emit, stop, values } = collecting("temp");
    emit({ ch: "temp", v: 1 });

    stop();
    emit({ ch: "temp", v: 2 }, 10);

    expect(values()).toEqual([1]);
  });
});
