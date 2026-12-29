import type { FileOperation, Outcome } from "../audit";
import { api } from "./client";

// Keep files, contact details and filter text entirely out of the event payload.
export function fileAudit(operation: FileOperation) {
  const requestId = crypto.randomUUID();
  async function record(outcome: Outcome, count: number) {
    try {
      await api("auditFile", { operation, requestId, outcome, count });
      return true;
    } catch {
      return false;
    }
  }
  return Object.assign(record, { requestId });
}
