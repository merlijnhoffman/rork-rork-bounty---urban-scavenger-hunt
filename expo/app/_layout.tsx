import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DarkTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import * as ScreenCapture from "expo-screen-capture";
import * as ScreenOrientation from "expo-screen-orientation";
import React, { useEffect, useRef, useState, useCallback } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { StyleSheet, Text, View, AppState, Linking, Platform, Image } from "react-native";
import { NightPress as TouchableOpacity } from '@/components/NightPress';
import { useReducedMotion } from 'react-native-reanimated';
import { useFonts } from "expo-font";
import Colors from '@/constants/colors';
import * as Location from 'expo-location';
import { Crosshair } from 'lucide-react-native';
import { GameProvider } from '@/store/game-store';
import { configureRevenueCat } from '@/hooks/useRevenueCat';
import { useNotificationTapHandler, registerForPushNotificationsAsync, unregisterPushToken } from '@/hooks/useNotifications';

import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { PaymentWrapper } from '@/contexts/PaymentContext';
import { LocationProvider } from '@/contexts/LocationContext';
import { LanguageProvider, useLanguage } from '@/contexts/LanguageContext';
import { ErrorBoundary } from 'react-error-boundary';

void SplashScreen.preventAutoHideAsync();

try { configureRevenueCat(); } catch {}

// Bug 5: Disable font scaling globally — prevents UI breakage when iOS users
// have large accessibility fonts enabled in their phone settings.
// NOTE: React 19 removed defaultProps support, so the previous
// `(Text as any).defaultProps.allowFontScaling = false` hack silently stopped
// working on modern RN. We override Text's render function instead, which is
// the supported workaround (see facebook/react-native#51113).
function disableFontScalingGlobally() {
  const textComponent = Text as any;
  // Text may be memo(forwardRef(...)) — find the object that owns `render`.
  const target =
    typeof textComponent.render === 'function'
      ? textComponent
      : typeof textComponent.type?.render === 'function'
        ? textComponent.type
        : null;
  if (!target) {
    console.warn('[FontLock] Could not patch Text.render — font scaling remains active');
    return;
  }
  const originalRender = target.render;
  target.render = function (this: unknown, ...args: unknown[]) {
    const element = originalRender.apply(this, args) as React.ReactElement;
    if (!element) return element;
    return React.cloneElement(element, {
      allowFontScaling: false,
    } as React.Attributes);
  };
}
disableFontScalingGlobally();

const queryClient = new QueryClient();

function NotificationRegistrar() {
  const { user } = useAuth();
  const lastUserId = useRef<string | null>(null);

  useEffect(() => {
    const userId = user?.id ?? null;
    if (userId === lastUserId.current) return;
    lastUserId.current = userId;

    if (userId) {
      registerForPushNotificationsAsync(userId).catch((err) => {
        console.error('[Push] Registration failed:', err);
      });
    } else {
      // Cleanup previous token on logout
      if (lastUserId.current) {
        unregisterPushToken(lastUserId.current).catch(() => {});
      }
    }
  }, [user]);

  return null;
}

