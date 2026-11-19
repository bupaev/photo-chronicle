/**
 * The sound choice of a visitor for the session, and what it means for the next video. Autoplay is
 * always muted (browsers allow nothing else without a gesture); a visitor who then turns the sound
 * on has said they want it, so the next muted autoplay is unmuted on their first gesture.
 */

/** What the visitor chose last: the sound on, off, or nothing yet. */
export type SoundChoice = "unmuted" | "muted" | undefined;

/** The `sessionStorage` key of the choice. */
export const SOUND_KEY = "pc:video-sound";

export function parseSoundChoice(raw: unknown): SoundChoice {
  return raw === "unmuted" || raw === "muted" ? raw : undefined;
}

/** Whether playback starts muted: always on autoplay, otherwise only if the visitor muted before. */
export function startsMuted(autoplay: boolean, choice: SoundChoice): boolean {
  return autoplay || choice === "muted";
}

/** Whether the next user gesture turns the sound on: a muted autoplay after an unmute choice. */
export function unmutesOnGesture(autoplay: boolean, choice: SoundChoice): boolean {
  return autoplay && choice === "unmuted";
}
