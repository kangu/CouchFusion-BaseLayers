// Small helpers for the products admin pages (imported explicitly).
import type { ProductErrors } from "#products/utils/product";

/** Message and field errors from a failed $fetch to the products API. */
export const readProductsApiError = (error: unknown): { message: string; errors: ProductErrors } => {
  const body = (error as { data?: { statusMessage?: string; message?: string; data?: { errors?: ProductErrors } } })?.data;
  return {
    message: body?.statusMessage || body?.message || (error as Error)?.message || "Something went wrong.",
    errors: body?.data?.errors ?? {},
  };
};

/** Uploads one image through the imagekit layer and returns its URL. */
export const uploadProductImage = async (file: File, folder: string): Promise<string> => {
  const form = new FormData();
  form.append("image", file);
  if (folder) form.append("folder", folder);
  let response: { success: boolean; data?: { url: string }; error?: string };
  try {
    response = await $fetch("/api/imagekit/upload", { method: "POST", body: form });
  } catch (error) {
    const status = (error as { statusCode?: number })?.statusCode;
    if (status === 404) throw new Error("Uploading needs the imagekit layer. Paste an image URL instead.");
    throw new Error(readProductsApiError(error).message);
  }
  if (!response.success || !response.data?.url) throw new Error(response.error || "The upload failed.");
  return response.data.url;
};

/** Fixed locale and time zone, so server and browser render the same date. */
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
export const formatProductDate = (value?: string | null) => {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isNaN(time) ? "—" : dateFormat.format(time);
};

/**
 * useFetch `getCachedData` for admin pages: reuse the server-rendered data on first load only,
 * and fetch again on every navigation, so stock and revisions are never stale (an order may
 * have changed a product since the page was last opened).
 */
export const freshProductsData = (key: string, nuxtApp: { isHydrating?: boolean; payload: { data: Record<string, unknown> } }) =>
  nuxtApp.isHydrating ? nuxtApp.payload.data[key] : undefined;

/** Icon (Iconify name) for each order status, used on badges and on the buttons that move to it. */
export const ORDER_STATUS_ICONS: Record<string, string> = {
  pending: "mdi:clock-outline",
  processing: "mdi:progress-check",
  "on-hold": "mdi:pause-circle-outline",
  completed: "mdi:check-circle-outline",
  cancelled: "mdi:close-circle-outline",
  refunded: "mdi:cash-refund",
};

/** Icon for the button that moves an order to `to` (paying differs from resuming). */
export const transitionIcon = (from: string, to: string) =>
  to === "processing" && from === "pending"
    ? "mdi:cash-check"
    : to === "processing" && from === "on-hold"
      ? "mdi:play-circle-outline"
      : to === "pending" || (to === "processing" && from === "completed")
        ? "mdi:restore"
        : ORDER_STATUS_ICONS[to] ?? "mdi:circle-outline";
