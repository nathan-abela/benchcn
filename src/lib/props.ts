import type { ReactNode } from "react";

export type PropDoc = {
  type: string;
  description: ReactNode;
  default?: string;
  required?: boolean;
};

export type PropsDoc = Record<string, PropDoc>;

const scopeChannel: PropsDoc = {
  id: {
    type: "string",
    description: "Unique channel id, also the trigger source key.",
    required: true,
  },
  data: {
    type: "ArrayLike<number> | () => ArrayLike<number>",
    description:
      "Samples, newest last. Pass a function and the scope pulls fresh samples every frame without re-rendering.",
    required: true,
  },
  sampleRate: { type: "number", description: "Samples per second.", required: true },
  label: { type: "string", description: "Shown in the readout.", default: '"CH1"' },
  color: {
    type: "string",
    description: "Any CSS colour.",
    default: "var(--channel-n, var(--chart-n))",
  },
  unit: { type: "string", description: "Unit for readouts and measurements.", default: '"V"' },
  voltsPerDiv: { type: "number", description: "Vertical scale.", default: "1" },
  offset: {
    type: "number",
    description: "Position of zero, in divisions from the centre.",
    default: "0",
  },
  visible: {
    type: "boolean",
    description: "Hide the trace but keep the channel.",
    default: "true",
  },
};

const scopeTrigger: PropsDoc = {
  source: { type: "string", description: "Channel id to trigger on.", default: "first channel" },
  level: { type: "number", description: "Trigger level in the channel's unit.", default: "0" },
  edge: { type: '"rising" | "falling"', description: "Which crossing fires.", default: '"rising"' },
  mode: {
    type: '"auto" | "normal"',
    description:
      "Auto sweeps freely when nothing triggers; normal holds the last triggered capture.",
    default: '"auto"',
  },
  pretrigger: {
    type: "number",
    description: "Fraction of the screen shown before the trigger point.",
    default: "0.5",
  },
};

