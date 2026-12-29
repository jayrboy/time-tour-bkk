import { cookies } from "next/headers";
import { Suspense } from "react";
import { getPublicConfig } from "./server/settings";
import Passenger from "./passenger/Passenger";
import { firstDeparture, validDay } from "./passenger/model";

type Query = Promise<Record<string, string | string[] | undefined>>;
export default function Home({ searchParams }: { searchParams: Query }) {
  return (
    <Suspense fallback={<div className="tt-loading">TimeTourBKK</div>}>
      <PassengerPage query={searchParams} />
    </Suspense>
  );
}
async function PassengerPage({ query }: { query: Query }) {
  const [params, jar] = await Promise.all([query, cookies()]);
  const config = await getPublicConfig();
  const language =
    params.lang === "en" || params.lang === "th"
      ? params.lang
      : jar.get("language")?.value;
  const requestedTrip = Number(params.trip);
  const trip =
    Number.isInteger(requestedTrip) && config.tours[requestedTrip]
      ? requestedTrip
      : config.tours.findIndex((t) => t.active && !t.archived);
  const now = new Date();
  const { minDate, slot } = firstDeparture(now, config.tours[trip]);
  const date =
    typeof params.date === "string" &&
    validDay(params.date) &&
    params.date >= minDate
      ? params.date
      : "";
  return (
    <Passenger
      initialLang={language === "th" ? 1 : 0}
      initialConfig={config}
      initialNow={now.getTime()}
      initialSlot={date && date > minDate ? "morning" : slot}
      initialDate={date}
      initialPanel={typeof params.panel === "string" ? params.panel : ""}
      initialTrip={Math.max(0, trip)}
    />
  );
}
