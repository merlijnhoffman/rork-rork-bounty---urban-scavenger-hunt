import React, { useState } from 'react';
import {
  View, Text, TextInput, StyleSheet, Alert, KeyboardAvoidingView, Platform, ScrollView,
  type TextInputProps, type ImageSourcePropType,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  FadeIn, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue,
  withRepeat, withTiming, cancelAnimation,
} from 'react-native-reanimated';
import { ArrowLeft, Eye, EyeOff, Lock, Mail } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NightPress } from '@/components/NightPress';
import { BountyLogo, SpeedLine } from '@/components/Brand';
import Svg, { Path } from 'react-native-svg';
import { router } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import Colors from '@/constants/colors';

const C = Colors;

type Provider = 'google' | 'apple';

function GoogleIcon({ size = 18 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <Path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <Path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <Path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z"
      />
    </Svg>
  );
}

function AppleIcon({ size = 18, color = C.dark.text }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 384 512">
      <Path
        fill={color}
        d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z"
      />
    </Svg>
  );
}

interface Props {
  /** Shows the "or continue with email" divider below the buttons. */
  divider?: boolean;
  /** Where to navigate after a successful sign-in. */
  onDone?: () => void;
}

export function SocialAuthButtons({ divider = true, onDone }: Props) {
  const { signInWithProvider } = useAuth();
  const { t } = useLanguage();
  const [busy, setBusy] = useState<Provider | null>(null);

  const handleProvider = async (provider: Provider) => {
    if (busy) return;
    setBusy(provider);
    const result = await signInWithProvider(provider);
    setBusy(null);

    if (result.success) {
      if (onDone) onDone();
      else {
        if (router.canDismiss()) router.dismissAll();
        router.replace('/' as any);
      }
      return;
    }

    if (result.error === 'CANCELLED') return;
    Alert.alert(t('errOauthFailed'), result.error || t('errOauthFailed'));
  };

  return (
    <View style={styles.wrap}>
      <NightPress
        style={[styles.button, busy === 'google' && styles.buttonDisabled]}
        onPress={() => handleProvider('google')}
        disabled={busy !== null}
        activeOpacity={0.8}
        accessibilityLabel={t('obGoogle')}
        accessibilityState={{ busy: busy === 'google' }}
        testID="google-signin"
      >
        {busy === 'google' ? (
          <NightSignal />
        ) : (
          <>
            <GoogleIcon />
            <Text style={styles.buttonText}>{t('obGoogle')}</Text>
          </>
        )}
      </NightPress>

      <NightPress
        style={[styles.button, busy === 'apple' && styles.buttonDisabled]}
        onPress={() => handleProvider('apple')}
        disabled={busy !== null}
        activeOpacity={0.8}
        accessibilityLabel={t('obApple')}
        accessibilityState={{ busy: busy === 'apple' }}
        testID="apple-signin"
      >
        {busy === 'apple' ? (
          <NightSignal />
        ) : (
          <>
            <AppleIcon />
            <Text style={styles.buttonText}>{t('obApple')}</Text>
          </>
        )}
      </NightPress>

      {divider && (
        <View style={styles.dividerRow}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>{t('orEmail')}</Text>
          <View style={styles.dividerLine} />
        </View>
      )}
    </View>
  );
}

