import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Image,
  ScrollView,
  Alert,
  TextInput,
  Platform,
  Linking,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NightPress as TouchableOpacity } from '@/components/NightPress';
import Animated, { cancelAnimation, FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import { CameraView, useCameraPermissions } from 'expo-camera';
import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
} from 'expo-audio';
import {
  ArrowLeft,
  Crosshair,
  Radio,
  RadioTower,
  MapPin,
  Lock,
  Eye,
  EyeOff,
  Activity,
  CheckCircle2,
  AlertCircle,
  Zap,
  Shield,
  ScanLine,
  Trophy,
  X,
  Crown,
  Loader,
} from 'lucide-react-native';
import { router } from 'expo-router';
import Colors from '@/constants/colors';
import { useGameStore } from '@/store/game-store';
import { supabase } from '@/lib/supabase';
import { BOUNTY_SUPABASE_URL, BOUNTY_SUPABASE_ANON_KEY } from '@/lib/bountyBackend';
import { useLanguage } from '@/contexts/LanguageContext';
import { useQuery } from '@tanstack/react-query';
import { useEventZone } from '@/hooks/useEventZone';
import EventZoneMap from '@/components/EventZoneMap';
import { displayFont } from '@/constants/typography';

const C = Colors;

const UPDATE_INTERVAL_MS = 5000;
const STALE_THRESHOLD_MS = 5 * 60 * 1000;

type BroadcastState = 'idle' | 'starting' | 'live' | 'paused' | 'error';

type WinnerScanState = 'idle' | 'scanning' | 'verifying' | 'success' | 'error';

type VerificationPayload = {
  userId: string;
  verificationCode: string;
  eventId: string;
};

type WinnerInfo = {
  winnerUserId: string;
  winnerEmail: string | null;
  declaredAt: string;
} | null;

