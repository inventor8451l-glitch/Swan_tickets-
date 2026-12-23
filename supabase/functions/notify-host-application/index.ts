import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://www.swantickets.site",
  "https://swantickets.site",
  "https://swantickets.vercel.app",
]);

function headers(origin: string | null) {
  const allowed = origin && allowedOrigins.has(origin) ? origin : "https://www.swantickets.site";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json",
  };
}
function json(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), { status, headers: headers(origin) });
}
function esc(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]!));
}
function sessionIdFromJwt(token: string): string | null {
  try {
    const part = token.split(".")[1];
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
    const claims = JSON.parse(atob(padded));
    return typeof claims.session_id === "string" ? claims.session_id : null;
  } catch { return null; }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (!origin || !allowedOrigins.has(origin)) return json({ error: "Origin not allowed" }, 403, origin);

  const raw = await req.text();
  if (raw.length > 12000) return json({ error: "Request too large" }, 413, origin);
  let body: { action?: string; application_id?: string };
  try { body = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
  if (!["submitted", "approved"].includes(String(body.action))) return json({ error: "Invalid action" }, 400, origin);
  if (!/^[0-9a-f-]{36}$/i.test(String(body.application_id || ""))) return json({ error: "Invalid application" }, 400, origin);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  const sender = Deno.env.get("BREVO_SENDER_EMAIL");
  if (!url || !anonKey || !serviceKey || !brevoKey || !sender) return json({ error: "Host email service is not configured" }, 503, origin);

  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "");
  if (!bearer) return json({ error: "Authentication required" }, 401, origin);
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: "Bearer " + bearer } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(bearer);
  if (userError || !userData.user) return json({ error: "Invalid session" }, 401, origin);

  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: application, error: appError } = await service
    .from("host_applications")
    .select("id,user_id,business_name,contact_name,email,phone,mpesa_phone,business_type,website_or_social,about_business,status,notification_sent_at")
    .eq("id", body.application_id)
    .maybeSingle();
  if (appError || !application) return json({ error: "Host application not found" }, 404, origin);

  let recipient = "swanticketss@gmail.com";
  let subject = "New SWAN TICKETS host application";
  let title = "New host application";
  let details = "";

  if (body.action === "submitted") {
    if (application.user_id !== userData.user.id || application.status !== "pending") {
      return json({ error: "You cannot send this application notification" }, 403, origin);
    }
    const { data: claimed, error: claimError } = await service
      .from("host_applications")
      .update({ notification_sent_at: new Date().toISOString() })
      .eq("id", application.id)
      .is("notification_sent_at", null)
      .select("id")
      .maybeSingle();
    if (claimError) return json({ error: "Could not queue the application notification" }, 503, origin);
    if (!claimed) return json({ ok: true, already_notified: true }, 200, origin);
    details = `
      <p><b>Business:</b> ${esc(application.business_name)}</p>
      <p><b>Applicant:</b> ${esc(application.contact_name)}</p>
      <p><b>Email:</b> ${esc(application.email)}</p>
      <p><b>Phone:</b> ${esc(application.phone)}</p>
      <p><b>M-Pesa:</b> ${esc(application.mpesa_phone)}</p>
      <p><b>Business type:</b> ${esc(application.business_type)}</p>
      <p><b>Website/social:</b> ${esc(application.website_or_social || "Not supplied")}</p>
      <p><b>About:</b> ${esc(application.about_business || "Not supplied")}</p>
      <p>Open the SWAN TICKETS admin portal and select <b>Hosts</b> to review this application.</p>`;
  } else {
    const sessionId = sessionIdFromJwt(bearer);
    if (!sessionId) return json({ error: "Invalid administrator session" }, 401, origin);
    const { data: admin, error: adminError } = await service.from("admin_users").select("user_id").eq("user_id", userData.user.id).maybeSingle();
    if (adminError || !admin) return json({ error: "Administrator access required" }, 403, origin);
    const { data: mfa, error: mfaError } = await service.rpc("admin_email_mfa_check", {
      p_user_id: userData.user.id, p_session_id: sessionId,
    });
    if (mfaError || mfa !== true) return json({ error: "Complete admin email verification first" }, 403, origin);
    const { data: host, error: hostError } = await service.from("hosts")
      .select("business_name,subscription_fee,mpesa_phone,status")
      .eq("owner_user_id", application.user_id)
      .maybeSingle();
    const { data: platformSettings } = await service.from("platform_settings")
      .select("mpesa_number").eq("id", 1).maybeSingle();
    if (hostError || !host || application.status !== "approved") return json({ error: "Approved host record not found" }, 409, origin);
    recipient = application.email;
    subject = "Your SWAN TICKETS host application has been approved";
    title = "Welcome to SWAN TICKETS";
    details = `
      <p>Hello ${esc(application.contact_name)},</p>
      <p>Your application for <b>${esc(host.business_name)}</b> has been approved. Your host dashboard is now available at <a href="https://www.swantickets.site/">SWAN TICKETS</a>.</p>
      <p><b>Platform subscription amount:</b> KES ${Number(host.subscription_fee).toLocaleString("en-KE")}</p>
      <p><b>Send the subscription payment to:</b> ${esc(platformSettings?.mpesa_number || "The payment number will appear in your host dashboard once configured.")}</p>
      <p>Please sign in using the email and password you registered with. Submit the M-Pesa receipt code in your dashboard after paying. Your events can be prepared as drafts; publishing unlocks once SWAN TICKETS verifies the subscription.</p>
      <p>Ticket-sale payments are separate: buyers pay your own organiser M-Pesa number, not SWAN TICKETS.</p>`;
  }

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": brevoKey, "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({
      sender: { email: sender, name: "SWAN TICKETS" },
      to: [{ email: recipient }],
      subject,
      htmlContent: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:26px;color:#17231c"><h2>${esc(title)}</h2>${details}<hr><p style="color:#68756c;font-size:12px">SWAN TICKETS · Host management</p></div>`,
      textContent: `${title}. ${application.business_name}. Review the SWAN TICKETS host portal.`,
    }),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 400);
    console.error("Brevo host email failed", response.status, detail);
    if (body.action === "submitted") {
      await service.from("host_applications").update({ notification_sent_at: null }).eq("id", application.id);
    }
    return json({ error: "Email provider could not accept the notification" }, 502, origin);
  }
  return json({ ok: true, accepted_by_email_provider: true, recipient }, 200, origin);
});
