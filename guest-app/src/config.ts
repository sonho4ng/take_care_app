// Set in guest-app/.env.local (see .env.example). EXPO_PUBLIC_* values are bundled into the app.
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
/** Where host-web is published (e.g. https://<user>.github.io/<repo>/). Hosts edit their stays there. */
export const HOST_WEB_URL = process.env.EXPO_PUBLIC_HOST_WEB_URL ?? '';
