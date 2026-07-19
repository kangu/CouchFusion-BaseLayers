import type {
  ProductFieldPlacement,
  ProductFormFragmentDocument,
  ProductFormLayout,
} from "../types/schema";

export const cloneProductFormLayout = (
  layout: ProductFormLayout,
): ProductFormLayout => JSON.parse(JSON.stringify(layout)) as ProductFormLayout;

export const listPlacedProductFieldIds = (
  layout: ProductFormLayout,
): string[] =>
  layout.categories.flatMap((category) =>
    category.sections.flatMap((section) =>
      section.placements.map((placement) => placement.fieldId),
    ),
  );

export const moveProductFieldPlacement = (
  layout: ProductFormLayout,
  placementId: string,
  targetSectionId: string,
): ProductFormLayout => {
  const draft = cloneProductFormLayout(layout);
  let placement: ProductFieldPlacement | undefined;
  let targetFound = false;

  for (const category of draft.categories) {
    for (const section of category.sections) {
      if (section.id === targetSectionId) targetFound = true;
      const index = section.placements.findIndex((item) => item.id === placementId);
      if (index >= 0) {
        placement = section.placements.splice(index, 1)[0];
      }
    }
  }

  if (!placement) throw new Error(`PLACEMENT_NOT_FOUND: ${placementId}`);
  if (!targetFound) throw new Error(`SECTION_NOT_FOUND: ${targetSectionId}`);

  for (const category of draft.categories) {
    const target = category.sections.find((section) => section.id === targetSectionId);
    if (target) {
      target.placements.push(placement);
      break;
    }
  }
  return draft;
};

export const insertProductFormFragment = (
  layout: ProductFormLayout,
  fragment: ProductFormFragmentDocument,
): ProductFormLayout => {
  const draft = cloneProductFormLayout(layout);
  const categoryIds = new Set(draft.categories.map((category) => category.id));
  const sectionIds = new Set(
    draft.categories.flatMap((category) =>
      category.sections.map((section) => section.id),
    ),
  );
  const fieldIds = new Set(listPlacedProductFieldIds(draft));

  for (const category of fragment.layout.categories) {
    if (categoryIds.has(category.id)) {
      throw new Error(`CATEGORY_ID_CONFLICT: ${category.id}`);
    }
    for (const section of category.sections) {
      if (sectionIds.has(section.id)) {
        throw new Error(`SECTION_ID_CONFLICT: ${section.id}`);
      }
      for (const placement of section.placements) {
        if (fieldIds.has(placement.fieldId)) {
          throw new Error(`FIELD_ALREADY_PLACED: ${placement.fieldId}`);
        }
      }
    }
  }

  draft.categories.push(
    ...cloneProductFormLayout(fragment.layout).categories,
  );
  return draft;
};
