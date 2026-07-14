import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { safeStorage } from "electron";

type VaultData = Record<string, string>;

export class SecretVault {
  constructor(private readonly path: string) {}
  set(reference: string, secret: string): void {
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Operating-system credential encryption is unavailable.");
    const vault = this.read();
    vault[reference] = safeStorage.encryptString(secret).toString("base64");
    this.write(vault);
  }
  get(reference: string): string | null {
    const encrypted = this.read()[reference];
    if (!encrypted) return null;
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Operating-system credential encryption is unavailable.");
    return safeStorage.decryptString(Buffer.from(encrypted, "base64"));
  }
  delete(reference: string): void {
    const vault = this.read();
    if (reference in vault) { delete vault[reference]; this.write(vault); }
  }
  clear(): void {
    this.write({});
  }
  private read(): VaultData {
    try {
      const value: unknown = JSON.parse(readFileSync(this.path, "utf8"));
      return value && typeof value === "object" && !Array.isArray(value) ? value as VaultData : {};
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      if (code === "ENOENT") return {};
      throw error;
    }
  }
  private write(vault: VaultData): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const temporaryPath = `${this.path}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify(vault), { encoding: "utf8", mode: 0o600 });
    renameSync(temporaryPath, this.path);
  }
}
