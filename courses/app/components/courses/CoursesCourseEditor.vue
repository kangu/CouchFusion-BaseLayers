<script setup lang="ts">
import CoursesRichTextField from "./CoursesRichTextField.vue";
import { freshCoursesData } from "../../utils/courses-fetch";
import { ref, computed } from "vue";
import { useFetch, navigateTo } from "#imports";
import type { Course, CoursesPage, Instructor } from "../../../utils/types";
import { coursesCopy, useCoursesMutation } from "../../utils/courses-ui";
import CoursesSurface from "./CoursesSurface.vue";
const props = defineProps<{ id?: string }>();
const form = ref<Partial<Course>>({
  title: "",
  slug: "",
  summary: "",
  description: "",
  image: "",
  category: "",
  audience: "adults",
  status: "draft",
  instructorIds: [],
  lessons: [],
  sourceUrl: "",
});
const { request, busy, errors, summary, notice, run } = useCoursesMutation();
const loadError = ref(false);
if (props.id) {
  const { data, error } = await useFetch<{ course: Course }>(
    `/api/admin/courses/catalog/${encodeURIComponent(props.id)}`,
    { getCachedData: freshCoursesData },
  );
  if (data.value) form.value = coursesCopy(data.value.course);
  loadError.value = Boolean(error.value);
}
const { data: instructors, error: instructorsError } = await useFetch<
  CoursesPage<Instructor>
>("/api/admin/courses/instructors", {
  query: { limit: 50 },
  getCachedData: freshCoursesData,
});
const instructorSearch = ref("");
const visibleInstructors = computed(() => (instructors.value?.items ?? []).filter(item => item.name.toLocaleLowerCase().includes(instructorSearch.value.toLocaleLowerCase().trim())));
async function moreInstructors() {
  if (!instructors.value?.nextCursor) return;
  const page = await run(() =>
    request<CoursesPage<Instructor>>("/api/admin/courses/instructors", {
      query: { cursor: instructors.value!.nextCursor, limit: 50 },
    }),
  );
  if (page)
    instructors.value = {
      items: [...instructors.value.items, ...page.items],
      nextCursor: page.nextCursor,
    };
}
async function save() {
  const result = await run(() =>
    request<{ course: Course }>(
      `/api/admin/courses/catalog${props.id ? "/" + encodeURIComponent(props.id) : ""}`,
      { method: props.id ? "PUT" : "POST", body: form.value },
    ),
  );
  if (result) {
    form.value = coursesCopy(result.course);
    notice.value = "Cursul a fost salvat.";
    if (!props.id)
      await navigateTo(
        `/admin/courses/${encodeURIComponent(result.course.id)}`,
      );
  }
}
function addLesson() {
  form.value.lessons?.push({
    id: crypto.randomUUID(),
    title: "",
    content: "",
    published: false,
  });
}
</script>
<template>
  <CoursesSurface admin :title="id ? 'Editează cursul' : 'Adaugă un curs'"
    ><p v-if="loadError" role="alert">
      Cursul nu a putut fi încărcat. Reîncărcați pagina.
    </p>
    <p v-if="id"><a :href="`/admin/courses/attendees/${encodeURIComponent(id)}`">Gestionează participanții</a></p>
    <form
      v-if="!loadError"
      class="course-editor"
      method="post"
      action="/api/admin/courses/catalog"
      aria-label="Editor curs"
      @submit.prevent="save"
    >
      <div
        v-if="Object.keys(errors).length"
        ref="summary"
        role="alert"
        tabindex="-1"
      >
        <strong>Cursul nu a fost salvat</strong>
        <ul>
          <li v-for="(message, field) in errors" :key="field">
            {{ field }}: {{ message }}
          </li>
        </ul>
      </div>
      <div class="course-savebar"><span class="muted">{{ form.status === 'published' ? 'Vizibil în catalogul public' : 'Cursul nu este vizibil în catalog' }}</span>
      <button type="submit" :disabled="busy">
        {{ busy ? "Se salvează…" : "Salvează cursul" }}
      </button>
      </div>
      <div class="course-editor-layout"><div class="course-editor-main">
      <fieldset :disabled="busy">
        <legend>Prezentare</legend>
        <label
          >Titlu<input
            v-model="form.title"
            name="title"
            required
            :aria-invalid="Boolean(errors.title)"
        /></label>
        <CoursesRichTextField v-model="form.summary" label="Rezumat" :disabled="busy" :invalid="Boolean(errors.summary)" /><CoursesRichTextField v-model="form.description" label="Descriere" :disabled="busy" :invalid="Boolean(errors.description)" />
      </fieldset>
      <fieldset :disabled="busy">
        <legend>Lecții și materiale private</legend>
        <p class="muted">
          Titlurile lecțiilor publicate apar în catalog. Conținutul este
          disponibil numai participanților cu înscriere activă.
        </p>
        <article
          v-for="(lesson, index) in form.lessons"
          :key="lesson.id"
          class="card"
        >
          <label
            >Titlul lecției {{ index + 1
            }}<input
              v-model="lesson.title"
              :name="`lessons.${index}.title`"
              required
              :aria-invalid="
                Boolean(errors[`lessons.${index}.title`])
              " /></label
          ><CoursesRichTextField v-model="lesson.content" label="Conținut privat" :disabled="busy" :invalid="Boolean(errors[`lessons.${index}.content`])" /><label class="check"
            ><input
              v-model="lesson.published"
              type="checkbox"
              :name="`lessons.${index}.published`"
            />Publicată</label
          ><button type="button" @click="form.lessons?.splice(index, 1)">
            Elimină lecția {{ index + 1 }}
          </button>
        </article>
        <button type="button" @click="addLesson">Adaugă o lecție</button>
      </fieldset>
      </div><aside class="course-editor-aside" aria-label="Setările cursului">
      <fieldset :disabled="busy"><legend>Publicare și organizare</legend>        <div class="grid">
          <label
            >Slug<input
              v-model="form.slug"
              name="slug"
              required
              :aria-invalid="Boolean(errors.slug)" /></label
          ><label
            >Categorie<input
              v-model="form.category"
              name="category"
              :aria-invalid="Boolean(errors.category)" /></label
          ><label
            >Public<select v-model="form.audience" name="audience">
              <option value="adults">Adulți</option>
              <option value="children">Copii</option>
            </select></label
          ><label
            >Stare<select v-model="form.status" name="status">
              <option value="draft">Ciornă</option>
              <option value="published">Publicat</option>
              <option value="archived">Arhivat</option>
            </select></label
          >
        </div>
