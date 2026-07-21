import { createError, getCookie } from "h3";
import { getSession } from "#database/utils/couchdb";

export type ProductsCapability =
  | "products:catalog:view"
  | "products:catalog:edit"
  | "products:inventory:edit"
  | "products:forms:manage"
  | "products:types:manage"
  | "products:categories:manage"
  | "products:migrations:admin";

export type ProductsRoleMap = Record<ProductsCapability, string[]>;
export type ConfigurableProductsRoleMap = Omit<ProductsRoleMap, "products:forms:manage">;

export const defaultProductsRoleMap: ProductsRoleMap = {
  "products:catalog:view": ["admin"],
  "products:catalog:edit": ["admin"],
  "products:inventory:edit": ["admin"],
  "products:forms:manage": ["admin", "product-forms-manager"],
  "products:types:manage": ["admin"],
  "products:categories:manage": ["admin"],
  "products:migrations:admin": ["admin"],
};

const notFound = () =>
  createError({ statusCode: 404, statusMessage: "Not found" });

export const resolveProductsRoleMap = (
  configured?: Partial<ConfigurableProductsRoleMap>,
): ProductsRoleMap => ({
  ...defaultProductsRoleMap,
  ...configured,
  "products:forms:manage": [...defaultProductsRoleMap["products:forms:manage"]],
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

export const assertProductsAnyCapabilityForRoles = (
  roles: string[],
  capabilities: ProductsCapability[],
  roleMap: ProductsRoleMap = defaultProductsRoleMap,
): void => {
  if (!capabilities.some((capability) =>
    roleMap[capability].some((role) => roles.includes(role))
  )) {
    throw notFound();
  }
};

const getProductsSessionAccess = async (
  event: Parameters<typeof getCookie>[0],
) => {
  const sessionToken = getCookie(event, "AuthSession");
  if (!sessionToken) throw notFound();
  const session = await getSession({ authSessionCookie: sessionToken });
  if (!session) throw notFound();
  const roles = Array.isArray(session.userCtx?.roles)
    ? session.userCtx.roles
    : [];
  const runtimeConfig = useRuntimeConfig();
  const configuredRoleMap = runtimeConfig.products?.roleMap as
    | Partial<ConfigurableProductsRoleMap>
    | undefined;
  return {
    session,
    roles,
    roleMap: resolveProductsRoleMap(configuredRoleMap),
  };
};

export const assertProductsCapability = async (
  event: Parameters<typeof getCookie>[0],
  capability: ProductsCapability,
) => {
  const { session, roles, roleMap } = await getProductsSessionAccess(event);

  assertProductsCapabilityForRoles(
    roles,
    capability,
    roleMap,
  );

  return session;
};

export const assertProductsAnyCapability = async (
  event: Parameters<typeof getCookie>[0],
  capabilities: ProductsCapability[],
) => {
  const { session, roles, roleMap } = await getProductsSessionAccess(event);
  assertProductsAnyCapabilityForRoles(roles, capabilities, roleMap);
  return session;
};
