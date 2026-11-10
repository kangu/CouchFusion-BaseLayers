<script setup lang="ts">
// Description editor with WordPress's two tabs: Visual (formatted) and Text (HTML).
import { onBeforeUnmount, ref, watch } from "vue";
import { EditorContent, useEditor } from "@tiptap/vue-3";
import StarterKit from "@tiptap/starter-kit";

const model = defineModel<string>({ default: "" });
defineProps<{ label: string; minHeight?: string }>();
const mode = ref<"visual" | "text">("visual");

const editor = useEditor({
  content: model.value,
  immediatelyRender: false,
  extensions: [StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: { openOnClick: false } })],
  onUpdate: ({ editor: instance }) => {
    model.value = instance.isEmpty ? "" : instance.getHTML();
  },
});

watch(model, (value) => {
  const instance = editor.value;
  if (!instance) return;
  const current = instance.isEmpty ? "" : instance.getHTML();
  if (value !== current) instance.commands.setContent(value || "", { emitUpdate: false });
});

onBeforeUnmount(() => editor.value?.destroy());

const setLink = () => {
  const instance = editor.value;
  if (!instance) return;
  const previous = instance.getAttributes("link").href as string | undefined;
  const url = window.prompt("Link URL", previous ?? "https://");
  if (url === null) return;
  if (!url.trim()) instance.chain().focus().unsetLink().run();
  else instance.chain().focus().extendMarkRange("link").setLink({ href: url.trim() }).run();
};

const tools = [
  { label: "B", title: "Bold", active: "bold", run: () => editor.value?.chain().focus().toggleBold().run() },
  { label: "I", title: "Italic", active: "italic", run: () => editor.value?.chain().focus().toggleItalic().run() },
  { label: "H2", title: "Heading 2", active: ["heading", { level: 2 }], run: () => editor.value?.chain().focus().toggleHeading({ level: 2 }).run() },
  { label: "H3", title: "Heading 3", active: ["heading", { level: 3 }], run: () => editor.value?.chain().focus().toggleHeading({ level: 3 }).run() },
  { label: "• List", title: "Bulleted list", active: "bulletList", run: () => editor.value?.chain().focus().toggleBulletList().run() },
  { label: "1. List", title: "Numbered list", active: "orderedList", run: () => editor.value?.chain().focus().toggleOrderedList().run() },
  { label: "❝", title: "Quote", active: "blockquote", run: () => editor.value?.chain().focus().toggleBlockquote().run() },
  { label: "Link", title: "Insert or edit link", active: "link", run: setLink },
] as const;

const isActive = (active: (typeof tools)[number]["active"]) =>
  Array.isArray(active) ? editor.value?.isActive(active[0], active[1]) : editor.value?.isActive(active);
</script>

<template>
  <div class="prt">
    <div class="prt__bar">
      <span class="pa-label">{{ label }}</span>
      <div class="prt__modes" role="tablist">
        <button type="button" role="tab" :aria-selected="mode === 'visual'" :class="{ 'is-on': mode === 'visual' }" @click="mode = 'visual'">Visual</button>
        <button type="button" role="tab" :aria-selected="mode === 'text'" :class="{ 'is-on': mode === 'text' }" @click="mode = 'text'">Text</button>
      </div>
    </div>
    <div class="prt__frame">
      <template v-if="mode === 'visual'">
        <div class="prt__tools">
          <button
            v-for="tool in tools"
            :key="tool.title"
            type="button"
            :title="tool.title"
            :class="{ 'is-on': isActive(tool.active) }"
            @click="tool.run()"
          >
            {{ tool.label }}
          </button>
        </div>
        <EditorContent :editor="editor" class="prt__content" :style="{ minHeight: minHeight ?? '12rem' }" />
      </template>
      <textarea v-else v-model="model" class="prt__html" :style="{ minHeight: minHeight ?? '12rem' }" spellcheck="false" :aria-label="`${label} (HTML)`" />
    </div>
  </div>
</template>

<style scoped>
.prt { display: grid; gap: 0.4rem; }
.prt__bar { display: flex; align-items: end; justify-content: space-between; gap: 1rem; }
.prt__modes { display: flex; }
.prt__modes button, .prt__tools button {
  padding: 0.25rem 0.6rem;
  border: 1px solid var(--pa-line-strong);
  background: var(--pa-sunken);
  color: inherit; font: inherit; font-size: 0.78rem;
  cursor: pointer;
}
.prt__modes button { border-bottom: 0; border-radius: 6px 6px 0 0; margin-left: -1px; }
.prt__modes button.is-on { background: var(--pa-surface); font-weight: 600; }
.prt__frame { border: 1px solid var(--pa-line-strong); border-radius: var(--pa-radius-sm); overflow: hidden; background: var(--pa-surface); }
.prt__tools { display: flex; flex-wrap: wrap; gap: 0.25rem; padding: 0.4rem; border-bottom: 1px solid var(--pa-line); background: var(--pa-sunken); }
.prt__tools button { border-radius: 5px; min-width: 2rem; }
.prt__tools button.is-on { border-color: var(--pa-accent); background: var(--pa-accent-soft); color: var(--pa-accent-text); }
.prt__content { padding: 0.25rem 0.9rem; cursor: text; }
.prt__content :deep(.ProseMirror) { min-height: inherit; outline: none; line-height: 1.6; }
.prt__content :deep(.ProseMirror > *) { margin: 0.6rem 0; }
.prt__content :deep(h2) { font-size: 1.25rem; font-weight: 650; }
.prt__content :deep(h3) { font-size: 1.1rem; font-weight: 650; }
.prt__content :deep(ul) { padding-left: 1.4rem; list-style: disc; }
.prt__content :deep(ol) { padding-left: 1.4rem; list-style: decimal; }
.prt__content :deep(blockquote) { padding-left: 0.9rem; border-left: 3px solid var(--pa-line-strong); color: var(--pa-muted); }
.prt__content :deep(a) { color: var(--pa-accent-text); text-decoration: underline; }
.prt__html { display: block; border: 0; border-radius: 0; font-family: var(--aw-font-mono, ui-monospace, monospace); font-size: 0.8125rem; }
</style>
