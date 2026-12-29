/** @vitest-environment jsdom */
import { flushPromises, mount } from "@vue/test-utils";
import { reactive } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAnalyticsApi } from "../composables/useAnalyticsApi";
import { useAnalyticsState } from "../composables/useAnalyticsState";
import OverviewDashboard from "./OverviewDashboard.vue";

const route = reactive({ query: { range: "today", compare: "1", f: '[{"dim":"device","op":"eq","value":"mobile"}]' } });
let visible = true;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  visible = true;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visible ? "visible" : "hidden");
  vi.stubGlobal("useRoute", () => route);
  vi.stubGlobal("useRouter", () => ({ replace: vi.fn() }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function dashboard(readonly = false) {
  const api = createAnalyticsApi("/analytics", readonly);
  let visitors = 1;
  const get = vi.fn(async (path: string, _params?: Record<string, unknown>) => {
    if (path === "site/overview") return { totals: { visitors }, range: { grain: "hour" }, series: [], gpcPageviews: visitors + 2 };
    return { rows: [{ value: "RO", v: visitors }], totals: { visitors }, total: 1 };
  });
  const state = useAnalyticsState(api);
  state.sites.value = [{ id: "example" }];
  const wrapper = mount(OverviewDashboard, {
    props: { api: { ...api, get: get as typeof api.get }, state },
    global: { stubs: { TimeChart: true, NuxtLink: true }, mocks: { $route: route } },
  });
  await flushPromises();
  visitors++;
  return { wrapper, get };
}

describe("analytics overview refresh", () => {
  it("keeps the active metric tab and filters while refreshing KPIs, chart, map and tables", async () => {
    const { wrapper, get } = await dashboard();
    expect(wrapper.get(".cfa-kpi-value").text()).toBe("1");
    await wrapper.findAll(".cfa-tab").find(tab => tab.text() === "Devices")!.trigger("click");
    await flushPromises();
    get.mockClear();
    await vi.advanceTimersByTimeAsync(30_000);
    await flushPromises();
    expect(wrapper.get(".cfa-kpi-value").text()).toBe("2");
    expect(get).toHaveBeenCalledTimes(7);
    expect(get).toHaveBeenCalledWith("site/overview", expect.objectContaining({ range: "today", compare: "1", filters: route.query.f }));
    expect(get).toHaveBeenCalledWith("site/metrics/device", expect.objectContaining({ filters: route.query.f }));
    expect(get).toHaveBeenCalledWith("site/metrics/country", expect.objectContaining({ limit: 300 }));
    expect(wrapper.findAll('.cfa-tab[aria-selected="true"]').map(tab => tab.text())).toContain("Devices");
    wrapper.unmount();
  });

  it("refreshes the separate anonymous count on demand and keeps the last successful data on error", async () => {
    const { wrapper, get } = await dashboard();
    expect(wrapper.text()).toContain("3 anonymous pageviews");
    const button = wrapper.get(".cfa-refresh button");
    await button.trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("4 anonymous pageviews");
    expect(wrapper.get(".cfa-kpi-value").text()).toBe("2");
    const success = get.getMockImplementation()!;
    get.mockRejectedValue(new Error("Service unavailable"));
    await button.trigger("click");
    await flushPromises();
    expect(wrapper.findAll(".cfa-error")).toHaveLength(7);
    expect(wrapper.get(".cfa-error").text()).toContain("Service unavailable");
    expect(wrapper.text()).toContain("4 anonymous pageviews");
    expect(wrapper.get(".cfa-kpi-value").text()).toBe("2");
    expect(wrapper.findAll(".cfa-metric-table")).toHaveLength(5);
    expect(wrapper.text()).toContain("1 country · 2 visitors");
    get.mockImplementation(success);
    await vi.advanceTimersByTimeAsync(30_000);
    await flushPromises();
    expect(wrapper.find(".cfa-error").exists()).toBe(false);
    wrapper.unmount();
  });

  it("pauses in hidden tabs, refreshes on return and stops on unmount", async () => {
    const { wrapper, get } = await dashboard();
    get.mockClear();
    visible = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(get).not.toHaveBeenCalled();
    visible = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await flushPromises();
    expect(get).toHaveBeenCalledTimes(7);
    wrapper.unmount();
    get.mockClear();
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(get).not.toHaveBeenCalled();
  });

  it("does not start polling on a public share", async () => {
    const { wrapper, get } = await dashboard(true);
    expect(wrapper.text()).not.toContain("anonymous pageviews");
    get.mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    document.dispatchEvent(new Event("visibilitychange"));
    await flushPromises();
    expect(get).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
