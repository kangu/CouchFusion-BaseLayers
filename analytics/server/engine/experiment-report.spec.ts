import { describe, expect, it } from "vitest";
import { buildVisits, isBounce } from "./rollup";
import { compareExperimentCohorts, experimentCohort } from "./experiment-report";
import { EXPOSURE_EVENT, type ExperimentAssignment, type RawEvent, type SiteGoal } from "./types";

const day = 86400_000;
const start = Date.UTC(2026, 10, 17, 23, 59);
const id = "2fa77a18-3b94-4ae7-a8cf-63f5498fa4db";
const a: ExperimentAssignment = { id, unit: "browser-1", variant: "A", issuedAt: start };
const b: ExperimentAssignment = { id, unit: "browser-2", variant: "B", issuedAt: start };
const goal: SiteGoal = { id: "signup", type: "event", value: "signup", name: "Sign up" };

const hit = (ts: number, assignment: ExperimentAssignment, fields: Partial<RawEvent> = {}): RawEvent => ({
  _id: String(ts), ts, t: "ev", v: "shared-visitor-hash", p: "/", h: "example.com", ch: "direct",
  br: "Safari", os: "macOS", dv: "desktop", experiments: [assignment], ...fields,
});
const exposure = (ts: number, assignment: ExperimentAssignment) =>
  hit(ts, assignment, { n: EXPOSURE_EVENT, d: { experimentId: id, variant: assignment.variant } });

describe("content experiment attribution", () => {
  it("keeps a passive exposure from counting as an engaged visit", () => {
    const rows = [hit(start, a, { t: "pv" }), exposure(start + 1, a)];
    expect(isBounce(buildVisits(rows)[0]!)).toBe(true);
    expect(isBounce(buildVisits([...rows, hit(start + 2, a, { n: "cta-click" })])[0]!)).toBe(false);
  });

  it("counts signed browsers once across duplicate exposures, visits, midnight and delayed delivery", () => {
    const rows = [
      hit(start + day, a, { n: "signup", v: "next-day" }),
      hit(start, b, { n: "signup", experimentTs: start - 1 }),
      exposure(start + 40, b),
      hit(start + 2 * day, a, { n: "signup", v: "third-day" }),
      { ...exposure(start + 40, a), experimentTs: start + 1 },
      exposure(start + 20, a),
      hit(start + 7 * day, b, { n: "signup" }),
      hit(start + 30, b, { n: "signup", experiments: [] }),
      hit(start + day, { ...b, id: id + "-other" }, { n: "signup" }),
      // A forged B marker on a valid A assignment cannot enroll a new browser.
      { ...exposure(start, b), experiments: [{ ...a, unit: "forged" }] },
    ];
    const result = experimentCohort(rows, { id, goal, arm: "B" }, start, start + 10 * day, []);
    expect(result.breakdown.arms).toEqual([
      { arm: "A", exposed: 1, converted: 1 }, { arm: "B", exposed: 1, converted: 0 },
    ]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.n).toBe(EXPOSURE_EVENT);
  });

  it("keeps zero-traffic arms and applies date, dimension and path-goal filters", () => {
    const pathGoal: SiteGoal = { ...goal, type: "path", value: "/thanks/*" };
    const rows = [
      { ...exposure(start, a), cc: "DE" }, { ...exposure(start, b), cc: "RO" },
      hit(start + 1000, b, { t: "pv", p: "/thanks/42", cc: "RO" }),
      hit(start + day, a, { n: "signup" }),
    ];
    const filtered = experimentCohort(rows, { id, goal: pathGoal }, start, start + day, [{ dim: "country", op: "eq", value: "RO" }]);
    expect(filtered.breakdown.arms).toEqual([{ arm: "A", exposed: 0, converted: 0 }, { arm: "B", exposed: 1, converted: 1 }]);
    expect(experimentCohort(rows, { id }, start + 1, start + day, []).events).toHaveLength(0);
    expect(experimentCohort([], { id }, start, start + day, []).breakdown.arms.every(row => row.exposed === 0)).toBe(true);
  });
});

describe("combined experiment results", () => {
  it.each([2, 3])("counts every combination of %i runs exactly once per browser", count => {
    const ids = ["homepage", "projects", "contact"].slice(0, count);
    const rows: RawEvent[] = [];
    for (let browser = 0; browser < 2 ** count; browser++) {
      const assignments = ids.map((id, i): ExperimentAssignment => ({
        id, unit: browser + "-" + i, variant: browser & (1 << i) ? "B" : "A", issuedAt: start,
      }));
      const together = (ts: number, n: string) => hit(ts, a, { n, experiments: assignments });
      rows.push(together(start, "signup"));
      assignments.forEach((assignment, i) => {
        const event = hit(start + i + 1, assignment, {
          n: EXPOSURE_EVENT, d: { experimentId: assignment.id, variant: assignment.variant },
          experiments: assignments.slice(0, i + 1),
        });
        rows.push(event, event);
      });
      if (browser === 0) rows.push(together(start + 10, "signup"), together(start + 11, "signup"));
      rows.push(together(start + day * 7, "signup"));
    }
    // A browser sharing the same visitor hash and carrying every cookie saw only the first test.
    const partial = ids.map((id, i) => ({ ...a, id, unit: "partial-" + i }));
    rows.push(hit(start + 2, a, { n: EXPOSURE_EVENT, d: { experimentId: ids[0]!, variant: "A" }, experiments: partial }));
    rows.push(hit(start + 9, a, { n: "signup", experiments: partial }));
    const { combinations } = compareExperimentCohorts(rows.reverse(), ids, start, start + 8 * day, [], goal);
    expect(combinations).toHaveLength(2 ** count);
    expect(combinations.every(cell => cell.exposed === 1)).toBe(true);
    expect(combinations.filter(cell => cell.converted)).toEqual([{ variants: "A".repeat(count), exposed: 1, converted: 1 }]);
    const empty = compareExperimentCohorts(rows, ids, start, start + day, [{ dim: "country", op: "eq", value: "RO" }], goal);
    expect(empty.combinations.every(cell => cell.exposed === 0 && cell.converted === 0)).toBe(true);
  });
});
