export interface ProductsNuxtPage {
  path?: string;
  file?: string;
  meta?: Record<string, unknown>;
  children?: ProductsNuxtPage[];
}

const isProductsAdminPage = (page: ProductsNuxtPage): boolean =>
  Boolean(
    page.path?.match(/^\/admin\/products(?:\/|$)/) ||
      page.file?.includes("/pages/admin/products/"),
  );

export const applyProductsAdminLayout = (
  pages: ProductsNuxtPage[],
  layout: string = "admin-workspace",
): void => {
  for (const page of pages) {
    if (isProductsAdminPage(page)) {
      page.meta = { ...page.meta, layout };
    }
    if (page.children) {
      applyProductsAdminLayout(page.children, layout);
    }
  }
};
