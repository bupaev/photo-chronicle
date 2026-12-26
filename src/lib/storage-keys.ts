/**
 * What the browser keeps besides the view preferences (their keys are in `preferences-config.ts`).
 * A module of its own, so that code that only clears an entry does not load the code that reads it.
 */

/** `localStorage`: the last searches chosen in the palette; cleared when the visitor signs out. */
export const RECENTS_KEY = "pc:search-recents";
/** `sessionStorage`: the trail of pages behind a photo's Back; cleared when the visitor signs out. */
export const TRAIL_KEY = "pc:photo-trail";
/**
 * `sessionStorage`: the album, story, tag or search being stepped through, for the next photo page;
 * cleared when the visitor signs out.
 */
export const CONTEXT_KEY = "pc:photo-context";
/** `sessionStorage`: whether the visitor turned the sound of a video on or off. */
export const SOUND_KEY = "pc:video-sound";
