import type { Message, Room } from "../chat/types";

export function queueState(
  date: Date,
  online: boolean,
  closedDates: string[] = [],
) {
  const local = new Date(date.getTime() + 7 * 3_600_000);
  const hour = local.getUTCHours();
  return online &&
    hour >= 8 &&
    hour < 20 &&
    !closedDates.includes(local.toISOString().slice(0, 10))
    ? "WAITING"
    : "OFFLINE";
}

type Agent = { id: string; role: string };
type Assignment = Pick<Room, "status" | "team" | "assignee">;

export function canAct(agent: Agent, room: Assignment, op: string) {
  if (
    agent.role !== "admin" &&
    (agent.role !== "staff" || room.team !== "tour-support")
  )
    return false;
  if (op === "claim")
    return (
      (room.status === "WAITING" || room.status === "OFFLINE") && !room.assignee
    );
  if (room.status !== "HUMAN") return false;
  if (op === "transfer" && agent.role === "admin") return true;
  return (
    room.assignee === agent.id && ["reply", "transfer", "close"].includes(op)
  );
}

export function staffHistory(messages: Message[]) {
  return messages.filter((message) => message.visible);
}
