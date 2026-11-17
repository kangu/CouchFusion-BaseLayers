<script setup lang="ts">
import CoursesRichTextField from "../../../components/courses/CoursesRichTextField.vue";
import { freshCoursesData } from "../../../utils/courses-fetch";
import { nextTick, ref } from "vue";
import { definePageMeta, useFetch } from "#imports";
import type { Instructor, CoursesPage } from "../../../../utils/types";
import { coursesCopy, useCoursesMutation } from "../../../utils/courses-ui";
import CoursesSurface from "../../../components/courses/CoursesSurface.vue";
definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin"],
});
const cursor = ref<string | undefined>();
const { data, pending, error, refresh } = await useFetch<
  CoursesPage<Instructor>
>("/api/admin/courses/instructors", {
  query: { cursor },
  getCachedData: freshCoursesData,
});
const fresh = (): Partial<Instructor> => ({
  name: "",
  biography: "",
  image: "",
  status: "draft",
});
const form = ref(fresh());
const uploading = ref(false);
const uploadError = ref('');
const statusLabels = { draft: 'Ciornă', published: 'Publicat', archived: 'Arhivat' };
const dialog = ref<HTMLDialogElement>();
async function openEditor(instructor?: Instructor) {
  form.value = instructor ? coursesCopy(instructor) : fresh();
  errors.value = {};
  notice.value = '';
  uploadError.value = '';
  await nextTick();
  dialog.value?.showModal();
}
function closeEditor() { if (!busy.value && !uploading.value) dialog.value?.close(); }
const { request, busy, errors, summary, notice, run } = useCoursesMutation();
async function uploadIllustration(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  uploadError.value = '';
  if (!/\.(svg|png|jpe?g|webp)$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
    uploadError.value = 'Alege un SVG, PNG, JPEG sau WebP de maximum 5 MB.';
    input.value = ''; return;
  }
  uploading.value = true;
  try {
    const body = new FormData(); body.append('image', file); body.append('folder', 'paleologu/lectors');
    const result = await request<{success: boolean; data?: {url: string}; error?: string}>('/api/imagekit/upload', {method: 'POST', body});
    if (!result.success || !result.data?.url) throw new Error(result.error || 'Încărcarea nu a reușit.');
    form.value.image = result.data.url;
  } catch { uploadError.value = 'Ilustrația nu a putut fi încărcată. Verifică serviciul ImageKit sau folosește un URL.'; }
  finally { uploading.value = false; input.value = ''; }
}
async function save() {
  if (uploading.value) return;
  const result = await run(() =>
    request<{ instructor: Instructor }>(
      `/api/admin/courses/instructors${form.value.id ? "/" + encodeURIComponent(form.value.id) : ""}`,
      { method: form.value.id ? "PUT" : "POST", body: form.value },
    ),
  );
  if (result) {
    form.value = coursesCopy(result.instructor);
    notice.value = "Lectorul a fost salvat.";
    dialog.value?.close();
    await refresh();
  }
}
</script>
<template>
  <CoursesSurface admin title="Lectori"
    ><div class="instructors-toolbar"><button type="button" :disabled="busy || uploading" @click="openEditor()">+ Adaugă lector</button></div>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="pending" role="status">Se încarcă…</p>
    <div v-else-if="error" role="alert">
      Lista nu a putut fi încărcată.
      <button type="button" @click="refresh()">Reîncearcă</button>
    </div>
    <p v-else-if="!data?.items.length">Nu există lectori.</p>
    <div class="instructors-workspace"><div class="instructors-directory"><div class="grid">
      <article
        v-for="instructor in data?.items"
        :key="instructor.id"
        class="card"
      >
        <img v-if="instructor.image" :src="instructor.image" alt="" class="instructor-avatar" loading="lazy" /><h2><button type="button" class="instructor-card-action" :disabled="busy || uploading" :aria-label="`Editează ${instructor.name}`" @click="openEditor(instructor)">{{ instructor.name }}</button></h2>
        <span class="instructor-status" :data-status="instructor.status" :title="statusLabels[instructor.status]" role="img" :aria-label="statusLabels[instructor.status]"></span>
      </article>
    </div>
    <div class="actions">
      <button v-if="cursor" type="button" @click="cursor = undefined">
        Prima pagină</button
      ><button
        v-if="data?.nextCursor"
        type="button"
        @click="cursor = data.nextCursor"
      >
        Pagina următoare</button
      >
    </div>
    </div></div><dialog ref="dialog" class="instructor-dialog" aria-labelledby="instructor-dialog-title" @cancel="(busy || uploading) && $event.preventDefault()">
    <div class="instructor-dialog-header"><h2 id="instructor-dialog-title">{{ form.id ? "Editează lectorul" : "Lector nou" }}</h2><button type="button" aria-label="Închide editorul" :disabled="busy || uploading" @click="closeEditor">×</button></div>
    <form class="instructor-editor"
      action="/api/admin/courses/instructors"
      method="post"
      aria-label="Editor lector"
      @submit.prevent="save"
    >

      <div
        v-if="Object.keys(errors).length"
        ref="summary"
        role="alert"
        tabindex="-1"
      >
        <p v-for="(message, field) in errors" :key="field">
          {{ field }}: {{ message }}
        </p>
      </div>
      <fieldset :disabled="busy || uploading">
        <legend>Profil public</legend>
        <label
          >Nume<input
            v-model="form.name"
            name="name"
            autofocus
            required
            :aria-invalid="Boolean(errors.name)" /></label
        ><div class="instructor-illustration">
          <img v-if="form.image" :src="form.image" alt="Ilustrația lectorului" width="80" height="80" />
          <label>Ilustrație lector<input type="file" name="illustration" accept=".svg,image/svg+xml,.png,.jpg,.jpeg,.webp" @change="uploadIllustration" /><small>SVG, PNG, JPEG sau WebP · maximum 5 MB</small></label>
          <p v-if="uploading" role="status">Se încarcă ilustrația…</p><p v-if="uploadError" role="alert">{{ uploadError }}</p>
        </div><CoursesRichTextField v-model="form.biography" label="Biografie" :disabled="busy || uploading" :invalid="Boolean(errors.biography)" /><label
          >URL imagine<input
            v-model="form.image"
            name="image"
            type="url"
            :aria-invalid="Boolean(errors.image)" /></label
        ><label
          >Stare<select v-model="form.status" name="status">
            <option value="draft">Ciornă</option>
            <option value="published">Publicat</option>
            <option value="archived">Arhivat</option>
          </select></label
        >
      </fieldset>
      <div class="instructor-dialog-actions"><button type="button" :disabled="busy || uploading" @click="closeEditor">Anulează</button><button type="submit" :disabled="busy || uploading">
        {{ busy ? "Se salvează…" : "Salvează lectorul" }}
      </button>
      </div>
    </form></dialog></CoursesSurface
  >
