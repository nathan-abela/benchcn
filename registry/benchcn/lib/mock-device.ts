// benchcn.dev · mock-device
// A simulated bench: slow sensors, a relay, a heater, a bench supply, a dimmable LED, a jog stage,
// a small robot and a 3D printer, all with acknowledgement latency, an inertial sensor, waveform
// channels, a thermal array, a CAN bus and log lines, all speaking the wire protocol.
// Deterministic for a given seed, so demos and tests behave the same every run.
import type { CanFrame } from "@/registry/benchcn/lib/can";
import {
  type WireAck,
  type WireChannelInfo,
  type WireCommand,
  type WireMessage,
  type WireSample,
  type WireValue,
  WIRE_VERSION,
} from "@/registry/benchcn/lib/wire";

export type MockDeviceOptions = {
  seed?: number;
  /** Milliseconds between sensor samples. */
  sampleInterval?: number;
  /** Acknowledgement latency range for actuator commands, in milliseconds. */
  ackLatency?: [min: number, max: number];
  /** Probability (0 to 1) that a command is lost and never acknowledged. */
  faultRate?: number;
  /** Injectable clock and scheduler so tests can drive time by hand. */
  now?: () => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
};

export type MockActuatorState = {
  id: string;
  commanded: boolean | number | null;
  confirmed: boolean | number;
  pending: boolean;
};

export type WaveformKind = "sine" | "square" | "triangle" | "sawtooth" | "noise";

export type MockDevice = {
  readonly channels: WireChannelInfo[];
  /** Subscribe to everything the device emits. Returns an unsubscribe function. */
  subscribe(listener: (message: WireMessage) => void): () => void;
  /** Send a command as the dashboard would; acks arrive through `subscribe`. */
  send(command: WireCommand): void;
  start(): void;
  stop(): void;
  readonly running: boolean;
  /** Current sensor readings, keyed by channel id. */
  readings(): Record<string, WireSample>;
  actuator(id: string): MockActuatorState | undefined;
  /** Samples a waveform channel: `n` points starting at `t0` (ms) at `sampleRate` Hz. */
  waveform(ch: string, t0: number, n: number, sampleRate: number): Float32Array;
  /**
   * What a thermal array of `rows` by `columns` sees at `t` (ms): one temperature per cell in
   * degrees Celsius, row by row from the top left.
   */
  thermalFrame(t: number, rows: number, columns: number): Float32Array;
  /**
   * The frames a small CAN bus carried after `from` and up to `to` (both in ms), oldest first.
   * Pass the time of the last call as `from` and no frame is missed or sent twice.
   */
  canFrames(from: number, to: number): CanFrame[];
  /**
   * The addresses that acknowledge a scan of the I2C bus at `t` (ms). The part at 0x40 has a loose
   * wire: it answers in the second half of every ten seconds.
   */
  i2cScan(t: number): { found: number[] };
};

const TAU = Math.PI * 2;

/** mulberry32: small, fast, seedable. */
export function createRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Sensor = {
  info: WireChannelInfo;
  read: (tSeconds: number, state: SimState) => number;
};

type SimState = {
  pumpOn: boolean;
  soil: number;
  /** Confirmed setpoints by channel id: the heater, and the supply's voltage and current limit. */
  setpoints: Record<string, number>;
  chamber: number;
  psuOn: boolean;
  psu: PsuOutput;
  robot: RobotState;
  printer: PrinterState;
  rand: () => number;
};

const sensors: Sensor[] = [
  {
    info: { id: "temp", u: "°C", min: -10, max: 50, kind: "sensor", label: "Air temperature" },
    read: (t, s) => 21.5 + 2.5 * Math.sin((TAU * t) / 86400 - Math.PI / 2) + noise(s, 0.08),
  },
  {
    info: { id: "humidity", u: "%", min: 0, max: 100, kind: "sensor", label: "Humidity" },
    read: (t, s) => 52 - 8 * Math.sin((TAU * t) / 86400 - Math.PI / 2) + noise(s, 0.4),
  },
  {
    info: { id: "soil", u: "%", min: 0, max: 100, kind: "sensor", label: "Soil moisture" },
    read: (_, s) => s.soil + noise(s, 0.3),
  },
  {
    info: { id: "light", u: "lx", min: 0, max: 20000, kind: "sensor", label: "Light" },
    read: (t, s) => Math.max(0, 9000 * Math.sin((TAU * (t - 21600)) / 86400) + noise(s, 40)),
  },
  {
    info: { id: "battery", u: "V", min: 3.0, max: 4.2, kind: "sensor", label: "Battery" },
    read: (t, s) => 4.15 - ((t % 36000) / 36000) * 0.9 + noise(s, 0.004),
  },
  {
    info: { id: "pressure", u: "hPa", min: 950, max: 1050, kind: "sensor", label: "Pressure" },
    read: (t, s) => 1013 + 4 * Math.sin((TAU * t) / 172800) + noise(s, 0.1),
  },
  {
    info: { id: "chamber", u: "°C", min: 0, max: 50, kind: "sensor", label: "Chamber temperature" },
    read: (_, s) => s.chamber + noise(s, 0.05),
  },
  {
    info: { id: "psu-vout", u: "V", min: 0, max: 30, kind: "sensor", label: "Output voltage" },
    read: (_, s) => (s.psu.v === 0 ? 0 : s.psu.v + noise(s, 0.004)),
  },
  {
    info: { id: "psu-iout", u: "A", min: 0, max: 3, kind: "sensor", label: "Output current" },
    read: (_, s) => (s.psu.i === 0 ? 0 : s.psu.i + noise(s, 0.002)),
  },
  {
    // A meter at the load reads a little under the supply: current through the test leads drops volts.
    info: { id: "dmm-v", u: "V", min: 0, max: 30, kind: "sensor", label: "Meter at the load" },
    read: (_, s) =>
      s.psu.v === 0 ? noise(s, 0.0004) : s.psu.v - s.psu.i * LEAD_OHMS + noise(s, 0.0008),
  },
  {
    info: { id: "rssi", u: "dBm", min: -100, max: -30, kind: "sensor", label: "Wi-Fi signal" },
    read: (t, s) => -64 + 7 * Math.sin((TAU * t) / 900) + noise(s, 1.5),
  },
];

