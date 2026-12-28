import { headers } from "next/headers";
import { preload } from "react-dom";
import { tripByCode, tripCard } from "@/app/lib/server/trips";
import TripPage from "./trip";

// What a chat shows under the link.
export async function generateMetadata({ params }) {
  const trip = await tripByCode((await params).code).catch(() => null);
  if (!trip) return {};
  const description = `${trip.owners?.name?.split(" ")[0] || "A friend"} invited you. Add your photos and videos, and get everyone’s.`;
  return { title: trip.name, description, openGraph: { title: trip.name, description, siteName: "Tourattic", type: "website" }, twitter: { card: "summary_large_image" } };
}

// The invitation comes inside the page itself. If it cannot, the page asks again and shows what is wrong.
export default async function Page({ params, searchParams }) {
  const { code } = await params;
  const asked = await headers();
  const trip = await tripCard(code, asked.get("host")).catch(() => null);
  // Back from Google, or the maker's first visit: the page joins first, then shows the album.
  const joins = trip && !trip.member && trip.signedIn && (trip.isOwner || (await searchParams).google);
  // The album page asks for this list first thing. Asking with the page itself saves the time to start the page.
  // Only when the address itself is opened: inside the app the page has its own, fresher way.
  if (asked.get("sec-fetch-dest") === "document" && trip && !joins && (trip.member || trip.isOwner)) preload(`/api/t/${code}/media`, { as: "fetch", crossOrigin: "anonymous" });
  return <TripPage code={code} given={joins ? null : trip} />;
}
