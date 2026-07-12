import agentPackage from "@munesoft/agent";
import type { Workflow,Orchestrator as FrameworkOrchestrator } from "@munesoft/agent";
import type { WorkflowDefinition } from "@shared/mission-contracts";
const { Orchestrator,WorkflowBuilder }=agentPackage;

export function buildFrameworkWorkflow(definition: WorkflowDefinition): Workflow {
  if (definition.nodes.length < 2 || definition.nodes.length > 200) throw new Error("Workflows require 2 to 200 nodes.");
  const ids = new Set<string>(); const builder = new WorkflowBuilder({ name: definition.name, description: definition.description });
  for (const node of definition.nodes) {
    if (ids.has(node.id)) throw new Error(`Duplicate workflow node: ${node.id}`); ids.add(node.id);
    if (node.type === "start") builder.start(node.id);
    else if (node.type === "end") builder.end(node.id);
    else if (node.type === "agent") builder.agent(node.id, { agent: String(node.config.agent ?? "gideon"), input: String(node.config.input ?? "Continue workflow"), label: node.label });
    else if (node.type === "condition") builder.condition(node.id, { condition: () => node.config.value !== false });
    else if (node.type === "delay") builder.delay(node.id, Math.min(Math.max(Number(node.config.ms ?? 0), 0), 86_400_000));
    else if (node.type === "retry") builder.retry(node.id, { targetNode: String(node.config.targetNode ?? definition.nodes[0]?.id), maxRetries: Math.min(Number(node.config.maxRetries ?? 3), 10) });
    else builder.transform(node.id, (context) => ({ ...context, [`node:${node.id}`]: node.type }));
  }
  for (let index=0;index<definition.nodes.length-1;index++) builder.connect(definition.nodes[index]!.id,definition.nodes[index+1]!.id);
  return builder.build();
}

export function createFrameworkOrchestrator(): FrameworkOrchestrator {
  const orchestrator = new Orchestrator({ timeout: 60_000, maxDepth: 5 });
  const agent = { run: async (input:string) => ({ success:true, output:input, tool:null, error:null }) };
  orchestrator.register("gideon", agent as never); return orchestrator;
}

export async function executeFrameworkWorkflow(definition:WorkflowDefinition,input:Record<string,unknown>,runId:string,checkpointStore:{load(id:string):Promise<unknown>;save(id:string,state:unknown):Promise<unknown>;delete(id:string):Promise<boolean>;list():Promise<unknown[]>}):Promise<unknown>{
  const workflow=buildFrameworkWorkflow(definition),orchestrator=createFrameworkOrchestrator();return workflow.execute(orchestrator,input,{runId,resume:true,checkpointStore});
}
