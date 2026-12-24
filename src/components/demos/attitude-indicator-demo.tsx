import { type PointerEvent, type ReactElement, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { attitudeFromOrientation } from "@/lib/device-attitude";
import { cn } from "@/lib/utils";
import { useMockDevice } from "@/registry/benchcn/hooks/use-mock-device";
import type { AttitudeAngles } from "@/registry/benchcn/lib/attitude";
import type { WireSample } from "@/registry/benchcn/lib/wire";
import { AttitudeIndicator } from "@/registry/benchcn/ui/attitude-indicator/attitude-indicator";

import { useDragGlide } from "./use-drag-glide";

const ROLL_PER_PIXEL = 0.5;
const PITCH_PER_PIXEL = 0.25;
const NO_READING: AttitudeAngles = { roll: null, pitch: null };

type Grip = { x: number; y: number; roll: number; pitch: number };
type PhoneStatus = "off" | "waiting" | "live" | "insecure" | "refused" | "silent";

const SILENCE_MS = 1500;
const PROBLEMS: Partial<Record<PhoneStatus, string>> = {
  insecure: "Needs HTTPS",
  refused: "Sensor blocked",
  silent: "No motion sensor",
};
const TAP_TARGET = "relative after:absolute after:-inset-x-0.5 after:-inset-y-2.5";

export function AttitudeIndicatorDemo(): ReactElement {
  const { readings } = useMockDevice({ seed: 7, sampleInterval: 100 });
  const phone = usePhoneAttitude();
  const [held, setHeld] = useState<AttitudeAngles | null>(null);
  const grip = useRef<Grip | null>(null);

  const live = phone.status === "live";
  const glide = useDragGlide(live);
  const problem = PROBLEMS[phone.status];
  const fed = live
    ? phone.attitude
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
    glide.hold();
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
    if (!grip.current) return;
    grip.current = null;
    setHeld(null);
    glide.release();
  }

  return (
    <div className="mx-auto grid w-full max-w-xl grid-cols-2 items-start gap-4 sm:grid-cols-[2fr_1fr]">
      <div className="relative col-span-2 sm:col-span-1 sm:row-span-2">
        <AttitudeIndicator
          className={cn(
            "select-none pointer-fine:cursor-grab pointer-fine:active:cursor-grabbing",
            glide.className,
          )}
          title={
            <output className={cn(problem && "text-warning")}>
              {problem ?? (live ? "This phone" : "Attitude")}
            </output>
          }
          roll={shown.roll}
          pitch={shown.pitch}
          onPointerDown={grab}
          onPointerMove={drag}
          onLostPointerCapture={release}
        />
        <div className="absolute top-1.5 right-1.5 flex gap-1.5 pointer-fine:hidden">
          {live ? (
            <Button variant="outline" size="xs" className={TAP_TARGET} onClick={phone.level}>
              Level
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="xs"
            className={TAP_TARGET}
            onClick={live ? phone.stop : phone.start}
          >
            {live ? "Back to mock" : "Use this phone"}
          </Button>
        </div>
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

function requestOrientation(): Promise<PhoneStatus> {
  // Browsers only hand motion sensors to pages on HTTPS or localhost, so a phone reaching a dev
  // server by its LAN address gets none.
  if (!window.isSecureContext) return Promise.resolve("insecure");
  if (!("DeviceOrientationEvent" in window)) return Promise.resolve("silent");
  // `lib.dom` does not type `requestPermission` yet, and older browsers do not have it.
  const gate = DeviceOrientationEvent as unknown as OrientationGate;
  if (!gate.requestPermission) return Promise.resolve("waiting");
  return gate.requestPermission().then(
    (state) => (state === "granted" ? "waiting" : "refused"),
    () => "refused",
  );
}

type PhoneFeed = {
  status: PhoneStatus;
  attitude: AttitudeAngles;
  start: () => void;
  stop: () => void;
  level: () => void;
};

function usePhoneAttitude(): PhoneFeed {
  const [status, setStatus] = useState<PhoneStatus>("off");
  const [attitude, setAttitude] = useState<AttitudeAngles>(NO_READING);
  const zero = useRef<number | null>(null);
  const tilt = useRef<number | null>(null);
  const listening = status === "waiting" || status === "live";

  useEffect(() => {
    if (!listening) return;
    zero.current = null;
    // A laptop with a touch screen allows the sensor and then never reports from it.
    const silence = setTimeout(() => setStatus("silent"), SILENCE_MS);

    function read(event: DeviceOrientationEvent): void {
      if (event.beta === null || event.gamma === null) return;
      clearTimeout(silence);
      // Safari before 16.4 has no `screen.orientation`.
      const view = attitudeFromOrientation(event.beta, event.gamma, screen.orientation?.angle ?? 0);
      // Nobody reads a phone held upright, so level is wherever it was when the sensor came on.
      tilt.current = view.pitch;
      zero.current ??= view.pitch;
      const pitch = Math.max(-90, Math.min(90, view.pitch - zero.current));
      setAttitude((last) => ({ roll: view.roll ?? last.roll, pitch }));
      setStatus("live");
    }

    window.addEventListener("deviceorientation", read);
    return () => {
      clearTimeout(silence);
      window.removeEventListener("deviceorientation", read);
    };
  }, [listening]);

  return {
    status,
    attitude,
    start: () => void requestOrientation().then(setStatus),
    stop: () => setStatus("off"),
    level: () => {
      zero.current = tilt.current;
      setAttitude((last) => ({ roll: last.roll, pitch: 0 }));
    },
  };
}
