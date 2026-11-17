<script setup lang="ts">
import CoursesRichText from "./CoursesRichText.vue";
import { freshCoursesData } from "../../utils/courses-fetch";
import { ref } from "vue";
import { useFetch } from "#imports";
import type {
  CourseAccess,
  CoursesPage,
  MyEnrollment,
  CourseEnrollment,
} from "../../../utils/types";
import {
  coursesDate,
  coursesSafeLink,
  useCoursesMutation,
} from "../../utils/courses-ui";
import CoursesSurface from "./CoursesSurface.vue";
const { request, busy, errors, summary, notice, run } = useCoursesMutation();
const cursor = ref<string | undefined>();
const { data, pending, error, refresh } = await useFetch<
  CoursesPage<MyEnrollment>
>("/api/courses/v1/me", {
  server: false,
  query: { cursor },
  getCachedData: freshCoursesData,
});
const invitationLink=ref(''),invitationExpires=ref('');
async function invite(item:MyEnrollment,renew=false){
 const result=await run(()=>request<{token:string;expiresAt:string}>(`/api/courses/v1/offerings/${encodeURIComponent(item.offeringId)}/invitation`,{method:'POST',body:{enrollmentId:item.enrollment.id,renew}}));
 if(result){invitationLink.value=`${location.origin}/cont/invitatie#token=${encodeURIComponent(result.token)}`;invitationExpires.value=result.expiresAt;}
}
async function copyInvitation(){try{await navigator.clipboard.writeText(invitationLink.value);notice.value='Invitația a fost copiată.';}catch{notice.value='Selectează și copiază linkul din câmpul de mai jos.';}}
const access = ref<CourseAccess | null>(null);
const labels: Record<string, string> = {
  requested: "În așteptarea confirmării",
  held: "Loc rezervat",
  active: "Activă",
  cancelled: "Anulată",
  revoked: "Acces retras",
};
async function open(item: MyEnrollment) {
  access.value = null;
  const result = await run(() =>
    request<CourseAccess>(
      `/api/courses/v1/offerings/${encodeURIComponent(item.offeringId)}/access`,
      { query: { enrollmentId: item.enrollment.id } },
    ),
  );
  if (result) access.value = result;
}
async function progress(lessonId: string, completed: boolean) {
  if (!access.value) return;
  const current = access.value;
  const result = await run(() =>
    request<{ enrollment: CourseEnrollment }>(
      `/api/courses/v1/offerings/${encodeURIComponent(current.offering.id)}/progress`,
      {
        method: "PUT",
        query: { enrollmentId: current.enrollment.id },
        body: { lessonId, completed },
      },
    ),
  );
  if (result) current.enrollment = result.enrollment;
}
async function cancel(item: MyEnrollment) {
  const result = await run(() =>
    request(
      `/api/courses/v1/offerings/${encodeURIComponent(item.offeringId)}/cancel`,
      { method: "POST", query: { enrollmentId: item.enrollment.id }, body: {} },
    ),
  );
  if (result) {
    notice.value = "Solicitarea a fost anulată.";
    await refresh();
  }
}
</script>
<template>
  <CoursesSurface title="Cursurile mele"
    ><slot name="intro" />
    <p v-if="pending" role="status">Se încarcă înscrierile…</p>
    <div v-else-if="error" role="alert">
      Autentificați-vă pentru a vedea înscrierile.
      <button type="button" @click="refresh()">Reîncearcă</button>
    </div>
    <div
      v-if="Object.keys(errors).length"
      ref="summary"
      role="alert"
      tabindex="-1"
    >
      <p v-for="(message, field) in errors" :key="field">{{ message }}</p>
    </div>
    <p v-if="notice" role="status">{{ notice }}</p>
    <section v-if="invitationLink" aria-label="Invitația participantului" class="card">
      <label>Link personal de invitație<input :value="invitationLink" readonly @focus="($event.target as HTMLInputElement).select()" /></label>
      <p>Expiră: {{coursesDate(invitationExpires)}}. Trimite-l numai participantului indicat.</p>
      <button type="button" @click="copyInvitation">Copiază invitația</button>
      <button type="button" @click="invitationLink=''">Închide</button>
    </section>
    <template v-if="!pending && !error"
      ><p v-if="!data?.items.length">Nu aveți încă înscrieri la cursuri.</p>
      <div class="grid">
        <article
          v-for="item in data?.items"
          :key="item.enrollment.id"
          class="card"
        >
          <h2>{{ item.courseTitle }}</h2>
          <p>{{ item.offeringTitle }} · {{ item.enrollment.attendeeName }}</p>
          <p>{{ labels[item.enrollment.status] }}</p>
          <p v-if="item.enrollment.recipientUserId">Participantul are acces prin cont propriu.</p>
          <template v-if="item.canInvite"><button type="button" :disabled="busy" @click="invite(item)">Invită participantul</button><button type="button" :disabled="busy" @click="invite(item,true)">Reînnoiește invitația</button></template>
          <button
            v-if="item.enrollment.status === 'active'"
            type="button"
            :disabled="busy"
            @click="open(item)"
          >
            Deschide materialele</button
          ><button
            v-if="item.enrollment.status === 'requested'"
            type="button"
            :disabled="busy"
            @click="cancel(item)"
          >
            Anulează solicitarea
          </button>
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
    <section v-if="access" aria-label="Materiale private">
      <h2>{{ access.course.title }}</h2>
      <p>Materialele participantului: {{ access.enrollment.attendeeName }}</p>
      <h3>Întâlniri</h3>
      <p v-if="!access.sessions.length">Nu sunt întâlniri programate.</p>
      <article
        v-for="session in access.sessions"
        :key="session.id"
        class="card"
      >
        <h4>{{ session.title }}</h4>
        <p>
          {{ coursesDate(session.startsAt, access.offering.timezone) }} ({{
            access.offering.timezone
          }})
        </p>
        <p>{{ session.location }}</p>
        <a
          v-if="coursesSafeLink(session.meetingUrl)"
          :href="coursesSafeLink(session.meetingUrl)"
          target="_blank"
          rel="noopener noreferrer"
          >Participă la întâlnire (fereastră nouă)</a
        >
      </article>
      <h3>Lecții</h3>
      <p v-if="!access.lessons.length">
        Materialele vor fi publicate în curând.
      </p>
      <article v-for="lesson in access.lessons" :key="lesson.id" class="card">
        <h4>{{ lesson.title }}</h4>
        <CoursesRichText :value="lesson.content" />
        <button
          type="button"
          :disabled="busy"
          :aria-pressed="
            access.enrollment.completedLessonIds.includes(lesson.id)
          "
          @click="
            progress(
              lesson.id,
              !access.enrollment.completedLessonIds.includes(lesson.id),
            )
          "
        >
          {{
            access.enrollment.completedLessonIds.includes(lesson.id)
              ? "Finalizată · Marchează ca nefinalizată"
              : "Marchează ca finalizată"
          }}
        </button>
      </article>
    </section>
  </CoursesSurface>
</template>
