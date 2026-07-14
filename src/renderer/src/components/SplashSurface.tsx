import { useEffect, useRef } from "react";
import { createSplashTracker } from "@shared/splash-contracts";

/**
 * The official startup experience: the splash video and the intro voice begin together, the
 * numbered voice follows only after the intro completes, and the window reports completion only
 * when both the video and the audio chain have finished. A video that ends first holds its
 * final frame; audio that ends first leaves the splash visible until the video completes.
 * Every failure reports a generic media error so startup can proceed — never file details.
 */
export function SplashSurface() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    const tracker = createSplashTracker();
    let disposed = false;
    let stage: "intro" | "voice" = "intro";
    const audio = new Audio();
    let voiceUrl = "";

    const report = (reason: "completed" | "media-error"): void => {
      if (disposed) return;
      disposed = true;
      audio.pause();
      void window.gideon.reportSplashDone(reason).catch(() => undefined);
    };
    const handle = (event: Parameters<typeof tracker.handle>[0]): void => {
      const result = tracker.handle(event);
      if (result.playVoice) {
        stage = "voice";
        audio.src = voiceUrl;
        audio.play().catch(() => handle("media-error"));
      }
      if (result.done && result.reason) report(result.reason);
    };

    void window.gideon.getSplashMedia().then((media) => {
      if (disposed) return;
      const video = videoRef.current;
      if (!media.available || !media.video || !media.intro || !media.voice || !video) { handle("media-error"); return; }
      voiceUrl = media.voice;
      video.src = media.video;
      video.onended = () => handle("video-ended");
      video.onerror = () => handle("media-error");
      audio.onended = () => handle(stage === "voice" ? "voice-ended" : "intro-ended");
      audio.onerror = () => handle("media-error");
      audio.src = media.intro;
      Promise.all([video.play(), audio.play()]).catch(() => handle("media-error"));
    }).catch(() => handle("media-error"));

    return () => { disposed = true; audio.pause(); };
  }, []);

  return <div className="splash-surface" role="presentation" aria-label="Gideon is starting">
    <video ref={videoRef} className="splash-surface__video" playsInline preload="auto" />
  </div>;
}
