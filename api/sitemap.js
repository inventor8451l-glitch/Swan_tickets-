export default async function handler(req, res) {
  const base = 'https://www.swantickets.site';
  const supabaseUrl = 'https://bgbekdxelajmwggvlvpf.supabase.co';
  const anonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJnYmVrZHhlbGFqbXdnZ3ZsdnBmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMzMDM5OTksImV4cCI6MjEwODg3OTk5OX0.4U22VYwailjrl9d-D4IFBlR3V6Sg_5LzYC10_fVUOSA';
  try {
    const response = await fetch(supabaseUrl + '/rest/v1/events?select=id,slug&status=eq.published&slug=not.is.null&order=starts_at.asc', {
      headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey }
    });
    if (!response.ok) throw new Error('Events query failed with status ' + response.status);
    const events = await response.json();
    const urls = ['<url><loc>' + base + '/</loc></url>'];
    for (const event of events) {
      const key = event.slug || event.id;
      if (!key) continue;
      urls.push('<url><loc>' + base + '/event.html?slug=' + encodeURIComponent(key) + '</loc></url>');
    }
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.join('') + '</urlset>';
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    res.status(200).send(xml);
  } catch (error) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.status(500).send('Could not generate event sitemap: ' + error.message);
  }
}