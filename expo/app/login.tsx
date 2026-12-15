import React, { useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { NightPress } from '@/components/NightPress';
import { AuthField, AuthScene, NightSignal, authStyles as styles } from '@/components/SocialAuthButtons';

export default function LoginScreen() {
  const { signIn } = useAuth();
  const { t } = useLanguage();
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  const validateEmail = (emailStr: string): boolean => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(emailStr);
  };

  const handleSignIn = async () => {
    if (!email.trim()) {
      Alert.alert(t('errSignInFailed'), t('errEnterEmail'));
      return;
    }

    if (!validateEmail(email.trim())) {
      Alert.alert(t('errSignInFailed'), t('errValidEmail'));
      return;
    }

    if (!password.trim()) {
      Alert.alert(t('errSignInFailed'), t('errEnterPassword'));
      return;
    }

    if (password.trim().length < 6) {
      Alert.alert(t('errSignInFailed'), t('errPasswordLength'));
      return;
    }

    setLoading(true);
    const result = await signIn(email, password);
    setLoading(false);

    if (!result.success) {
      Alert.alert(t('errSignInFailed'), result.error || t('errVerify'));
      return;
    }

    // Clear the sign-up screens underneath so a swipe back can never return to them.
    if (router.canDismiss()) router.dismissAll();
    router.replace('/' as any);
  };

  return (
    <AuthScene photo={require('@/assets/images/rooftops.jpg')} title={t('loginTitle')} subtitle={t('loginSubtitle')}>
      <View style={styles.form}>
        <AuthField placeholder={t('email')} value={email} onChangeText={setEmail}
          keyboardType="email-address" autoComplete="email" testID="email-input" />
        <AuthField placeholder={t('password')} value={password} onChangeText={setPassword}
          secureTextEntry autoComplete="password" testID="password-input" />
        <NightPress style={[styles.primary, loading && styles.disabled]} onPress={handleSignIn}
          disabled={loading} accessibilityState={{ busy: loading }} accessibilityLabel={t('signIn')} testID="login-button">
          {loading ? <NightSignal /> : <Text style={styles.primaryText}>{t('signIn')}</Text>}
        </NightPress>
      </View>
      <View style={styles.footer}>
        <Text style={styles.prompt}>{t('noAccount')}</Text>
        <NightPress onPress={() => router.push('/signup')}>
          <Text style={styles.link}>{t('signUp')}</Text>
        </NightPress>
      </View>
    </AuthScene>
  );
}
