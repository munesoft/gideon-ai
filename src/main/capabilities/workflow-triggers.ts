import { timingSafeEqual } from "node:crypto";
import { watch, type FSWatcher } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { resolve } from "node:path";
import type { WorkflowDefinition } from "@shared/mission-contracts";
import { parseCron } from "./cron-schedule";

type OnTrigger = (workflow: WorkflowDefinition, input: Record<string, unknown>) => void;
type TriggerOptions = {
  /** Looks up a webhook's secret in the encrypted vault. */
  webhookSecret?: (workflow: WorkflowDefinition) => string | null;
  onError?: (workflow: WorkflowDefinition, message: string) => void;
};
const maxWebhookBody = 64 * 1024;
export const defaultWebhookPort = 47_821;
export const webhookHeader = "x-gideon-secret";

export function webhookAddress(workflow: WorkflowDefinition): { port: number; url: string } {
  const port = Number(workflow.trigger.config.port ?? defaultWebhookPort);
  return { port, url: `http://127.0.0.1:${port}/hooks/${workflow.id}` };
}

/** Watches the clock, approved folders, and a local webhook port for active workflows. */
export class WorkflowTriggerEngine {
  private timers: ReturnType<typeof setInterval>[] = [];
  private watchers: FSWatcher[] = [];
  private servers: Server[] = [];
  private readonly debounced = new Map<string, ReturnType<typeof setTimeout>>();

  start(workflows: WorkflowDefinition[], onTrigger: OnTrigger, approvedFolders: string[] = [], options: TriggerOptions = {}): void {
    this.stop();
    const active = workflows.filter((workflow) => workflow.status === "active");
    const approved = new Set(approvedFolders.map((folder) => resolve(folder)));
    for (const workflow of active) {
      try {
        if (workflow.trigger.type === "schedule") this.schedule(workflow, onTrigger);
        else if (workflow.trigger.type === "folder") this.watchFolder(workflow, onTrigger, approved, options);
      } catch (error) { options.onError?.(workflow, error instanceof Error ? error.message : "The trigger could not start."); }
    }
    this.listen(active.filter((workflow) => workflow.trigger.type === "webhook"), onTrigger, options);
  }

  stop(): void {
    for (const timer of this.timers) clearInterval(timer);
    for (const timer of this.debounced.values()) clearTimeout(timer);
    for (const watcher of this.watchers) watcher.close();
    for (const server of this.servers) server.close();
    this.timers = []; this.watchers = []; this.servers = [];
    this.debounced.clear();
  }

  private schedule(workflow: WorkflowDefinition, onTrigger: OnTrigger): void {
    const { cron, intervalMs, timezone } = workflow.trigger.config;
    const input = { trigger: "schedule", timezone: String(timezone) };
    if (typeof cron !== "string") {
      this.timers.push(setInterval(() => onTrigger(workflow, input), Math.min(Math.max(Number(intervalMs ?? 60_000), 60_000), 86_400_000)));
      return;
    }
    const schedule = parseCron(cron, String(timezone));
    let lastMinute = Math.floor(Date.now() / 60_000);
    // Checked several times a minute so a busy computer cannot skip one. Each minute fires at most once.
    this.timers.push(setInterval(() => {
      const minute = Math.floor(Date.now() / 60_000);
      if (minute === lastMinute) return;
      lastMinute = minute;
      if (schedule.matches(new Date())) onTrigger(workflow, input);
    }, 10_000));
  }

  private watchFolder(workflow: WorkflowDefinition, onTrigger: OnTrigger, approved: Set<string>, options: TriggerOptions): void {
    const path = resolve(String(workflow.trigger.config.path));
    if (!approved.has(path)) throw new Error("The watched folder is not an approved workspace.");
    const changed = new Set<string>();
    const watcher = watch(path, { recursive: false }, (_event, filename) => {
      if (filename) changed.add(String(filename));
      // One save produces several events, so wait for a quiet moment.
      clearTimeout(this.debounced.get(workflow.id));
      this.debounced.set(workflow.id, setTimeout(() => {
        const files = [...changed];
        changed.clear();
        onTrigger(workflow, { trigger: "folder", filename: files[0] ?? "", files: files.slice(0, 50) });
      }, 1_500));
    });
    watcher.on("error", (error) => options.onError?.(workflow, error.message));
    this.watchers.push(watcher);
  }

  private listen(workflows: WorkflowDefinition[], onTrigger: OnTrigger, options: TriggerOptions): void {
    const byPort = new Map<number, WorkflowDefinition[]>();
    for (const workflow of workflows) {
      const { port } = webhookAddress(workflow);
      if (port < 1024 || port > 65_535) { options.onError?.(workflow, "The webhook port must be between 1024 and 65535."); continue; }
      byPort.set(port, [...byPort.get(port) ?? [], workflow]);
    }
    for (const [port, group] of byPort) {
      const server = createServer((request, response) => {
        const workflow = group.find((candidate) => request.url === `/hooks/${candidate.id}`) ?? (group.length === 1 ? group[0] : undefined);
        const secret = workflow ? String(workflow.trigger.config.secret ?? options.webhookSecret?.(workflow) ?? "") : "";
        if (!workflow || request.method !== "POST" || secret.length < 16 || !constantEqual(secret, String(request.headers[webhookHeader] ?? ""))) { response.writeHead(403).end(); return; }
        void readBody(request).then((body) => {
          onTrigger(workflow, { trigger: "webhook", ...(body ? { body } : {}) });
          response.writeHead(202, { "content-type": "application/json" }).end('{"accepted":true}');
        }).catch(() => { response.writeHead(413).end(); });
      });
      server.on("error", (error) => { for (const workflow of group) options.onError?.(workflow, `The webhook port ${port} is not available: ${error.message}`); });
      server.listen(port, "127.0.0.1");
      this.servers.push(server);
    }
  }
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxWebhookBody) throw new Error("The webhook body is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function constantEqual(a: string, b: string): boolean {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
