// benchcn.dev · i2c-scanner
// An I2C address scan against the parts you expect: a map of the 128 addresses, and a row for each
// part that says whether it answered, answered at another address, or did not answer at all.
import { type ComponentProps, type ReactElement, type ReactNode, useMemo } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  compareI2cScan,
  formatI2cAddress,
  I2C_ADDRESSES,
  type I2cDevice,
  type I2cReport,
  type I2cRow,
  type I2cScan,
  type I2cStatus,
  reservedI2cPurpose,
} from "@/registry/benchcn/lib/i2c-scan";
import {
  FOCUSABLE_DISABLED,
  INSTRUMENT_FRAME,
  InstrumentTitle,
} from "@/registry/benchcn/lib/instrument";

export type { I2cDevice, I2cScan } from "@/registry/benchcn/lib/i2c-scan";

export type I2cScannerProps = ComponentProps<"div"> & {
  /** The newest scan. Leave it out until there is one. */
  scan?: I2cScan | null;
  /** The parts you wired, with the address your code uses for each. */
  devices?: readonly I2cDevice[];
  /** Shows the Scan button. Start a scan here, and pass its result as `scan`. */
  onScan?: () => void;
  /** A scan is running. */
  scanning?: boolean;
  title?: ReactNode;
};

const NO_DEVICES: readonly I2cDevice[] = [];

/** Neutral while all is well, colour only where something needs a look. Shape differs as well. */
const TILE: Record<I2cStatus, string> = {
  found: "border-transparent bg-foreground text-background",
  "in-use": "border-transparent bg-foreground/20 text-foreground",
  moved: "border-warning bg-warning/15 text-foreground",
  missing: "border-dashed border-destructive text-destructive",
  unexpected: "border-foreground/60 text-foreground",
  conflict: "border-destructive bg-destructive/15 text-foreground",
  error: "border-destructive bg-destructive/15 text-foreground",
  unscanned: "border-dashed border-muted-foreground/60 text-muted-foreground",
};

/** The address a moved part should have answered at. */
const VACATED = "border-dashed border-warning text-foreground";

const STATUS_TEXT: Record<Exclude<I2cStatus, "moved">, string> = {
  found: "Found",
  "in-use": "In use by a driver",
  missing: "No answer",
  unexpected: "Not expected",
  conflict: "Same address",
  error: "Bus error",
  unscanned: "Not scanned",
};

export function I2cScanner({
  scan,
  devices = NO_DEVICES,
  onScan,
  scanning = false,
  title = "I2C bus",
  className,
  children,
  ...props
}: I2cScannerProps): ReactElement {
  const report = useMemo(() => compareI2cScan(scan, devices), [scan, devices]);
  const summary = summarize(report);

  return (
    <div
      data-slot="i2c-scanner"
      aria-busy={scanning || undefined}
      className={cn(INSTRUMENT_FRAME, "@container", className)}
      {...props}
    >
      <div className="flex min-h-7 items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <InstrumentTitle>{title}</InstrumentTitle>
          <span aria-hidden className="text-xs leading-none font-medium tabular-nums">
            {scanning ? "Scanning" : summary}
          </span>
          {/* Emptied while a scan runs, so a second scan with the same outcome is still read out. */}
          <span className="sr-only" aria-live="polite">
            {scanning ? "" : summary}
          </span>
        </div>
        {onScan ? (
          <Button
            variant="outline"
            size="sm"
            disabled={scanning}
            focusableWhenDisabled
            className={FOCUSABLE_DISABLED}
            onClick={onScan}
          >
            Scan
          </Button>
        ) : null}
      </div>

      <div className="grid gap-4 @xl:grid-cols-2 @xl:gap-6">
        <AddressMap report={report} />
        <Rows report={report} />
      </div>
      {children}
    </div>
  );
}

function summarize({ probed, answered, missing, stuckLow }: I2cReport): string {
  if (probed.size === 0) return "Not scanned";
  if (stuckLow) return "Every address answered";
  const absent = missing > 0 ? `, ${missing} missing` : "";
  return answered === 0 ? `Nothing answered${absent}` : `${answered} answered${absent}`;
}

