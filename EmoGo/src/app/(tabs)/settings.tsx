import { Camera } from 'expo-camera';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  BACKGROUND_LOCATION_TASK,
  COLORS,
  MyLocationRecord,
  deleteAllMyData,
  deleteMyLocation,
  fetchMyLocations,
  getAppSettings,
  getOrCreateIdentity,
  saveAppSettings,
  startBackgroundLocation,
  stopBackgroundLocation,
  syncDailyMoodReminders,
} from '@/emogo';

interface PermissionSummary {
  camera: string;
  microphone: string;
  foregroundLocation: string;
  backgroundLocation: string;
  notifications: string;
}

export default function SettingsScreen() {
  const [participantId, setParticipantId] = useState('');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [bgLocationEnabled, setBgLocationEnabled] = useState(false);
  const [permissions, setPermissions] = useState<PermissionSummary>({
    camera: 'Checking...',
    microphone: 'Checking...',
    foregroundLocation: 'Checking...',
    backgroundLocation: 'Checking...',
    notifications: 'Checking...',
  });

  const [myLocations, setMyLocations] = useState<MyLocationRecord[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [showLocations, setShowLocations] = useState(false);

  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    const identity = await getOrCreateIdentity();
    setParticipantId(identity.participantId);

    const settings = await getAppSettings();
    setNotificationsEnabled(settings.notificationsEnabled);

    let taskRunning = false;
    try {
      taskRunning = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    } catch {
      taskRunning = false;
    }
    setBgLocationEnabled(settings.backgroundLocationEnabled && taskRunning);

    const [cam, mic, fgLoc, bgLoc, notif] = await Promise.all([
      Camera.getCameraPermissionsAsync(),
      Camera.getMicrophonePermissionsAsync(),
      Location.getForegroundPermissionsAsync(),
      Location.getBackgroundPermissionsAsync(),
      Notifications.getPermissionsAsync(),
    ]);

    setPermissions({
      camera: cam.granted ? 'Granted' : 'Not granted',
      microphone: mic.granted ? 'Granted' : 'Not granted',
      foregroundLocation: fgLoc.status === 'granted' ? 'Granted' : 'Not granted',
      backgroundLocation: bgLoc.status === 'granted' ? 'Granted' : 'Not granted',
      notifications: notif.status === 'granted' ? 'Granted' : 'Not granted',
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshAll();
    }, [refreshAll])
  );

  async function handleToggleNotifications(nextValue: boolean) {
    setErrorMessage(null);
    setStatusMessage(null);

    if (nextValue) {
      const perm = await Notifications.requestPermissionsAsync();
      if (perm.status !== 'granted') {
        setNotificationsEnabled(false);
        await saveAppSettings({ notificationsEnabled: false });
        setErrorMessage('Notification permission was not granted.');
        await refreshAll();
        return;
      }
      await saveAppSettings({ notificationsEnabled: true });
      await syncDailyMoodReminders(true);
      setNotificationsEnabled(true);
      setStatusMessage('Daily mood reminders enabled (09:00, 13:00, 20:00).');
    } else {
      await saveAppSettings({ notificationsEnabled: false });
      await syncDailyMoodReminders(false);
      setNotificationsEnabled(false);
      setStatusMessage('Daily mood reminders turned off.');
    }

    await refreshAll();
  }

  async function enableBackgroundGps() {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const fg = await Location.requestForegroundPermissionsAsync();
      if (fg.status !== 'granted') {
        setErrorMessage('Foreground location permission is required first.');
        return;
      }
      const bg = await Location.requestBackgroundPermissionsAsync();
      if (bg.status !== 'granted') {
        setErrorMessage('Background location permission was not granted.');
        return;
      }

      const { initialUploadAt } = await startBackgroundLocation();
      setBgLocationEnabled(true);
      if (initialUploadAt) {
        setStatusMessage('Background GPS recording started and initial location saved.');
      } else {
        setStatusMessage(
          'Background GPS started, waiting for a GPS fix. On an emulator, set a location in Extended Controls (... > Location).'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start background GPS.';
      setErrorMessage(msg);
    } finally {
      setBusy(false);
      await refreshAll();
    }
  }

  function handleStartGps() {
    Alert.alert(
      'Background GPS Consent',
      'Enabling background location lets EmoGo record periodic GPS coordinates (about every 5 minutes or 100 meters) with an active notification. Stop anytime.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Agree and Start', onPress: () => enableBackgroundGps() },
      ]
    );
  }

  async function handleStopGps() {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await stopBackgroundLocation();
      setBgLocationEnabled(false);
      setStatusMessage('Background GPS recording stopped.');
    } finally {
      setBusy(false);
      await refreshAll();
    }
  }

  async function handleLoadMyLocations() {
    setLoadingLocations(true);
    setErrorMessage(null);
    try {
      const records = await fetchMyLocations();
      setMyLocations(records);
      setShowLocations(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load GPS records.';
      setErrorMessage(msg);
    } finally {
      setLoadingLocations(false);
    }
  }

  async function handleDeleteOneLocation(recordId: string) {
    setErrorMessage(null);
    try {
      await deleteMyLocation(recordId);
      setMyLocations((prev) => prev.filter((item) => item.id !== recordId));
      setStatusMessage('Selected GPS record deleted.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete GPS record.';
      setErrorMessage(msg);
    }
  }

  function handleConfirmDeleteAllData() {
    Alert.alert(
      'Delete All My Data',
      'This will permanently delete all your mood ratings, video diaries, and GPS records from the server and reset your local participant ID. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Everything',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            setErrorMessage(null);
            setStatusMessage(null);
            try {
              await deleteAllMyData();
              setMyLocations([]);
              setShowLocations(false);
              setBgLocationEnabled(false);
              setStatusMessage('All of your server and local data has been deleted.');
              await refreshAll();
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to delete data.';
              setErrorMessage(msg);
            } finally {
              setBusy(false);
            }
          },
        },
      ]
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Text style={styles.pageTitle}>Settings</Text>

        {statusMessage ? <Text style={styles.successBanner}>{statusMessage}</Text> : null}
        {errorMessage ? <Text style={styles.errorBanner}>{errorMessage}</Text> : null}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Mood Notifications</Text>
          <View style={styles.switchRow}>
            <View style={styles.switchInfo}>
              <Text style={styles.itemTitle}>Daily Mood Reminders</Text>
              <Text style={styles.itemSub}>
                Scheduled at 09:00, 13:00, and 20:00 (local time).
              </Text>
            </View>
            <Switch
              value={notificationsEnabled}
              onValueChange={handleToggleNotifications}
              trackColor={{ false: COLORS.border, true: COLORS.primary }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Background Location Recording</Text>
          <Text style={styles.itemSub}>
            Current status: {bgLocationEnabled ? 'Active' : 'Stopped'}
          </Text>
          <View style={styles.rowButtons}>
            <Pressable
              style={[
                styles.primaryButton,
                styles.flexButton,
                (bgLocationEnabled || busy) && styles.disabledButton,
              ]}
              onPress={handleStartGps}
              disabled={bgLocationEnabled || busy}
            >
              <Text style={styles.primaryButtonText}>Start</Text>
            </Pressable>
            <Pressable
              style={[
                styles.outlineButton,
                styles.flexButton,
                (!bgLocationEnabled || busy) && styles.disabledButton,
              ]}
              onPress={handleStopGps}
              disabled={!bgLocationEnabled || busy}
            >
              <Text style={styles.outlineButtonText}>Stop</Text>
            </Pressable>
          </View>

          <Pressable
            style={styles.secondaryAction}
            onPress={handleLoadMyLocations}
            disabled={loadingLocations}
          >
            {loadingLocations ? (
              <ActivityIndicator size="small" color={COLORS.primary} />
            ) : (
              <Text style={styles.secondaryActionText}>View or Delete My GPS Records</Text>
            )}
          </Pressable>

          {showLocations ? (
            <View style={styles.locationList}>
              {myLocations.length === 0 ? (
                <Text style={styles.itemSub}>No GPS records found for this device.</Text>
              ) : (
                myLocations.map((loc) => (
                  <View key={loc.id} style={styles.locationItem}>
                    <View style={styles.locationInfo}>
                      <Text style={styles.monoText}>
                        {loc.latitude.toFixed(5)}, {loc.longitude.toFixed(5)}
                      </Text>
                      <Text style={styles.itemSub}>{loc.timestamp_utc}</Text>
                    </View>
                    <Pressable
                      style={styles.deleteSmallBtn}
                      onPress={() => handleDeleteOneLocation(loc.id)}
                    >
                      <Text style={styles.deleteSmallBtnText}>Delete</Text>
                    </Pressable>
                  </View>
                ))
              )}
            </View>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Permission Status</Text>
          <View style={styles.permList}>
            <Text style={styles.permRowText}>Camera: {permissions.camera}</Text>
            <Text style={styles.permRowText}>Microphone: {permissions.microphone}</Text>
            <Text style={styles.permRowText}>
              Foreground Location: {permissions.foregroundLocation}
            </Text>
            <Text style={styles.permRowText}>
              Background Location: {permissions.backgroundLocation}
            </Text>
            <Text style={styles.permRowText}>Notifications: {permissions.notifications}</Text>
          </View>
          <View style={styles.rowButtons}>
            <Pressable
              style={[styles.outlineButton, styles.flexButton]}
              onPress={refreshAll}
            >
              <Text style={styles.outlineButtonText}>Refresh</Text>
            </Pressable>
            <Pressable
              style={[styles.outlineButton, styles.flexButton]}
              onPress={() => Linking.openSettings()}
            >
              <Text style={styles.outlineButtonText}>Device Settings</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Data Collection Information</Text>
          <Text style={styles.itemSub}>Anonymous Participant ID: {participantId}</Text>
          <Text style={styles.bodyText}>
            Collected data: mood ratings (1-5), user-recorded video diaries (up to 30s), and
            periodic GPS coordinates only when background location is started.
          </Text>
          <Text style={styles.bodyText}>
            Android background notes: Background GPS updates require an Android Preview or
            development APK (not Expo Go) and rely on Android OS battery rules. If the app is
            force-stopped or restricted by battery optimization, the system may pause background
            updates.
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Delete My Data</Text>
          <Text style={styles.bodyText}>
            Remove all of your stored mood ratings, video diaries, and GPS coordinates from the
            backend database.
          </Text>
          <Pressable
            style={[styles.dangerButton, busy && styles.disabledButton]}
            onPress={handleConfirmDeleteAllData}
            disabled={busy}
          >
            {busy ? (
              <ActivityIndicator size="small" color={COLORS.error} />
            ) : (
              <Text style={styles.dangerButtonText}>Delete My Data</Text>
            )}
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
    paddingBottom: 40,
    gap: 16,
  },
  pageTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.text,
  },
  successBanner: {
    backgroundColor: COLORS.successSoft,
    color: COLORS.successText,
    padding: 12,
    borderRadius: 10,
    fontSize: 14,
  },
  errorBanner: {
    backgroundColor: COLORS.errorSoft,
    color: COLORS.error,
    padding: 12,
    borderRadius: 10,
    fontSize: 14,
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
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchInfo: {
    flex: 1,
    gap: 2,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.text,
  },
  itemSub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  bodyText: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 20,
  },
  rowButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  flexButton: {
    flex: 1,
  },
  primaryButton: {
    backgroundColor: COLORS.primary,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  outlineButton: {
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: COLORS.card,
  },
  outlineButtonText: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  secondaryAction: {
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 8,
    backgroundColor: COLORS.primarySoft,
  },
  secondaryActionText: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  locationList: {
    gap: 8,
    marginTop: 4,
  },
  locationItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  locationInfo: {
    flex: 1,
    gap: 2,
  },
  monoText: {
    fontSize: 13,
    color: COLORS.text,
    fontWeight: '600',
  },
  deleteSmallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.error,
  },
  deleteSmallBtnText: {
    color: COLORS.error,
    fontSize: 12,
    fontWeight: '600',
  },
  permList: {
    gap: 4,
  },
  permRowText: {
    fontSize: 14,
    color: COLORS.text,
  },
  dangerButton: {
    borderWidth: 1,
    borderColor: COLORS.error,
    backgroundColor: COLORS.errorSoft,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  dangerButtonText: {
    color: COLORS.error,
    fontSize: 15,
    fontWeight: '600',
  },
  disabledButton: {
    opacity: 0.45,
  },
});
