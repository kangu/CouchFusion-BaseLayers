import { createError, getCookie } from "h3";
import { getSession } from "#database/utils/couchdb";

export type ProductsCapability =
  | "products:catalog:view"
  | "products:catalog:edit"
  | "products:inventory:edit"
  | "products:schema:edit"
  | "products:schema:publish"
  | "products:categories:manage"
  | "products:migrations:admin";

export type ProductsRoleMap = Record<ProductsCapability, string[]>;

export const defaultProductsRoleMap: ProductsRoleMap = {
  "products:catalog:view": ["admin"],
  "products:catalog:edit": ["admin"],
  "products:inventory:edit": ["admin"],
  "products:schema:edit": ["admin"],
  "products:schema:publish": ["admin"],
  "products:categories:manage": ["admin"],
  "products:migrations:admin": ["admin"],
};

const notFound = () =>
  createError({ statusCode: 404, statusMessage: "Not found" });

export const resolveProductsRoleMap = (
  configured?: Partial<ProductsRoleMap>,
): ProductsRoleMap => ({
  ...defaultProductsRoleMap,
  ...configured,
});

export const assertProductsCapabilityForRoles = (
  roles: string[],
  capability: ProductsCapability,
  roleMap: ProductsRoleMap = defaultProductsRoleMap,
): void => {
  const allowedRoles = roleMap[capability];
  if (!allowedRoles.some((role) => roles.includes(role))) {
    throw notFound();
  }
};

export const assertProductsCapability = async (
  event: Parameters<typeof getCookie>[0],
  capability: ProductsCapability,
) => {
  const sessionToken = getCookie(event, "AuthSession");
  if (!sessionToken) {
    throw notFound();
  }

  const session = await getSession({ authSessionCookie: sessionToken });
  if (!session) throw notFound();
  const roles = Array.isArray(session.userCtx?.roles)
    ? session.userCtx.roles
    : [];
  const runtimeConfig = useRuntimeConfig();
  const configuredRoleMap = runtimeConfig.products?.roleMap as
    | Partial<ProductsRoleMap>
    | undefined;

  assertProductsCapabilityForRoles(
    roles,
    capability,
    resolveProductsRoleMap(configuredRoleMap),
  );

  return session;
};
