import { z } from "zod";
import type { CustomerHistory, CustomerReport } from "../customers";
import { db } from "./db";
import { current } from "./settings";

const bookings = db.collection("reservations");
const pageSize = 20;
const pageNumber = z.int().min(1).max(1_000_000).default(1);
const day = z.union([z.iso.date(), z.literal("")]).optional();
const filters = z
  .object({
    page: pageNumber,
    export: z.boolean().optional(),
    search: z.string().trim().max(254).default(""),
    from: day,
    to: day,
  })
  .refine(({ from, to }) => !from || !to || from <= to);
const historyFilters = z.object({
  page: pageNumber,
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
});
const scope = {
  kind: "booking",
  status: { $in: ["CONFIRMED", "CANCELLED"] },
  email: { $type: "string" },
};
const emailKey = { $toLower: { $trim: { input: "$email" } } };
const latest = { createdAt: -1, ref: -1 };
const options = { maxTimeMS: 8000, allowDiskUse: false };
const midnight = (date: string) => new Date(date + "T00:00:00+07:00");
const confirmed = { $eq: ["$status", "CONFIRMED"] };
const confirmedSum = (value: string | number) => ({
  $sum: { $cond: [confirmed, value, 0] },
});
const totals = {
  confirmed: confirmedSum(1),
  cancelled: { $sum: { $cond: [confirmed, 0, 1] } },
  passengers: confirmedSum("$count"),
  satang: confirmedSum("$price.total"),
};
const slice = (page: number, size = pageSize) => [
  { $skip: (page - 1) * size },
  { $limit: size },
];

// Search within the date range, then retain every booking of a matching email.
// Use literal substrings rather than accepting regular expressions or Mongo paths.
function searchCustomers(search: string) {
  if (!search) return [];
  const contains = ["$email", "$name", "$phone", "$ref"].map((field) => ({
    $gte: [
      { $indexOfCP: [{ $toLower: field }, { $literal: search.toLowerCase() }] },
      0,
    ],
  }));
  return [
    {
      $setWindowFields: {
        partitionBy: "$email",
        output: { matched: { $max: { $or: contains } } },
      },
    },
    { $match: { matched: true } },
  ];
}

type Summary = CustomerReport["summary"];
type ReportRows = {
  items: CustomerReport["items"];
  totals: (Omit<Summary, "popular" | "value"> & { satang: number })[];
  popular: Summary["popular"];
};

// Prefer the booking snapshot. Older reservations only carried the tour ID.
function label(names: string[] | undefined, fallback: string[]) {
  return [names?.[0] || fallback[0], names?.[1] || fallback[1]];
}
async function tourLabels(snapshots: (string[] | undefined)[]) {
  const tours = snapshots.some((name) => !name?.[0] || !name?.[1])
    ? (await current()).values.tours
    : [];
  return (trip: number, names?: string[]) =>
    label(
      names,
      tours[trip]?.name ?? ["Tour " + (trip + 1), "ทัวร์ " + (trip + 1)],
    );
}

