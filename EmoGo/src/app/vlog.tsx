import { CameraType, CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { router, useFocusEffect } from 'expo-router';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { COLORS, uploadVlogToBackend } from '@/emogo';
import { APP_CONFIG } from '../../config';

function RecordedVideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = false;
  });

  return <VideoView player={player} style={styles.previewBox} nativeControls contentFit="contain" />;
}

export default function VlogScreen() {
  const cameraRef = useRef<CameraView>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();

  const [isScreenFocused, setIsScreenFocused] = useState(true);
  const [facing, setFacing] = useState<CameraType>('front');
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);

  const [isUploading, setIsUploading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      setIsScreenFocused(true);
      return () => {
        setIsScreenFocused(false);
      };
    }, [])
  );

  // Simple timer while recording
  useEffect(() => {
    if (!isRecording) {
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRecording]);

  async function handleRequestBothPermissions() {
    await requestCameraPermission();
    await requestMicPermission();
  }

  async function handleStartRecording() {
    if (!cameraRef.current || isRecording) {
      return;
    }
    setErrorMessage(null);
    setUploadSuccess(null);
    setElapsedSeconds(0);
    setIsRecording(true);

    try {
      const result = await cameraRef.current.recordAsync({
        maxDuration: APP_CONFIG.MAX_VLOG_DURATION_SECONDS,
      });
      if (result?.uri) {
        setRecordedUri(result.uri);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Recording failed.';
      setErrorMessage(msg);
    } finally {
      setIsRecording(false);
    }
  }

  function handleStopRecording() {
    if (!cameraRef.current || !isRecording) {
      return;
    }
    cameraRef.current.stopRecording();
  }

  function handleRetake() {
    if (isUploading) {
      return;
    }
    setRecordedUri(null);
    setUploadSuccess(null);
    setErrorMessage(null);
    setElapsedSeconds(0);
  }

  async function handleUpload() {
    if (!recordedUri || isUploading) {
      return;
    }
    setIsUploading(true);
    setUploadSuccess(null);
    setErrorMessage(null);

    try {
      await uploadVlogToBackend(recordedUri);
      setUploadSuccess('Video uploaded successfully.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to upload video.';
      setErrorMessage(`Upload failed: ${msg}`);
    } finally {
      setIsUploading(false);
    }
  }

  if (!cameraPermission || !micPermission) {
    return (
      <SafeAreaView style={styles.centerContainer}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </SafeAreaView>
    );
  }

  if (!cameraPermission.granted || !micPermission.granted) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.permissionCard}>
          <Text style={styles.title}>Camera and Microphone Required</Text>
          <Text style={styles.bodyText}>
            EmoGo only activates the camera and microphone while you are on this screen to record
            a video diary.
          </Text>
          <Pressable style={styles.primaryButton} onPress={handleRequestBothPermissions}>
            <Text style={styles.primaryButtonText}>Grant Permissions</Text>
          </Pressable>
          <Pressable style={styles.outlineButton} onPress={() => Linking.openSettings()}>
            <Text style={styles.outlineButtonText}>Open Device Settings</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {recordedUri ? (
          <View style={styles.card}>
            <Text style={styles.title}>Review Video Diary</Text>
            <Text style={styles.bodyText}>
              Preview your recording below and confirm whether you want to upload it.
            </Text>

            <RecordedVideoPreview uri={recordedUri} />

            {uploadSuccess ? <Text style={styles.successText}>{uploadSuccess}</Text> : null}
            {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

            <View style={styles.rowButtons}>
              <Pressable
                style={[
                  styles.outlineButton,
                  styles.flexButton,
                  isUploading && styles.disabledButton,
                ]}
                onPress={handleRetake}
                disabled={isUploading}
              >
                <Text style={styles.outlineButtonText}>Retake</Text>
              </Pressable>

              {!uploadSuccess ? (
                <Pressable
                  style={[
                    styles.primaryButton,
                    styles.flexButton,
                    isUploading && styles.disabledButton,
                  ]}
                  onPress={handleUpload}
                  disabled={isUploading}
                >
                  {isUploading ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.primaryButtonText}>
                      {errorMessage ? 'Retry Upload' : 'Upload Video'}
                    </Text>
                  )}
                </Pressable>
              ) : (
                <Pressable
                  style={[styles.primaryButton, styles.flexButton]}
                  onPress={() => router.back()}
                >
                  <Text style={styles.primaryButtonText}>Done</Text>
                </Pressable>
              )}
            </View>
          </View>
        ) : (
          <View style={styles.card}>
            <View style={styles.topRow}>
              <Text style={styles.title}>Record Video Diary</Text>
              <Text style={styles.timerText}>
                {elapsedSeconds}s / {APP_CONFIG.MAX_VLOG_DURATION_SECONDS}s
              </Text>
            </View>
            <Text style={styles.bodyText}>
              Maximum {APP_CONFIG.MAX_VLOG_DURATION_SECONDS} seconds at 720p quality for reliable
              upload.
            </Text>

            <View style={styles.cameraWrapper}>
              {isScreenFocused ? (
                <CameraView
                  ref={cameraRef}
                  style={styles.camera}
                  mode="video"
                  videoQuality="720p"
                  facing={facing}
                />
              ) : null}
            </View>

            {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

            <View style={styles.rowButtons}>
              <Pressable
                style={[
                  styles.outlineButton,
                  styles.flexButton,
                  isRecording && styles.disabledButton,
                ]}
                onPress={() => setFacing((prev) => (prev === 'front' ? 'back' : 'front'))}
                disabled={isRecording}
              >
                <Text style={styles.outlineButtonText}>
                  Switch to {facing === 'front' ? 'Back' : 'Front'}
                </Text>
              </Pressable>

              {isRecording ? (
                <Pressable
                  style={[styles.stopButton, styles.flexButton]}
                  onPress={handleStopRecording}
                >
                  <Text style={styles.primaryButtonText}>Stop Recording</Text>
                </Pressable>
              ) : (
                <Pressable
                  style={[styles.primaryButton, styles.flexButton]}
                  onPress={handleStartRecording}
                >
                  <Text style={styles.primaryButtonText}>Start Recording</Text>
                </Pressable>
              )}
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centerContainer: {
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
    paddingBottom: 32,
  },
  permissionCard: {
    margin: 20,
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    gap: 12,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.text,
  },
  timerText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.primary,
  },
  bodyText: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 20,
  },
  cameraWrapper: {
    width: '100%',
    height: 380,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#1E201E',
  },
  camera: {
    flex: 1,
  },
  previewBox: {
    width: '100%',
    height: 360,
    borderRadius: 12,
    backgroundColor: '#1E201E',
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
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
  },
  stopButton: {
    backgroundColor: COLORS.error,
    paddingVertical: 13,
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
    borderColor: COLORS.border,
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: COLORS.card,
  },
  outlineButtonText: {
    color: COLORS.text,
    fontSize: 15,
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
  disabledButton: {
    opacity: 0.5,
  },
});
