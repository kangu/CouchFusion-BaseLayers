import type { ProductFieldDefinitionDocument } from "../types/schema";

export interface ProductRendererOption {
  id: string;
  label: string;
  available: boolean;
}

const bundledLabels: Record<string, string> = {
  "core:text": "Text",
  "core:textarea": "Textarea",
  "core:number": "Number",
  "core:boolean": "Boolean",
  "core:select": "Select",
  "core:multiselect": "Multi-select",
  "core:money": "Money",
  "core:image": "Image",
  "core:sku": "SKU",
};

const labelFromId = (id: string): string => {
  const name = id.split(":").at(-1) ?? id;
  const words = name.replace(/[-_]+/g, " ").trim();
  return words ? `${words[0]!.toUpperCase()}${words.slice(1)}` : id;
};

export const productRendererOptions = (
  rendererIds: string[],
  currentId?: string,
): ProductRendererOption[] => {
  const options = Array.from(new Set(rendererIds)).map((id) => ({
    id,
    label: bundledLabels[id] ?? labelFromId(id),
    available: true,
  }));
  if (currentId && !rendererIds.includes(currentId)) {
    options.push({
      id: currentId,
      label: bundledLabels[currentId] ?? labelFromId(currentId),
      available: false,
    });
  }
  return options;
};

export const createProductFieldDraft = (
  sequence: number,
): ProductFieldDefinitionDocument => {
  const id = `field-${sequence}`;
  return {
    _id: `product_field_definition:${id}`,
    type: "product_field_definition",
    id,
    key: `field_${sequence}`,
    label: `Field ${sequence}`,
    description: "",
    helpText: "",
    rendererId: "core:text",
    valueType: "string",
    cardinality: "one",
    scope: "product",
    options: [],
    required: false,
    public: true,
    status: "active",
    createdAt: "",
    updatedAt: "",
  };
};
