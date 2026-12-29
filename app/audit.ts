export const fileOperations = [
  "customers.xlsx",
  "customers.pdf",
  "customers.csv",
  "master.provinces.import",
  "master.pickups.import",
  "master.provinces.template",
  "master.pickups.template",
] as const;
export const outcomes = [
  "started",
  "completed",
  "failed",
  "cancelled",
] as const;
export type FileOperation = (typeof fileOperations)[number];
export type Outcome = (typeof outcomes)[number];

export type AuditRow = {
  _id: string;
  actor: string;
  action: string;
  target?: string;
  createdAt: string;
  outcome?: Outcome;
  count?: number;
  requestId?: string;
  source?: "browser" | "server";
  code?: string;
};

export type AuditPage = { items: AuditRow[]; page: number; more: boolean };
