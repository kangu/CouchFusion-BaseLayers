export type PublicationStatus = 'draft' | 'published' | 'archived';
export type OfferingStatus = 'draft' | 'open' | 'closed' | 'cancelled';
export type DeliveryMode = 'online' | 'in-person';
export type EnrollmentStatus = 'requested' | 'held' | 'active' | 'cancelled' | 'revoked';
export interface CoursesRecord { _id: string; _rev?: string; id: string; type: string; createdAt: string; updatedAt: string }
export interface Instructor extends CoursesRecord { type: 'courses_instructor'; name: string; biography: string; image: string; status: PublicationStatus }
export interface CourseLesson { id: string; title: string; content: string; published: boolean }
export interface Course extends CoursesRecord {
  type: 'courses_course'; slug: string; title: string; summary: string; description: string;
  image: string; category: string; audience: 'adults' | 'children'; status: PublicationStatus;
  instructorIds: string[]; lessons: CourseLesson[]; sourceUrl: string;
}
export interface CourseSession { id: string; title: string; startsAt: string; endsAt: string; meetingUrl: string; location: string }
export interface CourseBooking {
 id:string; organizer:{userId:string;name:string;email:string}; origin:'request'|'manual'|'payment';
 payment:{state:'unpaid'|'pending'|'paid'|'review';reference:string;version:number};
 createdAt:string;updatedAt:string;
}
export interface CourseEnrollment {
  id: string; userId: string; attendeeName: string; guardianConfirmed: boolean;
  /** Server-only invitation state; never expose nonce through enrollment projections. */
  invitation?: { nonce: string; expiresAt: string; claimedBy?: string; claimedAt?: string };
  recipientUserId?: string;
  emailVersion?: number; emailDeliveredVersion?: number;
  participation?: 'self' | 'gift' | 'guest'; attendeeEmail?: string; giftMessage?: string; bookingId?: string;
  status: EnrollmentStatus; source: 'request' | 'manual' | 'payment'; reference: string;
  reason: string; createdAt: string; updatedAt: string; updatedBy: string; completedLessonIds: string[];
}
export interface Offering extends CoursesRecord {
  testFixture?: string;
  type: 'courses_offering'; courseId: string; title: string; status: OfferingStatus; mode: DeliveryMode;
  timezone: string; capacity: number; registrationClosesAt: string; sessions: CourseSession[];
  /** Optional commerce binding, never an amount supplied by a shopper. */
  bookings?: CourseBooking[];
  productId: string; registrationMode: 'request' | 'free'; enrollments: CourseEnrollment[];
  /** Monotonic version per trusted fulfillment operation; prevents stale grants after revocation. */
  fulfillmentVersions: Record<string, number>;
}
export interface PublicInstructor { id: string; name: string; biography: string; image: string }
export interface PublicOffering {
  id: string; courseId: string; title: string; status: OfferingStatus; mode: DeliveryMode; timezone: string;
  capacity: number; availableSeats: number; registrationClosesAt: string; registrationMode: 'request' | 'free';
  productId: string; sessions: Array<Omit<CourseSession, 'meetingUrl'>>;
}
export interface PublicCourse {
  id: string; slug: string; title: string; summary: string; description: string; image: string;
  category: string; audience: 'adults' | 'children'; instructors: PublicInstructor[];
  lessons: Array<Pick<CourseLesson, 'id' | 'title'>>;
}
export interface CoursesPage<T> { items: T[]; nextCursor: string | null }
export interface MyEnrollment {
  offeringId: string; offeringTitle: string; courseId: string; courseTitle: string; courseSlug: string;
  enrollment: CourseEnrollment; canInvite?: boolean;
}
export interface CourseAccess {
  course: PublicCourse; offering: PublicOffering; enrollment: CourseEnrollment;
  lessons: CourseLesson[]; sessions: CourseSession[];
}
export type CoursesErrors = Record<string, string>;
