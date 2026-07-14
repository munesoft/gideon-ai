import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSplashTracker } from "../src/shared/splash-contracts";
import {
  discoverStartupMedia, selectNextVoice, voiceNames, VoiceRotationStore, type VoiceName, type VoiceRotationState,
} from "../src/main/splash/startup-media";

let root = "";
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "gideon-splash-")); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

const seededRandom = (seed: number): (() => number) => {
  let value = seed;
  return () => { value = (value * 1_103_515_245 + 12_345) % 2_147_483_648; return value / 2_147_483_648; };
};

function mediaDirs(): { introDir: string; voicesDir: string } {
  const introDir = join(root, "intro"), voicesDir = join(root, "voices");
  mkdirSync(introDir); mkdirSync(voicesDir);
  writeFileSync(join(introDir, "Official Startup.mp4"), "video-bytes");
  writeFileSync(join(voicesDir, "intro.mp3"), "audio");
  for (const name of voiceNames) writeFileSync(join(voicesDir, `${name}.mp3`), "audio");
  return { introDir, voicesDir };
}

describe("startup media discovery", () => {
  it("finds the single startup video without hardcoding a name and validates every voice", () => {
    const { introDir, voicesDir } = mediaDirs();
    const { media, reason } = discoverStartupMedia(introDir, voicesDir);
    expect(reason).toBeNull();
    expect(media?.videoPath).toContain("Official Startup.mp4");
    expect(Object.keys(media?.voicePaths ?? {})).toEqual([...voiceNames]);
  });
  it("accepts alternate supported extensions", () => {
    const { introDir, voicesDir } = mediaDirs();
    rmSync(join(voicesDir, "3.mp3"));
    writeFileSync(join(voicesDir, "3.wav"), "audio");
    expect(discoverStartupMedia(introDir, voicesDir).media?.voicePaths["3"]).toContain("3.wav");
  });
  it("fails safely for missing, empty, ambiguous, or unsupported media", () => {
    const { introDir, voicesDir } = mediaDirs();
    expect(discoverStartupMedia(join(root, "missing"), voicesDir).reason).toMatch(/exactly one/i);
    writeFileSync(join(introDir, "second.webm"), "more");
    expect(discoverStartupMedia(introDir, voicesDir).reason).toMatch(/exactly one/i);
    rmSync(join(introDir, "second.webm"));
    rmSync(join(voicesDir, "4.mp3"));
    expect(discoverStartupMedia(introDir, voicesDir).reason).toMatch(/Voice file 4/i);
    writeFileSync(join(voicesDir, "4.mp3"), "");
    expect(discoverStartupMedia(introDir, voicesDir).reason).toMatch(/Voice file 4/i);
    writeFileSync(join(voicesDir, "4.mp3"), "audio");
    rmSync(join(voicesDir, "intro.mp3"));
    writeFileSync(join(voicesDir, "intro.txt"), "not audio");
    expect(discoverStartupMedia(introDir, voicesDir).reason).toMatch(/intro voice/i);
  });
  it("never leaks absolute paths in failure reasons", () => {
    const { voicesDir } = mediaDirs();
    const { reason } = discoverStartupMedia(join(root, "missing"), voicesDir);
    expect(reason).not.toContain(root);
  });
});

