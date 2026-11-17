<script setup lang="ts">
import { freshCoursesData } from "../../../../utils/courses-fetch";
import { ref } from "vue";
import { definePageMeta, useFetch } from "#imports";
import type { CoursesPage, Offering } from "../../../../../utils/types";
import CoursesSurface from "../../../../components/courses/CoursesSurface.vue";
definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin"],
});
const cursor = ref<string | undefined>();
const { data, pending, error, refresh } = await useFetch<CoursesPage<Offering>>(
  "/api/admin/courses/offerings",
  { query: { cursor }, getCachedData: freshCoursesData },
);
const labels = {
  draft: "Ciornă",
  open: "Înscrieri deschise",
  closed: "Înscrieri închise",
  cancelled: "Anulată",
};
</script>
<template>
  <CoursesSurface admin title="Ediții și înscrieri"
    ><p><a href="/admin/courses/offerings/new">Adaugă o ediție</a></p>
    <p v-if="pending" role="status">Se încarcă…</p>
    <div v-else-if="error" role="alert">
      Edițiile nu au putut fi încărcate.
      <button type="button" @click="refresh()">Reîncearcă</button>
    </div>
    <p v-else-if="!data?.items.length">Nu există ediții.</p>
    <div v-else class="table-scroll">
      <table>
        <caption>
          Ediții și capacitate
        </caption>
        <thead>
          <tr>
            <th scope="col">Ediție</th>
            <th scope="col">Stare</th>
            <th scope="col">Locuri ocupate</th>
            <th scope="col">Capacitate</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="offering in data.items" :key="offering.id">
            <td>
              <a
                :href="`/admin/courses/offerings/${encodeURIComponent(offering.id)}`"
                >{{ offering.title }}</a
              >
            </td>
            <td>{{ labels[offering.status] }}</td>
            <td>
              {{
                offering.enrollments.filter((item) =>
                  ["held", "active"].includes(item.status),
                ).length
              }}
            </td>
            <td>{{ offering.capacity }}</td>
          </tr>
        </tbody>
      </table>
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
    </div></CoursesSurface
  >
</template>
