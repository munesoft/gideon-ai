export type RendererIncidentKind = "render" | "unhandled-error" | "unhandled-rejection";

export type RendererIncident = {
  id: string;
  kind: RendererIncidentKind;
  occurredAt: string;
};

export function createRendererIncident(
  kind: RendererIncidentKind,
  idFactory: () => string = () => crypto.randomUUID(),
  now: () => Date = () => new Date(),
): RendererIncident {
  const compactId = idFactory().replace(/[^a-zA-Z0-9]/g, "").slice(0, 10).toUpperCase();
  return {
    id: `GDN-${compactId || "UNKNOWN"}`,
    kind,
    occurredAt: now().toISOString(),
  };
}

export function publicIncidentSummary(incident: RendererIncident): string {
  return `${incident.id} · ${incident.kind} · ${incident.occurredAt}`;
}
