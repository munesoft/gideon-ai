import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { z } from "zod";

export const voiceNames = ["1", "2", "3", "4", "5"] as const;
export type VoiceName = (typeof voiceNames)[number];

const videoExtensions = new Set([".mp4", ".webm"]);
const audioExtensions = new Set([".mp3", ".wav", ".ogg", ".m4a", ".webm"]);

export type StartupMedia = {
  videoPath: string;
  introPath: string;
  voicePaths: Record<VoiceName, string>;
};

/**
 * Discovers and validates the official startup media. The video is any single playable file in
 * the intro directory (no hardcoded name or extension); the voices directory must contain an
 * `intro` file plus the numbered files `1`–`5`, each with a supported audio extension and
 * non-zero size. Returns null with a safe reason when anything is missing or invalid, so a bad
 * media set can never block startup.
 */
export function discoverStartupMedia(introDir: string, voicesDir: string): { media: StartupMedia | null; reason: string | null } {
  const playable = (path: string): boolean => { try { return statSync(path).size > 0; } catch { return false; } };
  const list = (directory: string): string[] => { try { return readdirSync(directory); } catch { return []; } };

  const videos = list(introDir).filter((entry) => videoExtensions.has(extname(entry).toLowerCase()));
  if (videos.length !== 1) return { media: null, reason: `The intro directory must contain exactly one supported startup video (found ${videos.length}).` };
  const videoPath = join(introDir, videos[0]!);
  if (!playable(videoPath)) return { media: null, reason: "The startup video is empty or unreadable." };

  const voices = list(voicesDir).filter((entry) => audioExtensions.has(extname(entry).toLowerCase()));
  const byStem = new Map(voices.map((entry) => [basename(entry, extname(entry)).toLowerCase(), join(voicesDir, entry)]));
  const introPath = byStem.get("intro");
  if (!introPath || !playable(introPath)) return { media: null, reason: "The intro voice file is missing, empty, or unsupported." };
  const voicePaths = {} as Record<VoiceName, string>;
  for (const name of voiceNames) {
    const path = byStem.get(name);
    if (!path || !playable(path)) return { media: null, reason: `Voice file ${name} is missing, empty, or unsupported.` };
    voicePaths[name] = path;
  }
  return { media: { videoPath, introPath, voicePaths }, reason: null };
}

export const voiceRotationStateSchema = z.object({
  schemaVersion: z.literal(1),
  cycle: z.number().int().positive(),
  remaining: z.array(z.enum(voiceNames)).max(5),
  played: z.array(z.enum(voiceNames)).max(5),
});

export type VoiceRotationState = z.infer<typeof voiceRotationStateSchema>;

/**
 * Pure rotation step. A null state (first launch, missing file, or corruption recovery) always
 * yields `1` with the other four shuffled into the cycle. Otherwise one unplayed voice is drawn
 * at random; when the cycle is exhausted a new cycle is created atomically with a fresh
 * randomized order. Exactly one voice is consumed per call.
 */
export function selectNextVoice(state: VoiceRotationState | null, random: () => number = Math.random): { voice: VoiceName; next: VoiceRotationState } {
  if (!state || (state.remaining.length === 0 && state.played.length === 0)) {
    return { voice: "1", next: { schemaVersion: 1, cycle: 1, remaining: shuffle(["2", "3", "4", "5"], random), played: ["1"] } };
  }
  if (state.remaining.length === 0) {
    const order = shuffle([...voiceNames], random);
    const voice = order[0]!;
    return { voice, next: { schemaVersion: 1, cycle: state.cycle + 1, remaining: order.slice(1), played: [voice] } };
  }
  const index = Math.min(state.remaining.length - 1, Math.floor(random() * state.remaining.length));
  const voice = state.remaining[index]!;
  return {
    voice,
    next: {
      schemaVersion: 1, cycle: state.cycle,
      remaining: state.remaining.filter((_, position) => position !== index),
      played: [...state.played, voice],
    },
  };
}

/** Durable rotation state with atomic writes and safe corruption recovery. */
export class VoiceRotationStore {
  constructor(private readonly path: string) {}
  load(): VoiceRotationState | null {
    try {
      const parsed = voiceRotationStateSchema.safeParse(JSON.parse(readFileSync(this.path, "utf8")) as unknown);
      if (!parsed.success) return null;
      const seen = new Set([...parsed.data.remaining, ...parsed.data.played]);
      return seen.size === parsed.data.remaining.length + parsed.data.played.length && seen.size <= 5 ? parsed.data : null;
    } catch { return null; }
  }
  save(state: VoiceRotationState): void {
    const temporary = `${this.path}.${randomUUID()}.tmp`;
    writeFileSync(temporary, JSON.stringify(voiceRotationStateSchema.parse(state)), { encoding: "utf8", mode: 0o600 });
    renameSync(temporary, this.path);
  }
  /** Draws the launch's voice and persists the advanced cycle before playback begins. */
  advance(random: () => number = Math.random): VoiceName {
    const { voice, next } = selectNextVoice(this.load(), random);
    this.save(next);
    return voice;
  }
  exists(): boolean { return existsSync(this.path); }
}

function shuffle<T>(values: T[], random: () => number): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.min(index, Math.floor(random() * (index + 1)));
    [result[index], result[swap]] = [result[swap]!, result[index]!];
  }
  return result;
}
