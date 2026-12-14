import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Mail, UserPlus } from 'lucide-react-native';
import { useLanguage } from '@/contexts/LanguageContext';
import Colors from '@/constants/colors';
import { NightPress } from '@/components/NightPress';
import { AuthScene, authStyles } from '@/components/SocialAuthButtons';

export default function AuthScreen() {
  const router = useRouter();
  const { t } = useLanguage();
  return (
    <AuthScene photo={require('@/assets/images/arches.jpg')} title={t('authTitle')} subtitle={t('authSubtitle')}>
      <View style={styles.row}>
        <NightPress style={[authStyles.primary, styles.button, styles.secondary]}
          onPress={() => router.push('/login')} testID="email-signin">
          <Mail size={16} color={Colors.dark.text} />
          <Text style={[authStyles.primaryText, styles.label, styles.secondaryLabel]}>{t('signIn')}</Text>
        </NightPress>
        <NightPress style={[authStyles.primary, styles.button]}
          onPress={() => router.push('/signup')} testID="email-signup">
          <UserPlus size={16} color={Colors.accent.primary} />
          <Text style={[authStyles.primaryText, styles.label]}>{t('signUp')}</Text>
        </NightPress>
      </View>
    </AuthScene>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  button: { flex: 1, flexDirection: 'row', gap: 7, paddingHorizontal: 8, marginTop: 0 },
  secondary: { borderColor: Colors.dark.borderLight, borderWidth: 1 },
  label: { flexShrink: 1, fontSize: 14 },
  secondaryLabel: { color: Colors.dark.text },
});