const robotSensors: Sensor[] = [
  {
    info: { id: "speed", u: "m/s", min: -0.5, max: 0.5, kind: "sensor", label: "Speed" },
    read: (_, s) => s.robot.v,
  },
  {
    info: { id: "turn-rate", u: "rad/s", min: -1.5, max: 1.5, kind: "sensor", label: "Turn rate" },
    read: (_, s) => s.robot.w,
  },
  {
    info: { id: "pose-x", u: "m", kind: "sensor", label: "Position x" },
    read: (_, s) => s.robot.x,
  },
  {
    info: { id: "pose-y", u: "m", kind: "sensor", label: "Position y" },
    read: (_, s) => s.robot.y,
  },
  {
    info: { id: "heading", u: "°", min: -180, max: 180, kind: "sensor", label: "Heading" },
    read: (_, s) => {
      const deg = (s.robot.heading * 180) / Math.PI;
      return ((((deg + 180) % 360) + 360) % 360) - 180;
    },
  },
];
sensors.push(...robotSensors);

/**
 * What an inertial sensor reads on something that rocks: a wide slow sway and a quicker narrow one
 * on each axis, so the motion does not visibly repeat. Degrees, roll positive with the right side
 * down and pitch positive with the nose up. It takes nothing from the random sequence, so adding
 * it left every other channel reading what it did before.
 */
export function mockAttitude(tSeconds: number): { roll: number; pitch: number } {
  return {
    roll: 18 * Math.sin((TAU * tSeconds) / 9) + 6 * Math.sin((TAU * tSeconds) / 3.7),
    pitch: 8 * Math.sin((TAU * tSeconds) / 13 + 1) + 3 * Math.sin((TAU * tSeconds) / 5.3),
  };
}

const attitudeSensors: Sensor[] = [
  {
    info: { id: "roll", u: "°", min: -180, max: 180, kind: "sensor", label: "Roll" },
    read: (t) => mockAttitude(t).roll,
  },
  {
    info: { id: "pitch", u: "°", min: -90, max: 90, kind: "sensor", label: "Pitch" },
    read: (t) => mockAttitude(t).pitch,
  },
];
sensors.push(...attitudeSensors);

/** A 3D printer: two heaters, a head on three axes and a job that lays itself down. */
export type PrinterState = {
  printing: boolean;
  paused: boolean;
  /** Percent of the job laid down. */
  progress: number;
  /** Measured temperatures in degrees Celsius. */
  hotend: number;
  bed: number;
  /** Where the head is, in millimetres. */
  x: number;
  y: number;
  z: number;
};

/** What the printer has been told: heater targets (0 is off) and where to park the head. */
export type PrinterTargets = { hotend: number; bed: number; x: number; y: number; z: number };

export type PrinterPhase = "idle" | "heating" | "printing" | "paused" | "done";

/** Temperatures a job sets when it starts, as the file being printed would. */
export const PRINT_TEMPERATURES = { hotend: 210, bed: 60 };
/** Seconds a job takes once both heaters are up to temperature. */
export const PRINT_SECONDS = 120;
/** The hotend has to be this warm before filament will move. */
export const MIN_EXTRUDE_TEMPERATURE = 170;
const AMBIENT = 22;
/** Seconds for a heater to close about two thirds of the gap to its target. */
const HOTEND_LAG = 6;
const BED_LAG = 8;
/** A heater is up to temperature from this many degrees under its target. */
const TEMPERATURE_WINDOW = 3;
/** Millimetres a second the head travels when jogged. */
const JOG_FEED = 40;
/** The job is a cylinder, laid down in laps that climb. */
const PRINT_RADIUS = 20;
const PRINT_HEIGHT = 20;
const PRINT_LAPS = 40;

