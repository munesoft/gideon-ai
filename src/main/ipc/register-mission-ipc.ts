import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { IPC_CHANNELS } from "@shared/contracts";
import { createMissionSchema, memorySearchSchema, missionCommandSchema, missionStepSchema, runWorkflowSchema, saveMemorySchema, saveWorkflowSchema, workflowSchema } from "@shared/mission-contracts";
import { MissionRepository, WorkflowRepository, MemoryRepository } from "../data/mission-repositories";
import { randomBytes } from "node:crypto";
import { buildFrameworkWorkflow } from "../capabilities/framework-workflow";
import { parseCron } from "../capabilities/cron-schedule";
import { webhookAddress, webhookHeader } from "../capabilities/workflow-triggers";
import type { MissionRunner } from "../agent/mission-runner";
import type { WorkflowRunner } from "../agent/workflow-runner";

export type MissionIpcServices = {
  missionRunner: MissionRunner;
  workflowRunner: WorkflowRunner;
  taskConversation(ownerId: string): string | null;
  vault: { get(reference: string): string | null; set(reference: string, secret: string): void; delete(reference: string): void };
  beforeMissionCreate?: () => void;
};
export function registerMissionIpc(window:BrowserWindow,missions:MissionRepository,workflows:WorkflowRepository,memories:MemoryRepository,onWorkflowsChanged:()=>void,services:MissionIpcServices):()=>void{
  const { missionRunner, workflowRunner, vault } = services;
  const channels=[IPC_CHANNELS.missionsList,IPC_CHANNELS.missionCreate,IPC_CHANNELS.missionCommand,IPC_CHANNELS.missionPlanUpdate,IPC_CHANNELS.workflowsList,IPC_CHANNELS.workflowSave,IPC_CHANNELS.workflowRun,IPC_CHANNELS.workflowRunsList,IPC_CHANNELS.workflowExport,IPC_CHANNELS.workflowImport,IPC_CHANNELS.workflowDelete,IPC_CHANNELS.workflowWebhookDetails,IPC_CHANNELS.taskConversationGet,IPC_CHANNELS.memoriesList,IPC_CHANNELS.memorySave,IPC_CHANNELS.memoryDelete,IPC_CHANNELS.memorySearch,IPC_CHANNELS.memoryUpdate,IPC_CHANNELS.memoryExport];
  const trusted=(event:IpcMainInvokeEvent):void=>{if(event.sender.id!==window.webContents.id)throw new Error("Untrusted IPC sender.");};
  ipcMain.handle(IPC_CHANNELS.missionsList,(e)=>{trusted(e);return missions.list();});
  ipcMain.handle(IPC_CHANNELS.missionCreate,(e,v:unknown)=>{trusted(e);const input=createMissionSchema.parse(v);services.beforeMissionCreate?.();validateParallelScopes(input.steps);return missions.create(input);});
  ipcMain.handle(IPC_CHANNELS.missionCommand, async (e, v: unknown) => {
    trusted(e);
    const input = missionCommandSchema.parse(v), { missionId, action, stepId } = input;
    const mission = missions.get(missionId);
    if (!mission) throw new Error("Mission not found.");
    const allowedFrom: Partial<Record<typeof action, string[]>> = { ready: ["draft"], start: ["ready"], resume: ["paused"], pause: ["running"], retry: ["failed", "paused"] };
    if (allowedFrom[action] && !allowedFrom[action].includes(mission.status)) throw new Error(`A ${mission.status} mission cannot ${action}.`);
    if (action === "complete-step" && mission.steps.some((step) => step.id === stepId && step.status === "running")) throw new Error("Gideon is working on this step. Pause the mission first.");
    const updated = missions.command(missionId, action, stepId, input.checkpointSequence, input.artifact, input.output);
    if (["pause", "cancel", "replay-checkpoint"].includes(action)) { await missionRunner.stop(missionId); return missions.get(missionId); }
    if (["start", "resume", "retry"].includes(action)) { void missionRunner.run(missionId); return missions.get(missionId); }
    return updated;
  });
  ipcMain.handle(IPC_CHANNELS.missionPlanUpdate,(e,v:unknown)=>{trusted(e);const input=v as {missionId:unknown;steps:unknown};return missions.updatePlan(String(input.missionId),missionStepSchema.array().parse(input.steps));});
  ipcMain.handle(IPC_CHANNELS.workflowsList,(e)=>{trusted(e);return workflows.list();});
  ipcMain.handle(IPC_CHANNELS.workflowSave,(e,v:unknown)=>{trusted(e);const input=saveWorkflowSchema.parse(v);const candidate=workflowSchema.parse({...input,id:input.id??crypto.randomUUID(),version:1,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});validateWorkflow(candidate);buildFrameworkWorkflow(candidate);const result=workflows.save(input);ensureWebhookSecret(result);onWorkflowsChanged();return result;});
  ipcMain.handle(IPC_CHANNELS.workflowRun, (e, v: unknown) => {
    trusted(e);
    const input = runWorkflowSchema.parse(v), definition = workflows.get(input.workflowId);
    if (!definition) throw new Error("Workflow not found.");
    validateWorkflow(definition);
    return workflowRunner.run(definition, input);
  });
  ipcMain.handle(IPC_CHANNELS.workflowRunsList,(e,v:unknown)=>{trusted(e);return workflows.listRuns(String((v as {workflowId?:unknown}).workflowId));});
  ipcMain.handle(IPC_CHANNELS.workflowExport,(e,v:unknown)=>{trusted(e);const w=workflows.get(String((v as {workflowId?:unknown}).workflowId));if(!w)throw new Error("Workflow not found.");const{secret:_secret,...config}=w.trigger.config;void _secret;return JSON.stringify({format:"gideon-workflow",version:1,workflow:{...w,trigger:{...w.trigger,config}}},null,2);});
  ipcMain.handle(IPC_CHANNELS.workflowImport,(e,v:unknown)=>{trusted(e);const parsed=JSON.parse(String((v as {value?:unknown}).value)) as {format?:string;version?:number;workflow?:unknown};if(parsed.format!=="gideon-workflow"||parsed.version!==1)throw new Error("Unsupported workflow format.");const workflow=workflowSchema.parse(parsed.workflow);
    // An imported automation never starts on its own: the user reviews it, activates it, and turns on live runs here.
    const draft={...workflow,id:undefined,status:"draft" as const,sourceMissionId:null,trigger:{...workflow.trigger,config:{...workflow.trigger.config,live:false}}};
    validateWorkflow(workflow);buildFrameworkWorkflow(workflow);const result=workflows.save(draft);ensureWebhookSecret(result);onWorkflowsChanged();return result;});
  ipcMain.handle(IPC_CHANNELS.workflowDelete, (e, v: unknown) => {
    trusted(e);
    const workflowId = String((v as { workflowId?: unknown }).workflowId);
    if (workflowRunner.isRunning(workflowId)) throw new Error("This automation is running. Stop it first.");
    if (!workflows.delete(workflowId)) throw new Error("Workflow not found.");
    vault.delete(webhookSecretReference(workflowId));
    onWorkflowsChanged();
  });
  ipcMain.handle(IPC_CHANNELS.workflowWebhookDetails, (e, v: unknown) => {
    trusted(e);
    const workflow = workflows.get(String((v as { workflowId?: unknown }).workflowId));
    if (!workflow || workflow.trigger.type !== "webhook") throw new Error("Webhook workflow not found.");
    ensureWebhookSecret(workflow);
    return { url: webhookAddress(workflow).url, header: webhookHeader, secret: vault.get(webhookSecretReference(workflow.id)) };
  });
  ipcMain.handle(IPC_CHANNELS.taskConversationGet, (e, v: unknown) => { trusted(e); return services.taskConversation(String((v as { ownerId?: unknown }).ownerId)); });
  ipcMain.handle(IPC_CHANNELS.memoriesList,(e)=>{trusted(e);return memories.list();});
  ipcMain.handle(IPC_CHANNELS.memorySave,(e,v:unknown)=>{trusted(e);return memories.save(saveMemorySchema.parse(v));});
  ipcMain.handle(IPC_CHANNELS.memoryDelete,(e,v:unknown)=>{trusted(e);if(!memories.delete(String((v as {id?:unknown}).id)))throw new Error("Memory not found.");});
  ipcMain.handle(IPC_CHANNELS.memoryUpdate,(e,v:unknown)=>{trusted(e);const value=v as {id?:unknown;input?:unknown};if(!value.input||typeof value.input!=="object")throw new Error("Memory update required.");return memories.update(String(value.id),value.input as {content?:string;pinned?:boolean;expiresAt?:string|null});});
  ipcMain.handle(IPC_CHANNELS.memoryExport,(e)=>{trusted(e);return JSON.stringify({format:"gideon-memory",version:1,exportedAt:new Date().toISOString(),memories:memories.list()},null,2);});
  ipcMain.handle(IPC_CHANNELS.memorySearch,(e,v:unknown)=>{trusted(e);const input=memorySearchSchema.parse(v);return memories.search(input.query,input);});
  function ensureWebhookSecret(workflow: { id: string; trigger: { type: string } }): void {
    const reference = webhookSecretReference(workflow.id);
    if (workflow.trigger.type === "webhook" && !vault.get(reference)) vault.set(reference, randomBytes(24).toString("base64url"));
  }
  return()=>{for(const channel of channels)ipcMain.removeHandler(channel);};
}
export const webhookSecretReference = (workflowId: string): string => `webhook:${workflowId}`;
function validateParallelScopes(steps:Array<{dependencies:number[];workspacePaths:string[]}>):void{for(let i=0;i<steps.length;i++)for(let j=i+1;j<steps.length;j++){const a=steps[i]!,b=steps[j]!;if(a.dependencies.includes(j)||b.dependencies.includes(i))continue;if(a.workspacePaths.some(p=>b.workspacePaths.includes(p)))throw new Error("Parallel mission steps cannot share workspace paths.");}}
function validateWorkflow(w:ReturnType<typeof workflowSchema.parse>):void{if(w.nodes.filter(n=>n.type==="start").length!==1||w.nodes.filter(n=>n.type==="end").length<1)throw new Error("Workflow requires one start and at least one end node.");if(w.trigger.type!=="manual"&&w.nodes.some(n=>["agent","approval","notification"].includes(n.type))&&w.approvalPolicy!=="always")throw new Error("Sensitive unattended workflows require the always-approve policy.");if(w.trigger.type==="schedule"&&!w.trigger.config.timezone)throw new Error("Scheduled workflows require a timezone.");if(w.trigger.type==="schedule"&&typeof w.trigger.config.cron==="string")parseCron(w.trigger.config.cron,String(w.trigger.config.timezone));if(w.trigger.type==="folder"&&!w.trigger.config.path)throw new Error("Folder triggers require an approved path.");if(w.trigger.type==="webhook"){const{port}=webhookAddress(w as never);if(!Number.isInteger(port)||port<1024||port>65_535)throw new Error("Webhook triggers need a port between 1024 and 65535.");}}
