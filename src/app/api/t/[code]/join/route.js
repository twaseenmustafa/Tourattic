import { NextResponse } from "next/server";
import { db, logActivity, must } from "@/app/lib/server/db";
import { verifyPin } from "@/app/lib/server/crypto";
import { HttpError, clientIp, hasPass, rateLimit, readBody, route, setGuest, setPass, text, tripByCode, tripExpired, viewer } from "@/app/lib/server/trips";

export const dynamic = "force-dynamic";

// A friend joins with a display name, or {google: true} with the name of their Google account. The PIN comes first if the trip has one.
// {check: true} only checks the PIN, before the name page or the trip to Google and back. A signed cookie remembers them.
export const POST = route(async (req, { params }) => {
  const trip = await tripByCode(params.code);
  const body = await readBody(req);
  const v = await viewer(trip, { required: false });
  const google = body.google === true;
  if (google && !v.accountId) throw new HttpError(401, "Please sign in.");
  let name = null;
  if (google) name = (await must(db().from("owners").select("name").eq("id", v.accountId).single())).name?.slice(0, 40).toWellFormed().trim() || "Friend";
  else if (body.check !== true) name = text(body.name, { max: 40, field: "Your name" });
  const { isOwner } = v;
  const memberId = body.newPerson === true ? null : v.memberId; // "Not you?" on a shared phone: a new member, same access
  const known = Boolean(v.memberId);

  if (tripExpired(trip)) throw new HttpError(410, "This trip link has expired.");
  if (trip.pin_hash && !isOwner && !known && !(await hasPass(trip))) {
    // Only wrong PINs count, so friends sharing one Wi-Fi (one IP) are never locked out by joining.
    // The address can be faked, so each invite link also has its own daily limit. A new link starts fresh.
    const limits = (record) =>
      Promise.all([
        rateLimit(`pin:${trip.invite_code}:${clientIp(req)}`, 10, 900, { record }),
        rateLimit(`pin:${trip.invite_code}`, 100, 86_400, { record, message: "Too many wrong PINs on this trip. Ask the trip owner for a new link." }),
      ]);
    await limits(false); // stop early, before the slow PIN check
    const pin = String(body.pin ?? "");
    const right = /^\d{4,8}$/.test(pin) && (await verifyPin(pin, trip.pin_hash));
    await limits(!right); // checked again after, so many guesses sent at once cannot slip past
    if (!right) throw new HttpError(403, "That PIN is not right.");
  }

  if (body.check === true) {
    const res = NextResponse.json({ ok: true });
    setPass(res, trip);
    return res;
  }

  let member = google ? trip.mine[0] : null;
  if (memberId && !member) {
    let update = db().from("members").update({ display_name: name, ...(google && { owner_id: v.accountId }) }).eq("id", memberId).eq("trip_id", trip.id);
    if (google) update = update.is("owner_id", null); // on a shared phone, never take over another account's place
    member = await must(update.select("id, display_name").maybeSingle());
  }
  if (!member) {
    // Stops a leaked link from filling the database with fake friends. Far above what a real trip does.
    await rateLimit(`joins:${trip.id}`, 300, 3600);
    const { data, error } = await db().from("members").insert({ trip_id: trip.id, display_name: name, owner_id: google ? v.accountId : null }).select("id, display_name").single();
    if (error?.message === "trip_full") throw new HttpError(403, "This trip is full. Ask the trip owner to raise the member limit."); // database trigger
    if (error) throw error;
    member = data;
    await logActivity("joined", { trip_id: trip.id, member_id: member.id });
  }

  const res = NextResponse.json({ member: { id: member.id, name: member.display_name } }, { headers: { "Cache-Control": "no-store" } });
  setGuest(res, trip.id, member.id);
  return res;
});
