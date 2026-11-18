<script setup lang="ts">
/** Configures one locale's A/B test without altering either builder document. */
import { computed, nextTick, onMounted, ref, useId } from "vue";
import { buildLocalizedPath, resolveContentLocalePath, type ContentI18nConfig } from "#content/utils/i18n";
import { parseContentRouteAccessPolicy } from "#content/utils/route-access";
import { parseContentPageRedirect } from "#content/utils/page-redirect";
import { formatExperimentField } from "#content/utils/experiment-body-diff";
import type { ContentExperiment } from "#content/types/content-experiment";
import type { ContentPageDocument, ContentPageSummary } from "#content/types/content-page";

type ReviewedChange = { label: string; before: string; after: string };

// props
const props = defineProps<{
    path: string;
    locale: string;
    i18n: ContentI18nConfig;
    pages: ContentPageSummary[];
    running?: ContentExperiment[];
    runningError?: string;
    review?: {
        baseBody: ContentPageDocument["body"];
        reviewBaseBody?: ContentPageDocument["body"];
        editedBody: ContentPageDocument["body"];
        changes: ReviewedChange[];
    };
}>();
const emit = defineEmits<{ close: []; changed: []; "variant-saved": [experiment: ContentExperiment] }>();

// local data
const headingId = useId();
const dialog = ref<HTMLDialogElement | null>(null);
const experiment = ref<ContentExperiment | null>(null);
const canArchive = ref(false);
const archivedHistory = ref<ContentExperiment[]>([]);
const archivedView = computed(() => !props.review && !!experiment.value?.archived && !choosingSource.value);
const savedChanges = ref<ReviewedChange[] | null>(null);
const winnerPrompt = ref<HTMLElement | null>(null);
const stopping = ref<ContentExperiment | null>(null);
const winner = ref<"A" | "B" | null>(null);
const trafficOptions = ref<HTMLDetailsElement | null>(null);
const stopError = ref("");
const choosingSource = ref(false);
const name = ref("");
const variantPath = ref("");
const originalText = ref("");
const replacementText = ref("");
const goalId = ref("");
const active = ref(false);
const replaceActive = ref(false);
const goals = ref<Array<{ id: string; name: string }>>([]);
const goalsState = ref<"loading" | "ready" | "error">("loading");
const loaded = ref(false);
const staleBaseBody = ref(false);
const saving = ref(false);
const error = ref("");
const saved = ref("");

// computed
const localizedPath = (path: string) => buildLocalizedPath(path, props.locale, props.i18n);
const localizedRunPath = (run: ContentExperiment) => buildLocalizedPath(run.path, run.locale, props.i18n);
const defaultReviewName = computed(() => `Page edits · ${localizedPath(props.path)}`.slice(0, 200));
const choices = computed(() => {
    const paths = new Set<string>();
    for (const page of props.pages) {
        const path = resolveContentLocalePath(page.path, props.i18n).basePath;
        if (path !== props.path && page.publicationState === "published"
            && parseContentRouteAccessPolicy(page.meta, path).status === "public"
            && parseContentPageRedirect(page.meta, path).status === "none") {
            paths.add(path);
        }
    }
    return Array.from(paths).sort();
});
const missingVariant = computed(() => Boolean(variantPath.value && variantPath.value !== props.path
    && !choices.value.includes(variantPath.value)));
