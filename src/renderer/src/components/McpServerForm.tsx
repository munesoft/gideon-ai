import { useState, type FormEvent } from "react";
import type { McpServer, SaveMcpServerInput } from "@shared/extension-contracts";

const capabilities = [["network", "use the network"], ["files", "change files or data"], ["commands", "run commands"]] as const;

/** Adds or edits an MCP server. Saving always requires a new review before the server can be enabled. */
export function McpServerForm({ server, onSave, onCancel }: { server?: McpServer; onSave: (input: SaveMcpServerInput) => Promise<void>; onCancel?: () => void }) {
  const [name, setName] = useState(server?.name ?? "");
  const [transport, setTransport] = useState<McpServer["transport"]>(server?.transport ?? "stdio");
  const [endpoint, setEndpoint] = useState(server?.endpoint ?? "");
  const [accessToken, setAccessToken] = useState("");
  const [allowed, setAllowed] = useState({ network: Boolean(server?.scopes.network.length ?? true), files: Boolean(server?.scopes.files.length), commands: Boolean(server?.scopes.commands.length) });
  const scope = (key: keyof typeof allowed): string[] => allowed[key] ? server?.scopes[key].length ? server.scopes[key] : ["*"] : [];

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    await onSave({
      ...(server ? { id: server.id } : {}), name: name.trim(), transport, endpoint: endpoint.trim(), ...(transport === "http" && accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
      scopes: { network: scope("network"), files: scope("files"), commands: scope("commands"), secrets: false },
    });
  }

  return <form className="mcp-form" onSubmit={(event) => void submit(event)}>
    <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} placeholder="notes" /></label>
    <label>Connection<select value={transport} onChange={(event) => setTransport(event.target.value as McpServer["transport"])}><option value="stdio">Program on this computer</option><option value="http">Web address</option></select></label>
    <label>{transport === "stdio" ? "Command" : "Address"}<input value={endpoint} onChange={(event) => setEndpoint(event.target.value)} required maxLength={500} spellCheck={false}
      placeholder={transport === "stdio" ? "npx -y @modelcontextprotocol/server-filesystem C:\\Projects" : "https://example.com/mcp"} />
      {transport === "stdio" && <small>Gideon starts this program with your user account&apos;s permissions. Only add programs you trust.</small>}</label>
    {transport === "http" && <label>Access token (optional)<input value={accessToken} onChange={(event) => setAccessToken(event.target.value)} type="password" autoComplete="off" placeholder={server ? "Leave blank to keep the saved token" : ""} /></label>}
    <div className="mcp-form__scopes">{capabilities.map(([key, label]) => <label key={key} className="checkbox-row"><input type="checkbox" checked={allowed[key]} onChange={(event) => setAllowed({ ...allowed, [key]: event.target.checked })} /> Offer tools that {label}</label>)}</div>
    <div className="system-row__actions"><button type="submit" disabled={!name.trim() || !endpoint.trim()}>{server ? "Save changes" : "Add server"}</button>{onCancel && <button type="button" onClick={onCancel}>Cancel</button>}</div>
  </form>;
}
