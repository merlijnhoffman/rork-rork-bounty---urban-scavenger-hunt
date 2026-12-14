import React, { useEffect, useSyncExternalStore } from 'react';
import { StyleSheet, View, Text } from 'react-native';
import Animated, { cancelAnimation, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import C from '@/constants/colors';
import { useLanguage } from '@/contexts/LanguageContext';
import { NightPress } from '@/components/NightPress';

interface PastEvent {
  id: string;
  city: string | null;
  date: string | null;
  prize: number | null;
  winnerEmail: string | null;
  winnerUserId: string | null;
  winnerKnown: boolean;
}

export function PulseDot() {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);
  useEffect(() => {
    if (!reduced) opacity.value = withRepeat(withTiming(0.28, { duration: 950 }), -1, true);
    return () => cancelAnimation(opacity);
  }, [opacity, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View accessibilityRole="progressbar" style={[s.dot, style]} />;
}

// Read through the cache without registering fetch options on Hunt's queries.
export function useHuntCache<T>(key: readonly unknown[]) {
  const client = useQueryClient();
  const read = () => client.getQueryData<T>(key);
  return useSyncExternalStore(client.getQueryCache().subscribe, read, read);
}

// The history feed is public to signed-in hunters. Only a matching winner ID
// proves personal participation; it never supplies other finishing positions.
export function ProfileWins({ userId }: { userId: string }) {
  const history = useHuntCache<PastEvent[]>(['hunt-history']);
  return <>{history?.filter(event => event.winnerUserId === userId).map((event, index) => (
    <HistoryRow key={event.id} event={event} won compact index={index} />
  ))}</>;
}

function HistoryRow({ event, won, compact, index }: { event: PastEvent; won: boolean; compact?: boolean; index: number }) {
  const { t, language } = useLanguage();
  const reduced = useReducedMotion();
  const parsed = event.date ? new Date(event.date) : null;
  const date = parsed && !isNaN(parsed.getTime()) ? parsed.toLocaleDateString(language, {
    month: 'short', day: compact ? undefined : 'numeric', year: compact ? undefined : 'numeric',
    timeZone: event.date?.length === 10 ? 'UTC' : undefined,
  }) : null;
  const result = won ? t('youWon') : event.winnerEmail || (event.winnerKnown && !event.winnerUserId ? t('noWinner') : '—');
  return (
    <Animated.View entering={reduced ? undefined : FadeInDown.delay(index * 50).duration(320)} style={s.row}>
      {won && <View style={s.edge} />}
      <View style={s.info}>
        <Text style={s.city}>{[event.city, compact ? date : null].filter(Boolean).join(' · ') || '—'}</Text>
        {!compact && !!date && <Text style={s.detail}>{date}</Text>}
      </View>
      <View style={s.result}>
        <Text style={[s.badge, won && s.win]}>{compact ? result : event.prize === null ? '—' : `€${event.prize}`}</Text>
        {!compact && <Text numberOfLines={1} style={[s.detail, won && s.won]}>{result}</Text>}
      </View>
    </Animated.View>
  );
}

export default function HuntHistory({ userId }: { userId: string | null }) {
  const { t } = useLanguage();
  const historyQuery = useQuery<PastEvent[]>({
    queryKey: ['hunt-history'],
    queryFn: async () => {
      const { data: events, error: eventsError } = await supabase
        .from('events')
        .select('id, city, date, prize_base, prize_per_ticket, prize_amount, status')
        .eq('status', 'completed')
        .order('date', { ascending: false })
        .limit(10);
      if (eventsError) throw eventsError;
      if (!events?.length) return [];

      const eventIds = events.map(e => e.id);
      const { data: winners, error: winnersError } = await supabase
        .from('event_winners')
        .select('event_id, winner_email, winner_user_id, declared_at')
        .in('event_id', eventIds);
      if (winnersError) console.warn('[HuntHistory] Error fetching winners:', winnersError.message);

      const { data: pools } = await supabase
        .from('event_prize_pool')
        .select('event_id, player_count')
        .in('event_id', eventIds);
      return events.map(event => {
        const winner = winners?.find(w => w.event_id === event.id);
        const count = pools?.find(pool => pool.event_id === event.id)?.player_count;
        return {
          id: event.id,
          city: event.city,
          date: event.date,
          prize: event.prize_base != null && event.prize_per_ticket != null && count != null
            ? event.prize_base + event.prize_per_ticket * count
            : event.prize_amount ?? null,
          winnerEmail: winner?.winner_email ?? null,
          winnerUserId: winner?.winner_user_id ?? null,
          winnerKnown: !winnersError,
        };
      });
    },
    staleTime: 60000,
    refetchInterval: 60000,
  });

  if (historyQuery.isLoading) return <View style={s.center}><PulseDot /></View>;
  if (historyQuery.isError && !historyQuery.data) return (
    <View style={s.center}>
      <Text style={s.detail}>{t('errNetworkGeneric')}</Text>
      <NightPress onPress={() => void historyQuery.refetch()} style={s.retry}><Text style={s.won}>{t('tryAgain')}</Text></NightPress>
    </View>
  );
  if (!historyQuery.data?.length) return null;
  return (
    <View style={s.container}>
      <Text style={s.heading}>{t('pastHunts')}</Text>
      <Text style={s.subtitle}>{t('pastHuntsSubtitle')}</Text>
      {historyQuery.data.map((event, index) => (
        <HistoryRow key={event.id} event={event} won={!!userId && userId === event.winnerUserId} index={index} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  container: { marginTop: 38 },
  heading: { letterSpacing: 2, textTransform: 'uppercase', color: C.dark.text, fontSize: 13, fontWeight: '600' },
  subtitle: { fontSize: 13, color: C.dark.textMuted, marginTop: 5, marginBottom: 12 },
  center: { paddingVertical: 28, alignItems: 'center' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.accent.primary },
  retry: { minHeight: 44, justifyContent: 'center' },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 14, borderBottomColor: C.dark.border, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 14 },
  edge: { position: 'absolute', left: -14, height: 36, width: 2, backgroundColor: C.accent.primary },
  info: { flex: 1, gap: 5 },
  city: { fontSize: 16, color: C.dark.text },
  detail: { fontSize: 13, color: C.dark.textSecondary },
  result: { alignItems: 'flex-end', maxWidth: '48%', gap: 4 },
  badge: { color: C.dark.text, paddingHorizontal: 11, paddingVertical: 5, borderRadius: 16, backgroundColor: C.dark.cardElevated, fontSize: 13, fontVariant: ['tabular-nums'] },
  win: { color: C.accent.primary, backgroundColor: C.accent.primaryMuted },
  won: { color: C.accent.primary },
});
