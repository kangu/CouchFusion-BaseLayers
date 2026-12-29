import { readBrowserSession } from "#database/utils/browser-session";
import { createError } from "#database/http";
import { getSession } from "#database/utils/couchdb";

export const assertAdminSession = async (event: any) => {
  const sessionToken = readBrowserSession(event);

  if (!sessionToken) {
    throw createError({
      statusCode: 404,
      statusMessage: "Not found",
    });
  }

  const session = await getSession({ authSessionCookie: sessionToken });

  if (!session?.userCtx?.roles?.includes("admin")) {
    throw createError({
      statusCode: 404,
      statusMessage: "Not found",
    });
  }

  return {
    session,
    sessionToken,
  };
};

export type AssertedAdminSession = Awaited<
  ReturnType<typeof assertAdminSession>
>;
