import { createHash } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { buildEngineConfig } from "./config";
import { couch, getDoc, putDoc } from "./couch";
import { rollupId, storeRollup } from "./aggregator";
import { getPages } from "./query";
import { computeRollups, DIM_CAP, OTHER } from "./rollup";
import { sanitizeSite } from "./sites";
import { readRawEvents } from "./storage";
import { PAGE_OVERFLOW_FILE, type DayRollup, type RawEvent } from "./types";

vi.mock("./couch", async original => ({ ...await original<typeof import("./couch")>(), couch: vi.fn(), getDoc: vi.fn(), putDoc: vi.fn() }));
vi.mock("./storage", async original => ({ ...await original<typeof import("./storage")>(), readRawEvents: vi.fn() }));

const config = buildEngineConfig("test", {});
const site = sanitizeSite({ id: "test", timezone: "UTC" });
const query = { range: "custom", from: "2026-10-10", to: "2026-10-11" };
const day = "20261010";
const paths = Array.from({ length: DIM_CAP + 27 }, (_, i): RawEvent => ({
  _id: String(i), t: "pv", ts: Date.UTC(2026, 9, 10, 8), v: String(i), p: "/course/" + String(i).padStart(3, "0"),
  ch: "direct", h: "example.test", br: "Firefox", os: "Linux", dv: "desktop",
}));
const compacted = { ...computeRollups(paths, { timeZone: "UTC" }).get(day)!, _id: rollupId(site.id, day), _rev: "1-x" };
const lastPath = paths.at(-1)!.p;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getDoc).mockResolvedValue(null);
  vi.mocked(readRawEvents).mockResolvedValue(paths);
  vi.mocked(couch).mockImplementation(async () => ({ rows: [{ doc: structuredClone(compacted) }] }));
});

it("finds retained paths below the old cap and filters before paging", async () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 9, 12) });
  try {
    const report = await getPages(config, site, { ...query, sort: "path", offset: 525, limit: 25 });
    expect(report).toMatchObject({ total: 527, views: 527, unidentifiedViews: 0, offset: 525 });
    expect(report.rows.map(r => r.path)).toEqual(["/course/525", lastPath]);
    const exact = await getPages(config, site, { ...query, match: "exact", search: lastPath });
    expect(exact.series.map(p => p.pageviews)).toEqual([1, 0]);
    expect(exact.rows).toEqual([{ path: lastPath, views: 1, visitors: 1 }]);
    expect((await getPages(config, site, { ...query, match: "prefix", search: "/COURSE/52" })).total).toBe(7);
  } finally { vi.useRealTimers(); }
});

it("keeps all new paths after raw retention and reads the attachment at the summary revision", async () => {
  const full = computeRollups(paths, { timeZone: "UTC", allPages: true }).get(day)!;
  await storeRollup(config, site, day, full);
  const stored = vi.mocked(putDoc).mock.calls[0]![1] as DayRollup;
  const data = Buffer.from(stored._attachments![PAGE_OVERFLOW_FILE]!.data!, "base64");
  const overflow = JSON.parse(data.toString());
  expect(Object.keys(stored.dims.page!)).toHaveLength(DIM_CAP);
  expect(overflow).toHaveLength(28);
  const stub = { ...stored, _rev: "2-new", _attachments: { [PAGE_OVERFLOW_FILE]: {
    content_type: "application/json", digest: "md5-" + createHash("md5").update(data).digest("base64"),
  } } };
  vi.mocked(getDoc).mockResolvedValue(stub);
  expect(await storeRollup(config, site, day, full)).toBe(false);
  vi.mocked(couch).mockImplementation(async path => {
    if (path.endsWith("_all_docs")) return { rows: [{ doc: structuredClone(stub) }] };
    expect(path).toContain("/page-paths.json?rev=2-new");
    return overflow;
  });
  const result = await getPages(config, site, { ...query, search: lastPath, match: "exact" });
  expect(result.rows[0]?.views).toBe(1);
  expect(readRawEvents).not.toHaveBeenCalled();
});

it("reports unidentified historical views separately and retains imported named pages", async () => {
  vi.mocked(getDoc).mockResolvedValue({ droppedThrough: 99999 });
  const imported = { ...compacted, _id: "imp:test:" + day, dims: { page: { "/legacy": { pv: 21, v: 3 } } } };
  vi.mocked(couch).mockResolvedValue({ rows: [{ doc: compacted }, { doc: imported }] });
  const result = await getPages(config, site, query);
  expect(result.rows[0]).toEqual({ path: "/legacy", views: 21, visitors: 3 });
  expect(result.unidentifiedViews).toBe(compacted.dims.page![OTHER]!.pv);
  expect(result.total).toBe(500);
  expect(readRawEvents).not.toHaveBeenCalled();
});

it("applies visit filters before ranking uncapped paths and counts daily visitors", async () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 9, 12) });
  try {
    vi.mocked(readRawEvents).mockResolvedValue([
      ...paths, { ...paths[0]!, _id: "repeat" }, { ...paths[0]!, _id: "another-day", ts: paths[0]!.ts + 86400000 },
      { ...paths[0]!, _id: "mobile", v: "other", dv: "mobile", p: "/mobile-only" },
    ]);
    const result = await getPages(config, site, { ...query, sort: "visitors", filters: JSON.stringify([{ dim: "device", op: "eq", value: "desktop" }]) });
    expect(result.total).toBe(527);
    expect(result.rows[0]).toEqual({ path: "/course/000", visitors: 2, views: 3 });
    expect(result.unidentifiedViews).toBe(0);
  } finally { vi.useRealTimers(); }
});
