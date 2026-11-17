/** Reuse SSR data only for initial hydration, never for a filter refresh during mounting. */
export const freshCoursesData = (
  key: string,
  nuxtApp: { isHydrating?: boolean; payload: { data: Record<string, any> } },
  context?: { cause?: string },
) => nuxtApp.isHydrating && (!context?.cause || context.cause === 'initial')
  ? nuxtApp.payload.data[key]
  : undefined;
