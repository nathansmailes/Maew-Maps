// Emails a weekly Maew Maps summary. Run by a Supabase Cron job every Monday morning.
// Needs secrets: GMAIL_APP_PASSWORD (already set for report-email) and SUMMARY_TO (where to send it).
import nodemailer from "npm:nodemailer@6.9.16";
import { createClient } from "npm:@supabase/supabase-js@2.117.3";

const FROM = "maewmaps@gmail.com";

Deno.serve(async () => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const count = async (table: string, all = false) => {
    let q = db.from(table).select("*", { count: "exact", head: true });
    if (!all) q = q.gte("created_at", since);
    const { count, error } = await q;
    return error ? "?" : count ?? 0;
  };

  const [cats, totalCats, photos, names, comments, sightings, reports] = await Promise.all([
    count("cats"), count("cats", true), count("cat_photos"), count("names"),
    count("comments"), count("sightings"), count("reports"),
  ]);

  // New sign-ups (real accounts, not anonymous browsers)
  let signups = 0, accounts = 0;
  for (let page = 1; page < 50; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data.users.length) break;
    for (const u of data.users) {
      if (u.is_anonymous) continue;
      accounts++;
      if (u.created_at >= since) signups++;
    }
    if (data.users.length < 1000) break;
  }

  const { data: newCats } = await db.from("cats").select("area,description,created_at")
    .gte("created_at", since).order("created_at", { ascending: false }).limit(10);
  const { data: board } = await db.rpc("leaderboard");

  const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Bangkok" });
  const text = [
    `Maew Maps: your week (${day(since)} to ${day(new Date().toISOString())})`,
    ``,
    `New cats: ${cats}   (${totalCats} on the map in total)`,
    `New photos: ${photos}`,
    `Name suggestions: ${names}`,
    `Comments: ${comments}`,
    `Sightings / collects: ${sightings}`,
    `Reports: ${reports}${reports ? "  (check Supabase: admin.report_queue)" : ""}`,
    `New sign-ups: ${signups}   (${accounts} accounts in total)`,
    ``,
    `NEW CATS THIS WEEK`,
    ...(newCats?.length ? newCats.map((c) => `- ${c.area || "Somewhere in Bangkok"}: ${(c.description || "").slice(0, 80)}`) : ["- none this week"]),
    ``,
    `TOP SPOTTERS`,
    ...((board ?? []).slice(0, 5).map((b: { place: number; nickname: string; points: number }) => `${b.place}. ${b.nickname}: ${b.points} points`)),
    ``,
    `Downloads and App Store views are in the App Store Connect app (Trends).`,
  ].join("\n");

  const mail = nodemailer.createTransport({
    host: "smtp.gmail.com", port: 465, secure: true,
    auth: { user: FROM, pass: Deno.env.get("GMAIL_APP_PASSWORD") },
  });
  await mail.sendMail({ from: `Maew Maps <${FROM}>`, to: Deno.env.get("SUMMARY_TO") || FROM,
    subject: `🐱 Maew Maps weekly: ${cats} new cat${cats === 1 ? "" : "s"}, ${signups} new sign-up${signups === 1 ? "" : "s"}`, text });
  return new Response("sent");
});
