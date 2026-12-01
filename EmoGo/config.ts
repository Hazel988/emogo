// Central configuration for the EmoGo app.
// Update API_BASE_URL to your deployed HTTPS backend URL (e.g. Render) before building the Android Preview APK.
// Do NOT use localhost in the final APK build.
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL || 'https://YOUR-BACKEND-URL.onrender.com';

export const APP_CONFIG = {
  // Maximum duration for each video diary recording (in seconds)
  MAX_VLOG_DURATION_SECONDS: 30,

  // Background GPS interval settings to minimize battery and data usage
  LOCATION_TIME_INTERVAL_MS: 5 * 60 * 1000, // 5 minutes
  LOCATION_DISTANCE_INTERVAL_M: 0, // Allow time-based periodic updates even when stationary

  // Default daily local notification times (24-hour local phone time)
  MORNING_HOUR: 9,
  AFTERNOON_HOUR: 13,
  EVENING_HOUR: 20,
} as const;
