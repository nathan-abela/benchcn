import type { ReactElement } from "react";

import { cn } from "@/lib/utils";

export type CycleLabelProps = { options: readonly string[]; value: string };

/**
 * The label of a button that steps through `options`. Every option takes up room and only
 * `value` shows, so the button keeps one width and stays under the pointer from press to press.
 */
export function CycleLabel({ options, value }: CycleLabelProps): ReactElement {
  return (
    <span className="grid text-center">
      {options.map((option) => (
        <span
          key={option}
          className={cn("col-start-1 row-start-1", option !== value && "invisible")}
        >
          {option}
        </span>
      ))}
    </span>
  );
}
