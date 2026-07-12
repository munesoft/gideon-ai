export class ApprovalGrantStore {
  private readonly grants = new Map<string, string>();
  grant(signature: string, revision: string): void { this.grants.set(signature, revision); }
  consume(signature: string): string | undefined { const value = this.grants.get(signature); this.grants.delete(signature); return value; }
  revokeRequest(requestId: string): void { for (const signature of this.grants.keys()) if (signature.startsWith(`${requestId}:`)) this.grants.delete(signature); }
  get size(): number { return this.grants.size; }
}
