import { type ComponentType, lazy } from "react";

import type { PlaceholderHeights } from "@/components/site/placeholder";

import actuatorControlSource from "./actuator-control-demo.tsx?raw";
import alarmListSource from "./alarm-list-demo.tsx?raw";
import attitudeIndicatorSource from "./attitude-indicator-demo.tsx?raw";
import batteryIndicatorSource from "./battery-indicator-demo.tsx?raw";
import bitfieldDiagramSource from "./bitfield-diagram-demo.tsx?raw";
import canMonitorSource from "./can-monitor-demo.tsx?raw";
import characterLcdSource from "./character-lcd-demo.tsx?raw";
import compassSource from "./compass-demo.tsx?raw";
import connectionStatusSource from "./connection-status-demo.tsx?raw";
import dPadSource from "./d-pad-demo.tsx?raw";
import emergencyStopSource from "./emergency-stop-demo.tsx?raw";
import i2cScannerSource from "./i2c-scanner-demo.tsx?raw";
import joystickSource from "./joystick-demo.tsx?raw";
import ledBarSource from "./led-bar-demo.tsx?raw";
import ledMatrixSource from "./led-matrix-demo.tsx?raw";
import logicAnalyzerSource from "./logic-analyzer-demo.tsx?raw";
import meterReadoutSource from "./meter-readout-demo.tsx?raw";
import momentaryButtonSource from "./momentary-button-demo.tsx?raw";
import odometryPlotSource from "./odometry-plot-demo.tsx?raw";
import oledDisplaySource from "./oled-display-demo.tsx?raw";
import oscilloscopeSource from "./oscilloscope-demo.tsx?raw";
import pinoutHeaderSource from "./pinout-header-demo.tsx?raw";
import plantMonitorSource from "./plant-monitor-demo.tsx?raw";
import powerBenchSource from "./power-bench-demo.tsx?raw";
import printerSource from "./printer-demo.tsx?raw";
import pwmSliderSource from "./pwm-slider-demo.tsx?raw";
import rangeBarSource from "./range-bar-demo.tsx?raw";
import robotSource from "./robot-demo.tsx?raw";
import rotaryEncoderSource from "./rotary-encoder-demo.tsx?raw";
import sensorTileSource from "./sensor-tile-demo.tsx?raw";
import serialConsoleSource from "./serial-console-demo.tsx?raw";
import setpointInputSource from "./setpoint-input-demo.tsx?raw";
import sevenSegmentSource from "./seven-segment-demo.tsx?raw";
import signalAnalyzerSource from "./signal-analyzer-demo.tsx?raw";
import signalStrengthSource from "./signal-strength-demo.tsx?raw";
import spectrogramSource from "./spectrogram-demo.tsx?raw";
import spectrumAnalyzerSource from "./spectrum-analyzer-demo.tsx?raw";
import statusLedSource from "./status-led-demo.tsx?raw";
import stripChartSource from "./strip-chart-demo.tsx?raw";
import thermalCameraSource from "./thermal-camera-demo.tsx?raw";
import thermalGridSource from "./thermal-grid-demo.tsx?raw";
import timingDiagramSource from "./timing-diagram-demo.tsx?raw";
import weatherStationSource from "./weather-station-demo.tsx?raw";
import wiringTableSource from "./wiring-table-demo.tsx?raw";

export type Demo = {
  component: ComponentType;
  source: string;
  placeholder: PlaceholderHeights;
};

