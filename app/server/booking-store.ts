import { createHash, randomUUID } from "node:crypto";
import type { Db, Collection, ClientSession, Filter } from "mongodb";
import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import { defaultPickups, pickupIdFor } from "../master-data";
import { pickupPaymentPercent } from "../fares";
import { tourRates, tourSlots, tourTimes } from "../tour-catalog";
import {
  amounts,
  bookingLocks,
  BookingFault,
  calculate,
  contactSchema,
  dateSchema,
  dayAfter,
  departureToken,
  minutes,
  refSchema,
  resolvePickup,
  schedule,
  selection,
  selectionSchema,
  slotSchema,
  type BookingPolicy,
  type Channel,
  type Money,
  type Selection,
} from "./booking-rules";

type Quote = {
  _id: string;
  owner: string;
  choice: Selection;
  price: Money;
  channel: Channel;
  configVersion: number;
  expiresAt: Date;
  checkedAt: Date;
  extraRate: number;
  tourName?: string[];
  timing?: ReturnType<typeof tourTimes>;
  pickupSnapshot?: ReturnType<typeof resolvePickup>;
  itineraryHash?: string;
};
type EventName =
  | "BOOKING_CONFIRMED"
  | "BOOKING_CANCELLED"
  | "BOOKING_CHANGED"
  | "CHANGE_REQUESTED"
  | "CHANGE_DECLINED";
type BookingEvent = {
  event: EventName;
  at: Date;
  staffId?: string;
  scheduleVersion: number;
  date: string;
  meetingAt: Date;
  extra: boolean;
  key?: string;
  hash?: string;
};
type Booking = Selection &
  ReturnType<typeof schedule> & {
    kind: "booking";
    ref: string;
    quoteId: string;
    owner: string;
    key: string;
    requestHash: string;
    name: string;
    email: string;
    phone: string;
    locale: "en-GB" | "th-TH";
    notificationLocale: "en-GB" | "th-TH";
    status: "CONFIRMED" | "CANCELLED";
    payment: "UNPAID";
    pickupPaymentPercent?: number;
    emailVerifiedAt?: Date;
    price: Money;
    extraRate: number;
    channel: Channel;
    configVersion: number;
    tourName?: string[];
    planName?: string[];
    pickupPoint?: [number, number];
    scheduleVersion: number;
    locks?: string[];
    events: BookingEvent[];
    createdAt: Date;
    acceptedAt?: Date;
    updatedAt: Date;
    changeRequested?: "cancel" | "reschedule";
    changeReason?: string;
    cancellationReason?: string;
    vehicleId: string;
    conditions: string[];
  };
type Block = {
  kind: "maintenance" | "shared" | "closure";
  id: string;
  date: string;
  trip?: number;
  slot?: Selection["slot"];
  start?: string;
  end?: string;
  locks?: string[];
  staffId: string;
  createdAt: Date;
  releasedAt?: Date;
  releasedBy?: string;
};
export type BookingRecord = Booking & ReturnType<typeof amounts>;
export type BookingFilter = {
  owner?: string;
  ref?: string;
  email?: string;
  status?: string;
};

