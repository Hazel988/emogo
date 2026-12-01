import { Camera } from 'expo-camera';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  COLORS,
  getAppSettings,
  saveAppSettings,
  startBackgroundLocation,
  syncDailyMoodReminders,
} from '@/emogo';

type PermLabel = 'Not asked' | 'Granted' | 'Denied' | 'Skipped';

export default function WelcomeOnboardingScreen() {
  const [checking, setChecking] = useState(true);
  const [isBusy, setIsBusy] = useState(false);

  const [cameraStatus, setCameraStatus] = useState<PermLabel>('Not asked');
  const [micStatus, setMicStatus] = useState<PermLabel>('Not asked');
  const [fgLocationStatus, setFgLocationStatus] = useState<PermLabel>('Not asked');
  const [bgLocationStatus, setBgLocationStatus] = useState<PermLabel>('Not asked');
  const [notifStatus, setNotifStatus] = useState<PermLabel>('Not asked');
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    async function checkOnboarding() {
      try {
        const settings = await getAppSettings();
        if (settings.onboardingCompleted) {
          router.replace('/(tabs)');
          return;
        }
      } finally {
        setChecking(false);
      }
    }

    checkOnboarding();
  }, []);

  async function handleRequestCamera() {
    setIsBusy(true);
    setFeedback(null);
    try {
      const res = await Camera.requestCameraPermissionsAsync();
      setCameraStatus(res.granted ? 'Granted' : 'Denied');
    } catch {
      setFeedback('Could not request camera permission.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRequestMicrophone() {
    setIsBusy(true);
    setFeedback(null);
    try {
      const res = await Camera.requestMicrophonePermissionsAsync();
      setMicStatus(res.granted ? 'Granted' : 'Denied');
    } catch {
      setFeedback('Could not request microphone permission.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRequestForegroundLocation() {
    setIsBusy(true);
    setFeedback(null);
    try {
      const res = await Location.requestForegroundPermissionsAsync();
      setFgLocationStatus(res.status === 'granted' ? 'Granted' : 'Denied');
    } catch {
      setFeedback('Could not request foreground location permission.');
    } finally {
      setIsBusy(false);
    }
  }

  // Separate explicit opt-in for background GPS tracking
  async function handleOptInBackgroundLocation() {
    setIsBusy(true);
    setFeedback(null);
    try {
      const fg = await Location.getForegroundPermissionsAsync();
      if (fg.status !== 'granted') {
        const requestedFg = await Location.requestForegroundPermissionsAsync();
        setFgLocationStatus(requestedFg.status === 'granted' ? 'Granted' : 'Denied');
        if (requestedFg.status !== 'granted') {
          setFeedback('Foreground location must be granted before enabling background location.');
          setIsBusy(false);
          return;
        }
      }

      const bg = await Location.requestBackgroundPermissionsAsync();
      if (bg.status === 'granted') {
        setBgLocationStatus('Granted');
        await startBackgroundLocation();
        setFeedback('Background location enabled. You can pause or stop it anytime in Settings.');
      } else {
        setBgLocationStatus('Denied');
        await saveAppSettings({
          backgroundLocationConsentGiven: false,
          backgroundLocationEnabled: false,
        });
      }
    } catch {
      setFeedback('Could not enable background location.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSkipBackgroundLocation() {
    await saveAppSettings({
      backgroundLocationConsentGiven: false,
      backgroundLocationEnabled: false,
    });
    setBgLocationStatus('Skipped');
    setFeedback('Background location kept off. You can enable it later in Settings.');
  }

  async function handleRequestNotifications() {
    setIsBusy(true);
    setFeedback(null);
    try {
      const res = await Notifications.requestPermissionsAsync();
      if (res.status === 'granted') {
        setNotifStatus('Granted');
        await saveAppSettings({ notificationsEnabled: true });
        await syncDailyMoodReminders(true);
      } else {
        setNotifStatus('Denied');
        await saveAppSettings({ notificationsEnabled: false });
      }
    } catch {
      setFeedback('Could not request notification permission.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleFinishOnboarding() {
    setIsBusy(true);
    try {
      await saveAppSettings({ onboardingCompleted: true });
      router.replace('/(tabs)');
    } finally {
      setIsBusy(false);
    }
  }

  if (checking) {
    return (
      <SafeAreaView style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Text style={styles.title}>Welcome to EmoGo</Text>
        <Text style={styles.subtitle}>
          A calm daily mood, video diary, and optional GPS research journal.
        </Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>What Data EmoGo Collects</Text>
          <Text style={styles.bodyText}>1. Self-reported mood ratings (1 to 5)</Text>
          <Text style={styles.bodyText}>2. Video diaries (only when you press Record)</Text>
          <Text style={styles.bodyText}>3. GPS location records (only if you enable it)</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Privacy, Storage, and Control</Text>
          <Text style={styles.bodyText}>
            Purpose: Understanding daily emotions and routines for your coursework diary.
          </Text>
          <Text style={styles.bodyText}>
            Storage: Data is saved to the EmoGo FastAPI and MongoDB server under a random
            anonymous participant ID. No name, email, or phone number is collected.
          </Text>
          <Text style={styles.bodyText}>
            Access: Only the course instructor and TAs can view and export collected records
            through an authenticated export page. Other participants cannot see your GPS data.
          </Text>
          <Text style={styles.bodyText}>
            Your control: You can skip any permission, stop location logging, turn off reminders,
            or delete all of your data anytime in Settings.
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Permissions Setup (In Order)</Text>
          <Text style={styles.helperText}>
            If you deny any permission, you can still use all other granted features.
          </Text>

          <View style={styles.permRow}>
            <View style={styles.permInfo}>
              <Text style={styles.permLabel}>1. Camera</Text>
              <Text style={styles.permSub}>Used only when you record a video diary.</Text>
              <Text style={styles.statusText}>Status: {cameraStatus}</Text>
            </View>
            <Pressable style={styles.smallBtn} onPress={handleRequestCamera} disabled={isBusy}>
              <Text style={styles.smallBtnText}>Allow</Text>
            </Pressable>
          </View>

          <View style={styles.permRow}>
            <View style={styles.permInfo}>
              <Text style={styles.permLabel}>2. Microphone</Text>
              <Text style={styles.permSub}>Records audio when you shoot a video diary.</Text>
              <Text style={styles.statusText}>Status: {micStatus}</Text>
            </View>
            <Pressable style={styles.smallBtn} onPress={handleRequestMicrophone} disabled={isBusy}>
              <Text style={styles.smallBtnText}>Allow</Text>
            </Pressable>
          </View>

          <View style={styles.permRow}>
            <View style={styles.permInfo}>
              <Text style={styles.permLabel}>3. Foreground Location</Text>
              <Text style={styles.permSub}>Required before any location logging can work.</Text>
              <Text style={styles.statusText}>Status: {fgLocationStatus}</Text>
            </View>
            <Pressable
              style={styles.smallBtn}
              onPress={handleRequestForegroundLocation}
              disabled={isBusy}
            >
              <Text style={styles.smallBtnText}>Allow</Text>
            </Pressable>
          </View>

          <View style={styles.permBlock}>
            <Text style={styles.permLabel}>4. Background Location (Separate Consent)</Text>
            <Text style={styles.permSub}>
              Off by default. Enabling this lets EmoGo record periodic GPS coordinates in the
              background with a visible Android service notification.
            </Text>
            <Text style={styles.statusText}>Status: {bgLocationStatus}</Text>
            <View style={styles.twoButtons}>
              <Pressable
                style={[styles.smallBtn, styles.flexBtn]}
                onPress={handleOptInBackgroundLocation}
                disabled={isBusy}
              >
                <Text style={styles.smallBtnText}>Enable Background GPS</Text>
              </Pressable>
              <Pressable
                style={[styles.outlineBtn, styles.flexBtn]}
                onPress={handleSkipBackgroundLocation}
                disabled={isBusy}
              >
                <Text style={styles.outlineBtnText}>Keep Off</Text>
              </Pressable>
            </View>
          </View>

          <View style={[styles.permRow, styles.lastRow]}>
            <View style={styles.permInfo}>
              <Text style={styles.permLabel}>5. Notifications</Text>
              <Text style={styles.permSub}>
                Daily mood reminders at 09:00, 13:00, and 20:00.
              </Text>
              <Text style={styles.statusText}>Status: {notifStatus}</Text>
            </View>
            <Pressable
              style={styles.smallBtn}
              onPress={handleRequestNotifications}
              disabled={isBusy}
            >
              <Text style={styles.smallBtnText}>Allow</Text>
            </Pressable>
          </View>
        </View>

        {feedback ? <Text style={styles.feedbackText}>{feedback}</Text> : null}

        <Pressable
          style={styles.primaryButton}
          onPress={handleFinishOnboarding}
          disabled={isBusy}
        >
          <Text style={styles.primaryButtonText}>Continue to EmoGo</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
    gap: 16,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.text,
  },
  subtitle: {
    fontSize: 15,
    color: COLORS.textSecondary,
    lineHeight: 22,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 8,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: COLORS.text,
    marginBottom: 4,
  },
  bodyText: {
    fontSize: 14,
    color: COLORS.text,
    lineHeight: 20,
  },
  helperText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginBottom: 4,
  },
  permRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  permBlock: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 6,
  },
  lastRow: {
    borderBottomWidth: 0,
    paddingBottom: 0,
  },
  permInfo: {
    flex: 1,
    gap: 2,
  },
  permLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.text,
  },
  permSub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  statusText: {
    fontSize: 12,
    color: COLORS.primary,
    fontWeight: '600',
    marginTop: 2,
  },
  twoButtons: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  flexBtn: {
    flex: 1,
    alignItems: 'center',
  },
  smallBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  smallBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  outlineBtn: {
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: COLORS.background,
  },
  outlineBtnText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  feedbackText: {
    fontSize: 14,
    color: COLORS.successText,
    backgroundColor: COLORS.successSoft,
    padding: 12,
    borderRadius: 10,
  },
  primaryButton: {
    backgroundColor: COLORS.primary,
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
});