const missingGoal = computed(() => Boolean(goalId.value && !goals.value.some(goal => goal.id === goalId.value)));
const useCopyChange = computed(() => Boolean(originalText.value || replacementText.value));
const inspectingSavedEdits = computed(() => !props.review && savedChanges.value !== null && !choosingSource.value);
const editingPageSource = computed(() => !props.review && !inspectingSavedEdits.value);
const visibleChanges = computed(() => props.review?.changes ?? (inspectingSavedEdits.value ? savedChanges.value : null));
/** Build readable titles and locations while keeping the original comparison values intact. */
const reviewRows = computed(() => visibleChanges.value?.map(change => {
    const action = change.label.match(/ (added|removed|moved)$/);
    const parts = (action ? change.label.slice(0, -action[0].length) : change.label)
        .split(" › ").map(formatExperimentField);
    const title = parts.pop();
    const kind = action?.[1];
    return {
        title, location: parts.join(" › "),
        action: kind ? formatExperimentField(kind) : "Edited",
        before: kind === "added" ? "Not present" : change.before,
        after: kind === "removed" ? "Not present" : change.after,
    };
}));
const canSave = computed(() => {
    if (!loaded.value || saving.value) return false;
    if (props.review) return props.review.changes.length > 0 && (!experiment.value?.active || replaceActive.value);
    if (experiment.value?.active) return false;
    if (inspectingSavedEdits.value || (experiment.value?.winner && !experiment.value.usePublishedPage && !active.value)) return false;
    return Boolean(name.value.trim() && variantPath.value) && !missingVariant.value
        && (!useCopyChange.value || Boolean(originalText.value.trim() && replacementText.value.trim() && originalText.value !== replacementText.value));
});

// lifecycle
onMounted(() => {
    dialog.value?.showModal();
    void loadExperiment();
    void loadGoals();
});

// local page API
/** Copies a persisted version into the form, retaining its revision for the next save. */
const fill = (value: ContentExperiment | null) => {
    experiment.value = value;
    name.value = props.review ? "" : value?.name ?? "";
    variantPath.value = value?.variantPath ?? "";
    originalText.value = value?.copyChange?.from ?? "";
    replacementText.value = value?.copyChange?.to ?? "";
    goalId.value = value?.goalId ?? "";
    active.value = value?.active ?? false;
    replaceActive.value = false;
};

/** Extracts the application error returned by Nitro. */
const errorMessage = (cause: unknown, fallback: string) => {
    const failure = cause as { data?: { statusMessage?: string }; statusMessage?: string };
    return failure?.data?.statusMessage || failure?.statusMessage || fallback;
};

/** Loads the current revision before permitting any save, including after a conflict. */
const loadExperiment = async () => {
    error.value = "";
    loaded.value = false;
    try {
        const response = await $fetch<{ experiment: ContentExperiment | null; savedChanges?: ReviewedChange[]; canArchive?: boolean; archivedHistory?: ContentExperiment[] }>("/api/content/experiment", {
            query: { path: props.path, locale: props.locale },
        });
        canArchive.value = !!response.canArchive;
        archivedHistory.value = response.archivedHistory ?? [];
        savedChanges.value = response.savedChanges ?? null;
        choosingSource.value = false;
        fill(response.experiment);
        loaded.value = true;
    } catch (cause) {
        error.value = errorMessage(cause, "Could not load the experiment.");
    }
};

async function setArchived(archived: boolean) {
    if (!experiment.value || saving.value) return;
    saving.value = true;
    error.value = "";
    try {
        const { experiment: updated } = await $fetch<{ experiment: ContentExperiment }>("/api/content/experiment", {
            method: "POST", body: { path: props.path, locale: props.locale, rev: experiment.value.rev, active: false, archived },
        });
        fill(updated);
        choosingSource.value = false;
        saved.value = archived ? "Test archived." : "Test restored.";
    } catch (cause) {
        error.value = errorMessage(cause, "Could not update the archive.");
        if ((cause as { status?: number })?.status === 409) loaded.value = false;
    } finally {
        saving.value = false;
    }
}

function chooseWinner(run: ContentExperiment) {
    stopping.value = run;
    void nextTick(() => winnerPrompt.value?.focus());
    winner.value = null;
    stopError.value = "";
}