const demoRates = {
  baseFare: 3000,
  extraFare: 300,
  discount: 10,
  discountEnabled: true,
};
function validateDays(tour: BookingPolicy["tours"][number], days = 1) {
  if (days < (tour.minDays ?? 1))
    throw new BookingFault("MIN_DAYS", { minDays: tour.minDays });
  if (tour.kind === "airport" && days !== 1)
    throw new BookingFault("INVALID", {}, 400);
}
function quotedPrice(
  policy: BookingPolicy,
  choice: Selection,
  channel: Channel,
) {
  const tour = policy.tours[choice.trip];
  const days = choice.days ?? 1;
  validateDays(tour, days);
  const rates = tourRates(policy, tour);
  return calculate(rates, choice.extra, channel, days);
}
function itinerary(policy: BookingPolicy, choice: Selection) {
  const tour = policy.tours[choice.trip];
  const plan = choice.planId
    ? tour.plans?.find((p) => p.id === choice.planId)
    : undefined;
  if (choice.planId && !plan) throw new BookingFault("INVALID", {}, 400);
  const { stops, points } = plan ?? tour;
  return {
    planName: plan?.name,
    itineraryHash: hash([
      tour.name,
      tour.provinceId,
      tour.kind,
      plan?.name,
      stops,
      points,
    ]),
  };
}
const legacyConditions = [
  "Payment pending. Contact the team for payment, changes or cancellation. Expressway and tollway fees, parking, meals and admission are excluded.",
  "ยังไม่ได้ชำระเงิน ติดต่อทีมงานเรื่องชำระเงิน เลื่อน หรือยกเลิก ไม่รวมค่าทางด่วน ค่ามอเตอร์เวย์และโทลล์เวย์ ค่าจอดรถ ค่าอาหารและค่าเข้าชม",
];
const conditions = [
  `Pay ${pickupPaymentPercent}% of the total when your driver picks you up. Expressway and tollway fees, parking, meals and admission are excluded.`,
  `ชำระ ${pickupPaymentPercent}% ของยอดสุทธิเมื่อคนขับมารับ ไม่รวมค่าทางด่วน ค่าโทลล์เวย์ ค่าจอดรถ ค่าอาหารและค่าเข้าชม`,
];
const duplicate = (error: unknown) =>
  (error as { code?: number })?.code === 11000;
const view = (row: Booking): BookingRecord => ({
  ...row,
  ...amounts(row.price),
});
const hash = (value: object) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
function event(
  row: Pick<Booking, "scheduleVersion" | "date" | "meetingAt" | "extra">,
  name: EventName,
  at: Date,
  staffId?: string,
): BookingEvent {
  return {
    event: name,
    at,
    staffId,
    scheduleVersion: row.scheduleVersion,
    date: row.date,
    meetingAt: row.meetingAt,
    extra: row.extra,
  };
}
const notFound = () => new BookingFault("NOT_FOUND", {}, 404);
const run = z.object({
  trip: z.int().nonnegative(),
  date: dateSchema,
  slot: slotSchema.default("morning"),
  closed: z.boolean(),
});
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const blockInput = z.object({
  kind: z.literal("maintenance"),
  date: dateSchema,
  start: time,
  end: time,
  trip: z.int().nonnegative().optional(),
});
const change = z.object({
  ref: refSchema,
  date: dateSchema,
  extra: z.boolean().optional(),
  pickupId: selectionSchema.shape.pickupId,
  pickupAddress: selectionSchema.shape.pickupAddress,
  slot: slotSchema.optional(),
  key: z.uuid(),
  acceptedTotal: z.number().nonnegative().optional(),
});

/**
 * One reservation contains the immutable price, its allocation and the event outbox.
 * A unique multikey index on occupied vehicle minutes prevents conflicting writes,
 * including concurrent writes from different processes on standalone MongoDB.
 * Replica sets also serialize changes through the physical vehicle in a transaction.
 */
export class BookingStore {
  private db: Db;
  private bookings: Collection<Booking>;
  private blocks: Collection<Block>;
  private quotes: Collection<Quote>;
  private policy: () => Promise<BookingPolicy>;
  private now: () => Date;
  private init?: Promise<void>;
  private transactional = false;

