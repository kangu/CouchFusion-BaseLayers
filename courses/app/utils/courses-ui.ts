import { nextTick, ref } from "vue";
import { useRequestFetch } from "#imports";

export function useCoursesMutation() {
  const request = useRequestFetch();
  const busy = ref(false);
  const errors = ref<Record<string, string>>({});
  const summary = ref<HTMLElement | null>(null);
  const notice = ref("");
  async function run<T>(action: () => Promise<T>): Promise<T | undefined> {
    if (busy.value) return;
    busy.value = true;
    errors.value = {};
    notice.value = "";
    try {
      return await action();
    } catch (error: any) {
      const data = error?.data?.data ?? error?.data ?? {};
      errors.value =
        data.errors &&
        typeof data.errors === "object" &&
        Object.keys(data.errors).length > 0
          ? data.errors
          : {
              form:
                error?.statusCode === 409 || error?.status === 409
                  ? "Datele au fost modificate. Reîncărcați pagina înainte de a încerca din nou."
                  : error?.statusCode === 401 || error?.status === 401
                    ? "Autentificați-vă pentru a continua."
                    : data.message ||
                      error?.data?.statusMessage ||
                      "Operațiunea nu a reușit. Încercați din nou.",
            };
      await nextTick();
      summary.value?.focus();
    } finally {
      busy.value = false;
    }
  }
  return { request, busy, errors, summary, notice, run };
}
export function coursesSafeLink(value: string): string | undefined {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
export function coursesDate(value: string, timezone = "Europe/Bucharest") {
  if (!value) return "Data urmează să fie anunțată";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat("ro-RO", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: timezone,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function coursesCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
