import { bundledProductRendererIds } from "#products/app/utils/renderer-ids";

export const availableProductRendererIds = (
  configuredIds: string[],
): string[] => {
  const bundled = [...bundledProductRendererIds];
  const bundledSet = new Set<string>(bundled);
  const custom = Array.from(new Set(configuredIds))
    .filter((id) => id.trim() && !bundledSet.has(id))
    .sort();
  return [...bundled, ...custom];
};
