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
  const trip = Number(params.trip);
  const { minDate, slot } = firstDeparture(new Date());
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
      minDate={minDate}
      initialSlot={slot}
      initialDate={date}
      initialPanel={typeof params.panel === "string" ? params.panel : ""}
      initialTrip={Number.isInteger(trip) && config.tours[trip] ? trip : 0}
    />
  );
}
