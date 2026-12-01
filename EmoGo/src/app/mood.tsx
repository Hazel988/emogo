import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { COLORS, MOOD_OPTIONS, submitMoodToBackend } from '@/emogo';

export default function MoodScreen() {
  const [selectedMood, setSelectedMood] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit() {
    if (selectedMood === null || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setSuccessMessage(null);
    setErrorMessage(null);

    try {
      await submitMoodToBackend(selectedMood);
      setSuccessMessage('Mood recorded successfully.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send mood record.';
      setErrorMessage(`Upload failed: ${msg}`);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.card}>
          <Text style={styles.question}>How are you feeling right now?</Text>
          <Text style={styles.helperText}>
            Choose the option that best matches your current mood, then tap Submit.
          </Text>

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

          {successMessage ? <Text style={styles.successText}>{successMessage}</Text> : null}
          {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

          <Pressable
            style={[
              styles.primaryButton,
              (selectedMood === null || isSubmitting) && styles.disabledButton,
            ]}
            onPress={handleSubmit}
            disabled={selectedMood === null || isSubmitting}
          >
            {isSubmitting ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.primaryButtonText}>Submit</Text>
            )}
          </Pressable>

          <Pressable style={styles.outlineButton} onPress={() => router.back()}>
            <Text style={styles.outlineButtonText}>Back to Home</Text>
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
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    gap: 14,
  },
  question: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.text,
  },
  helperText: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 20,
  },
  optionsList: {
    gap: 10,
    marginVertical: 4,
  },
  optionButton: {
    paddingVertical: 14,
    paddingHorizontal: 16,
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
    fontSize: 16,
    color: COLORS.text,
  },
  optionTextSelected: {
    fontWeight: '600',
  },
  successText: {
    backgroundColor: COLORS.successSoft,
    color: COLORS.successText,
    padding: 12,
    borderRadius: 10,
    fontSize: 14,
  },
  errorText: {
    backgroundColor: COLORS.errorSoft,
    color: COLORS.error,
    padding: 12,
    borderRadius: 10,
    fontSize: 14,
  },
  primaryButton: {
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  outlineButton: {
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  outlineButtonText: {
    color: COLORS.textSecondary,
    fontSize: 15,
    fontWeight: '600',
  },
  disabledButton: {
    opacity: 0.5,
  },
});
