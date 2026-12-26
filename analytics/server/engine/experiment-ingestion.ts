import { getRequestHeader, getRequestProtocol, type H3Event } from "#database/http";
import { experimentCookiePrefix, experimentSecret, maxExperimentAssignments, readExperimentAssignments } from "./experiment-cookie";
import { EXPERIMENT_CLOCK_SKEW_MS, EXPERIMENT_OUTCOME_WINDOW_MS, EXPOSURE_EVENT, type RawEvent } from "./types";

/** Attach signed run/unit pairs only to first-party tracking that permits experiment storage. */
export async function attachExperimentAssignments(event: H3Event, hit: RawEvent, sentAt: unknown) {
  const header = getRequestHeader(event, "cookie");
  if (hit.t === "id" || !header?.includes(experimentCookiePrefix)) return;
  if (getRequestHeader(event, "dnt") === "1" || getRequestHeader(event, "sec-gpc") === "1") return;

  const source = getRequestHeader(event, "sec-fetch-site");
  if (source) {
    if (source !== "same-origin") return;
  } else {
    const requestOrigin = `${getRequestProtocol(event)}://${getRequestHeader(event, "host")}`;
    if (getRequestHeader(event, "origin") !== requestOrigin) return;
  }

  const secret = await experimentSecret(event);
  if (!secret) return;
  const timestamp = typeof sentAt === "string" ? Date.parse(sentAt) : NaN;
  const occurrence = Math.abs(timestamp - hit.ts) <= EXPERIMENT_CLOCK_SKEW_MS ? timestamp : hit.ts;
  const verified = readExperimentAssignments(header, secret, hit.ts)
    .filter(a => occurrence < a.issuedAt + EXPERIMENT_OUTCOME_WINDOW_MS);
  if (!verified.length) return;
  // Preserve the arm actually shown even when this browser carries cookies from older runs.
  const exposure = hit.n === EXPOSURE_EVENT && verified.find(a => a.id === hit.d?.experimentId && a.variant === hit.d?.variant);
  const assignments = exposure ? [exposure, ...verified.filter(a => a.id !== exposure.id)] : verified;
  hit.experiments = assignments.slice(0, maxExperimentAssignments);
  if (occurrence !== hit.ts) hit.experimentTs = occurrence;
}
