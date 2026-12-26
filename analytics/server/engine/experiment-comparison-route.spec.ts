import { describe, expect, it, vi } from "vitest";
import { coreAdminRoutes } from "./admin-routes";
import type { SiteGoal } from "./types";

vi.mock("./storage", async original => ({
  ...await original<typeof import("./storage")>(),
  readRawEvents: vi.fn(async () => []),
}));
vi.mock("./aggregator", async original => ({
  ...await original<typeof import("./aggregator")>(),
  firstCompleteRawMonth: vi.fn(async () => 0),
}));

const handler = coreAdminRoutes.find(route => route.path === "site/experiment-comparison")!.handler;
const ids = [1, 2, 3].map(n => "40000000-0000-4000-8000-00000000000" + n);
const goal: SiteGoal = { id: "signup", type: "event", value: "signup", name: "Sign up" };
const request = (runs: string[], goalId = goal.id, siteId = "website") => handler({
  query: { runs: runs.join(","), goal: goalId, range: "7d" },
  config: { maxScanDays: 10, dbPrefix: "test" },
  site: { id: "website", timezone: "UTC", goals: [goal] },
  event: { $fetch: async () => ({ experiments: ids.map(id => ({ id, siteId })) }) },
} as unknown as Parameters<typeof handler>[0]);

describe("scenario comparison API", () => {
  it("returns every combination in order even before any visits", async () => {
    expect((await request(ids)).combinations.map((cell: { variants: string }) => cell.variants))
      .toEqual(["AAA", "AAB", "ABA", "ABB", "BAA", "BAB", "BBA", "BBB"]);
    expect((await request(ids.slice(0, 2))).combinations).toHaveLength(4);
  });
  it("rejects invalid selections and scopes every run and goal to the authorized site", async () => {
    for (const runs of [[ids[0]!], [ids[0]!, ids[0]!], [...ids, ids[0]!]]) {
      await expect(request(runs)).rejects.toMatchObject({ statusCode: 400 });
    }
    await expect(request(ids, "unknown")).rejects.toMatchObject({ statusCode: 400 });
    await expect(request(ids, goal.id, "different-website")).rejects.toMatchObject({ statusCode: 404 });
  });
});
