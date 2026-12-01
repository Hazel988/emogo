import * as Notifications from 'expo-notifications';
import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  COLORS,
  MOOD_OPTIONS,
  getAppSettings,
  getOrCreateIdentity,
  submitMoodToBackend,
  syncDailyMoodReminders,
} from '@/emogo';

SplashScreen.preventAutoHideAsync().catch(() => {});

// Configure foreground notification behavior so our in-app Modal handles foreground check-ins
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: false,
    shouldShowList: false,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export default function RootLayout() {
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedMood, setSelectedMood] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalStatus, setModalStatus] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function initApp() {
      try {
        await getOrCreateIdentity();
        const settings = await getAppSettings();
        if (settings.onboardingCompleted && settings.notificationsEnabled) {
          await syncDailyMoodReminders(true);
        }

        // Handle cold-start notification tap when app was previously closed
        const lastResponse = await Notifications.getLastNotificationResponseAsync();
        if (isMounted && lastResponse?.notification.request.content.data?.screen === 'mood') {
          router.push('/mood');
        }
      } catch (err) {
        console.warn('App initialization warning:', err);
      } finally {
        SplashScreen.hideAsync().catch(() => {});
      }
    }

    initApp();

    // Show in-app Modal when notification arrives while app is in the foreground
    const receivedSub = Notifications.addNotificationReceivedListener((notification) => {
      if (notification.request.content.data?.screen === 'mood') {
        setSelectedMood(null);
        setModalStatus(null);
        setModalError(null);
        setModalVisible(true);
      }
    });

    // Navigate to Mood screen when user taps a system notification from background
    const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
      if (response.notification.request.content.data?.screen === 'mood') {
        router.push('/mood');
      }
    });

    return () => {
      isMounted = false;
      receivedSub.remove();
      responseSub.remove();
    };
  }, []);

  async function handleModalSubmit() {
    if (selectedMood === null || isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    setModalError(null);
    setModalStatus(null);

    try {
      await submitMoodToBackend(selectedMood);
      setModalStatus('Mood recorded successfully.');
      setTimeout(() => {
        setModalVisible(false);
      }, 900);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to send mood record.';
      setModalError(`Upload failed: ${message}`);
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleDismissModal() {
    if (isSubmitting) {
      return;
    }
    setModalVisible(false);
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: COLORS.background },
          headerTintColor: COLORS.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: COLORS.background },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="mood" options={{ title: 'Mood Check-in' }} />
        <Stack.Screen name="vlog" options={{ title: 'Video Diary' }} />
      </Stack>

      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={handleDismissModal}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Mood Check-in</Text>
            <Text style={styles.modalQuestion}>How are you feeling right now?</Text>

            <View style={styles.optionsList}>
              {MOOD_OPTIONS.map((option) => {
                const isSelected = selectedMood === option.score;
                return (
                  <Pressable
                    key={option.score}
                    style={[styles.optionButton, isSelected && styles.optionButtonSelected]}
                    onPress={() => setSelectedMood(option.score)}
                    disabled={isSubmitting}
                  >
                    <Text
                      style={[
                        styles.optionText,
                        isSelected && styles.optionTextSelected,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {modalStatus ? <Text style={styles.successText}>{modalStatus}</Text> : null}
            {modalError ? <Text style={styles.errorText}>{modalError}</Text> : null}

            <View style={styles.modalActions}>
              <Pressable
                style={styles.secondaryButton}
                onPress={handleDismissModal}
                disabled={isSubmitting}
              >
                <Text style={styles.secondaryButtonText}>Not now</Text>
              </Pressable>

              <Pressable
                style={[
                  styles.primaryButton,
                  (selectedMood === null || isSubmitting) && styles.disabledButton,
                ]}
                onPress={handleModalSubmit}
                disabled={selectedMood === null || isSubmitting}
              >
                {isSubmitting ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.primaryButtonText}>Submit</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(47, 51, 48, 0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: 6,
  },
  modalQuestion: {
    fontSize: 15,
    color: COLORS.textSecondary,
    marginBottom: 14,
  },
  optionsList: {
    gap: 8,
    marginBottom: 14,
  },
  optionButton: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
  },
  optionButtonSelected: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySoft,
  },
  optionText: {
    fontSize: 15,
    color: COLORS.text,
  },
  optionTextSelected: {
    fontWeight: '600',
    color: COLORS.text,
  },
  successText: {
    color: COLORS.successText,
    backgroundColor: COLORS.successSoft,
    padding: 10,
    borderRadius: 8,
    fontSize: 14,
    marginBottom: 12,
  },
  errorText: {
    color: COLORS.error,
    backgroundColor: COLORS.errorSoft,
    padding: 10,
    borderRadius: 8,
    fontSize: 14,
    marginBottom: 12,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: COLORS.textSecondary,
    fontSize: 15,
    fontWeight: '600',
  },
  primaryButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  disabledButton: {
    opacity: 0.5,
  },
});
