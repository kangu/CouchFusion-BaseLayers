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
