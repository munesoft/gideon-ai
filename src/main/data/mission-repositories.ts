import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { memorySchema, missionSchema, missionStepSchema, workflowRunSchema, workflowSchema, type MemoryRecord, type Mission, type MissionStep, type WorkflowDefinition, type WorkflowRun } from "@shared/mission-contracts";
import agentPackage from "@munesoft/agent";
const {MemoryLayer,InMemoryAdapter}=agentPackage;

const json = (value: unknown): string => JSON.stringify(value);
const parse = <T>(value: string): T => JSON.parse(value) as T;
const now = (): string => new Date().toISOString();

export class MissionRepository {
  constructor(private readonly db: DatabaseSync) {}
  list(): Mission[] { return (this.db.prepare("SELECT id FROM missions ORDER BY updated_at DESC").all() as Array<{id:string}>).map((r) => this.get(r.id)!).filter(Boolean); }
  get(id: string): Mission | null {
    const row = this.db.prepare("SELECT * FROM missions WHERE id=?").get(id) as Record<string, unknown> | undefined; if (!row) return null;
    const steps = (this.db.prepare("SELECT * FROM mission_steps WHERE mission_id=? ORDER BY created_at").all(id) as Array<Record<string, unknown>>).map(toStep);
    return missionSchema.parse({ id: row.id, objective: row.objective, status: row.status, owner: row.owner, parentId: row.parent_id,providerOverride:row.provider_override,
      budget: parse(String(row.budget_json)), consumed: parse(String(row.consumed_json)), report: row.report, steps, createdAt: row.created_at, updatedAt: row.updated_at });
  }
  create(input: { objective:string; owner:string;providerOverride?:string|null; steps:Array<{title:string;description:string;dependencies:number[];capabilityScope:string;workspacePaths:string[]}>; budget:Mission["budget"] }, parentId: string|null = null): Mission {
    const id=randomUUID(), created=now(), consumed={tokens:0,costUsd:0,tools:0,timeMs:0}; this.db.exec("BEGIN IMMEDIATE");
    try { this.db.prepare("INSERT INTO missions VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(id,input.objective,"draft",input.owner,parentId,input.providerOverride??null,json(input.budget),json(consumed),null,created,created);
      const ids=input.steps.map(()=>randomUUID()); input.steps.forEach((s,i)=>this.db.prepare("INSERT INTO mission_steps VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(ids[i]!,id,s.title,s.description,"pending",0,json(s.dependencies.map((d)=>ids[d]).filter(Boolean)),0,3,s.capabilityScope,json(s.workspacePaths),null,null,created,created)); this.checkpoint(id); this.db.exec("COMMIT"); }
    catch(e){this.db.exec("ROLLBACK");throw e;} return this.get(id)!;
  }
  command(id:string, action:string, stepId?:string, sequence?:number,artifact?:string,output?:string): Mission {
    const mission=this.get(id); if(!mission) throw new Error("Mission not found."); const at=now();
    if(action==="branch") return this.create({objective:`${mission.objective} branch`,owner:mission.owner,providerOverride:mission.providerOverride,steps:mission.steps.map(s=>({title:s.title,description:s.description,dependencies:[],capabilityScope:s.capabilityScope,workspacePaths:s.workspacePaths})),budget:mission.budget},mission.id);
    if(action==="replay-checkpoint"){if(sequence===undefined)throw new Error("Checkpoint sequence required.");const cp=this.db.prepare("SELECT state_json FROM mission_checkpoints WHERE mission_id=? AND sequence=?").get(id,sequence) as {state_json:string}|undefined;if(!cp)throw new Error("Checkpoint not found.");const state=parse<Mission>(cp.state_json);this.restore(state);return this.get(id)!;}
    const statuses:Record<string,Mission["status"]>={ready:"ready",start:"running",pause:"paused",resume:"running",cancel:"cancelled",retry:"running"};
    if(action==="complete-step"){if(!stepId)throw new Error("Step required.");const consumed={...mission.consumed,tools:mission.consumed.tools+1};if(consumed.tokens>mission.budget.tokens||consumed.tools>mission.budget.tools||consumed.timeMs>mission.budget.timeMs||consumed.costUsd>mission.budget.costUsd){this.db.prepare("UPDATE missions SET status='paused',report=?,updated_at=? WHERE id=?").run("Mission paused because its budget was reached.",at,id);this.checkpoint(id);return this.get(id)!;}this.db.prepare("UPDATE missions SET consumed_json=?,updated_at=? WHERE id=?").run(json(consumed),at,id);this.db.prepare("UPDATE mission_steps SET status='completed',progress=100,artifact=?,output=?,updated_at=? WHERE id=? AND mission_id=?").run(artifact??null,output??null,at,stepId,id);}
    else {const status=statuses[action];if(!status)throw new Error("Unsupported mission action.");this.db.prepare("UPDATE missions SET status=?,updated_at=? WHERE id=?").run(status,at,id);if(action==="retry")this.db.prepare("UPDATE mission_steps SET status='pending',retries=retries+1,updated_at=? WHERE mission_id=? AND status='failed' AND retries<max_retries").run(at,id);}
    const updated=this.get(id)!; if(updated.steps.length&&updated.steps.every(s=>s.status==="completed")){const artifacts=updated.steps.flatMap(s=>s.artifact?[s.artifact]:[]);this.db.prepare("UPDATE missions SET status='completed',report=?,updated_at=? WHERE id=?").run(`Completed ${updated.steps.length} verified steps for: ${updated.objective}${artifacts.length?`\nArtifacts: ${artifacts.join(", ")}`:""}`,at,id);} this.checkpoint(id); return this.get(id)!;
  }
  updatePlan(id:string, steps:MissionStep[]):Mission { const mission=this.get(id);if(!mission)throw new Error("Mission not found.");if(["completed","cancelled"].includes(mission.status))throw new Error("Closed mission plans cannot be edited.");for(const step of steps)this.db.prepare("UPDATE mission_steps SET title=?,description=?,dependencies_json=?,capability_scope=?,workspace_paths_json=?,updated_at=? WHERE id=? AND mission_id=?").run(step.title,step.description,json(step.dependencies),step.capabilityScope,json(step.workspacePaths),now(),step.id,id);this.checkpoint(id);return this.get(id)!; }
  checkpoint(id:string):number { const m=this.get(id);if(!m)return 0;const row=this.db.prepare("SELECT COALESCE(MAX(sequence),-1)+1 AS n FROM mission_checkpoints WHERE mission_id=?").get(id) as {n:number};this.db.prepare("INSERT INTO mission_checkpoints VALUES (?,?,?,?)").run(id,row.n,json(m),now());return row.n; }
  setStatus(id: string, status: Mission["status"], report: string | null): Mission {
    const mission = this.get(id);
    if (!mission) throw new Error("Mission not found.");
    const artifacts = mission.steps.flatMap((step) => step.artifact ? [step.artifact] : []);
    const text = report ?? (status === "completed"
      ? `Completed ${mission.steps.length} steps for: ${mission.objective}${artifacts.length ? `\nArtifacts: ${artifacts.join(", ")}` : ""}`
      : mission.report);
    this.db.prepare("UPDATE missions SET status=?,report=?,updated_at=? WHERE id=?").run(status, text, now(), id);
    this.checkpoint(id);
    return this.get(id)!;
  }
  startStep(id: string, stepId: string): void {
    this.db.prepare("UPDATE mission_steps SET status='running',progress=0,updated_at=? WHERE id=? AND mission_id=?").run(now(), stepId, id);
    this.checkpoint(id);
  }
  /** Records the real outcome and usage of one step. A "pending" status puts an interrupted step back in the queue. */
  finishStep(id: string, stepId: string, result: { status: "completed" | "failed" | "pending"; output?: string; spent?: Mission["consumed"] }): void {
    const mission = this.get(id);
    if (!mission) throw new Error("Mission not found.");
    const { consumed } = mission, { spent } = result;
    if (spent) {
      this.db.prepare("UPDATE missions SET consumed_json=?,updated_at=? WHERE id=?").run(json({
        tokens: consumed.tokens + spent.tokens, costUsd: consumed.costUsd + spent.costUsd, tools: consumed.tools + spent.tools, timeMs: consumed.timeMs + spent.timeMs,
      }), now(), id);
    }
    this.db.prepare("UPDATE mission_steps SET status=?,progress=?,output=COALESCE(?,output),updated_at=? WHERE id=? AND mission_id=?")
      .run(result.status, result.status === "completed" ? 100 : 0, result.output?.slice(0, 20_000) ?? null, now(), stepId, id);
    this.checkpoint(id);
  }
  resumable():Mission[]{return this.list().filter(m=>["running","paused","failed"].includes(m.status));}
  private restore(m:Mission):void{this.db.prepare("UPDATE missions SET status=?,budget_json=?,consumed_json=?,report=?,updated_at=? WHERE id=?").run(m.status,json(m.budget),json(m.consumed),m.report,now(),m.id);for(const s of m.steps)this.db.prepare("UPDATE mission_steps SET status=?,progress=?,retries=?,artifact=?,output=?,updated_at=? WHERE id=?").run(s.status,s.progress,s.retries,s.artifact,s.output,now(),s.id);}
}
function toStep(r:Record<string,unknown>):MissionStep{return missionStepSchema.parse({id:r.id,missionId:r.mission_id,title:r.title,description:r.description,status:r.status,progress:r.progress,dependencies:parse(String(r.dependencies_json)),retries:r.retries,maxRetries:r.max_retries,capabilityScope:r.capability_scope,workspacePaths:parse(String(r.workspace_paths_json)),artifact:r.artifact,output:r.output,createdAt:r.created_at,updatedAt:r.updated_at});}

export class WorkflowRepository {
  constructor(private readonly db:DatabaseSync){}
  list():WorkflowDefinition[]{return (this.db.prepare("SELECT * FROM workflows ORDER BY updated_at DESC").all() as Array<Record<string,unknown>>).map(toWorkflow);}
  get(id:string):WorkflowDefinition|null{const r=this.db.prepare("SELECT * FROM workflows WHERE id=?").get(id) as Record<string,unknown>|undefined;return r?toWorkflow(r):null;}
  save(input:Omit<WorkflowDefinition,"id"|"version"|"createdAt"|"updatedAt">&{id?:string}):WorkflowDefinition{const existing=input.id?this.get(input.id):null,id=existing?.id??randomUUID(),created=existing?.createdAt??now(),updated=now(),version=(existing?.version??0)+1;this.db.prepare(`INSERT INTO workflows VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,version=excluded.version,status=excluded.status,trigger_json=excluded.trigger_json,nodes_json=excluded.nodes_json,approval_policy=excluded.approval_policy,source_mission_id=excluded.source_mission_id,updated_at=excluded.updated_at`).run(id,input.name,input.description,version,input.status,json(input.trigger),json(input.nodes),input.approvalPolicy,input.sourceMissionId,created,updated);return this.get(id)!;}
  createRun(workflowId:string,dryRun:boolean,input:Record<string,unknown>,resume?:string):WorkflowRun{if(resume){const run=this.getRun(resume);if(!run||run.workflowId!==workflowId)throw new Error("Workflow checkpoint not found.");this.db.prepare("UPDATE workflow_runs SET status='running',completed_at=NULL WHERE id=?").run(resume);return this.getRun(resume)!;}const id=randomUUID(),at=now();this.db.prepare("INSERT INTO workflow_runs VALUES (?,?,?,?,?,?,?,?,?)").run(id,workflowId,dryRun?"dry-run":"running",dryRun?1:0,json(input),json([]),json({node:0,input}),at,null);return this.getRun(id)!;}
  finishRun(id:string,status:WorkflowRun["status"],log:string[],checkpoint:Record<string,unknown>):WorkflowRun{this.db.prepare("UPDATE workflow_runs SET status=?,log_json=?,checkpoint_json=?,completed_at=? WHERE id=?").run(status,json(log),json(checkpoint),now(),id);return this.getRun(id)!;}
  checkpointRun(id:string,log:string[],checkpoint:Record<string,unknown>):void{this.db.prepare("UPDATE workflow_runs SET log_json=?,checkpoint_json=? WHERE id=?").run(json(log),json(checkpoint),id);}
  /** Runs cut off by a restart can be resumed from their checkpoint. */
  recoverInterruptedRuns(): void { this.db.prepare("UPDATE workflow_runs SET status='paused' WHERE status='running'").run(); }
  delete(id: string): boolean { return this.db.prepare("DELETE FROM workflows WHERE id=?").run(id).changes === 1; }
  listRuns(workflowId:string):WorkflowRun[]{return (this.db.prepare("SELECT * FROM workflow_runs WHERE workflow_id=? ORDER BY started_at DESC").all(workflowId) as Array<Record<string,unknown>>).map(toRun);}
  getRun(id:string):WorkflowRun|null{const r=this.db.prepare("SELECT * FROM workflow_runs WHERE id=?").get(id) as Record<string,unknown>|undefined;return r?toRun(r):null;}
}
function toWorkflow(r:Record<string,unknown>):WorkflowDefinition{return workflowSchema.parse({id:r.id,name:r.name,description:r.description,version:r.version,status:r.status,trigger:parse(String(r.trigger_json)),nodes:parse(String(r.nodes_json)),approvalPolicy:r.approval_policy,sourceMissionId:r.source_mission_id,createdAt:r.created_at,updatedAt:r.updated_at});}
function toRun(r:Record<string,unknown>):WorkflowRun{return workflowRunSchema.parse({id:r.id,workflowId:r.workflow_id,status:r.status,dryRun:r.dry_run===1,log:parse(String(r.log_json)),checkpoint:parse(String(r.checkpoint_json)),startedAt:r.started_at,completedAt:r.completed_at});}

export class MemoryRepository {
  private readonly frameworkMemory=new MemoryLayer({adapter:new InMemoryAdapter(),namespace:"gideon",maxShortTermItems:500});
  constructor(private readonly db:DatabaseSync){}
  list():MemoryRecord[]{this.purge();return (this.db.prepare("SELECT * FROM memories ORDER BY pinned DESC,updated_at DESC").all() as Array<Record<string,unknown>>).map(toMemory);}
  save(input:{scope:MemoryRecord["scope"];workspaceId:string|null;content:string;provenanceType:MemoryRecord["provenanceType"];provenanceId:string;sensitive:boolean;consent:boolean;pinned:boolean;expiresAt:string|null}):MemoryRecord{if(input.sensitive&&!input.consent)throw new Error("Sensitive memory requires explicit consent.");if(input.scope==="workspace"&&!input.workspaceId)throw new Error("Workspace memory requires a workspace scope.");const id=randomUUID(),at=now();this.db.prepare("INSERT INTO memories VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id,input.scope,input.workspaceId,input.content,input.provenanceType,input.provenanceId,input.sensitive?1:0,input.consent?1:0,input.pinned?1:0,input.expiresAt,json(embed(input.content)),at,at);this.frameworkMemory.set(id,input.content);return this.list().find(m=>m.id===id)!;}
  update(id:string,input:{content?:string;pinned?:boolean;expiresAt?:string|null}):MemoryRecord{const existing=this.list().find(m=>m.id===id);if(!existing)throw new Error("Memory not found.");const content=input.content?.trim()||existing.content,pinned=input.pinned??existing.pinned,expiresAt=input.expiresAt===undefined?existing.expiresAt:input.expiresAt;this.db.prepare("UPDATE memories SET content=?,pinned=?,expires_at=?,embedding_json=?,updated_at=? WHERE id=?").run(content,pinned?1:0,expiresAt,json(embed(content)),now(),id);this.frameworkMemory.set(id,content);return this.list().find(m=>m.id===id)!;}
  delete(id:string):boolean{this.frameworkMemory.delete(id);return this.db.prepare("DELETE FROM memories WHERE id=?").run(id).changes===1;}
  search(query:string,opts:{scope?:string;workspaceId?:string;limit:number;contextTokenBudget:number}):{memories:MemoryRecord[];estimatedTokens:number;truncated:boolean}{const q=embed(query),all=this.list().filter(m=>(!opts.scope||m.scope===opts.scope)&&(!opts.workspaceId||m.workspaceId===opts.workspaceId)).map(m=>({...m,similarity:cosine(q,embed(m.content))})).sort((a,b)=>(b.similarity??0)-(a.similarity??0));const selected:MemoryRecord[]=[];let tokens=0;for(const m of all){const next=Math.ceil(m.content.length/4);if(selected.length>=opts.limit||tokens+next>opts.contextTokenBudget)break;selected.push(m);tokens+=next;}return{memories:selected,estimatedTokens:tokens,truncated:selected.length<all.length};}
  private purge():void{this.db.prepare("DELETE FROM memories WHERE pinned=0 AND expires_at IS NOT NULL AND expires_at<=?").run(now());}
}
function toMemory(r:Record<string,unknown>):MemoryRecord{return memorySchema.parse({id:r.id,scope:r.scope,workspaceId:r.workspace_id,content:r.content,provenanceType:r.provenance_type,provenanceId:r.provenance_id,sensitive:r.sensitive===1,consented:r.consented===1,pinned:r.pinned===1,expiresAt:r.expires_at,createdAt:r.created_at,updatedAt:r.updated_at});}
function embed(text:string):number[]{const v=Array<number>(128).fill(0);for(const token of text.toLocaleLowerCase().match(/[\p{L}\p{N}_-]+/gu)??[]){const h=createHash("sha256").update(token).digest();v[h[0]!%128]!+=1;}const n=Math.sqrt(v.reduce((s,x)=>s+x*x,0))||1;return v.map(x=>x/n);}
function cosine(a:number[],b:number[]):number{return a.reduce((s,x,i)=>s+x*(b[i]??0),0);}
