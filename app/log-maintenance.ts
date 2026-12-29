export const logKinds = ["audit", "email"] as const;
export type LogKind = (typeof logKinds)[number];

export type LogPreview = {
  total: number;
  count: number;
  bytes: number;
};

export type LogBackup = LogPreview & {
  content: string;
  filename: string;
  token: string;
};

export type LogResult = { deleted: number; remaining: number };