const HEX_DIGITS = Array.from({ length: 16 }, (_, digit) => digit.toString(16).toUpperCase());

/** Laid out as `i2cdetect` prints it. Hidden from screen readers, the rows say the same in words. */
function AddressMap({ report }: { report: I2cReport }): ReactElement {
  const tiles = new Map<number, string>();
  for (const row of report.rows) {
    tiles.set(row.address, tileOf(row));
    if (row.movedTo !== undefined) tiles.set(row.movedTo, TILE.moved);
  }

  return (
    <div
      aria-hidden
      data-slot="i2c-scanner-map"
      className="text-muted-foreground grid w-full max-w-md grid-cols-[auto_repeat(16,minmax(0,1fr))] gap-px self-start font-mono text-[10px] leading-none select-none @sm:gap-0.5"
    >
      <span />
      {HEX_DIGITS.map((digit) => (
        <span key={digit} className="pb-1 text-center">
          {digit}
        </span>
      ))}
      {Array.from({ length: I2C_ADDRESSES }, (_, address) => {
        const tile = tiles.get(address);
        const cell = (
          <span
            key={address}
            className={cn(
              "flex aspect-square items-center justify-center rounded-[3px] border",
              tile ?? "border-transparent",
              !tile && reservedI2cPurpose(address) === null && "bg-muted/60",
              !tile && report.stuckLow && report.probed.has(address) && "bg-destructive/25",
            )}
          >
            {/* Two digits do not fit a cell on the narrowest phones, the rows carry them there. */}
            {tile ? <span className="@max-[15rem]:hidden">{hexPair(address)}</span> : null}
            {!tile && !report.stuckLow && report.probed.has(address) ? (
              <span className="bg-muted-foreground/50 size-0.5 rounded-full" />
            ) : null}
          </span>
        );
        if (address % 16 !== 0) return cell;
        return [
          <span key={`row-${address}`} className="flex items-center pr-1">
            {hexPair(address)}
          </span>,
          cell,
        ];
      })}
    </div>
  );
}

function Rows({ report }: { report: I2cReport }): ReactElement | null {
  const { rows, stuckLow } = report;
  if (rows.length === 0 && !stuckLow) return null;
  return (
    <div className="flex min-w-0 flex-col gap-3 text-xs">
      {stuckLow ? (
        <p className="text-destructive">
          SDA is probably held low. Check for a short, a missing pull-up or a part without power.
        </p>
      ) : null}
      {rows.length > 0 ? (
        <table className="w-full border-collapse self-start">
          <caption className="sr-only">Parts on the bus</caption>
          <thead className="text-muted-foreground text-left">
            <tr>
              <th scope="col" className="pr-3 pb-1.5 font-medium">
                Address
              </th>
              <th scope="col" className="pr-3 pb-1.5 font-medium">
                Part
              </th>
              <th scope="col" className="pb-1.5 font-medium">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.address} data-status={row.status} className="border-t">
                <td className="py-1.5 pr-3">
                  <span
                    className={cn(
                      "inline-flex rounded-[3px] border px-1 py-0.5 font-mono leading-none",
                      tileOf(row),
                    )}
                  >
                    {formatI2cAddress(row.address)}
                  </span>
                </td>
                <td className="py-1.5 pr-3 font-medium wrap-anywhere">
                  {row.names.join(", ") || <span className="text-muted-foreground">--</span>}
                </td>
                <td className="py-1.5">
                  {stuckLow && row.status === "unscanned" ? "Cannot tell" : statusText(row)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

function tileOf(row: I2cRow): string {
  return row.status === "moved" ? VACATED : TILE[row.status];
}

function statusText(row: I2cRow): string {
  if (row.status === "moved" && row.movedTo !== undefined) {
    return `Answers at ${formatI2cAddress(row.movedTo)}`;
  }
  const text = STATUS_TEXT[row.status as Exclude<I2cStatus, "moved">];
  const reserved = reservedI2cPurpose(row.address);
  return reserved ? `${text}, reserved: ${reserved}` : text;
}

function hexPair(address: number): string {
  return formatI2cAddress(address).slice(2);
}