function LocationPermissionGate({ children }: { children: React.ReactNode }) {
  const { t } = useLanguage();
  const [permissionStatus, setPermissionStatus] = useState<Location.PermissionStatus | null>(null);
  const [canAskAgain, setCanAskAgain] = useState<boolean>(true);

  const checkPermission = useCallback(async () => {
    const { status, canAskAgain: canAsk } = await Location.getForegroundPermissionsAsync();
    setPermissionStatus(status);
    setCanAskAgain(canAsk);

    // If never asked before, request now (shows system dialog)
    if (status === 'undetermined') {
      const result = await Location.requestForegroundPermissionsAsync();
      setPermissionStatus(result.status);
      setCanAskAgain(result.canAskAgain);
    }
  }, []);

  useEffect(() => {
    void checkPermission();
  }, [checkPermission]);

  // Re-check when app returns to foreground (user may have enabled it in Settings)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void checkPermission();
      }
    });
    return () => sub.remove();
  }, [checkPermission]);

  const isGranted = permissionStatus === 'granted';

  // Bug 7: Block the entire app if location permission is denied
  if (!isGranted && permissionStatus !== null) {
    return (
      <View style={styles.permissionBlocked}>
        <Image source={require('../assets/images/alley.jpg')} style={[StyleSheet.absoluteFill, {width:'100%', height:'100%', opacity:0.32}]} />
        <View style={styles.permissionCard}>
          <View style={styles.permissionIconContainer}>
            <Crosshair color={Colors.accent.primary} size={32} />
          </View>
          <Text style={styles.permissionTitle}>{t('locationRequiredTitle')}</Text>
          <Text style={styles.permissionMessage}>
            {t('locationRequiredMsg')}
          </Text>
          {canAskAgain ? (
            <TouchableOpacity
              style={styles.permissionButton}
              onPress={() => { void checkPermission(); }}
              activeOpacity={0.8}
            >
              <Text style={styles.permissionButtonText}>{t('enableLocation')}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.permissionButton}
              onPress={() => {
                if (Platform.OS === 'ios') {
                  Linking.openURL('app-settings:');
                } else {
                  Linking.openSettings();
                }
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.permissionButtonText}>{t('openSettings')}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }

  return <>{children}</>;
}

const navigationTheme = {
  ...DarkTheme,
  colors: {...DarkTheme.colors, background: Colors.dark.background, card: Colors.dark.surface, primary: Colors.accent.primary, border: Colors.dark.border},
};

function RootLayoutNav() {
  const reduced = useReducedMotion();
  return (
    <ThemeProvider value={navigationTheme}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerBackTitle: "Back", animation: reduced ? 'none' : 'fade', contentStyle: {backgroundColor: Colors.dark.background}, headerStyle: {backgroundColor: Colors.dark.background}, headerTintColor: Colors.dark.text }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        <Stack.Screen name="auth" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="signup" options={{ headerShown: false }} />
        <Stack.Screen name="settings" options={{ headerShown: false, presentation: 'modal', animation: reduced ? 'none' : 'slide_from_bottom' }} />
        <Stack.Screen name="edit-profile" options={{ headerShown: false, presentation: 'modal', animation: reduced ? 'none' : 'slide_from_bottom' }} />
        <Stack.Screen name="privacy" options={{ headerShown: false, presentation: 'modal', animation: reduced ? 'none' : 'slide_from_bottom' }} />
        <Stack.Screen name="bounty-mode" options={{ headerShown: false }} />
      </Stack>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: Colors.dark.background,
  },
  errorTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: Colors.status.danger,
    marginBottom: 16,
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: 16,
    color: Colors.dark.text,
    textAlign: 'center',
    lineHeight: 24,
  },
  permissionBlocked: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.dark.background,
    padding: 24,
  },
  permissionCard: {
    alignItems: 'center',
    backgroundColor: '#101014F2',
    borderRadius: 18,
    padding: 24,
    borderWidth: 1,
    borderColor: Colors.dark.border,
    maxWidth: 360,
  },
  permissionIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: Colors.accent.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  permissionTitle: {
    fontSize: 19,
    fontWeight: '500' as const,
    color: Colors.dark.text,
    marginBottom: 12,
    textAlign: 'center',
  },
  permissionMessage: {
    fontSize: 15,
    color: Colors.dark.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  permissionButton: {
    borderColor: Colors.accent.primary,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 14,
  },
  permissionButtonText: {
    fontSize: 16,
    fontWeight: '700' as const,
    color: Colors.accent.primary,
  },
});

function ErrorFallback({ error }: { error: Error }) {
  return (
    <View style={styles.errorContainer}>
      <Text style={styles.errorTitle}>Something went wrong</Text>
      <Text style={styles.errorMessage}>{error.message}</Text>
    </View>
  );
}

export default function RootLayout() {
  useNotificationTapHandler();

  // Brand display font (matches the BOUNTY logo wordmark).
  // If it fails to load we continue with the system font rather than block.
  const [fontsLoaded, fontsError] = useFonts({
    BountyDisplay: require('@/assets/fonts/ChakraPetch-BoldItalic.ttf'),
  });

  useEffect(() => {
    ScreenCapture.preventScreenCaptureAsync().catch(() => {});
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, []);

  useEffect(() => {
    // Keep the splash visible until the brand font is ready (or gave up).
    if (fontsLoaded || fontsError) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontsError]);

  if (!fontsLoaded && !fontsError) {
    return null; // splash screen stays up
  }

  return (
    <ErrorBoundary FallbackComponent={ErrorFallback}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <PaymentWrapper>
            <LocationProvider>
              <GameProvider>
                <LanguageProvider>
                <GestureHandlerRootView style={styles.container}>
                  <LocationPermissionGate>
                    <NotificationRegistrar />
                    <RootLayoutNav />
                  </LocationPermissionGate>
                </GestureHandlerRootView>
                </LanguageProvider>
              </GameProvider>
            </LocationProvider>
          </PaymentWrapper>
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