export const props: Record<string, PropsDoc> = {
  "bitfield-diagram": {
    fields: {
      type: "Bitfield[]",
      description:
        "`{ name, bits, access?, description?, values?, color? }`; `bits` is a width (LSB first) or `[lsb, msb]`.",
      required: true,
    },
    bits: { type: "number", description: "Register width.", default: "8" },
    value: { type: "number", description: "Current value; decoded per field and shown per bit." },
    onValueChange: {
      type: "(value: number) => void",
      description: "Makes bits clickable to toggle.",
    },
    lanes: { type: "number", description: "Bits per row.", default: "16 above 16 bits" },
    title: { type: "ReactNode", description: "", default: '"Register"' },
    name: { type: "ReactNode", description: "Register name or address." },
    legend: { type: "boolean", description: "Field table under the diagram.", default: "true" },
  },
  "timing-diagram": {
    signals: {
      type: "WaveSignal[]",
      description: "`{ name, wave, data?, period?, phase? }` in WaveJSON notation.",
      required: true,
    },
    hscale: { type: "number", description: "Pixels per cycle.", default: "36" },
    title: { type: "ReactNode", description: "", default: '"Timing"' },
    caption: { type: "ReactNode", description: "Text under the figure." },
    grid: { type: "boolean", description: "Cycle grid lines.", default: "true" },
  },
  "pinout-header": {
    board: {
      type: "BoardDefinition",
      description: "A board export from `@/lib/boards`.",
      required: true,
    },
    headers: { type: "string[]", description: "Header ids to draw.", default: "all" },
    assignments: {
      type: "Assignment[]",
      description: "`{ pin, header?, part, signal?, use?, voltage?, wire?, note? }` for each wire.",
      default: "[]",
    },
    colorBy: {
      type: '"function" | "kind"',
      description: "Bus colours or kind only.",
      default: '"function"',
    },
    functions: {
      type: "boolean",
      description: "Show alternate functions next to names.",
      default: "true",
    },
    title: { type: "ReactNode", description: "Label above the board name.", default: "the vendor" },
    onPinClick: { type: "(pin, header) => void", description: "Makes pins buttons." },
  },
  "wiring-table": {
    board: {
      type: "BoardDefinition",
      description: "A board export from `@/lib/boards`.",
      required: true,
    },
    assignments: {
      type: "Assignment[]",
      description: "The same wires as `pinout-header`; `wire` and `note` fill their columns.",
      default: "[]",
    },
    title: { type: "ReactNode", description: "Label above the board name.", default: '"Wiring"' },
    exportName: {
      type: "string",
      description: "CSV file name, without the extension.",
      default: '"<board id>-wiring"',
    },
  },
  "character-lcd": {
    lines: {
      type: "string[]",
      description: "Text per row; padded or clipped to `cols`.",
      required: true,
    },
    cols: { type: "number", description: "", default: "16" },
    rows: { type: "number", description: "", default: "2" },
    color: {
      type: '"green" | "blue" | "amber" | "white" | "red"',
      description: "Module colour preset.",
      default: '"green"',
    },
    backlight: { type: "boolean", description: "Dims the glass when off.", default: "true" },
    scale: { type: "number", description: "CSS pixels per LCD pixel.", default: "3" },
    cursor: {
      type: "{ col: number; row: number; blink?: boolean }",
      description: "Underline cursor, optionally a blinking block.",
    },
    customGlyphs: {
      type: "Record<string, number[]>",
      description: "5×8 bitmaps keyed by the character that shows them, like CGRAM.",
    },
    label: { type: "string", description: "Accessible description.", default: "the display text" },
  },
  "oled-display": {
    bitmap: {
      type: "Bitmap",
      description: "What to show, from `createBitmap`. Pass a new bitmap when the picture changes.",
    },
    buffer: {
      type: "ArrayLike<number>",
      description:
        "Raw SSD1306 display RAM instead of a bitmap: one byte per column of each 8 pixel page.",
    },
    width: {
      type: "number",
      description: "Panel width in pixels, used with `buffer`.",
      default: "128",
    },
    height: {
      type: "number",
      description: "Panel height in pixels, used with `buffer`.",
      default: "64",
    },
    color: {
      type: '"white" | "blue" | "amber" | "green" | "red" | "yellow-blue" | string',
      description: "Emitter colour preset or any CSS colour.",
      default: '"white"',
    },
    scale: { type: "number", description: "CSS pixels per display pixel.", default: "2" },
    on: { type: "boolean", description: "Blanks the panel when false.", default: "true" },
    invert: { type: "boolean", description: "Swaps lit and unlit pixels.", default: "false" },
    label: {
      type: "string",
      description: "Accessible description of what the screen shows.",
      default: '"OLED display"',
    },
  },
  "led-matrix": {
    text: {
      type: "string",
      description: "Text in the 5×8 font. Scrolls when wider than the panel, centred when not.",
    },
    bitmap: {
      type: "Bitmap",
      description: "Pixels to show instead of text, drawn from the top left.",
    },
    cols: { type: "number", description: "Eight per chained module.", default: "32" },
    rows: { type: "number", description: "", default: "8" },
    color: {
      type: '"red" | "amber" | "green" | "blue" | "white" | string',
      description: "A physical colour preset or any CSS colour.",
      default: "var(--primary)",
    },
    shape: { type: '"round" | "square"', description: "Lens shape.", default: '"round"' },
    size: { type: "number", description: "CSS pixels per LED.", default: "8" },
    scroll: {
      type: "boolean",
      description: "Scroll text that does not fit. Off, it is clipped.",
      default: "true",
    },
    speed: { type: "number", description: "Columns per second.", default: "14" },
    label: { type: "string", description: "Accessible description.", default: "the text" },
  },
  "led-bar": {
    label: { type: "string", description: "Accessible name.", required: true },
    value: {
      type: "number | null",
      description: "`null` leaves every segment dark.",
      required: true,
    },
    min: { type: "number", description: "", default: "0" },
    max: { type: "number", description: "", default: "100" },
    segments: { type: "number", description: "", default: "10" },
    mode: {
      type: '"bar" | "dot"',
      description: "Fill up to the value, or light only the segment it reaches.",
      default: '"bar"',
    },
    thresholds: {
      type: "{ low?, high?, warnBelow?, warnAbove? }",
      description: "Segments past these limits are amber (warning) or red (alarm).",
    },
    color: {
      type: '"red" | "amber" | "green" | "blue" | "white" | string',
      description: "Colour of the normal segments: a preset or any CSS colour.",
      default: "var(--primary)",
    },
    orientation: { type: '"horizontal" | "vertical"', description: "", default: '"horizontal"' },
    unit: { type: "string", description: "Read out after the value." },
  },
  "serial-console": {
    lines: {
      type: "ConsoleLine[]",
      description: "`{ id?, text, level?, t?, direction? }`; `t` in seconds (epoch or since boot).",
      required: true,
    },
    onCommand: {
      type: "(line: string) => void",
      description: "Shows the input and receives each line.",
    },
    title: { type: "ReactNode", description: "", default: '"Serial console"' },
    status: { type: "ReactNode", description: "Header detail such as the baud rate or URL." },
    timestamps: { type: "boolean", description: "", default: "true" },
    levels: { type: "WireLogLevel[]", description: "Levels to show.", default: "all" },
    placeholder: { type: "string", description: "", default: '"Type a line and press Enter"' },
    height: { type: "number | string", description: "Height of the log area.", default: "240" },
    disabled: { type: "boolean", description: "Disables the input.", default: "false" },
  },
  "i2c-scanner": {
    scan: {
      type: "I2cScan | null",
      description: "The newest scan. Leave it out until there is one.",
    },
    devices: {
      type: "I2cDevice[]",
      description:
        "The parts you wired. Without it every answer reads as found, and nothing can be missing.",
      default: "[]",
    },
    onScan: {
      type: "() => void",
      description: "Shows the Scan button. Start a scan here and pass its result as `scan`.",
    },
    scanning: {
      type: "boolean",
      description: "A scan is running. Disables the button, the last scan stays up.",
      default: "false",
    },
    title: { type: "ReactNode", description: "", default: '"I2C bus"' },
  },
  "i2c-scan": {
    found: { type: "number[]", description: "Addresses that acknowledged.", required: true },
    inUse: { type: "number[]", description: "Addresses a kernel driver holds." },
    errors: {
      type: "number[]",
      description:
        "Addresses where the bus failed with something other than a missing acknowledge.",
    },
    probed: {
      type: "number[]",
      description: "Addresses the scan tried. A part outside them reads as not scanned.",
      default: "0x08 to 0x77",
    },
  },
  "i2c-device": {
    name: { type: "string", description: "What the row calls it.", required: true },
    address: {
      type: "number",
      description: "The 7-bit address your code talks to.",
      required: true,
    },
    alternates: {
      type: "number[]",
      description: "Other addresses the part can be strapped to.",
    },
  },
  "can-monitor": {
    bus: {
      type: "CanBus",
      description:
        "Where the frames are, from `createCanBus()` in `@/lib/can`. Push every frame you receive into it.",
      required: true,
    },
    names: {
      type: "Record<number, string>",
      description: 'Words for identifiers, keyed by identifier: `{ 0x1a0: "Motor" }`.',
    },
    defaultFilter: {
      type: "string",
      description:
        "What the filter holds to begin with. Hex digits or part of a name, several separated by spaces.",
      default: '""',
    },
    changeHold: {
      type: "number",
      description: "Milliseconds a changed byte stays marked.",
      default: "1000",
    },
    quietAfter: {
      type: "number",
      description:
        "Milliseconds without a frame before a row dims and reads how long ago it was last heard.",
      default: "3000",
    },
    defaultView: {
      type: '"identifiers" | "trace"',
      description: "The table shown first.",
      default: '"identifiers"',
    },
    height: {
      type: "number | string",
      description: "Height of the tables. They scroll inside it.",
      default: "288",
    },
    title: { type: "ReactNode", description: "Header label.", default: '"CAN bus"' },
  },
  "can-frame": {
    id: {
      type: "number",
      description: "The identifier, up to 0x7FF, or up to 0x1FFFFFFF on an extended frame.",
      required: true,
    },
    data: {
      type: "number[]",
      description: "Up to eight bytes. Empty on a remote frame.",
      required: true,
    },
    extended: {
      type: "boolean",
      description: "True for a 29 bit identifier.",
      default: "false",
    },
    remote: {
      type: "boolean",
      description: "True for a remote frame, which asks for data and carries none.",
      default: "false",
    },
    length: {
      type: "number",
      description: "Bytes a remote frame asks for.",
      default: "data.length",
    },
    time: {
      type: "number",
      description:
        "Milliseconds on any clock that runs forward. The period and the trace are timed from it.",
      default: "the time of arrival",
    },
  },
  "status-led": {
    label: {
      type: "ReactNode",
      description: "Accessible name, shown when `showLabel` is set.",
      required: true,
    },
    on: { type: "boolean", description: "", default: "true" },
    color: {
      type: '"red" | "amber" | "green" | "blue" | "white" | string',
      description: "A physical colour preset or any CSS colour.",
      default: "var(--primary)",
    },
    pattern: {
      type: '"steady" | "blink" | "pulse" | "heartbeat"',
      description: "CSS animation; steady under reduced motion.",
      default: '"steady"',
    },
    rate: { type: "number", description: "Blink or pulse rate in hertz.", default: "2" },
    size: { type: '"sm" | "md" | "lg"', description: "8, 12 or 16 px.", default: '"md"' },
    showLabel: {
      type: "boolean",
      description: "Render the label next to the LED.",
      default: "false",
    },
  },
  "seven-segment": {
    value: {
      type: "number | string",
      description: "A number, or a string of digits, letters, `-`, `.`, `:` and spaces.",
      required: true,
    },
    digits: { type: "number", description: "Total positions; shorter values are right aligned." },
    decimals: { type: "number", description: "Fixed decimals for numeric values." },
    leadingZeros: {
      type: "boolean",
      description: "Pad with zeros instead of blanks.",
      default: "false",
    },
    color: {
      type: '"red" | "amber" | "green" | "blue" | "white" | string',
      description: "A physical colour preset or any CSS colour.",
      default: "var(--primary)",
    },
    size: { type: "number", description: "Digit height in pixels.", default: "40" },
    offOpacity: { type: "number", description: "Opacity of unlit segments.", default: "0.09" },
    bezel: {
      type: "boolean",
      description: "Dark display window behind the digits.",
      default: "true",
    },
    label: { type: "string", description: "Accessible description.", default: "the value" },
  },
  "emergency-stop": {
    label: { type: "ReactNode", description: "", default: '"Emergency stop"' },
    description: { type: "ReactNode", description: "Secondary line, such as what it stops." },
    commanded: {
      type: "boolean | null",
      description: "`true` once stop was pressed, `false` after a reset.",
      required: true,
    },
    confirmed: {
      type: "boolean | null",
      description: "What the device acknowledged. `null` shows Unknown.",
      required: true,
    },
    pending: {
      type: "boolean",
      description: "A stop or reset is waiting for its ack.",
      default: "false",
    },
    error: {
      type: "string | null",
      description: '`"timeout"` or the device\'s error text; shows Not confirmed.',
    },
    latency: { type: "number | null", description: "Round trip of the last ack in milliseconds." },
    onCommand: {
      type: "(engaged: boolean) => void",
      description: "`true` on press, `false` on a confirmed reset.",
      required: true,
    },
    resetWindowMs: {
      type: "number",
      description: "How long Reset stays armed for its second press.",
      default: "3000",
    },
  },
  joystick: {
    label: { type: "ReactNode", description: "", default: '"Drive"' },
    onChange: {
      type: "(vector: { x: number; y: number }) => void",
      description:
        "`x` turns (positive right) and `y` drives (positive forward), -1 to 1. Called `rate` times a second while held, then once with zero.",
      required: true,
    },
    rate: { type: "number", description: "Sends per second while held.", default: "10" },
    deadzone: {
      type: "number",
      description:
        "Fraction of the stick's travel ignored around the centre, for a finger as for a gamepad.",
      default: "0.12",
    },
    gamepad: {
      type: "boolean",
      description: "Read the first gamepad's left stick.",
      default: "true",
    },
    disabled: {
      type: "boolean",
      description: "Stops sending; going disabled mid-drive sends one zero.",
      default: "false",
    },
  },
  "rotary-encoder": {
    label: { type: "ReactNode", description: "", required: true },
    description: { type: "ReactNode", description: "Secondary line, such as the current step." },
    unit: { type: "string", description: "Shown under the value and in the readouts." },
    min: { type: "number", description: "Lowest value the knob will send.", required: true },
    max: { type: "number", description: "Highest value the knob will send.", required: true },
    step: {
      type: "number",
      description: "One detent. Shift or Page Up/Down move ten.",
      default: "1",
    },
    precision: { type: "number", description: "Decimal places.", default: "from `step`" },
    wrap: {
      type: "boolean",
      description: "Past `max` comes back round to `min`, and the other way.",
      default: "false",
    },
    commanded: {
      type: "number | null",
      description: "What the user last asked for.",
      required: true,
    },
    confirmed: {
      type: "number | null",
      description: "What the device last acknowledged. Drawn as a mark on the ring.",
      required: true,
    },
    pending: { type: "boolean", description: "Waiting for an acknowledgement.", default: "false" },
    error: { type: "string | null", description: '`"timeout"` or the device\'s error text.' },
    latency: { type: "number | null", description: "Round trip of the last ack in milliseconds." },
    onCommand: {
      type: "(next: number) => void",
      description: "Called once per gesture, after the knob has been still for `settleMs`.",
      required: true,
    },
    onPress: {
      type: "() => void",
      description: "The push button: a press without turning, Enter or Space.",
    },
    pressLabel: {
      type: "string",
      description: "What a press does. Shown under the knob and read to screen readers.",
    },
    settleMs: {
      type: "number",
      description: "Quiet time before the value is sent. 0 sends every detent.",
      default: "300",
    },
    disabled: { type: "boolean", description: "", default: "false" },
  },
  "momentary-button": {
    label: { type: "ReactNode", description: "What the output is.", required: true },
    description: { type: "ReactNode", description: "Pin, what it drives. One line." },
    commanded: {
      type: "boolean | null",
      description: "`true` while held, `false` after the release.",
      required: true,
    },
    confirmed: {
      type: "boolean | null",
      description: "What the device last acknowledged. `null` until known.",
      required: true,
    },
    pending: { type: "boolean", description: "Waiting for an acknowledgement.", default: "false" },
    error: { type: "string | null", description: '`"timeout"` or the device\'s error text.' },
    latency: { type: "number | null", description: "Round trip of the last ack in milliseconds." },
    onCommand: {
      type: "(on: boolean) => void",
      description:
        "`true` at press, `false` on release, pointer cancel, blur, window blur, hidden tab, disable or unmount.",
      required: true,
    },
    action: {
      type: "string",
      description: "Button text while released.",
      default: '"Hold to run"',
    },
    disabled: {
      type: "boolean",
      description: "Going disabled mid-hold sends off.",
      default: "false",
    },
    labels: {
      type: "{ on?: string; off?: string }",
      description: "Words for the two states.",
      default: '{ on: "On", off: "Off" }',
    },
  },
  "pwm-slider": {
    label: { type: "ReactNode", description: "", required: true },
    description: { type: "ReactNode", description: "Pin, frequency. One line." },
    unit: {
      type: "string",
      description: "Duty in percent by default; set `min`, `max` and a unit for angles or speeds.",
      default: '"%"',
    },
    min: { type: "number", description: "", default: "0" },
    max: { type: "number", description: "", default: "100" },
    step: { type: "number", description: "", default: "1" },
    precision: { type: "number", description: "Decimal places.", default: "from `step`" },
    commanded: {
      type: "number | null",
      description: "The last committed value.",
      required: true,
    },
    confirmed: {
      type: "number | null",
      description: "What the device last acknowledged. Drawn as a mark on the track.",
      required: true,
    },
    pending: { type: "boolean", description: "Waiting for an acknowledgement.", default: "false" },
    error: { type: "string | null", description: '`"timeout"` or the device\'s error text.' },
    latency: { type: "number | null", description: "Round trip of the last ack in milliseconds." },
    onChange: {
      type: "(value: number) => void",
      description: "Called at most `rate` times a second while dragging. Send with `send`.",
    },
    onCommand: {
      type: "(value: number) => void",
      description: "Called once with the value a drag or key press ends on. Send with `command`.",
      required: true,
    },
    rate: { type: "number", description: "Streamed values per second.", default: "20" },
    disabled: { type: "boolean", description: "", default: "false" },
  },
  "d-pad": {
    label: { type: "ReactNode", description: "", default: '"Jog"' },
    description: { type: "ReactNode", description: "Machine, travel. One line." },
    unit: { type: "string", description: "Unit of the steps and positions.", default: '"mm"' },
    steps: {
      type: "number[]",
      description: "Step sizes to choose from.",
      default: "[0.1, 1, 10]",
    },
    defaultStep: { type: "number", description: "", default: "the second step" },
    onStepChange: { type: "(step: number) => void", description: "" },
    onJog: {
      type: "(move: { direction, x, y }) => void",
      description:
        "One step: `x` positive right, `y` positive up. Called at press, then every `repeatInterval` while held.",
      required: true,
    },
    onHome: { type: "() => void", description: "Shows a centre Home button." },
    repeatDelay: {
      type: "number",
      description: "Milliseconds held before repeating starts.",
      default: "400",
    },
    repeatInterval: {
      type: "number",
      description: "Milliseconds between repeated steps.",
      default: "150",
    },
    position: {
      type: "{ x?: number | null; y?: number | null }",
      description: "Where the device says it is. Leave out to hide the readouts.",
    },
    axes: { type: "{ x?: string; y?: string }", description: "Axis names.", default: '"X", "Y"' },
    pending: { type: "boolean", description: "Shows Waiting.", default: "false" },
    error: { type: "string | null", description: "Shown under the readouts." },
    disabled: {
      type: "boolean",
      description: "Going disabled mid-hold stops repeating.",
      default: "false",
    },
  },
  "odometry-plot": {
    path: {
      type: "ArrayLike<{ x: number; y: number }>",
      description: "Positions oldest first, in `unit`. `usePoseTrail` records them from a source.",
      required: true,
    },
    pose: {
      type: "{ x, y, heading } | null",
      description: "Current position and heading in degrees, counterclockwise from +x.",
    },
    title: { type: "ReactNode", description: "", default: '"Odometry"' },
    unit: { type: "string", description: "Unit of the coordinates.", default: '"m"' },
    minSpan: {
      type: "number",
      description: "Smallest half-width of the view, so a robot standing still is not zoomed in.",
      default: "1",
    },
  },
  "attitude-indicator": {
    roll: {
      type: "number | null",
      description:
        "Degrees, positive with the right side down. Wraps past 180. Without a number the readout shows `--`.",
      required: true,
    },
    pitch: {
      type: "number | null",
      description:
        "Degrees, positive with the nose up. Past 90 it folds back and the roll turns half a circle.",
      required: true,
    },
    invertRoll: {
      type: "boolean",
      description: "For a sensor that counts roll positive with the left side down.",
      default: "false",
    },
    invertPitch: {
      type: "boolean",
      description: "For a sensor that counts pitch positive with the nose down.",
      default: "false",
    },
    precision: { type: "number", description: "Decimal places in the readouts.", default: "0" },
    color: {
      type: "string",
      description: "Colour of the aircraft reference and the roll pointer. Any CSS colour.",
      default: "var(--primary)",
    },
    skyColor: {
      type: "string",
      description: "Any CSS colour.",
      default: "a light tone of the theme",
    },
    groundColor: {
      type: "string",
      description: "Any CSS colour.",
      default: "a dark tone of the theme",
    },
    title: { type: "ReactNode", description: "Header label.", default: '"Attitude"' },
  },
  compass: {
    heading: {
      type: "number | null",
      description:
        "Degrees clockwise from north, so 90 is east. Any number, wrapped into 0 to 360. Without a number the readout shows `--`.",
      required: true,
    },
    target: {
      type: "number | null",
      description:
        "The heading asked for, in the same degrees. Draws a marker on the card and adds the target and the turn to it to the readouts.",
    },
    precision: { type: "number", description: "Decimal places in the readouts.", default: "0" },
    color: {
      type: "string",
      description: "Colour of the lubber line. Any CSS colour.",
      default: "var(--primary)",
    },
    title: { type: "ReactNode", description: "Header label.", default: `"Compass"` },
  },
  "alarm-list": {
    alarms: {
      type: "AlarmRecord[]",
      description: "Most urgent first, as `useAlarms` returns them. Shelved ones list separately.",
      required: true,
    },
    title: { type: "ReactNode", description: "", default: '"Alarms"' },
    onAcknowledge: {
      type: "(id: string) => void",
      description: "Shows Acknowledge on unacknowledged rows.",
    },
    onAcknowledgeAll: { type: "() => void", description: "Shows Acknowledge all in the header." },
    onShelve: {
      type: "(id: string, minutes?: number) => void",
      description: "Shows Shelve on every row.",
    },
    onUnshelve: { type: "(id: string) => void", description: "Shows Unshelve on shelved alarms." },
    shelveMinutes: {
      type: "number",
      description: "Minutes Shelve hides an alarm for.",
      default: "until it clears",
    },
  },
  "meter-readout": {
    label: { type: "ReactNode", description: "", required: true },
    mode: { type: "string", description: "Measurement mode beside the label, such as `DC V`." },
    value: { type: "number | null", description: "`null` shows dashes.", required: true },
    unit: { type: "string", description: "Shown beside the display and on the statistics." },
    precision: { type: "number", description: "Decimal places on the display.", default: "3" },
    digits: { type: "number", description: "Digit positions on the display.", default: "5" },
    sampleKey: {
      type: "unknown",
      description:
        "Changes with every reading, such as the sample object, so repeated equal values still count toward the average.",
      default: "the value",
    },
    color: {
      type: '"red" | "amber" | "green" | "blue" | "white" | string',
      description: "Segment colour.",
      default: "`--primary`",
    },
  },
  "range-bar": {
    label: { type: "ReactNode", description: "", required: true },
    value: {
      type: "number | null",
      description: "`null` shows `--` and No data.",
      required: true,
    },
    unit: { type: "string", description: "Shown after the value, the setpoint and the scale." },
    min: { type: "number", description: "Low end of the scale.", required: true },
    max: { type: "number", description: "High end of the scale.", required: true },
    precision: { type: "number", description: "Decimal places.", default: "by magnitude" },
    thresholds: {
      type: "{ low?, high?, warnBelow?, warnAbove? }",
      description: "Alarm and warning limits. The warning limits bound the grey normal band.",
    },
    setpoint: {
      type: "number | null",
      description: "Confirmed setpoint, drawn as a solid triangle.",
    },
    commanded: {
      type: "number | null",
      description: "Setpoint sent but not confirmed, drawn hollow while it differs.",
    },
    recent: {
      type: "ArrayLike<number>",
      description: "Recent values; their spread is drawn as a line beside the track.",
    },
    orientation: {
      type: '"horizontal" | "vertical"',
      description: "Vertical suits levels and tanks.",
      default: '"horizontal"',
    },
  },
  "battery-indicator": {
    value: {
      type: "number | null",
      description: 'A percentage, or volts with `unit="V"`. `null` shows `--`.',
      required: true,
    },
    unit: { type: '"%" | "V"', description: "", default: '"%"' },
    min: { type: "number", description: "Empty, in the unit of `value`.", default: "0" },
    max: { type: "number", description: "Full, in the unit of `value`.", default: "100" },
    curve: {
      type: "[volts, percent][]",
      description: "Discharge curve for volts, interpolated between points. Replaces `min`/`max`.",
    },
    thresholds: {
      type: "{ low?, critical? }",
      description: "Percent at or below which the charge is low or critical.",
      default: "{ low: 20, critical: 10 }",
    },
    charging: { type: "boolean", description: "Draws a bolt over the glyph.", default: "false" },
    label: { type: "string", description: "Accessible name.", default: '"Battery"' },
    showValue: {
      type: "boolean",
      description: "Show the percentage, volts and state next to the glyph.",
      default: "true",
    },
  },
  "signal-strength": {
    value: {
      type: "number | null",
      description: "RSSI in dBm, or quality in percent. `null` shows `--`.",
      required: true,
    },
    unit: { type: '"dBm" | "%"', description: "", default: '"dBm"' },
    bars: { type: "number", description: "", default: "4" },
    thresholds: {
      type: "number[]",
      description: "The reading each bar needs, lowest first. Sets the number of bars.",
      default: "by unit",
    },
    label: { type: "string", description: "Accessible name.", default: '"Signal strength"' },
    showValue: {
      type: "boolean",
      description: "Show the reading next to the bars.",
      default: "true",
    },
  },
  "connection-status": {
    source: {
      type: "{ status?, received }",
      description: "Any source handle. Without `status` it reads open once a message arrives.",
    },
    status: {
      type: '"idle" | "connecting" | "open" | "closed" | "error" | "unsupported"',
      description: "Overrides the source's status.",
      default: '"idle"',
    },
    attempts: {
      type: "number",
      description: "Overrides the attempts counted from status changes.",
    },
    lastMessageAt: {
      type: "number | null",
      description: "Epoch milliseconds. Overrides the time tracked from `source.received`.",
    },
    staleAfter: {
      type: "number",
      description: "Milliseconds an open link may stay quiet before it reads Stale.",
      default: "5000",
    },
    label: { type: "ReactNode", description: "Shown before the state; also the accessible name." },
  },
  "setpoint-input": {
    label: { type: "ReactNode", description: "", required: true },
    description: {
      type: "ReactNode",
      description: "Secondary line, such as the output it drives.",
    },
    unit: { type: "string", description: "Shown after every value and in the range hint." },
    min: { type: "number", description: "Lowest value the input will send.", required: true },
    max: { type: "number", description: "Highest value the input will send.", required: true },
    step: {
      type: "number",
      description: "Arrow keys and buttons move by one step, Shift or Page Up/Down by ten.",
      default: "1",
    },
    precision: { type: "number", description: "Decimal places.", default: "from `step`" },
    commanded: {
      type: "number | null",
      description: "What the user last asked for.",
      required: true,
    },
    confirmed: {
      type: "number | null",
      description: "What the device last acknowledged. `null` shows Unknown.",
      required: true,
    },
    pending: {
      type: "boolean",
      description: "A command is waiting for its ack.",
      default: "false",
    },
    error: { type: "string | null", description: '`"timeout"` or the device\'s error text.' },
    latency: { type: "number | null", description: "Round trip of the last ack in milliseconds." },
    value: {
      type: "number | null",
      description: "The measured value the setpoint drives. Leave out to hide the readout.",
    },
    onCommand: {
      type: "(next: number) => void",
      description: "Called once per applied value.",
      required: true,
    },
    confirm: {
      type: "boolean | number",
      description: "Ask for a second press: always with `true`, or for changes larger than this.",
      default: "false",
    },
    disabled: { type: "boolean", description: "", default: "false" },
  },
  "strip-chart": {
    series: {
      type: "{ id, label?, unit?, color?, min?, max?, points }[]",
      description:
        "Series to draw. `points` are `{ t, v }` with `t` in milliseconds, oldest first. `useStripSeries` builds them from any source.",
      required: true,
    },
    title: { type: "ReactNode", description: "", default: '"Trend"' },
    seconds: { type: "number", description: "Width of the visible window.", default: "60" },
    min: {
      type: "number",
      description: "Fixed lower bound for an overlay chart.",
      default: "from the data",
    },
    max: {
      type: "number",
      description: "Fixed upper bound for an overlay chart.",
      default: "from the data",
    },
    layout: {
      type: '"auto" | "overlay" | "stacked"',
      description: "`auto` gives each series its own lane when units differ.",
      default: '"auto"',
    },
    staleAfter: {
      type: "number",
      description: "Milliseconds without a sample before a series is stale and its line breaks.",
      default: "5000",
    },
    height: { type: "number", description: "Plot height in pixels.", default: "200" },
    paused: { type: "boolean", description: "Control pausing from outside." },
    onPausedChange: { type: "(paused: boolean) => void", description: "" },
    exportName: {
      type: "string",
      description: "CSV file name without the extension.",
      default: '"benchcn-trend"',
    },
  },
  "sensor-tile": {
    label: { type: "ReactNode", description: "", required: true },
    value: {
      type: "number | null",
      description: "`null` renders a dash and the No data state.",
      required: true,
    },
    unit: { type: "string", description: "Shown after the value and in the range caption." },
    precision: { type: "number", description: "Decimal places.", default: "by magnitude" },
    thresholds: {
      type: "{ min?, max?, low?, high?, warnBelow?, warnAbove? }",
      description: "Range of the bar and the alarm and warning limits, all in the value's unit.",
    },
    history: {
      type: "ArrayLike<number>",
      description: "Recent values, oldest first, for the sparkline.",
    },
    updatedAt: {
      type: "number",
      description: "Milliseconds timestamp of the value; enables the age and stale check.",
    },
    staleAfter: {
      type: "number",
      description: "Milliseconds before a reading counts as stale.",
      default: "10000",
    },
    state: {
      type: '"ok" | "warn" | "alarm" | "stale" | "unknown"',
      description: "Override the derived state.",
    },
  },
  oscilloscope: {
    channels: {
      type: "ScopeChannel[]",
      description: "One entry per trace. See ScopeChannel below.",
      required: true,
    },
    timebase: {
      type: "number",
      description: "Seconds per horizontal division.",
      default: "0.0002",
    },
    trigger: { type: "ScopeTrigger", description: "See ScopeTrigger below.", default: "{}" },
    persistence: {
      type: "number",
      description:
        "0 clears each frame; up to 1 leaves fading trails. Ignored under reduced motion.",
      default: "0.35",
    },
    running: { type: "boolean", description: "Stop freezes the display.", default: "true" },
    divisions: {
      type: "{ x: number; y: number }",
      description: "Graticule divisions.",
      default: "{ x: 10, y: 8 }",
    },
    cursors: {
      type: '"off" | "time" | "voltage"',
      description:
        "Shows cursors A and B with their readouts. Time reads from the trigger point, voltage from the trigger source's zero.",
      default: '"off"',
    },
    onTriggerLevelChange: {
      type: "(level: number) => void",
      description: "Makes the trigger level draggable on the screen.",
    },
    title: { type: "ReactNode", description: "Header label.", default: '"Oscilloscope"' },
    measurements: {
      type: "MeasurementKey[] | false",
      description: "Which automatic measurements to show for the trigger source.",
      default: '["frequency", "period", "peakToPeak", "rms", "mean"]',
    },
  },
  "oscilloscope-channel": scopeChannel,
  "oscilloscope-trigger": scopeTrigger,
  "spectrum-analyzer": {
    channels: {
      type: "SpectrumChannel[]",
      description: "One entry per trace. See SpectrumChannel below.",
      required: true,
    },
    fftSize: {
      type: "number",
      description:
        "FFT length in samples, rounded to a power of two from 64 to 65536. Longer resolves closer tones and needs more samples.",
      default: "4096",
    },
    window: {
      type: '"hann" | "hamming" | "blackman-harris" | "flat-top" | "rectangular"',
      description:
        "Hann for general use, Blackman-Harris to see small tones beside large ones, flat top to read a level exactly.",
      default: '"hann"',
    },
    averages: {
      type: "number",
      description: "Sweeps averaged together, as power. 1 turns averaging off.",
      default: "1",
    },
    maxHold: {
      type: "boolean",
      description: "Adds a trace that keeps the highest level each bin has reached.",
      default: "false",
    },
    frequencyScale: { type: '"linear" | "log"', description: "", default: '"linear"' },
    minFrequency: {
      type: "number",
      description: "Left edge of the screen in hertz, and as far left as it zooms out.",
      default: "0, or one bin on a log axis",
    },
    maxFrequency: {
      type: "number",
      description: "Right edge of the screen in hertz, and as far right as it zooms out.",
      default: "half the sample rate",
    },
    zoomable: {
      type: "boolean",
      description:
        "A drag across the screen zooms into that band, and a double-click shows the full span again.",
      default: "true",
    },
    reference: {
      type: "number",
      description: "Level at the top of the screen, in decibels.",
      default: "0",
    },
    dbPerDiv: { type: "number", description: "Vertical scale.", default: "10" },
    source: {
      type: "string",
      description: "Channel id the marker, the peaks and the measurements read.",
      default: "first channel",
    },
    marker: {
      type: '"off" | "peak" | "manual"',
      description:
        "`peak` follows the highest peak. `manual` is dragged or stepped with the arrow keys.",
      default: '"off"',
    },
    peaks: {
      type: "number",
      description: "How many peaks to number on the screen and list in the peak table.",
      default: "0",
    },
    harmonics: {
      type: "number",
      description: "Highest harmonic counted into THD. Harmonics above Nyquist are left out.",
      default: "10",
    },
    running: { type: "boolean", description: "Stop freezes the display.", default: "true" },
    divisions: {
      type: "{ x: number; y: number }",
      description: "Graticule divisions.",
      default: "{ x: 10, y: 10 }",
    },
    title: { type: "ReactNode", description: "Header label.", default: '"Spectrum analyzer"' },
    measurements: {
      type: "SpectrumMeasurementKey[] | false",
      description:
        "Which measurements to show for the source channel. `noiseFloor` is also available.",
      default: '["frequency", "level", "thd", "snr", "sinad"]',
    },
  },
  spectrogram: {
    data: {
      type: "ArrayLike<number> | () => ArrayLike<number>",
      description:
        "Samples, newest last, at least `fftSize` of them. Pass a function and the spectrogram pulls fresh samples for every row without re-rendering.",
      required: true,
    },
    sampleRate: { type: "number", description: "Samples per second.", required: true },
    unit: {
      type: "string",
      description:
        "Unit of the samples. Levels are decibels relative to 1 of it RMS, so volts read in dBV.",
      default: '"V"',
    },
    fftSize: {
      type: "number",
      description:
        "FFT length in samples, rounded to a power of two from 64 to 65536. Longer resolves closer tones and follows changes more slowly.",
      default: "2048",
    },
    window: {
      type: '"hann" | "hamming" | "blackman-harris" | "flat-top" | "rectangular"',
      description: "Hann for general use, Blackman-Harris to see small tones beside large ones.",
      default: '"hann"',
    },
    frequencyScale: { type: '"linear" | "log"', description: "", default: '"linear"' },
    minFrequency: {
      type: "number",
      description: "Low end of the frequency axis in hertz.",
      default: "0, or one bin on a log axis",
    },
    maxFrequency: {
      type: "number",
      description: "High end of the frequency axis in hertz.",
      default: "half the sample rate",
    },
    reference: {
      type: "number",
      description: "Level at the top of the colour map, in decibels.",
      default: "0",
    },
    range: {
      type: "number",
      description: "Decibels the colour map covers below `reference`.",
      default: "80",
    },
    seconds: {
      type: "number",
      description: "Seconds of history the screen holds.",
      default: "10",
    },
    orientation: {
      type: '"vertical" | "horizontal"',
      description:
        "`vertical` is a waterfall with frequency across and the newest row on top. `horizontal` runs time across with the newest on the right and frequency up the side.",
      default: '"vertical"',
    },
    colorMap: {
      type: '"inferno" | "viridis" | string[]',
      description:
        "A named map, or your own `#rrggbb` stops, evenly spaced from the lowest level to the highest.",
      default: '"inferno"',
    },
    running: { type: "boolean", description: "Stop freezes the display.", default: "true" },
    title: { type: "ReactNode", description: "Header label.", default: '"Spectrogram"' },
  },
  "thermal-grid": {
    data: {
      type: "ArrayLike<number> | () => ArrayLike<number>",
      description:
        "One value per cell, row by row from the top left. Pass a function and the grid pulls a fresh frame every time it draws without re-rendering.",
      required: true,
    },
    rows: { type: "number", description: "Cells down.", required: true },
    columns: { type: "number", description: "Cells across.", required: true },
    min: {
      type: "number",
      description: "Value painted in the first colour of the map.",
      default: "the coldest cell",
    },
    max: {
      type: "number",
      description: "Value painted in the last colour of the map.",
      default: "the hottest cell",
    },
    unit: { type: "string", description: "Shown after every value.", default: '"°C"' },
    colorMap: {
      type: '"inferno" | "viridis" | string[]',
      description:
        "A named map, or your own `#rrggbb` stops, evenly spaced from the lowest value to the highest.",
      default: '"inferno"',
    },
    smooth: {
      type: "boolean",
      description: "Blends from one cell to the next. Off paints every cell as a hard square.",
      default: "false",
    },
    mirror: {
      type: "boolean",
      description:
        "Swaps left and right, for a sensor that faces the person looking at the screen.",
      default: "false",
    },
    flip: {
      type: "boolean",
      description: "Swaps top and bottom, for a sensor mounted upside down.",
      default: "false",
    },
    running: { type: "boolean", description: "Stop freezes the frame.", default: "true" },
    title: { type: "ReactNode", description: "Header label.", default: '"Thermal grid"' },
  },
  "spectrum-analyzer-channel": {
    id: { type: "string", description: "Unique channel id.", required: true },
    data: {
      type: "ArrayLike<number> | () => ArrayLike<number>",
      description:
        "Samples, newest last, at least `fftSize` of them. Pass a function and the analyzer pulls fresh samples every frame without re-rendering.",
      required: true,
    },
    sampleRate: { type: "number", description: "Samples per second.", required: true },
    label: { type: "string", description: "Shown in the readout.", default: '"CH1"' },
    color: {
      type: "string",
      description: "Any CSS colour.",
      default: "var(--channel-n, var(--chart-n))",
    },
    unit: {
      type: "string",
      description:
        "Unit of the samples. Levels are decibels relative to 1 of it RMS, so volts read in dBV.",
      default: '"V"',
    },
    visible: {
      type: "boolean",
      description: "Hide the trace but keep the channel.",
      default: "true",
    },
  },
  "logic-analyzer": {
    lanes: {
      type: "LogicLane[]",
      description: "`{ id, label?, color?, data, sampleRate }` with data as 0/1 levels.",
      required: true,
    },
    decode: {
      type: "LogicDecode",
      description:
        '`{ protocol: "i2c", sda, scl }`, `{ protocol: "spi", sclk, mosi, miso?, cs?, mode?, bitOrder?, csActiveLow?, wordSize? }` or `{ protocol: "uart", rx, baudRate, dataBits?, parity?, stopBits?, idleHigh? }` or `{ protocol: "modbus", rx, baudRate, parity?, stopBits?, idleHigh? }`. Lanes are named by id; frames are drawn above SDA, MOSI or the serial line.',
    },
    window: {
      type: "{ start: number; end: number }",
      description: "Visible window in seconds. Omit to let the analyzer manage zoom and pan.",
    },
    onWindowChange: {
      type: "(window) => void",
      description: "Fires on zoom, pan, fit and list clicks.",
    },
    laneHeight: { type: "number", description: "Pixels per lane.", default: "36" },
    list: { type: "boolean", description: "Show the decoded transaction list.", default: "true" },
    title: { type: "ReactNode", description: "Header label.", default: '"Logic analyzer"' },
  },
  "actuator-control": {
    label: { type: "ReactNode", description: "What the actuator is.", required: true },
    description: { type: "ReactNode", description: "Pin, timeout, fail-safe. One line." },
    commanded: {
      type: "boolean | null",
      description: "What the user last asked for.",
      required: true,
    },
    confirmed: {
      type: "boolean | null",
      description: "What the device last acknowledged. `null` until known.",
      required: true,
    },
    pending: { type: "boolean", description: "Waiting for an acknowledgement.", default: "false" },
    error: {
      type: "string | null",
      description: '`"timeout"` or the device\'s error text.',
      default: "null",
    },
    latency: {
      type: "number | null",
      description: "Last round trip in milliseconds.",
      default: "null",
    },
    onCommand: {
      type: "(next: boolean) => void",
      description: "Send the command. Called once per completed hold.",
      required: true,
    },
    holdMs: {
      type: "number",
      description: "Hold time before the command fires. 0 makes it a tap.",
      default: "600",
    },
    disabled: { type: "boolean", description: "", default: "false" },
    labels: {
      type: "{ on?: string; off?: string }",
      description: "Words for the two states.",
      default: '{ on: "On", off: "Off" }',
    },
  },
};
