import { z } from "zod";

export const splashMediaSchema = z.object({
  available: z.boolean(),
  video: z.string().max(200).nullable(),
  intro: z.string().max(200).nullable(),
  voice: z.string().max(200).nullable(),
});

export const splashDoneSchema = z.object({
  reason: z.enum(["completed", "media-error", "timeout"]),
});

export type SplashMedia = z.infer<typeof splashMediaSchema>;
export type SplashDoneInput = z.infer<typeof splashDoneSchema>;

export type SplashTrackerEvent = "video-ended" | "intro-ended" | "voice-ended" | "media-error";

/**
 * Pure completion state machine for the startup experience. The splash finishes only when the
 * video AND the full audio chain (intro, then exactly one numbered voice) have both completed:
 * a video that ends first holds its final frame while audio continues, and audio that ends
 * first keeps the splash visible until the video completes. Any media error finishes
 * immediately so a corrupt file can never trap the user on the splash screen.
 */
export function createSplashTracker(): {
  handle(event: SplashTrackerEvent): { done: boolean; reason: "completed" | "media-error" | null; playVoice: boolean };
} {
  let videoDone = false;
  let introDone = false;
  let voiceDone = false;
  let failed = false;
  let finished = false;
  return {
    handle(event) {
      if (finished) return { done: false, reason: null, playVoice: false };
      let playVoice = false;
      if (event === "media-error") failed = true;
      else if (event === "video-ended") videoDone = true;
      else if (event === "intro-ended") { introDone = true; playVoice = true; }
      else if (event === "voice-ended") voiceDone = introDone && true;
      const done = failed || (videoDone && introDone && voiceDone);
      if (done) finished = true;
      return { done, reason: done ? (failed ? "media-error" : "completed") : null, playVoice };
    },
  };
}
