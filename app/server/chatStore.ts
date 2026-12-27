import type { Collection, Db } from "mongodb";
import { randomUUID } from "node:crypto";
import type { Room } from "../chat/types";

export type ChatRecord = Omit<
  Room,
  "id" | "updatedAt" | "queuedAt" | "mine"
> & {
  _id: string;
  guest: string;
  current: boolean;
  updatedAt: Date;
  queuedAt?: Date;
  queueSince?: Date;
  operations: string[];
  botSince: number;
};

// A single bounded document lets standalone UAT MongoDB atomically publish
// a message, its idempotency key and its state transition, including claims.
export class ChatStore {
  rooms: Collection<ChatRecord>;
  private indexes?: Promise<unknown>;

  constructor(db: Db) {
    this.rooms = db.collection<ChatRecord>("chatRooms");
  }

  async current(guest: string) {
    return this.rooms.findOne({ guest, current: true });
  }

  async open(guest: string, lang: number, previous?: string) {
    await (this.indexes ??= this.rooms
      .createIndexes([
        {
          key: { guest: 1 },
          unique: true,
          partialFilterExpression: { current: true },
        },
        { key: { updatedAt: 1 }, expireAfterSeconds: 30 * 86400 },
        { key: { team: 1, status: 1, queuedAt: 1 } },
      ])
      .catch((error) => {
        this.indexes = undefined;
        throw error;
      }));
    if (previous)
      await this.rooms.updateOne(
        { _id: previous, guest, current: true, status: "CLOSED" },
        { $set: { current: false } },
      );
    const fresh: ChatRecord = {
      _id: randomUUID(),
      guest,
      current: true,
      version: 0,
      status: "BOT",
      team: "tour-support",
      updatedAt: new Date(),
      lang,
      unread: false,
      messages: [],
      operations: [],
      botSince: 0,
    };
    try {
      return (await this.rooms.findOneAndUpdate(
        { guest, current: true },
        { $setOnInsert: fresh },
        { upsert: true, returnDocument: "after" },
      )) as ChatRecord;
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
      const existing = await this.current(guest);
      if (!existing) throw err;
      return existing;
    }
  }

  async change(room: ChatRecord, key: string, patch: Partial<ChatRecord>) {
    if (patch.messages && patch.messages.length > 300) {
      const clipped = patch.messages.length - 300;
      patch.messages = patch.messages.slice(clipped);
      patch.botSince = Math.max(0, (patch.botSince ?? room.botSince) - clipped);
    }
    return this.rooms.findOneAndUpdate(
      {
        _id: room._id,
        guest: room.guest,
        current: true,
        version: room.version,
        status: room.status,
        operations: { $ne: key },
      },
      {
        $set: { ...patch, updatedAt: new Date() },
        $inc: { version: 1 },
        $push: { operations: { $each: [key], $slice: -600 } },
      },
      { returnDocument: "after" },
    );
  }
}
