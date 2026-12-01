import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { API_BASE_URL, APP_CONFIG } from '../config';

// Calm, natural color palette for EmoGo
export const COLORS = {
  background: '#F7F5F0',
  card: '#FFFFFF',
  border: '#E2DFD7',
  primary: '#6B8370',
  primarySoft: '#EAF0EB',
  text: '#2F3330',
  textSecondary: '#666B66',
  error: '#A84A4A',
  errorSoft: '#F8ECEC',
  successText: '#2F5B3A',
  successSoft: '#E7F0E9',
  warningText: '#7A542E',
  warningSoft: '#F4ECE3',
};

// Mood options (emojis are intentionally restricted to mood choices only)
export const MOOD_OPTIONS = [
  { score: 1, label: '1 — Very bad 😞' },
  { score: 2, label: '2 — Bad 🙁' },
  { score: 3, label: '3 — Neutral 😐' },
  { score: 4, label: '4 — Good 🙂' },
  { score: 5, label: '5 — Very good 😄' },
] as const;

export const BACKGROUND_LOCATION_TASK = 'emogo-background-location-task';
export const MOOD_NOTIFICATION_CHANNEL = 'mood-reminders';

const STORAGE_KEYS = {
  participantId: 'emogo_participant_id',
  participantToken: 'emogo_participant_token',
  settings: 'emogo_settings',
};

export interface AppSettings {
  onboardingCompleted: boolean;
  notificationsEnabled: boolean;
  backgroundLocationEnabled: boolean;
  backgroundLocationConsentGiven: boolean;
  lastMoodUpload: string | null;
  lastVlogUpload: string | null;
  lastLocationUpload: string | null;
}

export interface MyLocationRecord {
  id: string;
  latitude: number;
  longitude: number;
  timestamp_utc: string;
}

const DEFAULT_SETTINGS: AppSettings = {
  onboardingCompleted: false,
  notificationsEnabled: true,
  backgroundLocationEnabled: false,
  backgroundLocationConsentGiven: false,
  lastMoodUpload: null,
  lastVlogUpload: null,
  lastLocationUpload: null,
};

function generateRandomHex(length: number): string {
  let result = '';
  const chars = 'abcdef0123456789';
  for (let i = 0; i < length; i += 1) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

// Get or create an anonymous participant ID and local secret token
export async function getOrCreateIdentity(): Promise<{
  participantId: string;
  participantToken: string;
}> {
  let participantId = await AsyncStorage.getItem(STORAGE_KEYS.participantId);
  let participantToken = await AsyncStorage.getItem(STORAGE_KEYS.participantToken);

  if (!participantId) {
    participantId = `p_${generateRandomHex(12)}`;
    await AsyncStorage.setItem(STORAGE_KEYS.participantId, participantId);
  }
  if (!participantToken) {
    participantToken = `${generateRandomHex(16)}${generateRandomHex(16)}`;
    await AsyncStorage.setItem(STORAGE_KEYS.participantToken, participantToken);
  }

  return { participantId, participantToken };
}

export async function getAppSettings(): Promise<AppSettings> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEYS.settings);
    if (!raw) {
      return { ...DEFAULT_SETTINGS };
    }
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveAppSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getAppSettings();
  const updated = { ...current, ...partial };
  await AsyncStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(updated));
  return updated;
}

// Format an ISO timestamp into a simple local readable string
export function formatLocalTime(isoString: string | null): string {
  if (!isoString) {
    return 'Not yet uploaded';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return 'Not yet uploaded';
  }
  return date.toLocaleString();
}

// Send mood rating (1-5) to FastAPI backend
export async function submitMoodToBackend(moodScore: number): Promise<string> {
  const { participantId, participantToken } = await getOrCreateIdentity();
  const timestamp = new Date().toISOString();

  const response = await fetch(`${API_BASE_URL}/sentiments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Participant-Token': participantToken,
    },
    body: JSON.stringify({
      participant_id: participantId,
      mood_score: moodScore,
      timestamp,
    }),
  });

  if (!response.ok) {
    const errText = await safeReadError(response);
    throw new Error(errText || `Server returned status ${response.status}`);
  }

  await saveAppSettings({ lastMoodUpload: timestamp });
  return timestamp;
}

// Send GPS coordinate to FastAPI backend
export async function submitLocationToBackend(
  latitude: number,
  longitude: number,
  timestamp?: string
): Promise<string> {
  const { participantId, participantToken } = await getOrCreateIdentity();
  const recordTime = timestamp || new Date().toISOString();

  const response = await fetch(`${API_BASE_URL}/locations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Participant-Token': participantToken,
    },
    body: JSON.stringify({
      participant_id: participantId,
      latitude,
      longitude,
      timestamp: recordTime,
    }),
  });

  if (!response.ok) {
    const errText = await safeReadError(response);
    throw new Error(errText || `Server returned status ${response.status}`);
  }

  await saveAppSettings({ lastLocationUpload: recordTime });
  return recordTime;
}

