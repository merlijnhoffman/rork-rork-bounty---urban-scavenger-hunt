import React, { useState } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { Check } from 'lucide-react-native';
import Colors from '@/constants/colors';
import { NightPress } from '@/components/NightPress';
import { AuthField, AuthScene, NightSignal, authStyles } from '@/components/SocialAuthButtons';

export default function SignupScreen() {
  const { signUp } = useAuth();
  const { t } = useLanguage();
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [ageConfirmed, setAgeConfirmed] = useState<boolean>(false);
  const [privacyConsent, setPrivacyConsent] = useState<boolean>(false);
  const disabled = loading || !ageConfirmed || !privacyConsent;

  const validateEmail = (emailStr: string): boolean => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(emailStr);
  };

  const handleSignUp = async () => {
    if (!email.trim()) {
      Alert.alert(t('errMissingEmailTitle'), t('errMissingEmail'));
      return;
    }

    if (!validateEmail(email.trim())) {
      Alert.alert(t('errInvalidEmailTitle'), t('errValidEmail'));
      return;
    }

    if (!password.trim()) {
      Alert.alert(t('errMissingPasswordTitle'), t('errMissingPassword'));
      return;
    }

    if (password.trim().length < 6) {
      Alert.alert(t('errWeakPasswordTitle'), t('errWeakPassword'));
      return;
    }

    if (password !== confirmPassword) {
      Alert.alert(t('errPasswordMismatchTitle'), t('errPasswordMismatch'));
      return;
    }

    if (!ageConfirmed) {
      Alert.alert(t('errAgeRequiredTitle'), t('errAgeRequired'));
      return;
    }

    if (!privacyConsent) {
      Alert.alert(t('errConsentRequiredTitle'), t('errConsentRequired'));
      return;
    }

    setLoading(true);
    const result = await signUp(email, password);
    setLoading(false);

    if (!result.success) {
      Alert.alert(t('errSignUpFailedTitle'), result.error || t('errSignUpGeneric'));
      return;
    }

    Alert.alert(
      t('accountCreatedTitle'),
      t('accountCreatedMsg'),
      [
        {
          text: t('ok'),
          onPress: () => router.replace('/login' as any),
        },
      ]
    );
  };

  return (
    <AuthScene photo={require('@/assets/images/alley.jpg')} title={t('createAccount')} subtitle={t('signupSubtitle')}>
      <View style={authStyles.form}>
        <AuthField placeholder={t('email')} value={email} onChangeText={setEmail}
          keyboardType="email-address" autoComplete="email" testID="email-input" />
        <AuthField placeholder={t('password')} value={password} onChangeText={setPassword}
          secureTextEntry autoComplete="password" testID="password-input" />
        <AuthField placeholder={t('confirmPassword')} value={confirmPassword} onChangeText={setConfirmPassword}
          secureTextEntry autoComplete="password" testID="confirm-password-input" />
        <View>
          <NightPress style={styles.row} onPress={() => setAgeConfirmed(!ageConfirmed)}
            accessibilityRole="checkbox" accessibilityState={{ checked: ageConfirmed }} testID="age-checkbox">
            <Checkbox checked={ageConfirmed} />
            <Text style={styles.label}>{t('ageConfirmLabel')}</Text>
          </NightPress>
          <NightPress style={styles.row} onPress={() => setPrivacyConsent(!privacyConsent)}
            accessibilityRole="checkbox" accessibilityState={{ checked: privacyConsent }} testID="privacy-consent-checkbox">
            <Checkbox checked={privacyConsent} />
            <Text style={styles.label}>
              {t('privacyConsentPrefix')}
              <Text style={styles.privacy} accessibilityRole="link" onPress={() => router.push('/privacy')}>
                {t('privacyPolicy')}
              </Text>
            </Text>
          </NightPress>
        </View>
        <NightPress style={[authStyles.primary, disabled && authStyles.disabled]} onPress={handleSignUp}
          disabled={disabled} accessibilityState={{ busy: loading }} accessibilityLabel={t('createAccount')} testID="signup-button">
          {loading ? <NightSignal /> : <Text style={authStyles.primaryText}>{t('createAccount')}</Text>}
        </NightPress>
      </View>
      <View style={authStyles.footer}>
        <Text style={authStyles.prompt}>{t('alreadyHaveAccount')}</Text>
        <NightPress onPress={() => router.push('/login')}>
          <Text style={authStyles.link}>{t('signIn')}</Text>
        </NightPress>
      </View>
    </AuthScene>
  );
}

function Checkbox({ checked }: { checked: boolean }) {
  return (
    <View style={[styles.box, checked && styles.checked]}>
      {checked && <Check size={14} color={Colors.accent.primary} strokeWidth={2.3} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, paddingVertical: 10, minHeight: 42 },
  label: { flex: 1, fontSize: 13, lineHeight: 18, color: Colors.dark.textSecondary },
  box: { width: 18, height: 18, borderRadius: 5, borderWidth: 1, borderColor: Colors.dark.textMuted,
    alignItems: 'center', justifyContent: 'center' },
  checked: { borderColor: Colors.accent.primary, backgroundColor: Colors.accent.primaryMuted },
  privacy: { color: Colors.accent.primary, textDecorationLine: 'underline' },
});