/** What the printer is doing, as it would report it. */
export function printerPhase(printer: PrinterState, targets: PrinterTargets): PrinterPhase {
  if (!printer.printing) return printer.progress >= 100 ? "done" : "idle";
  if (printer.paused) return "paused";
  const ready = (measured: number, target: number) =>
    target > 0 && measured >= target - TEMPERATURE_WINDOW;
  return ready(printer.hotend, targets.hotend) && ready(printer.bed, targets.bed)
    ? "printing"
    : "heating";
}

/**
 * Moves the printer one step. Heaters settle towards their targets, or towards the room when off.
 * A job only advances while both are up to temperature and it is not paused, and the head follows
 * the job. Without a job the head travels to where it was last jogged.
 */
export function stepPrinter(
  printer: PrinterState,
  targets: PrinterTargets,
  dt: number,
): PrinterState {
  const settle = (current: number, target: number, lag: number) =>
    current + ((target > 0 ? target : AMBIENT) - current) * (1 - Math.exp(-dt / lag));
  const hotend = settle(printer.hotend, targets.hotend, HOTEND_LAG);
  const bed = settle(printer.bed, targets.bed, BED_LAG);

  if (!printer.printing) {
    const travel = (current: number, goal: number) =>
      current + Math.max(-JOG_FEED * dt, Math.min(JOG_FEED * dt, goal - current));
    return {
      ...printer,
      hotend,
      bed,
      x: travel(printer.x, targets.x),
      y: travel(printer.y, targets.y),
      z: travel(printer.z, targets.z),
    };
  }
  if (printerPhase(printer, targets) !== "printing") return { ...printer, hotend, bed };

  const progress = Math.min(100, printer.progress + (100 * dt) / PRINT_SECONDS);
  const turn = (TAU * PRINT_LAPS * progress) / 100;
  return {
    ...printer,
    hotend,
    bed,
    progress,
    x: PRINT_RADIUS * Math.cos(turn),
    y: PRINT_RADIUS * Math.sin(turn),
    z: (PRINT_HEIGHT * progress) / 100,
  };
}

/**
 * A thermistor never reads quite still. This stands in for its noise without taking from the
 * random sequence, so adding the printer left every other channel reading what it did before.
 */
function flicker(tSeconds: number, phase: number): number {
  return 0.12 * Math.sin(tSeconds * 2.3 + phase) + 0.06 * Math.sin(tSeconds * 5.9 + phase);
}

const printerSensors: Sensor[] = [
  {
    info: { id: "hotend-temp", u: "°C", min: 0, max: 280, kind: "sensor", label: "Hotend" },
    read: (t, s) => s.printer.hotend + flicker(t, 0),
  },
  {
    info: { id: "bed-temp", u: "°C", min: 0, max: 110, kind: "sensor", label: "Bed" },
    read: (t, s) => s.printer.bed + flicker(t, 2),
  },
  {
    info: { id: "progress", u: "%", min: 0, max: 100, kind: "sensor", label: "Print progress" },
    read: (_, s) => s.printer.progress,
  },
  {
    info: { id: "pos-x", u: "mm", min: -50, max: 50, kind: "sensor", label: "Head X" },
    read: (_, s) => s.printer.x,
  },
  {
    info: { id: "pos-y", u: "mm", min: -50, max: 50, kind: "sensor", label: "Head Y" },
    read: (_, s) => s.printer.y,
  },
  {
    info: { id: "pos-z", u: "mm", min: 0, max: 100, kind: "sensor", label: "Head Z" },
    read: (_, s) => s.printer.z,
  },
];
sensors.push(...printerSensors);

const LEAD_OHMS = 0.05;

/** A differential-drive robot: commanded velocities, what it actually does, and where it has been. */
export type RobotState = {
  driveOn: boolean;
  estop: boolean;
  /** Measured linear (m/s) and angular (rad/s) velocity. */
  v: number;
  w: number;
  x: number;
  y: number;
  /** Heading in radians, counterclockwise from +x. */
  heading: number;
  /** Time of the last drive command, for the watchdog. */
  lastDrive: number;
  watchdogTripped: boolean;
};

/** Milliseconds without a drive command before the robot stops on its own. */
export const DRIVE_WATCHDOG_MS = 500;
const LINEAR_ACCEL = 1.2;
const ANGULAR_ACCEL = 4;

/**
 * Moves the robot one step: velocities ramp toward the target at a limited acceleration, and the
 * pose integrates them. The target is zero unless the drive is on, the e-stop is clear and drive
 * commands are still arriving.
 */
