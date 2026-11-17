<script setup lang="ts">
import CoursesRichText from "./CoursesRichText.vue";
import { freshCoursesData } from "../../utils/courses-fetch";
import { computed, ref } from "vue";
import { useFetch } from "#imports";
import type { CoursesPage, PublicCourse } from "../../../utils/types";
import CoursesSurface from "./CoursesSurface.vue";
const props = withDefaults(
  defineProps<{ courseBasePath?: string; title?: string }>(),
  { courseBasePath: "/curs", title: "Cursuri pentru minți curioase" },
);
const emit = defineEmits<{ open: [course: PublicCourse] }>();
const search = ref("");
const category = ref("");
const filters = ref({ search: "", category: "" });
const cursor = ref<string | undefined>();
const query = computed(() => ({
  ...filters.value,
  cursor: cursor.value,
  limit: 12,
}));
const { data, pending, error, refresh } = await useFetch<
  CoursesPage<PublicCourse>
>("/api/courses/v1/catalog", { query, getCachedData: freshCoursesData });
function filter() {
  cursor.value = undefined;
  filters.value = { search: search.value, category: category.value };
}
</script>
<template>
  <CoursesSurface :title="title">
    <slot name="intro"
      ><p class="muted">
        Idei care merită explorate, alături de oameni care pun întrebări.
      </p></slot
    >
    <div role="search">
      <form
        action="/api/courses/v1/catalog"
        method="get"
        aria-label="Caută cursuri"
        @submit.prevent="filter"
      >
        <div class="grid">
          <label
            >Caută după titlu<input
              v-model="search"
              name="search"
              type="search"
              placeholder="Ce vrei să explorezi?" /></label
          ><label
            >Categorie<input
              v-model="category"
              name="category"
              placeholder="Toate categoriile"
          /></label>
        </div>
        <button type="submit">Caută cursuri</button>
      </form>
    </div>
    <p v-if="pending" role="status">Se încarcă cursurile…</p>
    <div v-else-if="error" role="alert">
      Catalogul nu a putut fi încărcat.
      <button type="button" @click="refresh()">Reîncearcă</button>
    </div>
    <template v-else
      ><p v-if="!data?.items.length">
        Nu am găsit cursuri pentru această căutare.
      </p>
      <div v-else class="grid catalog">
        <article v-for="course in data.items" :key="course.id" class="card">
          <slot name="course" :course="course"
            ><img
              v-if="course.image"
              :src="course.image"
              alt=""
              loading="lazy"
            />
            <p class="muted">
              {{ course.category }} ·
              {{
                course.audience === "children"
                  ? "Pentru copii"
                  : "Pentru adulți"
              }}
            </p>
            <h2>
              <a
                :href="`${props.courseBasePath.replace(/\/$/, '')}/${encodeURIComponent(course.slug)}`"
                @click="emit('open', course)"
                >{{ course.title }}</a
              >
            </h2>
            <CoursesRichText :value="course.summary" />
            <p v-if="course.instructors.length" class="muted">
              Cu {{ course.instructors.map((i) => i.name).join(", ") }}
            </p></slot
          >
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
          Pagina următoare
        </button>
      </div></template
    >
  </CoursesSurface>
</template>
<style scoped>
.catalog {
  margin-top: 2rem;
}
h2 {
  font-size: 1.4rem;
  font-weight: 500;
  line-height: 1.3;
}
</style>