</template>

<style scoped>
.instructors-toolbar { display: flex; justify-content: flex-end; margin-block-end: 20px; }
.instructor-dialog { position: fixed; inset: 0; margin: auto; inline-size: min(760px, calc(100vw - 32px)); max-block-size: calc(100dvh - 48px); box-sizing: border-box; padding: 24px; border: 1px solid var(--aw-line, #dfe5de); border-radius: 16px; background: var(--aw-surface, white); color: var(--aw-ink, #202922); box-shadow: 0 24px 80px #17251c40; }
.instructor-dialog:modal { overscroll-behavior: contain; }
.instructor-dialog::backdrop { background: #14231b70; overflow: hidden; overscroll-behavior: contain; }
.instructor-dialog-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-block-end: 20px; }
.instructor-dialog-header h2 { margin: 0; }
.instructor-dialog-actions { display: flex; justify-content: flex-end; gap: 12px; }

</style>

<style scoped>
.instructor-status { inline-size: 7px; block-size: 7px; border-radius: 50%; background: #9a9e98; display: inline-block; }
.instructor-status[data-status=published] { background: #40966c; box-shadow: 0 0 0 3px #40966c12; }
.instructor-status[data-status=draft] { background: #b68c44; }
.instructor-illustration { margin-block: 16px; }
.instructor-illustration img { object-fit: contain; margin-block-end: 12px; }
</style>

<style scoped>
.instructors-directory .card { position: relative; }
.instructors-directory .instructor-status { position: absolute; inset-block-start: 18px; inset-inline-end: 18px; pointer-events: none; }
.instructor-card-action::after { content: ''; position: absolute; inset: 0; border-radius: inherit; }
.instructors-directory .card:has(.instructor-card-action:focus-visible) { outline: 2px solid var(--aw-accent, #255b45); outline-offset: 3px; }
.instructors-directory .card:has(.instructor-card-action:not(:disabled):hover) { border-color: var(--aw-accent, #255b45); }
</style>