export function stepRobot(
  robot: RobotState,
  target: { v: number; w: number },
  dt: number,
  now: number,
): RobotState {
  const live = robot.driveOn && !robot.estop && now - robot.lastDrive <= DRIVE_WATCHDOG_MS;
  const toward = (current: number, goal: number, rate: number) =>
    current + Math.max(-rate * dt, Math.min(rate * dt, goal - current));
  const v = robot.estop ? 0 : toward(robot.v, live ? target.v : 0, LINEAR_ACCEL);
  const w = robot.estop ? 0 : toward(robot.w, live ? target.w : 0, ANGULAR_ACCEL);
  const heading = robot.heading + w * dt;
  return {
    ...robot,
    v,
    w,
    heading,
    x: robot.x + v * Math.cos(heading) * dt,
    y: robot.y + v * Math.sin(heading) * dt,
  };
}

const actuators: WireChannelInfo[] = [
  { id: "pump", kind: "actuator", label: "Water pump" },
  { id: "led", kind: "actuator", label: "Status LED" },
  { id: "heater", kind: "setpoint", u: "°C", min: 15, max: 35, label: "Heater setpoint" },
  { id: "psu-out", kind: "actuator", label: "Supply output" },
  { id: "psu-v", kind: "setpoint", u: "V", min: 0, max: 30, label: "Supply voltage" },
  { id: "psu-i", kind: "setpoint", u: "A", min: 0.05, max: 3, label: "Current limit" },
  { id: "drive", kind: "actuator", label: "Drive enable" },
  { id: "estop", kind: "actuator", label: "Emergency stop" },
  { id: "linear", kind: "setpoint", u: "m/s", min: -0.5, max: 0.5, label: "Linear velocity" },
  { id: "angular", kind: "setpoint", u: "rad/s", min: -1.5, max: 1.5, label: "Angular velocity" },
  { id: "conveyor", kind: "actuator", label: "Conveyor" },
  { id: "dimmer", kind: "setpoint", u: "%", min: 0, max: 100, label: "LED brightness" },
  { id: "jog-x", kind: "setpoint", u: "mm", min: -50, max: 50, label: "Stage X" },
  { id: "jog-y", kind: "setpoint", u: "mm", min: -50, max: 50, label: "Stage Y" },
  { id: "jog-z", kind: "setpoint", u: "mm", min: 0, max: 100, label: "Stage Z" },
  { id: "hotend", kind: "setpoint", u: "°C", min: 0, max: 280, label: "Hotend target" },
  { id: "bed", kind: "setpoint", u: "°C", min: 0, max: 110, label: "Bed target" },
  { id: "fan", kind: "setpoint", u: "%", min: 0, max: 100, label: "Part fan" },
  { id: "print", kind: "actuator", label: "Print job" },
  { id: "pause", kind: "actuator", label: "Pause" },
  { id: "extrude", kind: "actuator", label: "Extrude" },
];

const SETPOINT_START: Record<string, number> = {
  heater: 20,
  "psu-v": 5,
  "psu-i": 1,
  linear: 0,
  angular: 0,
  dimmer: 40,
  "jog-x": 0,
  "jog-y": 0,
  "jog-z": 0,
  hotend: 0,
  bed: 0,
  fan: 0,
};

/** Setpoints that stream while the user drags: applied on arrival and acknowledged quietly. */
const STREAMED = new Set(["linear", "angular", "dimmer", "fan"]);
const JOG_AXES = new Set(["jog-x", "jog-y", "jog-z"]);
const HEATERS = new Set(["hotend", "bed"]);
const HEATER_START = SETPOINT_START.heater;
/** Seconds for the chamber to close about two thirds of the gap to the setpoint. */
const HEATER_LAG = 8;

type Waveform = {
  kind: WaveformKind;
  freq: number;
  amp: number;
  offset: number;
  /** Swings the frequency `deviation` hertz either side of `freq`, once every `period` seconds. */
  sweep?: { deviation: number; period: number };
};

const waveforms: Record<string, Waveform> = {
  ch1: { kind: "sine", freq: 1000, amp: 1.0, offset: 0 },
  ch2: { kind: "square", freq: 1000, amp: 1.65, offset: 1.65 },
  ch3: { kind: "triangle", freq: 500, amp: 0.5, offset: 0 },
  ch4: { kind: "noise", freq: 0, amp: 0.05, offset: 0 },
  ch5: { kind: "sine", freq: 6000, amp: 1.0, offset: 0, sweep: { deviation: 4000, period: 6 } },
};

/**
 * Cycles completed by `tSeconds`. For a sweep this is the integral of its frequency, which is
 * what keeps the wave unbroken while the frequency moves.
 */
function wavePhase({ freq, sweep }: Waveform, tSeconds: number): number {
  if (!sweep) return tSeconds * freq;
  const rate = TAU / sweep.period;
  return tSeconds * freq - (sweep.deviation / rate) * Math.cos(rate * tSeconds);
}

