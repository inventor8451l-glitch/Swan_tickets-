const headers = {
  "Access-Control-Allow-Origin": "https://www.swantickets.site",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  return new Response(JSON.stringify({
    success: false,
    error: "Automatic Daraja/STK Push checkout has been retired. Use the direct-to-organiser manual M-Pesa checkout on SWAN TICKETS."
  }), { status: 410, headers });
});