// Upload video diary file using multipart/form-data
export async function uploadVlogToBackend(videoUri: string): Promise<string> {
  const { participantId, participantToken } = await getOrCreateIdentity();
  const timestamp = new Date().toISOString();
  const extension = videoUri.split('.').pop()?.toLowerCase() || 'mp4';
  const safeExt = ['mp4', 'mov', 'webm', '3gp', 'm4v'].includes(extension) ? extension : 'mp4';
  const filename = `emogo_vlog_${Date.now()}.${safeExt}`;
  const mimeType = safeExt === 'mov' ? 'video/quicktime' : 'video/mp4';

  const fileResponse = await fetch(videoUri);
  if (!fileResponse.ok) {
    throw new Error('Could not read recorded video file.');
  }
  const fileBuffer = await fileResponse.arrayBuffer();

  const formData = new FormData();
  formData.append('participant_id', participantId);
  formData.append('timestamp', timestamp);

  if (Platform.OS === 'web') {
    const webBlob = new Blob([fileBuffer], { type: mimeType });
    formData.append('video', webBlob, filename);
  } else {
    // Expo SDK 58 fetch requires Blob or an object with .bytes() rather than { uri, name, type }
    formData.append('video', {
      name: filename,
      type: mimeType,
      bytes: async () => new Uint8Array(fileBuffer),
    } as unknown as Blob);
  }

  const response = await fetch(`${API_BASE_URL}/vlogs`, {
    method: 'POST',
    headers: {
      'X-Participant-Token': participantToken,
    },
    body: formData,
  });

  if (!response.ok) {
    const errText = await safeReadError(response);
    throw new Error(errText || `Server returned status ${response.status}`);
  }

  await saveAppSettings({ lastVlogUpload: timestamp });
  return timestamp;
}

// Fetch only the current participant's GPS records
export async function fetchMyLocations(): Promise<MyLocationRecord[]> {
  const { participantId, participantToken } = await getOrCreateIdentity();
  const response = await fetch(
    `${API_BASE_URL}/my/locations?participant_id=${encodeURIComponent(participantId)}`,
    {
      method: 'GET',
      headers: {
        'X-Participant-Token': participantToken,
      },
    }
  );

  if (!response.ok) {
    const errText = await safeReadError(response);
    throw new Error(errText || `Server returned status ${response.status}`);
  }

  const data = await response.json();
  return Array.isArray(data.locations) ? data.locations : [];
}

// Delete a single GPS record belonging to this participant
export async function deleteMyLocation(recordId: string): Promise<void> {
  const { participantId, participantToken } = await getOrCreateIdentity();
  const response = await fetch(
    `${API_BASE_URL}/my/locations/${encodeURIComponent(recordId)}?participant_id=${encodeURIComponent(participantId)}`,
    {
      method: 'DELETE',
      headers: {
        'X-Participant-Token': participantToken,
      },
    }
  );

  if (!response.ok) {
    const errText = await safeReadError(response);
    throw new Error(errText || `Server returned status ${response.status}`);
  }
}

// Delete all server and local data for this participant
export async function deleteAllMyData(): Promise<void> {
  await stopBackgroundLocation();
  await cancelDailyMoodReminders();

  const { participantId, participantToken } = await getOrCreateIdentity();
  const response = await fetch(
    `${API_BASE_URL}/my/data?participant_id=${encodeURIComponent(participantId)}`,
    {
      method: 'DELETE',
      headers: {
        'X-Participant-Token': participantToken,
      },
    }
  );

  if (!response.ok) {
    const errText = await safeReadError(response);
    throw new Error(errText || `Server returned status ${response.status}`);
  }

  await AsyncStorage.multiRemove([
    STORAGE_KEYS.participantId,
    STORAGE_KEYS.participantToken,
  ]);
  await saveAppSettings({
    backgroundLocationEnabled: false,
    backgroundLocationConsentGiven: false,
    lastMoodUpload: null,
    lastVlogUpload: null,
    lastLocationUpload: null,
  });
}

async function safeReadError(response: Response): Promise<string> {
  try {
    const json = await response.json();
    if (typeof json?.detail === 'string') {
      return json.detail;
    }
    if (typeof json?.message === 'string') {
      return json.message;
    }
    return '';
  } catch {
    return '';
  }
}

