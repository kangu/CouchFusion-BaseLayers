<script setup lang="ts">
import { freshCoursesData } from "../../utils/courses-fetch";
import { ref } from "vue";
import { useFetch, navigateTo, useRoute } from "#imports";
import type {
  Offering,
  Course,
  CoursesPage,
  CourseEnrollment,
  EnrollmentStatus,
} from "../../../utils/types";
import { coursesCopy, useCoursesMutation } from "../../utils/courses-ui";
import CoursesSurface from "./CoursesSurface.vue";
const props = defineProps<{ id?: string }>();
const form = ref<Partial<Offering>>({
  courseId: String(useRoute().query.courseId || ""),
  title: "",
  status: "draft",
  mode: "online",
  timezone: "Europe/Bucharest",
  capacity: 20,
  registrationClosesAt: "",
  sessions: [],
  productId: "",
  registrationMode: "request",
  enrollments: [],
});
const loadError = ref(false);
const { request, busy, errors, summary, notice, run } = useCoursesMutation();
if (props.id) {
  const { data, error } = await useFetch<{ offering: Offering }>(
    `/api/admin/courses/offerings/${encodeURIComponent(props.id)}`,
    { getCachedData: freshCoursesData },
  );
  if (data.value) form.value = coursesCopy(data.value.offering);
  loadError.value = Boolean(error.value);
}
const { data: courses, error: coursesError } = await useFetch<
  CoursesPage<Course>
>("/api/admin/courses/catalog", {
  query: { limit: 50 },
  getCachedData: freshCoursesData,
});
const freshEnrollment = () => ({
  userId: "",
  attendeeName: "",
  guardianConfirmed: false,
  status: "requested" as EnrollmentStatus,
  reference: "",
  reason: "",
});
const enrollment = ref(freshEnrollment());
const rosterEdits = ref<
  Record<string, { status: EnrollmentStatus; reason: string; guardianConfirmed: boolean }>
