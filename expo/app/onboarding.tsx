import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Animated, {
  FadeIn, FadeInDown, useAnimatedRef, useAnimatedStyle, useReducedMotion,
  useScrollOffset, type SharedValue,
} from 'react-native-reanimated';
import { ArrowRight } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NightPress } from '@/components/NightPress';
import { useLanguage } from '@/contexts/LanguageContext';
import Colors from '@/constants/colors';
import { displayFont } from '@/constants/typography';
import { ONBOARDING_SEEN_KEY } from '@/constants/keys';

const C = Colors;
const PAGES = [
  { kicker: 'ob1Kicker', title: 'ob1Title', body: 'ob1Body', photo: require('@/assets/images/madrid.png') },
  { kicker: 'ob2Kicker', title: 'ob2Title', body: 'ob2Body', photo: require('@/assets/images/alley.jpg') },
  { kicker: 'ob3Kicker', title: 'ob3Title', body: 'ob3Body', photo: require('@/assets/images/bear.jpg') },
  { kicker: 'ob4Kicker', title: 'ob4Title', body: 'ob4Body', photo: require('@/assets/images/arches.jpg') },
  { kicker: 'ob5Kicker', title: 'ob5Title', body: 'ob5Body', photo: require('@/assets/images/rooftops.jpg') },
] as const;

interface SceneProps {
  index: number;
  offset: SharedValue<number>;
  width: number;
}

// Bind the dissolve to the finger so a reversed swipe unwinds the reveal.
function Scene({ index, offset, width }: SceneProps) {
  const reduced = useReducedMotion();
  const motion = useAnimatedStyle(() => {
    const distance = Math.min(1, Math.abs(offset.value / width - index));
    if (reduced) return { opacity: distance < 0.5 ? 1 : 0 };
    return { opacity: 1 - distance, transform: [{ scale: 1 + distance * 0.075 }] };
  });
  return <Animated.Image source={PAGES[index].photo} resizeMode="cover" style={[styles.photo, motion]} />;
}

export default function OnboardingScreen() {
  const router = useRouter();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const pager = useAnimatedRef<ScrollView>();
  const offset = useScrollOffset(pager);
  const [page, setPage] = useState(0);
  const last = page === PAGES.length - 1;
  const progress = useAnimatedStyle(() => ({
    transform: [{ translateX: (reduced ? page : offset.value / width) * 24 }],
  }));

  const finish = async () => {
    await AsyncStorage.setItem(ONBOARDING_SEEN_KEY, 'true').catch(() => {});
    router.replace('/auth');
  };

  const handleNext = () => {
    if (last) {
      void finish();
      return;
    }
    pager.current?.scrollTo({ x: (page + 1) * width, animated: !reduced });
  };

  return (
    <View style={styles.container}>
      <Animated.View style={styles.backdrop} pointerEvents="none" entering={reduced ? undefined : FadeIn.duration(650)}>
        {PAGES.map(({ title }, index) => <Scene key={title} index={index} offset={offset} width={width} />)}
        <LinearGradient style={StyleSheet.absoluteFill}
          colors={[`${C.dark.background}C0`, `${C.dark.background}10`, `${C.dark.background}15`, `${C.dark.background}DB`, C.dark.background]}
          locations={[0, 0.24, 0.52, 0.84, 1]} />
      </Animated.View>
      <View style={[styles.bar, { paddingTop: insets.top + 6 }]}>
        <View style={styles.steps} accessibilityRole="progressbar"
          accessibilityValue={{ min: 1, max: PAGES.length, now: page + 1 }}>
          {PAGES.map(({ title }) => <View key={title} style={styles.dash} />)}
          <Animated.View style={[styles.dash, styles.active, progress]} />
        </View>
        <NightPress style={styles.skip} onPress={finish} testID="onboarding-skip">
          <Text style={styles.skipText}>{t('obSkip')}</Text>
        </NightPress>
      </View>
      <ScrollView horizontal pagingEnabled bounces={false} showsHorizontalScrollIndicator={false}
        ref={pager} scrollEventThrottle={16} style={styles.pager}
        onLayout={() => pager.current?.scrollTo({ x: page * width, animated: false })}
        onScroll={({ nativeEvent }) => {
          const x = nativeEvent.contentOffset.x;
          const next = Math.round(x / width);
          if (Math.abs(x - next * width) < 1 && next !== page && next >= 0 && next < PAGES.length) {
            setPage(next);
          }
        }}>
        {PAGES.map((item, index) => (
          <ScrollView key={item.title} style={{ width, flexGrow: 0, flexShrink: 0 }} contentContainerStyle={styles.page}
            accessibilityElementsHidden={page !== index} importantForAccessibility={page === index ? 'auto' : 'no-hide-descendants'}
            showsVerticalScrollIndicator={false} bounces={false}>
            <Animated.View entering={reduced ? undefined : FadeInDown.delay(90).duration(480)} style={styles.content}>
              <LinearGradient pointerEvents="none" style={styles.scrim}
                colors={[`${C.dark.background}00`, `${C.dark.background}B8`, C.dark.background]} locations={[0, 0.42, 1]} />
              <Text style={styles.kicker}>{t(item.kicker)}</Text>
              <Text style={[styles.title, index === 0 && styles.brand]} accessibilityRole="header">{t(item.title)}</Text>
              <View style={styles.rule} />
              <Text style={styles.body}>{t(item.body)}</Text>
            </Animated.View>
          </ScrollView>
        ))}
      </ScrollView>
      <View style={[styles.content, { paddingBottom: insets.bottom + 20, paddingTop: 24 }]}>
        <NightPress style={styles.cta} onPress={handleNext} testID="onboarding-next">
          <Text style={styles.ctaText}>{last ? t('obClaimSpot') : t('obNext')}</Text>
          <ArrowRight color={C.accent.primary} size={17} />
        </NightPress>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.dark.background },
  backdrop: { ...StyleSheet.absoluteFill, bottom: '16%', overflow: 'hidden' },
  photo: { position: 'absolute', width: '100%', height: '100%' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
  steps: { flexDirection: 'row', gap: 6 },
  dash: { width: 18, height: 2, borderRadius: 1, backgroundColor: `${C.dark.text}55` },
  active: { position: 'absolute', backgroundColor: C.accent.primary },
  skip: { minHeight: 44, justifyContent: 'center', alignItems: 'flex-end', minWidth: 58 },
  skipText: { fontSize: 14, color: C.dark.text, fontWeight: '500' },
  pager: { flex: 1 },
  page: { flexGrow: 1, justifyContent: 'flex-end', paddingTop: 16 },
  content: { width: '100%', maxWidth: 540, paddingHorizontal: 24, alignSelf: 'center' },
  scrim: { position: 'absolute', top: -100, left: -300, right: -300, bottom: 0 },
  kicker: { fontSize: 12, fontWeight: '600', color: C.dark.textSecondary, letterSpacing: 2.6, marginBottom: 8 },
  title: { fontSize: 27, fontWeight: '500', letterSpacing: -0.5, color: C.dark.text },
  brand: { fontFamily: displayFont, fontWeight: 'normal', fontSize: 30, letterSpacing: 1.2 },
  rule: { height: 2, width: 60, backgroundColor: C.accent.primary, borderRadius: 1, marginVertical: 12 },
  body: { fontSize: 15, lineHeight: 22, color: C.dark.textSecondary },
  cta: { borderRadius: 12, borderColor: C.accent.primary, borderWidth: 1.3, paddingVertical: 11,
    minHeight: 46, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: C.accent.primary, fontWeight: '600', fontSize: 15, flexShrink: 1, textAlign: 'center' },
});