// Define the background location task at top-level module scope as required by Expo TaskManager
if (!TaskManager.isTaskDefined(BACKGROUND_LOCATION_TASK)) {
  TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
    if (error) {
      console.warn('Background location task error:', error.message);
      return;
    }
    if (!data) {
      return;
    }

    const settings = await getAppSettings();
    if (!settings.backgroundLocationEnabled || !settings.backgroundLocationConsentGiven) {
      return;
    }

    const { locations } = data as { locations?: Location.LocationObject[] };
    if (!locations || locations.length === 0) {
      return;
    }

    const latest = locations[locations.length - 1];
    try {
      const timestamp = latest.timestamp
        ? new Date(latest.timestamp).toISOString()
        : new Date().toISOString();
      await submitLocationToBackend(
        latest.coords.latitude,
        latest.coords.longitude,
        timestamp
      );
    } catch (err) {
      console.warn('Failed to upload background location:', err);
    }
  });
}

// Capture and upload one location fix (used when user starts GPS tracking)
export async function recordCurrentLocationOnce(): Promise<string | null> {
  try {
    let pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    }).catch(() => null);

    if (!pos) {
      pos = await Location.getLastKnownPositionAsync().catch(() => null);
    }

    if (!pos) {
      return null;
    }

    return await submitLocationToBackend(pos.coords.latitude, pos.coords.longitude);
  } catch {
    return null;
  }
}

// Start background location recording (only after explicit consent and permissions)
export async function startBackgroundLocation(): Promise<{ initialUploadAt: string | null }> {
  const fg = await Location.getForegroundPermissionsAsync();
  if (fg.status !== 'granted') {
    throw new Error('Foreground location permission is required first.');
  }

  const bg = await Location.getBackgroundPermissionsAsync();
  if (bg.status !== 'granted') {
    throw new Error('Background location permission is required.');
  }

  await saveAppSettings({
    backgroundLocationConsentGiven: true,
    backgroundLocationEnabled: true,
  });

  const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
  if (!alreadyStarted) {
    await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: APP_CONFIG.LOCATION_TIME_INTERVAL_MS,
      distanceInterval: APP_CONFIG.LOCATION_DISTANCE_INTERVAL_M,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'EmoGo Location Logging',
        notificationBody: 'Periodic location logging is active. Open EmoGo to pause or stop.',
        notificationColor: COLORS.primary,
      },
    });
  }

  const initialUploadAt = await recordCurrentLocationOnce();
  return { initialUploadAt };
}

// Stop background location recording immediately
export async function stopBackgroundLocation(): Promise<void> {
  await saveAppSettings({ backgroundLocationEnabled: false });
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    if (started) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    }
  } catch (err) {
    console.warn('Error stopping background location:', err);
  }
}

// Configure Android notification channel for daily mood reminders
export async function setupNotificationChannel(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(MOOD_NOTIFICATION_CHANNEL, {
      name: 'Mood Check-in Reminders',
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 150, 200],
      lightColor: COLORS.primary,
    });
  }
}

// Schedule morning (09:00), afternoon (13:00), and evening (20:00) local notifications without duplicates
export async function syncDailyMoodReminders(enabled: boolean): Promise<void> {
  await setupNotificationChannel();

  if (!enabled) {
    await cancelDailyMoodReminders();
    return;
  }

  const perms = await Notifications.getPermissionsAsync();
  if (perms.status !== 'granted') {
    return;
  }

  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const existingSlots = new Set(
    scheduled
      .map((item) => item.content.data?.slot)
      .filter((slot): slot is string => typeof slot === 'string')
  );

  const slots = [
    { slot: 'morning', hour: APP_CONFIG.MORNING_HOUR, minute: 0 },
    { slot: 'afternoon', hour: APP_CONFIG.AFTERNOON_HOUR, minute: 0 },
    { slot: 'evening', hour: APP_CONFIG.EVENING_HOUR, minute: 0 },
  ];

  for (const item of slots) {
    if (existingSlots.has(item.slot)) {
      continue;
    }

    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Mood Check-in',
        body: 'How are you feeling right now? Take a moment to record your mood.',
        sound: 'default',
        data: {
          screen: 'mood',
          slot: item.slot,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: item.hour,
        minute: item.minute,
        channelId: Platform.OS === 'android' ? MOOD_NOTIFICATION_CHANNEL : undefined,
      },
    });
  }
}

export async function cancelDailyMoodReminders(): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  for (const item of scheduled) {
    if (item.content.data?.slot) {
      await Notifications.cancelScheduledNotificationAsync(item.identifier);
    }
  }
}
