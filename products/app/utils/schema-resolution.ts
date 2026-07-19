import type {
  ProductFieldDefinitionDocument,
  ProductFieldDefinitionSnapshot,
  ProductFormCategory,
  ProductFormFragmentDocument,
  ProductFormLayout,
  ProductTypeDocument,
} from "../types/schema";
import type { ProductCommerceMode } from "../types/products";

export interface ResolveProductSchemaInput {
  type: ProductTypeDocument;
  fragments: ProductFormFragmentDocument[];
  definitions: ProductFieldDefinitionDocument[];
  availableRendererIds: string[];
}

export interface ResolvedProductSchema {
  productTypeId: string;
  commerceMode: ProductCommerceMode;
  layout: ProductFormLayout;
  definitions: Record<string, ProductFieldDefinitionSnapshot>;
}

const snapshotDefinition = (
  definition: ProductFieldDefinitionDocument,
): ProductFieldDefinitionSnapshot => {
  const { _id: _documentId, _rev: _revision, ...snapshot } = definition;
  return {
    ...snapshot,
    options: snapshot.options.map((option) => ({ ...option })),
  };
};

const cloneCategory = (category: ProductFormCategory): ProductFormCategory => ({
  ...category,
  sections: category.sections.map((section) => ({
    ...section,
    placements: section.placements.map((placement) => ({ ...placement })),
  })),
});

export const resolveProductSchema = (
  input: ResolveProductSchemaInput,
): ResolvedProductSchema => {
  const fragmentsById = new Map(
    input.fragments.map((fragment) => [fragment.id, fragment]),
  );
  const definitionsById = new Map(
    input.definitions.map((definition) => [definition.id, definition]),
  );
  const availableRendererIds = new Set(input.availableRendererIds);
  const categories: ProductFormCategory[] = [];

  for (const fragmentId of input.type.fragmentIds) {
    const fragment = fragmentsById.get(fragmentId);
    if (!fragment) {
      throw new Error(`Fragment ${fragmentId} was not found`);
    }
    if (fragment.status !== "active") {
      throw new Error(`Fragment ${fragmentId} is not active`);
    }
    categories.push(...fragment.layout.categories.map(cloneCategory));
  }
  categories.push(...input.type.localLayout.categories.map(cloneCategory));

  const categoryIds = new Set<string>();
  const sectionIds = new Set<string>();
  const placementIds = new Set<string>();
  const placedFieldIds = new Set<string>();
  const referencedDefinitions = new Map<
    string,
    ProductFieldDefinitionSnapshot
  >();

  for (const category of categories) {
    if (!category.id.trim()) {
      throw new Error("Form category id is required");
    }
    if (categoryIds.has(category.id)) {
      throw new Error(`Form category ${category.id} is defined more than once`);
    }
    categoryIds.add(category.id);

    for (const section of category.sections) {
      if (!section.id.trim()) {
        throw new Error(`Section id is required in category ${category.id}`);
      }
      if (sectionIds.has(section.id)) {
        throw new Error(`Form section ${section.id} is defined more than once`);
      }
      sectionIds.add(section.id);

      for (const placement of section.placements) {
        if (!placement.id.trim()) {
          throw new Error(`Placement id is required in section ${section.id}`);
        }
        if (placedFieldIds.has(placement.fieldId)) {
          throw new Error(`Field ${placement.fieldId} is placed more than once`);
        }
        placedFieldIds.add(placement.fieldId);

        if (placementIds.has(placement.id)) {
          throw new Error(`Placement ${placement.id} is defined more than once`);
        }
        placementIds.add(placement.id);

        const definition = definitionsById.get(placement.fieldId);
        if (!definition) {
          throw new Error(`Field ${placement.fieldId} was not found`);
        }
        if (definition.status !== "active") {
          throw new Error(`Field ${placement.fieldId} is not active`);
        }
        if (
          definition.scope !== "both" &&
          definition.scope !== placement.scope
        ) {
          throw new Error(
            `Field ${placement.fieldId} cannot be placed on ${placement.scope}`,
          );
        }
        if (!availableRendererIds.has(definition.rendererId)) {
          throw new Error(
            `Renderer ${definition.rendererId} is not registered`,
          );
        }
        referencedDefinitions.set(
          definition.id,
          snapshotDefinition(definition),
        );
      }
    }
  }

  return {
    productTypeId: input.type.id,
    commerceMode: input.type.commerceMode,
    layout: { categories },
    definitions: Object.fromEntries(referencedDefinitions),
  };
};
