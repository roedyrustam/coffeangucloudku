import { AngularAppEngine, createRequestHandler } from '@angular/ssr';

/**
 * The AngularAppEngine is used to handle all incoming requests and render the application
 * using Server-Side Rendering (SSR).
 */
const angularApp = new AngularAppEngine();

/**
 * Handle sitemap.xml dynamically
 */
async function handleSitemap(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== '/sitemap.xml') return null;

  try {
    const host = `${url.protocol}//${url.host}`;
    
    // In Cloudflare, environment variables are available on the global 'process.env' 
    // if 'nodejs_compat' is enabled, or via the 'env' parameter.
    // For simplicity with Angular's build, we assume nodejs_compat is on.
    const FIREBASE_PROJECT_ID = (globalThis as any).process?.env?.['FIREBASE_PROJECT_ID'] || 'coffeescore-cupping-2024';
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

    const urls = [
      { loc: `${host}/`, priority: 1.0, changefreq: 'daily' },
      { loc: `${host}/community`, priority: 0.8, changefreq: 'hourly' },
      { loc: `${host}/pricing`, priority: 0.5, changefreq: 'monthly' },
      { loc: `${host}/login`, priority: 0.5, changefreq: 'monthly' }
    ];

    try {
      const cuppingsQuery = await fetch(`${baseUrl}:runQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'cuppings' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'isPublic' },
                op: 'EQUAL',
                value: { booleanValue: true }
              }
            },
            select: { fields: [{ fieldPath: '__name__' }] },
            limit: 1000
          }
        })
      });
      if (cuppingsQuery.ok) {
        const cuppings: any = await cuppingsQuery.json();
        for (const item of cuppings) {
          if (item.document?.name) {
            const id = item.document.name.split('/').pop();
            urls.push({ loc: `${host}/result/${id}`, priority: 0.7, changefreq: 'weekly' });
          }
        }
      }
    } catch (e) {
      console.warn('Failed to fetch cuppings for sitemap', e);
    }

    try {
      const profilesQuery = await fetch(`${baseUrl}/profiles?pageSize=1000`);
      if (profilesQuery.ok) {
        const profiles: any = await profilesQuery.json();
        if (profiles.documents) {
          for (const doc of profiles.documents) {
            const id = doc.name.split('/').pop();
            urls.push({ loc: `${host}/u/${id}`, priority: 0.6, changefreq: 'weekly' });
          }
        }
      }
    } catch (e) {
      console.warn('Failed to fetch profiles for sitemap', e);
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>
    <loc>${u.loc}</loc>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join('\n')}
</urlset>`;

    return new Response(xml, {
      headers: { 'Content-Type': 'application/xml' }
    });
  } catch (error) {
    console.error('Sitemap generation error:', error);
    return new Response('Error generating sitemap', { status: 500 });
  }
}

/**
 * The request handler used by the server to respond to incoming requests.
 * It combines custom logic (like sitemap) with the Angular application rendering.
 */
export const reqHandler = createRequestHandler(async (request) => {
  // 1. Handle special routes like sitemap.xml
  const sitemapResponse = await handleSitemap(request);
  if (sitemapResponse) return sitemapResponse;

  // 2. Delegate to Angular SSR engine
  const response = await angularApp.handle(request);
  
  // 3. Fallback for 404
  return response || new Response('Page not found.', { status: 404 });
});

/**
 * Export the default fetch handler for Cloudflare Workers / Pages Functions.
 */
export default {
  fetch: reqHandler
};
