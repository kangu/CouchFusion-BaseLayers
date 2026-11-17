<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
type Option = { value: string; label: string };
const props = withDefaults(defineProps<{ modelValue: string[]; options: Array<string | Option>; name: string; label: string; placeholder?: string }>(), { placeholder: 'Toate opțiunile' });
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>();
const root = ref<HTMLElement>(), trigger = ref<HTMLButtonElement>(), panel = ref<HTMLElement>(), searchInput = ref<HTMLInputElement>();
const open = ref(false), search = ref(''), nativePopover = ref(false);
const position = ref({ left: '0px', top: '0px', maxHeight: '400px' });
const id = useId(), anchor = `--filter-${id.replace(/[^a-zA-Z0-9-]/g, '-')}`;
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('ro');
const allOptions = computed(() => {
  const values = new Map(props.options.map(o => typeof o === 'string' ? [o, { value: o, label: o }] as const : [o.value, o] as const));
  for (const value of props.modelValue) if (!values.has(value)) values.set(value, { value, label: `${value} · indisponibil` });
  return [...values.values()];
});
const options = computed(() => allOptions.value.filter(o => normalize(o.label).includes(normalize(search.value.trim()))));
const selectedLabels = computed(() => props.modelValue.map(v => allOptions.value.find(o => o.value === v)?.label ?? v));
function place() {
  if (!trigger.value || !open.value) return;
  const rect = trigger.value.getBoundingClientRect(), width = Math.min(320, window.innerWidth - 24);
  const below = window.innerHeight - rect.bottom - 12, above = rect.top - 12;
  const height = Math.min(400, Math.max(below, above));
  position.value = { left: `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`, top: `${below >= Math.min(400, above) ? rect.bottom + 6 : Math.max(12, rect.top - height - 6)}px`, maxHeight: `${Math.max(120, height - 6)}px` };
}
async function togglePanel() {
  if (open.value) { close(); return; }
  search.value = ''; open.value = true;
  await nextTick(); place();
  if (nativePopover.value) panel.value?.showPopover();
  searchInput.value?.focus();
}
function close(restoreFocus = false) {
  if (nativePopover.value && panel.value?.matches(':popover-open')) panel.value.hidePopover();
  open.value = false;
  if (restoreFocus) trigger.value?.focus();
}
function toggle(value: string) {
  emit('update:modelValue', props.modelValue.includes(value) ? props.modelValue.filter(v => v !== value) : [...props.modelValue, value].slice(0, 50));
}
function outside(event: PointerEvent) { if (!root.value?.contains(event.target as Node)) close(); }
function focusOut(event: FocusEvent) { if (event.relatedTarget && !root.value?.contains(event.relatedTarget as Node)) close(); }
onMounted(() => { nativePopover.value = Object.hasOwn(HTMLElement.prototype, 'popover'); document.addEventListener('pointerdown', outside); window.addEventListener('resize', place); window.addEventListener('scroll', place, true); });
onBeforeUnmount(() => { document.removeEventListener('pointerdown', outside); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); });
</script>
<template>
  <div ref="root" class="multi-filter" :data-filter="name" @keydown.esc.stop.prevent="close(true)" @focusout="focusOut">
    <span :id="`${id}-label`" class="multi-label">{{ label }}</span>
    <button ref="trigger" type="button" class="multi-trigger" :class="{ 'is-selected': modelValue.length }" :style="{ anchorName: anchor }" :aria-labelledby="`${id}-label ${id}-value`" :aria-expanded="open" :aria-controls="`${id}-panel`" :title="selectedLabels.join(', ') || placeholder" @click="togglePanel">
      <span :id="`${id}-value`" class="multi-value">{{ selectedLabels[0] || placeholder }}</span>
      <span v-if="modelValue.length > 1" class="multi-count">+{{ modelValue.length - 1 }}</span>
      <svg class="multi-chevron" :class="{ 'is-open': open }" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    <div v-if="open" :id="`${id}-panel`" ref="panel" class="multi-panel" :popover="nativePopover ? 'auto' : undefined" :style="{ ...position, positionAnchor: anchor }" @toggle="(event: any) => { if (event.newState === 'closed') open = false; }">
      <div class="multi-search"><label :for="`${id}-search`">Caută în {{ label.toLocaleLowerCase('ro') }}</label><input :id="`${id}-search`" ref="searchInput" v-model="search" type="search" :name="`${name}Search`" placeholder="Tastează pentru a filtra…" autocomplete="off" @keydown.enter.prevent /></div>
      <div class="multi-options" role="group" :aria-labelledby="`${id}-label`">
        <label v-for="option in options" :key="option.value" class="multi-option" :class="{ 'is-checked': modelValue.includes(option.value) }">
          <input type="checkbox" :name="name" :value="option.value" :checked="modelValue.includes(option.value)" :disabled="modelValue.length >= 50 && !modelValue.includes(option.value)" @change="toggle(option.value)" /><span>{{ option.label }}</span>
        </label>
        <p v-if="!options.length" class="multi-empty" role="status">Nicio opțiune găsită.</p>
      </div>
      <div class="multi-footer"><span aria-live="polite">{{ modelValue.length ? `${modelValue.length} selectate` : 'Fără restricții' }}</span><button type="button" :disabled="!modelValue.length" @click="emit('update:modelValue', [])">Șterge selecția</button></div>
    </div>
  </div>
