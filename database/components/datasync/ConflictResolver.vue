<script setup lang="ts">
/** Internal admin revision comparison, field selection and explicit resolution review. */
import { computed, onMounted, ref } from 'vue';
import type { ConflictListResponse } from '#database/utils/conflict-resolution';
import { conflictContent, type ConflictLeaf } from '#database/utils/document-conflicts';
// props
const props = defineProps<{ dbName: string; docId?: string; host: string; username: string; password: string }>();
const emit = defineEmits<{ close: []; resolved: [] }>();
// local data
const dialog = ref<HTMLDialogElement>();
const side = ref<'local' | 'remote'>('local');
const leaves = ref<ConflictLeaf[]>([]);
const selected = ref('');
const currentDocId = ref(props.docId ?? '');
const queue = ref<ConflictListResponse | null>(null);
const draft = ref('{}');
const mode = ref<'keep' | 'merge'>('keep');
const busy = ref(false);
const error = ref('');
const notice = ref('');
const review = ref(false);
const finished = ref(false);
const needsRefresh = ref(false);
const dismissPrompt = ref(false);
const titleId = useId();
const serverOptions = ['local', 'remote'] as const;
/** Reset the complete inspected context together, keeping the dirty baseline coherent. */
const resetInspection = () => {
  leaves.value = []; selected.value = ''; draft.value = '{}'; mode.value = 'keep';
  review.value = false; finished.value = false; needsRefresh.value = false; dismissPrompt.value = false;
};
/** Switch only from an idle, unedited context. */
const switchSide = (next: 'local' | 'remote') => {
  if (busy.value || review.value || dirty.value || next === side.value) return;
  side.value = next; queue.value = null; scan();
};
/** Move tab focus manually; Enter or Space activates the focused server. */
const navigateServer = (event: KeyboardEvent) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const tabs = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role=tab]'));
  const index = tabs.indexOf(event.target as HTMLButtonElement);
  tabs[event.key === 'Home' ? 0 : event.key === 'End' ? 1 : (index + 1) % 2]?.focus();
};
// computed
const active = computed(() => leaves.value.filter(doc => !doc._deleted));
const chosen = computed(() => active.value.find(doc => doc._rev === selected.value));
const fields = computed(() => [...new Set(active.value.flatMap(doc => Object.keys(conflictContent(doc))))].sort());
const parsed = computed(() => { try { const value = JSON.parse(draft.value); return value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => !key.startsWith('_')) ? value : null; } catch { return null; } });
const differs = (field: string) => new Set(active.value.map(doc => JSON.stringify(doc[field]))).size > 1;
const dirty = computed(() => draft.value !== JSON.stringify(conflictContent(chosen.value ?? {}), null, 2));
// lifecycle
onMounted(() => { dialog.value?.showModal(); props.docId ? load() : scan(); });
// local page API
/** Preserve an edited draft until dismissal is explicitly confirmed. */
const close = () => { if (busy.value) return; if (dirty.value && !finished.value) dismissPrompt.value = true; else dialog.value?.close(); };
/** Apply the same dirty-draft guard to platform dismissal. */
const cancel = (event: Event) => { if (busy.value || (dirty.value && !finished.value)) { event.preventDefault(); if (!busy.value) dismissPrompt.value = true; } };
/** Discover existing conflicts using the shared bounded scan, without changing documents. */
const scan = async () => {
  if (busy.value || dirty.value || review.value) return;
  resetInspection(); queue.value = null;
  busy.value = true; error.value = ''; notice.value = ''; currentDocId.value = '';
  try { queue.value = await $fetch<ConflictListResponse>('/api/datasync/conflicts/list', { method: 'POST', body: { ...props, side: side.value } }); }
  catch (cause: any) { error.value = cause.data?.statusMessage ?? 'Conflict scan failed.'; }
  finally { busy.value = false; }
};
/** Open a discovered document's exact leaves. */
const inspect = (id: string) => { if (busy.value || dirty.value || review.value) return; currentDocId.value = id; load(); };

