import { z } from "zod";

const rateSchema = z.object({
  base: z.literal("USD"),
  quote: z.literal("THB"),
  date: z.iso.date(),
  rate: z.number().min(1).max(1000),
});

// Indicative display only. Booking amounts and receipts remain denominated in satang.
export async function usdDisplay(automatic: boolean, fallback: number) {
  if (automatic) {
    try {
      const response = await fetch(
        "https://api.frankfurter.dev/v2/rate/USD/THB",
        {
          next: { revalidate: 3600 },
          signal: AbortSignal.timeout(1800),
          redirect: "error",
        },
      );
      if (response.ok) {
        const data = rateSchema.parse(await response.json());
        const age = Date.now() - Date.parse(data.date);
        if (age >= -86400000 && age <= 7 * 86400000)
          return { usdRate: data.rate, usdDate: data.date };
      }
    } catch {
      /* Use the configured manual rate when the feed is unavailable. */
    }
  }
  return { usdRate: fallback };
}