export default function BountyModeScreen() {
  const insets = useSafeAreaInsets();
  const { currentEvent } = useGameStore();
  const { t } = useLanguage();

  const [accessCode, setAccessCode] = useState<string>('');
  const [codeVisible, setCodeVisible] = useState<boolean>(false);
  const [broadcastState, setBroadcastState] = useState<BroadcastState>('idle');
  const [currentLocation, setCurrentLocation] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number | null;
    heading: number | null;
    speed: number | null;
  } | null>(null);
  const [lastUpdate, setLastUpdate] = useState<number | null>(null);
  const [updateCount, setUpdateCount] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Winner declaration state (QR scanner shown while broadcasting)
  const [showWinnerScanner, setShowWinnerScanner] = useState<boolean>(false);
  const [winnerScanState, setWinnerScanState] = useState<WinnerScanState>('idle');
  const [winnerScanError, setWinnerScanError] = useState<string>('');
  const [declaredWinner, setDeclaredWinner] = useState<WinnerInfo>(null);
  const [hasScanned, setHasScanned] = useState<boolean>(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  // Stable ref so the realtime effect doesn't re-run on every query re-render
  const winnerRefetchRef = useRef<(() => void) | null>(null);

  const reduced = useReducedMotion();
  const pulse = useSharedValue(1);
  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));
  const glow = useSharedValue(0);
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  const watchSubRef = useRef<Location.LocationSubscription | null>(null);
  const isBroadcastingRef = useRef<boolean>(false);
  const accessCodeRef = useRef<string>('');

  // Zone boundary alert state
  const [isOutsideZone, setIsOutsideZone] = useState<boolean | null>(null);
  const [showOutsideAlert, setShowOutsideAlert] = useState<boolean>(false);
  const wasOutsideRef = useRef<boolean>(false);
  const alertSoundRef = useRef<AudioPlayer | null>(null);
  const lastAlertAtRef = useRef<number>(0);

  // Keep refs in sync
  useEffect(() => {
    accessCodeRef.current = accessCode;
  }, [accessCode]);

  // Fetch the hunt zone for this event so the bounty can see if they're in it
  const { zone: eventZone, currentRadius: currentZoneRadius, refetch: refetchZone } = useEventZone(
    currentEvent?.id,
    !!currentEvent,
  );

  // Refetch the zone the moment broadcasting goes live, so the bounty sees
  // the current zone immediately rather than waiting for the next poll.
  useEffect(() => {
    if (broadcastState === 'live') {
      void refetchZone();
    }
  }, [broadcastState, refetchZone]);

  // Pulse animation when live
  useEffect(() => {
    pulse.value = 1;
    if (reduced || broadcastState !== 'live') return;
    pulse.value = withRepeat(withTiming(0.5, { duration: 1450 }), -1, true);
    return () => cancelAnimation(pulse);
  }, [broadcastState, pulse, reduced]);

  useEffect(() => {
    glow.value = 0;
    if (reduced || winnerScanState !== 'success' || !showWinnerScanner) return;
    glow.value = withSequence(withTiming(1, { duration: 420 }), withTiming(0, { duration: 1050 }));
    return () => cancelAnimation(glow);
  }, [winnerScanState, showWinnerScanner, reduced, glow]);

  // Fetch the event's bounty_access_code (if admin pre-assigned it, show a hint)
  const codeQuery = useQuery({
    queryKey: ['bounty-access-code', currentEvent?.id],
    queryFn: async () => {
      if (!currentEvent) return null;
      const { data, error } = await supabase
        .from('events')
        .select('bounty_access_code, status')
        .eq('id', currentEvent.id)
        .maybeSingle();
      if (error) {
        console.error('[BountyMode] Error fetching access code:', error.message);
        return null;
      }
      return data as { bounty_access_code: string | null; status: string } | null;
    },
    enabled: !!currentEvent,
    staleTime: 30000,
  });

  // Check if there's an existing active broadcast
  const existingBroadcastQuery = useQuery({
    queryKey: ['existing-bounty-location', currentEvent?.id],
    queryFn: async () => {
      if (!currentEvent) return null;
      const { data, error } = await supabase
        .from('bounty_locations')
        .select('is_active, updated_at, latitude, longitude')
        .eq('event_id', currentEvent.id)
        .maybeSingle();
      if (error) return null;
      return data;
    },
    enabled: !!currentEvent,
    staleTime: 5000,
  });

  // Check if a winner has already been declared for this event
  const winnerQuery = useQuery<WinnerInfo>({
    queryKey: ['event-winner', currentEvent?.id],
    queryFn: async () => {
      if (!currentEvent) return null;
      const { data, error } = await supabase
        .from('event_winners')
        .select('winner_user_id, winner_email, declared_at')
        .eq('event_id', currentEvent.id)
        .maybeSingle();
      if (error) {
        console.error('[BountyMode] Error fetching winner:', error.message);
        return null;
      }
      if (!data) return null;
      return {
        winnerUserId: (data as any).winner_user_id,
        winnerEmail: (data as any).winner_email ?? null,
        declaredAt: (data as any).declared_at,
      };
    },
    enabled: !!currentEvent,
    staleTime: 10000,
    refetchInterval: 15000,
  });

  useEffect(() => {
    if (winnerQuery.data) {
      setDeclaredWinner(winnerQuery.data);
    }
  }, [winnerQuery.data]);

  // Keep the refetch ref in sync so the realtime subscription can call it
  // without depending on the entire winnerQuery object (which changes every render)
  useEffect(() => {
    winnerRefetchRef.current = () => void winnerQuery.refetch();
  }, [winnerQuery]);

  // Realtime: listen for a winner being declared while broadcasting
  useEffect(() => {
    if (!currentEvent) return;
    const channelName = `bounty-winner-${currentEvent.id}-${Date.now()}`;
    const sub = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'event_winners',
          filter: `event_id=eq.${currentEvent.id}`,
        },
        (payload) => {
          const row = payload.new as any;
          setDeclaredWinner({
            winnerUserId: row.winner_user_id,
            winnerEmail: row.winner_email ?? null,
            declaredAt: row.declared_at,
          });
          setShowWinnerScanner(false);
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'events',
          filter: `id=eq.${currentEvent.id}`,
        },
        () => {
          // Event status changed (likely to completed) — refetch winner
          winnerRefetchRef.current?.();
        },
      )
      .subscribe();

    return () => {
      void sub.unsubscribe();
    };
  }, [currentEvent]);

  const sendLocationUpdate = useCallback(
    async (loc: {
      latitude: number;
      longitude: number;
      accuracy: number | null;
      heading: number | null;
      speed: number | null;
    }) => {
      const code = accessCodeRef.current;
      if (!code || !currentEvent) return;

      try {
        const endpoint = `${BOUNTY_SUPABASE_URL}/functions/v1/update-bounty-location`;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: BOUNTY_SUPABASE_ANON_KEY,
            Authorization: `Bearer ${BOUNTY_SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            accessCode: code,
            eventId: currentEvent.id,
            latitude: loc.latitude,
            longitude: loc.longitude,
            accuracy: loc.accuracy,
            heading: loc.heading,
            speed: loc.speed,
          }),
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          console.warn('[BountyMode] Location update failed:', response.status, JSON.stringify(result));
          const msg = result.error || 'Failed to update location';
          if (msg.includes('Invalid access code')) {
            setErrorMsg(t('errInvalidAccessCode'));
            setBroadcastState('error');
            // Stop broadcasting
            isBroadcastingRef.current = false;
            if (watchSubRef.current) {
              await watchSubRef.current.remove();
              watchSubRef.current = null;
            }
          } else if (msg.includes('hunt has ended')) {
            setErrorMsg(t('errBroadcastEnded'));
            setBroadcastState('error');
            isBroadcastingRef.current = false;
            if (watchSubRef.current) {
              await watchSubRef.current.remove();
              watchSubRef.current = null;
            }
          } else {
            console.warn('[BountyMode] Update error:', msg);
          }
          return;
        }

        setLastUpdate(Date.now());
        setUpdateCount((prev) => prev + 1);
        setErrorMsg(null);
      } catch (err) {
        console.error('[BountyMode] Network error sending location:', err);
      }
    },
    [currentEvent],
  );

  const startBroadcast = useCallback(async () => {
    if (!accessCode.trim()) {
      Alert.alert(t('errAccessCodeRequiredTitle'), t('errAccessCodeRequired'));
      return;
    }
    if (!currentEvent) {
      Alert.alert(t('errNoEventTitle'), t('errNoEvent'));
      return;
    }

    setBroadcastState('starting');
    setErrorMsg(null);
    setIsOutsideZone(null);
    wasOutsideRef.current = false;
    setShowOutsideAlert(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    try {
      // 1. Request location permission (always)
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setErrorMsg(t('errLocationPermissionBcast'));
        setBroadcastState('error');
        Alert.alert(
          t('locationNeededTitle'),
          t('locationNeededMsg'),
          [
            { text: t('cancel'), style: 'cancel' },
            { text: t('openSettings'), onPress: () => Linking.openSettings() },
          ],
        );
        return;
      }

      // 2. Get initial position
      const initialPos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });

      const locData = {
        latitude: initialPos.coords.latitude,
        longitude: initialPos.coords.longitude,
        accuracy: initialPos.coords.accuracy ?? null,
        heading: initialPos.coords.heading ?? null,
        speed: initialPos.coords.speed ?? null,
      };

      setCurrentLocation(locData);
      await sendLocationUpdate(locData);

      // 3. Start watching position
      const subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: UPDATE_INTERVAL_MS,
          distanceInterval: 5,
        },
        (position) => {
          const newLoc = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy ?? null,
            heading: position.coords.heading ?? null,
            speed: position.coords.speed ?? null,
          };
          setCurrentLocation(newLoc);
          if (isBroadcastingRef.current) {
            void sendLocationUpdate(newLoc);
          }
        },
      );

      watchSubRef.current = subscription;
      isBroadcastingRef.current = true;
      setBroadcastState('live');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      console.error('[BountyMode] Error starting broadcast:', err);
      setErrorMsg(t('errBroadcastStart'));
      setBroadcastState('error');
    }
  }, [accessCode, currentEvent, sendLocationUpdate]);

  const stopBroadcast = useCallback(async () => {
    isBroadcastingRef.current = false;
    setBroadcastState('paused');

    if (watchSubRef.current) {
      try {
        await watchSubRef.current.remove();
      } catch {}
      watchSubRef.current = null;
    }

    // Deactivate in database
    if (currentEvent && accessCode.trim() && currentLocation) {
      try {
        const endpoint = `${BOUNTY_SUPABASE_URL}/functions/v1/update-bounty-location`;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: BOUNTY_SUPABASE_ANON_KEY,
            Authorization: `Bearer ${BOUNTY_SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            accessCode: accessCode.trim(),
            eventId: currentEvent.id,
            latitude: currentLocation.latitude,
            longitude: currentLocation.longitude,
            deactivate: true,
          }),
        });
        if (!response.ok) {
          const body = await response.text();
          console.warn('[BountyMode] Deactivate failed:', response.status, body);
        }
      } catch (err) {
        console.error('[BountyMode] Error deactivating:', err);
      }
    }

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }, [currentEvent, accessCode, currentLocation]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      isBroadcastingRef.current = false;
      if (watchSubRef.current) {
        void watchSubRef.current.remove();
        watchSubRef.current = null;
      }
      if (alertSoundRef.current) {
        void alertSoundRef.current.release();
        alertSoundRef.current = null;
      }
    };
  }, []);

  // Auto-stop when event ends
  useEffect(() => {
    if (currentEvent?.status === 'completed' && broadcastState === 'live') {
      void stopBroadcast();
      setErrorMsg(t('errBroadcastEnded'));
      setBroadcastState('error');
    }
  }, [currentEvent?.status, broadcastState, stopBroadcast]);

  const formatCoords = (lat: number, lng: number): string => {
    const latDir = lat >= 0 ? 'N' : 'S';
    const lngDir = lng >= 0 ? 'E' : 'W';
    return `${Math.abs(lat).toFixed(5)}° ${latDir}  ${Math.abs(lng).toFixed(5)}° ${lngDir}`;
  };

  const formatTimeAgo = (timestamp: number | null): string => {
    if (!timestamp) return t('never');
    const diff = Date.now() - timestamp;
    if (diff < 5000) return t('justNow');
    if (diff < 60000) return t('secondsAgo', { n: Math.round(diff / 1000) });
    return t('minutesAgo', { n: Math.round(diff / 60000) });
  };

  const isLive = broadcastState === 'live';
  const isStarting = broadcastState === 'starting';
  const hasError = broadcastState === 'error';
  const isPaused = broadcastState === 'paused';
  const showCodeEntry = broadcastState === 'idle' || hasError || isPaused;

  // Preload the boundary-alert sound when broadcasting starts; unload on stop
  useEffect(() => {
    if (!isLive) return;
    let cancelled = false;
    (async () => {
      try {
        await setAudioModeAsync({ playsInSilentMode: true });
        const player = createAudioPlayer(require('../assets/notification_sound.wav'));
        if (cancelled) {
          player.release();
          return;
        }
        alertSoundRef.current = player;
      } catch (err) {
        console.warn('[BountyMode] Could not preload alert sound:', err);
      }
    })();

    return () => {
      cancelled = true;
      if (alertSoundRef.current) {
        alertSoundRef.current.release();
        alertSoundRef.current = null;
      }
    };
  }, [isLive]);

  // Haversine distance between two coords in meters
  const haversineMeters = (
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number => {
    const R = 6371000;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  };

  // Fire the boundary-exit alert: strong haptic pattern + sound + banner
  const fireBoundaryAlert = useCallback(() => {
    const now = Date.now();
    // Throttle to once per 10s even if effect re-runs
    if (now - lastAlertAtRef.current < 10000) return;
    lastAlertAtRef.current = now;

    setShowOutsideAlert(true);

    // Heavy haptic pattern: warning + error
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    setTimeout(() => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    }, 350);

    // Play the alert sound (reload if it failed before)
    (async () => {
      try {
        const sound = alertSoundRef.current;
        if (sound) {
          await sound.seekTo(0);
          sound.play();
        } else {
          const newSound = createAudioPlayer(require('../assets/notification_sound.wav'));
          alertSoundRef.current = newSound;
          newSound.play();
        }
      } catch (err) {
        console.warn('[BountyMode] Alert sound playback failed:', err);
      }
    })();
  }, []);

  // Watch the bounty's position against the zone boundary and fire an alert on exit
  useEffect(() => {
    if (!isLive || !currentLocation || !eventZone || currentZoneRadius === null) {
      setIsOutsideZone(null);
      wasOutsideRef.current = false;
      return;
    }

    const distance = haversineMeters(
      currentLocation.latitude,
      currentLocation.longitude,
      eventZone.centerLatitude,
      eventZone.centerLongitude,
    );
    const outside = distance > currentZoneRadius;
    setIsOutsideZone(outside);

    if (outside && !wasOutsideRef.current) {
      // Transition: inside -> outside
      fireBoundaryAlert();
    } else if (!outside && wasOutsideRef.current) {
      // Transition: outside -> inside, clear the banner
      setShowOutsideAlert(false);
    }
    wasOutsideRef.current = outside;
  }, [isLive, currentLocation, eventZone, currentZoneRadius, fireBoundaryAlert]);

  // Parse the verification QR payload scanned from a player's screen
  const parseVerificationPayload = (raw: string): VerificationPayload | null => {
    const trimmed = raw.trim();
    try {
      const parsed = JSON.parse(trimmed);
      if (
        parsed &&
        typeof parsed.userId === 'string' &&
        typeof parsed.verificationCode === 'string' &&
        typeof parsed.eventId === 'string'
      ) {
        return parsed as VerificationPayload;
      }
    } catch {
      // Not JSON — fall through
    }
    return null;
  };

  const handleWinnerScanned = useCallback(
    async (result: { type: string; data: string }) => {
      if (hasScanned || winnerScanState === 'verifying') return;
      setHasScanned(true); // Debounce immediately — prevent rapid-fire callbacks

      const payload = parseVerificationPayload(result.data);
      if (!payload) {
        setWinnerScanState('error');
        setWinnerScanError(t('errNotVerificationQr'));
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setTimeout(() => {
          setHasScanned(false);
          setWinnerScanState('scanning');
        }, 1800);
        return;
      }

      if (!currentEvent || payload.eventId !== currentEvent.id) {
        setWinnerScanState('error');
        setWinnerScanError(t('errWrongEventQr'));
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setTimeout(() => {
          setHasScanned(false);
          setWinnerScanState('scanning');
        }, 1800);
        return;
      }

      setWinnerScanState('verifying');
      setWinnerScanError('');

      const code = accessCodeRef.current;
      const loc = currentLocation;

      if (!code) {
        setWinnerScanState('error');
        setWinnerScanError(t('errAccessCodeMissing'));
        setHasScanned(false);
        return;
      }

      if (!loc) {
        setWinnerScanState('error');
        setWinnerScanError(t('errGpsUnavailable'));
        setHasScanned(false);
        return;
      }

      try {
        const endpoint = `${BOUNTY_SUPABASE_URL}/functions/v1/declare-winner`;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: BOUNTY_SUPABASE_ANON_KEY,
            Authorization: `Bearer ${BOUNTY_SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            accessCode: code,
            eventId: currentEvent.id,
            playerUserId: payload.userId,
            verificationCode: payload.verificationCode,
            bountyLatitude: loc.latitude,
            bountyLongitude: loc.longitude,
          }),
        });

        const data = await response.json();

        if (!response.ok) {
          console.warn('[BountyMode] Declare winner failed:', response.status, JSON.stringify(data));
        }

        if (response.ok && data.success) {
          setWinnerScanState('success');
          setDeclaredWinner({
            winnerUserId: data.winnerUserId,
            winnerEmail: data.winnerEmail ?? null,
            declaredAt: data.declaredAt,
          });
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          // Realtime will propagate to all players; also stop broadcasting.
          setTimeout(() => {
            setShowWinnerScanner(false);
            void stopBroadcast();
          }, 2200);
        } else {
          setWinnerScanState('error');
          setWinnerScanError(data.error || t('errDeclareFailed'));
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          setHasScanned(false);
          setTimeout(() => setWinnerScanState('scanning'), 2200);
        }
      } catch (err) {
        console.error('[BountyMode] Declare winner error:', err);
        setWinnerScanState('error');
        setWinnerScanError(t('errNetworkGeneric'));
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setHasScanned(false);
        setTimeout(() => setWinnerScanState('scanning'), 2000);
      }
    },
    [hasScanned, winnerScanState, currentEvent, currentLocation, stopBroadcast],
  );

  const openWinnerScanner = useCallback(async () => {
    if (!isLive) {
      Alert.alert('Not Broadcasting', 'You must be broadcasting to declare a winner.');
      return;
    }
    if (declaredWinner) {
      Alert.alert('Winner Already Declared', 'A winner has already been declared for this event.');
      return;
    }
    if (!cameraPermission?.granted) {
      const { status } = await requestCameraPermission();
      if (status !== 'granted') {
        Alert.alert(
          'Camera Needed',
          'Bounty Mode needs camera access to scan a player\'s verification QR code.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings() },
          ],
        );
        return;
      }
    }
    setWinnerScanState('scanning');
    setWinnerScanError('');
    setHasScanned(false);
    setShowWinnerScanner(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  }, [isLive, declaredWinner, cameraPermission, requestCameraPermission]);

  return (
    <Animated.View entering={reduced ? undefined : FadeIn.duration(350)} style={styles.container}>
        {/* Header */}
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => {
              if (isLive) {
                Alert.alert(
                  t('stopBroadcastTitle'),
                  t('stopBroadcastMsg'),
                  [
                    { text: t('keepBroadcasting'), style: 'cancel' },
                    {
                      text: t('stopAndLeave'),
                      style: 'destructive',
                      onPress: async () => {
                        await stopBroadcast();
                        router.back();
                      },
                    },
                  ],
                );
              } else {
                router.back();
              }
            }}
            activeOpacity={0.7}
          >
            <ArrowLeft color={C.dark.text} size={24} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('bountyModeTitle')}</Text>
          <View style={{ width: 44 }} />
        </View>

        <ScrollView
          style={styles.scrollContainer}
          contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
          showsVerticalScrollIndicator={false}
        >
          {/* Status Banner */}
          <View style={[styles.statusBanner, isLive && styles.statusBannerLive]}>
            <Image accessible={false} source={require('../assets/images/rooftops.jpg')} style={styles.skyline} />
            <LinearGradient colors={[C.dark.background, 'rgba(10,10,13,0.15)', 'rgba(10,10,13,0.82)', C.dark.background]} locations={[0, 0.3, 0.72, 1]} style={StyleSheet.absoluteFill} />
            <View style={styles.statusIconRow}>
              {isLive ? (
                <Animated.View style={pulseStyle}>
                  <RadioTower color={C.accent.teal} size={21} />
                </Animated.View>
              ) : isStarting ? (
                <Activity color={C.accent.primary} size={21} />
              ) : hasError ? (
                <AlertCircle color={C.status.danger} size={21} />
              ) : (
                <Radio color={C.dark.textMuted} size={21} />
              )}
              <Text
                style={[
                  styles.statusText,
                  isLive && styles.statusTextLive,
                  hasError && styles.statusTextError,
                ]}
              >
                {isLive
                  ? t('statusBroadcasting')
                  : isStarting
                  ? t('statusStarting')
                  : hasError
                  ? t('statusError')
                  : isPaused
                  ? t('statusPaused')
                  : t('statusOffline')}
              </Text>
            </View>
            <Text style={styles.statusSubtext}>
              {isLive
                ? t('statusSubLive')
                : isStarting
                ? t('statusSubStarting')
                : hasError
                ? errorMsg || t('somethingWentWrong')
                : isPaused
                ? t('statusSubPaused')
                : t('statusSubIdle')}
            </Text>
          </View>

          {/* Outside-Zone Boundary Alert */}
          {isLive && showOutsideAlert && isOutsideZone && (
            <Animated.View style={[styles.zoneAlertBanner]}>
              <View style={styles.zoneAlertIconRow}>
                <Animated.View style={pulseStyle}>
                  <AlertCircle color={C.status.danger} size={24} />
                </Animated.View>
                <Text style={styles.zoneAlertTitle}>{t('leftZoneTitle')}</Text>
              </View>
              <Text style={styles.zoneAlertBody}>
                {t('leftZoneBody')}
              </Text>
            </Animated.View>
          )}

          {/* Inside-Zone reassurance banner (subtle, only when live & back inside after being out) */}
          {isLive && isOutsideZone === false && wasOutsideRef.current && (
            <View style={styles.zoneReassuranceBanner}>
              <CheckCircle2 color={C.status.success} size={18} />
              <Text style={styles.zoneReassuranceText}>
                {t('backInZone')}
              </Text>
            </View>
          )}

          {/* Access Code Entry */}
          {showCodeEntry && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>{t('accessCodeLabel')}</Text>
              <View style={styles.codeInputContainer}>
                <Lock color={C.dark.textMuted} size={18} style={{ marginLeft: 4 }} />
                <TextInput
                  style={styles.codeInput}
                  placeholder="BOUNTY-CITY-XXXXX"
                  placeholderTextColor={C.dark.textMuted}
                  value={accessCode}
                  onChangeText={setAccessCode}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  secureTextEntry={!codeVisible}
                  returnKeyType="done"
                  editable={!isStarting}
                />
                <TouchableOpacity
                  onPress={() => setCodeVisible(!codeVisible)}
                  style={styles.eyeButton}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  {codeVisible ? (
                    <EyeOff color={C.dark.textMuted} size={18} />
                  ) : (
                    <Eye color={C.dark.textMuted} size={18} />
                  )}
                </TouchableOpacity>
              </View>
              <Text style={styles.helperText}>
                {t('accessCodeHelper')}
              </Text>

              {/* Prefilled hint */}
              {codeQuery.data?.bounty_access_code &&
                codeQuery.data.bounty_access_code.length > 0 &&
                !accessCode && (
                  <TouchableOpacity
                    style={styles.prefillButton}
                    onPress={() => setAccessCode(codeQuery.data!.bounty_access_code!)}
                    activeOpacity={0.7}
                  >
                    <Zap color={C.accent.primary} size={14} />
                    <Text style={styles.prefillText}>{t('useAssignedCode')}</Text>
                  </TouchableOpacity>
                )}
            </View>
          )}

          {/* Live Info */}
          {isLive && currentLocation && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>{t('yourPositionLabel')}</Text>
              <View style={styles.coordsCard}>
                <View style={styles.coordsRow}>
                  <MapPin color={C.accent.primary} size={18} />
                  <Text style={styles.coordsText}>
                    {formatCoords(currentLocation.latitude, currentLocation.longitude)}
                  </Text>
                </View>
                {currentLocation.accuracy != null && (
                  <View style={styles.coordsRow}>
                    <Crosshair color={C.dark.textMuted} size={16} />
                    <Text style={styles.coordsSubtext}>
                      {t('gpsAccuracy', { m: Math.round(currentLocation.accuracy) })}
                    </Text>
                  </View>
                )}
                <View style={styles.coordsRow}>
                  <CheckCircle2 color={C.status.success} size={16} />
                  <Text style={styles.coordsSubtext}>{t('lastSent', { time: formatTimeAgo(lastUpdate) })}</Text>
                </View>
                <View style={styles.coordsRow}>
                  <Radio color={C.dark.textMuted} size={16} />
                  <Text style={styles.coordsSubtext}>
                    {t('updatesSent', { n: updateCount })}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* Zone Map — let the bounty see if they're inside the hunt zone */}
          {isLive && eventZone && currentZoneRadius !== null && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>{t('huntZoneLabel')}</Text>
              <EventZoneMap
                centerLatitude={eventZone.centerLatitude}
                centerLongitude={eventZone.centerLongitude}
                radiusMeters={currentZoneRadius}
                zoneName={eventZone.zoneName ?? undefined}
                bountyLatitude={currentLocation?.latitude ?? null}
                bountyLongitude={currentLocation?.longitude ?? null}
                bountyActive={isLive}
              />
              <Text style={styles.zoneHelperText}>
                {t('zoneHelper')}
              </Text>
            </View>
          )}

          {/* Winner Declaration Section (only while broadcasting) */}
          {isLive && currentEvent && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>{t('declareWinnerLabel')}</Text>
              {declaredWinner ? (
                <View style={styles.winnerDeclaredCard}>
                  <View style={styles.winnerCrownRow}>
                    <Crown color={C.accent.primary} size={26} />
                    <Text style={styles.winnerDeclaredTitle}>{t('winnerDeclaredTitle')}</Text>
                  </View>
                  <Text style={styles.winnerDeclaredEmail} numberOfLines={1}>
                    {declaredWinner.winnerEmail || t('aHunter')}
                  </Text>
                  <Text style={styles.winnerDeclaredSubtext}>
                    {t('winnerDeclaredSub')}
                  </Text>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.declareWinnerButton}
                  haptic={false}
                  onPress={openWinnerScanner}
                  activeOpacity={0.8}
                >
                  <ScanLine color={C.accent.primary} size={20} />
                  <Text style={styles.declareWinnerButtonText}>{t('scanWinnerQr')}</Text>
                </TouchableOpacity>
              )}
              {!declaredWinner && (
                <Text style={styles.declareHelperText}>
                  {t('declareWinnerHelper')}
                </Text>
              )}
            </View>
          )}

          {/* Event Info */}
          {currentEvent && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>{t('eventLabel')}</Text>
              <View style={styles.eventCard}>
                <View style={styles.eventRow}>
                  <Text style={styles.eventLabel}>{t('cityLabel')}</Text>
                  <Text style={styles.eventValue}>{currentEvent.city || 'Amsterdam'}</Text>
                </View>
                <View style={styles.eventDivider} />
                <View style={styles.eventRow}>
                  <Text style={styles.eventLabel}>{t('statusLabel')}</Text>
                  <View style={styles.eventStatusRow}>
                    <View
                      style={[
                        styles.eventStatusDot,
                        currentEvent.status === 'live' && styles.eventStatusDotLive,
                        currentEvent.status === 'completed' && styles.eventStatusDotCompleted,
                      ]}
                    />
                    <Text
                      style={[
                        styles.eventValue,
                        currentEvent.status === 'live' && styles.eventValueLive,
                      ]}
                    >
                      {currentEvent.status === 'live'
                        ? t('liveNow')
                        : currentEvent.status === 'completed'
                        ? t('ended')
                        : t('scheduled')}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          )}

          {/* Anti-Cheat Info */}
          <View style={styles.section}>
            <View style={styles.infoCard}>
              <Shield color={C.dark.textMuted} size={17} />
              <Text style={styles.infoTitle}>{t('howItWorksTitle')}</Text>
              <Text style={styles.infoText}>
                {t('howItWorksText', { seconds: UPDATE_INTERVAL_MS / 1000 })}
              </Text>
            </View>
          </View>
        </ScrollView>

        {/* Bottom Action Button */}
        <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 16 }]}>
          {isLive || isStarting ? (
            <TouchableOpacity
              style={[styles.actionButton, styles.stopButton, isStarting && styles.actionButtonDisabled]}
              haptic={false}
              onPress={stopBroadcast}
              disabled={isStarting}
              activeOpacity={0.8}
            >
              <Radio color="#FFF" size={20} />
              <Text style={styles.stopButtonText}>
                {isStarting ? t('starting') : t('stopBroadcasting')}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.actionButton, styles.startButton, !accessCode.trim() && styles.actionButtonDisabled]}
              haptic={false}
              onPress={startBroadcast}
              disabled={!accessCode.trim() || isStarting}
              activeOpacity={0.8}
            >
              <RadioTower color={C.accent.primary} size={20} />
              <Text style={styles.startButtonText}>
                {isPaused ? t('resumeBroadcasting') : t('startBroadcasting')}
              </Text>
            </TouchableOpacity>
          )}
        </View>

      {/* Winner Scanner Modal — full-screen camera */}
      <Modal
        visible={showWinnerScanner}
        transparent={true}
        animationType={reduced ? 'none' : 'fade'}
        onRequestClose={() => setShowWinnerScanner(false)}
      >
        <View style={styles.winnerScannerRoot}>
          {/* Camera fills the entire screen */}
          {cameraPermission?.granted &&
            winnerScanState !== 'success' &&
            winnerScanState !== 'verifying' &&
            winnerScanState !== 'idle' ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              onBarcodeScanned={hasScanned ? undefined : handleWinnerScanned}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            />
          ) : null}

          {/* Dark overlay for non-camera states */}
          {(winnerScanState === 'success' ||
            winnerScanState === 'verifying' ||
            !cameraPermission?.granted) && (
            <View style={styles.winnerScannerDimmer} />
          )}

          {winnerScanState === 'success' && (
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, glowStyle]}>
              <LinearGradient colors={['transparent', C.accent.primaryMuted, 'transparent']} style={StyleSheet.absoluteFill} />
            </Animated.View>
          )}

          {/* Top bar — close button + title */}
          <View style={[styles.winnerScannerTopBar, { paddingTop: insets.top + 8 }]}>
            <TouchableOpacity
              onPress={() => setShowWinnerScanner(false)}
              style={styles.winnerScannerCloseBtn}
              activeOpacity={0.7}
            >
              <X color="#FFFFFF" size={24} />
            </TouchableOpacity>
            <View style={styles.winnerScannerTitleContainer}>
              <Trophy color={C.accent.primary} size={16} />
              <Text style={styles.winnerScannerTitle}>{t('declareWinnerModal')}</Text>
            </View>
            <View style={styles.winnerScannerCloseBtn} pointerEvents="none" />
          </View>

          {/* Scan frame overlay (only when camera is active) */}
          {cameraPermission?.granted &&
            winnerScanState !== 'success' &&
            winnerScanState !== 'verifying' &&
            winnerScanState !== 'idle' && (
              <View style={styles.winnerScannerFrameOverlay} pointerEvents="none">
                <View style={styles.winnerScannerFrame}>
                  <View style={[styles.winnerScanCorner, styles.winnerScanCornerTL]} />
                  <View style={[styles.winnerScanCorner, styles.winnerScanCornerTR]} />
                  <View style={[styles.winnerScanCorner, styles.winnerScanCornerBL]} />
                  <View style={[styles.winnerScanCorner, styles.winnerScanCornerBR]} />
                </View>
              </View>
            )}

          {/* Bottom content area */}
          <View style={[styles.winnerScannerBottom, { paddingBottom: insets.bottom + 16 }]}>
            {winnerScanState === 'success' ? (
              <View style={styles.winnerSuccessState}>
                <View style={styles.winnerSuccessIcon}>
                  <Crown color={C.accent.primary} size={32} />
                </View>
                <Text style={styles.winnerSuccessTitle}>{t('winnerDeclaredTitle')}</Text>
                <Text style={styles.winnerSuccessText} numberOfLines={2}>
                  {t('winnerSuccessText', { name: declaredWinner?.winnerEmail || t('aHunter') })}
                </Text>
              </View>
            ) : winnerScanState === 'verifying' ? (
              <View style={styles.winnerVerifyingState}>
                <Loader color={C.accent.primary} size={40} />
                <Text style={styles.winnerVerifyingTitle}>{t('verifyingHunter')}</Text>
                <Text style={styles.winnerVerifyingText}>
                  {t('verifyingHunterSub')}
                </Text>
              </View>
            ) : !cameraPermission?.granted ? (
              <View style={styles.winnerPermissionState}>
                <ScanLine color={C.accent.primary} size={40} />
                <Text style={styles.winnerPermissionTitle}>{t('cameraNeededTitle')}</Text>
                <Text style={styles.winnerPermissionText}>
                  {t('cameraNeededText')}
                </Text>
                <TouchableOpacity
                  style={styles.winnerGrantButton}
                  onPress={requestCameraPermission}
                  activeOpacity={0.8}
                >
                  <Text style={styles.winnerGrantButtonText}>{t('allowCamera')}</Text>
                </TouchableOpacity>
                {cameraPermission && !cameraPermission.granted && cameraPermission.canAskAgain === false && (
                  <TouchableOpacity
                    style={styles.winnerSettingsLink}
                    onPress={() => Linking.openSettings()}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.winnerSettingsLinkText}>{t('openSettings')}</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <View style={styles.winnerScanInstructions}>
                <ScanLine color={C.accent.primary} size={20} />
                <Text style={styles.winnerScanInstructionsTitle}>
                  {t('scanWinnerInstructions')}
                </Text>
                <Text style={styles.winnerScanInstructionsText}>
                  {t('scanWinnerInstructionsSub')}
                </Text>
                {winnerScanState === 'error' && winnerScanError ? (
                  <View style={styles.winnerScanError}>
                    <AlertCircle color={C.status.danger} size={14} />
                    <Text style={styles.winnerScanErrorText}>{winnerScanError}</Text>
                  </View>
                ) : null}
              </View>
            )}

            <View style={styles.winnerFooter}>
              <Shield color="rgba(255,255,255,0.5)" size={12} />
              <Text style={styles.winnerFooterText}>
                {t('antiCheatFooter')}
              </Text>
            </View>
          </View>
        </View>
      </Modal>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.dark.background,
  },
  skyline: { position: 'absolute', width: '100%', height: '100%', top: 0, left: 0 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: displayFont,
    fontSize: 15,
    textAlign: 'center',
    flexShrink: 1,
    color: C.dark.text,
    letterSpacing: 1.5,
  },
  scrollContainer: {
    flex: 1,
    paddingHorizontal: 22,
  },
  // Status Banner
  statusBanner: {
    marginHorizontal: -22,
    paddingHorizontal: 22,
    paddingTop: 126,
    paddingBottom: 8,
    marginBottom: 24,
    overflow: 'hidden',
  },
  statusBannerLive: {
    paddingTop: 70,
  },
  statusIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  statusText: {
    fontSize: 14,
    flexShrink: 1,
    fontWeight: '500',
    color: C.dark.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 2,
  },
  statusTextLive: {
    color: C.dark.text,
  },
  statusTextError: {
    color: C.dark.text,
  },
  statusSubtext: {
    fontSize: 14,
    color: C.dark.textSecondary,
    lineHeight: 21,
  },
  // Section
  section: {
    marginBottom: 26,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '500',
    textTransform: 'uppercase',
    color: C.dark.textSecondary,
    letterSpacing: 2,
    marginBottom: 10,
  },
  // Code Input
  codeInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.dark.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.dark.borderLight,
    paddingHorizontal: 12,
    height: 52,
  },
  codeInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
    color: C.dark.text,
    letterSpacing: 1,
    paddingVertical: 0,
    marginHorizontal: 8,
  },
  eyeButton: {
    padding: 4,
  },
  helperText: {
    fontSize: 12,
    color: C.dark.textMuted,
    lineHeight: 17,
    marginTop: 10,
  },
  prefillButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 12,
    marginTop: 4,
  },
  prefillText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600' as const,
    color: C.accent.primary,
  },
  zoneHelperText: {
    fontSize: 12,
    color: C.dark.textMuted,
    lineHeight: 17,
    marginTop: 10,
  },
  // Zone boundary alert banner
  zoneAlertBanner: {
    backgroundColor: C.dark.surface,
    borderLeftWidth: 2,
    borderColor: C.status.danger,
    padding: 18,
    marginBottom: 16,
    marginTop: 4,
  },
  zoneAlertIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  zoneAlertTitle: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
    color: C.status.danger,
    letterSpacing: 1,
  },
  zoneAlertBody: {
    fontSize: 13,
    color: C.dark.textSecondary,
    lineHeight: 18,
  },
  // Reassurance banner (back inside)
  zoneReassuranceBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.dark.surface,
    borderLeftWidth: 2,
    borderColor: C.accent.teal,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 16,
    marginTop: 4,
  },
  zoneReassuranceText: {
    fontSize: 13,
    fontWeight: '600' as const,
    color: C.status.success,
    flex: 1,
  },
  // Coords card
  coordsCard: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: C.dark.border,
    paddingTop: 12,
    gap: 12,
  },
  coordsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  coordsText: {
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '500',
    color: C.dark.text,
    letterSpacing: 0.5,
  },
  coordsSubtext: {
    flexShrink: 1,
    fontSize: 13,
    color: C.dark.textSecondary,
  },
  // Event card
  eventCard: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: C.dark.border,
    paddingTop: 12,
  },
  eventRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  eventLabel: {
    fontSize: 14,
    color: C.dark.textSecondary,
  },
  eventValue: {
    fontSize: 14,
    fontWeight: '500',
    color: C.dark.text,
  },
  eventValueLive: {
    color: C.dark.text,
  },
  eventDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: C.dark.border,
    marginVertical: 8,
  },
  eventStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  eventStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.dark.textMuted,
  },
  eventStatusDotLive: {
    backgroundColor: C.accent.teal,
  },
  eventStatusDotCompleted: {
    backgroundColor: C.dark.textMuted,
  },
  // Info card
  infoCard: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: C.dark.border,
    paddingTop: 18,
    gap: 6,
  },
  infoTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: C.dark.text,
  },
  infoText: {
    fontSize: 12,
    color: C.dark.textSecondary,
    lineHeight: 17,
  },
  // Bottom bar
  bottomBar: {
    paddingHorizontal: 22,
    paddingTop: 14,
    backgroundColor: C.dark.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.dark.border,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 16,
    borderRadius: 14,
  },
  startButton: {
    borderWidth: 1.25,
    borderColor: C.accent.primary,
  },
  stopButton: {
    borderWidth: 1,
    borderColor: C.status.danger,
  },
  actionButtonDisabled: {
    opacity: 0.5,
  },
  startButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: C.accent.primary,
    flexShrink: 1,
    textAlign: 'center',
    letterSpacing: 0.5,
  },
  stopButtonText: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '600',
    color: '#FFF',
    letterSpacing: 0.5,
  },
  // Declare winner section
  declareWinnerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1.25,
    borderColor: C.accent.primary,
    paddingVertical: 16,
    borderRadius: 14,
  },
  declareWinnerButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: C.accent.primary,
    flexShrink: 1,
    textAlign: 'center',
    letterSpacing: 0.3,
  },
  declareHelperText: {
    fontSize: 12,
    color: C.dark.textMuted,
    lineHeight: 17,
    marginTop: 10,
  },
  winnerDeclaredCard: {
    backgroundColor: C.dark.surface,
    padding: 18,
    borderLeftWidth: 2,
    borderColor: C.accent.primary,
    alignItems: 'center',
    gap: 8,
  },
  winnerCrownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  winnerDeclaredTitle: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: '600',
    color: C.accent.primary,
  },
  winnerDeclaredEmail: {
    fontSize: 14,
    fontWeight: '500',
    color: C.dark.text,
  },
  winnerDeclaredSubtext: {
    fontSize: 12,
    color: C.dark.textSecondary,
    textAlign: 'center',
    lineHeight: 17,
  },
  // Winner Scanner — full-screen camera
  winnerScannerRoot: {
    flex: 1,
    backgroundColor: '#000000',
  },
  winnerScannerDimmer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: C.dark.surface,
  },
  winnerScannerTopBar: {
    backgroundColor: 'rgba(10,10,13,0.86)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  winnerScannerCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  winnerScannerTitleContainer: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  winnerScannerTitle: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '500',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  winnerScannerFrameOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  winnerScannerFrame: {
    width: 240,
    height: 240,
    position: 'relative',
  },
  winnerScannerBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(10,10,13,0.94)',
    paddingTop: 20,
    paddingHorizontal: 20,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  // Success state
  winnerSuccessState: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  winnerSuccessIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: C.dark.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
    borderWidth: 1,
    borderColor: C.dark.borderLight,
  },
  winnerSuccessTitle: {
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '600',
    color: C.dark.text,
    marginBottom: 10,
    letterSpacing: 0.5,
  },
  winnerSuccessText: {
    fontSize: 15,
    color: C.dark.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    maxWidth: 300,
  },
  // Verifying state
  winnerVerifyingState: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  winnerVerifyingTitle: {
    fontSize: 17,
    fontWeight: '500',
    color: C.dark.text,
    marginTop: 16,
    marginBottom: 8,
  },
  winnerVerifyingText: {
    fontSize: 14,
    color: C.dark.textSecondary,
  },
  // Permission state
  winnerPermissionState: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  winnerPermissionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: C.dark.text,
    marginTop: 18,
    marginBottom: 8,
  },
  winnerPermissionText: {
    fontSize: 14,
    color: C.dark.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 280,
    marginBottom: 24,
  },
  winnerGrantButton: {
    borderWidth: 1.25,
    borderColor: C.accent.primary,
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 14,
  },
  winnerGrantButtonText: {
    fontSize: 15,
    fontWeight: '500',
    color: C.accent.primary,
    flexShrink: 1,
    textAlign: 'center',
  },
  winnerSettingsLink: {
    marginTop: 12,
  },
  winnerSettingsLinkText: {
    fontSize: 14,
    color: C.accent.primary,
    fontWeight: '600' as const,
  },
  // Scan corners (used in full-screen frame)
  winnerScanCorner: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderColor: C.accent.primary,
  },
  winnerScanCornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderTopLeftRadius: 10,
  },
  winnerScanCornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderTopRightRadius: 10,
  },
  winnerScanCornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderBottomLeftRadius: 10,
  },
  winnerScanCornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderBottomRightRadius: 10,
  },
  winnerScanInstructions: {
    alignItems: 'center',
    gap: 6,
  },
  winnerScanInstructionsTitle: {
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '500',
    color: C.dark.text,
  },
  winnerScanInstructionsText: {
    textAlign: 'center',
    fontSize: 13,
    color: C.dark.textSecondary,
  },
  winnerScanError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.status.dangerMuted,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 14,
  },
  winnerScanErrorText: {
    flex: 1,
    fontSize: 13,
    color: C.status.danger,
    fontWeight: '500' as const,
  },
  winnerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 16,
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: C.dark.border,
  },
  winnerFooterText: {
    fontSize: 12,
    flexShrink: 1,
    color: C.dark.textMuted,
    fontWeight: '500' as const,
  },
});
