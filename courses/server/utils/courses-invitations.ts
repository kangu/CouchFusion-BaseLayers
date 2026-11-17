import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { CoursesError, coursesId } from '../../utils/courses';
import type { CourseEnrollment } from '../../utils/types';
export const COURSES_INVITATION_TTL = 7 * 24 * 60 * 60 * 1000;
export interface CoursesInvitation { nonce: string; expiresAt: string; claimedBy?: string; claimedAt?: string }
function key(secret: string) {
  if (secret.length < 32) throw new CoursesError(503, 'Course invitations are not configured.');
  return secret;
}
export function newCoursesInvitation(now: string): CoursesInvitation {
  return { nonce: randomBytes(24).toString('base64url'), expiresAt: new Date(Date.parse(now) + COURSES_INVITATION_TTL).toISOString() };
}
export function signCoursesInvitation(offeringId: string, enrollmentId: string, invitation: CoursesInvitation, secret: string) {
  const payload = Buffer.from(JSON.stringify({ offeringId, enrollmentId, nonce: invitation.nonce, expiresAt: invitation.expiresAt })).toString('base64url');
  const signature = createHmac('sha256', key(secret)).update('courses-invitation-v1:' + payload).digest('base64url');
  return `${payload}.${signature}`;
}
export function verifyCoursesInvitation(token: unknown, secret: string) {
  key(secret);
  const invalid = () => new CoursesError(410, 'Invitation is invalid or expired. Ask the organizer for a new invitation.');
  if (typeof token !== 'string' || token.length > 1500 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) throw invalid();
  const [payload, signature] = token.split('.');
  const expected = createHmac('sha256', secret).update('courses-invitation-v1:' + payload).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw invalid();
  try {
    const value = JSON.parse(Buffer.from(payload, 'base64url').toString());
    coursesId(value.offeringId); coursesId(value.enrollmentId);
    if (typeof value.nonce !== 'string' || typeof value.expiresAt !== 'string') throw invalid();
    return value as { offeringId: string; enrollmentId: string; nonce: string; expiresAt: string };
  } catch { throw invalid(); }
}
export function coursesCanInvite(e: CourseEnrollment) {
  return e.status === 'active' && (!e.userId || ['gift', 'guest'].includes(e.participation ?? '')) && !!e.attendeeEmail;
}