/** Stop exactly the revision the editor reviewed, with an explicit destination. */
async function stopRun() {
    const run = stopping.value;
    if (!run || !winner.value || saving.value) return;
    saving.value = true;
    try {
        const result = await $fetch<{ experiment: ContentExperiment }>("/api/content/experiment", { method: "POST", body: {
            path: run.path, locale: run.locale, rev: run.rev, active: false, winner: winner.value,
        } });
        stopping.value = null;
        saved.value = "Test stopped. All traffic now goes to variant " + winner.value + ".";
        emit("changed");
        if (run.path === props.path && run.locale === props.locale) {
            canArchive.value = true;
            fill(result.experiment);
        }
    } catch (cause) {
        stopError.value = errorMessage(cause, "Could not stop the test.");
        emit("changed");
    } finally {
        saving.value = false;
    }
}

async function returnToPublishedPage() {
    if (!experiment.value || saving.value) return;
    saving.value = true;
    try {
        const result = await $fetch<{ experiment: ContentExperiment }>("/api/content/experiment", {
            method: "POST", body: { path: props.path, locale: props.locale, rev: experiment.value.rev, active: false, usePublishedPage: true },
        });
        fill(result.experiment);
        if (trafficOptions.value) trafficOptions.value.open = false;
        saved.value = "All traffic now uses the published page.";
        emit("changed");
    } catch (cause) {
        error.value = errorMessage(cause, "Could not change traffic.");
    } finally {
        saving.value = false;
    }
}

/** Requires an explicit selection before replacing a paused full-body variant with page-based settings. */
const chooseSource = () => {
    if (experiment.value?.archived) {
        name.value = "";
        goalId.value = "";
        originalText.value = "";
        replacementText.value = "";
    }
    choosingSource.value = true;
    variantPath.value = "";
    saved.value = "";
};

/** Fetches optional goals separately so editors can still manage tests without analytics access. */
const loadGoals = async () => {
    try {
        const { site } = await $fetch<{ site: { goals: Array<{ id: string; name: string }> } }>("/api/analytics/admin/site");
        goals.value = site.goals;
        goalsState.value = "ready";
    } catch {
        goalsState.value = "error";
    }
};

/** Saves this page and locale's settings with optimistic concurrency. */
const save = async () => {
    if (!canSave.value || (!props.review && experiment.value?.active)) return;
    saving.value = true;
    error.value = "";
    saved.value = "";
    try {
        const scenario = props.review ? {
            active: true,
            variantPath: props.path,
            baseBody: props.review.baseBody,
            ...(props.review.reviewBaseBody ? { reviewBaseBody: props.review.reviewBaseBody } : {}),
            editedBody: props.review.editedBody,
            replaceActive: Boolean(experiment.value?.active && replaceActive.value),
        } : {
            active: active.value,
            variantPath: variantPath.value,
            copyChange: useCopyChange.value ? { from: originalText.value, to: replacementText.value } : null,
        };
        const { experiment: value } = await $fetch<{ experiment: ContentExperiment }>("/api/content/experiment", {
            method: "POST",
            body: {
                path: props.path,
                locale: props.locale,
                name: name.value.trim() || defaultReviewName.value,
                ...scenario,
                goalId: goalId.value || null,
                rev: experiment.value?.rev,
            },
        });
        if (props.review) {
            emit("variant-saved", value);
            return;
        }
        if (choosingSource.value) savedChanges.value = null;
        choosingSource.value = false;
        if (experiment.value?.archived && experiment.value.id !== value.id) archivedHistory.value.push(experiment.value);
        canArchive.value = false;
        fill(value);
        emit("changed");
        saved.value = value.active ? "Experiment saved and running." : "Experiment saved and paused.";
    } catch (cause) {
        const failure = cause as { status?: number; statusCode?: number; data?: { data?: { code?: string } } };
        if ((failure?.statusCode ?? failure?.status) === 409) {
            error.value = errorMessage(cause, "Another editor changed this experiment. Reload its settings before saving.");
            staleBaseBody.value = Boolean(props.review && failure.data?.data?.code === "stale_base_body");
            if (staleBaseBody.value) {
                error.value = "The published page changed. Keep a copy of your edits, then close this review and reload the page before reviewing them again.";
            }
            loaded.value = false;
        } else {
            error.value = errorMessage(cause, "Could not save the experiment.");
        }
    } finally {
        saving.value = false;
    }
};
</script>