export function NightSignal() {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);
  React.useEffect(() => {
    opacity.value = reduced ? 1 : withRepeat(withTiming(0.3, { duration: 980 }), -1, true);
    return () => cancelAnimation(opacity);
  }, [opacity, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View style={[styles.signal, style]} />;
}

interface SceneProps {
  photo: ImageSourcePropType;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export function AuthScene({ photo, title, subtitle, children }: SceneProps) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { t } = useLanguage();
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.screen}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 16 }}
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={[styles.hero, { paddingTop: insets.top + 6 }]}>
          <Animated.Image source={photo} resizeMode="cover" style={styles.photo}
            entering={reduced ? undefined : FadeIn.duration(650)} />
          <LinearGradient style={StyleSheet.absoluteFill}
            colors={[`${C.dark.background}B0`, `${C.dark.background}15`, `${C.dark.background}85`, C.dark.background]}
            locations={[0, 0.34, 0.66, 1]} />
          <View style={styles.topBar}>
            <NightPress style={styles.back} accessibilityLabel={t('cancel')} onPress={() => {
              if (router.canGoBack()) router.back();
              else router.replace('/hunt');
            }}>
              <ArrowLeft size={22} color={C.dark.text} />
            </NightPress>
            <BountyLogo width={76} style={{marginLeft:'auto'}} />
          </View>
        </View>
        <View style={styles.content}>
          <Animated.View entering={reduced ? undefined : FadeInDown.duration(420)}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            <View style={styles.rule}><SpeedLine /></View>
            <Text style={styles.subtitle}>{subtitle}</Text>
          </Animated.View>
          <Animated.View entering={reduced ? undefined : FadeInDown.delay(90).duration(450)} style={styles.actions}>
            <SocialAuthButtons />
            {children}
          </Animated.View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function AuthField({ secureTextEntry, testID, ...props }: TextInputProps) {
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const Icon = secureTextEntry ? Lock : Mail;
  const Toggle = visible ? Eye : EyeOff;
  return (
    <View style={[styles.field, focused && styles.focused]}>
      <Icon size={17} color={focused ? C.accent.primary : C.dark.textSecondary} />
      <TextInput {...props} testID={testID} secureTextEntry={!!secureTextEntry && !visible}
        style={styles.input} placeholderTextColor={C.dark.textSecondary} autoCapitalize="none"
        autoCorrect={false} selectionColor={C.accent.primary} accessibilityLabel={props.placeholder}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
      {secureTextEntry && (
        <NightPress style={styles.toggle} accessibilityRole="switch" accessibilityState={{ checked: visible }}
          accessibilityLabel={props.placeholder} onPress={() => setVisible(!visible)}
          testID={testID === 'password-input' ? 'toggle-password' : 'toggle-confirm-password'}>
          <Toggle size={18} color={visible ? C.accent.primary : C.dark.textSecondary} />
        </NightPress>
      )}
    </View>
  );
}

export const authStyles = StyleSheet.create({
  form: { gap: 10 },
  primary: {
    borderColor: C.accent.primary, borderWidth: 1.3, borderRadius: 12, minHeight: 46,
    justifyContent: 'center', alignItems: 'center', paddingVertical: 10, marginTop: 4,
  },
  primaryText: { fontSize: 15, fontWeight: '600', color: C.accent.primary, textAlign: 'center' },
  disabled: { opacity: 0.48 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 5 },
  prompt: { fontSize: 13, color: C.dark.textSecondary },
  link: { fontSize: 13, color: C.accent.primary, fontWeight: '600', paddingVertical: 12 },
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.dark.background },
  hero: { flexGrow: 1, paddingBottom: 116 },
  photo: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, minHeight: 44 },
  back: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 22, backgroundColor: `${C.dark.background}DD`, borderWidth: 1, borderColor: C.dark.borderLight },
  content: { width: '100%', alignSelf: 'center', maxWidth: 520, marginTop: -64, paddingHorizontal: 24 },
  title: { fontSize: 26, letterSpacing: -0.5, fontWeight: '500', color: C.dark.text },
  rule: { marginVertical: 10 },
  subtitle: { fontSize: 14, lineHeight: 20, color: C.dark.textSecondary, marginBottom: 20 },
  actions: { gap: 14 },
  field: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.dark.surface,
    borderRadius: 11, borderColor: C.dark.border, borderWidth: 1, paddingHorizontal: 14, minHeight: 46,
  },
  focused: { borderColor: C.accent.primary },
  input: { flex: 1, fontSize: 16, paddingVertical: 10, color: C.dark.text },
  toggle: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -12 },
  signal: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.accent.primary },
  wrap: { gap: 10 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.dark.surface,
    borderWidth: 1,
    borderColor: C.dark.borderLight,
    borderRadius: 12,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  buttonText: {
    color: C.dark.text,
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '600' as const,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 12,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: C.dark.border,
  },
  dividerText: {
    fontSize: 12,
    flexShrink: 1,
    color: C.dark.textSecondary,
  },
});