  constructor(
    db: Db,
    policy: () => Promise<BookingPolicy>,
    now = () => new Date(),
  ) {
    this.db = db;
    this.bookings = db.collection("reservations");
    this.blocks = db.collection("reservations");
    this.quotes = db.collection("quotes");
    this.policy = policy;
    this.now = now;
  }
  private ready() {
    return (this.init ??= this.prepare().catch((error) => {
      this.init = undefined;
      throw error;
    }));
  }
  private async prepare() {
    await this.db.client.connect();
    const hello = await this.db.command({ hello: 1 });
    this.transactional = !!hello.setName || hello.msg === "isdbgrid";
    await this.bookings.createIndexes([
      { key: { locks: 1 }, unique: true, sparse: true },
      { key: { ref: 1 }, unique: true, sparse: true },
      { key: { quoteId: 1 }, unique: true, sparse: true },
      {
        key: { owner: 1, key: 1 },
        unique: true,
        partialFilterExpression: { kind: "booking" },
      },
      { key: { date: 1, kind: 1 } },
      { key: { id: 1 }, unique: true, sparse: true },
    ]);
    await this.quotes.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    if (this.transactional)
      await this.db
        .collection<{ _id: string; scheduleVersion: number }>("vehicles")
        .updateOne(
          { _id: "car1" },
          { $setOnInsert: { scheduleVersion: 0 } },
          { upsert: true },
        );
    const migrations = this.db.collection<{ _id: string; completedAt: Date }>(
      "migrations",
    );
    const migration = { _id: "bookings-to-reservations-v1" };
    if (
      await migrations.findOne({
        _id: { $in: [migration._id, "uatBookings-to-uatReservations-v1"] },
      })
    )
      return;
    // Keep the original data and its unique date index intact. Import only missing
    // references so a restart cannot overwrite subsequent edits or cancellations.
    for await (const old of this.db.collection("bookings").find({})) {
      const choice = selection({
        trip: old.trip,
        date: old.date,
        extra: old.extra,
        count: old.count,
      });
      const price = calculate(demoRates, choice.extra, "WEB");
      price.total = Math.round(old.total * 100);
      price.discount = price.subtotal - price.total;
      const locale = old.locale === "th-TH" ? "th-TH" : "en-GB";
      const active = old.status !== "CANCELLED";
      const row: Booking = {
        ...choice,
        ...schedule(choice),
        kind: "booking",
        ref: old.ref,
        owner: old.owner,
        key: old.key,
        quoteId: "legacy-" + old.ref,
        requestHash: "legacy",
        name: "",
        email: String(old.email).toLowerCase(),
        phone: "",
        locale,
        notificationLocale: locale,
        status: active ? "CONFIRMED" : "CANCELLED",
        payment: "UNPAID",
        price,
        extraRate: 30000,
        channel: "WEB",
        configVersion: 0,
        scheduleVersion: 1,
        ...(active ? { locks: bookingLocks(choice) } : {}),
        events: [],
        createdAt: old.createdAt,
        updatedAt: old.createdAt,
        vehicleId: "car1",
        conditions: legacyConditions,
      };
      if (active)
        row.events.push(event(row, "BOOKING_CONFIRMED", row.createdAt));
      const imported = await this.bookings
        .updateOne({ ref: row.ref }, { $setOnInsert: row }, { upsert: true })
        .catch(async (error) => {
          // A concurrent importer may win any of the reservation's unique indexes.
          if (
            !duplicate(error) ||
            !(await this.bookings.findOne({
              ref: row.ref,
              quoteId: row.quoteId,
              owner: row.owner,
              key: row.key,
            }))
          )
            throw error;
          return { upsertedCount: 0 };
        });
      if (active && !imported.upsertedCount) {
        await this.bookings.updateOne(
          {
            ref: row.ref,
            requestHash: "legacy",
            status: "CONFIRMED",
            scheduleVersion: 1,
            "events.event": { $ne: "BOOKING_CONFIRMED" },
          },
          { $push: { events: row.events[0] } },
        );
      }
    }
    // Publish completion only after the cursor and every repair have succeeded.
    await migrations.updateOne(
      migration,
      { $setOnInsert: { completedAt: this.now() } },
      { upsert: true },
    );
  }
  private async write<T>(
    work: (session?: ClientSession) => Promise<T>,
  ): Promise<T> {
    if (!this.transactional) return work();
    return this.db.client.withSession((session) =>
      session.withTransaction(async () => {
        await this.db
          .collection<{ _id: string; scheduleVersion: number }>("vehicles")
          .updateOne(
            { _id: "car1" },
            { $inc: { scheduleVersion: 1 } },
            { session },
          );
        return work(session);
      }),
    );
  }
  async rows(filter: BookingFilter = {}, granted: string[] = []) {
    await this.ready();
    const { owner, status, ...rest } = filter;
    const query: Filter<Booking> = { kind: "booking", ...rest };
    if (status) query.status = z.enum(["CONFIRMED", "CANCELLED"]).parse(status);
    if (owner !== undefined) query.$or = [{ owner }, { ref: { $in: granted } }];
    return (
      await this.bookings
        .find(query, { projection: { _id: 0, locks: 0 } })
        .sort({ date: 1 })
        .toArray()
    ).map(view);
  }
  async operations() {
    await this.ready();
    const active = await this.blocks
      .find(
        {
          kind: { $in: ["closure", "maintenance", "shared"] },
          releasedAt: { $exists: false },
        },
        { projection: { locks: 0, _id: 0 } },
      )
      .sort({ date: 1 })
      .toArray();
    const policy = await this.policy();
    const tours = policy.tours.map(
      ({
        name,
        active,
        departures,
        durationMinutes,
        maxPassengers,
        minDays,
        kind,
        plans,
      }) => ({
        name,
        active,
        departures,
        durationMinutes,
        maxPassengers,
        minDays,
        kind,
        plans,
      }),
    );
    return {
      pickups: policy.pickups ?? defaultPickups,
      rows: await this.rows(),
      tours,
      blocks: active.filter((b) => b.kind !== "closure"),
      closures: active.filter((b) => b.kind === "closure"),
    };
  }
  private async calendar(day: string, exclude?: string) {
    return this.db
      .collection("reservations")
      .find(
        {
          date: { $gte: dayAfter(day, -6), $lte: dayAfter(day, 36) },
          locks: { $exists: true },
          ...(exclude ? { ref: { $ne: exclude } } : {}),
        },
        {
          projection: {
            _id: 0,
            kind: 1,
            trip: 1,
            slot: 1,
            date: 1,
            days: 1,
            start: 1,
            end: 1,
          },
        },
      )
      .toArray();
  }
  // One calendar lookup for all cards with the same travel day and slot.
  async availabilityBatch(input: unknown) {
    const { trips, ...options } = z
      .object({
        trips: z.array(z.int().min(0).max(99)).min(1).max(100),
        date: dateSchema,
        count: z.int().min(1).max(4),
        slot: slotSchema,
        extra: z.boolean(),
        service: z.literal("private"),
      })
      .parse(input);
    if (new Set(trips).size !== trips.length)
      throw new BookingFault("INVALID", {}, 400);
    await this.ready();
    const [policy, busy] = await Promise.all([
      this.policy(),
      this.calendar(options.date),
    ]);
    return {
      rows: await Promise.all(
        trips.map(async (trip) => {
          const choice = {
            trip,
            ...options,
            children: 0,
            days: policy.tours[trip]?.minDays ?? 1,
          };
          if (options.count > (policy.tours[trip]?.maxPassengers ?? 4))
            return { date: options.date, status: "CAPACITY", available: false };
          return {
            date: options.date,
            ...(await this.availability(choice, policy, undefined, busy)),
          };
        }),
      ),
    };
  }
  private async availability(
    choice: Selection,
    policy: BookingPolicy,
    exclude?: string,
    calendar?: Awaited<ReturnType<BookingStore["calendar"]>>,
  ) {
    const tour = policy.tours[choice.trip];
    if (
      !tour?.active ||
      tour.archived ||
      !tourSlots(tour).includes(choice.slot)
    )
      return { status: "CLOSED", available: false };
    if (choice.count > (tour.maxPassengers ?? 4))
      throw new BookingFault("CAPACITY", { capacity: tour.maxPassengers ?? 4 });
    const now = this.now();
    const busy = calendar ?? (await this.calendar(choice.date, exclude));
    const dayState = (date: string) => {
      const { cutoffAt, start, end } = schedule({ ...choice, date }, tour);
      if (
        now >= cutoffAt ||
        busy.some(
          (b) =>
            b.date === date &&
            b.kind === "closure" &&
            b.trip === choice.trip &&
            b.slot === choice.slot,
        )
      )
        return "CLOSED";
      if (
        busy.some(
          (b) =>
            b.date <= date &&
            dayAfter(b.date, (b.days ?? 1) - 1) >= date &&
            b.kind !== "closure" &&
            ((b.start < end && b.end > start) ||
              (b.kind === "booking" &&
                b.trip === choice.trip &&
                b.slot === choice.slot)),
        )
      )
        return "SOLD_OUT";
      return "OK";
    };
    function state(date: string) {
      for (let i = 0; i < (choice.days ?? 1); i++) {
        const status = dayState(dayAfter(date, i));
        if (status !== "OK") return status;
      }
      return "OK";
    }
    const status = state(choice.date);
    if (status === "OK") return { status, available: true };
    for (let i = 1; i <= 30; i++) {
      const date = dayAfter(choice.date, i);
      if (state(date) === "OK")
        return { status, available: false, alternativeDate: date };
    }
    return { status, available: false };
  }
  async quote(owner: string | null, input: unknown, channel: Channel = "WEB") {
    const choice = selection(input);
    await this.ready();
    const policy = await this.policy();
    const checkedAt = this.now();
    const dates = { date: choice.date, checkedAt };
    if (!policy.tours[choice.trip]) throw new BookingFault("INVALID", {}, 400);
    const tour = policy.tours[choice.trip];
    choice.days ??= tour.minDays ?? 1;
    if (tour.kind === "airport") choice.largeBags ??= 0;
    else if (choice.largeBags !== undefined)
      throw new BookingFault("INVALID", {}, 400);
    const price = quotedPrice(policy, choice, channel);
    const pickupSnapshot = owner ? resolvePickup(policy, choice) : undefined;
    const { planName, itineraryHash } = itinerary(policy, choice);
    const state = await this.availability(choice, policy);
    const data = {
      ...dates,
      ...state,
      ...amounts(price),
      ...schedule(choice, tour),
      ...pickupSnapshot,
      days: choice.days,
      largeBags: choice.largeBags,
      planName,
      configVersion: policy.version,
    };
    if (!owner || !state.available) return data;
    const quoteId = randomUUID();
    const expiresAt = new Date(
      Math.min(+data.cutoffAt, +checkedAt + policy.quoteMinutes * 60000),
    );
    await this.quotes.insertOne({
      _id: quoteId,
      owner,
      choice,
      price,
      channel,
      configVersion: policy.version,
      checkedAt,
      expiresAt,
      extraRate: Math.round(policy.extraFare * 100),
      tourName: tour.name,
      timing: tourTimes(choice.slot, tour),
      pickupSnapshot,
      itineraryHash,
    });
    return { ...data, quoteId, expiresAt };
  }
  private async replay(
    owner: string,
    key: string,
    quoteId: string,
    requestHash: string,
  ) {
    const existing = await this.bookings.findOne({
      kind: "booking",
      owner,
      $or: [{ key }, { quoteId }],
    });
    if (!existing) return null;
    if (existing.key !== key) throw new BookingFault("QUOTE_USED");
    if (existing.requestHash !== requestHash)
      throw new BookingFault("KEY_REUSED");
    return view(existing);
  }
  async book(
    owner: string,
    input: unknown,
    channel: Channel,
    staffId?: string,
  ): Promise<BookingRecord> {
    const form = contactSchema.parse(input);
    const { key, quoteId, name, email, phone, locale } = form;
    const fields = input as Record<string, unknown>;
    // Keep the original 7-field signature for retries of legacy bookings.
    const keys = Object.keys(selectionSchema.shape);
    const options = keys.slice(0, 7).map((field) => fields[field]);
    for (const key of keys.slice(7))
      if (key in fields) options.push([key, fields[key]]);
    const requestHash = hash({ channel, ...form, options });
    await this.ready();
    const replay = () => this.replay(owner, key, quoteId, requestHash);
    const previous = await replay();
    if (previous) return previous;
    const quote = await this.quotes.findOne({ _id: quoteId, owner, channel });
    if (!quote || this.now() >= quote.expiresAt)
      throw new BookingFault("QUOTE_EXPIRED");
    const { choice, price, configVersion, extraRate, tourName } = quote;
    if (
      keys.some(
        (k) => k in fields && fields[k] !== choice[k as keyof Selection],
      )
    )
      throw new BookingFault("INVALID", {}, 400);
    const current = await this.policy();
    const tour = current.tours[choice.trip];
    if (!tour?.active || tour.archived) throw new BookingFault("CLOSED");
    const latest = quotedPrice(current, choice, channel);
    const pickup = resolvePickup(current, choice);
    const { planName, itineraryHash } = itinerary(current, choice);
    const previousTimes = quote.timing ?? tourTimes(choice.slot);
    const timing = tourTimes(choice.slot, tour);
    if (
      (quote.pickupSnapshot &&
        !isDeepStrictEqual(quote.pickupSnapshot, pickup)) ||
      (quote.itineraryHash && quote.itineraryHash !== itineraryHash) ||
      previousTimes.meetTime !== timing.meetTime ||
      previousTimes.departureTime !== timing.departureTime ||
      previousTimes.returnTime !== timing.returnTime ||
      price.bps !== latest.bps ||
      price.base !== latest.base ||
      price.pickup !== latest.pickup
    )
      throw new BookingFault("PRICE_CHANGED", {
        previousTotal: price.total / 100,
        total: latest.total / 100,
      });
    const state = await this.availability(choice, current);
    if (!state.available) {
      const raced = await replay();
      if (raced) return raced;
      throw new BookingFault(state.status, state);
    }
    const now = this.now();
    const ref =
      "TTB-" + randomUUID().replaceAll("-", "").slice(0, 14).toUpperCase();
    const row: Booking = {
      ...choice,
      ...schedule(choice, tour),
      ...pickup,
      planName,
      kind: "booking",
      ref,
      owner,
      quoteId,
      key,
      requestHash,
      name,
      email,
      phone,
      locale,
      notificationLocale: locale,
      status: "CONFIRMED",
      payment: "UNPAID",
      pickupPaymentPercent,
      price,
      extraRate,
      channel,
      configVersion,
      scheduleVersion: 1,
      locks: bookingLocks(choice, tour),
      events: [],
      createdAt: now,
      acceptedAt: now,
      updatedAt: now,
      vehicleId: "car1",
      conditions,
      tourName,
    };
    row.events.push(event(row, "BOOKING_CONFIRMED", now, staffId));
    try {
      await this.write(async (session) => {
        if (this.now() >= quote.expiresAt)
          throw new BookingFault("QUOTE_EXPIRED");
        await this.bookings.insertOne(row, { session });
      });
      return view(row);
    } catch (error) {
      if (!duplicate(error)) throw error;
      const raced = await replay();
      if (raced) return raced;
      const after = await this.availability(choice, current);
      throw new BookingFault(
        after.available ? "SOLD_OUT" : after.status,
        after,
      );
    }
  }
  async departure(input: unknown, staffId: string) {
    const { trip, date, slot, closed } = run.parse(input);
    await this.ready();
    const tour = (await this.policy()).tours[trip];
    if (!tour || (closed && !tourSlots(tour).includes(slot)))
      throw new BookingFault("INVALID", {}, 400);
    const selector = {
      kind: "closure" as const,
      date,
      trip,
      slot,
      releasedAt: { $exists: false },
    };
    try {
      await this.write(async (session) => {
        if (closed)
          await this.blocks.updateOne(
            selector,
            {
              $setOnInsert: {
                kind: "closure",
                date,
                trip,
                slot,
                id: randomUUID(),
                staffId,
                createdAt: this.now(),
                locks: [departureToken({ trip, date, slot })],
              },
            },
            { upsert: true, session },
          );
        else
          await this.blocks.updateOne(
            selector,
            {
              $set: { releasedAt: this.now(), releasedBy: staffId },
              $unset: { locks: 1 },
            },
            { session },
          );
      });
    } catch (error) {
      if (!duplicate(error)) throw error;
      if (!(await this.blocks.findOne(selector)))
        throw new BookingFault("SOLD_OUT");
    }
    return { ok: true };
  }
  async block(input: unknown, staffId: string) {
    const item = blockInput.parse(input);
    const locks = minutes(item.date, item.start, item.end);
    await this.ready();
    if (item.trip !== undefined && !(await this.policy()).tours[item.trip])
      throw new BookingFault("INVALID", {}, 400);
    if (
      item.date + "T" + item.end <=
      new Date(+this.now() + 7 * 3600000).toISOString().slice(0, 16)
    )
      throw new BookingFault("CLOSED");
    const id = randomUUID();
    try {
      await this.write((session) =>
        this.blocks.insertOne(
          { ...item, locks, id, createdAt: this.now(), staffId },
          { session },
        ),
      );
      return { id };
    } catch (error) {
      if (duplicate(error)) throw new BookingFault("SOLD_OUT");
      throw error;
    }
  }
  async unblock(value: unknown, staffId: string) {
    const id = z.uuid().parse(value);
    await this.ready();
    await this.write((session) =>
      this.blocks.updateOne(
        {
          id,
          kind: { $in: ["maintenance", "shared"] },
          releasedAt: { $exists: false },
        },
        {
          $set: { releasedAt: this.now(), releasedBy: staffId },
          $unset: { locks: 1 },
        },
        { session },
      ),
    );
    return { ok: true };
  }
  private async byRef(value: unknown) {
    const ref = refSchema.parse(value);
    await this.ready();
    const row = await this.bookings.findOne({ kind: "booking", ref });
    if (!row) throw notFound();
    return row;
  }
  async cancel(value: unknown, staffId: string, reason: unknown = "") {
    const cancellationReason = z.string().trim().max(1000).parse(reason);
    const prior = await this.byRef(value);
    if (prior.status === "CANCELLED") return view(prior);
    const now = this.now();
    const scheduleVersion = prior.scheduleVersion + 1;
    const row = await this.write((session) =>
      this.bookings.findOneAndUpdate(
        {
          ref: prior.ref,
          status: "CONFIRMED",
          scheduleVersion: prior.scheduleVersion,
        },
        {
          $set: {
            status: "CANCELLED",
            scheduleVersion,
            updatedAt: now,
            cancellationReason,
          },
          $unset: { locks: 1, changeRequested: 1, changeReason: 1 },
          $push: {
            events: event(
              { ...prior, scheduleVersion },
              "BOOKING_CANCELLED",
              now,
              staffId,
            ),
          },
        },
        { session, returnDocument: "after" },
      ),
    );
    const result = row ?? (await this.byRef(prior.ref));
    if (result.status !== "CANCELLED") throw new BookingFault("STALE");
    return view(result);
  }
  async reschedule(input: unknown, staffId: string) {
    const move = change.parse(input);
    const prior = await this.byRef(move.ref);
    const requestHash = hash(move);
    const replay = (row: Booking) => {
      const found = row.events.find((e) => e.key === move.key);
      if (found && found.hash !== requestHash)
        throw new BookingFault("KEY_REUSED");
      return !!found;
    };
    if (replay(prior)) return view(prior);
    if (prior.status !== "CONFIRMED") throw new BookingFault("CLOSED");
    const choice = selection({
      ...prior,
      ...move,
      extra: move.extra ?? prior.extra,
      pickupId:
        move.pickupId ??
        (move.extra === undefined
          ? pickupIdFor(prior)
          : pickupIdFor({ extra: move.extra })),
      pickupAddress:
        move.pickupAddress ??
        (move.pickupId === undefined && move.extra === undefined
          ? prior.pickupAddress
          : undefined),
      slot: move.slot ?? prior.slot,
    });
    if (
      choice.date === prior.date &&
      choice.extra === prior.extra &&
      pickupIdFor(choice) === pickupIdFor(prior) &&
      choice.pickupAddress === prior.pickupAddress &&
      choice.slot === prior.slot
    )
      throw new BookingFault("UNCHANGED");
    const policy = await this.policy();
    const tour = policy.tours[choice.trip];
    if (!tour?.active || tour.archived) throw new BookingFault("CLOSED");
    validateDays(tour, choice.days);
    const pickup = resolvePickup(policy, choice);
    const state = await this.availability(choice, policy, prior.ref);
    if (!state.available) throw new BookingFault(state.status, state);
    const price =
      choice.extra === prior.extra
        ? prior.price
        : calculate(
            {
              baseFare: prior.price.base / 100,
              extraFare: prior.extraRate / 100,
              discount: prior.price.bps / 100,
              discountEnabled: true,
            },
            choice.extra,
            prior.channel,
          );
    if (
      prior.price.total !== price.total &&
      move.acceptedTotal !== price.total / 100
    )
      throw new BookingFault("PRICE_CHANGED", {
        previousTotal: prior.price.total / 100,
        total: price.total / 100,
      });
    const now = this.now();
    const updated = {
      ...choice,
      ...schedule(choice, tour),
      pickupPoint: pickup.pickupPoint,
      pickup: pickup.pickup,
      pickupId: pickup.pickupId,
      price,
      locks: bookingLocks(choice, tour),
      scheduleVersion: prior.scheduleVersion + 1,
      updatedAt: now,
    };
    const changed = {
      ...event(updated, "BOOKING_CHANGED", now, staffId),
      key: move.key,
      hash: requestHash,
    };
    try {
      const row = await this.write((session) =>
        this.bookings.findOneAndUpdate(
          {
            ref: prior.ref,
            status: "CONFIRMED",
            scheduleVersion: prior.scheduleVersion,
          },
          {
            $set: updated,
            $unset: { changeRequested: 1, changeReason: 1 },
            $push: { events: changed },
          },
          { session, returnDocument: "after" },
        ),
      );
      if (row) return view(row);
      const latest = await this.byRef(prior.ref);
      if (replay(latest)) return view(latest);
      throw new BookingFault("STALE");
    } catch (error) {
      if (duplicate(error)) throw new BookingFault("SOLD_OUT");
      throw error;
    }
  }
  async requestChange(authorized: BookingRecord, input: unknown) {
    const { request, reason } = z
      .object({
        request: z.enum(["cancel", "reschedule"]),
        reason: z.string().trim().max(1000).default(""),
      })
      .parse(input);
    const result = await this.bookings.updateOne(
      {
        ref: authorized.ref,
        status: "CONFIRMED",
        scheduleVersion: authorized.scheduleVersion,
        changeRequested: { $exists: false },
      },
      {
        $set: { changeRequested: request, changeReason: reason },
        $push: { events: event(authorized, "CHANGE_REQUESTED", this.now()) },
      },
    );
    if (!result.modifiedCount) {
      const latest = await this.byRef(authorized.ref);
      if (
        latest.scheduleVersion !== authorized.scheduleVersion ||
        latest.changeRequested !== request ||
        latest.changeReason !== reason
      )
        throw new BookingFault("STALE");
    }
    return { ok: true };
  }
  async decline(value: unknown, staffId: string) {
    const prior = await this.byRef(value);
    await this.bookings.updateOne(
      {
        ref: prior.ref,
        scheduleVersion: prior.scheduleVersion,
        changeRequested: { $exists: true },
      },
      {
        $unset: { changeRequested: 1, changeReason: 1 },
        $push: { events: event(prior, "CHANGE_DECLINED", this.now(), staffId) },
      },
    );
    return { ok: true };
  }
  async notificationLocale(authorized: BookingRecord, value: unknown) {
    const locale = contactSchema.shape.locale.parse(value);
    const row = await this.bookings.findOneAndUpdate(
      { ref: authorized.ref, status: "CONFIRMED" },
      { $set: { locale, notificationLocale: locale } },
      { returnDocument: "after" },
    );
    if (!row) throw new BookingFault("CLOSED");
    return view(row);
  }
  async verifyEmail(authorized: BookingRecord, email: string) {
    const result = await this.bookings.updateOne(
      { ref: authorized.ref, email: authorized.email },
      {
        $set: {
          email: z.email().parse(email.toLowerCase()),
          emailVerifiedAt: this.now(),
        },
      },
    );
    if (!result.matchedCount) throw new BookingFault("STALE");
  }
}
