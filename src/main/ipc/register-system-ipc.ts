import { app, ipcMain } from "electron";
import { IPC_CHANNELS, systemSnapshotSchema } from "@shared/contracts";
import { inspectAgentFramework } from "../runtime/framework-inspector";
import type { DatabaseStartupStatus } from "../data/database";

export function registerSystemIpc(database: DatabaseStartupStatus): () => void {
  ipcMain.handle(IPC_CHANNELS.systemSnapshot, () => {
    return systemSnapshotSchema.parse({
      appVersion: app.getVersion(),
      platform: process.platform,
      capturedAt: new Date().toISOString(),
      security: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
      runtime: inspectAgentFramework(),
      database: {
        state: database.state,
        notice: database.notice,
        hasRecoveryArtifact: Boolean(database.backupPath || database.quarantinedPath),
      },
    });
  });

  return () => ipcMain.removeHandler(IPC_CHANNELS.systemSnapshot);
}
