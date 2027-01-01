import type { MemoryRecord } from "@shared/mission-contracts";

type MemorySearch = { search(query: string, options: { limit: number; contextTokenBudget: number }): { memories: MemoryRecord[] } };

/** Picks the saved memories that relate to a request. Notes marked sensitive only go to a model on this computer. */
export function memoryContext(memories: MemorySearch, query: string, options: { workspaceId?: string; local: boolean }): string {
  return memories.search(query.slice(0, 1_000), { limit: 50, contextTokenBudget: 16_000 }).memories
    .filter((memory) => memory.pinned || (memory.similarity ?? 0) > 0.1)
    .filter((memory) => options.local || !memory.sensitive)
    .filter((memory) => memory.scope !== "workspace" || memory.workspaceId === options.workspaceId)
    .slice(0, 8)
    .map((memory) => `- ${memory.content.replace(/\s+/g, " ").slice(0, 1_500)}`)
    .join("\n");
}