</fieldset>
      <fieldset :disabled="busy"><legend>Imagine și sursă</legend><label
          >URL imagine<input
            v-model="form.image"
            name="image"
            type="url"
            :aria-invalid="Boolean(errors.image)" /></label
        ><label
          >URL sursă<input
            v-model="form.sourceUrl"
            name="sourceUrl"
            type="url"
            :aria-invalid="Boolean(errors.sourceUrl)"
        /></label></fieldset>
      <fieldset :disabled="busy">
        <legend>Lectori</legend>
        <p v-if="instructorsError" role="alert">
          Lista lectorilor nu a putut fi încărcată.
        </p>
        <p v-else-if="!instructors?.items.length">
          Adăugați mai întâi un lector în secțiunea Lectori.
        </p>
        <label>Caută lector<input v-model="instructorSearch" type="search" name="instructorSearch" /></label>
        <p class="muted">{{ form.instructorIds?.length ?? 0 }} selectați</p>
        <div class="instructor-options"><label
          v-for="instructor in visibleInstructors"
          :key="instructor.id"
          class="check"
          ><input
            v-model="form.instructorIds"
            type="checkbox"
            name="instructorIds"
            :value="instructor.id"
          />{{ instructor.name }}</label
        >
        </div><button
          v-if="instructors?.nextCursor"
          type="button"
          :disabled="busy"
          @click="moreInstructors"
        >
          Încarcă mai mulți lectori
        </button>
      </fieldset>
      </aside></div>
<p v-if="notice" role="status">{{ notice }}</p>
    </form></CoursesSurface
  >
</template>
