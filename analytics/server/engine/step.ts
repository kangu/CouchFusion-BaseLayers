import { createExclusionMatcher } from "./exclusions";
import type { RawEvent } from "./types";

export interface Step {
  type: "path" | "event";
  value: string;
}

/** True when an event satisfies a step (paths accept a trailing `*`). */
export const stepMatches = (event: RawEvent, step: Step): boolean => {
  if (step.type === "event") return event.t === "ev" && event.n === step.value;
  return event.t === "pv" && createExclusionMatcher([step.value])(event.p);
};
