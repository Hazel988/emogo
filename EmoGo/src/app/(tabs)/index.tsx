import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  BACKGROUND_LOCATION_TASK,
  COLORS,
  formatLocalTime,
  getAppSettings,
  startBackgroundLocation,
  stopBackgroundLocation,
} from '@/emogo';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) {
    return 'Good morning';
  }
  if (hour < 18) {
    return 'Good afternoon';
  }
  return 'Good evening';
}

function getFormattedDate(): string {
  return new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export default function HomeScreen() {
  const [lastMoodUpload, setLastMoodUpload] = useState<string | null>(null);
  const [lastVlogUpload, setLastVlogUpload] = useState<string | null>(null);
  const [lastLocationUpload, setLastLocationUpload] = useState<string | null>(null);
  const [bgLocationActive, setBgLocationActive] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    const settings = await getAppSettings();
    setLastMoodUpload(settings.lastMoodUpload);
    setLastVlogUpload(settings.lastVlogUpload);
    setLastLocationUpload(settings.lastLocationUpload);

    try {
      const running = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
      setBgLocationActive(settings.backgroundLocationEnabled && running);
    } catch {
      setBgLocationActive(settings.backgroundLocationEnabled);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadStatus();
    }, [loadStatus])
  );

  async function enableBackgroundTracking() {
    setLocationBusy(true);
    setLocationNote(null);
    try {
      const fg = await Location.requestForegroundPermissionsAsync();
      if (fg.status !== 'granted') {
        setLocationNote('Foreground location permission is required.');
        return;
      }

      const bg = await Location.requestBackgroundPermissionsAsync();
      if (bg.status !== 'granted') {
        setLocationNote('Background location permission was not granted.');
        return;
      }

      const { initialUploadAt } = await startBackgroundLocation();
      if (initialUploadAt) {
        setLastLocationUpload(initialUploadAt);
        setLocationNote('Background location recording is now active.');
      } else {
        setLocationNote(
          'Background location is active, waiting for a GPS fix. On an emulator, set a location in Extended Controls (... > Location).'
        );
      }

      setBgLocationActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start location recording.';
      setLocationNote(msg);
    } finally {
      setLocationBusy(false);
    }
  }

  function handleStartLocationPress() {
    Alert.alert(
      'Enable Background Location',
      'EmoGo will periodically record your GPS coordinates in the background with an active Android notification. You can stop anytime.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Agree and Start', onPress: () => enableBackgroundTracking() },
      ]
    );
  }

  async function handleStopLocationPress() {
    setLocationBusy(true);
    setLocationNote(null);
    try {
      await stopBackgroundLocation();
      setBgLocationActive(false);
      setLocationNote('Location recording stopped.');
    } finally {
      setLocationBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <Text style={styles.appTitle}>EmoGo</Text>
          <Text style={styles.dateText}>{getFormattedDate()}</Text>
          <Text style={styles.greetingText}>{getGreeting()}. Take a quiet moment to check in.</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Mood Recording</Text>
          <Text style={styles.cardBody}>How are you feeling right now?</Text>
          <Pressable style={styles.primaryButton} onPress={() => router.push('/mood')}>
            <Text style={styles.primaryButtonText}>Record Mood</Text>
          </Pressable>
          <Text style={styles.metaText}>
            Last mood upload: {formatLocalTime(lastMoodUpload)}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Video Diary</Text>
          <Text style={styles.cardBody}>
            Record a short video reflection (up to 30 seconds). Camera and microphone only run
            when you open this screen and press Record.
          </Text>
          <Pressable style={styles.primaryButton} onPress={() => router.push('/vlog')}>
            <Text style={styles.primaryButtonText}>Record Video Diary</Text>
          </Pressable>
          <Text style={styles.metaText}>
            Last video upload: {formatLocalTime(lastVlogUpload)}
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.statusHeader}>
            <Text style={styles.cardTitle}>Location Recording</Text>
            <View style={[styles.badge, bgLocationActive ? styles.badgeActive : styles.badgeOff]}>
              <Text
                style={[
                  styles.badgeText,
                  bgLocationActive ? styles.badgeTextActive : styles.badgeTextOff,
                ]}
              >
                {bgLocationActive ? 'Active' : 'Off'}
              </Text>
            </View>
          </View>
          <Text style={styles.cardBody}>
            {bgLocationActive
              ? 'Periodic background GPS logging is enabled with an Android foreground notification.'
              : 'Background GPS logging is off. Enable only if you want automatic location entries.'}
          </Text>

          <View style={styles.rowButtons}>
            {bgLocationActive ? (
              <Pressable
                style={[styles.outlineButton, styles.flexButton]}
                onPress={handleStopLocationPress}
                disabled={locationBusy}
              >
                {locationBusy ? (
                  <ActivityIndicator size="small" color={COLORS.primary} />
                ) : (
                  <Text style={styles.outlineButtonText}>Stop Location</Text>
                )}
              </Pressable>
            ) : (
              <Pressable
                style={[styles.primaryButton, styles.flexButton]}
                onPress={handleStartLocationPress}
                disabled={locationBusy}
              >
                {locationBusy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryButtonText}>Start Location</Text>
                )}
              </Pressable>
            )}
          </View>

          {locationNote ? <Text style={styles.noteText}>{locationNote}</Text> : null}
          <Text style={styles.metaText}>
            Last location upload: {formatLocalTime(lastLocationUpload)}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Preferences and Privacy</Text>
          <Text style={styles.cardBody}>
            Manage notification reminders, GPS records, permissions, or delete your data.
          </Text>
          <Pressable
            style={styles.outlineButton}
            onPress={() => router.push('/(tabs)/settings')}
          >
            <Text style={styles.outlineButtonText}>Open Settings</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 32,
    gap: 16,
  },
  header: {
    gap: 4,
    marginBottom: 4,
  },
  appTitle: {
    fontSize: 30,
    fontWeight: '700',
    color: COLORS.text,
  },
  dateText: {
    fontSize: 14,
    color: COLORS.primary,
    fontWeight: '600',
  },
  greetingText: {
    fontSize: 15,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 10,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: COLORS.text,
  },
  cardBody: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 20,
  },
  statusHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeActive: {
    backgroundColor: COLORS.successSoft,
  },
  badgeOff: {
    backgroundColor: COLORS.warningSoft,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  badgeTextActive: {
    color: COLORS.successText,
  },
  badgeTextOff: {
    color: COLORS.warningText,
  },
  primaryButton: {
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  outlineButton: {
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: COLORS.card,
  },
  outlineButtonText: {
    color: COLORS.primary,
    fontSize: 15,
    fontWeight: '600',
  },
  rowButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  flexButton: {
    flex: 1,
  },
  noteText: {
    fontSize: 13,
    color: COLORS.primary,
  },
  metaText: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
});