export async function customers(input: unknown): Promise<CustomerReport> {
  const { page, from, to, search, export: exporting } = filters.parse(input);
  const size = exporting ? 500 : pageSize;
  const createdAt = {
    ...(from ? { $gte: midnight(from) } : {}),
    ...(to ? { $lt: new Date(+midnight(to) + 86400000) } : {}),
  };
  const [report] = await bookings
    .aggregate<ReportRows>(
      [
        { $match: { ...scope, ...(from || to ? { createdAt } : {}) } },
        {
          $project: {
            _id: 0,
            email: emailKey,
            name: 1,
            phone: 1,
            locale: 1,
            createdAt: 1,
            ref: 1,
            channel: 1,
            status: 1,
            count: 1,
            trip: 1,
            tourName: 1,
            "price.total": 1,
          },
        },
        { $match: { email: { $ne: "" } } },
        ...searchCustomers(search),
        {
          $facet: {
            items: [
              {
                $group: {
                  _id: "$email",
                  latest: {
                    $top: {
                      sortBy: latest,
                      output: {
                        name: "$name",
                        phone: "$phone",
                        locale: "$locale",
                      },
                    },
                  },
                  firstBookedAt: { $min: "$createdAt" },
                  lastBookedAt: { $max: "$createdAt" },
                  ...totals,
                },
              },
              { $sort: { lastBookedAt: -1, _id: 1 } },
              ...slice(page, size),
              {
                $project: {
                  _id: 0,
                  email: "$_id",
                  name: { $ifNull: ["$latest.name", ""] },
                  phone: { $ifNull: ["$latest.phone", ""] },
                  locale: { $ifNull: ["$latest.locale", "en-GB"] },
                  firstBookedAt: { $dateToString: { date: "$firstBookedAt" } },
                  lastBookedAt: { $dateToString: { date: "$lastBookedAt" } },
                  confirmed: 1,
                  cancelled: 1,
                  passengers: 1,
                  value: { $divide: ["$satang", 100] },
                },
              },
            ],
            totals: [
              {
                $group: {
                  _id: "$email",
                  ...totals,
                  admin: {
                    $sum: {
                      $cond: [
                        { $and: [confirmed, { $eq: ["$channel", "ADMIN"] }] },
                        1,
                        0,
                      ],
                    },
                  },
                },
              },
              {
                $group: {
                  _id: null,
                  customers: { $sum: 1 },
                  repeat: {
                    $sum: { $cond: [{ $gte: ["$confirmed", 2] }, 1, 0] },
                  },
                  confirmed: { $sum: "$confirmed" },
                  cancelled: { $sum: "$cancelled" },
                  passengers: { $sum: "$passengers" },
                  satang: { $sum: "$satang" },
                  admin: { $sum: "$admin" },
                  web: { $sum: { $subtract: ["$confirmed", "$admin"] } },
                },
              },
            ],
            popular: [
              { $match: { status: "CONFIRMED" } },
              {
                $group: {
                  _id: "$trip",
                  name: { $top: { sortBy: latest, output: "$tourName" } },
                  bookings: { $sum: 1 },
                },
              },
              { $sort: { bookings: -1, _id: 1 } },
              { $limit: 5 },
              { $project: { _id: 0, trip: "$_id", bookings: 1, name: 1 } },
            ],
          },
        },
      ],
      options,
    )
    .toArray();
  const names = await tourLabels(report.popular.map((row) => row.name));
  const summary = report.totals[0];
  return {
    page,
    pageSize: size,
    items: report.items,
    summary: {
      customers: summary?.customers ?? 0,
      repeat: summary?.repeat ?? 0,
      confirmed: summary?.confirmed ?? 0,
      cancelled: summary?.cancelled ?? 0,
      passengers: summary?.passengers ?? 0,
      value: (summary?.satang ?? 0) / 100,
      admin: summary?.admin ?? 0,
      web: summary?.web ?? 0,
      popular: report.popular.map((row) => ({
        ...row,
        name: names(row.trip, row.name),
      })),
    },
  };
}

export async function customerHistory(
  input: unknown,
): Promise<CustomerHistory> {
  const { email, page } = historyFilters.parse(input);
  const [history] = await bookings
    .aggregate<{ items: CustomerHistory["items"]; count: { total: number }[] }>(
      [
        {
          $match: { ...scope, $expr: { $eq: [emailKey, { $literal: email }] } },
        },
        {
          $facet: {
            count: [{ $count: "total" }],
            items: [
              { $sort: latest },
              ...slice(page),
              {
                $project: {
                  _id: 0,
                  ref: 1,
                  createdAt: { $dateToString: { date: "$createdAt" } },
                  date: 1,
                  days: { $ifNull: ["$days", 1] },
                  trip: 1,
                  tourName: 1,
                  planName: 1,
                  count: 1,
                  children: { $ifNull: ["$children", 0] },
                  channel: { $ifNull: ["$channel", "WEB"] },
                  status: 1,
                  total: { $divide: ["$price.total", 100] },
                },
              },
            ],
          },
        },
      ],
      options,
    )
    .toArray();
  const names = await tourLabels(history.items.map((row) => row.tourName));
  const items = history.items.map(({ tourName, planName, ...row }) => ({
    ...row,
    tourName: names(row.trip, tourName),
    ...(planName
      ? { planName: label(planName, ["Alternative itinerary", "แผนสำรอง"]) }
      : {}),
  }));
  return { page, pageSize, total: history.count[0]?.total ?? 0, items };
}
