// Staff logins for the BoothWatch dashboard. Only the owner can call this (the signed-in user must not be staff).
//   {action:"create", email, password, name}  -> makes the login (access starts switched OFF)
//   {action:"password", user_id, password}    -> sets a new password
//   {action:"delete", user_id}                -> removes the login
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  const { data: who } = await admin.auth.getUser(token);
  const me = who?.user;
  if (!me) return json({ error: "Not signed in" }, 401);
  const { data: isStaff } = await admin.from("staff_access").select("user_id").eq("user_id", me.id).maybeSingle();
  if (isStaff) return json({ error: "Not allowed" }, 403);
  let body: any = {};
  try { body = await req.json(); } catch (_) {}

  if (body.action === "create") {
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const name = String(body.name || "").trim().slice(0, 60);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "That email address doesn't look right" }, 400);
    if (password.length < 10) return json({ error: "Use a password of at least 10 characters" }, 400);
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data?.user) return json({ error: error?.message || "Could not create the login" }, 400);
    const { error: e2 } = await admin.from("staff_access").insert({ user_id: data.user.id, owner_id: me.id, name: name || email, email, enabled: false });
    if (e2) { await admin.auth.admin.deleteUser(data.user.id); return json({ error: e2.message }, 400); }
    return json({ ok: true, user_id: data.user.id });
  }

  const uid = String(body.user_id || "");
  const { data: row } = await admin.from("staff_access").select("user_id, owner_id").eq("user_id", uid).maybeSingle();
  if (!row || row.owner_id !== me.id) return json({ error: "Not your staff login" }, 403);

  if (body.action === "password") {
    const password = String(body.password || "");
    if (password.length < 10) return json({ error: "Use a password of at least 10 characters" }, 400);
    const { error } = await admin.auth.admin.updateUserById(uid, { password });
    return error ? json({ error: error.message }, 400) : json({ ok: true });
  }
  if (body.action === "delete") {
    const { error } = await admin.auth.admin.deleteUser(uid);   // the staff_access row goes with it
    return error ? json({ error: error.message }, 400) : json({ ok: true });
  }
  return json({ error: "Unknown action" }, 400);
});
