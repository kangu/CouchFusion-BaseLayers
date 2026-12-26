export { useAppConfig, useRuntimeConfig } from "../../../_tests/stubs/imports";

// Tests replace these Nuxt runtime functions through vi.mock('#imports').
export const useFetch = () => {
  throw new Error("Mock useFetch in component tests");
};
export const useRequestFetch = () => {
  throw new Error("Mock useRequestFetch in component tests");
};
export const navigateTo = () => {
  throw new Error("Mock navigateTo in component tests");
};
