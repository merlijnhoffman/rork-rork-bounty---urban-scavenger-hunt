import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronDown, ChevronRight, Clock, LogIn, LogOut, QrCode, ScanLine, Settings, Shield, ShieldCheck, User, UserPen, UserPlus } from 'lucide-react-native';
import QRCode from 'react-native-qrcode-svg';
import { useGameStore } from '@/store/game-store';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import C from '@/constants/colors';
import { BountyLogo } from '@/components/Brand';
import { NightPress } from '@/components/NightPress';
import { ProfileWins, PulseDot, useHuntCache } from '@/components/HuntHistory';
import { useProfile } from '@/lib/profile';
import { currentWinnerWindow, winnerToken, WINNER_WINDOW_MS } from '@/lib/winnerToken';

const HOLD_DURATION = 10000;

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { currentEvent } = useGameStore();
  const { user, signOut } = useAuth();
  const { t } = useLanguage();
  const reduced = useReducedMotion();
  const [securityOpen, setSecurityOpen] = useState(false);

  const profileQuery = useProfile(user?.id);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const avatarUrl = profileQuery.data?.avatar_url ?? null;
  useEffect(() => setAvatarFailed(false), [avatarUrl]);

  const ticketQuery = useQuery({
    queryKey: ['user-ticket', user?.id, currentEvent?.id],
    queryFn: async () => {
      if (!user || !currentEvent) return { hasTicket: false, ticket: null };
      const { data, error } = await supabase
        .from('tickets').select('*').eq('user_id', user.id)
        .eq('event_id', currentEvent.id).eq('status', 'active').maybeSingle();
      if (error) {
        console.error('Error fetching ticket:', error.message || 'Unknown error');
        throw new Error(error.message || 'Failed to fetch ticket');
      }
      return { hasTicket: !!data, ticket: data };
    },
    enabled: !!user && !!currentEvent,
    refetchInterval: 10000,
  });

  // Observe only the current hunt's existing cache; this is not a lifetime total.
  const connections = useHuntCache<number>(['player-connections', user?.id, currentEvent?.id]);
  const hasTicket = ticketQuery.data?.hasTicket || false;
  const verificationCode = ticketQuery.data?.ticket?.verification_code || null;
  const [verificationQrPayload, setVerificationQrPayload] = useState<string>('');
  const userId = user?.id;
  const eventId = currentEvent?.id;
  useEffect(() => {
    if (!userId || !eventId || !verificationCode) { setVerificationQrPayload(''); return; }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const w = currentWinnerWindow();
      const tk = await winnerToken(verificationCode, userId, eventId, w);
      if (cancelled) return;
      setVerificationQrPayload(JSON.stringify({ userId, eventId, w, tk }));
      timer = setTimeout(() => { void refresh(); }, (w + 1) * WINNER_WINDOW_MS - Date.now() + 50);
    };
    void refresh();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [userId, eventId, verificationCode]);

  // The timer, not the progress animation, controls hidden Bounty Mode access.
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progress = useSharedValue(0);
  const holdStyle = useAnimatedStyle(() => ({ width: 80 * progress.value }));
  const cancelHold = useCallback(() => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    progress.value = 0;
  }, [progress]);
  useEffect(() => cancelHold, [cancelHold, user?.id]);
  const startHold = () => {
    cancelHold();
    holdTimer.current = setTimeout(() => {
      cancelHold();
      router.push('/bounty-mode');
    }, HOLD_DURATION);
    progress.value = reduced ? 1 : withTiming(1, { duration: HOLD_DURATION, easing: Easing.linear });
  };

  const email = user?.email || profileQuery.data?.email;
  const metadata = user?.user_metadata;
  const candidates: unknown[] = [profileQuery.data?.username, metadata?.full_name, metadata?.name, email?.split('@')[0]];
  const name = candidates
    .find((value): value is string => typeof value === 'string' && !!value.trim())?.trim();
  const enter = (delay: number) => reduced ? undefined : FadeInDown.duration(360).delay(delay);

  return (
    <View style={s.container}>
      <Image accessible={false} source={require('../../assets/images/rooftops.jpg')} style={s.art} />
      <LinearGradient pointerEvents="none" colors={['transparent', C.dark.background]} style={s.fade} />
      <ScrollView contentContainerStyle={[s.content, { paddingTop: insets.top + 32 }]} showsVerticalScrollIndicator={false}>
        {!user ? (
          <Animated.View entering={enter(0)} style={s.guest}>
            <BountyLogo width={100} style={{alignSelf:'center'}} />
            <Text style={s.name}>{t('joinHuntTitle')}</Text>
            <Text style={s.subtitle}>{t('joinHuntSubtitle')}</Text>
            <NightPress style={[s.action, s.outline]} onPress={() => router.push('/signup')}>
              <UserPlus size={18} color={C.accent.primary} />
              <Text style={s.actionLabel}>{t('createAccount')}</Text>
            </NightPress>
            <NightPress style={s.action} onPress={() => router.push('/login')}>
              <LogIn size={18} color={C.dark.text} />
              <Text style={s.label}>{t('signIn')}</Text>
            </NightPress>
            <Text style={[s.caption, { alignSelf: 'center', textAlign: 'center' }]}>{t('whyAccountTitle')}</Text>
            {[
              { icon: Shield, text: t('benefitSecureTickets') },
              { icon: QrCode, text: t('benefitUniqueCodes') },
              { icon: Clock, text: t('benefitLiveUpdates') },
            ].map(({ icon: Icon, text }) => (
              <View key={text} style={s.row}>
                <Icon color={C.dark.textSecondary} size={19} strokeWidth={1.5} />
                <Text style={s.rowLabel}>{text}</Text>
              </View>
            ))}
          </Animated.View>
        ) : (
          <>
            <Animated.View entering={enter(0)} style={s.identity}>
              <NightPress accessibilityLabel={t('tabProfile')} onPressIn={startHold} onPressOut={cancelHold} delayLongPress={HOLD_DURATION} hitSlop={12}>
                <View style={s.avatar}>
                  {avatarUrl && !avatarFailed ? (
                    <Image accessible={false} source={{ uri: avatarUrl }} style={s.avatarImage} onError={() => setAvatarFailed(true)} />
                  ) : name ? <Text style={s.initial}>{Array.from(name)[0].toUpperCase()}</Text> : <User color={C.dark.text} size={34} />}
                </View>
                <Animated.View style={[s.progress, holdStyle]} />
              </NightPress>
              <Text style={s.name}>{name ?? t('welcomeBack')}</Text>
              <Text style={s.role}>{t('tagline')}</Text>
              {!!email && <Text selectable style={s.email}>{email}</Text>}
            </Animated.View>

            <Animated.View entering={enter(70)}>
              <View style={s.row}>
                {hasTicket && <View style={s.edge} />}
                <Text style={s.rowLabel}>{t('ticketStatus')}</Text>
                {ticketQuery.isLoading ? <PulseDot /> : ticketQuery.isError && !ticketQuery.data ? (
                  <NightPress onPress={() => void ticketQuery.refetch()} hitSlop={10}><Text style={s.actionLabel}>{t('tryAgain')}</Text></NightPress>
                ) : <Text style={[s.badge, hasTicket && s.accent]}>{hasTicket ? t('activeTicket') : t('noActiveTicket')}</Text>}
              </View>
              {hasTicket && !!verificationQrPayload && (
                <Animated.View entering={enter(80)} style={s.verification}>
                  <Text style={s.micro}>{t('verificationCodeTitle')}</Text>
                  <View style={s.qr}>
                    <QRCode value={verificationQrPayload} size={180} color={C.dark.background} backgroundColor="#FFFFFF" />
                  </View>
                  <View style={s.hint}><ScanLine color={C.accent.primary} size={16} /><Text style={s.help}>{t('showBountyToWin')}</Text></View>
                  <Text style={s.help}>{t('verificationNote')}</Text>
                  <View style={s.hint}><Shield color={C.dark.textMuted} size={15} /><Text style={s.help}>{t('keepCodeSecure')}</Text></View>
                </Animated.View>
              )}
              {hasTicket && !verificationCode && (
                <View style={s.verification}>
                  <PulseDot />
                  <Text style={s.label}>{t('loadingTicketTitle')}</Text>
                  <Text style={s.help}>{t('loadingTicketText')}</Text>
                </View>
              )}
              {hasTicket && connections != null && (
                <View style={s.row}>
                  <Text style={s.rowLabel}>{t('statConnections')} · {currentEvent?.city}</Text>
                  <Text style={s.badge}>{connections}</Text>
                </View>
              )}
              <ProfileWins userId={user.id} />
              <NightPress style={s.row} accessibilityState={{ expanded: securityOpen }} onPress={() => setSecurityOpen(!securityOpen)}>
                <Text style={s.rowLabel}>{t('securityFeaturesTitle')}</Text>
                <ChevronDown size={19} color={C.dark.textMuted} style={{ transform: [{ rotate: securityOpen ? '180deg' : '0deg' }] }} />
              </NightPress>
              {securityOpen && <Animated.Text entering={enter(0)} style={s.security}>{t('securityFeaturesList')}</Animated.Text>}
            </Animated.View>

            <Animated.View entering={enter(140)} style={s.links}>
              {[
                { icon: UserPen, text: t('editProfile'), action: () => router.push('/edit-profile' as never) },
                { icon: Settings, text: t('settingsTitle'), action: () => router.push('/settings') },
                { icon: ShieldCheck, text: t('privacyPolicy'), action: () => router.push('/privacy') },
                { icon: LogOut, text: t('signOut'), action: async () => { await signOut(); } },
              ].map(({ icon: Icon, text, action }, i) => (
                <NightPress key={text} style={s.link} onPress={action}>
                  <Icon size={23} strokeWidth={1.5} color={C.dark.text} />
                  <View style={[s.linkBody, i < 3 && s.divider]}>
                    <Text style={s.rowLabel}>{text}</Text>
                    <ChevronRight size={19} color={C.dark.textMuted} />
                  </View>
                </NightPress>
              ))}
            </Animated.View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const divider = { borderBottomColor: C.dark.border, borderBottomWidth: StyleSheet.hairlineWidth };
const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.dark.background },
  art: { position: 'absolute', width: '100%', height: 480, opacity: 0.19 },
  fade: { position: 'absolute', width: '100%', height: 480 },
  content: { width: '100%', maxWidth: 570, alignSelf: 'center', flexGrow: 1, paddingHorizontal: 24, paddingBottom: 42 },
  identity: { alignItems: 'center', marginBottom: 33 },
  avatar: { width: 82, height: 82, borderRadius: 41, borderWidth: 1.5, borderColor: C.accent.primary, alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: 76, height: 76, borderRadius: 38 },
  initial: { color: C.dark.text, fontSize: 37, fontWeight: '500' },
  progress: { position: 'absolute', bottom: -6, height: 2, backgroundColor: C.accent.primary },
  name: { color: C.dark.text, fontSize: 29, fontWeight: '500', textAlign: 'center', marginTop: 14 },
  role: { color: C.accent.primary, fontSize: 13, fontWeight: '500', textTransform: 'uppercase', letterSpacing: 3.2, textAlign: 'center', marginTop: 7 },
  email: { marginTop: 26, color: C.dark.textSecondary, fontSize: 16, textAlign: 'center' },
  row: { ...divider, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 13 },
  rowLabel: { color: C.dark.text, fontSize: 16, flex: 1 },
  badge: { color: C.dark.text, backgroundColor: C.dark.cardElevated, paddingHorizontal: 11, paddingVertical: 5, borderRadius: 16, fontSize: 13, maxWidth: '52%', textAlign: 'center' },
  accent: { color: C.accent.primary, backgroundColor: C.accent.primaryMuted },
  edge: { position: 'absolute', left: -14, width: 2, height: 36, backgroundColor: C.accent.primary },
  security: { color: C.dark.textSecondary, lineHeight: 25, fontSize: 14, paddingTop: 12 },
  links: { marginTop: 37 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 21 },
  linkBody: { flex: 1, minHeight: 54, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', gap: 12 },
  divider,
  guest: { alignItems: 'center', marginTop: 28 },
  subtitle: { color: C.dark.textSecondary, fontSize: 15, textAlign: 'center', lineHeight: 23, maxWidth: 310, marginVertical: 21 },
  action: { width: '100%', gap: 10, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', minHeight: 52, marginTop: 6 },
  outline: { borderWidth: 1, borderColor: C.accent.primary, borderRadius: 14 },
  actionLabel: { color: C.accent.primary, fontSize: 15, fontWeight: '500' },
  label: { color: C.dark.text, fontSize: 15 },
  caption: { alignSelf: 'flex-start', color: C.dark.textSecondary, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1.6, marginTop: 42, marginBottom: 8 },
  verification: { ...divider, paddingVertical: 22, alignItems: 'center', gap: 13 },
  micro: { fontSize: 12, letterSpacing: 2, color: C.dark.textSecondary, textTransform: 'uppercase' },
  qr: { padding: 16, borderRadius: 12, backgroundColor: '#FFFFFF' },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  code: { fontSize: 19, color: C.dark.text, letterSpacing: 4, fontWeight: '600', textAlign: 'center' },
  help: { color: C.dark.textSecondary, fontSize: 13, lineHeight: 19, flexShrink: 1, textAlign: 'center' },
});
