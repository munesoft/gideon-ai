export type CommandRisk = "low" | "medium" | "high";
export type CommandAssessment = { risk: CommandRisk; blocked: boolean; reasons: string[] };

const blockedPatterns: Array<[RegExp, string]> = [
  [/(^|\s)(sudo|runas)(\s|$)/i, "privilege escalation"],
  [/(^|\s)(curl|wget|invoke-webrequest|start-bitstransfer)(\s|$)/i, "network download"],
  [/(^|\s)(rm|rmdir|del|erase|remove-item|format|shutdown)(\s|$)/i, "destructive command"],
  [/(^|\s)(powershell|pwsh|cmd)(\.exe)?(\s|$)/i, "nested shell"],
  [/(&&|\|\||[&|;<>`]|\$\()/, "shell composition or redirection"],
];

export function assessPackageScript(script: string): CommandAssessment {
  const reasons = blockedPatterns.filter(([pattern]) => pattern.test(script)).map(([, reason]) => reason);
  if (reasons.length) return { risk: "high", blocked: true, reasons };
  const medium = /(^|\s)(node|tsx|ts-node|vite|vitest|jest|eslint|tsc|electron-vite)(\s|$)/i.test(script);
  return { risk: medium ? "medium" : "low", blocked: false, reasons: medium ? ["executes project code or build tooling"] : [] };
}
