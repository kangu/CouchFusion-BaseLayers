import { buildVisits, filterVisit } from "./rollup";
import { stepMatches } from "./step";
import { EXPERIMENT_OUTCOME_WINDOW_MS, EXPOSURE_EVENT, type ExperimentAssignment, type Filter, type RawEvent, type SiteGoal } from "./types";

type Arm = ExperimentAssignment["variant"];

export interface ExperimentSelection {
  id: string;
  arm?: Arm;
  goal?: SiteGoal;
}

interface ArmResult {
  arm: Arm;
  exposed: number;
  converted: number;
}

export interface ExperimentBreakdown {
  arms: ArmResult[];
  goal: SiteGoal | null;
}

/** Replay verified exposure and subsequent signed hits, independent of their transport order. */
export function experimentCohort(
  rows: RawEvent[], selection: ExperimentSelection, from: number, to: number, filters: Filter[],
): { events: RawEvent[]; breakdown: ExperimentBreakdown } {
  const exposures = new Map<string, { assignment: ExperimentAssignment; first: number; hits: RawEvent[] }>();
  const time = (row: RawEvent) => row.experimentTs ?? row.ts;
  for (const row of rows) {
    const ts = time(row);
    if (row.t !== "ev" || row.n !== EXPOSURE_EVENT || row.d?.experimentId !== selection.id || ts < from || ts >= to) continue;
    const assignment = row.experiments?.find(a => a.id === selection.id && a.variant === row.d?.variant);
    if (!assignment || ts >= assignment.issuedAt + EXPERIMENT_OUTCOME_WINDOW_MS) continue;
    const previous = exposures.get(assignment.unit);
    if (previous) previous.first = Math.min(previous.first, ts);
    else exposures.set(assignment.unit, { assignment, first: ts, hits: [] });
  }
  for (const row of rows) {
    const assignment = row.experiments?.find(a => a.id === selection.id);
    if (!assignment || row.t === "id") continue;
    const exposed = exposures.get(assignment.unit);
    const ts = time(row);
    if (!exposed || assignment.variant !== exposed.assignment.variant || ts < exposed.first || ts >= to || ts >= assignment.issuedAt + EXPERIMENT_OUTCOME_WINDOW_MS) continue;
    // A daily visitor hash can describe two browsers behind the same NAT. Keep their visits separate.
    exposed.hits.push({ ...row, ts, v: `${row.v}/${assignment.unit}` });
  }

  const arms: Record<Arm, ArmResult> = {
    A: { arm: "A", exposed: 0, converted: 0 },
    B: { arm: "B", exposed: 0, converted: 0 },
  };
  const goal = selection.goal;
  const events: RawEvent[] = [];
  for (const { assignment, hits } of exposures.values()) {
    const { eligible, converted } = evaluateVisits(hits, filters, goal);
    if (!eligible) continue;
    const arm = arms[assignment.variant];
    arm.exposed++;
    if (converted) arm.converted++;
    if (!selection.arm || selection.arm === assignment.variant) {
      for (const event of hits) events.push(event);
    }
  }
  return { events, breakdown: { arms: [arms.A, arms.B], goal: goal ?? null } };
}

function evaluateVisits(hits: RawEvent[], filters: Filter[], goal?: SiteGoal) {
  let eligible = false;
  let converted = false;
  for (const visit of buildVisits(hits)) {
    const matching = filterVisit(visit, filters);
    if (!matching) continue;
    eligible = true;
    if (goal) {
      const candidates = goal.type === "path" ? matching.pageviews : matching.customs;
      converted ||= candidates.some(e => e.n !== EXPOSURE_EVENT && stepMatches(e, goal));
    }
  }
  return { eligible, converted };
}

/** Join distinct per-run browser units only when their verified assignments coexist on a hit. */
export function compareExperimentCohorts(rows: RawEvent[], ids: string[], from: number, to: number, filters: Filter[], goal?: SiteGoal) {
  const firstExposure = new Map<string, number>();
  const selected = new Set(ids);
  for (const row of rows) {
    if (row.t !== "ev" || row.n !== EXPOSURE_EVENT) continue;
    const ts = row.experimentTs ?? row.ts;
    const assignment = row.experiments?.find(a => selected.has(a.id) && a.id === row.d?.experimentId && a.variant === row.d?.variant);
    if (!assignment || ts < from || ts >= to || ts >= assignment.issuedAt + EXPERIMENT_OUTCOME_WINDOW_MS) continue;
    const key = assignment.id + "/" + assignment.unit;
    firstExposure.set(key, Math.min(ts, firstExposure.get(key) ?? Infinity));
  }

  const groups = new Map<string, { combination: string; hits: RawEvent[] }>();
  for (const row of rows) {
    const ts = row.experimentTs ?? row.ts;
    if (!row.experiments || row.t === "id" || ts < from || ts >= to) continue;
    const assignments = ids.flatMap(id => row.experiments!.filter(a => a.id === id));
    if (assignments.length !== ids.length || !assignments.every((a, i) => a.id === ids[i]
        && ts >= (firstExposure.get(a.id + "/" + a.unit) ?? Infinity)
        && ts < a.issuedAt + EXPERIMENT_OUTCOME_WINDOW_MS)) continue;
    const key = assignments.map(a => a.unit).join("/");
    let group = groups.get(key);
    if (!group) {
      group = { combination: assignments.map(a => a.variant).join(""), hits: [] };
      groups.set(key, group);
    }
    group.hits.push({ ...row, ts });
  }

  const combinations = Array.from({ length: 2 ** ids.length }, (_, i) => ({
    variants: i.toString(2).padStart(ids.length, "0").replaceAll("0", "A").replaceAll("1", "B"),
    exposed: 0, converted: 0,
  }));
  for (const group of groups.values()) {
    const { eligible, converted } = evaluateVisits(group.hits, filters, goal);
    if (!eligible) continue;
    const cell = combinations.find(c => c.variants === group.combination)!;
    cell.exposed++;
    if (converted) cell.converted++;
  }
  return { combinations };
}
