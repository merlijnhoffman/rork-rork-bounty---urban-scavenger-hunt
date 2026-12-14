import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  Modal,
  Image,
  useWindowDimensions,
  Linking,
  Platform,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NightPress as TouchableOpacity } from '@/components/NightPress';
import Animated, { cancelAnimation, FadeIn, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import { CameraView, useCameraPermissions } from 'expo-camera';
import QRCode from 'react-native-qrcode-svg';
import {
  X,
  QrCode,
  ScanLine,
  Users,
  Check,
  AlertCircle,
  Clock,
  Navigation,
  Zap,
  RefreshCw,
} from 'lucide-react-native';
import Colors from '@/constants/colors';
import { supabase } from '@/lib/supabase';
import { BOUNTY_SUPABASE_URL, BOUNTY_SUPABASE_ANON_KEY } from '@/lib/bountyBackend';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { displayFont } from '@/constants/typography';

const CODE_EXPIRY_SECONDS = 120;
const MAX_DISTANCE_METERS = 100;

type ConnectMode = 'generate' | 'scan';
type ConnectState = 'idle' | 'loading' | 'success' | 'error';

interface ConnectModalProps {
  visible: boolean;
  onClose: () => void;
  eventId: string;
  onConnectionMade: () => void;
}

export default function ConnectModal({
  visible,
  onClose,
  eventId,
  onConnectionMade,
}: ConnectModalProps) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { t } = useLanguage();
  const [mode, setMode] = useState<ConnectMode>('generate');
  const [connectState, setConnectState] = useState<ConnectState>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [successDistance, setSuccessDistance] = useState<number | null>(null);

  // QR generation state
  const [connectionCode, setConnectionCode] = useState<string | null>(null);
  const [codeTimeLeft, setCodeTimeLeft] = useState<number>(0);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  const qrSize = Math.min(200, Math.max(100, width - 96));
  const pulse = useSharedValue(1);
  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  // Camera/scanner state
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [hasScanned, setHasScanned] = useState<boolean>(false);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [duplicateConnection, setDuplicateConnection] = useState<boolean>(false);
  const [manualCode, setManualCode] = useState<string>('');

  // Reset everything when modal closes
  useEffect(() => {
    if (!visible) {
      setMode('generate');
      setConnectState('idle');
      setErrorMessage('');
      setSuccessDistance(null);
      setConnectionCode(null);
      setCodeTimeLeft(0);
      setHasScanned(false);
      setIsVerifying(false);
      setDuplicateConnection(false);
      setManualCode('');
      if (countdownRef.current) {
        clearInterval(countdownRef.current);
        countdownRef.current = null;
      }
    }
  }, [visible]);

  // Keep the QR itself still and high contrast; only the status light breathes.
  useEffect(() => {
    pulse.value = 1;
    if (!visible || reduced || !(isGenerating || isVerifying || (mode === 'generate' && connectionCode))) return;
    pulse.value = withRepeat(withTiming(0.4, { duration: 1450 }), -1, true);
    return () => cancelAnimation(pulse);
  }, [visible, reduced, isGenerating, isVerifying, mode, connectionCode, pulse]);

  // Countdown timer for code expiry
  useEffect(() => {
    if (codeTimeLeft <= 0) {
      if (countdownRef.current) {
        clearInterval(countdownRef.current);
        countdownRef.current = null;
      }
      if (connectionCode && visible && mode === 'generate') {
        setConnectionCode(null);
      }
      return;
    }
    if (!countdownRef.current) {
      countdownRef.current = setInterval(() => {
        setCodeTimeLeft((prev) => {
          if (prev <= 1) {
            if (countdownRef.current) {
              clearInterval(countdownRef.current);
              countdownRef.current = null;
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (countdownRef.current) {
        clearInterval(countdownRef.current);
        countdownRef.current = null;
      }
    };
  }, [codeTimeLeft, connectionCode, visible, mode]);

  const generateCode = useCallback(async () => {
    if (!user || !eventId) return;
    setIsGenerating(true);
    setConnectState('idle');
    setErrorMessage('');

    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setConnectState('error');
        setErrorMessage(t('errLocationNeeded'));
        setIsGenerating(false);
        return;
      }

      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });

      // Generate a short, human-readable code
      const code = Array.from({ length: 6 }, () =>
        'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random()  * 32)],
      ).join('');

      const expiresAt = new Date(Date.now() + CODE_EXPIRY_SECONDS * 1000).toISOString();

      // Delete any previous codes for this user+event
      await supabase
        .from('connection_codes')
        .delete()
        .eq('user_id', user.id)
        .eq('event_id', eventId);

      const { error } = await supabase.from('connection_codes').insert({
        code,
        user_id: user.id,
        event_id: eventId,
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        expires_at: expiresAt,
      });

      if (error) {
        console.error('[Connect] Error creating code:', error.message);
        setConnectState('error');
        setErrorMessage(t('errGenerate'));
        setIsGenerating(false);
        return;
      }

      setConnectionCode(code);
      setCodeTimeLeft(CODE_EXPIRY_SECONDS);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      console.error('[Connect] Generate error:', err);
      setConnectState('error');
      setErrorMessage(t('errCurrentLocation'));
    } finally {
      setIsGenerating(false);
    }
  }, [user, eventId, t]);

  const verifyConnection = useCallback(
    async (rawCode: string) => {
      setIsVerifying(true);
      setConnectState('loading');
      setErrorMessage('');

      const scannedData = rawCode.trim();

      // The QR data might be a plain code or a JSON payload
      let code = scannedData;
      try {
        const parsed = JSON.parse(scannedData);
        if (parsed && typeof parsed.code === 'string') {
          code = parsed.code;
        }
      } catch {
        // Not JSON, treat as plain code
      }

      if (!user) {
        setConnectState('error');
        setErrorMessage(t('errNotLoggedIn'));
        setIsVerifying(false);
        return;
      }

      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          setConnectState('error');
          setErrorMessage(t('errLocationNeeded'));
          setIsVerifying(false);
          return;
        }

        const location = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });

        const functionEndpoint = `${BOUNTY_SUPABASE_URL}/functions/v1/verify-connection`;

        const response = await fetch(functionEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: BOUNTY_SUPABASE_ANON_KEY,
            Authorization: `Bearer ${BOUNTY_SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            code,
            scannerUserId: user.id,
            eventId,
            scannerLatitude: location.coords.latitude,
            scannerLongitude: location.coords.longitude,
          }),
        });

        const data = await response.json();

        if (data.success) {
          setConnectState('success');
          setSuccessDistance(data.distance ?? null);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          onConnectionMade();
        } else {
          const isDuplicate = data.code === 'ALREADY_CONNECTED';
          setConnectState('error');
          // Surface the exact server reason (distance, expired code, tickets…)
          console.log('[Connect] Verification failed:', data.code ?? '-', data.error ?? '-');
          setErrorMessage(data.error || t('errGeneric'));
          setDuplicateConnection(isDuplicate);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          // Only allow re-scan for retryable errors (distance, expired code, etc.)
          // Duplicate connections are permanent for this event — no point re-scanning
          if (!isDuplicate) {
            setTimeout(() => setHasScanned(false), 2000);
          }
        }
      } catch (err) {
        console.error('[Connect] Verify error:', err);
        setConnectState('error');
        setErrorMessage(t('errVerify'));
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setTimeout(() => setHasScanned(false), 2000);
      } finally {
        setIsVerifying(false);
      }
    },
    [user, eventId, onConnectionMade, t],
  );

  const handleBarcodeScanned = useCallback(
    (result: { type: string; data: string }) => {
      if (hasScanned || isVerifying) return;
      setHasScanned(true);
      void verifyConnection(result.data);
    },
    [hasScanned, isVerifying, verifyConnection],
  );

  // Manual code entry — backup when QR scanning doesn't detect the code
  const handleManualSubmit = useCallback(() => {
    if (isVerifying) return;
    const code = manualCode.trim().toUpperCase();
    if (code.length < 4) {
      setConnectState('error');
      setErrorMessage(t('manualEntryInvalid'));
      return;
    }
    setHasScanned(true);
    void verifyConnection(code);
  }, [manualCode, isVerifying, verifyConnection, t]);

  const switchMode = useCallback((newMode: ConnectMode) => {
    setMode(newMode);
    setConnectState('idle');
    setErrorMessage('');
    setHasScanned(false);
    setDuplicateConnection(false);
    if (newMode === 'scan' && cameraPermission && !cameraPermission.granted) {
      void requestCameraPermission();
    }
  }, [cameraPermission, requestCameraPermission]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const qrPayload = useMemo(() => {
    if (!connectionCode) return '';
    return JSON.stringify({ code: connectionCode, eventId });
  }, [connectionCode, eventId]);

  const qrExpiring = codeTimeLeft <= 30;
  const qrExpired = codeTimeLeft <= 0;

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="none"
      onRequestClose={onClose}
    >
      <View style={[styles.overlay, { paddingTop: insets.top }]}>
        <Animated.View entering={reduced ? undefined : FadeIn.duration(230)} style={styles.scrim} />
        <Animated.View entering={reduced ? undefined : FadeInDown.springify().damping(21).stiffness(200)} style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIcon}>
                <Users color={Colors.accent.primary} size={20} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.headerTitle}>{t('connectTitle')}</Text>
                <Text style={styles.headerSubtitle}>{t('connectSubtitle')}</Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeButton}
              activeOpacity={0.7}
            >
              <X color={Colors.dark.textSecondary} size={20} />
            </TouchableOpacity>
          </View>

          <ScrollView
            key={mode}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          >
          {/* Info banner */}
          <View style={styles.infoBanner}>
            <Zap color={Colors.accent.primary} size={14} />
            <Text style={styles.infoText}>
              {t('connectInfo')}
            </Text>
          </View>

          {/* Mode toggle */}
          <View style={styles.modeToggle}>
            <TouchableOpacity
              style={[styles.modeButton, mode === 'generate' && styles.modeButtonActive]}
              onPress={() => switchMode('generate')}
              activeOpacity={0.8}
            >
              <QrCode
                color={mode === 'generate' ? Colors.accent.primary : Colors.dark.textMuted}
                size={18}
              />
              <Text
                style={[
                  styles.modeButtonText,
                  mode === 'generate' && styles.modeButtonTextActive,
                ]}
              >
                {t('myQr')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modeButton, mode === 'scan' && styles.modeButtonActive]}
              onPress={() => switchMode('scan')}
              activeOpacity={0.8}
            >
              <ScanLine
                color={mode === 'scan' ? Colors.accent.primary : Colors.dark.textMuted}
                size={18}
              />
              <Text
                style={[
                  styles.modeButtonText,
                  mode === 'scan' && styles.modeButtonTextActive,
                ]}
              >
                {t('scan')}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Content */}
          {mode === 'generate' && (
            <View style={styles.generateContent}>
              {!connectionCode && connectState !== 'loading' && (
                <View style={styles.emptyState}>
                  <View style={styles.emptyIconContainer}>
                    <Image accessible={false} source={require('../assets/images/rooftops.jpg')} style={styles.skyline} />
                    <LinearGradient colors={[C.dark.surface, 'rgba(10,10,13,0.42)', C.dark.surface]} style={StyleSheet.absoluteFill} />
                    <QrCode color={Colors.dark.text} size={36} strokeWidth={1.35} />
                  </View>
                  <Text style={styles.emptyTitle}>{t('generateTitle')}</Text>
                  <Text style={styles.emptyText}>
                    {t('generateHint', { meters: MAX_DISTANCE_METERS })}
                  </Text>
                  <TouchableOpacity
                    style={styles.generateButton}
                    onPress={generateCode}
                    disabled={isGenerating}
                    activeOpacity={0.8}
                  >
                    {isGenerating ? (
                      <>
                        <Animated.View style={[styles.waitingDot, pulseStyle]} />
                        <Text style={styles.generateButtonText}>{t('generating')}</Text>
                      </>
                    ) : (
                      <>
                        <QrCode color={C.accent.primary} size={18} />
                        <Text style={styles.generateButtonText}>{t('generateButton')}</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              )}

              {connectionCode && !qrExpired && (
                <View style={styles.qrDisplay}>
                  <View style={styles.qrCard}>
                    <View style={styles.qrCardHeader}>
                      <Clock
                        color={qrExpiring ? Colors.status.danger : Colors.dark.textMuted}
                        size={14}
                      />
                      <Text
                        style={[
                          styles.qrTimer,
                          qrExpiring && styles.qrTimerExpiring,
                        ]}
                      >
                        {t('expiresIn', { time: formatTime(codeTimeLeft) })}
                      </Text>
                    </View>

                    <View style={styles.qrImageContainer}>
                      <View style={styles.qrWhiteBg}>
                        <QRCode
                          value={qrPayload}
                          size={qrSize}
                          color={Colors.dark.background}
                          backgroundColor="#FFFFFF"
                        />
                      </View>
                    </View>

                    <View style={styles.codeDisplayRow}>
                      <Text style={styles.codeLabel}>{t('codeLabel')}</Text>
                      <Text style={styles.codeValue}>{connectionCode}</Text>
                    </View>
                  </View>

                  <View style={styles.qrActions}>
                    <TouchableOpacity
                      style={styles.qrActionButton}
                      onPress={generateCode}
                      activeOpacity={0.7}
                    >
                      <RefreshCw color={Colors.accent.primary} size={16} />
                      <Text style={styles.qrActionButtonText}>{t('refresh')}</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.waitingIndicator}>
                    <Animated.View style={[styles.waitingDot, pulseStyle]} />
                    <Text style={styles.waitingText}>
                      {t('waitingForScan')}
                    </Text>
                  </View>
                </View>
              )}

              {connectionCode && qrExpired && (
                <View style={styles.expiredState}>
                  <View style={styles.expiredIconContainer}>
                    <Clock color={Colors.status.danger} size={36} />
                  </View>
                  <Text style={styles.expiredTitle}>{t('expiredTitle')}</Text>
                  <Text style={styles.expiredText}>
                    {t('expiredText')}
                  </Text>
                  <TouchableOpacity
                    style={styles.generateButton}
                    onPress={generateCode}
                    activeOpacity={0.8}
                  >
                    <QrCode color={C.accent.primary} size={18} />
                    <Text style={styles.generateButtonText}>{t('newQr')}</Text>
                  </TouchableOpacity>
                </View>
              )}

              {connectState === 'error' && !connectionCode && (
                <View style={styles.errorRow}>
                  <AlertCircle color={Colors.status.danger} size={14} />
                  <Text style={styles.errorText}>{errorMessage}</Text>
                </View>
              )}
            </View>
          )}

          {mode === 'scan' && (
            <View style={styles.scanContent}>
              {connectState === 'success' ? (
                <View style={styles.successState}>
                  <View style={styles.successIconContainer}>
                    <Check color={Colors.accent.primary} size={32} />
                  </View>
                  <Text style={styles.successTitle}>{t('connectedTitle')}</Text>
                  <Text style={styles.successText}>
                    {t('connectedText', {
                      distance: successDistance !== null ? ` ${successDistance}m` : '',
                    })}
                  </Text>
                  <TouchableOpacity
                    style={styles.successButton}
                    onPress={onClose}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.successButtonText}>{t('backToHunt')}</Text>
                  </TouchableOpacity>
                </View>
              ) : connectState === 'loading' ? (
                <View style={styles.verifyingState}>
                  <Animated.View style={[styles.verifyingPulse, pulseStyle]} />
                  <Text style={styles.verifyingTitle}>{t('verifying')}</Text>
                  <Text style={styles.verifyingText}>
                    {t('verifyingSub')}
                  </Text>
                </View>
              ) : connectState === 'error' && duplicateConnection ? (
                <View style={styles.duplicateState}>
                  <View style={styles.duplicateIconContainer}>
                    <Users color={Colors.accent.primary} size={40} />
                  </View>
                  <Text style={styles.duplicateTitle}>{t('alreadyConnected')}</Text>
                  <Text style={styles.duplicateText}>
                    {t('alreadyConnectedText')}
                  </Text>
                  <TouchableOpacity
                    style={styles.successButton}
                    onPress={onClose}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.successButtonText}>{t('gotIt')}</Text>
                  </TouchableOpacity>
                </View>
              ) : !cameraPermission?.granted ? (
                <View style={styles.permissionState}>
                  <View style={styles.permissionIconContainer}>
                    <ScanLine color={Colors.accent.primary} size={40} />
                  </View>
                  <Text style={styles.permissionTitle}>{t('cameraRequired')}</Text>
                  <Text style={styles.permissionText}>
                    {cameraPermission?.canAskAgain === false
                      ? t('cameraDenied')
                      : t('cameraAllowed')}
                  </Text>
                  {cameraPermission?.canAskAgain !== false ? (
                    <TouchableOpacity
                      style={styles.generateButton}
                      onPress={requestCameraPermission}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.generateButtonText}>{t('allowCamera')}</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={styles.generateButton}
                      onPress={() => {
                        if (Platform.OS === 'ios') {
                          Linking.openURL('app-settings:');
                        } else {
                          Linking.openSettings();
                        }
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.generateButtonText}>{t('openSettings')}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <View style={styles.cameraContainer}>
                  <View style={styles.cameraWrapper}>
                    <CameraView
                      style={styles.camera}
                      facing="back"
                      onBarcodeScanned={hasScanned ? undefined : handleBarcodeScanned}
                      barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                    />
                    {/* Scan overlay frame */}
                    <View style={styles.scanOverlay} pointerEvents="none">
                      <View style={styles.scanFrame}>
                        <View style={[styles.scanCorner, styles.scanCornerTL]} />
                        <View style={[styles.scanCorner, styles.scanCornerTR]} />
                        <View style={[styles.scanCorner, styles.scanCornerBL]} />
                        <View style={[styles.scanCorner, styles.scanCornerBR]} />
                      </View>
                    </View>
                  </View>

                  <View style={styles.scanInstructions}>
                    <ScanLine color={Colors.accent.primary} size={20} />
                    <Text style={styles.scanInstructionsTitle}>
                      {t('scanPointTitle')}
                    </Text>
                    <Text style={styles.scanInstructionsText}>
                      {t('scanPointSub', { meters: MAX_DISTANCE_METERS })}
                    </Text>
                  </View>

                  {connectState === 'error' && (
                    <View style={styles.scanError}>
                      <AlertCircle color={Colors.status.danger} size={14} />
                      <Text style={styles.scanErrorText}>{errorMessage}</Text>
                    </View>
                  )}

                  {/* Manual code entry — backup when the camera can't detect the QR */}
                  <View style={styles.manualEntry}>
                    <Text style={styles.manualEntryTitle}>{t('manualEntryTitle')}</Text>
                    <View style={styles.manualEntryRow}>
                      <TextInput
                        style={styles.manualEntryInput}
                        value={manualCode}
                        onChangeText={(t: string) => setManualCode(t.toUpperCase())}
                        placeholder={t('manualEntryPlaceholder')}
                        placeholderTextColor={Colors.dark.textMuted}
                        autoCapitalize="characters"
                        autoCorrect={false}
                        maxLength={6}
                        returnKeyType="go"
                        onSubmitEditing={handleManualSubmit}
                      />
                      <TouchableOpacity
                        style={styles.manualEntryButton}
                        onPress={handleManualSubmit}
                        disabled={isVerifying}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.manualEntryButtonText}>{t('manualEntryButton')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              )}
            </View>
          )}

          {/* Footer hint */}
          <View style={styles.footer}>
            <Navigation color={Colors.dark.textMuted} size={12} />
            <Text style={styles.footerText}>
              {t('connectFooter')}
            </Text>
          </View>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const C = Colors;

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.76)',
  },
  sheet: {
    backgroundColor: C.dark.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 560,
    overflow: 'hidden',
    paddingHorizontal: 20,
    paddingTop: 20,
    maxHeight: '96%',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.dark.border,
    borderBottomWidth: 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerIcon: {
    width: 24,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: displayFont,
    fontSize: 16,
    color: C.dark.text,
    letterSpacing: 0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    color: C.dark.textMuted,
    marginTop: 2,
  },
  closeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: C.dark.borderLight,
    paddingVertical: 12,
    gap: 10,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    color: C.dark.textSecondary,
    lineHeight: 19,
  },
  modeToggle: {
    flexDirection: 'row',
    marginBottom: 16,
    gap: 8,
  },
  modeButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderColor: C.dark.borderLight,
    gap: 8,
  },
  modeButtonActive: {
    borderColor: C.accent.primary,
  },
  modeButtonText: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '600',
    color: C.dark.textMuted,
  },
  modeButtonTextActive: {
    color: C.dark.text,
  },

  // Generate mode
  generateContent: {
    alignItems: 'center',
    minHeight: 300,
  },
  emptyState: {
    alignItems: 'center',
    width: '100%',
    paddingBottom: 24,
    justifyContent: 'center',
  },
  emptyIconContainer: {
    width: '100%',
    height: 130,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  skyline: { position: 'absolute', width: '100%', height: '100%', borderRadius: 10 },
  emptyTitle: {
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '500',
    color: C.dark.text,
    marginBottom: 10,
  },
  emptyText: {
    fontSize: 14,
    color: C.dark.textSecondary,
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 300,
    marginBottom: 24,
  },
  generateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.25,
    borderColor: C.accent.primary,
    paddingVertical: 14,
    width: '100%',
    paddingHorizontal: 28,
    borderRadius: 14,
    gap: 8,
  },
  generateButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: C.accent.primary,
    flexShrink: 1,
    textAlign: 'center',
    letterSpacing: 0.3,
  },

  // QR display
  qrDisplay: {
    alignItems: 'center',
    width: '100%',
  },
  qrCard: {
    paddingTop: 4,
    alignItems: 'center',
    width: '100%',
  },
  qrCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 16,
  },
  qrTimer: {
    fontVariant: ['tabular-nums'],
    fontSize: 13,
    fontWeight: '600' as const,
    color: C.dark.textMuted,
  },
  qrTimerExpiring: {
    color: C.status.danger,
  },
  qrImageContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  qrWhiteBg: {
    padding: 24,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
  },
  codeDisplayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  codeLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: C.dark.textMuted,
    letterSpacing: 2,
  },
  codeValue: {
    fontSize: 18,
    fontWeight: '500',
    color: C.dark.text,
    letterSpacing: 3,
  },
  qrActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  qrActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.dark.border,
  },
  qrActionButtonText: {
    fontSize: 13,
    fontWeight: '600' as const,
    color: C.accent.primary,
  },
  waitingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    marginBottom: 12,
  },
  waitingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.accent.primary,
  },
  waitingText: {
    flexShrink: 1,
    fontSize: 13,
    color: C.dark.textSecondary,
    fontWeight: '500' as const,
  },

  // Expired
  expiredState: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: 32,
  },
  expiredIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: C.dark.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  expiredTitle: {
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '500',
    color: C.dark.text,
    marginBottom: 8,
  },
  expiredText: {
    fontSize: 14,
    color: C.dark.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 280,
    marginBottom: 24,
  },

  // Scan mode
  scanContent: {
    minHeight: 300,
  },
  cameraContainer: {
    flexGrow: 1,
  },
  cameraWrapper: {
    position: 'relative',
    borderRadius: 20,
    overflow: 'hidden',
    height: 260,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: C.dark.border,
  },
  camera: {
    flex: 1,
  },
  scanOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanFrame: {
    width: 200,
    height: 200,
    position: 'relative',
  },
  scanCorner: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderColor: C.accent.primary,
  },
  scanCornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderTopLeftRadius: 8,
  },
  scanCornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderTopRightRadius: 8,
  },
  scanCornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderBottomLeftRadius: 8,
  },
  scanCornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderBottomRightRadius: 8,
  },
  scanInstructions: {
    alignItems: 'center',
    gap: 6,
  },
  scanInstructionsTitle: {
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '600',
    color: C.dark.text,
  },
  scanInstructionsText: {
    textAlign: 'center',
    fontSize: 13,
    color: C.dark.textSecondary,
  },
  scanError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.dark.background,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 14,
  },
  scanErrorText: {
    flex: 1,
    fontSize: 13,
    color: C.dark.textSecondary,
    fontWeight: '500' as const,
  },

  // Manual code entry
  manualEntry: {
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: C.dark.border,
  },
  manualEntryTitle: {
    letterSpacing: 1,
    fontSize: 13,
    color: C.dark.textMuted,
    textAlign: 'center' as const,
    marginBottom: 10,
  },
  manualEntryRow: {
    flexDirection: 'row' as const,
    gap: 10,
  },
  manualEntryInput: {
    flex: 1,
    backgroundColor: C.dark.card,
    borderWidth: 1,
    borderColor: C.dark.border,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 18,
    fontWeight: '500',
    color: C.dark.text,
    letterSpacing: 4,
    textAlign: 'center' as const,
  },
  manualEntryButton: {
    maxWidth: '48%',
    borderWidth: 1.25,
    borderColor: C.accent.primary,
    borderRadius: 12,
    paddingHorizontal: 14,
    justifyContent: 'center' as const,
  },
  manualEntryButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: C.accent.primary,
    flexShrink: 1,
    textAlign: 'center',
  },

  // Permission state
  permissionState: {
    alignItems: 'center',
    paddingVertical: 32,
    flexGrow: 1,
    justifyContent: 'center',
  },
  permissionIconContainer: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: C.dark.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.2)',
  },
  permissionTitle: {
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '500',
    color: C.dark.text,
    marginBottom: 8,
  },
  permissionText: {
    fontSize: 14,
    color: C.dark.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 280,
    marginBottom: 24,
  },
  settingsLink: {
    marginTop: 12,
  },
  settingsLinkText: {
    fontSize: 14,
    color: C.accent.primary,
    fontWeight: '600' as const,
  },

  // Success state
  successState: {
    alignItems: 'center',
    paddingVertical: 32,
    flexGrow: 1,
    justifyContent: 'center',
  },
  successIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 28,
    backgroundColor: C.dark.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
    borderWidth: 1,
    borderColor: C.dark.borderLight,
  },
  successTitle: {
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '600',
    color: C.dark.text,
    marginBottom: 10,
    letterSpacing: 0.5,
  },
  successText: {
    fontSize: 15,
    color: C.dark.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    maxWidth: 300,
    marginBottom: 28,
  },
  successButton: {
    borderWidth: 1.25,
    borderColor: C.accent.primary,
    paddingVertical: 14,
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 32,
    borderRadius: 14,
  },
  successButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: C.accent.primary,
    flexShrink: 1,
    textAlign: 'center',
  },

  // Duplicate connection state
  duplicateState: {
    alignItems: 'center',
    paddingVertical: 32,
    flexGrow: 1,
    justifyContent: 'center',
  },
  duplicateIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 28,
    backgroundColor: C.dark.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.25)',
  },
  duplicateTitle: {
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '600',
    color: C.dark.text,
    marginBottom: 10,
    letterSpacing: 0.5,
  },
  duplicateText: {
    fontSize: 15,
    color: C.dark.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    maxWidth: 300,
    marginBottom: 28,
  },

  // Verifying state
  verifyingState: {
    alignItems: 'center',
    paddingVertical: 48,
    flexGrow: 1,
    justifyContent: 'center',
  },
  verifyingPulse: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: C.accent.primary,
    marginBottom: 20,
  },
  verifyingTitle: {
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '600',
    color: C.dark.text,
    marginBottom: 8,
  },
  verifyingText: {
    fontSize: 14,
    color: C.dark.textSecondary,
  },

  // Error row (generate mode)
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.dark.background,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 16,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: C.dark.textSecondary,
    fontWeight: '500' as const,
  },

  // Footer
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 16,
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: C.dark.border,
  },
  footerText: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 12,
    color: C.dark.textMuted,
    fontWeight: '500' as const,
  },
});
