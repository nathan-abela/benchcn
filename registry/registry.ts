// benchcn.dev · registry manifest
// Source of truth for registry.json; scripts/build-registry.mts serialises it.
import { siteConfig } from "../config/site.ts";

type ItemType =
  | "registry:ui"
  | "registry:component"
  | "registry:lib"
  | "registry:hook"
  | "registry:block"
  | "registry:item"
  | "registry:theme";

export type RegistryItem = {
  name: string;
  type: ItemType;
  title: string;
  description: string;
  files?: { path: string; type: ItemType; target?: string }[];
  dependencies?: string[];
  registryDependencies?: string[];
  cssVars?: {
    theme?: Record<string, string>;
    light?: Record<string, string>;
    dark?: Record<string, string>;
  };
  css?: Record<string, Record<string, Record<string, string>>>;
  categories?: string[];
  docs?: string;
  meta?: Record<string, unknown>;
};

const docsUrl = (slug: string) => `${siteConfig.url}/docs/${slug}`;
const ns = siteConfig.registry.namespace;

export const registry: RegistryItem[] = [
  {
    name: "tokens",
    type: "registry:item",
    title: "benchcn tokens",
    description:
      "Adds --success and --warning next to the shadcn --destructive token, and --channel-1 to --channel-4 instrument colours for scope traces and analyzer lanes, all mapped into Tailwind (bg-success, text-channel-1).",
    cssVars: {
      theme: {
        "color-success": "var(--success)",
        "color-success-foreground": "var(--success-foreground)",
        "color-warning": "var(--warning)",
        "color-warning-foreground": "var(--warning-foreground)",
        "color-channel-1": "var(--channel-1)",
        "color-channel-2": "var(--channel-2)",
        "color-channel-3": "var(--channel-3)",
        "color-channel-4": "var(--channel-4)",
      },
      light: {
        success: "oklch(52.7% 0.154 150.069)",
        "success-foreground": "oklch(98.2% 0.018 155.826)",
        warning: "oklch(0.555 0.132 58)",
        "warning-foreground": "oklch(98.7% 0.022 95.277)",
        "channel-1": "oklch(0.62 0.12 65)",
        "channel-2": "oklch(0.60 0.09 185)",
        "channel-3": "oklch(0.58 0.14 320)",
        "channel-4": "oklch(0.58 0.13 255)",
        "scope-screen": "oklch(0.19 0.004 80)",
      },
      dark: {
        success: "oklch(72.3% 0.219 149.579)",
        "success-foreground": "oklch(26.6% 0.065 152.934)",
        warning: "oklch(82.8% 0.189 84.429)",
        "warning-foreground": "oklch(27.9% 0.077 45.635)",
        "channel-1": "oklch(0.80 0.12 72)",
        "channel-2": "oklch(0.78 0.09 185)",
        "channel-3": "oklch(0.74 0.12 320)",
        "channel-4": "oklch(0.74 0.11 255)",
        "scope-screen": "oklch(0.15 0.004 80)",
      },
    },
    categories: ["theme"],
    docs: docsUrl("theming"),
  },
  {
    name: "wire",
    type: "registry:lib",
    title: "Wire protocol",
    description:
      "Types, parser and serialiser for the benchcn wire protocol: JSON lines carrying telemetry samples, actuator commands and acknowledgements.",
    files: [{ path: "registry/benchcn/lib/wire.ts", type: "registry:lib" }],
    categories: ["data"],
    docs: docsUrl("wire-protocol"),
  },
  {
    name: "ring-buffer",
    type: "registry:lib",
    title: "Ring buffer",
    description:
      "Fixed-capacity typed-array ring buffer for high-rate samples, with time-windowed reads for scopes and strip charts.",
    files: [{ path: "registry/benchcn/lib/ring-buffer.ts", type: "registry:lib" }],
    categories: ["data"],
    docs: docsUrl("hooks/use-ring-buffer"),
  },
  {
    name: "mock-device",
    type: "registry:lib",
    title: "Mock device",
    description:
      "Deterministic simulated bench device: slow sensors, roll and pitch from an inertial sensor, waveform channels, a thermal array, a small CAN bus, I2C traffic and an address scan, a relay with acknowledgement latency and occasional faults. Powers every demo.",
    files: [{ path: "registry/benchcn/lib/mock-device.ts", type: "registry:lib" }],
    registryDependencies: [`${ns}/wire`, `${ns}/can`],
    categories: ["data"],
    docs: docsUrl("data-sources"),
  },
  {
    name: "instrument",
    type: "registry:lib",
    title: "Instrument chrome",
    description:
      "Shared bezel, engraved labels, numeric readouts, the key press and status badge the controls share, channel colour tokens and the reduced-motion hook used by every benchcn instrument.",
    files: [{ path: "registry/benchcn/lib/instrument.tsx", type: "registry:lib" }],
    registryDependencies: [`${ns}/tokens`],
    css: {
      "@keyframes benchcn-confirm": {
        "40%": { scale: "1.8" },
      },
    },
    categories: ["data"],
    docs: docsUrl("theming"),
  },
  {
    name: "units",
    type: "registry:lib",
    title: "Units",
    description:
      "Engineering notation (250 µs, 1.00 kHz) and 1-2-5 knob stepping for timebases and ranges.",
    files: [{ path: "registry/benchcn/lib/units.ts", type: "registry:lib" }],
    categories: ["data"],
    docs: docsUrl("hooks"),
  },
  {
    name: "spectrum-math",
    type: "registry:lib",
    title: "Spectrum maths",
    description:
      "FFT maths shared by the spectrum analyzer and the spectrogram: a radix-2 FFT, cosine-sum windows, power averaging, peak search, THD, SNR and SINAD, and linear and log frequency axes with round ticks.",
    files: [{ path: "registry/benchcn/lib/spectrum-math.ts", type: "registry:lib" }],
    categories: ["data"],
    docs: docsUrl("components/spectrum-analyzer"),
  },
  {
    name: "color-maps",
    type: "registry:lib",
    title: "Colour maps",
    description:
      "Inferno and viridis colour maps shared by the spectrogram and the thermal grid, your own stops as hex colours, and the 256-entry lookup table a value is painted through.",
    files: [{ path: "registry/benchcn/lib/color-maps.ts", type: "registry:lib" }],
    categories: ["data"],
    docs: docsUrl("components/spectrogram"),
  },
  {
    name: "can",
    type: "registry:lib",
    title: "CAN frames",
    description:
      "Classic CAN frames as a browser receives them: a frame type, a bus that counts every identifier, times its period and remembers which bytes changed, a filter by identifier or name, and an slcan (Lawicel ASCII) line parser, encoder and stream reader for serial CAN adapters such as the CANable.",
    files: [
      { path: "registry/benchcn/lib/can.ts", type: "registry:lib" },
      { path: "registry/benchcn/lib/slcan.ts", type: "registry:lib" },
    ],
    categories: ["data"],
    docs: docsUrl("components/can-monitor"),
  },
  {
    name: "use-canvas",
    type: "registry:hook",
    title: "useCanvas",
    description:
      "Device-pixel-ratio aware canvas sizing with a frame loop that pauses offscreen and respects reduced motion.",
    files: [{ path: "registry/benchcn/hooks/use-canvas.ts", type: "registry:hook" }],
    categories: ["data"],
    docs: docsUrl("hooks"),
  },
  {
    name: "actuator",
    type: "registry:lib",
    title: "Actuator tracker",
    description:
      "Follows a command through acknowledgement, timeout and fail-safe so UI can show commanded versus confirmed state.",
    files: [{ path: "registry/benchcn/lib/actuator.ts", type: "registry:lib" }],
    categories: ["data"],
    docs: docsUrl("components/actuator-control"),
  },
  {
    name: "emergency-stop",
    type: "registry:ui",
    title: "Emergency stop",
    description:
      "Software stop for robots and machines: engages on the first touch, latches, reports Stopped only once the device acknowledges, and needs a second deliberate press to reset. Not a substitute for a hardwired e-stop.",
    files: [{ path: "registry/benchcn/ui/emergency-stop/emergency-stop.tsx", type: "registry:ui" }],
    registryDependencies: ["button", `${ns}/tokens`, `${ns}/instrument`, `${ns}/actuator`],
    categories: ["controls"],
    docs: docsUrl("components/emergency-stop"),
  },
  {
    name: "joystick",
    type: "registry:ui",
    title: "Joystick",
    description:
      "Virtual joystick for robot teleoperation from a touch pad, WASD or arrow keys, or a gamepad's left stick: sends at a fixed rate while held and a single zero the moment input stops.",
    files: [{ path: "registry/benchcn/ui/joystick/joystick.tsx", type: "registry:ui" }],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`],
    categories: ["controls"],
    docs: docsUrl("components/joystick"),
  },
  {
    name: "odometry-plot",
    type: "registry:ui",
    title: "Odometry plot",
    description:
      "A robot's driven path and heading on a square grid in real units, fitting the view to the path, with a hook that records the trail from any source's pose channels.",
    files: [
      { path: "registry/benchcn/ui/odometry-plot/odometry-plot.tsx", type: "registry:ui" },
      { path: "registry/benchcn/hooks/use-pose-trail.ts", type: "registry:hook" },
    ],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`, `${ns}/source-store`],
    categories: ["readouts"],
    docs: docsUrl("components/odometry-plot"),
  },
  {
    name: "attitude-indicator",
    type: "registry:ui",
    title: "Attitude indicator",
    description:
      "Artificial horizon for roll and pitch from an inertial sensor on a robot, drone or gimbal: a horizon that rolls and pitches behind a fixed aircraft reference, a pitch scale, a roll scale with a pointer, both angles as text, and switches for a sensor that counts an axis the other way.",
    files: [
      {
        path: "registry/benchcn/ui/attitude-indicator/attitude-indicator.tsx",
        type: "registry:ui",
      },
      { path: "registry/benchcn/lib/attitude.ts", type: "registry:lib" },
    ],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`],
    categories: ["readouts"],
    docs: docsUrl("components/attitude-indicator"),
  },
  {
    name: "compass",
    type: "registry:ui",
    title: "Compass",
    description:
      "Heading display for a robot, drone, rover or wind vane: a card that turns under a fixed lubber line and always takes the short way round, the heading as three digits with its compass point, and an optional target drawn as a marker on the card with the turn to reach it.",
    files: [
      { path: "registry/benchcn/ui/compass/compass.tsx", type: "registry:ui" },
      { path: "registry/benchcn/lib/compass.ts", type: "registry:lib" },
    ],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`],
    categories: ["readouts"],
    docs: docsUrl("components/compass"),
  },
  {
    name: "setpoint-input",
    type: "registry:ui",
    title: "Setpoint input",
    description:
      "Numeric setpoint for heaters, motors and pumps: edits stay a draft until applied, out-of-range values are blocked, large changes can ask twice, and the acknowledged value shows next to the commanded one with latency, timeout and fail-safe.",
    files: [{ path: "registry/benchcn/ui/setpoint-input/setpoint-input.tsx", type: "registry:ui" }],
    registryDependencies: ["button", `${ns}/tokens`, `${ns}/instrument`, `${ns}/actuator`],
    categories: ["controls"],
    docs: docsUrl("components/setpoint-input"),
  },
  {
    name: "source-store",
    type: "registry:lib",
    title: "Source store",
    description:
      "Turns any transport that speaks the wire protocol into one subscribable snapshot: readings, histories, logs and actuators tracked through their acknowledgements.",
    files: [{ path: "registry/benchcn/lib/source-store.ts", type: "registry:lib" }],
    registryDependencies: [`${ns}/actuator`, `${ns}/wire`],
    categories: ["data"],
    docs: docsUrl("hooks"),
  },
  {
    name: "use-mock-device",
    type: "registry:hook",
    title: "useMockDevice",
    description:
      "React binding for the mock device: live readings, histories, logs, tracked actuators and a command helper. Swap for a real source when the hardware is ready.",
    files: [{ path: "registry/benchcn/hooks/use-mock-device.ts", type: "registry:hook" }],
    registryDependencies: [`${ns}/mock-device`, `${ns}/source-store`],
    categories: ["data"],
    docs: docsUrl("hooks/use-mock-device"),
  },
  {
    name: "use-websocket-source",
    type: "registry:hook",
    title: "useWebSocketSource",
    description:
      "WebSocket source speaking the wire protocol, with reconnect and backoff, returning the same snapshot as the mock device.",
    files: [{ path: "registry/benchcn/hooks/use-websocket-source.ts", type: "registry:hook" }],
    registryDependencies: [`${ns}/source-store`],
    categories: ["data"],
    docs: docsUrl("hooks/use-websocket-source"),
  },
  {
    name: "use-serial-source",
    type: "registry:hook",
    title: "useSerialSource",
    description:
      "Web Serial source for a board on USB, opened from a user gesture, returning the same snapshot as the mock device.",
    files: [{ path: "registry/benchcn/hooks/use-serial-source.ts", type: "registry:hook" }],
    registryDependencies: [`${ns}/source-store`, `${ns}/use-websocket-source`],
    categories: ["data"],
    docs: docsUrl("hooks/use-serial-source"),
  },
  {
    name: "topic-source",
    type: "registry:lib",
    title: "Topic source",
    description:
      "Shared by robot sources: maps topics to channels and confirms a command only when the robot reports it back on a state topic.",
    files: [{ path: "registry/benchcn/lib/topic-source.ts", type: "registry:lib" }],
    registryDependencies: [`${ns}/wire`],
    categories: ["data"],
    docs: docsUrl("hooks"),
  },
  {
    name: "msgpack",
    type: "registry:lib",
    title: "MessagePack",
    description:
      "Decoder and writer for the MessagePack subset NetworkTables 4 uses: nil, booleans, integers to 64 bits, floats, strings, binary, arrays and maps.",
    files: [{ path: "registry/benchcn/lib/msgpack.ts", type: "registry:lib" }],
    categories: ["data"],
    docs: docsUrl("hooks/use-nt4-source"),
  },
  {
    name: "rosbridge",
    type: "registry:lib",
    title: "rosbridge protocol",
    description:
      "rosbridge v2 protocol session: subscribe, advertise and publish ops mapped onto benchcn channels, with field paths into ROS messages.",
    files: [{ path: "registry/benchcn/lib/rosbridge.ts", type: "registry:lib" }],
    registryDependencies: [`${ns}/topic-source`, `${ns}/wire`],
    categories: ["data"],
    docs: docsUrl("hooks/use-rosbridge-source"),
  },
  {
    name: "nt4",
    type: "registry:lib",
    title: "NetworkTables 4 protocol",
    description:
      "NetworkTables 4.1 session: JSON announce, publish and subscribe, MessagePack values and time sync, mapped onto benchcn channels.",
    files: [{ path: "registry/benchcn/lib/nt4.ts", type: "registry:lib" }],
    registryDependencies: [`${ns}/msgpack`, `${ns}/topic-source`, `${ns}/wire`],
    categories: ["data"],
    docs: docsUrl("hooks/use-nt4-source"),
  },
  {
    name: "use-rosbridge-source",
    type: "registry:hook",
    title: "useRosbridgeSource",
    description:
      "ROS 2 topics over a rosbridge WebSocket as a source: readings from subscriptions, commands as publishes, confirmed only by a state topic.",
    files: [{ path: "registry/benchcn/hooks/use-rosbridge-source.ts", type: "registry:hook" }],
    registryDependencies: [
      `${ns}/rosbridge`,
      `${ns}/source-store`,
      `${ns}/topic-source`,
      `${ns}/use-websocket-source`,
    ],
    categories: ["data"],
    docs: docsUrl("hooks/use-rosbridge-source"),
  },
  {
    name: "use-nt4-source",
    type: "registry:hook",
    title: "useNt4Source",
    description:
      "FIRST NetworkTables 4 as a source: readings from subscribed topics, commands as published values, confirmed only by a state topic.",
    files: [{ path: "registry/benchcn/hooks/use-nt4-source.ts", type: "registry:hook" }],
    registryDependencies: [
      `${ns}/nt4`,
      `${ns}/source-store`,
      `${ns}/topic-source`,
      `${ns}/use-websocket-source`,
    ],
    categories: ["data"],
    docs: docsUrl("hooks/use-nt4-source"),
  },
  {
    name: "use-ring-buffer",
    type: "registry:hook",
    title: "useRingBuffer",
    description:
      "Fills a ring buffer with one channel's samples and blocks from a source so scopes can read it every frame without React state.",
    files: [{ path: "registry/benchcn/hooks/use-ring-buffer.ts", type: "registry:hook" }],
    registryDependencies: [`${ns}/ring-buffer`, `${ns}/source-store`],
    categories: ["data"],
    docs: docsUrl("hooks/use-ring-buffer"),
  },
  {
    name: "decoders",
    type: "registry:lib",
    title: "Protocol decoders",
    description:
      "Pure I2C, SPI, UART and Modbus RTU decoders with matching encoders: logic levels in, frames out, and back again for tests and demos.",
    files: [
      { path: "registry/benchcn/lib/decoders/i2c.ts", type: "registry:lib" },
      { path: "registry/benchcn/lib/decoders/spi.ts", type: "registry:lib" },
      { path: "registry/benchcn/lib/decoders/uart.ts", type: "registry:lib" },
      { path: "registry/benchcn/lib/decoders/modbus.ts", type: "registry:lib" },
    ],
    categories: ["data"],
    docs: docsUrl("hooks/decoders"),
  },
  {
    name: "oscilloscope",
    type: "registry:ui",
    title: "Oscilloscope",
    description:
      "Working oscilloscope for analog waveforms: edge trigger with hysteresis, timebase and volts per division, phosphor persistence, time and voltage cursors, and live frequency, period, Vpp, Vrms and mean measurements.",
    files: [
      { path: "registry/benchcn/ui/oscilloscope/oscilloscope.tsx", type: "registry:ui" },
      { path: "registry/benchcn/lib/scope-math.ts", type: "registry:lib" },
    ],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`, `${ns}/units`, `${ns}/use-canvas`],
    categories: ["signals"],
    docs: docsUrl("components/oscilloscope"),
  },
  {
    name: "spectrum-analyzer",
    type: "registry:ui",
    title: "Spectrum analyzer",
    description:
      "Working FFT spectrum analyzer for sampled waveforms: Hann, Blackman-Harris and flat top windows, power averaging and max hold, a linear or log frequency axis that zooms into a dragged band, a peak or manual marker, a peak table, and live THD, SNR and SINAD measurements.",
    files: [
      {
        path: "registry/benchcn/ui/spectrum-analyzer/spectrum-analyzer.tsx",
        type: "registry:ui",
      },
    ],
    registryDependencies: [
      "button",
      `${ns}/tokens`,
      `${ns}/instrument`,
      `${ns}/units`,
      `${ns}/use-canvas`,
      `${ns}/spectrum-math`,
    ],
    categories: ["signals"],
    docs: docsUrl("components/spectrum-analyzer"),
  },
  {
    name: "spectrogram",
    type: "registry:ui",
    title: "Spectrogram",
    description:
      "Working spectrogram for sampled waveforms: a waterfall of FFT sweeps with the newest on top or with time running across, viridis and inferno colour maps or your own, a linear or log frequency axis, a time axis, a colour scale in decibels, and a cursor that reads frequency, time and level.",
    files: [
      { path: "registry/benchcn/ui/spectrogram/spectrogram.tsx", type: "registry:ui" },
      { path: "registry/benchcn/lib/spectrogram-math.ts", type: "registry:lib" },
    ],
    registryDependencies: [
      `${ns}/tokens`,
      `${ns}/instrument`,
      `${ns}/units`,
      `${ns}/use-canvas`,
      `${ns}/spectrum-math`,
      `${ns}/color-maps`,
    ],
    categories: ["signals"],
    docs: docsUrl("components/spectrogram"),
  },
  {
    name: "thermal-grid",
    type: "registry:ui",
    title: "Thermal grid",
    description:
      "Live heatmap for thermal array sensors such as the 8x8 AMG8833 and the 32x24 MLX90640: hard cells or smooth interpolation, inferno and viridis colour maps or your own, a fixed or automatic colour range, minimum, maximum and mean readouts, a mark on the hottest cell, and a cursor that reads any cell by pointer or keyboard.",
    files: [
      { path: "registry/benchcn/ui/thermal-grid/thermal-grid.tsx", type: "registry:ui" },
      { path: "registry/benchcn/lib/thermal-math.ts", type: "registry:lib" },
    ],
    registryDependencies: [
      `${ns}/tokens`,
      `${ns}/instrument`,
      `${ns}/use-canvas`,
      `${ns}/color-maps`,
    ],
    categories: ["readouts"],
    docs: docsUrl("components/thermal-grid"),
  },
  {
    name: "logic-analyzer",
    type: "registry:ui",
    title: "Logic analyzer",
    description:
      "Digital lanes with zoom, pan, a time ruler and in-place I2C, SPI, UART and Modbus RTU decode: addresses, bytes, acks, CRCs and errors drawn over the data lane, with a clickable transaction list.",
    files: [
      { path: "registry/benchcn/ui/logic-analyzer/logic-analyzer.tsx", type: "registry:ui" },
      { path: "registry/benchcn/lib/logic-decode.ts", type: "registry:lib" },
    ],
    registryDependencies: [
      "button",
      `${ns}/tokens`,
      `${ns}/instrument`,
      `${ns}/units`,
      `${ns}/use-canvas`,
      `${ns}/decoders`,
    ],
    categories: ["signals"],
    docs: docsUrl("components/logic-analyzer"),
  },
  {
    name: "status-led",
    type: "registry:ui",
    title: "Status LED",
    description:
      "Panel LED with physical colour presets, on and off states, and blink, pulse or heartbeat patterns that stop under reduced motion.",
    files: [{ path: "registry/benchcn/ui/status-led/status-led.tsx", type: "registry:ui" }],
    css: {
      "@keyframes benchcn-blink": {
        "0%, 49%": { opacity: "1" },
        "50%, 100%": { opacity: "0.12" },
      },
      "@keyframes benchcn-pulse": {
        "0%, 100%": { opacity: "1" },
        "50%": { opacity: "0.25" },
      },
      "@keyframes benchcn-heartbeat": {
        "0%, 28%, 100%": { opacity: "0.15" },
        "6%, 18%": { opacity: "1" },
      },
    },
    categories: ["displays"],
    docs: docsUrl("components/status-led"),
  },
  {
    name: "seven-segment",
    type: "registry:ui",
    title: "Seven-segment display",
    description:
      "SVG seven-segment readout with real segment geometry, faint unlit segments, decimals, colons, minus and a few letters, in physical colours.",
    files: [{ path: "registry/benchcn/ui/seven-segment/seven-segment.tsx", type: "registry:ui" }],
    categories: ["displays"],
    docs: docsUrl("components/seven-segment"),
  },
  {
    name: "sensor-tile",
    type: "registry:ui",
    title: "Sensor tile",
    description:
      "One reading with unit, a state derived from thresholds, a range bar, a sparkline and automatic stale detection when samples stop.",
    files: [{ path: "registry/benchcn/ui/sensor-tile/sensor-tile.tsx", type: "registry:ui" }],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`],
    categories: ["readouts"],
    docs: docsUrl("components/sensor-tile"),
  },
  {
    name: "range-bar",
    type: "registry:ui",
    title: "Range bar",
    description:
      "High-performance HMI analog indicator: grey normal band, colour only past a limit, solid and hollow setpoint triangles for confirmed and commanded, recent spread, off-scale pins, horizontal or vertical.",
    files: [{ path: "registry/benchcn/ui/range-bar/range-bar.tsx", type: "registry:ui" }],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`],
    categories: ["readouts"],
    docs: docsUrl("components/range-bar"),
  },
  {
    name: "battery-indicator",
    type: "registry:ui",
    title: "Battery indicator",
    description:
      "Battery glyph and percentage from a pack voltage or a percent, with a discharge curve option, low and critical limits, a charging bolt and grey until the charge runs low.",
    files: [
      {
        path: "registry/benchcn/ui/battery-indicator/battery-indicator.tsx",
        type: "registry:ui",
      },
      { path: "registry/benchcn/lib/battery.ts", type: "registry:lib" },
    ],
    registryDependencies: [`${ns}/tokens`],
    categories: ["readouts"],
    docs: docsUrl("components/battery-indicator"),
  },
  {
    name: "signal-strength",
    type: "registry:ui",
    title: "Signal strength",
    description:
      "Signal bars from an RSSI in dBm or a 0 to 100 quality, with configurable bar thresholds that default to Android's Wi-Fi levels.",
    files: [
      { path: "registry/benchcn/ui/signal-strength/signal-strength.tsx", type: "registry:ui" },
      { path: "registry/benchcn/lib/signal-bars.ts", type: "registry:lib" },
    ],
    registryDependencies: [`${ns}/tokens`],
    categories: ["readouts"],
    docs: docsUrl("components/signal-strength"),
  },
  {
    name: "connection-status",
    type: "registry:ui",
    title: "Connection status",
    description:
      "A data source's link state in one line: connected, connecting with the attempt count, disconnected or error, and stale when an open link stops sending.",
    files: [
      {
        path: "registry/benchcn/ui/connection-status/connection-status.tsx",
        type: "registry:ui",
      },
      { path: "registry/benchcn/lib/connection.ts", type: "registry:lib" },
    ],
    registryDependencies: [`${ns}/tokens`],
    categories: ["readouts"],
    docs: docsUrl("components/connection-status"),
  },
  {
    name: "meter-readout",
    type: "registry:ui",
    title: "Meter readout",
    description:
      "Bench multimeter face: seven-segment reading, Hold that freezes the display while recording continues, and min, max and average since reset.",
    files: [{ path: "registry/benchcn/ui/meter-readout/meter-readout.tsx", type: "registry:ui" }],
    registryDependencies: ["button", `${ns}/tokens`, `${ns}/instrument`, `${ns}/seven-segment`],
    categories: ["readouts"],
    docs: docsUrl("components/meter-readout"),
  },
  {
    name: "alarm-list",
    type: "registry:ui",
    title: "Alarm list",
    description:
      "Alarm summary with acknowledgement and shelving: rules with deadband and signal-lost detection raise alarms from any source, the most urgent unacknowledged alarm sits on top, and cleared alarms stay until acknowledged.",
    files: [
      { path: "registry/benchcn/ui/alarm-list/alarm-list.tsx", type: "registry:ui" },
      { path: "registry/benchcn/hooks/use-alarms.ts", type: "registry:hook" },
      { path: "registry/benchcn/lib/alarms.ts", type: "registry:lib" },
    ],
    registryDependencies: ["button", `${ns}/tokens`, `${ns}/instrument`, `${ns}/source-store`],
    categories: ["readouts"],
    docs: docsUrl("components/alarm-list"),
  },
  {
    name: "strip-chart",
    type: "registry:ui",
    title: "Strip chart",
    description:
      "Rolling multi-series trend for slow channels: time axis, overlay or stacked lanes by unit, pause, hover readout, line breaks where samples stopped, and CSV export of everything recorded.",
    files: [
      { path: "registry/benchcn/ui/strip-chart/strip-chart.tsx", type: "registry:ui" },
      { path: "registry/benchcn/hooks/use-strip-series.ts", type: "registry:hook" },
      { path: "registry/benchcn/lib/strip-math.ts", type: "registry:lib" },
    ],
    registryDependencies: [
      "button",
      `${ns}/tokens`,
      `${ns}/instrument`,
      `${ns}/use-canvas`,
      `${ns}/source-store`,
    ],
    categories: ["signals"],
    docs: docsUrl("components/strip-chart"),
  },
  {
    name: "character-lcd",
    type: "registry:ui",
    title: "Character LCD",
    description:
      "HD44780-style character LCD drawn pixel for pixel from the A00 character ROM, with module colour presets, backlight, cursor and custom glyphs.",
    files: [{ path: "registry/benchcn/ui/character-lcd/character-lcd.tsx", type: "registry:ui" }],
    registryDependencies: [`${ns}/status-led`, `${ns}/hd44780-rom`],
    categories: ["displays"],
    docs: docsUrl("components/character-lcd"),
  },
  {
    name: "hd44780-rom",
    type: "registry:lib",
    title: "HD44780 character ROM",
    description:
      "The HD44780U A00 character set as 5x8 bitmaps, shared by the character LCD and the bitmap text drawing.",
    files: [{ path: "registry/benchcn/lib/hd44780-rom.ts", type: "registry:lib" }],
    categories: ["data"],
    docs: docsUrl("components/character-lcd"),
  },
  {
    name: "bitmap",
    type: "registry:lib",
    title: "Bitmap",
    description:
      "One-bit framebuffer with pixel, line, rectangle and 5x8 text drawing, plus conversion to and from SSD1306 display RAM.",
    files: [{ path: "registry/benchcn/lib/bitmap.ts", type: "registry:lib" }],
    registryDependencies: [`${ns}/hd44780-rom`],
    categories: ["data"],
    docs: docsUrl("components/oled-display"),
  },
  {
    name: "oled-display",
    type: "registry:ui",
    title: "OLED display",
    description:
      "Monochrome OLED module such as a 128x64 SSD1306, drawn pixel for pixel from a one-bit bitmap or from the raw display RAM a driver sends, in white, blue or two-colour.",
    files: [{ path: "registry/benchcn/ui/oled-display/oled-display.tsx", type: "registry:ui" }],
    registryDependencies: [`${ns}/instrument`, `${ns}/use-canvas`, `${ns}/bitmap`],
    categories: ["displays"],
    docs: docsUrl("components/oled-display"),
  },
  {
    name: "led-matrix",
    type: "registry:ui",
    title: "LED matrix",
    description:
      "Dot-matrix LED panel of chained 8x8 modules that shows a bitmap or text, scrolling the text when it is wider than the panel.",
    files: [{ path: "registry/benchcn/ui/led-matrix/led-matrix.tsx", type: "registry:ui" }],
    registryDependencies: [`${ns}/instrument`, `${ns}/status-led`, `${ns}/bitmap`],
    categories: ["displays"],
    docs: docsUrl("components/led-matrix"),
  },
  {
    name: "led-bar",
    type: "registry:ui",
    title: "LED bar",
    description:
      "Segmented LED bar graph for a coarse level, with bar and dot modes and warning and alarm segments in fixed amber and red.",
    files: [
      { path: "registry/benchcn/ui/led-bar/led-bar.tsx", type: "registry:ui" },
      { path: "registry/benchcn/lib/led-segments.ts", type: "registry:lib" },
    ],
    registryDependencies: [`${ns}/status-led`],
    categories: ["displays"],
    docs: docsUrl("components/led-bar"),
  },
  {
    name: "serial-console",
    type: "registry:ui",
    title: "Serial console",
    description:
      "Device logs and a command line in one panel: levels, timestamps, follow mode that pauses when you scroll up, and command history.",
    files: [{ path: "registry/benchcn/ui/serial-console/serial-console.tsx", type: "registry:ui" }],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`, `${ns}/wire`],
    categories: ["comms"],
    docs: docsUrl("components/serial-console"),
  },
  {
    name: "can-monitor",
    type: "registry:ui",
    title: "CAN monitor",
    description:
      "Live CAN bus monitor for whole frames from an slcan USB adapter or a microcontroller bridge: one row for every identifier with its newest bytes, the bytes that just changed marked, its period and count, a trace of frames in arrival order, pause, clear, a filter by identifier or name, and names for known identifiers.",
    files: [{ path: "registry/benchcn/ui/can-monitor/can-monitor.tsx", type: "registry:ui" }],
    registryDependencies: [
      "button",
      "input",
      "tabs",
      `${ns}/tokens`,
      `${ns}/instrument`,
      `${ns}/can`,
    ],
    categories: ["comms"],
    docs: docsUrl("components/can-monitor"),
  },
  {
    name: "i2c-scanner",
    type: "registry:ui",
    title: "I2C scanner",
    description:
      "I2C address scan checked against the parts you wired: a map of all 128 addresses, a row for each part that answered, went missing, answered at another address it can be strapped to, or was not expected, address clashes, a stuck bus, and a parser for i2cdetect and Arduino i2c_scanner output.",
    files: [
      { path: "registry/benchcn/ui/i2c-scanner/i2c-scanner.tsx", type: "registry:ui" },
      { path: "registry/benchcn/lib/i2c-scan.ts", type: "registry:lib" },
    ],
    registryDependencies: ["button", `${ns}/tokens`, `${ns}/instrument`],
    categories: ["comms"],
    docs: docsUrl("components/i2c-scanner"),
  },
  {
    name: "boards",
    type: "registry:lib",
    title: "Board pinouts",
    description:
      "Typed pinout data for the Raspberry Pi 40-pin header, Raspberry Pi Pico, ESP32-DevKitC V4 and Arduino UNO R3, each citing the official document it was typed from.",
    files: [
      {
        path: "registry/benchcn/boards/types.ts",
        type: "registry:lib",
        target: "lib/boards/types.ts",
      },
      {
        path: "registry/benchcn/boards/index.ts",
        type: "registry:lib",
        target: "lib/boards/index.ts",
      },
      {
        path: "registry/benchcn/boards/raspberry-pi-40pin.ts",
        type: "registry:lib",
        target: "lib/boards/raspberry-pi-40pin.ts",
      },
      {
        path: "registry/benchcn/boards/raspberry-pi-pico.ts",
        type: "registry:lib",
        target: "lib/boards/raspberry-pi-pico.ts",
      },
      {
        path: "registry/benchcn/boards/esp32-devkitc-v4.ts",
        type: "registry:lib",
        target: "lib/boards/esp32-devkitc-v4.ts",
      },
      {
        path: "registry/benchcn/boards/arduino-uno-r3.ts",
        type: "registry:lib",
        target: "lib/boards/arduino-uno-r3.ts",
      },
    ],
    categories: ["board"],
    docs: docsUrl("components/pinout-header"),
  },
  {
    name: "pinout",
    type: "registry:lib",
    title: "Pinout logic",
    description:
      "Wiring assignments for a board, the physical arrangement of its header pins, and conflict detection: two parts on one pin, a bus role on two pins, a signal on a power pin, a part above the board logic level.",
    files: [{ path: "registry/benchcn/lib/pinout.ts", type: "registry:lib" }],
    registryDependencies: [`${ns}/boards`],
    categories: ["board"],
    docs: docsUrl("components/pinout-header"),
  },
  {
    name: "pinout-header",
    type: "registry:ui",
    title: "Pinout header",
    description:
      "Board pinout diagram from typed data with an official source, with your wiring drawn on top and pin, bus-role and reserved-pin conflicts called out.",
    files: [{ path: "registry/benchcn/ui/pinout-header/pinout-header.tsx", type: "registry:ui" }],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`, `${ns}/boards`, `${ns}/pinout`],
    categories: ["board"],
    docs: docsUrl("components/pinout-header"),
  },
  {
    name: "wiring-table",
    type: "registry:ui",
    title: "Wiring table",
    description:
      "Board wiring as a table, one row per wire from the same assignments as the pinout header, with conflicts on the affected rows, Markdown copy and CSV download.",
    files: [
      { path: "registry/benchcn/ui/wiring-table/wiring-table.tsx", type: "registry:ui" },
      { path: "registry/benchcn/lib/wiring.ts", type: "registry:lib" },
    ],
    registryDependencies: [
      "button",
      `${ns}/tokens`,
      `${ns}/instrument`,
      `${ns}/boards`,
      `${ns}/pinout`,
    ],
    categories: ["board"],
    docs: docsUrl("components/wiring-table"),
  },
  {
    name: "bitfield-diagram",
    type: "registry:ui",
    title: "Bitfield diagram",
    description:
      "Register bit layout with named fields, reserved bits hatched, the current value decoded per field, and clickable bits for editing a register.",
    files: [
      { path: "registry/benchcn/ui/bitfield-diagram/bitfield-diagram.tsx", type: "registry:ui" },
      { path: "registry/benchcn/lib/bitfield.ts", type: "registry:lib" },
    ],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`],
    categories: ["board"],
    docs: docsUrl("components/bitfield-diagram"),
  },
  {
    name: "timing-diagram",
    type: "registry:ui",
    title: "Timing diagram",
    description:
      "Datasheet-style timing figures from WaveJSON-like signal strings: clocks, levels, buses with labels, unknown and high-impedance states.",
    files: [
      { path: "registry/benchcn/ui/timing-diagram/timing-diagram.tsx", type: "registry:ui" },
      { path: "registry/benchcn/lib/wavejson.ts", type: "registry:lib" },
    ],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`],
    categories: ["board"],
    docs: docsUrl("components/timing-diagram"),
  },
  {
    name: "plant-monitor",
    type: "registry:block",
    title: "Plant monitor",
    description:
      "Complete plant dashboard block: soil, climate and light tiles, a pump with commanded-versus-confirmed state, a status LCD, link LEDs and a console, with a kiosk layout for 800x480 screens.",
    files: [
      {
        path: "registry/benchcn/blocks/plant-monitor/plant-monitor.tsx",
        type: "registry:component",
      },
    ],
    registryDependencies: [
      `${ns}/use-mock-device`,
      `${ns}/sensor-tile`,
      `${ns}/actuator-control`,
      `${ns}/character-lcd`,
      `${ns}/serial-console`,
      `${ns}/status-led`,
    ],
    categories: ["blocks"],
    docs: docsUrl("blocks/plant-monitor"),
  },
  {
    name: "power-bench",
    type: "registry:block",
    title: "Power bench",
    description:
      "Bench supply dashboard block: voltage and current-limit setpoints confirmed by the device, a held output switch, readback with CV/CC mode, a meter at the load, a trend and the log, with a kiosk layout for 800x480 screens.",
    files: [
      { path: "registry/benchcn/blocks/power-bench/power-bench.tsx", type: "registry:component" },
    ],
    registryDependencies: [
      `${ns}/use-mock-device`,
      `${ns}/setpoint-input`,
      `${ns}/actuator-control`,
      `${ns}/meter-readout`,
      `${ns}/seven-segment`,
      `${ns}/strip-chart`,
      `${ns}/serial-console`,
      `${ns}/status-led`,
    ],
    categories: ["blocks"],
    docs: docsUrl("blocks/power-bench"),
  },
  {
    name: "robot",
    type: "registry:block",
    title: "Robot",
    description:
      "Teleoperated robot dashboard block: an e-stop that wins over everything, a drive that must be enabled on purpose, a joystick that streams only while the drive is confirmed, odometry, a compass, battery, alarms, motion trend and the log, with a kiosk layout for 800x480 screens.",
    files: [{ path: "registry/benchcn/blocks/robot/robot.tsx", type: "registry:component" }],
    registryDependencies: [
      `${ns}/use-mock-device`,
      `${ns}/wire`,
      `${ns}/emergency-stop`,
      `${ns}/joystick`,
      `${ns}/odometry-plot`,
      `${ns}/compass`,
      `${ns}/actuator-control`,
      `${ns}/alarm-list`,
      `${ns}/battery-indicator`,
      `${ns}/connection-status`,
      `${ns}/strip-chart`,
      `${ns}/serial-console`,
      `${ns}/status-led`,
    ],
    categories: ["blocks"],
    docs: docsUrl("blocks/robot"),
  },
  {
    name: "printer",
    type: "registry:block",
    title: "3D printer",
    description:
      "3D printer dashboard block: an e-stop that ends the job and switches both heaters off, a job that is started on purpose and can be paused, hotend and bed targets beside what they read, the part fan, a jog pad the device refuses while it prints, a held extrude, a temperature trend and the log, with a kiosk layout for 800x480 screens.",
    files: [{ path: "registry/benchcn/blocks/printer/printer.tsx", type: "registry:component" }],
    registryDependencies: [
      "progress",
      `${ns}/use-mock-device`,
      `${ns}/wire`,
      `${ns}/emergency-stop`,
      `${ns}/actuator-control`,
      `${ns}/setpoint-input`,
      `${ns}/pwm-slider`,
      `${ns}/d-pad`,
      `${ns}/momentary-button`,
      `${ns}/connection-status`,
      `${ns}/strip-chart`,
      `${ns}/serial-console`,
      `${ns}/status-led`,
    ],
    categories: ["blocks"],
    docs: docsUrl("blocks/printer"),
  },
  {
    name: "signal-analyzer",
    type: "registry:block",
    title: "Signal analyzer",
    description:
      "Signal dashboard block: one sampled input on a triggered oscilloscope, a spectrum analyzer and a waterfall, all reading the same samples and held by one Run and Stop, with a kiosk layout for 800x480 screens.",
    files: [
      {
        path: "registry/benchcn/blocks/signal-analyzer/signal-analyzer.tsx",
        type: "registry:component",
      },
    ],
    registryDependencies: [
      "button",
      `${ns}/mock-device`,
      `${ns}/source-store`,
      `${ns}/use-ring-buffer`,
      `${ns}/instrument`,
      `${ns}/units`,
      `${ns}/spectrum-math`,
      `${ns}/oscilloscope`,
      `${ns}/spectrum-analyzer`,
      `${ns}/spectrogram`,
    ],
    categories: ["blocks"],
    docs: docsUrl("blocks/signal-analyzer"),
  },
  {
    name: "thermal-camera",
    type: "registry:block",
    title: "Thermal camera",
    description:
      "Thermal camera dashboard block: the picture from a thermal array sensor with its colour scale and a cursor, the hottest reading on a tile that warns and alarms, and a trend of the hottest, mean and coldest cell, all held by one Run and Stop, with a kiosk layout for 800x480 screens.",
    files: [
      {
        path: "registry/benchcn/blocks/thermal-camera/thermal-camera.tsx",
        type: "registry:component",
      },
    ],
    registryDependencies: [
      "button",
      `${ns}/mock-device`,
      `${ns}/source-store`,
      `${ns}/use-ring-buffer`,
      `${ns}/instrument`,
      `${ns}/thermal-grid`,
      `${ns}/sensor-tile`,
      `${ns}/strip-chart`,
    ],
    categories: ["blocks"],
    docs: docsUrl("blocks/thermal-camera"),
  },
  {
    name: "weather-station",
    type: "registry:block",
    title: "Weather station",
    description:
      "Weather dashboard block: seven-segment temperature, climate tiles with sparklines, computed dew point, pressure trend on an LCD, battery, signal and link readouts, and a kiosk layout.",
    files: [
      {
        path: "registry/benchcn/blocks/weather-station/weather-station.tsx",
        type: "registry:component",
      },
    ],
    registryDependencies: [
      `${ns}/use-mock-device`,
      `${ns}/sensor-tile`,
      `${ns}/seven-segment`,
      `${ns}/character-lcd`,
      `${ns}/battery-indicator`,
      `${ns}/signal-strength`,
      `${ns}/connection-status`,
    ],
    categories: ["blocks"],
    docs: docsUrl("blocks/weather-station"),
  },
  {
    name: "actuator-control",
    type: "registry:ui",
    title: "Actuator control",
    description:
      "Press-and-hold switch for relays, pumps and motor enables that shows commanded versus confirmed state, acknowledgement latency, timeout and fail-safe.",
    files: [
      { path: "registry/benchcn/ui/actuator-control/actuator-control.tsx", type: "registry:ui" },
    ],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`, `${ns}/actuator`],
    categories: ["controls"],
    docs: docsUrl("components/actuator-control"),
  },
  {
    name: "stepper",
    type: "registry:lib",
    title: "Step maths",
    description:
      "Step maths for stepped controls: snapping to a grid anchored at min, clamping or wrapping at the ends, and turning pointer travel into whole detents without drift.",
    files: [{ path: "registry/benchcn/lib/stepper.ts", type: "registry:lib" }],
    categories: ["data"],
    docs: docsUrl("components/rotary-encoder"),
  },
  {
    name: "pacing",
    type: "registry:lib",
    title: "Control pacing",
    description:
      "Timing for controls that send while held: a rate limit that ends on the newest value, a settle that waits for input to stop, and a held-key auto-repeat.",
    files: [{ path: "registry/benchcn/lib/pacing.ts", type: "registry:lib" }],
    categories: ["data"],
    docs: docsUrl("components/pwm-slider"),
  },
  {
    name: "rotary-encoder",
    type: "registry:ui",
    title: "Rotary encoder",
    description:
      "Detented knob for a numeric setpoint, turned round its centre by finger or mouse, by wheel or by arrow keys, with step, min, max, optional wrap and a push-button action. Sends one command when turning stops and shows commanded versus confirmed.",
    files: [{ path: "registry/benchcn/ui/rotary-encoder/rotary-encoder.tsx", type: "registry:ui" }],
    registryDependencies: [
      `${ns}/tokens`,
      `${ns}/instrument`,
      `${ns}/actuator`,
      `${ns}/stepper`,
      `${ns}/pacing`,
    ],
    categories: ["controls"],
    docs: docsUrl("components/rotary-encoder"),
  },
  {
    name: "momentary-button",
    type: "registry:ui",
    title: "Momentary button",
    description:
      "Hold-to-run button for a jog, horn or pump prime: on at press, off at release, pointer cancel, blur or a hidden tab so it never sticks on, and shows whether the device confirmed on or is still on.",
    files: [
      { path: "registry/benchcn/ui/momentary-button/momentary-button.tsx", type: "registry:ui" },
    ],
    registryDependencies: [`${ns}/tokens`, `${ns}/instrument`, `${ns}/actuator`],
    categories: ["controls"],
    docs: docsUrl("components/momentary-button"),
  },
  {
    name: "pwm-slider",
    type: "registry:ui",
    title: "PWM slider",
    description:
      "Continuous slider for LED dimming, servo angle or motor duty: streams values at a limited rate while dragging and commits the release value as a tracked setpoint, with commanded versus confirmed.",
    files: [{ path: "registry/benchcn/ui/pwm-slider/pwm-slider.tsx", type: "registry:ui" }],
    registryDependencies: [
      "slider",
      `${ns}/tokens`,
      `${ns}/instrument`,
      `${ns}/actuator`,
      `${ns}/stepper`,
      `${ns}/pacing`,
    ],
    categories: ["controls"],
    docs: docsUrl("components/pwm-slider"),
  },
  {
    name: "d-pad",
    type: "registry:ui",
    title: "D-pad",
    description:
      "Directional pad for stepped jogging of a CNC or printer axis or a camera's pan and tilt: one step per press, repeat while held, arrow keys, a home button and a selectable step size.",
    files: [{ path: "registry/benchcn/ui/d-pad/d-pad.tsx", type: "registry:ui" }],
    registryDependencies: [
      "button",
      `${ns}/tokens`,
      `${ns}/instrument`,
      `${ns}/stepper`,
      `${ns}/pacing`,
    ],
    categories: ["controls"],
    docs: docsUrl("components/d-pad"),
  },
];
