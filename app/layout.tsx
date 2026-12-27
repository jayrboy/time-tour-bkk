import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";
import { connection } from "next/server";
import SiteTheme from "./SiteTheme";
import "./globals.css";

export const metadata = {
  title: "TimeTourBKK | Thailand day trips",
  description:
    "Explore day trips from Bangkok. Compare pickup points, follow the itinerary and book your ride.",
  icons: { icon: "/compass.svg" },
};

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  await connection();
  return (
    <html lang="en">
      <body>
        <AppRouterCacheProvider>
          <SiteTheme>{children}</SiteTheme>
        </AppRouterCacheProvider>
      </body>
    </html>
  );
}
