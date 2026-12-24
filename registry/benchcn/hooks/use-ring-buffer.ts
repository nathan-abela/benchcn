// benchcn.dev · use-ring-buffer
// Collects one channel's samples and blocks from a source into a ring buffer that scopes and
// strip charts can read every frame without going through React state.
import { useEffect, useRef, useState } from "react";

import { createRateEstimator, RingBuffer } from "@/registry/benchcn/lib/ring-buffer";
import type { SourceStore } from "@/registry/benchcn/lib/source-store";
import { createClockMapper, isSample } from "@/registry/benchcn/lib/wire";

export type UseRingBufferOptions = {
  capacity?: number;
  precision?: "f32" | "f64";
};

export type RingBufferHandle = {
  buffer: RingBuffer;
  /** Samples per second of the last block, or an estimate from sample spacing. */
  sampleRate: number;
  /** Bumps at most once per animation frame when data arrives. */
  revision: number;
};

type ChannelStore = Pick<SourceStore, "onBlock" | "subscribe" | "getSnapshot">;

/**
 * Feeds one channel of a store into `buffer` and calls `onData` with the sample rate each time
 * something is added. Returns a function that stops it.
 */
export function collectChannel(
  store: ChannelStore,
  channel: string,
  buffer: RingBuffer,
  onData: (sampleRate: number) => void,
  now: () => number = () => Date.now(),
): () => void {
  const clock = createClockMapper(now);
  const spacing = createRateEstimator();

  const offBlock = store.onBlock((block) => {
    if (block.ch !== channel) return;
    buffer.pushBlock(clock(block.t), block.vs, block.sr);
    onData(block.sr);
  });

  // The store keeps one message per channel and swaps it for each new one, so a different object
  // is a new sample. Timestamps cannot tell: a device may send none, or only whole seconds.
  let last = store.getSnapshot().readings[channel];
  const offSample = store.subscribe(() => {
    const sample = store.getSnapshot().readings[channel];
    if (sample === last) return;
    last = sample;
    if (!sample || !isSample(sample) || typeof sample.v !== "number") return;
    const time = clock(sample.t);
    buffer.push(time, sample.v);
    onData(spacing.push(time));
  });

  return () => {
    offBlock();
    offSample();
  };
}

export function useRingBuffer(
  store: ChannelStore | null,
  channel: string,
  { capacity = 65_536, precision = "f32" }: UseRingBufferOptions = {},
): RingBufferHandle {
  const [buffer] = useState(() => new RingBuffer({ capacity, precision }));
  const [revision, setRevision] = useState(0);
  const [sampleRate, setSampleRate] = useState(0);
  const rate = useRef(0);
  const pending = useRef(0);

  useEffect(() => {
    if (!store) return;
    const bump = () => {
      if (pending.current) return;
      pending.current = requestAnimationFrame(() => {
        pending.current = 0;
        setRevision((r) => r + 1);
        setSampleRate(rate.current);
      });
    };
    // What the buffer holds belongs to the store and channel it came from.
    if (!buffer.isEmpty || rate.current !== 0) {
      buffer.clear();
      rate.current = 0;
      bump();
    }
    const stop = collectChannel(store, channel, buffer, (next) => {
      rate.current = next;
      bump();
    });

    return () => {
      stop();
      // Clearing the id matters: a cancelled frame left in the ref would block every later bump.
      if (pending.current) cancelAnimationFrame(pending.current);
      pending.current = 0;
    };
  }, [store, channel, buffer]);

  return { buffer, sampleRate, revision };
}
