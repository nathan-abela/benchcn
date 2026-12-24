import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";

import { createMockDevice } from "@/registry/benchcn/lib/mock-device";
import {
  type I2cDevice,
  type I2cScan,
  I2cScanner,
} from "@/registry/benchcn/ui/i2c-scanner/i2c-scanner";

const DEVICES: I2cDevice[] = [
  // Solomon Systech SSD1306 datasheet, section 8.1.5: SA0 selects 0x3C or 0x3D.
  { name: "SSD1306 display", address: 0x3c, alternates: [0x3d] },
  // TI INA219 datasheet, table 1: A0 and A1 select 0x40 to 0x4F.
  { name: "INA219 current", address: 0x40, alternates: [0x41, 0x44, 0x45] },
  // Bosch BST-BME280-DS001, I2C interface: SDO to GND is 0x76, SDO to VDDIO is 0x77.
  { name: "BME280 climate", address: 0x76, alternates: [0x77] },
];

/** About what 112 addresses take on a slow bus, and long enough to see. */
const SCAN_MS = 500;

export function I2cScannerDemo(): ReactElement {
  const device = useMemo(() => createMockDevice(), []);
  const [scan, setScan] = useState<I2cScan>(() => device.i2cScan(0));
  const [scanning, setScanning] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const startScan = () => {
    setScanning(true);
    timer.current = window.setTimeout(() => {
      setScan(device.i2cScan(Date.now()));
      setScanning(false);
    }, SCAN_MS);
  };

  return <I2cScanner scan={scan} devices={DEVICES} scanning={scanning} onScan={startScan} />;
}
