import { timingSafeEqual } from "node:crypto";
import { watch, type FSWatcher } from "node:fs";
import { createServer, type Server } from "node:http";
import { resolve } from "node:path";
import type { WorkflowDefinition } from "@shared/mission-contracts";

export class WorkflowTriggerEngine {
  private timers:ReturnType<typeof setInterval>[]=[];private watchers:FSWatcher[]=[];private servers:Server[]=[];
  start(workflows:WorkflowDefinition[],onTrigger:(workflow:WorkflowDefinition,input:Record<string,unknown>)=>void,approvedFolders:string[]=[]):void{this.stop();for(const workflow of workflows.filter(w=>w.status==="active")){
    if(workflow.trigger.type==="schedule"){const interval=Math.min(Math.max(Number(workflow.trigger.config.intervalMs??60_000),60_000),86_400_000);this.timers.push(setInterval(()=>onTrigger(workflow,{trigger:"schedule",timezone:String(workflow.trigger.config.timezone)}),interval));}
    if(workflow.trigger.type==="folder"){const path=resolve(String(workflow.trigger.config.path));if(!approvedFolders.map((value)=>resolve(value)).includes(path))continue;this.watchers.push(watch(path,{recursive:false},(_event,filename)=>onTrigger(workflow,{trigger:"folder",filename:String(filename??"")})));}
    if(workflow.trigger.type==="webhook"){const port=Number(workflow.trigger.config.port??0),secret=String(workflow.trigger.config.secret??"");if(port<1024||port>65535||secret.length<16)continue;const server=createServer((request,response)=>{const supplied=String(request.headers["x-gideon-secret"]??"");if(request.method!=="POST"||!constantEqual(secret,supplied)){response.writeHead(403).end();return;}onTrigger(workflow,{trigger:"webhook"});response.writeHead(202,{"content-type":"application/json"}).end('{"accepted":true}');});server.listen(port,"127.0.0.1");this.servers.push(server);}
  }}
  stop():void{for(const timer of this.timers)clearInterval(timer);for(const watcher of this.watchers)watcher.close();for(const server of this.servers)server.close();this.timers=[];this.watchers=[];this.servers=[];}
}
function constantEqual(a:string,b:string):boolean{const left=Buffer.from(a),right=Buffer.from(b);return left.length===right.length&&timingSafeEqual(left,right);}
