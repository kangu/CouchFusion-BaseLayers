/** @vitest-environment jsdom */
import { reactive } from "vue";
import { afterEach, expect, it, vi } from "vitest";
import { createAnalyticsApi } from "./useAnalyticsApi";
import { useAnalyticsState } from "./useAnalyticsState";

function openDashboard(query: Record<string, string> = {}, site = "first", readonly = false) {
  const route = reactive({ query });
  vi.stubGlobal("useRoute", () => route);
  vi.stubGlobal("useRouter", () => ({ replace: (target: typeof route) => { route.query = target.query; } }));
  const state = useAnalyticsState(createAnalyticsApi("/analytics", readonly));
  state.sites.value = [{ id: site }];
  return { state, route };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("loads the site for authorized viewers without requesting admin-only engine status", async () => {
  const { state } = openDashboard();
  const get = vi.fn(async (url: string) => {
    if (url !== "/analytics/site") throw new Error("Not found");
    return { site: { id: "viewer-site" } };
  });
  vi.stubGlobal("$fetch", get);
  await state.loadSites();
  expect(state.siteError.value).toBeNull();
  expect(state.siteId.value).toBe("viewer-site");
  expect(get).toHaveBeenCalledTimes(1);
});

it("restores the selected period for new dashboard pages and honours explicit links", () => {
  const { state, route } = openDashboard({ compare: "1" });
  expect(state.params.value.range).toBe("7d");
  state.range.value = "90d";
  expect(route.query).toEqual({ range: "90d", compare: "1" });
  expect(openDashboard({ range: "today" }).state.range.value).toBe("today");
  expect(openDashboard().state.params.value.range).toBe("90d");
  expect(openDashboard({}, "second").state.range.value).toBe("7d");
  const share = openDashboard({}, "first", true).state;
  expect(share.range.value).toBe("7d");
  share.range.value = "24h";
  expect(openDashboard().state.range.value).toBe("90d");
});

it("restores both custom dates, keeps explicit custom links independent, and clears dates for presets", () => {
  const { state } = openDashboard();
  state.range.value = "custom";
  state.from.value = "2026-10-01";
  state.to.value = "2026-10-12";
  const next = openDashboard();
  expect(next.state.params.value).toMatchObject({ range: "custom", from: "2026-10-01", to: "2026-10-12" });
  next.state.to.value = "2026-10-22";
  expect(next.route.query).toEqual({ range: "custom", from: "2026-10-01", to: "2026-10-22" });
  const link = openDashboard({ range: "custom", from: "2026-11-03" });
  expect(link.state.params.value.to).toBe("2026-11-03");
  next.state.range.value = "30d";
  expect(next.route.query).toEqual({ range: "30d" });
  expect(openDashboard().state.from.value).toBe("");
});

it("uses the default for invalid storage and keeps the URL filter working when storage is blocked", () => {
  const read = vi.spyOn(Storage.prototype, "getItem").mockReturnValue("not JSON");
  expect(openDashboard().state.range.value).toBe("7d");
  read.mockReturnValue(JSON.stringify({ range: "obsolete" }));
  expect(openDashboard().state.range.value).toBe("7d");
  read.mockImplementation(() => { throw new Error("denied"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
  const { state, route } = openDashboard();
  state.range.value = "12m";
  expect(route.query.range).toBe("12m");
  expect(state.params.value.range).toBe("12m");
});
