/**
 * Store listings. Empty until the app is live there (LCH-11): set
 * VITE_PLAY_STORE_URL in .env and rebuild on launch day, and the "Get it on
 * Google Play" button (/app) and the mobile app banner appear. Until then
 * /app offers the APK download only.
 */
export const PLAY_STORE_URL = String(import.meta.env.VITE_PLAY_STORE_URL ?? '').trim();
