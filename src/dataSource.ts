import { DeltaProvider } from './deltaProvider';

/**
 * ChartBE proxy base URL: `?api=<url>` on the page, else VITE_API_BASE_URL at build
 * time, else the Render deployment. Delta Exchange India data lives under `/delta`.
 */
export const apiBase = (
    new URLSearchParams(location.search).get('api') ||
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
    'https://chartbe.onrender.com'
).replace(/\/$/, '');

export function createDeltaProvider(): DeltaProvider {
    return new DeltaProvider(apiBase + '/delta');
}

/** Same-site link to another page of this app, keeping an `?api=` override. */
export function pageHref(page: string): string {
    const api = new URLSearchParams(location.search).get('api');
    return api ? `${page}?api=${encodeURIComponent(api)}` : page;
}
