<p align="center">
  <img src="./.github/assets/og.png" alt="benchcn: Hardware UI for shadcn/ui, beside an oscilloscope screen showing a sine and a square wave" />
</p>

<h1 align="center">benchcn</h1>

<p align="center">
  Hardware and maker UI components for shadcn/ui.<br/>
  Instruments that work, not instruments that look like it.
</p>

<p align="center">
  <a href="https://ui.shadcn.com"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/shadcn%2Fui-ffffff.svg?logo=shadcnui&logoColor=black&variant=branded&size=xs" /><img src="https://shieldcn.dev/badge/shadcn%2Fui-000000.svg?logo=shadcnui&logoColor=white&variant=branded&size=xs" alt="shadcn/ui" /></picture></a>
  <a href="https://github.com/nathan-abela/benchcn/actions/workflows/ci.yml"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/ci/nathan-abela/benchcn.svg?size=xs&mode=dark" /><img src="https://shieldcn.dev/github/ci/nathan-abela/benchcn.svg?size=xs&mode=light" alt="CI" /></picture></a>
  <a href="https://github.com/nathan-abela/benchcn/blob/main/LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/license/nathan-abela/benchcn.svg?size=xs&mode=dark" /><img src="https://shieldcn.dev/github/license/nathan-abela/benchcn.svg?size=xs&mode=light" alt="License" /></picture></a>
  <a href="https://github.com/nathan-abela/benchcn/stargazers"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/stars/nathan-abela/benchcn.svg?size=xs&mode=dark" /><img src="https://shieldcn.dev/github/stars/nathan-abela/benchcn.svg?size=xs&mode=light" alt="Stars" /></picture></a>
  <a href="https://github.com/nathan-abela/benchcn"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/views/repo/nathan-abela/benchcn.svg?size=xs&mode=dark" /><img src="https://shieldcn.dev/views/repo/nathan-abela/benchcn.svg?size=xs&mode=light" alt="Views" /></picture></a>
</p>

<p align="center">
  <a href="https://nathan-abela.github.io/benchcn/docs">Docs</a> ·
  <a href="https://nathan-abela.github.io/benchcn/docs/installation">Installation</a> ·
  <a href="https://nathan-abela.github.io/benchcn/docs/components">Components</a> ·
  <a href="https://nathan-abela.github.io/benchcn/docs/blocks">Blocks</a>
</p>

Oscilloscope, logic analyzer, strip chart, meter, seven-segment, LCD and OLED displays, GPIO pinout maps and wiring tables, register and timing diagrams, a serial console, an alarm list, and controls that know the difference between _commanded_ and _confirmed_. Every component is live against a mock device out of the box and connects to real hardware through small data-source hooks.

## What is in it

- **Readouts:** sensor tile, range bar, meter readout with hold and min/max/avg, battery indicator, signal strength, connection status, alarm list with acknowledgement and shelving, odometry plot, attitude indicator for roll and pitch, compass with a target marker, thermal grid for array sensors such as the AMG8833 and the MLX90640.
- **Controls:** actuator control, setpoint input, rotary encoder, PWM slider, momentary button and d-pad, all tracking commanded vs. confirmed through the device's acknowledgements, plus an emergency stop with a two-step reset and a joystick for touch, keys or a gamepad.
- **Displays:** status LED, seven-segment display, character LCD, OLED display, LED matrix, LED bar.
- **Signals:** oscilloscope with cursors, FFT spectrum analyzer with THD, SNR and SINAD, spectrogram with a scrolling waterfall, logic analyzer with I²C, SPI, UART and Modbus RTU decode, strip chart with CSV export.
- **Comms:** serial console, CAN bus monitor with changed bytes marked and a trace, I²C scanner that checks a bus against your parts list.
- **Board and docs:** pinout header with four boards, wiring table, bitfield diagram, timing diagram.
- **Blocks:** power bench, robot, 3D printer, signal analyzer, thermal camera, plant monitor and weather station, each with an 800×480 kiosk layout.
- **Data:** sources for the mock device, WebSocket, Web Serial, ROS 2 through rosbridge and FRC NetworkTables 4, plus a ring buffer, strip-chart series and alarm rules. Pure I²C, SPI, UART and Modbus RTU decoders with encoders and tests, and an slcan parser for serial CAN adapters.

## Studio

The [Studio](https://nathan-abela.github.io/benchcn/studio) lays out a dashboard before you write it: add components to a grid, bind them to the mock device or your own WebSocket, and export one `dashboard.tsx` with the `shadcn add` command for everything it uses.

## Install

Add the registry once to `components.json`:

```json
{
  "registries": {
    "@benchcn": "https://nathan-abela.github.io/benchcn/r/{name}.json"
  }
}
```

Then add components:

```bash
pnpm dlx shadcn@latest add @benchcn/sensor-tile
```

## Both ends of the wire

Devices speak a tiny newline-delimited JSON protocol, `benchcn/0`:

```json
{"ch":"soil","v":42,"u":"%","t":1731000000}
{"cmd":"set","n":17,"id":"pump","v":true}
{"ack":17,"ok":true,"id":"pump","v":true}
```

The [wire protocol](https://nathan-abela.github.io/benchcn/docs/wire-protocol) page has every message, including numeric setpoints and the hello that announces channels.

## Theming

Chrome follows your shadcn tokens. Channels use `--channel-1` to `--channel-4`, falling back to `--chart-1` to `--chart-5`. Physical colours (LEDs, backlights, segments) are a `color` prop. Two extra tokens, `--success` and `--warning`, come with `@benchcn/tokens`.

## AI assistants

The docs work as well for an assistant as for a person: every page has a Markdown twin (append `.md` to the URL), the site serves `llms.txt` and `llms-full.txt`, and each component page has a **Copy prompt** button. A skill that teaches an assistant which component and data source to reach for lives in [.agents/skills/benchcn](.agents/skills/benchcn/SKILL.md):

```bash
npx skills add nathan-abela/benchcn -s benchcn
```

## Development

```bash
pnpm install
pnpm dev        # http://localhost:3000/benchcn/
pnpm check      # lint, format, typecheck, tests
pnpm build      # registry, then the static site in dist/client
pnpm e2e        # Playwright smoke test against the static build
```

[AGENTS.md](AGENTS.md) has the folder map, conventions and the end-to-end recipe for adding a component.

## License

MIT. Board pinouts are typed from the official datasheets cited in each data file. No artwork from Fritzing, Wokwi or pinout.xyz is used.
