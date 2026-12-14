import React, { useEffect } from 'react';
import { Image, Modal, Platform, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { Crown, Trophy, Target, Users, Lightbulb, Navigation, Share as ShareIcon, X } from 'lucide-react-native';
import C from '@/constants/colors';
import { useLanguage } from '@/contexts/LanguageContext';
import { displayFont } from '@/constants/typography';
import { NightPress } from '@/components/NightPress';

interface RecapScreenProps {
  visible: boolean;
  onClose: () => void;
  winnerEmail: string | null;
  isWinner: boolean;
  closestDistance: number | null;
  cluesSolved: number;
  connectionsMade: number;
  hintTokensLeft: number;
  cityName: string;
}

export default function RecapScreen({
  visible, onClose, winnerEmail, isWinner, closestDistance, cluesSolved, connectionsMade, hintTokensLeft, cityName,
}: RecapScreenProps) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const glow = useSharedValue(0);
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  useEffect(() => {
    if (!visible || !isWinner) return;
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (!reduced) glow.value = withSequence(withTiming(0.2, { duration: 700 }), withTiming(0, { duration: 1400 }));
    return () => { glow.value = 0; };
  }, [visible, isWinner, reduced, glow]);

  const found = winnerEmail ? t('foundTheBounty', { name: winnerEmail }) : t('someoneFoundBounty');
  const handleShare = async () => {
    const message = isWinner
      ? t('shareWinnerMsg', { city: cityName })
      : t('shareLostMsg', {
          city: cityName,
          found,
          distance: closestDistance !== null ? `${closestDistance}m` : t('shareGotClose'),
        });
    try {
      await Share.share({ message });
    } catch {
      // User cancelled or share failed.
    }
  };

  if (!visible) return null;
  const stats = [
    { icon: Navigation, label: t('statClosestDistance'), value: closestDistance !== null ? `${closestDistance}m` : '—' },
    { icon: Target, label: t('statCluesSolved'), value: cluesSolved },
    { icon: Users, label: t('statConnections'), value: connectionsMade },
    { icon: Lightbulb, label: t('statHintsLeft'), value: hintTokensLeft },
  ];
  const Emblem = isWinner ? Crown : Trophy;
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Animated.View entering={reduced ? undefined : FadeIn.duration(280)} style={[s.scrim, { paddingTop: insets.top + 14 }]}>
        <Animated.View entering={reduced ? undefined : FadeInDown.springify().damping(22).stiffness(145)} style={s.sheet}>
          <Image source={require('../assets/images/rooftops.jpg')} accessible={false} style={s.art} />
          <LinearGradient colors={['transparent', C.dark.surface]} style={s.fade} />
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, glowStyle]}>
            <LinearGradient colors={[C.accent.primary, 'transparent']} style={StyleSheet.absoluteFill} />
          </Animated.View>
          <View style={s.bar}>
            <Text style={s.city}>{cityName}</Text>
            <NightPress style={s.close} accessibilityLabel={t('backToHunt')} onPress={onClose}><X size={20} color={C.dark.textSecondary} /></NightPress>
          </View>
          <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 16 }]}>
            <Emblem size={34} strokeWidth={1.4} color={isWinner ? C.accent.primary : C.dark.textSecondary} />
            <Text style={s.title}>{isWinner ? t('recapWinnerTitle') : t('recapCompleteTitle')}</Text>
            <Text style={s.subtitle}>{isWinner ? t('recapWinnerSubtitle') : found}</Text>
            {stats.map(({ icon: Icon, label, value }, index) => (
              <Animated.View key={label} entering={reduced ? undefined : FadeInDown.delay(140 + index * 55).duration(360)} style={s.stat}>
                <Icon color={C.dark.textMuted} size={18} strokeWidth={1.5} />
                <Text style={s.statLabel}>{label}</Text>
                <Text style={s.value}>{value}</Text>
              </Animated.View>
            ))}
            <NightPress style={s.share} onPress={handleShare}>
              <ShareIcon color={C.accent.primary} size={17} />
              <Text style={s.action}>{t('shareResult')}</Text>
            </NightPress>
            <NightPress style={s.return} onPress={onClose}><Text style={s.back}>{t('backToHunt')}</Text></NightPress>
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.76)', justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { backgroundColor: C.dark.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, overflow: 'hidden', width: '100%', maxWidth: 580, maxHeight: '100%', borderColor: C.dark.borderLight, borderTopWidth: StyleSheet.hairlineWidth },
  art: { position: 'absolute', width: '100%', height: 245, opacity: 0.42 },
  fade: { position: 'absolute', width: '100%', height: 245 },
  bar: { flexDirection: 'row', alignItems: 'center', paddingLeft: 25, paddingRight: 12, paddingTop: 10 },
  city: { flex: 1, fontSize: 12, fontWeight: '500', letterSpacing: 2.6, textTransform: 'uppercase', color: C.dark.textSecondary },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  body: { alignItems: 'center', paddingHorizontal: 25, paddingTop: 14 },
  title: { fontFamily: displayFont, fontSize: 19, color: C.dark.text, textAlign: 'center', letterSpacing: 1.2, marginTop: 15 },
  subtitle: { fontSize: 14, lineHeight: 21, textAlign: 'center', color: C.dark.textSecondary, marginTop: 7, marginBottom: 24 },
  stat: { width: '100%', flexDirection: 'row', gap: 13, alignItems: 'center', minHeight: 53, paddingVertical: 13, borderBottomColor: C.dark.borderLight, borderBottomWidth: StyleSheet.hairlineWidth },
  statLabel: { flex: 1, fontSize: 15, color: C.dark.textSecondary },
  value: { fontSize: 17, color: C.dark.text, fontWeight: '500', fontVariant: ['tabular-nums'] },
  share: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 28, gap: 10, minHeight: 50, borderRadius: 14, borderColor: C.accent.primary, borderWidth: 1, width: '100%' },
  action: { fontSize: 15, fontWeight: '500', color: C.accent.primary },
  return: { paddingVertical: 16, width: '100%', alignItems: 'center' },
  back: { fontSize: 15, color: C.dark.textSecondary },
});
