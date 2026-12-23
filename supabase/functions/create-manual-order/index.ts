import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://www.swantickets.site",
  "https://swantickets.site",
  "https://swantickets.vercel.app",
]);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://www.swantickets.site",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
});
const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: cors(origin) });

function normaliseKenyanPhone(value: unknown): string | null {
  const digits = String(value ?? "").replace(/[^0-9]/g, "");
  if (/^254[17][0-9]{8}$/.test(digits)) return digits;
  if (/^0[17][0-9]{8}$/.test(digits)) return "254" + digits.slice(1);
  if (/^[17][0-9]{8}$/.test(digits)) return "254" + digits;
  return null;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (!origin || !allowedOrigins.has(origin)) return json({ error: "Origin not allowed" }, 403, origin);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Checkout service is not configured" }, 503, origin);

  const bearer = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearer) return json({ error: "A customer session is required" }, 401, origin);
  const auth = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: userError } = await auth.auth.getUser(bearer);
  if (userError || !userData.user) return json({ error: "Your checkout session has expired. Refresh and try again." }, 401, origin);

  let body: any;
  try {
    const raw = await req.text();
    if (raw.length > 16384) return json({ error: "Request payload is too large" }, 413, origin);
    body = JSON.parse(raw);
  } catch { return json({ error: "Invalid checkout request" }, 400, origin); }

  const customerName = String(body.customer_name ?? "").trim();
  const customerEmail = String(body.customer_email ?? "").trim().toLowerCase();
  const customerPhone = normaliseKenyanPhone(body.customer_phone);
  const items = body.items;
  if (customerName.length < 2 || customerName.length > 120 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail) ||
      customerEmail.length > 254 || !customerPhone ||
      !Array.isArray(items) || items.length < 1 || items.length > 20) {
    return json({ error: "Enter a valid name, email, Kenyan phone number and ticket selection." }, 400, origin);
  }

  const cleanItems: Array<{ticket_type_id:string;quantity:number}> = [];
  for (const item of items) {
    const ticketTypeId = String(item?.ticket_type_id ?? "");
    const quantity = Number(item?.quantity);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ticketTypeId) ||
        !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      return json({ error: "One or more ticket selections are invalid." }, 400, origin);
    }
    cleanItems.push({ ticket_type_id: ticketTypeId, quantity });
  }

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: allowed, error: rateError } = await db.rpc("check_payment_rate_limit", { p_user_id: userData.user.id });
  if (rateError) {
    console.error("Manual checkout rate limit failed", rateError.message);
    return json({ error: "Checkout is temporarily unavailable. Please try again later." }, 503, origin);
  }
  if (allowed !== true) return json({ error: "Too many checkout attempts. Wait ten minutes and try again." }, 429, origin);

  const { data: result, error } = await db.rpc("create_manual_ticket_order", {
    p_customer_name: customerName,
    p_customer_email: customerEmail,
    p_customer_phone: customerPhone,
    p_items: cleanItems,
    p_user_id: userData.user.id,
  });
  if (error) {
    console.error("Manual ticket order creation failed", error.message);
    return json({ error: error.message || "We could not reserve those tickets. Refresh and try again." }, 409, origin);
  }
  const order = Array.isArray(result) ? result[0] : result;
  if (!order?.success || !order?.order_id || !order?.booking_reference) {
    return json({ error: order?.message || "Ticket reservation could not be created." }, 409, origin);
  }
  if (String(order.currency || "KES").toUpperCase() !== "KES") {
    return json({ error: "Manual M-Pesa checkout currently supports KES only." }, 400, origin);
  }

  return json({
    success: true,
    payment_method: "manual_mpesa",
    order_id: order.order_id,
    booking_reference: order.booking_reference,
    total_amount: Number(order.total_amount),
    currency: "KES",
    host_mpesa_phone: order.host_mpesa_phone,
    host_business_name: order.host_business_name,
    host_contact_phone: order.host_contact_phone,
    event_title: order.event_title,
    reservation_expires_at: order.reservation_expires_at,
    message: "Pay the exact amount to the event organiser's M-Pesa number, then submit the M-Pesa receipt code. Your ticket is issued only after the organiser verifies payment.",
  }, 200, origin);
});
