import { createError, defineEventHandler, getRouterParam } from "#database/http";
import { putDocument } from "#database/utils/couchdb";
import { requireAuthenticatedUser } from "#auth/server/utils/authenticated-user";
import { requireConferenceDocument } from "#events/server/utils/require-conference";
import {
  normalizeConferencePreferences,
  setConferencePreference,
} from "#events/server/utils/conference-preferences";

export default defineEventHandler(async (event) => {
  const conferenceId = getRouterParam(event, "id", { decode: true });

  if (!conferenceId) {
    throw createError({
      statusCode: 400,
      statusMessage: "Conference id is required",
    });
  }

  await requireConferenceDocument(conferenceId);

  const { userDoc } = await requireAuthenticatedUser(event);
  const currentPrefs = normalizeConferencePreferences(userDoc.conference_prefs);
  const nextPrefs = setConferencePreference(
    currentPrefs,
    "favorites",
    conferenceId,
    true,
  );

  userDoc.conference_prefs = nextPrefs;
  userDoc.updatedAt = new Date().toISOString();

  const updateResult = await putDocument("_users", userDoc);

  return {
    success: true,
    conferenceId,
    favorite: true,
    preferences: nextPrefs,
    rev: updateResult.rev,
  };
});
