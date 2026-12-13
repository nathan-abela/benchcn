import { type PointerEvent, type ReactElement, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { attitudeFromOrientation } from "@/lib/device-attitude";
import { useMockDevice } from "@/registry/benchcn/hooks/use-mock-device";
import type { AttitudeAngles } from "@/registry/benchcn/lib/attitude";
import type { WireSample } from "@/registry/benchcn/lib/wire";
import { AttitudeIndicator } from "@/registry/benchcn/ui/attitude-indicator/attitude-indicator";

const ROLL_PER_PIXEL = 0.5;
const PITCH_PER_PIXEL = 0.25;
const NO_READING: AttitudeAngles = { roll: null, pitch: null };

type Grip = { x: number; y: number; roll: number; pitch: number };
type PhoneSensor = "off" | "on" | "insecure" | "refused";

const SENSOR_LABEL: Record<PhoneSensor, string> = {
  off: "This phone",
  on: "This phone",
  insecure: "Needs HTTPS",
  refused: "Sensor blocked",
};

export function AttitudeIndicatorDemo(): ReactElement {
  const { readings } = useMockDevice({ seed: 7, sampleInterval: 100 });
  const [sensor, setSensor] = useState<PhoneSensor>("off");
  const usingPhone = sensor === "on";
  const phone = usePhoneAttitude(usingPhone);
  const [held, setHeld] = useState<AttitudeAngles | null>(null);
  const grip = useRef<Grip | null>(null);

  const fed = usingPhone
    ? phone
    : { roll: numberOf(readings.roll), pitch: numberOf(readings.pitch) };
  const shown = held ?? fed;

  function grab(event: PointerEvent<HTMLDivElement>): void {
    if (event.pointerType === "touch" || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    grip.current = {
      x: event.clientX,
      y: event.clientY,
      roll: shown.roll ?? 0,
      pitch: shown.pitch ?? 0,
    };
    setHeld({ roll: grip.current.roll, pitch: grip.current.pitch });
  }

  function drag(event: PointerEvent<HTMLDivElement>): void {
    const from = grip.current;
    if (!from) return;
    setHeld({
      roll: from.roll + (event.clientX - from.x) * ROLL_PER_PIXEL,
      pitch: from.pitch + (event.clientY - from.y) * PITCH_PER_PIXEL,
    });
  }

  function release(): void {
    grip.current = null;
    setHeld(null);
  }

  function togglePhone(): void {
    if (usingPhone) {
      setSensor("off");
      return;
    }
    void requestOrientation().then(setSensor);
  }

  return (
    <div className="mx-auto grid w-full max-w-xl grid-cols-2 items-start gap-4 sm:grid-cols-[2fr_1fr]">
      <div className="relative col-span-2 sm:col-span-1 sm:row-span-2">
        <AttitudeIndicator
          className="select-none pointer-fine:cursor-grab pointer-fine:active:cursor-grabbing"
          roll={shown.roll}
          pitch={shown.pitch}
          onPointerDown={grab}
          onPointerMove={drag}
          onLostPointerCapture={release}
        />
        <Button
          variant={usingPhone ? "secondary" : "outline"}
          size="xs"
          aria-pressed={usingPhone}
          disabled={sensor === "insecure" || sensor === "refused"}
          className="absolute top-1.5 right-1.5 after:absolute after:-inset-2.5 pointer-fine:hidden"
          onClick={togglePhone}
        >
          {SENSOR_LABEL[sensor]}
        </Button>
      </div>
      <AttitudeIndicator title="Inverted" roll={172} pitch={-12} />
      <AttitudeIndicator title="No reading" roll={null} pitch={null} />
    </div>
  );
}

function numberOf(sample: WireSample | undefined): number | null {
  return sample && typeof sample.v === "number" ? sample.v : null;
}

type OrientationGate = { requestPermission?: () => Promise<PermissionState> };

function requestOrientation(): Promise<PhoneSensor> {
  // Browsers only hand motion sensors to pages on HTTPS or localhost, so a phone reaching a dev
  // server by its LAN address gets none.
  if (!window.isSecureContext) return Promise.resolve("insecure");
  if (!("DeviceOrientationEvent" in window)) return Promise.resolve("refused");
  // `lib.dom` does not type `requestPermission` yet, and older browsers do not have it.
  const gate = DeviceOrientationEvent as unknown as OrientationGate;
  if (!gate.requestPermission) return Promise.resolve("on");
  return gate.requestPermission().then(
    (state) => (state === "granted" ? "on" : "refused"),
    () => "refused",
  );
}

function usePhoneAttitude(enabled: boolean): AttitudeAngles {
  const [attitude, setAttitude] = useState<AttitudeAngles>(NO_READING);

  useEffect(() => {
    if (!enabled) return;
    let level: number | null = null;

    function read(event: DeviceOrientationEvent): void {
      if (event.beta === null || event.gamma === null) return;
      // Safari before 16.4 has no `screen.orientation`.
      const view = attitudeFromOrientation(event.beta, event.gamma, screen.orientation?.angle ?? 0);
      // Nobody reads a phone held upright, so level is wherever it was when the sensor came on.
      level ??= view.pitch;
      const pitch = Math.max(-90, Math.min(90, view.pitch - level));
      setAttitude((last) => ({ roll: view.roll ?? last.roll, pitch }));
    }

    window.addEventListener("deviceorientation", read);
    return () => {
      window.removeEventListener("deviceorientation", read);
      setAttitude(NO_READING);
    };
  }, [enabled]);

  return attitude;
}
