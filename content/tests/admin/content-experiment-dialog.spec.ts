/** @vitest-environment jsdom */
import { mount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import ContentExperimentDialog from "../../app/components/admin/ContentExperimentDialog.vue";
import type { ContentPageSummary } from "../../types/content-page";
import { resolveContentI18nConfig } from "../../utils/i18n";

const page = (path: string, extra: Partial<ContentPageSummary> = {}): ContentPageSummary => ({
    id: path, path, title: null, seoTitle: null, seoDescription: null, seoImage: null,
    meta: {}, document: null, updatedAt: null, publicationState: "published", ...extra,
});
const props = {
    path: "/start", locale: "ro", i18n: resolveContentI18nConfig({ defaultLocale: "en", locales: ["en", "ro"] }),
    pages: [
        page("/start"), page("/alternate"), page("/ro/alternate"), page("/draft", { publicationState: "draft" }),
        page("/old", { meta: { redirectTo: "/start" } }), page("/protected", { meta: { routeAccess: { mode: "entry-session" } } }),
    ],
};
const experiment = { id: "test-run", rev: "1-a", path: "/start", locale: "ro", name: "Signup", variantPath: "/alternate", goalId: "signup", active: true };
const review = {
    baseBody: { type: "minimal" as const, value: [["hero", { title: "Before", button: "Go" }]] },
    editedBody: { type: "minimal" as const, value: [["hero", { title: "After", button: "Start" }]] },
    changes: [
        { label: "Hero title", before: "Before", after: "After" },
        { label: "Button", before: "Go", after: "Start" },
    ],
};

describe("A/B test editor", () => {
    beforeAll(() => {
        // jsdom provides the element but does not implement top-layer modality.
        HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
    });
    afterEach(() => vi.unstubAllGlobals());

    it("reviews each pending edit and starts a same-page run with an optional name and goal", async () => {
        const fetch = vi.fn().mockResolvedValueOnce({ experiment: null }).mockResolvedValueOnce({ site: { goals: [] } })
            .mockResolvedValueOnce({ experiment });
        vi.stubGlobal("$fetch", fetch);
        const reviewBaseBody = { type: "minimal" as const, value: [["hero", { title: "Before", button: "Go", defaultTheme: "light" }]] };
        const wrapper = mount(ContentExperimentDialog, { props: { ...props, review: { ...review, reviewBaseBody } } });
        await flushPromises();
        expect(wrapper.get(".experiment-review h3").text()).toBe("2 changes");
        expect(wrapper.findAll("li").map(row => row.get("strong").text())).toEqual(["Hero title", "Button"]);
        expect(wrapper.findAll("dd").map(row => row.text())).toEqual(["Before", "After", "Go", "Start"]);
        expect(wrapper.get(".results-guide").text()).toContain('Under A/B testing, select “Page edits · /ro/start”');
        await wrapper.get('input[type="text"]').setValue("Homepage heading");
        expect(wrapper.get(".results-guide").text()).toContain('Under A/B testing, select “Homepage heading”');
        expect(wrapper.get(".results-guide a").attributes("href")).toBe("/admin/analytics");
        await wrapper.get('input[type="text"]').setValue("");
        expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false);
        expect(wrapper.get(".start-test").text()).toBe("Start A/B test");
        await wrapper.get("form").trigger("submit");
        expect(fetch).toHaveBeenCalledTimes(2);
        await wrapper.get(".start-test").trigger("click");
        await flushPromises();
        expect(fetch).toHaveBeenLastCalledWith("/api/content/experiment", { method: "POST", body: {
            path: "/start", locale: "ro", name: "Page edits · /ro/start", variantPath: "/start", goalId: null, rev: undefined,
            active: true, replaceActive: false, baseBody: review.baseBody, editedBody: review.editedBody, reviewBaseBody,
        } });
        expect(wrapper.emitted("variant-saved")).toEqual([[experiment]]);
        wrapper.unmount();
    });

    it("preserves the review on a stale canonical page and directs the editor to refresh that page", async () => {
        const fetch = vi.fn().mockResolvedValueOnce({ experiment: null }).mockResolvedValueOnce({ site: { goals: [] } })
            .mockRejectedValueOnce({ status: 409, data: { data: { code: "stale_base_body" } } });
        vi.stubGlobal("$fetch", fetch);
        const wrapper = mount(ContentExperimentDialog, { props: { ...props, review } });
        await flushPromises();
        await wrapper.get(".start-test").trigger("click");
        await flushPromises();
        expect(wrapper.get('[role="alert"]').text()).toMatch(/published page changed/i);
        expect(wrapper.text()).not.toContain("Reload settings");
        expect(wrapper.findAll("li")).toHaveLength(2);
        expect(wrapper.emitted("variant-saved")).toBeUndefined();
        wrapper.unmount();
    });

    it("inspects saved full-body changes, preserves them on pause and requires a new source for page-based testing", async () => {
        const fetch = vi.fn().mockResolvedValueOnce({ experiment, savedChanges: review.changes }).mockResolvedValueOnce({ site: { goals: [] } })
            .mockResolvedValueOnce({ experiment: { ...experiment, active: false, rev: "2-pause" } });
        vi.stubGlobal("$fetch", fetch);
        const wrapper = mount(ContentExperimentDialog, { props });
        await flushPromises();
        expect(wrapper.get(".experiment-review summary").text()).toContain("2 changes");
        expect(wrapper.findAll("dd").map(row => row.text())).toEqual(["Before", "After", "Go", "Start"]);
        expect(wrapper.text()).not.toContain("Existing text");
        await wrapper.setProps({ running: [experiment] });
        await wrapper.get(".run-row button").trigger("click");
        expect(wrapper.findAll(".winner-choice button")[1]!.attributes()).toHaveProperty("disabled");
        await wrapper.findAll('input[type="radio"]')[1]!.setValue(true);
        await wrapper.findAll(".winner-choice button")[1]!.trigger("click");
        await flushPromises();
        expect(wrapper.get(".experiment-review summary").text()).toContain("2 changes");
        expect(wrapper.text()).toContain("change the page in the builder and choose Save A/B");
        expect(wrapper.find('button[type="submit"]').exists()).toBe(false);
        await wrapper.findAll("button").find(button => button.text().includes("Set up a page comparison"))!.trigger("click");
        expect(wrapper.find(".experiment-review").exists()).toBe(false);
        expect(wrapper.findAll("select")[0]!.element.value).toBe("");
        expect(wrapper.get('button[type="submit"]').attributes()).toHaveProperty("disabled");
        await wrapper.findAll("select")[0]!.setValue("/alternate");
        expect(wrapper.get('button[type="submit"]').attributes()).not.toHaveProperty("disabled");
        wrapper.unmount();
    });

    it("moves a stopped test into a closed archive and restores the same report", async () => {
        const ended = { ...experiment, active: false, winner: "B" };
        const fetch = vi.fn().mockResolvedValueOnce({ experiment: ended, canArchive: true, savedChanges: review.changes })
            .mockResolvedValueOnce({ site: { goals: [] } })
            .mockResolvedValueOnce({ experiment: { ...ended, archived: true, rev: "2-archive" } })
            .mockResolvedValueOnce({ experiment: ended });
        vi.stubGlobal("$fetch", fetch);
        const wrapper = mount(ContentExperimentDialog, { props });
        await flushPromises();
        await wrapper.findAll("button").find(item => item.text() === "Archive test")!.trigger("click");
        await flushPromises();
        expect(wrapper.get(".page-summary").text()).not.toContain(ended.name);
        const archive = wrapper.findAll("details").find(item => item.text().includes("Restore to overview"))!;
        expect(archive.element.open).toBe(false);
        expect(archive.text()).toContain("Everyone sees version B");
        expect(archive.get("a").attributes("href")).toContain(ended.id);
        await archive.get("button").trigger("click");
        await flushPromises();
        expect(wrapper.get(".page-summary h3").text()).toBe(ended.name);
        expect(fetch).toHaveBeenLastCalledWith("/api/content/experiment", { method: "POST", body: {
            path: props.path, locale: props.locale, rev: "2-archive", active: false, archived: false,
        } });
        wrapper.unmount();
    });

    it("requires explicit replacement and a fresh confirmation after a revision conflict", async () => {
        const newer = { ...experiment, id: "new", rev: "2-b" };
        const fetch = vi.fn().mockResolvedValueOnce({ experiment }).mockResolvedValueOnce({ site: { goals: [] } })
            .mockRejectedValueOnce({ statusCode: 409 }).mockResolvedValueOnce({ experiment: newer }).mockResolvedValueOnce({ experiment: newer });
        vi.stubGlobal("$fetch", fetch);
        const wrapper = mount(ContentExperimentDialog, { props: { ...props, review } });
        await flushPromises();
        expect(wrapper.get(".start-test").attributes()).toHaveProperty("disabled");
        await wrapper.get(".start-test").trigger("click");
        expect(fetch).toHaveBeenCalledTimes(2);
        await wrapper.get('input[type="checkbox"]').setValue(true);
        await wrapper.get(".start-test").trigger("click");
        await flushPromises();
        expect(wrapper.emitted("variant-saved")).toBeUndefined();
        await wrapper.findAll("button").find(button => button.text() === "Reload settings")!.trigger("click");
        await flushPromises();
        expect(wrapper.get(".start-test").attributes()).toHaveProperty("disabled");
        await wrapper.get('input[type="checkbox"]').setValue(true);
        await wrapper.get('input[type="text"]').setValue("New copy");
        await wrapper.get(".start-test").trigger("click");
        await flushPromises();
        expect(fetch).toHaveBeenLastCalledWith("/api/content/experiment", expect.objectContaining({ body: expect.objectContaining({
            name: "New copy", replaceActive: true, active: true, rev: "2-b",
        }) }));
        expect(wrapper.emitted("variant-saved")).toEqual([[newer]]);
        wrapper.unmount();
    });

    it("creates a localized experiment and pauses it using the returned revision", async () => {
        const fetch = vi.fn().mockResolvedValueOnce({ experiment: null })
            .mockResolvedValueOnce({ site: { goals: [{ id: "signup", name: "Signup complete" }] } })
            .mockResolvedValueOnce({ experiment })
            .mockResolvedValueOnce({ experiment: { ...experiment, active: false, rev: "2-b" } });
        vi.stubGlobal("$fetch", fetch);
        const wrapper = mount(ContentExperimentDialog, { props });
        await flushPromises();
        expect(fetch).toHaveBeenCalledWith("/api/content/experiment", { query: { path: "/start", locale: "ro" } });
        const [variant, goal] = wrapper.findAll("select");
        expect(variant!.findAll("option").map(option => option.attributes("value"))).toEqual(["", "/start", "/alternate"]);
        await wrapper.get('input[type="text"]').setValue("Signup");
        await variant!.setValue("/alternate");
        expect(wrapper.get('a[target="_blank"]').attributes("href")).toBe("/k/ro/alternate");
        await goal!.setValue("signup");
        await wrapper.get('input[type="checkbox"]').setValue(true);
        await wrapper.get("form").trigger("submit");
        await flushPromises();
        const { id, rev, ...fields } = experiment;
        expect(fetch).toHaveBeenCalledWith("/api/content/experiment", { method: "POST", body: { ...fields, copyChange: null, rev: undefined } });
        expect(wrapper.get('[role="status"]').text()).toMatch(/running/);
        expect(wrapper.find('input[type="text"]').exists()).toBe(false);
        expect(wrapper.find('a[href="/admin/analytics?experiment=test-run"]').exists()).toBe(true);
        await wrapper.setProps({ running: [experiment] });
        await wrapper.get(".run-row button").trigger("click");
        expect(wrapper.findAll(".winner-choice button")[1]!.attributes()).toHaveProperty("disabled");
        await wrapper.findAll('input[type="radio"]')[1]!.setValue(true);
        await wrapper.findAll(".winner-choice button")[1]!.trigger("click");
        await flushPromises();
        expect(fetch).toHaveBeenLastCalledWith("/api/content/experiment", { method: "POST", body: { path: experiment.path, locale: experiment.locale, rev, winner: "B", active: false } });
        expect(wrapper.get('[role="status"]').text()).toMatch(/test stopped/i);
        wrapper.unmount();
    });

    it("saves an A/A pilot without a replacement or a goal", async () => {
        const fetch = vi.fn().mockResolvedValueOnce({ experiment: null }).mockResolvedValueOnce({ site: { goals: [] } })
            .mockResolvedValueOnce({ experiment: { ...experiment, variantPath: "/start", active: false, goalId: null } });
        vi.stubGlobal("$fetch", fetch);
        const wrapper = mount(ContentExperimentDialog, { props });
        await flushPromises();
        await wrapper.get('input[type="text"]').setValue("A/A pilot");
        await wrapper.findAll("select")[0]!.setValue("/start");
        await wrapper.get("form").trigger("submit");
        await flushPromises();
        expect(fetch).toHaveBeenLastCalledWith("/api/content/experiment", expect.objectContaining({ body: expect.objectContaining({
            name: "A/A pilot", variantPath: "/start", goalId: null, active: false, copyChange: null,
        }) }));
        wrapper.unmount();
    });

    it("retains an unavailable saved goal and reloads after a concurrent edit", async () => {
        const fetch = vi.fn().mockResolvedValueOnce({ experiment: { ...experiment, active: false } }).mockRejectedValueOnce(new Error("Missing analytics access"))
            .mockRejectedValueOnce({ statusCode: 409 }).mockResolvedValueOnce({ experiment: { ...experiment, rev: "2-a", name: "Changed elsewhere" } });
        vi.stubGlobal("$fetch", fetch);
        const wrapper = mount(ContentExperimentDialog, { props });
        await flushPromises();
        await wrapper.findAll("select")[0]!.setValue("/start");
        expect(wrapper.find('a[href="/k/ro/start"]').exists()).toBe(false);
        const [, original, replacement] = wrapper.findAll('input[type="text"]');
        await original!.setValue("Original heading");
        expect(wrapper.get('button[type="submit"]').attributes()).toHaveProperty("disabled");
        await replacement!.setValue("Alternative heading");
        await wrapper.get("form").trigger("submit");
        await flushPromises();
        expect(fetch).toHaveBeenLastCalledWith("/api/content/experiment", expect.objectContaining({ body: expect.objectContaining({
            variantPath: "/start", goalId: "signup", copyChange: { from: "Original heading", to: "Alternative heading" },
        }) }));
        expect(wrapper.get('[role="alert"]').text()).toMatch(/Another editor/);
        expect(wrapper.find('button[type="submit"]').exists()).toBe(false);
        await wrapper.findAll("button").find(button => button.text() === "Reload settings")!.trigger("click");
        await flushPromises();
        expect(wrapper.get(".page-summary h3").text()).toBe("Changed elsewhere");
        wrapper.unmount();
    });
});
