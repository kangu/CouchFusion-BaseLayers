import type { ProductCategoryDocument } from "../types/products";

export interface ProductCategoryNode extends ProductCategoryDocument {
  children: ProductCategoryNode[];
}

const sortNodes = (nodes: ProductCategoryNode[]): ProductCategoryNode[] =>
  nodes
    .sort(
      (left, right) =>
        left.sortOrder - right.sortOrder ||
        left.name.localeCompare(right.name) ||
        left.id.localeCompare(right.id),
    )
    .map((node) => ({ ...node, children: sortNodes(node.children) }));

export const buildProductCategoryTree = (
  documents: ProductCategoryDocument[],
): ProductCategoryNode[] => {
  const nodes = new Map(
    documents.map((document) => [
      document.id,
      { ...structuredClone(document), children: [] } as ProductCategoryNode,
    ]),
  );
  const roots: ProductCategoryNode[] = [];

  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  return sortNodes(roots);
};

export const assertValidCategoryParent = (
  categoryId: string,
  parentId: string | null,
  documents: ProductCategoryDocument[],
): void => {
  if (!parentId) return;
  if (parentId === categoryId) {
    throw new Error("Category hierarchy cannot contain a cycle");
  }

  const byId = new Map(documents.map((document) => [document.id, document]));
  if (!byId.has(parentId)) {
    throw new Error(`Category parent not found: ${parentId}`);
  }

  const visited = new Set<string>();
  let current: string | null = parentId;
  while (current) {
    if (current === categoryId || visited.has(current)) {
      throw new Error("Category hierarchy cannot contain a cycle");
    }
    visited.add(current);
    current = byId.get(current)?.parentId ?? null;
  }
};
