import { onBeforeUnmount, onMounted } from "vue";

/** Callers load once when the site is ready. Resume immediately after a tab switch. */
export function useVisibleRefresh(refresh: () => void, intervalMs: number) {
  let timer: ReturnType<typeof setInterval> | undefined;

  const schedule = () => {
    clearInterval(timer);
    if (document.visibilityState === "visible") timer = setInterval(refresh, intervalMs);
  };
  const visibilityChanged = () => {
    schedule();
    if (document.visibilityState === "visible") refresh();
  };

  onMounted(() => {
    schedule();
    document.addEventListener("visibilitychange", visibilityChanged);
  });
  onBeforeUnmount(() => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", visibilityChanged);
  });
}