/** Inspect only the selected server; refresh invalidates the previous review. */
const load = async () => {
  if (busy.value || (dirty.value && !needsRefresh.value)) return;
  resetInspection();
  busy.value = true; error.value = ''; notice.value = '';
  try {
    const result = await $fetch<{ leaves: ConflictLeaf[] }>('/api/datasync/doc/conflicts', { method: 'POST', body: { ...props, docId: currentDocId.value, side: side.value, action: 'inspect' } });
    leaves.value = result.leaves;
    choose(active.value[0]?._rev ?? '');
  } catch (cause: any) { error.value = cause.data?.statusMessage ?? cause.message ?? 'Inspection failed.'; }
  finally { busy.value = false; }
};
/** Start with one branch's fields and attachment set; other fields can be copied individually. */
const choose = (rev: string) => { selected.value = rev; draft.value = JSON.stringify(conflictContent(active.value.find(doc => doc._rev === rev) ?? {}), null, 2); review.value = false; };
/** Copy or remove a field using a specific revision without altering attachments. */
const copyField = (doc: ConflictLeaf, field: string) => {
  const content = { ...(parsed.value ?? {}) };
  if (Object.hasOwn(doc, field)) Object.defineProperty(content, field, { value: doc[field], enumerable: true, configurable: true, writable: true });
  else delete content[field];
  draft.value = JSON.stringify(content, null, 2); mode.value = 'merge'; review.value = false;
};
/** Resolve the reviewed snapshot, preserving drafts on failure and requiring refresh before retry. */
const save = async () => {
  if (busy.value || !review.value || needsRefresh.value || !selected.value || (mode.value === 'merge' && !parsed.value)) return;
  busy.value = true; error.value = ''; notice.value = '';
  try {
    const result = await $fetch<{ resolved: boolean; message: string }>('/api/datasync/doc/conflicts', { method: 'POST', body: { ...props, docId: currentDocId.value, side: side.value, action: 'resolve', expected: leaves.value.map(doc => doc._rev), selectedRev: selected.value, ...(mode.value === 'merge' ? { merged: parsed.value } : {}) } });
    notice.value = result.message; finished.value = result.resolved; needsRefresh.value = !result.resolved;
    if (result.resolved) { if (queue.value) { queue.value.items = queue.value.items.filter(item => item.id !== currentDocId.value); queue.value.total = Math.max(0, queue.value.total - 1); } emit('resolved'); }
  } catch (cause: any) { error.value = cause.data?.statusMessage ?? 'Request failed. Its outcome may be unknown; refresh before retrying.'; needsRefresh.value = true; }
  finally { busy.value = false; review.value = false; }
};
</script>

