import { json, route, tripCard } from "@/app/lib/server/trips";

export const dynamic = "force-dynamic";

// Public trip card for the invite page.
export const GET = route(async (req, { params }) => json(await tripCard(params.code, req.headers.get("host"))));