export const demos: Record<string, Demo> = {
  oscilloscope: {
    component: lazy(() =>
      import("./oscilloscope-demo").then((m) => ({ default: m.OscilloscopeDemo })),
    ),
    source: oscilloscopeSource,
    placeholder: { base: 551, sm: 645, md: 546, lg: 673, xl: 650 },
  },
  "spectrum-analyzer": {
    component: lazy(() =>
      import("./spectrum-analyzer-demo").then((m) => ({ default: m.SpectrumAnalyzerDemo })),
    ),
    source: spectrumAnalyzerSource,
    placeholder: { base: 908, sm: 944, md: 833, lg: 962, xl: 939 },
  },
  spectrogram: {
    component: lazy(() =>
      import("./spectrogram-demo").then((m) => ({ default: m.SpectrogramDemo })),
    ),
    source: spectrogramSource,
    placeholder: { base: 523, sm: 661, md: 558, lg: 741, xl: 718 },
  },
  "thermal-grid": {
    component: lazy(() =>
      import("./thermal-grid-demo").then((m) => ({ default: m.ThermalGridDemo })),
    ),
    source: thermalGridSource,
    placeholder: { base: 464, sm: 611, md: 534, lg: 686, xl: 665 },
  },
  "logic-analyzer": {
    component: lazy(() =>
      import("./logic-analyzer-demo").then((m) => ({ default: m.LogicAnalyzerDemo })),
    ),
    source: logicAnalyzerSource,
    placeholder: { base: 385, sm: 329 },
  },
  "actuator-control": {
    component: lazy(() =>
      import("./actuator-control-demo").then((m) => ({ default: m.ActuatorControlDemo })),
    ),
    source: actuatorControlSource,
    placeholder: { base: 448 },
  },
  "setpoint-input": {
    component: lazy(() =>
      import("./setpoint-input-demo").then((m) => ({ default: m.SetpointInputDemo })),
    ),
    source: setpointInputSource,
    placeholder: { base: 606, sm: 496 },
  },
  "status-led": {
    component: lazy(() => import("./status-led-demo").then((m) => ({ default: m.StatusLedDemo }))),
    source: statusLedSource,
    placeholder: { base: 152, sm: 100 },
  },
  "seven-segment": {
    component: lazy(() =>
      import("./seven-segment-demo").then((m) => ({ default: m.SevenSegmentDemo })),
    ),
    source: sevenSegmentSource,
    placeholder: { base: 256 },
  },
  "sensor-tile": {
    component: lazy(() =>
      import("./sensor-tile-demo").then((m) => ({ default: m.SensorTileDemo })),
    ),
    source: sensorTileSource,
    placeholder: { base: 754, sm: 396, lg: 258 },
  },
  "emergency-stop": {
    component: lazy(() =>
      import("./emergency-stop-demo").then((m) => ({ default: m.EmergencyStopDemo })),
    ),
    source: emergencyStopSource,
    placeholder: { base: 278 },
  },
  joystick: {
    component: lazy(() => import("./joystick-demo").then((m) => ({ default: m.JoystickDemo }))),
    source: joystickSource,
    placeholder: { base: 298 },
  },
  "rotary-encoder": {
    component: lazy(() =>
      import("./rotary-encoder-demo").then((m) => ({ default: m.RotaryEncoderDemo })),
    ),
    source: rotaryEncoderSource,
    placeholder: { base: 326 },
  },
  "momentary-button": {
    component: lazy(() =>
      import("./momentary-button-demo").then((m) => ({ default: m.MomentaryButtonDemo })),
    ),
    source: momentaryButtonSource,
    placeholder: { base: 198 },
  },
  "pwm-slider": {
    component: lazy(() => import("./pwm-slider-demo").then((m) => ({ default: m.PwmSliderDemo }))),
    source: pwmSliderSource,
    placeholder: { base: 223 },
  },
  "d-pad": {
    component: lazy(() => import("./d-pad-demo").then((m) => ({ default: m.DPadDemo }))),
    source: dPadSource,
    placeholder: { base: 380, sm: 246 },
  },
  "odometry-plot": {
    component: lazy(() =>
      import("./odometry-plot-demo").then((m) => ({ default: m.OdometryPlotDemo })),
    ),
    source: odometryPlotSource,
    placeholder: { base: 361, sm: 500, md: 439, lg: 500 },
  },
  "attitude-indicator": {
    component: lazy(() =>
      import("./attitude-indicator-demo").then((m) => ({ default: m.AttitudeIndicatorDemo })),
    ),
    source: attitudeIndicatorSource,
    placeholder: { base: 613, sm: 535, md: 431, lg: 557 },
  },
  compass: {
    component: lazy(() => import("./compass-demo").then((m) => ({ default: m.CompassDemo }))),
    source: compassSource,
    placeholder: { base: 677, sm: 535, md: 455, lg: 557 },
  },
  robot: {
    component: lazy(() => import("./robot-demo").then((m) => ({ default: m.RobotDemo }))),
    source: robotSource,
    placeholder: { base: 2260, sm: 1424, md: 1374, lg: 1104, xl: 1104 },
  },
  "alarm-list": {
    component: lazy(() => import("./alarm-list-demo").then((m) => ({ default: m.AlarmListDemo }))),
    source: alarmListSource,
    placeholder: { base: 382, sm: 358 },
  },
  "meter-readout": {
    component: lazy(() =>
      import("./meter-readout-demo").then((m) => ({ default: m.MeterReadoutDemo })),
    ),
    source: meterReadoutSource,
    placeholder: { base: 190 },
  },
  "range-bar": {
    component: lazy(() => import("./range-bar-demo").then((m) => ({ default: m.RangeBarDemo }))),
    source: rangeBarSource,
    placeholder: { base: 462, sm: 234, md: 462, lg: 234 },
  },
  "battery-indicator": {
    component: lazy(() =>
      import("./battery-indicator-demo").then((m) => ({ default: m.BatteryIndicatorDemo })),
    ),
    source: batteryIndicatorSource,
    placeholder: { base: 108, sm: 76, md: 108, lg: 76 },
  },
  "signal-strength": {
    component: lazy(() =>
      import("./signal-strength-demo").then((m) => ({ default: m.SignalStrengthDemo })),
    ),
    source: signalStrengthSource,
    placeholder: { base: 104 },
  },
  "connection-status": {
    component: lazy(() =>
      import("./connection-status-demo").then((m) => ({ default: m.ConnectionStatusDemo })),
    ),
    source: connectionStatusSource,
    placeholder: { base: 188 },
  },
  "strip-chart": {
    component: lazy(() =>
      import("./strip-chart-demo").then((m) => ({ default: m.StripChartDemo })),
    ),
    source: stripChartSource,
    placeholder: { base: 567, lg: 361 },
  },
  "character-lcd": {
    component: lazy(() =>
      import("./character-lcd-demo").then((m) => ({ default: m.CharacterLcdDemo })),
    ),
    source: characterLcdSource,
    placeholder: { base: 436, sm: 347, md: 437, lg: 347 },
  },
  "oled-display": {
    component: lazy(() =>
      import("./oled-display-demo").then((m) => ({ default: m.OledDisplayDemo })),
    ),
    source: oledDisplaySource,
    placeholder: { base: 300, lg: 196 },
  },
  "led-matrix": {
    component: lazy(() => import("./led-matrix-demo").then((m) => ({ default: m.LedMatrixDemo }))),
    source: ledMatrixSource,
    placeholder: { base: 308, sm: 208, md: 308, lg: 208 },
  },
  "led-bar": {
    component: lazy(() => import("./led-bar-demo").then((m) => ({ default: m.LedBarDemo }))),
    source: ledBarSource,
    placeholder: { base: 283, sm: 140, md: 283, lg: 140 },
  },
  "pinout-header": {
    component: lazy(() =>
      import("./pinout-header-demo").then((m) => ({ default: m.PinoutHeaderDemo })),
    ),
    source: pinoutHeaderSource,
    placeholder: { base: 877, sm: 783, md: 819, lg: 761 },
  },
  "wiring-table": {
    component: lazy(() =>
      import("./wiring-table-demo").then((m) => ({ default: m.WiringTableDemo })),
    ),
    source: wiringTableSource,
    placeholder: { base: 364, sm: 296, md: 364, lg: 296 },
  },
  "bitfield-diagram": {
    component: lazy(() =>
      import("./bitfield-diagram-demo").then((m) => ({ default: m.BitfieldDiagramDemo })),
    ),
    source: bitfieldDiagramSource,
    placeholder: { base: 832, sm: 720, md: 832, lg: 720 },
  },
  "timing-diagram": {
    component: lazy(() =>
      import("./timing-diagram-demo").then((m) => ({ default: m.TimingDiagramDemo })),
    ),
    source: timingDiagramSource,
    placeholder: { base: 592, sm: 544, md: 560, lg: 544 },
  },
  "power-bench": {
    component: lazy(() =>
      import("./power-bench-demo").then((m) => ({ default: m.PowerBenchDemo })),
    ),
    source: powerBenchSource,
    placeholder: { base: 1746, sm: 1422, md: 1216, xl: 1042 },
  },
  "plant-monitor": {
    component: lazy(() =>
      import("./plant-monitor-demo").then((m) => ({ default: m.PlantMonitorDemo })),
    ),
    source: plantMonitorSource,
    placeholder: { base: 1099, sm: 831, lg: 566 },
  },
  "signal-analyzer": {
    component: lazy(() =>
      import("./signal-analyzer-demo").then((m) => ({ default: m.SignalAnalyzerDemo })),
    ),
    source: signalAnalyzerSource,
    placeholder: { base: 1157, sm: 1711, md: 1336, lg: 766, xl: 767 },
  },
  printer: {
    component: lazy(() => import("./printer-demo").then((m) => ({ default: m.PrinterDemo }))),
    source: printerSource,
    placeholder: { base: 3153, sm: 2137, md: 2161, lg: 1648, xl: 1648 },
  },
  "thermal-camera": {
    component: lazy(() =>
      import("./thermal-camera-demo").then((m) => ({ default: m.ThermalCameraDemo })),
    ),
    source: thermalCameraSource,
    placeholder: { base: 819, sm: 984, md: 867, lg: 1059, xl: 1038 },
  },
  "weather-station": {
    component: lazy(() =>
      import("./weather-station-demo").then((m) => ({ default: m.WeatherStationDemo })),
    ),
    source: weatherStationSource,
    placeholder: { base: 889, sm: 920, md: 451, lg: 483, xl: 478 },
  },
  "can-monitor": {
    component: lazy(() =>
      import("./can-monitor-demo").then((m) => ({ default: m.CanMonitorDemo })),
    ),
    source: canMonitorSource,
    placeholder: { base: 426, sm: 386, md: 426, lg: 386 },
  },
  "i2c-scanner": {
    component: lazy(() =>
      import("./i2c-scanner-demo").then((m) => ({ default: m.I2cScannerDemo })),
    ),
    source: i2cScannerSource,
    placeholder: { base: 412, sm: 502, md: 485, lg: 264, xl: 257 },
  },
  "serial-console": {
    component: lazy(() =>
      import("./serial-console-demo").then((m) => ({ default: m.SerialConsoleDemo })),
    ),
    source: serialConsoleSource,
    placeholder: { base: 334 },
  },
};

/** Rewrites repo import paths to the paths the shadcn CLI installs into a user's project. */
export function publicSource(source: string): string {
  return source
    .replaceAll(/@\/registry\/benchcn\/ui\/([\w-]+)\/[\w-]+/g, "@/components/ui/$1")
    .replaceAll(/@\/registry\/benchcn\/blocks\/([\w-]+)\/[\w-]+/g, "@/components/$1")
    .replaceAll("@/registry/benchcn/lib/", "@/lib/")
    .replaceAll("@/registry/benchcn/hooks/", "@/hooks/");
}