<template>
  <dialog ref="dialog" class="cr" :closedby="busy ? 'none' : 'closerequest'" :aria-labelledby="titleId" @close="emit('close')" @cancel="cancel">
    <header class="cr-header">
      <div><span class="cr-kicker">DATA SYNC / REVISION REVIEW</span><h2 :id="titleId" tabindex="-1" autofocus>Resolve document conflicts</h2><p>{{ dbName }} / {{ currentDocId || 'existing conflicts' }}</p></div>
      <button type="button" :disabled="busy" @click="close">Close</button>
    </header>
    <section v-if="dismissPrompt" role="alert" class="cr-review"><p>Your merged draft has not been saved.</p><button type="button" @click="dismissPrompt = false">Continue editing</button> <button type="button" @click="dialog?.close()">Discard draft and close</button></section>
    <div class="cr-toolbar">
      <div><span class="cr-kicker">Server location</span><div role="tablist" aria-label="Server location" class="cr-server-tabs" @keydown="navigateServer">
        <button v-for="server in serverOptions" :id="`${titleId}-${server}-tab`" :key="server" type="button" role="tab" :aria-selected="side === server" :aria-controls="`${titleId}-${server}-panel`" :tabindex="side === server ? 0 : -1" :disabled="busy || review || dirty" @click="switchSide(server)">{{ server === 'local' ? 'Local' : 'Remote' }}</button>
      </div></div>
      <button type="button" :disabled="busy || dirty" @click="currentDocId ? load() : scan()">Refresh revisions</button>
    </div>
    <section v-for="server in serverOptions" v-show="side === server" :id="`${titleId}-${server}-panel`" :key="server" role="tabpanel" :aria-labelledby="`${titleId}-${server}-tab`" :tabindex="0">
    <template v-if="side === server">
    <section v-if="queue && !busy" aria-label="Conflicted documents">
      <p>{{ queue.total }} existing conflicted documents on {{ side }}. <span v-if="queue.partial">{{ queue.partial }}</span><span v-if="queue.truncated">List truncated; refine the scan outside this dialog for additional documents.</span></p>
      <div class="cr-queue"><button v-for="item in queue.items" :key="item.id" type="button" :aria-pressed="currentDocId === item.id" :disabled="dirty || review" @click="inspect(item.id)">{{ item.id }} ({{ item.conflictRevs.length + 1 }} branches)</button></div>
    </section>
    <details class="cr-help"><summary>Changes apply to this server only</summary><p>Resolve existing conflicts here, then replicate to synchronize servers. Different winning revisions alone do not mean a conflict exists.</p></details>
    <p v-if="busy" role="status">{{ review ? 'Saving and verifying…' : 'Loading revisions…' }}</p>
    <p v-if="error" role="alert" class="cr-error">{{ error }}</p>
    <button v-if="needsRefresh && dirty" type="button" :disabled="busy" @click="load">Discard draft and refresh revisions</button>
    <p v-if="notice" role="status" class="cr-notice">{{ notice }}</p>
    <template v-if="!busy && active.length && !finished">
      <p><strong>{{ active.length }} live revision{{ active.length === 1 ? '' : 's' }}</strong> · {{ leaves.length - active.length }} deleted history leaves</p>
      <p v-if="active.length < 2">No existing conflict on this server. Nothing to discard.</p>
      <div class="cr-revisions">
        <article v-for="(doc, index) in active" :key="doc._rev" class="cr-revision" :class="{ 'cr-revision--selected': selected === doc._rev }">
          <span class="cr-kicker">BRANCH {{ index + 1 }}</span><h3>{{ doc._rev }}</h3>
          <button type="button" :disabled="review || dirty" :aria-pressed="selected === doc._rev" @click="choose(doc._rev)">{{ selected === doc._rev ? 'Selected base + attachments' : 'Use this revision' }}</button>
          <pre>{{ JSON.stringify(conflictContent(doc), null, 2) }}</pre>
          <details><summary>Attachments ({{ Object.keys(doc._attachments ?? {}).length }})</summary><pre>{{ JSON.stringify(doc._attachments ?? {}, null, 2) }}</pre></details>
        </article>
      </div>
      <template v-if="active.length > 1">
        <h3>Field comparison</h3>
        <p>Highlighted fields differ. Choosing an absent field removes it from the merge.</p>
        <div class="cr-table"><table><thead><tr><th>Field</th><th v-for="doc in active" :key="doc._rev">{{ doc._rev }}</th></tr></thead><tbody>
          <tr v-for="field in fields" :key="field" :class="{ 'cr-different': differs(field) }"><th scope="row">{{ field }}</th><td v-for="doc in active" :key="doc._rev"><pre>{{ Object.hasOwn(doc, field) ? JSON.stringify(doc[field], null, 2) : '(absent)' }}</pre><button type="button" :disabled="review || !parsed" @click="copyField(doc, field)">Use this value</button></td></tr>
        </tbody></table></div>
        <fieldset :disabled="review"><legend>Resolution decision</legend><label><input v-model="mode" type="radio" value="keep"> Keep selected revision; discard other live branches</label><label><input v-model="mode" type="radio" value="merge"> Merge application fields</label></fieldset>
        <label v-if="mode === 'merge'" class="cr-editor">Merged JSON<textarea v-model="draft" :readonly="review" spellcheck="false" rows="14" /></label>
        <p v-if="mode === 'merge' && !parsed" role="alert" class="cr-error">Enter a JSON object with application fields only (no underscore metadata).</p>
        <p>Attachments come exclusively from {{ selected }}. Other branches' attachments will be discarded from the live document. Select another base to retain its attachment set.</p>
        <section v-if="review" class="cr-review" aria-label="Review resolution">
          <h3>Review before saving</h3><p>On <strong>{{ side }}</strong>, save {{ mode === 'merge' ? 'merged fields' : 'selected fields' }} and attachments from {{ selected }}, then discard {{ active.length - 1 }} competing live branches:</p>
          <ul><li v-for="doc in active.filter(item => item._rev !== selected)" :key="doc._rev">{{ doc._rev }}</li></ul>
          <pre>{{ mode === 'merge' ? draft : JSON.stringify(conflictContent(chosen ?? {}), null, 2) }}</pre>
          <p>This is not atomic. A partial failure may save the result while leaving conflicts. We verify the remaining leaves before reporting success.</p>
          <button type="button" @click="review = false">Back to editing</button> <button type="button" @click="save">Save result and discard reviewed branches</button>
        </section>
        <button v-else type="button" :disabled="!selected || (mode === 'merge' && !parsed) || needsRefresh" @click="review = true">Review resolution</button>
      </template>
    </template>
    </template>
    </section>
  </dialog>