/**
 * What the thermal array looks at: a wall that is a little warmer towards the top, and a hand
 * wandering in front of it. Places are fractions of the view, so every grid size sees one scene.
 */
const THERMAL_SCENE = {
  wall: 21,
  /** Degrees the wall gains from the bottom of the view to the top. */
  rise: 1.5,
  /** Degrees the middle of the hand sits above the wall. */
  hand: 12,
  /** How far the warmth of the hand spreads, as a fraction of the view's width. */
  spread: 0.16,
  noise: 0.15,
};

type CanMessage = {
  id: number;
  extended?: boolean;
  /** Milliseconds between frames. */
  period: number;
  /** The bytes of frame `n`, sent at `tSeconds`. */
  data: (tSeconds: number, n: number) => number[];
};

/** A value as two bytes, high byte first. */
function u16(value: number): [number, number] {
  const whole = Math.max(0, Math.min(0xffff, Math.round(value)));
  return [whole >> 8, whole & 0xff];
}

/**
 * The CAN bus the mock device listens to. The identifiers and byte layouts are made up to look
 * like a small machine, and belong to no real vehicle or protocol. Lowest identifier first, which
 * is also the order frames due at the same instant come out in.
 */
const CAN_BUS: CanMessage[] = [
  {
    // Wheel speeds, left and right. Fast, and never still.
    id: 0x0c1,
    period: 10,
    data: (t) => [
      ...u16(1200 + 400 * Math.sin((TAU * t) / 7)),
      ...u16(1200 + 400 * Math.sin((TAU * t) / 7 + 0.4)),
    ],
  },
  {
    // Motor speed, torque, current and temperature, a status byte, and a counter in the last byte
    // that goes up by one a frame.
    id: 0x1a0,
    period: 20,
    data: (t, n) => [
      ...u16(3000 + 1500 * Math.sin((TAU * t) / 11)),
      ...u16(500 + 300 * Math.sin((TAU * t) / 11 + 1)),
      Math.round(40 + 25 * Math.sin((TAU * t) / 5)),
      Math.round(58 + 4 * Math.sin((TAU * t) / 90)),
      0x80,
      n & 0xff,
    ],
  },
  {
    // Battery voltage in hundredths of a volt and charge in percent, both falling over ten minutes.
    id: 0x2f1,
    period: 100,
    data: (t) => [...u16(2520 - (t % 600) * 0.4), Math.round(100 - (t % 600) / 6), 0x00],
  },
  {
    // Switches. Bit 0 of the first byte is a brake switch that closes for 2 seconds in every 8.
    id: 0x3d0,
    period: 50,
    data: (t) => [t % 8 < 2 ? 0x01 : 0x00, 0x40],
  },
  {
    // A door that reports only when it opens or closes, so its identifier is quiet in between.
    id: 0x5b2,
    period: 6000,
    data: (_, n) => [n % 2],
  },
  {
    // A heartbeat whose one byte never changes.
    id: 0x701,
    period: 1000,
    data: () => [0x05],
  },
  {
    // A charger on an extended identifier: a voltage limit that stays put and a current that drifts.
    id: 0x18ff50e5,
    extended: true,
    period: 500,
    data: (t) => [
      ...u16(2880),
      ...u16(100 + 20 * Math.sin((TAU * t) / 30)),
      0x00,
      0x00,
      0x00,
      0x00,
    ],
  },
];

export type PsuMode = "CV" | "CC" | "OFF";
export type PsuOutput = { v: number; i: number; mode: PsuMode };

/**
 * A bench supply into a resistive load: it holds the set voltage until the load would draw more
 * than the current limit, then holds the limit and lets the voltage fall (constant current).
 */
export function psuOutput(on: boolean, volts: number, limit: number, ohms: number): PsuOutput {
  if (!on || volts <= 0) return { v: 0, i: 0, mode: "OFF" };
  const wanted = volts / ohms;
  if (wanted <= limit) return { v: volts, i: wanted, mode: "CV" };
  return { v: limit * ohms, i: limit, mode: "CC" };
}

/** The device under test: a load that drifts between 4 and 20 ohms over 40 seconds. */
export function loadOhms(tSeconds: number): number {
  return 12 + 8 * Math.sin((TAU * tSeconds) / 40);
}

function noise(s: SimState, amplitude: number) {
  return (s.rand() - 0.5) * 2 * amplitude;
}

function waveSample(kind: WaveformKind, phase: number, rand: () => number): number {
  const p = phase - Math.floor(phase);
  switch (kind) {
    case "sine":
      return Math.sin(TAU * p);
    case "square":
      return p < 0.5 ? 1 : -1;
    case "triangle":
      return 1 - 4 * Math.abs(p - 0.5);
    case "sawtooth":
      return 2 * p - 1;
    case "noise":
      return rand() * 2 - 1;
  }
}

