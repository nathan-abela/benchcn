import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { createMockDevice, type MockDevice } from "@/registry/benchcn/lib/mock-device";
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

type Fault = {
  id: string;
  label: string;
  devices: I2cDevice[];
  scan: (device: MockDevice, t: number) => I2cScan;
  /** The fault comes and goes, so scanning again can change the result. */
  intermittent?: boolean;
};

/** Every address that is not reserved, 0x08 to 0x77. */
const EVERY_ADDRESS = Array.from({ length: 112 }, (_, i) => i + 0x08);

const FAULTS: Fault[] = [
  {
    id: "loose-wire",
    label: "Loose wire",
    devices: DEVICES,
    scan: (device, t) => device.i2cScan(t),
    intermittent: true,
  },
  {
    id: "clash",
    label: "Address clash",
    devices: [
      { name: "OLED left", address: 0x3c, alternates: [0x3d] },
      { name: "OLED right", address: 0x3c, alternates: [0x3d] },
      ...DEVICES.slice(1),
    ],
    // A moment when the loose wire makes contact, so the clash is what stands out.
    scan: (device) => device.i2cScan(5000),
  },
  {
    id: "stuck",
    label: "Stuck bus",
    devices: DEVICES,
    scan: () => ({ found: EVERY_ADDRESS }),
  },
];

/** About what 112 addresses take on a slow bus, and long enough to see. */
const SCAN_MS = 500;

export function I2cScannerDemo(): ReactElement {
  const device = useMemo(() => createMockDevice(), []);
  const [fault, setFault] = useState(FAULTS[0]);
  const [scan, setScan] = useState<I2cScan>(() => FAULTS[0].scan(device, 0));
  const [scanning, setScanning] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const startScan = () => {
    setScanning(true);
    timer.current = window.setTimeout(() => {
      setScan(fault.scan(device, Date.now()));
      setScanning(false);
    }, SCAN_MS);
  };

  const pickFault = (next: Fault) => {
    window.clearTimeout(timer.current);
    setScanning(false);
    setFault(next);
    setScan(next.scan(device, 0));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-1">
        {FAULTS.map((option) => (
          <Button
            key={option.id}
            variant={option.id === fault.id ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={option.id === fault.id}
            onClick={() => pickFault(option)}
          >
            {option.label}
          </Button>
        ))}
      </div>
      <I2cScanner
        scan={scan}
        devices={fault.devices}
        scanning={scanning}
        onScan={fault.intermittent ? startScan : undefined}
      />
    </div>
  );
}
