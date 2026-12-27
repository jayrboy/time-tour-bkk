import type { Choice } from "../passenger/model";
export type { Choice };

export type Reply = {
  text: string;
  lang: number;
  choice: Choice;
  handoff?: boolean;
  tours?: { trip: number; name: string }[];
  departures?: {
    slot: Choice["slot"];
    meetTime: string;
    departureTime: string;
    returnTime: string;
  }[];
  card?: {
    subtotal: number;
    discountPercent: number;
    discountAmount: number;
    total: number;
    checkedAt: string;
  };
};

export type Message = {
  id: string;
  by: "guest" | "AI" | "staff";
  text: string;
  time: string;
  visible: boolean;
  name?: string;
  reply?: Reply;
};

export type Status = "BOT" | "WAITING" | "OFFLINE" | "HUMAN" | "CLOSED";
export type Team = "tour-support" | "supervisor";
export type Room = {
  id: string;
  version: number;
  lang: number;
  messages: Message[];
  status: Status;
  team: Team;
  assignee?: string;
  mine?: boolean;
  unread: boolean;
  escalated?: boolean;
  context?: string;
  transferReason?: string;
  updatedAt: string;
  queuedAt?: string;
};

export type Snapshot = { room: Room | null; ai: boolean; chat: boolean };
export type Queue = { rooms: Room[]; admin: boolean; chat: boolean };