>({});
function syncRoster() {
  rosterEdits.value = Object.fromEntries(
    (form.value.enrollments || []).map((item) => [
      item.id,
      { status: item.status, reason: "", guardianConfirmed: item.guardianConfirmed },
    ]),
  );
}
syncRoster();
const statuses: Record<EnrollmentStatus, string> = {
  requested: "Solicitată",
  held: "Loc rezervat",
  active: "Activă",
  cancelled: "Anulată",
  revoked: "Acces retras",
};
async function moreCourses() {
  if (!courses.value?.nextCursor) return;
  const page = await run(() =>
    request<CoursesPage<Course>>("/api/admin/courses/catalog", {
      query: { cursor: courses.value!.nextCursor, limit: 50 },
    }),
  );
  if (page)
    courses.value = {
      items: [...courses.value.items, ...page.items],
      nextCursor: page.nextCursor,
    };
}
async function save() {
  const result = await run(() =>
    request<{ offering: Offering }>(
      `/api/admin/courses/offerings${props.id ? "/" + encodeURIComponent(props.id) : ""}`,
      { method: props.id ? "PUT" : "POST", body: form.value },
    ),
  );
  if (result) {
    form.value = coursesCopy(result.offering);
    syncRoster();
    notice.value = "Ediția a fost salvată.";
    if (!props.id)
      await navigateTo(
        `/admin/courses/offerings/${encodeURIComponent(result.offering.id)}`,
      );
  }
}
function addSession() {
  form.value.sessions?.push({
    id: crypto.randomUUID(),
    title: "",
    startsAt: "",
    endsAt: "",
    meetingUrl: "",
    location: "",
  });
}
async function saveEnrollment(id?: string) {
  const payload = id ? rosterEdits.value[id] : enrollment.value;
  const result = await run(() =>
    request<{ offering: Offering; enrollment: CourseEnrollment }>(
      `/api/admin/courses/offerings/${encodeURIComponent(props.id!)}/enrollments${id ? "/" + encodeURIComponent(id) : ""}`,
      {
        method: id ? "PUT" : "POST",
        body: { ...payload, _rev: form.value._rev },
      },
    ),
  );
  if (result) {
    form.value._rev = result.offering._rev;
    form.value.enrollments = result.offering.enrollments;
    syncRoster();
    enrollment.value = freshEnrollment();
    notice.value = "Înscrierea a fost salvată.";
  }
}
</script>
<template>
  <CoursesSurface admin :title="id ? 'Editează ediția' : 'Adaugă o ediție'"
    ><p v-if="loadError" role="alert">
      Ediția nu a putut fi încărcată. Reîncărcați pagina.
    </p>
    <template v-else
      ><div
        v-if="Object.keys(errors).length"
        ref="summary"
        role="alert"
        tabindex="-1"
      >
        <strong>Modificările nu au fost salvate</strong>
        <ul>
          <li v-for="(message, field) in errors" :key="field">
            {{ field }}: {{ message }}
          </li>
        </ul>
      </div>
      <p v-if="notice" role="status">{{ notice }}</p>
      <form
        action="/api/admin/courses/offerings"
        method="post"
        aria-label="Editor ediție"
        @submit.prevent="save"
      >
        <fieldset :disabled="busy">
          <legend>Ediție și disponibilitate</legend>
          <p v-if="coursesError" role="alert">
            Catalogul nu a putut fi încărcat.
          </p>
          <div class="grid">
            <label
              >Curs<select
                v-model="form.courseId"
                name="courseId"
                required
                :aria-invalid="Boolean(errors.courseId)"
              >
                <option value="">Alege cursul</option>
                <option
                  v-if="
                    form.courseId &&
                    !courses?.items.some((c) => c.id === form.courseId)
                  "
                  :value="form.courseId"
                >
                  {{ form.courseId }}
                </option>
                <option
                  v-for="course in courses?.items"
                  :key="course.id"
                  :value="course.id"
                >
                  {{ course.title }}
                </option>
              </select></label
            ><label
              >Titlul ediției<input
                v-model="form.title"
                name="title"
                required
                :aria-invalid="Boolean(errors.title)" /></label
            ><label
              >Stare<select v-model="form.status" name="status">
                <option value="draft">Ciornă</option>
                <option value="open">Înscrieri deschise</option>
                <option value="closed">Înscrieri închise</option>
                <option value="cancelled">Anulată</option>
              </select></label
            ><label
              >Format<select v-model="form.mode" name="mode">
                <option value="online">Online</option>
                <option value="in-person">În sală</option>
              </select></label
            ><label
              >Număr de locuri<input
                v-model.number="form.capacity"
                name="capacity"
                type="number"
                min="1"
                step="1"
                required
                :aria-invalid="Boolean(errors.capacity)" /></label
            ><label
              >Fus orar<input
                v-model="form.timezone"
                name="timezone"
                required
                placeholder="Europe/Bucharest"
                :aria-invalid="Boolean(errors.timezone)" /></label
            ><label
              >Termen înscrieri (ISO 8601, cu fus orar)<input
                v-model="form.registrationClosesAt"
                name="registrationClosesAt"
                placeholder="2027-01-20T18:00:00+02:00"
                :aria-invalid="Boolean(errors.registrationClosesAt)" /></label
            ><label
              >Mod de înscriere<select
                v-model="form.registrationMode"
                name="registrationMode"
              >
                <option value="request">
                  Solicitare cu confirmare administrativă
                </option>
                <option value="free">Gratuită (adulți: acces automat)</option>
              </select></label
            ><label
              >ID produs comercial (opțional)<input
                v-model="form.productId"
                name="productId"
                :aria-invalid="Boolean(errors.productId)"
            /></label>
          </div>
          <button
            v-if="courses?.nextCursor"
            type="button"
            :disabled="busy"
            @click="moreCourses"
          >
            Încarcă mai multe cursuri
          </button>
          <p class="muted">
            Un ID de produs nu procesează plăți. Activați înscrierile doar după
            verificarea dovezii externe; înscrierile copiilor necesită
            verificarea reprezentantului legal.
          </p>
        </fieldset>
        <fieldset :disabled="busy">
          <legend>Întâlniri</legend>
          <p class="muted">
            Introduceți date ISO 8601 cu fus orar (de exemplu
            2027-01-20T18:00:00+02:00). Linkurile întâlnirilor sunt private.
          </p>
          <p v-if="!form.sessions?.length">Nu există întâlniri.</p>
          <article
            v-for="(session, index) in form.sessions"
            :key="session.id"
            class="card"
          >
            <label
              >Titlul întâlnirii {{ index + 1
              }}<input
                v-model="session.title"
                :name="`sessions.${index}.title`"
                required
                :aria-invalid="Boolean(errors[`sessions.${index}.title`])"
            /></label>
            <div class="grid">
              <label
                >Început (ISO 8601)<input
                  v-model="session.startsAt"
                  :name="`sessions.${index}.startsAt`"
                  required
                  :aria-invalid="
                    Boolean(errors[`sessions.${index}.startsAt`])
                  " /></label
              ><label
                >Sfârșit (ISO 8601)<input
                  v-model="session.endsAt"
                  :name="`sessions.${index}.endsAt`"
                  required
                  :aria-invalid="Boolean(errors[`sessions.${index}.endsAt`])"
              /></label>
            </div>
            <label
              >Link privat de participare<input
                v-model="session.meetingUrl"
                :name="`sessions.${index}.meetingUrl`"
                type="url"
                :aria-invalid="
                  Boolean(errors[`sessions.${index}.meetingUrl`])
                " /></label
            ><label
              >Locație publică<input
                v-model="session.location"
                :name="`sessions.${index}.location`"
                :aria-invalid="
                  Boolean(errors[`sessions.${index}.location`])
                " /></label
            ><button type="button" @click="form.sessions?.splice(index, 1)">
              Elimină întâlnirea {{ index + 1 }}
            </button>
          </article>
          <button type="button" @click="addSession">Adaugă întâlnire</button>
        </fieldset>
        <button type="submit" :disabled="busy">
          {{ busy ? "Se salvează…" : "Salvează ediția" }}
        </button>
      </form>
      <section v-if="id">
        <h2>Participanți și înscrieri</h2>
        <p class="muted">
          Fiecare modificare folosește revizia curentă a ediției. Locurile
          rezervate și înscrierile active ocupă capacitatea.
        </p>
        <p v-if="!form.enrollments?.length">Nu există înscrieri.</p>
        <article v-for="item in form.enrollments" :key="item.id" class="card">
          <h3>{{ item.attendeeName }}</h3>
          <p>{{ item.userId }} · {{ statuses[item.status] }}</p>
          <p>
            Reprezentant legal confirmat:
            {{ item.guardianConfirmed ? "Da" : "Nu" }} · Sursă:
            {{ item.source }}
          </p>
          <p v-if="item.reference">Referință: {{ item.reference }}</p>
          <p v-if="item.reason">Motiv anterior: {{ item.reason }}</p>
          <form
            method="post"
            :action="`/api/admin/courses/offerings/${id}/enrollments/${item.id}`"
            :aria-label="`Modifică înscrierea lui ${item.attendeeName}`"
            @submit.prevent="saveEnrollment(item.id)"
          >
            <fieldset :disabled="busy">
              <legend>Modifică înscrierea</legend>
              <label
                >Stare<select
                  v-model="rosterEdits[item.id]!.status"
                  name="status"
                >
                  <option
                    v-for="(label, value) in statuses"
                    :key="value"
                    :value="value"
                  >
                    {{ label }}
                  </option>
                </select></label
              ><label
                >Motiv / dovadă verificată<input
                  v-model="rosterEdits[item.id]!.reason"
                  name="reason"
                  required
                  :aria-invalid="Boolean(errors.reason)" /></label
              ><label><input v-model="rosterEdits[item.id]!.guardianConfirmed" type="checkbox" name="guardianConfirmed" /> Reprezentant legal verificat</label><button type="submit" :disabled="busy">
                Salvează înscrierea
              </button>
            </fieldset>
          </form>
        </article>
        <form
          method="post"
          :action="`/api/admin/courses/offerings/${id}/enrollments`"
          aria-label="Adaugă participant"
          @submit.prevent="saveEnrollment()"
        >
          <fieldset :disabled="busy">
            <legend>Adaugă participant</legend>
            <div class="grid">
              <label
                >Utilizator (numele contului)<input
                  v-model="enrollment.userId"
                  name="userId"
                  required
                  :aria-invalid="Boolean(errors.userId)" /></label
              ><label
                >Numele participantului<input
                  v-model="enrollment.attendeeName"
                  name="attendeeName"
                  required
                  :aria-invalid="Boolean(errors.attendeeName)" /></label
              ><label
                >Stare<select v-model="enrollment.status" name="status">
                  <option
                    v-for="(label, value) in statuses"
                    :key="value"
                    :value="value"
                  >
                    {{ label }}
                  </option>
                </select></label
              ><label
                >Referință externă<input
                  v-model="enrollment.reference"
                  name="reference"
                  :aria-invalid="Boolean(errors.reference)"
              /></label>
            </div>
            <label class="check"
              ><input
                v-model="enrollment.guardianConfirmed"
                name="guardianConfirmed"
                type="checkbox"
                :aria-invalid="Boolean(errors.guardianConfirmed)"
              />Am verificat confirmarea reprezentantului legal (pentru
              copii).</label
            ><label
              >Motiv / dovadă verificată<textarea
                v-model="enrollment.reason"
                name="reason"
                required
                :aria-invalid="Boolean(errors.reason)"
              /></label
            ><button type="submit" :disabled="busy">
              Adaugă participantul
            </button>
          </fieldset>
        </form>
      </section>
    </template></CoursesSurface
  >
</template>