<template>
    <dialog ref="dialog" class="review-dialog" :class="{ 'manage-dialog': !review }" :aria-labelledby="headingId" @close="emit('close')" @cancel="saving && $event.preventDefault()">
        <header>
            <h2 :id="headingId" tabindex="-1" :autofocus="!!review">{{ review ? "Review your A/B test" : "A/B testing" }}</h2>
            <button type="button" :autofocus="!review" :disabled="saving" @click="dialog?.close()" :aria-label="review ? 'Close review' : 'Close'">×</button>
        </header>
        <div class="dialog-content">
            <p v-if="review" class="review-intro">Compare the two versions of <strong>{{ localizedPath(path) === "/" ? "the homepage" : localizedPath(path) }}</strong>. When you start the test, each visitor has an equal chance of seeing either version.</p>
            <section v-else-if="loaded && archivedView" class="page-summary">
                <div class="page-context">{{ localizedPath(path) }} · {{ locale }}</div>
                <h3>No running test on this page</h3>
                <p>Edit the page and choose <strong>Save A/B</strong> to start another test.</p>
                <button type="button" @click="chooseSource">Set up a page comparison</button>
            </section>
            <section v-else-if="loaded" class="page-summary">
                <div class="page-context">{{ localizedPath(path) === "/" ? "Homepage" : localizedPath(path) }} · {{ locale }}</div>
                <h3>{{ (choosingSource && experiment?.archived ? "" : experiment?.name) || "Set up a test" }}</h3>
                <p v-if="experiment?.active"><strong>Running.</strong> Half of visitors see A and half see B.</p>
                <p v-else-if="experiment?.winner && !experiment.usePublishedPage"><strong>Test ended.</strong> Everyone sees version {{ experiment.winner }}.</p>
                <p v-else>Visitors see the published page.</p>
                <p v-if="!review && (experiment?.active || inspectingSavedEdits) && goalId" class="goal-line">Goal · {{ goals.find(item => item.id === goalId)?.name || experiment?.goal?.name || goalId }}</p>
                <div v-if="experiment" class="summary-actions">
                    <a :href="'/admin/analytics?experiment=' + encodeURIComponent(experiment.id)" target="_blank" rel="noopener">View results</a>
                    <button v-if="experiment.active" type="button" :disabled="saving" @click="chooseWinner(experiment)">Stop test</button>
                    <button v-else-if="canArchive && !experiment.archived" type="button" :disabled="saving" @click="setArchived(true)">Archive test</button>
                </div>
            </section>
            <details v-if="!review && !archivedView && experiment?.winner && !experiment.usePublishedPage" ref="trafficOptions" class="disclosure">
                <summary>Change what visitors see</summary>
                <p>Send everyone to the latest published page instead of saved version {{ experiment.winner }}?</p>
                <button type="button" :disabled="saving" @click="trafficOptions && (trafficOptions.open = false)">Cancel</button>
                <button type="button" :disabled="saving" @click="returnToPublishedPage">Use published page</button>
            </details>
            <details v-if="!review && experiment?.active && !reviewRows" class="disclosure">
                <summary>Compare versions</summary>
                <dl class="comparison">
                    <div><dt><b>A</b> Original version</dt><dd>{{ experiment.copyChange?.from || localizedPath(path) }}</dd></div>
                    <div><dt><b>B</b> Test version</dt><dd>{{ experiment.copyChange?.to || localizedPath(experiment.variantPath) }}</dd></div>
                </dl>
            </details>
            <component :is="review ? 'section' : 'details'" v-if="reviewRows && !archivedView" class="experiment-review" :class="{ disclosure: !review }">
                <summary v-if="!review">Compare versions <span>{{ reviewRows.length }} {{ reviewRows.length === 1 ? 'change' : 'changes' }}</span></summary>
                <h3 v-if="review">{{ reviewRows.length }} {{ reviewRows.length === 1 ? "change" : "changes" }}{{ inspectingSavedEdits ? " in the saved variant" : "" }}</h3>
                <ul>
                    <li v-for="(row, index) in reviewRows" :key="index">
                        <p v-if="row.location" class="field-location">{{ row.location }}</p>
                        <div class="change-heading"><strong>{{ row.title }}</strong><span>{{ row.action }}</span></div>
                        <dl class="comparison">
                            <div><dt><b>A</b> {{ review ? "Current page" : "Original version" }}</dt><dd>{{ row.before || "Empty" }}</dd></div>
                            <div><dt><b>B</b> {{ review ? "Your edits" : "Test version" }}</dt><dd>{{ row.after || "Empty" }}</dd></div>
                        </dl>
                    </li>
                </ul>
            </component>
            <p v-if="error" role="alert">{{ error }}</p>
            <button v-if="error && !loaded && !staleBaseBody" type="button" @click="loadExperiment">Reload settings</button>
            <p v-if="!loaded && !error" role="status">Loading settings…</p>
            <form v-if="loaded && !archivedView" @submit.prevent="!review && save()" @input="saved = ''" @change="saved = ''">
                <fieldset v-if="review || (!inspectingSavedEdits && !experiment?.active)" :disabled="saving">
                    <label>
                        {{ review ? "Experiment name (optional)" : "Experiment name" }}
                        <input v-model="name" type="text" maxlength="200" :required="!review" :placeholder="review ? defaultReviewName : undefined" />
                    </label>
                    <label v-if="editingPageSource">
                        Scenario B page
                        <select v-model="variantPath" required>
                            <option disabled value="">Select a published page</option>
                            <option :value="path">Use scenario A’s page</option>
                            <option v-if="missingVariant" :value="variantPath" disabled>{{ variantPath }} (unavailable)</option>
                            <option v-for="choice in choices" :key="choice" :value="choice">{{ localizedPath(choice) }}</option>
                        </select>
                    </label>
                    <a v-if="editingPageSource && variantPath && variantPath !== path && !missingVariant" :href="'/k' + localizedPath(variantPath)" target="_blank" rel="noopener">Edit scenario B in a new tab</a>
                    <template v-if="editingPageSource && variantPath">
                        <p v-if="variantPath === path">For an A/A pilot, leave both text fields empty.</p>
                        <p>To change wording in B, enter a complete heading or text value that occurs once on its page.</p>
                        <label>Existing text <input v-model="originalText" type="text" maxlength="8192" :required="useCopyChange" /></label>
                        <label>Variant B text <input v-model="replacementText" type="text" maxlength="8192" :required="useCopyChange" /></label>
                    </template>
                    <p v-if="editingPageSource && !choices.length">To test different content, duplicate scenario A from the page actions menu and publish the copy.</p>
                    <label>
                        Conversion goal (optional)
                        <select v-model="goalId" :disabled="goalsState !== 'ready'">
                            <option value="">No goal</option>
                            <option v-if="missingGoal" :value="goalId">{{ goalId }} (saved goal)</option>
                            <option v-for="goal in goals" :key="goal.id" :value="goal.id">{{ goal.name }}</option>
                        </select>
                    </label>
                    <p v-if="goalsState === 'error'">Analytics goals could not be loaded.</p>
                    <a v-else-if="goalsState === 'ready' && !goals.length" href="/admin/analytics/settings" target="_blank" rel="noopener">Configure goals in Analytics</a>
                </fieldset>
                <label v-if="review && experiment?.active" class="experiment-active">
                    <input v-model="replaceActive" type="checkbox" :disabled="saving" required />
                    Replace “{{ experiment.name }}” with this run and keep the previous results.
                </label>
                <label v-else-if="!review && !inspectingSavedEdits && !experiment?.active" class="experiment-active"><input v-model="active" type="checkbox" :disabled="saving" /> Run experiment</label>
                <footer v-if="!review">
                    <details v-if="inspectingSavedEdits && !experiment?.active" class="disclosure new-test">
                        <summary>Start another test</summary>
                        <p>To test another edit, change the page in the builder and choose <strong>Save A/B</strong>. To use a different published page for B, set up a page comparison.</p>
                    <button type="button" @click="chooseSource">Set up a page comparison</button>
                    </details>
                    <button v-else-if="!experiment?.active" type="submit" :disabled="!canSave">{{ saving ? "Saving…" : experiment?.active ? "Pause experiment" : "Save experiment" }}</button>
                </footer>
                <p v-if="saved" role="status">{{ saved }}</p>
            </form>
            <p v-if="archivedView && saved" role="status">{{ saved }}</p>
            <details v-if="!review && (experiment?.archived || archivedHistory.length)" class="disclosure">
                <summary>Archived tests <span>{{ archivedHistory.length + (experiment?.archived ? 1 : 0) }}</span></summary>
                <div v-if="experiment?.archived" class="run-row">
                    <div><strong>{{ experiment.name }}</strong><small v-if="experiment.winner && !experiment.usePublishedPage">Everyone sees version {{ experiment.winner }}.</small>
                        <a :href="'/admin/analytics?experiment=' + encodeURIComponent(experiment.id)" target="_blank" rel="noopener">View results</a></div>
                    <button type="button" :disabled="saving" @click="setArchived(false)">Restore to overview</button>
                </div>
                <div v-for="run in archivedHistory" :key="run.id" class="run-row">
                    <strong>{{ run.name }}</strong><a :href="'/admin/analytics?experiment=' + encodeURIComponent(run.id)" target="_blank" rel="noopener">View results</a>
                </div>
            </details>
            <details v-if="!review" :open="!!runningError" class="run-directory disclosure">
                <summary>Site-wide running tests <span>{{ running?.length ?? 0 }}</span></summary>
                <p v-if="runningError" role="alert">{{ runningError }} <button type="button" @click="emit('changed')">Retry</button></p>
                <p v-else-if="!running?.length">No tests are running.</p>
                <div v-for="run in running" :key="run.id" class="run-row">
                    <div><strong>{{ run.name }}</strong><small><a :href="'/k' + localizedRunPath(run)" target="_blank" rel="noopener">{{ localizedRunPath(run) }}</a> · {{ run.locale }} · <a :href="'/admin/analytics?experiment=' + encodeURIComponent(run.id)" target="_blank" rel="noopener">Results</a></small></div>
                    <button type="button" :disabled="saving" @click="chooseWinner(run)">Stop test</button>
                </div>
            </details>
                <div v-if="stopping" ref="winnerPrompt" tabindex="-1" class="winner-choice">
                    <fieldset :disabled="saving">
                        <legend>Which version of “{{ stopping.name }}” should everyone see?</legend>
                        <label v-for="arm in (['A', 'B'] as const)" :key="arm"><input v-model="winner" type="radio" :value="arm" :name="headingId + '-winner'" /> Variant {{ arm }} · {{ arm === 'A' ? 'Original version' : 'Test version' }}</label>
                    </fieldset>
                    <p>The selected version will receive all traffic. Past results stay in Analytics.</p>
                    <button type="button" :disabled="saving" @click="stopping = null">Cancel</button>
                    <button type="button" :disabled="!winner || saving" @click="stopRun">Confirm and stop test</button>
                    <p v-if="stopError" role="alert">{{ stopError }}</p>
                </div>
            <aside v-if="review" class="results-guide">
                <strong>Where to see results</strong>
                <p>After you start the test, open <a href="/admin/analytics" target="_blank" rel="noopener">Admin → Analytics → Overview</a>.
                    Under <strong>A/B testing</strong>, select “{{ name.trim() || defaultReviewName }}” to compare A and B.</p>
            </aside>
        </div>
        <footer v-if="review" class="review-actions">
            <button type="button" :disabled="saving" @click="dialog?.close()">Keep editing</button>
            <button type="button" class="start-test" :disabled="!canSave" @click="save">{{ saving ? "Starting…" : "Start A/B test" }}</button>
        </footer>
    </dialog>