describe("voice rotation", () => {
  it("forces intro followed by voice 1 on the first launch", () => {
    const { voice, next } = selectNextVoice(null, seededRandom(7));
    expect(voice).toBe("1");
    expect(next.played).toEqual(["1"]);
    expect([...next.remaining].sort()).toEqual(["2", "3", "4", "5"]);
    expect(next.cycle).toBe(1);
  });
  it("plays each of 2-5 exactly once before the cycle resets", () => {
    const random = seededRandom(42);
    let state: VoiceRotationState | null = null;
    const played: VoiceName[] = [];
    for (let launch = 0; launch < 5; launch += 1) {
      const result = selectNextVoice(state, random);
      played.push(result.voice);
      state = result.next;
    }
    expect(played[0]).toBe("1");
    expect([...played].sort()).toEqual([...voiceNames]);
    expect(state!.remaining).toEqual([]);
  });
  it("starts a newly randomized full cycle after exhaustion, atomically", () => {
    const random = seededRandom(99);
    let state: VoiceRotationState = { schemaVersion: 1, cycle: 1, remaining: [], played: [...voiceNames] };
    const secondCycle: VoiceName[] = [];
    for (let launch = 0; launch < 5; launch += 1) {
      const result = selectNextVoice(state, random);
      secondCycle.push(result.voice);
      state = result.next;
    }
    expect([...secondCycle].sort()).toEqual([...voiceNames]);
    expect(state.cycle).toBe(2);
    expect(new Set(secondCycle).size).toBe(5);
  });
  it("consumes exactly one voice per launch", () => {
    const { next } = selectNextVoice(null, seededRandom(3));
    const after = selectNextVoice(next, seededRandom(3));
    expect(after.next.played.length).toBe(next.played.length + 1);
    expect(after.next.remaining.length).toBe(next.remaining.length - 1);
  });
});

describe("rotation persistence", () => {
  it("persists across restarts through atomic writes with no leftover temp files", () => {
    const path = join(root, "rotation.json");
    const first = new VoiceRotationStore(path);
    expect(first.advance(seededRandom(1))).toBe("1");
    const reopened = new VoiceRotationStore(path);
    const state = reopened.load();
    expect(state?.played).toEqual(["1"]);
    const voices = new Set<string>(["1"]);
    for (let launch = 0; launch < 4; launch += 1) voices.add(new VoiceRotationStore(path).advance(seededRandom(launch + 10)));
    expect(voices.size).toBe(5);
    expect(readdirSync(root).filter((entry) => entry.endsWith(".tmp"))).toEqual([]);
  });
  it("recovers from corrupt, truncated, or invalid state as a safe first launch", () => {
    const path = join(root, "rotation.json");
    for (const garbage of ["{not json", "[]", JSON.stringify({ schemaVersion: 9 }), JSON.stringify({ schemaVersion: 1, cycle: 1, remaining: ["1"], played: ["1"] })]) {
      writeFileSync(path, garbage);
      const store = new VoiceRotationStore(path);
      expect(store.load()).toBeNull();
      expect(store.advance(seededRandom(5))).toBe("1");
    }
  });
  it("reports whether persisted history exists", () => {
    const path = join(root, "rotation.json");
    const store = new VoiceRotationStore(path);
    expect(store.exists()).toBe(false);
    store.advance();
    expect(store.exists()).toBe(true);
    expect(existsSync(path)).toBe(true);
  });
});

describe("splash playback completion ordering", () => {
  it("waits for both the video and the full audio chain", () => {
    const tracker = createSplashTracker();
    expect(tracker.handle("video-ended").done).toBe(false);
    const intro = tracker.handle("intro-ended");
    expect(intro.playVoice).toBe(true);
    expect(intro.done).toBe(false);
    const voice = tracker.handle("voice-ended");
    expect(voice.done).toBe(true);
    expect(voice.reason).toBe("completed");
  });
  it("keeps the splash when audio finishes before the video", () => {
    const tracker = createSplashTracker();
    tracker.handle("intro-ended");
    expect(tracker.handle("voice-ended").done).toBe(false);
    expect(tracker.handle("video-ended").done).toBe(true);
  });
  it("always plays the complete intro before any numbered voice", () => {
    const tracker = createSplashTracker();
    expect(tracker.handle("voice-ended").done).toBe(false);
    tracker.handle("video-ended");
    expect(tracker.handle("intro-ended").playVoice).toBe(true);
    expect(tracker.handle("voice-ended").done).toBe(true);
  });
  it("finishes immediately on a media error and completes exactly once", () => {
    const tracker = createSplashTracker();
    const error = tracker.handle("media-error");
    expect(error.done).toBe(true);
    expect(error.reason).toBe("media-error");
    expect(tracker.handle("video-ended").done).toBe(false);
  });
});