</template>
<style scoped>
.multi-filter { min-inline-size:0; display:grid; gap:4px; align-content:start; }
.multi-filter .multi-label { font-size:13px; font-weight:500; line-height:1.4; }
.multi-filter .multi-trigger { display:flex; align-items:center; gap:8px; inline-size:100%; min-block-size:36px; padding:7px 10px; border:1px solid var(--aw-line,#ccd5ce); border-radius:7px; background:var(--aw-surface,#fff); color:var(--aw-ink,#202922); font-size:14px; font-weight:400; text-align:start; line-height:20px; }
.multi-filter .multi-trigger:hover,.multi-filter .multi-trigger[aria-expanded=true] { border-color:var(--aw-accent,#255b45); }
.multi-filter .multi-trigger.is-selected { background:var(--aw-accent-soft,#edf5ef); border-color:var(--aw-accent,#255b45); }
.multi-value { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1; }
.multi-count { padding:0 5px; border-radius:4px; background:var(--aw-accent,#255b45); color:white; font-size:12px; font-variant-numeric:tabular-nums; }
.multi-chevron { flex:none; } .multi-chevron.is-open { transform:rotate(180deg); }
.multi-filter .multi-panel { position:fixed; inset:auto; z-index:100; margin:0; inline-size:min(320px,calc(100vw - 24px)); box-sizing:border-box; padding:0; border:1px solid var(--aw-line,#ccd5ce); border-radius:10px; background:var(--aw-surface,#fff); color:var(--aw-ink,#202922); box-shadow:0 12px 32px #172b201f; overflow:auto; overscroll-behavior:contain; }
.multi-filter .multi-search { padding:12px; border-bottom:1px solid var(--aw-line,#dfe5de); }
.multi-filter .multi-search label { display:block; margin:0 0 6px; font-size:13px; font-weight:500; }
.multi-filter .multi-panel .multi-search input { box-sizing:border-box; width:100%; min-height:36px; padding:7px 10px; font-size:14px; border:1px solid var(--aw-line,#ccd5ce); border-radius:6px; }
.multi-options { padding:4px; max-block-size:240px; overflow:auto; overscroll-behavior:contain; }
.multi-filter .multi-panel .multi-option { display:flex; align-items:center; gap:10px; min-block-size:44px; box-sizing:border-box; padding:8px; margin:0; border-radius:5px; font-size:14px; line-height:1.4; cursor:pointer; }
.multi-option:hover { background:var(--aw-bg,#f3f5f1); } .multi-option.is-checked { background:var(--aw-accent-soft,#edf5ef); }
.multi-filter .multi-panel .multi-option input { inline-size:17px; block-size:17px; min-block-size:17px; flex:0 0 17px; padding:0; margin:0; accent-color:var(--aw-accent,#255b45); }
.multi-option span { overflow-wrap:anywhere; }
.multi-footer { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 12px; border-top:1px solid var(--aw-line,#dfe5de); font-size:13px; color:var(--aw-muted,#657068); }
.multi-filter .multi-panel .multi-footer button { min-height:32px; padding:4px 6px; border:0; background:transparent; color:var(--aw-accent,#255b45); font-size:13px; }
.multi-empty { padding:12px; font-size:14px; }
.multi-filter :is(button,input):focus-visible { outline:2px solid var(--aw-accent,#255b45); outline-offset:2px; }
.multi-filter :disabled { opacity:.5; cursor:not-allowed; }
@supports (position-area: block-end) {
 .multi-filter .multi-panel[popover] { inset:auto !important; position-area:block-end span-inline-end; position-try-fallbacks:flip-block,flip-inline,flip-block flip-inline; margin:6px 0; max-block-size:min(400px,calc(100dvh - 24px)) !important; }
}
@media (pointer:coarse) { .multi-filter .multi-trigger,.multi-filter .multi-panel .multi-footer button { min-block-size:44px; } }
@media (prefers-reduced-motion:no-preference) { .multi-chevron { transition:transform 150ms ease; } .multi-trigger { transition:border-color 150ms ease,background-color 150ms ease; } }
</style>
