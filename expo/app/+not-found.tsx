import { Link, Stack } from 'expo-router';
import { Image, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowLeft, MapPinOff } from 'lucide-react-native';
import { useLanguage } from '@/contexts/LanguageContext';
import { NightPress } from '@/components/NightPress';
import C from '@/constants/colors';

export default function NotFoundScreen() {
  const { t } = useLanguage();
  const reduced = useReducedMotion();
  return (
    <View style={s.container}>
      <Stack.Screen options={{ headerShown: false, title: t('notFoundTitle') }} />
      <Image accessible={false} source={require('../assets/images/rooftops.jpg')} style={s.art} />
      <LinearGradient colors={['transparent', C.dark.background, C.dark.background]} locations={[0, 0.64, 1]} style={StyleSheet.absoluteFill} />
      <Animated.View entering={reduced ? undefined : FadeInDown.duration(450)} style={s.message}>
        <MapPinOff size={38} strokeWidth={1.2} color={C.dark.textMuted} />
        <Text style={s.caption}>{t('notFoundTitle')}</Text>
        <Text style={s.title}>{t('notFoundText')}</Text>
        <Link href="/" asChild>
          <NightPress style={s.link} accessibilityRole="link">
            <ArrowLeft size={17} color={C.accent.primary} />
            <Text style={s.linkText}>{t('goHome')}</Text>
          </NightPress>
        </Link>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.dark.background, justifyContent: 'center' },
  art: { position: 'absolute', width: '100%', height: '100%', opacity: 0.55 },
  message: { alignItems: 'center', padding: 24 },
  caption: { fontSize: 12, textTransform: 'uppercase', letterSpacing: 2.5, color: C.dark.textSecondary, marginTop: 24 },
  title: { fontSize: 19, color: C.dark.text, marginTop: 10, textAlign: 'center' },
  link: { marginTop: 20, paddingVertical: 15, flexDirection: 'row', gap: 9, alignItems: 'center' },
  linkText: { fontSize: 15, color: C.accent.primary },
});
