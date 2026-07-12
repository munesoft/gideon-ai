export function safeMarkdownUrl(value: string): string {
  try {
    const url = new URL(value, "https://gideon.local");
    if (url.protocol === "https:" || (url.protocol === "mailto:" && !url.pathname.includes("@@"))) return value;
  } catch {
    return "";
  }
  return "";
}
