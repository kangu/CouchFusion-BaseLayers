/** @vitest-environment jsdom */
import { flushPromises, mount } from "@vue/test-utils";
import { reactive } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import ExperimentFilter from "./ExperimentFilter.vue";
import { createAnalyticsApi } from "../composables/useAnalyticsApi";
import { useAnalyticsState } from "../composables/useAnalyticsState";

function load(registry: Promise<unknown>) {
  const route = reactive({ query: { range: "30d", f: '[{"dim":"country","op":"eq","value":"RO"}]' } as Record<string, string> });
  vi.stubGlobal("useRoute", () => route);
  vi.stubGlobal("useRouter", () => ({ replace: ({ query }: typeof route) => { route.query = query; } }));
  vi.stubGlobal("$fetch", vi.fn(() => registry));
  const state = useAnalyticsState(createAnalyticsApi("/api/analytics/admin"), true);
  state.sites.value = [{ id: "example" }];
  return { state, wrapper: mount(ExperimentFilter, { props: { state } }) };
}

afterEach(() => vi.unstubAllGlobals());

describe("analytics scenario selector", () => {
  it("lists configured scenarios independently of hits and preserves dates and other filters when switching arms", async () => {
    const { state, wrapper } = load(Promise.resolve({ experiments: [
      { id: "run1", name: "New headline", path: "/", locale: "en", active: true, siteId: "example" },
      { id: "run2", name: "Other site", path: "/", locale: "en", active: true, siteId: "other" },
    ] }));
    await flushPromises();
    expect(wrapper.text()).toContain("New headline");
    expect(wrapper.text()).not.toContain("Other site");
    await wrapper.get('input[value="run1"]').setValue(true);
    const arm = wrapper.get(".traffic-row select");
    await arm!.setValue("B");
    expect(state.params.value).toMatchObject({ experiment: "run1", arm: "B", range: "30d", filters: expect.stringContaining("country") });
    await arm!.setValue("");
    expect(state.params.value.arm).toBeUndefined();
    await wrapper.get('input[type="radio"][value=""]').setValue(true);
    expect(state.params.value.experiment).toBeUndefined();
    wrapper.unmount();
  });

  it("hides the panel when the last local test stops while retaining the selected report", async () => {
    const local = { id: "run1", name: "Headline", siteId: "example", active: true };
    const { state, wrapper } = load(Promise.resolve({ experiments: [local] }));
    await flushPromises();
    await wrapper.get('input[value="run1"]').setValue(true);
    vi.mocked($fetch).mockResolvedValueOnce({ experiments: [
      { ...local, active: false }, { ...local, id: "other", siteId: "other" },
    ] });
    window.dispatchEvent(new Event("focus"));
    await flushPromises();
    expect(wrapper.find("section").exists()).toBe(false);
    expect(state.params.value.experiment).toBe("run1");
    wrapper.unmount();
  });

  it("compares two or three scenarios with the shared dashboard range and goal", async () => {
    const experiments = ["First", "Second", "Third", "Fourth"].map((name, i) => ({
      id: String(i), name, path: "/" + i, locale: "en", active: true,
    }));
    const { state, wrapper } = load(Promise.resolve({ experiments }));
    await flushPromises();
    state.sites.value = [{ id: "example", goals: [{ id: "signup", name: "Sign up" }] }];
    const request = vi.fn(async (_url, options) => ({
      combinations: Array.from({ length: 2 ** options.query.runs.split(",").length }, (_, i) => ({
        variants: i.toString(2).padStart(options.query.runs.split(",").length, "0").replaceAll("0", "A").replaceAll("1", "B"),
        exposed: i === 0 ? 2 : 0, converted: i === 0 ? 1 : 0,
      })),
    }));
    vi.stubGlobal("$fetch", request);
    const panel = wrapper.get("details");
    panel.element.open = true;
    await panel.trigger("toggle");
    const boxes = panel.findAll("input");
    await boxes[0]!.setValue(true);
    expect(request).not.toHaveBeenCalled();
    await boxes[1]!.setValue(true);
    await flushPromises();
    expect(panel.findAll("tbody tr")).toHaveLength(4);
    await boxes[2]!.setValue(true);
    await panel.get("select").setValue("signup");
    await flushPromises();
    expect(request).toHaveBeenLastCalledWith("/api/analytics/admin/site/experiment-comparison", { query: expect.objectContaining({
      runs: "0,1,2", goal: "signup", range: "30d", filters: expect.stringContaining("country"),
    }) });
    expect(boxes[3]!.element.disabled).toBe(true);
    expect(panel.findAll("tbody tr")).toHaveLength(8);
    expect(panel.text()).toContain("50.0%");
    wrapper.unmount();
  });

  it("renders ordinary analytics when the optional Content registry is absent", async () => {
    const { wrapper } = load(Promise.reject({ response: { status: 404 } }));
    await flushPromises();
    expect(wrapper.find("select").exists()).toBe(false);
    expect(wrapper.text()).toBe("");
    wrapper.unmount();
  });
});
