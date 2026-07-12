const secretPatterns: RegExp[] = [
  /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi,
  /\b(sk|pk|rk|ghp|github_pat|xox[baprs])-?[A-Za-z0-9_-]{12,}\b/gi,
  /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret|authorization)\s*[:=]\s*[^\s,;]+/gi,
];

export function redactSensitiveText(value: string, maxLength = 1_000): string {
  let result = value;
  for (const pattern of secretPatterns) result = result.replace(pattern, (match) => `${match.split(/[:=\s]/, 1)[0]} [REDACTED]`);
  result = result.replace(/(https?:\/\/)[^/@\s]+@/gi, "$1[REDACTED]@");
  result = result.replace(/[A-Za-z]:\\Users\\[^\\\s]+/gi, "%USERPROFILE%");
  return result.slice(0, maxLength);
}
