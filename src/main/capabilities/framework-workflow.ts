import agentPackage from "@munesoft/agent";
import type { Workflow, Orchestrator as FrameworkOrchestrator, WorkflowResult } from "@munesoft/agent";
import type { WorkflowDefinition } from "@shared/mission-contracts";
const { Orchestrator, WorkflowBuilder } = agentPackage;

type WorkflowNode = WorkflowDefinition["nodes"][number];
type Context = Record<string, unknown>;
export type WorkflowHooks = {
  /** Runs one agent node. `retries` comes from a retry node that targets it. */
  agent(node: WorkflowNode, input: string, retries: number): Promise<{ success: boolean; output: string }>;
  approve(node: WorkflowNode, lastOutput: string): Promise<boolean>;
  notify(node: WorkflowNode, message: string): void;
  log(message: string): void;
};
type CheckpointStore = { load(id: string): Promise<unknown>; save(id: string, state: unknown): Promise<unknown>; delete(id: string): Promise<boolean>; list(): Promise<unknown[]> };

const lastOutput = (context: Context): string => typeof context._lastOutput === "string" ? context._lastOutput : "";
/** Fills in {{lastOutput}} and {{input.name}}. */
const fill = (template: string, context: Context): string => template
  .replaceAll("{{lastOutput}}", () => lastOutput(context))
  .replace(/\{\{input\.([\w-]+)\}\}/g, (_match, key: string) => typeof context[key] === "string" ? context[key] : "");

export function buildFrameworkWorkflow(definition: WorkflowDefinition, hooks?: WorkflowHooks): Workflow {
  const { nodes } = definition;
  if (nodes.length < 2 || nodes.length > 200) throw new Error("Workflows require 2 to 200 nodes.");
  const ids = new Set<string>();
  for (const node of nodes) {
    if (ids.has(node.id)) throw new Error(`Duplicate workflow node: ${node.id}`);
    ids.add(node.id);
  }
  const builder = new WorkflowBuilder({ name: definition.name, description: definition.description });
  const target = (value: unknown, fallback: string | undefined): string | undefined => {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !ids.has(value)) throw new Error(`A condition points to a node that does not exist: ${String(value)}`);
    return value;
  };
  const end = nodes.findLast((node) => node.type === "end")?.id;
  nodes.forEach((node, index) => {
    const { config } = node;
    switch (node.type) {
      case "start": builder.start(node.id); return;
      case "end": builder.end(node.id); return;
      case "agent": {
        const template = String(config.input ?? "Continue workflow");
        builder.agent(node.id, { agent: hooks ? agentName(node.id) : "gideon", input: ((context: Context) => fill(template, context)) as never, label: node.label });
        return;
      }
      case "condition":
        // Without explicit targets, true continues with the next node and false skips to the end.
        builder.condition(node.id, {
          condition: (context: Context) => typeof config.contains === "string"
            ? lastOutput(context).toLowerCase().includes(config.contains.toLowerCase())
            : config.value !== false,
          onTrue: target(config.onTrue, nodes[index + 1]?.id ?? end), onFalse: target(config.onFalse, end),
        } as never);
        return;
      case "delay": builder.delay(node.id, Math.min(Math.max(Number(config.ms ?? 0), 0), 86_400_000)); return;
      case "retry": builder.retry(node.id, { targetNode: String(config.targetNode ?? nodes[0]?.id), maxRetries: Math.min(Number(config.maxRetries ?? 3), 10) }); return;
      default: builder.transform(node.id, (async (context: Context) => ({ [`node:${node.id}`]: node.type, ...await passThrough(node, context, hooks) })) as never);
    }
  });
  for (let index = 0; index < nodes.length - 1; index++) builder.connect(nodes[index]!.id, nodes[index + 1]!.id);
  return builder.build();
}

async function passThrough(node: WorkflowNode, context: Context, hooks: WorkflowHooks | undefined): Promise<Context> {
  if (!hooks) return {};
  if (node.type === "approval") {
    if (!await hooks.approve(node, lastOutput(context))) throw new Error(`"${node.label}" was not approved.`);
  } else if (node.type === "notification") hooks.notify(node, fill(String(node.config.message ?? "{{lastOutput}}"), context));
  else if (node.type === "transform" && typeof node.config.template === "string") return { _lastOutput: fill(node.config.template, context) };
  else if (node.type === "parallel") hooks.log(`Skipped "${node.label}": parallel nodes do nothing yet.`);
  return {};
}

const agentName = (nodeId: string): string => `node:${nodeId}`;

export function createFrameworkOrchestrator(definition?: WorkflowDefinition, hooks?: WorkflowHooks): FrameworkOrchestrator {
  const orchestrator = new Orchestrator({ maxDepth: 5 });
  orchestrator.register("gideon", { run: async (input: string) => ({ success: true, output: input, tool: null, error: null }) } as never);
  if (!definition || !hooks) return orchestrator;
  for (const node of definition.nodes) {
    if (node.type !== "agent") continue;
    const retry = definition.nodes.find((candidate) => candidate.type === "retry" && candidate.config.targetNode === node.id);
    const retries = retry ? Math.min(Math.max(Number(retry.config.maxRetries ?? 3), 0), 10) : 0;
    orchestrator.register(agentName(node.id), {
      run: async (input: string) => {
        const { success, output } = await hooks.agent(node, input, retries);
        return { success, output, tool: null, error: success ? null : new Error(output) };
      },
    } as never);
  }
  return orchestrator;
}

export function executeFrameworkWorkflow(
  definition: WorkflowDefinition, input: Record<string, unknown>, runId: string, checkpointStore: CheckpointStore, hooks?: WorkflowHooks, signal?: AbortSignal,
): Promise<WorkflowResult> {
  return buildFrameworkWorkflow(definition, hooks).execute(createFrameworkOrchestrator(definition, hooks), input, { runId, resume: true, checkpointStore, maxSteps: 400, signal } as never);
}