export function createMockDevice(options: MockDeviceOptions = {}): MockDevice {
  const {
    seed = 1,
    sampleInterval = 1000,
    ackLatency = [120, 400],
    faultRate = 0.04,
    now = () => Date.now(),
    setTimeout: schedule = (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: cancel = (handle) => globalThis.clearTimeout(handle as number),
  } = options;

  const rand = createRandom(seed);
  const state: SimState = {
    pumpOn: false,
    soil: 38,
    setpoints: { ...SETPOINT_START },
    chamber: HEATER_START,
    psuOn: false,
    psu: { v: 0, i: 0, mode: "OFF" },
    robot: {
      driveOn: false,
      estop: false,
      v: 0,
      w: 0,
      x: 0,
      y: 0,
      heading: Math.PI / 2,
      lastDrive: 0,
      watchdogTripped: false,
    },
    printer: {
      printing: false,
      paused: false,
      progress: 0,
      hotend: AMBIENT,
      bed: AMBIENT,
      x: 0,
      y: 0,
      z: 0,
    },
    rand,
  };
  const listeners = new Set<(message: WireMessage) => void>();
  const latest: Record<string, WireSample> = {};
  const actuatorState = new Map<string, MockActuatorState>(
    actuators.map((a) => [
      a.id,
      {
        id: a.id,
        commanded: null,
        confirmed: a.kind === "setpoint" ? (SETPOINT_START[a.id] ?? 0) : false,
        pending: false,
      },
    ]),
  );
  let timer: unknown = null;
  let running = false;
  let booted = false;
  let lastSoilUpdate = now();

  const emit = (message: WireMessage) => {
    for (const listener of listeners) listener(message);
  };

  const seconds = () => now() / 1000;

  const printerTargets = (): PrinterTargets => ({
    hotend: state.setpoints.hotend,
    bed: state.setpoints.bed,
    x: state.setpoints["jog-x"],
    y: state.setpoints["jog-y"],
    z: state.setpoints["jog-z"],
  });

  /** Reports a value the device changed on its own, so a dashboard's confirmed state follows. */
  const report = (id: string, value: boolean | number) => {
    const actuator = actuatorState.get(id);
    if (!actuator || actuator.confirmed === value) return;
    actuator.confirmed = value;
    if (typeof value === "number") state.setpoints[id] = value;
    emit({ ch: id, v: value, t: seconds() });
  };

  // The jog targets take up where the head stopped, so it stays there and the next jog starts
  // from there.
  const holdHead = () => {
    report("jog-x", round(state.printer.x, 2));
    report("jog-y", round(state.printer.y, 2));
    report("jog-z", round(state.printer.z, 2));
  };

  const heatersOff = () => {
    report("hotend", 0);
    report("bed", 0);
  };

  const endPrint = (progress: number, text: string, lvl: "info" | "warn" | "error") => {
    state.printer = { ...state.printer, printing: false, paused: false, progress };
    report("print", false);
    report("pause", false);
    heatersOff();
    holdHead();
    emit({ log: text, lvl, t: seconds() });
  };

  /** Why the printer will not do what a command asks, or `null` when it will. */
  const printerRefusal = (id: string, v: WireValue | undefined): string | null => {
    const { printer, robot } = state;
    const jog = JOG_AXES.has(id);
    const asksForMotionOrHeat = jog || (HEATERS.has(id) ? Number(v) > 0 : toBoolean(v));
    const stoppable = jog || HEATERS.has(id) || id === "print" || id === "extrude";
    if (stoppable && asksForMotionOrHeat && robot.estop) return "e-stop engaged";
    if (jog && printer.printing) return "printing";
    if (id === "pause" && toBoolean(v) && !printer.printing) return "not printing";
    if (id === "extrude" && toBoolean(v)) {
      if (printer.printing) return "printing";
      if (printer.hotend < MIN_EXTRUDE_TEMPERATURE) return "hotend cold";
    }
    return null;
  };

  const tick = () => {
    const t = now();
    const dt = (t - lastSoilUpdate) / 1000;
    lastSoilUpdate = t;
    state.soil = state.pumpOn
      ? Math.min(95, state.soil + 1.6 * dt)
      : Math.max(8, state.soil - 0.012 * dt);
    state.chamber += (state.setpoints.heater - state.chamber) * (1 - Math.exp(-dt / HEATER_LAG));
    const previous = state.psu.mode;
    state.psu = psuOutput(
      state.psuOn,
      state.setpoints["psu-v"],
      state.setpoints["psu-i"],
      loadOhms(seconds()),
    );
    if (state.psu.mode !== previous && state.psu.mode !== "OFF" && previous !== "OFF") {
      const text =
        state.psu.mode === "CC"
          ? `psu: current limit, CC at ${state.setpoints["psu-i"]} A`
          : "psu: back in CV";
      emit({ log: text, lvl: state.psu.mode === "CC" ? "warn" : "info", t: seconds() });
    }

    const commandsLate = t - state.robot.lastDrive > DRIVE_WATCHDOG_MS;
    const moving = Math.abs(state.robot.v) > 0.01 || Math.abs(state.robot.w) > 0.01;
    if (commandsLate && moving && !state.robot.watchdogTripped && state.robot.driveOn) {
      state.robot.watchdogTripped = true;
      emit({
        log: "watchdog: drive commands stopped, slowing to a halt",
        lvl: "warn",
        t: seconds(),
      });
    }
    state.robot = stepRobot(
      state.robot,
      { v: state.setpoints.linear, w: state.setpoints.angular },
      dt,
      t,
    );

    state.printer = stepPrinter(state.printer, printerTargets(), dt);
    if (state.printer.printing && state.printer.progress >= 100) {
      endPrint(100, "print: done, heaters off", "info");
    }

    for (const sensor of sensors) {
      const sample: WireSample = {
        ch: sensor.info.id,
        v: round(sensor.read(seconds(), state), 2),
        u: sensor.info.u,
        t: seconds(),
      };
      latest[sample.ch] = sample;
      emit(sample);
    }
    const mode: WireSample = { ch: "psu-mode", v: state.psu.mode, t: seconds() };
    latest[mode.ch] = mode;
    emit(mode);
    const phase: WireSample = {
      ch: "print-state",
      v: printerPhase(state.printer, printerTargets()),
      t: seconds(),
    };
    latest[phase.ch] = phase;
    emit(phase);

    if (rand() < 0.03) {
      emit({ log: `sensor sweep ok (${sensors.length} ch)`, lvl: "debug", t: seconds() });
    }

    if (running) timer = schedule(tick, sampleInterval);
  };

  const ackFor = (command: WireCommand, ok: boolean, err?: string): WireAck => ({
    ack: command.n,
    ok,
    id: command.id,
    v: command.v,
    ...(err ? { err } : {}),
    t: seconds(),
  });

  const send = (command: WireCommand) => {
    const latency = ackLatency[0] + rand() * (ackLatency[1] - ackLatency[0]);

    if (command.cmd === "ping") {
      schedule(() => emit(ackFor(command, true)), latency);
      return;
    }

    const actuator = command.id ? actuatorState.get(command.id) : undefined;
    if (!actuator) {
      schedule(() => emit(ackFor(command, false, "unknown id")), latency);
      return;
    }

    if (command.cmd === "get") {
      schedule(() => emit({ ...ackFor(command, true), v: actuator.confirmed }), latency);
      return;
    }

    if (
      command.id === "drive" &&
      command.cmd === "set" &&
      toBoolean(command.v) &&
      state.robot.estop
    ) {
      schedule(() => emit(ackFor(command, false, "e-stop engaged")), latency);
      return;
    }
    const refusal =
      command.cmd === "set" && command.id ? printerRefusal(command.id, command.v) : null;
    if (refusal) {
      schedule(() => emit(ackFor(command, false, refusal)), latency);
      return;
    }
    // Drive velocities and the dimmer stream many times a second: they apply on arrival, are
    // acknowledged without a log line each, and a lost one is simply replaced by the next.
    const streamed = command.id !== undefined && STREAMED.has(command.id);
    if (command.id === "linear" || command.id === "angular") {
      state.robot.lastDrive = now();
      state.robot.watchdogTripped = false;
    }

    const info = actuators.find((a) => a.id === command.id);
    const target =
      info?.kind === "setpoint" ? clampTo(Number(command.v), info) : toBoolean(command.v);
    actuator.commanded = target;
    actuator.pending = true;

    if (rand() < faultRate) {
      if (!streamed) {
        emit({ log: `${command.id}: command ${command.n} dropped`, lvl: "warn", t: seconds() });
      }
      actuator.pending = false;
      return;
    }

    if (streamed && typeof target === "number" && command.id) {
      state.setpoints[command.id] = target;
      actuator.confirmed = target;
      actuator.pending = false;
      schedule(() => emit({ ...ackFor(command, true), v: target }), latency);
      return;
    }

    schedule(() => {
      actuator.confirmed = target;
      actuator.pending = false;
      if (command.id === "pump") state.pumpOn = target === true;
      if (command.id === "psu-out") state.psuOn = target === true;
      if (command.id === "drive") state.robot.driveOn = target === true;
      if (command.id === "estop") {
        state.robot.estop = target === true;
        if (state.robot.estop) {
          state.robot = { ...state.robot, driveOn: false, v: 0, w: 0 };
          const drive = actuatorState.get("drive");
          if (drive) drive.confirmed = false;
          emit({ ch: "drive", v: false, t: seconds() });
          emit({ log: "estop: engaged, drive disabled", lvl: "error", t: seconds() });
        } else {
          emit({ log: "estop: reset, drive stays off until enabled", lvl: "info", t: seconds() });
        }
        if (state.robot.estop) {
          report("extrude", false);
          if (state.printer.printing) {
            endPrint(0, "estop: print aborted, heaters off", "error");
          } else {
            heatersOff();
            holdHead();
          }
        }
      }
      if (command.id === "print") {
        if (target === true) {
          state.printer = { ...state.printer, printing: true, paused: false, progress: 0 };
          report("hotend", PRINT_TEMPERATURES.hotend);
          report("bed", PRINT_TEMPERATURES.bed);
          emit({
            log: `print: started, heating to ${PRINT_TEMPERATURES.hotend} °C and ${PRINT_TEMPERATURES.bed} °C`,
            lvl: "info",
            t: seconds(),
          });
        } else if (state.printer.printing) {
          endPrint(0, "print: cancelled, heaters off", "warn");
        }
      }
      if (command.id === "pause") {
        state.printer = { ...state.printer, paused: target === true && state.printer.printing };
      }
      if (typeof target === "number" && command.id) state.setpoints[command.id] = target;
      // The ack carries the value the device applied, which may be clamped.
      emit({ ...ackFor(command, true), v: target });
      const text =
        typeof target === "number" ? `${target} ${info?.u ?? ""}`.trim() : target ? "on" : "off";
      emit({ log: `${command.id} ${text}`, lvl: "info", t: seconds() });
    }, latency);
  };

  const channels: WireChannelInfo[] = [
    ...sensors.map((s) => s.info),
    ...actuators,
    ...Object.keys(waveforms).map((id) => ({ id, u: "V", kind: "waveform" as const })),
  ];

  return {
    channels,
    get running() {
      return running;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send,
    start() {
      if (running) return;
      running = true;
      lastSoilUpdate = now();
      emit({ hello: WIRE_VERSION, dev: "benchcn-mock", chs: channels, t: seconds() });
      // A device boots once. Starting again is the link coming back, which is also what React
      // strict mode does to every effect, so only the hello repeats.
      if (!booted) emit({ log: "boot: benchcn mock device", lvl: "info", t: seconds() });
      booted = true;
      tick();
    },
    stop() {
      running = false;
      if (timer !== null) cancel(timer);
      timer = null;
    },
    readings: () => ({ ...latest }),
    actuator: (id) => {
      const a = actuatorState.get(id);
      return a ? { ...a } : undefined;
    },
    waveform(ch, t0, n, sampleRate) {
      const spec = waveforms[ch];
      const out = new Float32Array(n);
      if (!spec) return out;
      const wrand = createRandom(seed ^ Math.floor(t0));
      for (let i = 0; i < n; i += 1) {
        const tSec = (t0 + (i * 1000) / sampleRate) / 1000;
        out[i] = spec.offset + spec.amp * waveSample(spec.kind, wavePhase(spec, tSec), wrand);
      }
      return out;
    },
    thermalFrame(t, rows, columns) {
      const out = new Float32Array(rows * columns);
      const frand = createRandom(seed ^ Math.floor(t));
      const { wall, rise, hand, spread, noise: grain } = THERMAL_SCENE;
      const tSec = t / 1000;
      const handX = 0.5 + 0.3 * Math.sin((TAU * tSec) / 23);
      const handY = 0.5 + 0.28 * Math.sin((TAU * tSec) / 17 + 1);
      for (let row = 0; row < rows; row += 1) {
        const y = (row + 0.5) / rows;
        // Measured in widths like `dx`, so the hand is round whatever shape the grid is.
        const dy = ((y - handY) * rows) / columns;
        for (let column = 0; column < columns; column += 1) {
          const dx = (column + 0.5) / columns - handX;
          const warmth = hand * Math.exp(-(dx * dx + dy * dy) / (2 * spread * spread));
          out[row * columns + column] =
            wall + rise * (1 - y) + warmth + (frand() - 0.5) * 2 * grain;
        }
      }
      return out;
    },
    // Takes nothing from the random sequence, so asking for frames leaves every channel as it was.
    canFrames(from, to) {
      const frames: Required<Omit<CanFrame, "length">>[] = [];
      for (const message of CAN_BUS) {
        const first = Math.floor(from / message.period) + 1;
        for (let n = first; n * message.period <= to; n += 1) {
          const time = n * message.period;
          frames.push({
            id: message.id,
            extended: message.extended ?? false,
            remote: false,
            data: message.data(time / 1000, n),
            time,
          });
        }
      }
      return frames.sort((a, b) => a.time - b.time);
    },
    i2cScan(t) {
      const loosePartAnswers = t % 10_000 >= 5000;
      return { found: loosePartAnswers ? [0x3c, 0x40, 0x57, 0x77] : [0x3c, 0x57, 0x77] };
    },
  };
}

function clampTo(value: number, info: WireChannelInfo): number {
  const safe = Number.isFinite(value) ? value : (info.min ?? 0);
  return Math.min(info.max ?? safe, Math.max(info.min ?? safe, safe));
}

function toBoolean(v: WireValue | undefined): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  return v === "on" || v === "true" || v === "1";
}

function round(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
