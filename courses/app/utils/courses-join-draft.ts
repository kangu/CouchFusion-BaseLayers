export const COURSES_JOIN_DRAFT_KEY = 'courses:join-draft:v1';
export const COURSES_JOIN_DRAFT_TTL = 30 * 60 * 1000;
export interface CoursesJoinDraft {
  slug: string; offeringId: string; attendeeName: string; participation: 'self' | 'gift';
  attendeeEmail: string; giftMessage: string; guardianConfirmed: boolean; bookingId: string;
  guests: Array<{attendeeName:string;attendeeEmail:string;guardianConfirmed:boolean}>;
}
export function readCoursesJoinDraft(raw: string | null, slug: string, now = Date.now()): CoursesJoinDraft | null {
  try {
    const saved=JSON.parse(raw||'null'),d=saved?.draft;
    if(saved?.version!==1||!Number.isFinite(saved.expiresAt)||saved.expiresAt<=now||saved.expiresAt>now+COURSES_JOIN_DRAFT_TTL||!d||d.slug!==slug)return null;
    for(const [key,max] of Object.entries({slug:120,offeringId:120,attendeeName:200,attendeeEmail:254,giftMessage:1000,bookingId:120}))if(typeof d[key]!=='string'||d[key].length>max)return null;
    if(!['self','gift'].includes(d.participation)||typeof d.guardianConfirmed!=='boolean'||!Array.isArray(d.guests)||d.guests.length>4)return null;
    if(d.guests.some((g:any)=>!g||typeof g.attendeeName!=='string'||g.attendeeName.length>200||typeof g.attendeeEmail!=='string'||g.attendeeEmail.length>254||typeof g.guardianConfirmed!=='boolean'))return null;
    return {slug:d.slug,offeringId:d.offeringId,attendeeName:d.attendeeName,participation:d.participation,attendeeEmail:d.attendeeEmail,giftMessage:d.giftMessage,guardianConfirmed:d.guardianConfirmed,bookingId:d.bookingId,guests:d.guests.map((g:any)=>({attendeeName:g.attendeeName,attendeeEmail:g.attendeeEmail,guardianConfirmed:g.guardianConfirmed}))};
  } catch { return null; }
}
export function storeCoursesJoinDraft(storage: Pick<Storage,'setItem'>, draft: CoursesJoinDraft, now=Date.now()) {
  storage.setItem(COURSES_JOIN_DRAFT_KEY,JSON.stringify({version:1,expiresAt:now+COURSES_JOIN_DRAFT_TTL,draft}));
}