</template>

<style scoped>
.run-directory h3 { font-weight: 700; margin: 1rem 0 0.4rem; }
.run-row { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; padding: 0.65rem 0; border-bottom: 1px solid #dbe2eb; }
.run-row small { display: block; color: #475569; }
.winner-choice { margin-top: 0.75rem; padding: 0.85rem; background: #eff6ff; border-radius: 0.5rem; }
.winner-choice label { display:flex; gap:0.45rem; }
.winner-choice button + button { margin-left: 0.4rem; }

dialog {
    box-sizing: border-box;
    width: min(29rem, calc(100% - 2rem));
    max-height: calc(100dvh - 2rem);
    margin: auto;
    border: 1px solid #cbd5e1;
    border-radius: 0.85rem;
    padding: 1.25rem;
    background: #fff;
    color: #0f172a;
    font: 0.94rem/1.45 system-ui, sans-serif;
}
dialog:modal, dialog::backdrop { overscroll-behavior: contain; }
dialog::backdrop { background: rgb(15 23 42 / 50%); overflow: hidden; }
header, footer, .experiment-active { display: flex; align-items: center; gap: 0.65rem; }
header { justify-content: space-between; }
footer { margin-top: 1rem; }
h2 { margin: 0; font-size: 1.25rem; font-weight: 700; }
dialog.review-dialog {
    width: min(43rem, calc(100% - 2rem));
    padding: 0;
    border-radius: 1rem;
    box-shadow: 0 1.5rem 5rem rgb(15 23 42 / 22%);
}
.review-dialog[open] { display: flex; flex-direction: column; }
.review-dialog header, .review-actions { padding: 1rem 1.5rem; flex: none; }
.review-dialog header { border-bottom: 1px solid #dbe2eb; }
.review-dialog header button { border: none; border-radius: 50%; background: #f1f5f9; font-size: 1.35rem; line-height: 1; width: 2.25rem; height: 2.25rem; }
.review-dialog h2 { font-size: 1.45rem; letter-spacing: -0.025em; }
.review-dialog .dialog-content { padding: 0 1.5rem 1.25rem; overflow: auto; overscroll-behavior: contain; }
.review-dialog .review-intro { margin-block: 1rem; color: #475569; }
.experiment-review h3 { margin: 1rem 0 0.5rem; font-size: 1rem; }
.experiment-review ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.65rem; }
.experiment-review li { border: 1px solid #dbe2eb; border-radius: 0.75rem; padding: 0.85rem; overflow-wrap: anywhere; }
.field-location { color: #475569; font-size: 0.8rem; }
.experiment-review .field-location { margin: 0 0 0.25rem; }
.change-heading { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5rem; }
.change-heading span { color: #475569; font-size: 0.8rem; }
.comparison { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.5rem; margin: 0.65rem 0 0; }
.comparison div { padding: 0.65rem 0.8rem; border-radius: 0.45rem; background: #f1f5f9; }
.comparison div + div { background: #eaf5f2; }
.comparison dt { display: flex; align-items: center; gap: 0.4rem; color: #475569; font-size: 0.8rem; font-weight: 600; }
.comparison div + div dt { color: #24604e; }
.comparison b { display: inline-grid; place-items: center; width: 1.35rem; height: 1.35rem; border: 1px solid currentColor; border-radius: 0.35rem; }
.comparison dd { white-space: pre-wrap; margin: 0.45rem 0 0; }
.results-guide { margin-top: 1rem; padding: 0.75rem 1rem; background: #f3f6fb; border-left: 3px solid #6987b0; border-radius: 0.25rem; font-size: 0.86rem; }
.results-guide p { margin: 0.25rem 0 0; }
footer.review-actions { margin: 0; justify-content: flex-end; border-top: 1px solid #dbe2eb; }
.review-actions button { padding: 0.6rem 0.9rem; font-weight: 600; border-radius: 0.5rem; }
.review-actions .start-test { background: #204dbe; border-color: #204dbe; color: #fff; }
.review-actions .start-test:hover:enabled { background: #193d96; }
.review-dialog :is(button, a, input, select):focus-visible { outline: 3px solid #3262b5; outline-offset: 2px; }
@media (max-width: 36rem) {
    dialog.review-dialog { width: calc(100% - 1rem); max-height: calc(100dvh - 1rem); }
    .review-dialog header, .review-actions { padding: 0.8rem 1rem; }
    .review-dialog .dialog-content { padding-inline: 1rem; }
    .comparison { grid-template-columns: minmax(0, 1fr); }
    .review-actions button { flex: 1; }
}
p { margin: 0.75rem 0; overflow-wrap: anywhere; }
fieldset { display: grid; gap: 0.8rem; min-width: 0; padding: 0; border: 0; margin: 1rem 0; }
fieldset p { margin: 0; }
label { display: grid; gap: 0.3rem; font-weight: 600; }
input:not([type="checkbox"]), select, button {
    min-width: 0;
    border: 1px solid #94a3b8;
    border-radius: 0.4rem;
    padding: 0.4rem 0.65rem;
    background: #fff;
    color: inherit;
    font: inherit;
}
button { cursor: pointer; }
button[type="submit"] { background: #1d4ed8; color: #fff; border-color: #1d4ed8; }
button:disabled { opacity: 0.55; cursor: default; }
a { color: #1d4ed8; text-decoration: underline; }
[role="alert"] { color: #991b1b; }

.manage-dialog { max-width: 38rem; }
.manage-dialog header { padding-block: .85rem; }
.page-summary { padding: 1.15rem 0 .9rem; }
.page-context, .goal-line { color: #475569; font-size: .85rem; }
.page-summary h3 { font-size: 1.4rem; line-height: 1.25; letter-spacing: -.02em; margin: .25rem 0; overflow-wrap: anywhere; }
.page-summary p { margin: .4rem 0; }
.summary-actions { display:flex; flex-wrap:wrap; gap:.65rem; align-items:center; margin-top:.9rem; }
.summary-actions a { background:#204dbe; color:white; border-radius:.45rem; padding:.55rem .85rem; text-decoration:none; font-weight:600; }
.disclosure { border-top:1px solid #dbe2eb; }
.disclosure > summary { display:flex; align-items:center; gap:.5rem; min-height:44px; cursor:pointer; font-weight:650; list-style:none; }
.disclosure > summary::-webkit-details-marker { display:none; }
.disclosure > summary span { font-weight:450; font-size:.85rem; color:#475569; }
.disclosure > summary::after { content:""; margin-left:auto; width:.45rem; height:.45rem; border:solid currentColor; border-width:0 1.5px 1.5px 0; transform:rotate(45deg); }
.disclosure[open] > summary::after { transform:rotate(225deg); }
.disclosure[open] { padding-bottom:.8rem; }
.manage-dialog form { margin-bottom:.8rem; }
.new-test { width:100%; }
.manage-dialog form:has(.new-test), .manage-dialog form:has(.new-test) footer { margin:0; }
.manage-dialog button:enabled:hover, .manage-dialog summary:hover { color:#1648aa; }
.summary-actions a:hover { background:#173e9a; }
.manage-dialog header button { width:44px; height:44px; }
.manage-dialog .dialog-content { overflow-wrap:anywhere; }
</style>