</template>

<style scoped>
.cr { color: var(--aw-text, #e5e7eb); background: var(--aw-bg, #141820); border: 1px solid var(--aw-border, #566070); border-radius: 16px; width: min(1200px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); margin: auto; padding: 24px; overscroll-behavior: contain; }
.cr::backdrop { background: #000a; overflow: hidden; overscroll-behavior: contain; }
.cr :where(h2,h3,p) { margin: 0 0 12px; color: inherit; overflow-wrap: anywhere; }
.cr-header,.cr-toolbar { display:flex; justify-content:space-between; gap:16px; align-items:start; margin-bottom:20px; }
.cr h2 { font-size:1.4rem; font-weight:650; }.cr h3 { font-size:16px; line-height:1.5; font-weight:600; }
.cr button,.cr select { border:1px solid #64748b; border-radius:6px; padding:8px 12px; color:inherit; background:#263244; cursor:pointer; font:inherit; }
.cr button:disabled { opacity:.5; cursor:default; }.cr button:focus-visible,.cr select:focus-visible,.cr textarea:focus-visible { outline:3px solid #60a5fa; outline-offset:3px; }
.cr button[aria-pressed=true] { border-color:#60a5fa; }.cr-revisions { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr)); gap:12px; margin-block:20px; }
.cr-revision,.cr-review { border:1px solid #64748b; border-radius:8px; padding:16px; min-width:0; }.cr pre { white-space:pre-wrap; overflow-wrap:anywhere; font:12px/1.6 monospace; max-height:300px; overflow:auto; margin-block:12px; }
.cr-table { overflow:auto; max-height:450px; margin-bottom:20px; }.cr table { border-collapse:collapse; width:100%; }.cr th,.cr td { padding:12px; border:1px solid #64748b; min-width:180px; text-align:left; vertical-align:top; }.cr-different { background:#a1620725; }
.cr-queue { display:flex; flex-wrap:wrap; gap:8px; max-height:180px; overflow:auto; margin-bottom:16px; }.cr fieldset { margin-block:16px; }.cr fieldset label { display:block; margin-block:8px; }.cr-editor { display:block; }.cr textarea { width:100%; box-sizing:border-box; background:#111827; color:#f3f4f6; border:1px solid #64748b; padding:12px; font:13px/1.6 monospace; }.cr-error { color:#fca5a5; }.cr-notice { padding:12px; border:1px solid #60a5fa; }
@media(max-width:600px) { .cr { padding:16px; }.cr-header,.cr-toolbar { flex-wrap:wrap; }.cr button { min-height:44px; } }
</style>

<style scoped>
/* Match the replication console's typography, surfaces and signal color. */
.cr { color-scheme:dark; background:#070c18; color:#edf2fb; border-color:rgb(150 178 230 / .26); width:min(1040px,calc(100vw - 32px)); padding:24px; font:14px/1.5 var(--aw-font-ui,"Geist",system-ui,sans-serif); box-shadow:0 24px 100px #0009; }
.cr::backdrop { background:rgb(1 2 6 / .82); backdrop-filter:blur(6px); }
.cr .cr-header { border-bottom:1px solid #96b2e621; padding-bottom:20px; }
.cr .cr-header h2 { font-size:22px; letter-spacing:-.035em; margin:6px 0; line-height:1.25; }
.cr .cr-header p { font:12px/1.6 var(--aw-font-mono,monospace); color:#8492aa; margin:0; }
.cr-kicker { font-size:10px; letter-spacing:.14em; color:#8be9ff; font-weight:600; }
.cr p { font-size:13px; line-height:1.6; color:#b9c4d8; }
.cr button,.cr select { font-family:inherit; font-weight:500; line-height:1.4; font-size:12px; padding:9px 13px; min-height:38px; border-color:#96b2e642; background:#ffffff08; border-radius:9px; transition:background 160ms,border-color 160ms,transform 160ms; }
.cr button:hover:not(:disabled) { background:#8be9ff0f; border-color:#8be9ff; }
.cr button:active:not(:disabled) { transform:scale(.98); }
.cr button[aria-pressed=true] { color:#8be9ff; border-color:#8be9ff; background:#8be9ff0c; }
.cr .cr-revision { background:#03050b; border-color:#96b2e621; }
.cr .cr-revision--selected { border-color:#8be9ff80; }
.cr .cr-revision h3 { font:12px/1.6 var(--aw-font-mono,monospace); color:#b9c4d8; margin:8px 0 14px; }
.cr .cr-help { padding:12px 0; border-block:1px solid #96b2e621; margin-bottom:20px; color:#8492aa; font-size:12px; }
.cr summary { cursor:pointer; }
.cr summary:focus-visible,.cr input:focus-visible { outline:2px solid #8be9ff; outline-offset:3px; }
.cr .cr-help p { margin:12px 0 0; }
.cr pre { color:#b9c4d8; font-size:11px; }
.cr th,.cr td { border-color:#96b2e621; padding:10px; }
.cr th { color:#8492aa; font:11px/1.5 var(--aw-font-mono,monospace); }
.cr .cr-error { border:1px solid #ff5c6c55; background:#ff5c6c0c; padding:16px; border-radius:10px; color:#ff9aa4; }
.cr .cr-notice { border-color:#57f2a855; color:#57f2a8; border-radius:10px; }
.cr fieldset { padding:16px; border:1px solid #96b2e642; border-radius:10px; }
.cr input { accent-color:#8be9ff; }
.cr .cr-review { border-color:#ffbf5a70; background:#ffbf5a08; }
.cr textarea { background:#03050b; border-color:#96b2e642; border-radius:10px; }
@media(max-width:600px) { .cr { width:calc(100vw - 16px); padding:16px; }.cr button { min-height:44px; }.cr .cr-header h2 { font-size:20px; } }
@media(prefers-reduced-motion:reduce) { .cr button { transition:none; } }
</style>

<style scoped>
.cr-server-tabs { display:flex; gap:4px; margin-top:6px; }
.cr-server-tabs button { position:relative; min-width:88px; min-height:44px; }
.cr-server-tabs button[aria-selected=true] { color:#8be9ff; border-color:#8be9ff; background:#8be9ff0c; }
</style>

<style scoped>
.cr-server-tabs button[aria-selected=true]::after { content:""; position:absolute; inset:auto 12px 3px; border-bottom:2px solid currentColor; }
</style>
