import { basename, resolve } from "node:path";
import type { Workspace } from "@shared/contracts";
import { WorkspaceFiles } from "../capabilities/workspace-files";
import type { WorkspaceScopeRepository } from "../data/repositories";
import type { EngineWorkspace } from "./chat-engine";

export type ActiveWorkspace = EngineWorkspace & { scope: Workspace };

/** The one folder Gideon may work in right now. Chats, missions, and automations share it. */
export class WorkspaceSession {
  private active: ActiveWorkspace | null = null;
  constructor(private readonly scopes: WorkspaceScopeRepository, private readonly recoveryRoot: string) {}

  get current(): ActiveWorkspace | null { return this.active; }

  grant(path: string): Workspace {
    const { root } = new WorkspaceFiles(path, this.recoveryRoot);
    return this.open(this.scopes.grant(root, basename(root)));
  }

  activate(id: string): Workspace {
    const scope = this.scopes.get(id);
    if (!scope) throw new Error("Workspace scope not found.");
    this.open(scope);
    const touched = this.scopes.touch(id);
    if (this.active) this.active.scope = touched;
    return touched;
  }

  /** An approved folder by path, without changing the active one. */
  forPath(path: string): ActiveWorkspace {
    if (this.active && resolve(this.active.scope.path) === resolve(path)) return this.active;
    const scope = this.scopes.list().find((candidate) => resolve(candidate.path) === resolve(path));
    if (!scope) throw new Error(`The folder ${path} is no longer an approved workspace.`);
    return this.load(scope);
  }

  revoke(id: string): void {
    if (!this.scopes.revoke(id)) throw new Error("Workspace scope not found.");
    if (this.active?.scope.id === id) this.active = null;
  }

  private open(scope: Workspace): Workspace {
    this.active = this.load(scope);
    return scope;
  }

  private load(scope: Workspace): ActiveWorkspace {
    return { scope, name: scope.name, files: new WorkspaceFiles(scope.path, resolve(this.recoveryRoot, scope.id)) };
  }
}
