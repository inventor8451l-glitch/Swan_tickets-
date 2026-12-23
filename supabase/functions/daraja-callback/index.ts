const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  return new Response(JSON.stringify({
    ResultCode: 1,
    ResultDesc: "Automatic Daraja callbacks have been retired. SWAN TICKETS now uses host-verified manual M-Pesa receipts."
  }), { status: 410, headers });
});
