import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Image, Linking, Modal, Platform, RefreshControl, ScrollView, StyleSheet,
  Text, View, useWindowDimensions, type ScrollViewInstance,
} from 'react-native';
import Animated, {
  FadeIn, FadeInDown, FadeOut, SlideInDown, cancelAnimation, useAnimatedStyle, useReducedMotion,
  useSharedValue, withRepeat, withSequence, withTiming, useAnimatedReaction, type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Ellipse, Path } from 'react-native-svg';
import {
  CalendarDays, Check, ChevronDown, ChevronRight, ChevronUp, Clock, Crosshair,
  Lightbulb, Lock, Navigation, Target, Ticket, UserRound, Users, X,
} from 'lucide-react-native';
import * as Calendar from 'expo-calendar';
import * as Haptics from 'expo-haptics';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { NightPress } from '@/components/NightPress';
import HunterRadar from '@/components/HunterRadar';
import RecapScreen from '@/components/RecapScreen';
import HuntHistory from '@/components/HuntHistory';
import PrizePoolCelebration from '@/components/PrizePoolCelebration';
import EventZoneMap from '@/components/EventZoneMap';
import ClueMedia from '@/components/ClueMedia';
import ConnectModal from '@/components/ConnectModal';
import { useHunterRadar } from '@/hooks/useHunterRadar';
import { useCompassHeading } from '@/hooks/useCompassHeading';
import { useEventZone } from '@/hooks/useEventZone';
import { buildPublicMediaUrl } from '@/lib/media-url';
import { countryName } from '@/lib/country-names';
import { supabase } from '@/lib/supabase';
import { useGameStore, type Clue, type GameEvent } from '@/store/game-store';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { usePayment } from '@/contexts/PaymentContext';
import { TICKET } from '@/constants/payment';
import { SpeedLine } from '@/components/Brand';
import Colors from '@/constants/colors';

const amber = Colors.accent.primary;
const teal = Colors.accent.teal;
const ink = Colors.dark.background;
const white = Colors.dark.text;
const secondary = '#C6C6CA';
const muted = '#A5A5AD';
const line = '#39393E';
const money = (amount: number) => `€${Number(amount).toFixed(2)}`;
function countryLabel(code: string | null) {
  const name = countryName(code);
  if (!name || !code) return '';
  const flag = String.fromCodePoint(...Array.from(code.trim().toUpperCase(), char => 0x1f1e6 + char.charCodeAt(0) - 65));
  return `${flag}  ${name}`;
}
const sentence = (value: string) => value.charAt(0) + value.slice(1).toLowerCase();
const zones: Record<string, string> = {
  amsterdam: 'Europe/Amsterdam', rotterdam: 'Europe/Amsterdam', utrecht: 'Europe/Amsterdam',
  'the hague': 'Europe/Amsterdam', london: 'Europe/London', paris: 'Europe/Paris', berlin: 'Europe/Berlin',
  madrid: 'Europe/Madrid', barcelona: 'Europe/Madrid', rome: 'Europe/Rome', milan: 'Europe/Rome',
  lisbon: 'Europe/Lisbon', dublin: 'Europe/Dublin', brussels: 'Europe/Brussels', copenhagen: 'Europe/Copenhagen',
  stockholm: 'Europe/Stockholm', oslo: 'Europe/Oslo', helsinki: 'Europe/Helsinki', vienna: 'Europe/Vienna',
  zurich: 'Europe/Zurich', prague: 'Europe/Prague', warsaw: 'Europe/Warsaw', athens: 'Europe/Athens',
  istanbul: 'Europe/Istanbul', 'new york': 'America/New_York', nyc: 'America/New_York',
  'los angeles': 'America/Los_Angeles', la: 'America/Los_Angeles', 'san francisco': 'America/Los_Angeles',
  chicago: 'America/Chicago', miami: 'America/New_York', toronto: 'America/Toronto', vancouver: 'America/Vancouver',
  tokyo: 'Asia/Tokyo', seoul: 'Asia/Seoul', singapore: 'Asia/Singapore', 'hong kong': 'Asia/Hong_Kong',
  bangkok: 'Asia/Bangkok', dubai: 'Asia/Dubai', sydney: 'Australia/Sydney', melbourne: 'Australia/Melbourne',
};

function eventDate(event: GameEvent, language: string) {
  const start = new Date(event.startTime);
  if (!Number.isFinite(start.getTime())) return event.date;
  const timeZone = zones[event.city.trim().toLowerCase()] || 'Europe/Amsterdam';
  const locale = language === 'en' ? 'en-GB' : language;
  const day = start.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric', timeZone });
  const time = start.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone });
  return `${day.replace(',', '')} · ${time}`;
}

// Keep the one-second clock local so it never remounts the map, media or sheets.
function Countdown({ start }: { start: string }) {
  const { t, language } = useLanguage();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  const diff = Math.floor((Date.parse(start) - now) / 1000);
  if (!Number.isFinite(diff)) return null;
  if (diff <= 0) return <Text style={s.countdown}>{sentence(t('starting'))}</Text>;
  const days = Math.floor(diff / 86400);
  const hours = Math.floor(diff / 3600) % 24;
  const minutes = Math.floor(diff / 60) % 60;
  const seconds = diff % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  const day = { en: 'd', nl: 'd', fr: 'j', de: 'T', es: 'd' }[language];
  const hour = language === 'nl' ? 'u' : 'h';
  const clock = `${pad(hours)}${hour} ${pad(minutes)}m ${pad(seconds)}s`;
  const remaining = days ? `${days}${day} ${clock}` : clock;
  return <Text style={s.countdown}>{sentence(t('startsIn'))} {remaining}</Text>;
}

const red = '#E5484D';

function Signal({ live = false, once = false, alarm = false }: { live?: boolean; once?: boolean; alarm?: boolean }) {
  const reduced = useReducedMotion();
  const phase = useSharedValue(1);
  useEffect(() => {
    if (reduced) return;
    const duration = once ? 520 : 1300;
    phase.value = withRepeat(withSequence(withTiming(0.36, { duration }), withTiming(1, { duration })), once ? 1 : -1);
    return () => cancelAnimation(phase);
  }, [once, reduced, phase]);
  const style = useAnimatedStyle(() => ({ opacity: phase.value, transform: [{ scale: 0.86 + phase.value * 0.14 }] }));
  return <Animated.View style={[s.dot, live && { backgroundColor: teal }, alarm && { backgroundColor: red }, style]} />;
}

const meters = (value: number) => value >= 1000 ? `${(value / 1000).toFixed(1).replace(/\.0$/, '')} km` : `${Math.round(value)} m`;

function PoolSummary({ event }: { event: GameEvent }) {
  const { t } = useLanguage();
  const reduced = useReducedMotion();
  // Counts from the last shown total to the new one, so a ticket sale ticks the number up quietly.
  const amount = useSharedValue(reduced ? event.prize : 0);
  const [shown, setShown] = useState(reduced ? event.prize : 0);
  useEffect(() => {
    cancelAnimation(amount);
    if (reduced) {
      amount.value = event.prize;
      setShown(event.prize);
      return;
    }
    amount.value = withTiming(event.prize, { duration: 900 });
    return () => cancelAnimation(amount);
  }, [amount, event.prize, reduced]);
  useAnimatedReaction(() => Math.round(amount.value * 100), (cents, last) => {
    if (cents !== last) scheduleOnRN(setShown, cents / 100);
  });
  return <View style={s.flex} accessible accessibilityLabel={`${money(event.prize)} ${t('prizePoolTitle').toLowerCase()}, ${t('huntersJoined', { count: event.playerCount })}`}>
    <Text style={s.poolText}>{t('huntersJoined', { count: event.playerCount })}</Text>
    <View style={s.prizeRow}>
      <Text style={s.prize}>{money(shown)}</Text>
      <Text style={s.prizeLabel} numberOfLines={1}>{t('prizePoolTitle').toLowerCase()}</Text>
    </View>
  </View>;
}

function Pin({ color }: { color: string }) {
  return <Svg width={16} height={21} viewBox="0 0 16 21">
    <Path fill={color} d="M8 0C4 0 1 3 1 7c0 4 7 14 7 14s7-10 7-14c0-4-3-7-7-7Z" />
    <Circle cx={8} cy={7} r={2.9} fill="#242328" />
  </Svg>;
}

function Skyline({ event }: { event: GameEvent | null }) {
  const madrid = event?.city.trim().toLowerCase() === 'madrid';
  return <View pointerEvents="none" style={StyleSheet.absoluteFill} accessible={false}>
    <Image style={s.photo} resizeMode="cover" source={madrid ? require('../../assets/images/madrid.png') : require('../../assets/images/rooftops.jpg')} />
    <LinearGradient style={StyleSheet.absoluteFill} locations={[0.06, 0.23, 0.46, 0.7, 0.84, 1]}
      colors={[ink, '#02020420', '#0202042B', '#0202049C', ink, ink]} />
    {!madrid && event && event.status !== 'completed' && <View style={s.zoneArt}>
      <Svg width="100%" height="100%" viewBox="0 0 200 84" preserveAspectRatio="none">
        <Ellipse cx={100} cy={42} rx={99} ry={41} stroke={amber} strokeOpacity={0.72} strokeWidth={1} fill={amber} fillOpacity={0.05} />
      </Svg>
      <View style={s.pin}><Pin color={amber} /></View>
      <View style={s.secondPin}><Pin color={teal} /></View>
    </View>}
  </View>;
}

function Sheet({ children, onClose }: React.PropsWithChildren<{ onClose: () => void }>) {
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { t } = useLanguage();
  return <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={onClose}>
    <View style={[s.overlay, { paddingTop: insets.top + 12 }]} accessibilityViewIsModal>
      <Animated.View entering={reduced ? undefined : FadeIn.duration(240)} style={StyleSheet.absoluteFill}>
        <NightPress accessibilityLabel={t('cancel')} style={s.scrim} onPress={onClose} activeOpacity={1} />
      </Animated.View>
      <Animated.View style={[s.sheet, { paddingBottom: Math.max(insets.bottom + 16, 30) }]}
        entering={reduced ? undefined : SlideInDown.springify().damping(26).stiffness(235).overshootClamping(1)}>
        <View style={s.handle} />
        <ScrollView showsVerticalScrollIndicator={false} bounces={false} contentContainerStyle={s.sheetBody}>
          {children}
        </ScrollView>
      </Animated.View>
    </View>
  </Modal>;
}

function Action({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  return <NightPress style={[s.outline, disabled && s.disabled]} onPress={onPress} disabled={disabled}>
    <Text style={s.actionText}>{title}</Text>
  </NightPress>;
}

function PrizeSheet({ event, price, onClose }: { event: GameEvent; price: string; onClose: () => void }) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotion();
  const date = eventDate(event, language);
  const rows = [
    { icon: Ticket, label: `${t('ticketName')} · ${price}` },
    { icon: Users, label: t('huntersJoined', { count: event.playerCount }) },
    ...(date ? [{ icon: CalendarDays, label: date }] : []),
  ];
  return <Sheet onClose={onClose}>
    <Text style={s.kicker}>{t('prizeDetailsTitle')}</Text>
    <Text style={s.sheetTitle}><Text style={{ color: amber, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{money(event.prize)}</Text> — {t('cashPrize').toLowerCase()}</Text>
    <Text style={s.subtitle}>{t('poolPerTicket', { amount: money(event.prizePerTicket) })}</Text>
    <View style={s.rule} />
    {rows.map(({ icon: Icon, label }, i) => <Animated.View key={label} style={s.row}
      entering={reduced ? undefined : FadeInDown.delay(130 + i * 45).duration(310)}>
      <Icon size={20} strokeWidth={1.55} color={white} /><Text style={s.rowText}>{label}</Text>
    </Animated.View>)}
    {/* The pool view exposes a count, not a public roster. Never invent initials. */}
    {event.playerCount > 0 && <View style={s.hunters} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: Math.min(5, event.playerCount) }, (_, index) => <View key={index} style={s.avatar}>
        {index === 4 && event.playerCount > 5 ? <Text style={s.detail}>+{event.playerCount - 4}</Text> : <UserRound size={19} strokeWidth={1.4} color={secondary} />}
      </View>)}
    </View>}
    <NightPress style={s.toggle} onPress={() => setOpen(!open)} accessibilityState={{ expanded: open }}>
      <Text style={s.detail}>{t('howToWinTitle')} · {t('legalTermsTitle')}</Text>
      {open ? <ChevronUp color={muted} size={17} /> : <ChevronDown color={muted} size={17} />}
    </NightPress>
    {open && <Animated.View entering={reduced ? undefined : FadeIn.duration(200)}>
      <Text style={s.body}>{t('poolStarting')} · {money(event.prizeBase)}</Text>
      {[[t('prizeDescriptionTitle'), t('prizeDescriptionText')], [t('howToWinTitle'), t('howToWinText')], [t('legalTermsTitle'), t('legalTermsText')], [t('importantNoticeTitle'), t('importantNoticeText')]].map(([title, text]) =>
        <View key={title} style={s.paragraph}><Text style={s.stepTitle}>{title}</Text><Text style={s.body}>{text}</Text></View>)}
    </Animated.View>}
    <Action onPress={onClose} title={t('gotIt')} />
  </Sheet>;
}

const CARD_SIDE = 38;
const CARD_HEIGHT = 240;
const CARD_GAP = 10;
const CHIP = 44;
const CHIP_JOIN = 13;

// Wraps one clue card: the card in view is full size, its neighbours dim and shrink slightly,
// so it is always obvious which clue you are on and that the next one is a separate card.
function ClueFrame({ pos, i, width, reduced, children }: React.PropsWithChildren<{ pos: SharedValue<number>; i: number; width: number; reduced: boolean }>) {
  const style = useAnimatedStyle(() => {
    const d = Math.min(1, Math.abs(pos.value - i));
    return { opacity: 1 - d * 0.55, transform: [{ scale: reduced ? 1 : 1 - d * 0.05 }] };
  });
  return <Animated.View style={[{ width }, style]}>{children}</Animated.View>;
}

function ClueDrop({ clues, tokens, unlocked, onHint }: {
  clues: Clue[]; tokens: number; unlocked: Set<string>; onHint: (id: string) => void;
}) {
  const { t, language } = useLanguage();
  const reduced = useReducedMotion();
  const [selected, setSelected] = useState<string>();
  const [reading, setReading] = useState(false);
  const latest = clues[clues.length - 1];
  const rail = useRef<ScrollViewInstance>(null);
  const pager = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  const [railWidth, setRailWidth] = useState(0);
  const count = clues.length;
  // The pager is as wide as the screen (the section has 20 pt padding each side). Cards are centred
  // with an equal sliver of the previous and next card showing on both sides.
  const screenWidth = width;
  const cardWidth = Math.max(0, screenWidth - CARD_SIDE * 2);
  const step = cardWidth + CARD_GAP;
  const index = selected ? clues.findIndex(c => c.id === selected) : -1;
  const current = index >= 0 ? index : count - 1;
  const clue = clues[current];
  const pos = useSharedValue(count - 1);
  const selectedIndexRef = useRef(count - 1);
  const jumpTargetRef = useRef<number | null>(null);
  useEffect(() => { selectedIndexRef.current = current; }, [current]);
  const pitch = CHIP + CHIP_JOIN;
  const railContent = count * CHIP + (count - 1) * CHIP_JOIN;
  const railPad = Math.max(0, (railWidth - railContent) / 2);
  useEffect(() => {
    setSelected(undefined);
    pager.current?.scrollToEnd({ animated: !reduced });
  }, [latest?.id, reduced]);
  // Keep the active number in view when there are more clues than fit.
  useEffect(() => {
    if (railWidth <= 0 || railContent <= railWidth) return;
    const centre = current * pitch + CHIP / 2;
    rail.current?.scrollTo({ x: Math.max(0, Math.min(railContent - railWidth, centre - railWidth / 2)), animated: !reduced });
  }, [current, railWidth, railContent, pitch, reduced]);
  const show = (i: number) => {
    const target = Math.max(0, Math.min(count - 1, i));
    const next = clues[target];
    if (!next) return;
    selectedIndexRef.current = target;
    jumpTargetRef.current = target;
    setSelected(next.id);
    pager.current?.scrollTo({ x: target * step, animated: !reduced });
  };
  const labelFor = (item: Clue, i: number) => {
    const stamp = new Date(item.timestamp);
    const time = Number.isFinite(stamp.getTime()) ? stamp.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
    return `${t('clueLabel', { n: i + 1 })}${time ? ` · ${time}` : ''}`;
  };
  const label = labelFor(clue, current);
  // The gold marker rides under the numbers and glides with the card as you drag.
  const markerX = railPad + current * pitch + (CHIP - 36) / 2;
  const marker = useAnimatedStyle(() => ({
    transform: [{ translateX: reduced ? markerX : withTiming(markerX, { duration: 220 }) }],
  }));
  return <View style={s.section}>
    {/* One unified card per clue (media on top, text below), snapping to the centre. */}
    <ScrollView ref={pager} horizontal showsHorizontalScrollIndicator={false} style={s.pager}
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      contentContainerStyle={s.pagerContent} snapToInterval={step} snapToAlignment="start" decelerationRate="fast"
      disableIntervalMomentum scrollEventThrottle={16}
      onScrollBeginDrag={() => { jumpTargetRef.current = null; }}
      onScroll={e => {
        if (step <= 0) return;
        const raw = e.nativeEvent.contentOffset.x / step;
        pos.value = raw;
        // Update the picker as soon as the nearest card changes (mid-swipe), not when momentum ends.
        const nearest = Math.max(0, Math.min(count - 1, Math.round(raw)));
        if (jumpTargetRef.current !== null) {
          if (nearest === jumpTargetRef.current) jumpTargetRef.current = null;
          return;
        }
        if (nearest !== selectedIndexRef.current) {
          selectedIndexRef.current = nearest;
          const next = clues[nearest];
          if (next) { setSelected(next.id); void Haptics.selectionAsync().catch(() => {}); }
        }
      }}
      onContentSizeChange={() => { if (!selected) pager.current?.scrollToEnd({ animated: false }); }}
      onMomentumScrollEnd={e => {
        jumpTargetRef.current = null;
        const i = Math.max(0, Math.min(count - 1, Math.round(e.nativeEvent.contentOffset.x / step)));
        selectedIndexRef.current = i;
        const next = clues[i];
        if (next && next.id !== clue.id) setSelected(next.id);
      }}>
      {width > 0 && clues.map((item, i) => {
        const hasMedia = !!(item.imageUrl || item.videoUrl || item.audioUrl);
        // Only the cards next to the visible one load their media, so videos never pile up.
        const near = Math.abs(i - current) <= 1;
        return <Animated.View key={item.id} entering={reduced ? undefined : FadeIn.duration(650)}
          accessibilityLiveRegion={i === count - 1 ? 'polite' : 'none'}>
          <ClueFrame pos={pos} i={i} width={cardWidth} reduced={reduced}>
            <View style={s.clueCard}>
              {hasMedia && <View style={s.clueMediaBox}>
                {near && <ClueMedia fill imageUrl={item.imageUrl} videoUrl={item.videoUrl} audioUrl={item.audioUrl} />}
              </View>}
              <NightPress style={s.clueTextBox} onPress={() => { show(i); setReading(true); }} accessibilityHint={t('readMore')}>
                <View style={s.clueTextTop}>
                  <Text style={s.kicker} numberOfLines={1}>{labelFor(item, i)}</Text>
                  {!!item.text && <Text style={s.clueCardText} numberOfLines={hasMedia ? 2 : 6}>{item.text}</Text>}
                </View>
                <View style={s.readMoreRow}><Text style={s.readMore}>{t('readMore')}</Text><ChevronRight size={16} color={amber} /></View>
              </NightPress>
            </View>
          </ClueFrame>
        </Animated.View>;
      })}
    </ScrollView>
    <View
      style={clue.hint ? [s.hintWrap, { width: cardWidth }] : undefined}>
      {!!clue.hint && (unlocked.has(clue.id) ? <View style={s.revealed}>
        <View style={s.inline}><Lightbulb color={amber} size={16} /><Text style={s.kicker}>{t('hint')}</Text></View>
        <Text style={s.subtitle}>{clue.hint}</Text>
      </View> : <NightPress style={[s.outline, s.hint, tokens <= 0 && s.disabled]} disabled={tokens <= 0} onPress={() => onHint(clue.id)}>
        <Lock color={amber} size={18} strokeWidth={1.6} />
        <Text style={s.rowText}>{sentence(t('hint'))} · {t('tokensLeft', { n: tokens })}</Text>
        <ChevronRight color={secondary} size={17} />
      </NightPress>)}
    </View>
    {/* Clue numbers: tap to jump. The gold marker under them shows where you are. */}
    <ScrollView ref={rail} horizontal showsHorizontalScrollIndicator={false} style={s.rail}
      onLayout={e => setRailWidth(e.nativeEvent.layout.width)}
      contentContainerStyle={{ width: Math.max(railWidth, railContent), height: CHIP + 6 }}>
      <View style={[s.railRow, { left: railPad }]}>
        {clues.map((item, i) => <View key={item.id} style={s.railItem}>
          {i !== 0 && <View style={s.join} />}
          <NightPress style={s.chipHit} accessibilityLabel={labelFor(item, i)} accessibilityState={{ selected: clue.id === item.id }} onPress={() => show(i)}>
            <View style={[s.chip, clue.id === item.id && s.activeChip]}><Text style={[s.chipText, clue.id === item.id && { color: ink, fontWeight: '600' }]}>{String(item.order ?? i + 1).padStart(2, '0')}</Text></View>
          </NightPress>
        </View>)}
      </View>
      <Animated.View pointerEvents="none" style={[s.marker, marker]}><SpeedLine width={36} /></Animated.View>
    </ScrollView>
    {reading && <Sheet onClose={() => setReading(false)}>
      <Text style={s.kicker}>{label}</Text>
      <View style={s.sheetMedia}><ClueMedia imageUrl={clue.imageUrl} videoUrl={clue.videoUrl} audioUrl={clue.audioUrl} /></View>
      {!!clue.text && <Text style={s.clueText}>{clue.text}</Text>}
      <Action title={t('gotIt')} onPress={() => setReading(false)} />
    </Sheet>}
  </View>;
}

export default function HuntScreen() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [viewport, setViewport] = useState(height - 50 - insets.bottom);
  const reduced = useReducedMotion();
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const isLoggedIn = !!user;
  const {
    currentEvent, isLoading: gameLoading, eventError, refetchEvent, isEventFetching, refetchPool,
    nextEvent, nextEventLoading, nextEventReady, refetchNextEvent,
  } = useGameStore();
  const {
    offering, isOfferingLoading, hasHuntAccess, purchasePackage, isPurchasing,
    purchaseError: rcPurchaseError, restorePurchases, isRestoring,
  } = usePayment();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([refetchEvent(), refetchNextEvent(), refetchPool()]);
    } catch {
      // Individual queries surface their own errors.
    } finally { setIsRefreshing(false); }
  }, [refetchEvent, refetchNextEvent, refetchPool]);
  const [hasTicket, setHasTicket] = useState(false);
  const [showPaywall, setShowPaywall] = useState(false);
  const queryClient = useQueryClient();
  const [liveClues, setLiveClues] = useState<Clue[]>([]);
  const [distanceMeterUsed, setDistanceMeterUsed] = useState(false);
  const [measuredDistance, setMeasuredDistance] = useState<number | null>(null);
  const [isCalculatingDistance, setIsCalculatingDistance] = useState(false);
  const [showPrizeModal, setShowPrizeModal] = useState(false);
  const [celebration, setCelebration] = useState<{ previous: number; current: number; added: number; playerCount: number } | null>(null);
  const [joinedLiveHunt, setJoinedLiveHunt] = useState(false);
  // A right swipe from the left edge of the live hunt goes back to Hunt Home, like iOS back.
  const edgeSwipe = usePanGesture({
    runOnJS: true,
    activeOffsetX: 24,
    failOffsetY: [-18, 18],
    onActivate: () => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      setJoinedLiveHunt(false);
    },
  });
  const [hintTokens, setHintTokens] = useState(3);
  const hintTokensRef = useRef(3);
  const [unlockedHints, setUnlockedHints] = useState<Set<string>>(new Set());
  const [showHintConfirm, setShowHintConfirm] = useState<string | null>(null);
  const [showMeterConfirm, setShowMeterConfirm] = useState(false);
  const [hintsHydrated, setHintsHydrated] = useState(false);
  const [distanceHydrated, setDistanceHydrated] = useState(false);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [huntMenuOpen, setHuntMenuOpen] = useState(false);
  const [showRecap, setShowRecap] = useState(false);
  const [recapShownKey, setRecapShownKey] = useState<string | null>(null);
  const [connectionsCount, setConnectionsCount] = useState(0);
  const [eventWinner, setEventWinner] = useState<{
    winnerUserId: string; winnerEmail: string | null; declaredAt: string;
  } | null>(null);
  const cluesScrollRef = useRef<ScrollViewInstance>(null);
  const zoneY = useRef(0);
  const cluesY = useRef(0);
  const prevEventStatusRef = useRef<string | null>(null);
  const countedConnectionsRef = useRef<Set<string>>(new Set());
  const hintStorageKey = currentEvent ? `hints:${currentEvent.id}` : null;
  const distanceStorageKey = currentEvent ? `distance:${currentEvent.id}` : null;

  useEffect(() => {
    let cancelled = false;
    if (!hintStorageKey) {
      setHintsHydrated(true);
      return;
    }
    setHintsHydrated(false);
    AsyncStorage.getItem(hintStorageKey)
      .then((raw) => {
        if (cancelled) return;
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as { tokens?: number; unlocked?: string[]; savedAt?: string };
            const savedAt = typeof parsed.savedAt === 'string' ? new Date(parsed.savedAt).getTime() : 0;
            const resetAt = currentEvent?.updatedAt ? new Date(currentEvent.updatedAt).getTime() : 0;
            if (savedAt > 0 && resetAt > 0 && savedAt < resetAt) {
              AsyncStorage.removeItem(hintStorageKey).catch(() => {});
            } else {
              if (typeof parsed.tokens === 'number') setHintTokens(Math.min(3, parsed.tokens));
              if (Array.isArray(parsed.unlocked)) setUnlockedHints(new Set(parsed.unlocked));
            }
          } catch {}
        }
        setHintsHydrated(true);
      })
      .catch(() => setHintsHydrated(true));
    return () => { cancelled = true; };
  }, [hintStorageKey, currentEvent?.updatedAt]);

  useEffect(() => {
    if (!hintsHydrated || !hintStorageKey) return;
    const payload = JSON.stringify({ tokens: hintTokens, unlocked: Array.from(unlockedHints), savedAt: new Date().toISOString() });
    AsyncStorage.setItem(hintStorageKey, payload).catch(() => {});
  }, [hintTokens, unlockedHints, hintStorageKey, hintsHydrated]);

  useEffect(() => {
    let cancelled = false;
    if (!distanceStorageKey) {
      setDistanceMeterUsed(false);
      setMeasuredDistance(null);
      setDistanceHydrated(true);
      return;
    }
    setDistanceHydrated(false);
    AsyncStorage.getItem(distanceStorageKey)
      .then((raw) => {
        if (cancelled) return;
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as { used?: boolean; distance?: number | null; savedAt?: string };
            const savedAt = typeof parsed.savedAt === 'string' ? new Date(parsed.savedAt).getTime() : 0;
            const resetAt = currentEvent?.updatedAt ? new Date(currentEvent.updatedAt).getTime() : 0;
            if (savedAt > 0 && resetAt > 0 && savedAt < resetAt) {
              AsyncStorage.removeItem(distanceStorageKey).catch(() => {});
            } else {
              if (typeof parsed.used === 'boolean') setDistanceMeterUsed(parsed.used);
              if (parsed.distance === null || typeof parsed.distance === 'number') setMeasuredDistance(parsed.distance ?? null);
            }
          } catch {}
        }
        setDistanceHydrated(true);
      })
      .catch(() => setDistanceHydrated(true));
    return () => { cancelled = true; };
  }, [distanceStorageKey, currentEvent?.updatedAt]);

  useEffect(() => {
    if (!distanceHydrated || !distanceStorageKey) return;
    const payload = JSON.stringify({ used: distanceMeterUsed, distance: measuredDistance, savedAt: new Date().toISOString() });
    AsyncStorage.setItem(distanceStorageKey, payload).catch(() => {});
  }, [distanceMeterUsed, measuredDistance, distanceStorageKey, distanceHydrated]);

  // A reset clears the per-hunt stats and clues.
  useEffect(() => {
    const currentStatus = currentEvent?.status ?? null;
    const prevStatus = prevEventStatusRef.current;
    const eventId = currentEvent?.id;
    const isCompletedReset = prevStatus === 'completed' && currentStatus && currentStatus !== 'completed';
    const isLiveReset = prevStatus === 'live' && currentStatus === 'scheduled';
    if ((isCompletedReset || isLiveReset) && eventId) {
      setHintTokens(3);
      setUnlockedHints(new Set());
      setDistanceMeterUsed(false);
      setMeasuredDistance(null);
      setLiveClues([]);
      setConnectionsCount(0);
      setJoinedLiveHunt(false);
      setEventWinner(null);
      countedConnectionsRef.current = new Set();
      AsyncStorage.removeItem(`hints:${eventId}`).catch(() => {});
      AsyncStorage.removeItem(`distance:${eventId}`).catch(() => {});
      void queryClient.invalidateQueries({ queryKey: ['live-clues', eventId] });
      void queryClient.invalidateQueries({ queryKey: ['player-connections', user?.id, eventId] });
      void queryClient.invalidateQueries({ queryKey: ['event-winner', eventId] });
    }
    prevEventStatusRef.current = currentStatus;
  }, [currentEvent?.status, currentEvent?.id, queryClient, user?.id]);

  const connectionsQuery = useQuery({
    queryKey: ['player-connections', user?.id, currentEvent?.id],
    queryFn: async () => {
      if (!user || !currentEvent) return 0;
      const { count, error } = await supabase.from('player_connections')
        .select('*', { count: 'exact', head: true }).eq('event_id', currentEvent.id)
        .or(`generator_user_id.eq.${user.id},scanner_user_id.eq.${user.id}`);
      if (error) {
        console.error('[Connect] Error fetching connections:', error.message);
        return 0;
      }
      return count ?? 0;
    },
    enabled: !!user && !!currentEvent && hasTicket,
    staleTime: 10000,
    refetchInterval: 30000,
  });
  useEffect(() => { setConnectionsCount(connectionsQuery.data ?? 0); }, [connectionsQuery.data]);

  const winnerQuery = useQuery({
    queryKey: ['event-winner', currentEvent?.id],
    queryFn: async () => {
      if (!currentEvent) return null;
      const { data, error } = await supabase.from('event_winners')
        .select('winner_user_id, winner_email, declared_at').eq('event_id', currentEvent.id).maybeSingle();
      if (error) {
        console.error('[Winner] Error fetching:', error.message);
        return null;
      }
      if (!data) return null;
      return {
        winnerUserId: (data as any).winner_user_id,
        winnerEmail: (data as any).winner_email ?? null,
        declaredAt: (data as any).declared_at,
      };
    },
    enabled: !!currentEvent,
    staleTime: 10000,
    refetchInterval: 20000,
  });
  useEffect(() => {
    if (winnerQuery.data) setEventWinner(winnerQuery.data);
  }, [winnerQuery.data]);

  const refetchWinner = winnerQuery.refetch;
  useEffect(() => {
    if (!currentEvent) return;
    const sub = supabase.channel(`hunt-winner-${currentEvent.id}-${Date.now()}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'event_winners', filter: `event_id=eq.${currentEvent.id}`,
      }, payload => {
        const row = payload.new as any;
        setEventWinner({ winnerUserId: row.winner_user_id, winnerEmail: row.winner_email ?? null, declaredAt: row.declared_at });
      })
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'events', filter: `id=eq.${currentEvent.id}`,
      }, () => {
        void refetchWinner();
        void queryClient.invalidateQueries({ queryKey: ['current-event'] });
      }).subscribe();
    return () => { void sub.unsubscribe(); };
  }, [currentEvent, queryClient, refetchWinner]);

  useEffect(() => { hintTokensRef.current = hintTokens; }, [hintTokens]);
  const refetchConnections = connectionsQuery.refetch;
  const handleConnectionMade = useCallback(() => {
    if (hintTokensRef.current >= 3) {
      Alert.alert(t('hintTokensMaxTitle'), t('hintTokensMaxBody'));
      void refetchConnections();
      return;
    }
    setHintTokens(prev => Math.min(3, prev + 1));
    void refetchConnections();
  }, [refetchConnections, t]);

  const { zone: eventZone, currentRadius: currentZoneRadius, bountyLocation: liveBountyLocation, isBountyActive } = useEventZone(
    currentEvent?.id ?? null, !!hasTicket && !!user,
  );
  const bountyLocation = useMemo(() => {
    if (liveBountyLocation) return { latitude: liveBountyLocation.latitude, longitude: liveBountyLocation.longitude };
    if (eventZone) return { latitude: eventZone.centerLatitude, longitude: eventZone.centerLongitude };
    return null;
  }, [eventZone, liveBountyLocation]);

  const ticketQuery = useQuery({
    queryKey: ['ticket-status', user?.id, currentEvent?.id],
    queryFn: async () => {
      if (!user || !currentEvent) return { hasTicket: false };
      if (hasHuntAccess) return { hasTicket: true };
      const { data, error } = await supabase.from('tickets').select('id, status')
        .eq('user_id', user.id).eq('event_id', currentEvent.id).eq('status', 'active').maybeSingle();
      if (error) throw new Error(error.message || 'Failed to check ticket status');
      return { hasTicket: !!data };
    },
    enabled: !!user && !!currentEvent,
    refetchInterval: 30000,
    staleTime: 0,
  });
  const isLiveWithTicket = !!hasTicket && !!currentEvent && currentEvent.status === 'live' && !!user;
  const canReceiveClues = !!hasTicket && !!currentEvent && !!user;
  const radarEnabled = isLiveWithTicket && joinedLiveHunt;
  const { nearbyHunters, nearbyCount, isRefreshing: radarRefreshing } = useHunterRadar(
    currentEvent?.id ?? null, user?.id ?? null, radarEnabled,
  );
  const radarHeading = useCompassHeading(radarEnabled);

  useEffect(() => {
    if (!currentEvent || currentEvent.status !== 'completed' || !eventWinner) return;
    const recapKey = `recap:${currentEvent.id}`;
    if (recapShownKey === recapKey) return;
    AsyncStorage.getItem(recapKey)
      .then(shown => {
        if (!shown) {
          setShowRecap(true);
          AsyncStorage.setItem(recapKey, '1').catch(() => {});
        }
        setRecapShownKey(recapKey);
      }).catch(() => {});
  }, [currentEvent, eventWinner, recapShownKey]);

  const cluesQuery = useQuery({
    queryKey: ['live-clues', currentEvent?.id],
    queryFn: async () => {
      if (!currentEvent) return [];
      const { data, error } = await supabase.from('clues').select('*')
        .eq('event_id', currentEvent.id).order('order_number', { ascending: true });
      if (error) throw error;
      const mapped: Clue[] = (data || []).map((c: any) => {
        const mediaType = c.media_type || null;
        const mediaUrl = c.media_url ? buildPublicMediaUrl(c.media_url as string) : undefined;
        return {
          id: c.id, text: c.clue_text || c.text || '', hint: c.hint,
          timestamp: c.release_time || c.created_at, order: c.order_number,
          imageUrl: mediaType === 'image' ? mediaUrl : undefined,
          videoUrl: mediaType === 'video' ? mediaUrl : undefined,
          audioUrl: mediaType === 'audio' ? mediaUrl : undefined,
        };
      });
      return mapped;
    },
    enabled: canReceiveClues,
    refetchInterval: 5000,
    staleTime: 2000,
  });
  useEffect(() => {
    if (cluesQuery.data && cluesQuery.data.length > 0) setLiveClues(cluesQuery.data);
  }, [cluesQuery.data]);
  useEffect(() => {
    if (!currentEvent || !user || !hasTicket) return;
    const refresh = () => { void queryClient.invalidateQueries({ queryKey: ['live-clues', currentEvent.id] }); };
    const filter = { schema: 'public', table: 'clues', filter: `event_id=eq.${currentEvent.id}` };
    const subscription = supabase.channel(`clues-${currentEvent.id}-${Date.now()}`)
      .on('postgres_changes', { ...filter, event: 'INSERT' }, refresh)
      .on('postgres_changes', { ...filter, event: 'UPDATE' }, refresh).subscribe();
    return () => { void subscription.unsubscribe(); };
  }, [currentEvent, user, queryClient, hasTicket]);

  // Generator receives a bonus via realtime. ConnectModal handles the scanner.
  useEffect(() => {
    if (!currentEvent || !user || !hasTicket) return;
    const sub = supabase.channel(`player-connections-rt-${currentEvent.id}-${Date.now()}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'player_connections', filter: `event_id=eq.${currentEvent.id}`,
      }, payload => {
        const row = payload.new as any;
        if (row.generator_user_id === user.id) {
          const connId = row.id as string;
          if (countedConnectionsRef.current.has(connId)) return;
          countedConnectionsRef.current.add(connId);
          if (hintTokensRef.current >= 3) {
            Alert.alert(t('hintTokensMaxTitle'), t('hintTokensMaxBody'));
            void refetchConnections();
            return;
          }
          setHintTokens(prev => Math.min(3, prev + 1));
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          void refetchConnections();
        }
      }).subscribe();
    return () => { void sub.unsubscribe(); };
  }, [currentEvent, user, hasTicket, refetchConnections, t]);

  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const R = 6371e3;
    const p1 = lat1 * Math.PI / 180;
    const p2 = lat2 * Math.PI / 180;
    const dp = (lat2 - lat1) * Math.PI / 180;
    const dl = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };
  const confirmUnlockHint = useCallback(() => {
    if (!showHintConfirm || hintTokens <= 0) return;
    setHintTokens(prev => prev - 1);
    setUnlockedHints(prev => new Set(prev).add(showHintConfirm));
    setShowHintConfirm(null);
  }, [showHintConfirm, hintTokens]);

  const addHuntToCalendar = useCallback(async (opts: { title: string; location: string; startDate: Date }) => {
    try {
      const endDate = new Date(opts.startDate.getTime() + 4 * 60 * 60 * 1000);
      if (Platform.OS === 'web') {
        const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
        const googleUrl = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(opts.title)}&dates=${fmt(opts.startDate)}/${fmt(endDate)}&details=${encodeURIComponent('BOUNTY – Urban Bounty Hunt. Find the target and win!')}&location=${encodeURIComponent(opts.location)}`;
        await Linking.openURL(googleUrl);
        return;
      }
      const { status } = await Calendar.requestCalendarPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Required', 'Calendar access is needed to add the event.');
        return;
      }
      const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
      const defaultCalendar = Platform.OS === 'ios'
        ? calendars.find(c => c.allowsModifications && c.type === Calendar.CalendarType.LOCAL) || calendars.find(c => c.allowsModifications)
        : calendars.find(c => c.isPrimary) || calendars.find(c => c.allowsModifications);
      if (!defaultCalendar) {
        Alert.alert('No Calendar Found', 'Could not find a writable calendar on your device.');
        return;
      }
      await Calendar.createEventAsync(defaultCalendar.id, {
        title: opts.title, startDate: opts.startDate, endDate, location: opts.location,
        notes: 'BOUNTY – Urban Bounty Hunt. Find the target and win the prize!',
      });
      Alert.alert('Added to Calendar!', 'The hunt event has been added to your calendar.');
    } catch (error) {
      if (__DEV__) console.error('Error adding to calendar:', error);
      Alert.alert('Error', 'Failed to add the event to your calendar.');
    }
  }, []);
  const performAddToCalendar = useCallback(async () => {
    const startISO = currentEvent?.startTime;
    const startDate = startISO ? new Date(startISO) : null;
    if (!startDate || isNaN(startDate.getTime())) {
      Alert.alert(t('errNoEventScheduled'), t('errNoEventScheduledMsg'));
      return;
    }
    await addHuntToCalendar({ title: `BOUNTY - ${currentEvent?.title || 'Urban Bounty Hunt'}`, location: currentEvent?.city || '', startDate });
  }, [addHuntToCalendar, currentEvent, t]);
  const handleNextHuntCalendar = useCallback(async () => {
    if (!nextEvent?.startISO || isNaN(Date.parse(nextEvent.startISO))) {
      Alert.alert(t('errNoEventScheduled'), t('errNoEventScheduledMsg'));
      return;
    }
    await addHuntToCalendar({ title: `BOUNTY - ${nextEvent.title}`, location: nextEvent.city, startDate: new Date(nextEvent.startISO) });
  }, [addHuntToCalendar, nextEvent, t]);
  const [calendarPrompt, setCalendarPrompt] = useState(false);
  const handleDateTimePress = () => {
    if (!currentEvent?.startTime) {
      Alert.alert(t('errNoEventScheduled'), t('errNoEventScheduledMsg'));
      return;
    }
    setCalendarPrompt(true);
  };

  const handleDistanceMeter = async () => {
    if (distanceMeterUsed) {
      Alert.alert(t('meterAlreadyUsedTitle'), t('meterAlreadyUsedMsg'));
      return;
    }
    if (!bountyLocation) {
      Alert.alert(t('meterNoTargetTitle'), t('meterNoTargetMsg'));
      return;
    }
    setIsCalculatingDistance(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(t('locationNeededTitle'), t('locationRequiredMsg'));
        return;
      }
      const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const distance = calculateDistance(location.coords.latitude, location.coords.longitude, bountyLocation.latitude, bountyLocation.longitude);
      setMeasuredDistance(Math.round(distance));
      setDistanceMeterUsed(true);
      Alert.alert('Distance Measured', isBountyActive
        ? `You are ${Math.round(distance)}m from the Bounty. They're moving — this was their position just now.`
        : `You are ${Math.round(distance)} meters away from the Bounty!`, [{ text: t('ok') }]);
    } catch (error) {
      if (__DEV__) console.error('Error getting location:', error);
      Alert.alert("Couldn't Get Location", 'Make sure location services are turned on in your device settings.');
    } finally { setIsCalculatingDistance(false); }
  };

  useEffect(() => {
    if (!user) {
      setHasTicket(false);
      return;
    }
    if (hasHuntAccess) {
      setHasTicket(true);
      return;
    }
    if (ticketQuery.data) setHasTicket(ticketQuery.data.hasTicket);
  }, [ticketQuery.data, user, hasHuntAccess]);

  const canPurchaseTicket = isLoggedIn && !hasTicket && !ticketQuery.isLoading && !isPurchasing;
  const isLoading = gameLoading || (ticketQuery.isLoading && !ticketQuery.isFetched) || isPurchasing;
  const isHuntActive = currentEvent?.status === 'live';
  const ticketAmount = Number(currentEvent?.ticketPrice ?? TICKET.price);
  const isEventFree = currentEvent ? ticketAmount === 0 : TICKET.isFree;
  const eventPriceFallback = `${TICKET.currency} ${ticketAmount.toFixed(2)}`;
  const price = offering?.availablePackages?.[0]?.product?.priceString ?? eventPriceFallback;
  const shouldShowHunt = hasTicket && isHuntActive && joinedLiveHunt;

  const handleClaimFreeTicket = async () => {
    if (!user || !currentEvent) return;
    const verificationCode = Math.random().toString(36).substring(2, 10).toUpperCase();
    const { error } = await supabase.from('tickets').insert({
      user_id: user.id, event_id: currentEvent.id, status: 'active', verification_code: verificationCode,
    });
    if (error) {
      console.error('[FreeTicket] Error inserting ticket:', error.message);
      Alert.alert('Error', 'Failed to claim ticket. Please try again.');
      return;
    }
    await ticketQuery.refetch();
    setCelebration({ previous: currentEvent.prize, current: currentEvent.prize + currentEvent.prizePerTicket,
      added: currentEvent.prizePerTicket, playerCount: currentEvent.playerCount + 1 });
  };
  const handlePurchaseTicket = () => {
    if (!isLoggedIn) {
      router.push('/signup');
      return;
    }
    if (isEventFree) {
      void handleClaimFreeTicket();
      return;
    }
    setShowPaywall(true);
  };
  const handleConfirmPurchase = async () => {
    const previousPrize = currentEvent?.prize ?? 0;
    const perTicket = currentEvent?.prizePerTicket ?? 0;
    const prevPlayerCount = currentEvent?.playerCount ?? 0;
    if (!offering || offering.availablePackages.length === 0) {
      Alert.alert('Error', 'No ticket packages available. Please try again later.');
      return;
    }
    const pkg = offering.availablePackages[0];
    try {
      await purchasePackage(pkg);
      setShowPaywall(false);
      if (user && currentEvent) {
        const verificationCode = Math.random().toString(36).substring(2, 10).toUpperCase();
        const { error: ticketInsertError } = await supabase.from('tickets').insert({
          user_id: user.id, event_id: currentEvent.id, status: 'active', verification_code: verificationCode,
        });
        if (ticketInsertError) {
          console.error('[Purchase] Ticket insert failed after successful purchase:', ticketInsertError.message);
          Alert.alert('Purchase Saved — Ticket Not Activated',
            'Your purchase went through, but we could not activate your ticket automatically. Contact support@bounty.app with your receipt and we will fix it right away.',
            [{ text: t('ok') }]);
          await ticketQuery.refetch();
          return;
        }
      }
      await ticketQuery.refetch();
      setCelebration({ previous: previousPrize, current: previousPrize + perTicket, added: perTicket, playerCount: prevPlayerCount + 1 });
    } catch (error: any) {
      const msg = error?.message || 'Purchase failed';
      if (msg.includes('cancelled') || msg.includes('canceled')) return;
      Alert.alert('Purchase Failed', msg);
    }
  };
  const handleRestore = async () => {
    try {
      await restorePurchases();
      await ticketQuery.refetch();
      if (hasHuntAccess) {
        setShowPaywall(false);
        Alert.alert(t('purchasesRestored'), t('purchasesRestoredMsg'));
      } else {
        Alert.alert(t('noPurchasesFound'), t('noPurchasesMsg'));
      }
    } catch (error: any) {
      Alert.alert(t('errRestoreFailed'), error?.message || t('errNetworkGeneric'));
    }
  };

  const latestId = liveClues[liveClues.length - 1]?.id;
  const [notice, setNotice] = useState(false);
  const lastClue = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!latestId || !shouldShowHunt) {
      lastClue.current = latestId;
      setNotice(false);
      return;
    }
    if (latestId === lastClue.current) return;
    lastClue.current = latestId;
    setNotice(true);
    const timer = setTimeout(() => setNotice(false), 3000);
    return () => clearTimeout(timer);
  }, [latestId, shouldShowHunt]);

  // Zone alert: the admin app bumps zone_version when it confirms a change. Each version is handled once
  // (remembered per event), and only a smaller zone shows the banner; a larger one just redraws the map.
  const [zoneAlert, setZoneAlert] = useState<{ from: number; to: number; version: number } | null>(null);
  const zoneVersion = eventZone?.zoneVersion ?? null;
  const zoneEventId = currentEvent?.id;
  useEffect(() => {
    if (!shouldShowHunt || !zoneEventId || zoneVersion === null || currentZoneRadius === null) return;
    let cancelled = false;
    const key = `zone-seen:${zoneEventId}`;
    AsyncStorage.getItem(key).then(raw => {
      if (cancelled) return;
      let seen: { version: number; radius: number } | null = null;
      try { seen = raw ? JSON.parse(raw) : null; } catch {}
      if (seen && seen.version === zoneVersion && seen.radius === currentZoneRadius) return;
      AsyncStorage.setItem(key, JSON.stringify({ version: zoneVersion, radius: currentZoneRadius })).catch(() => {});
      if (seen && zoneVersion > seen.version && currentZoneRadius < seen.radius) {
        setZoneAlert({ from: seen.radius, to: currentZoneRadius, version: zoneVersion });
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [shouldShowHunt, zoneEventId, zoneVersion, currentZoneRadius]);
  useEffect(() => {
    if (!zoneAlert) return;
    const timer = setTimeout(() => setZoneAlert(null), 6000);
    return () => clearTimeout(timer);
  }, [zoneAlert]);
  useEffect(() => { if (!shouldShowHunt) setZoneAlert(null); }, [shouldShowHunt]);
  const [heroHeight, setHeroHeight] = useState(0);

  const refresh = <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} tintColor={amber} colors={[amber]} />;
  const recap = <RecapScreen visible={showRecap} onClose={() => setShowRecap(false)}
    winnerEmail={eventWinner?.winnerEmail ?? null} isWinner={eventWinner?.winnerUserId === user?.id}
    closestDistance={measuredDistance} cluesSolved={liveClues.length} connectionsMade={connectionsCount}
    hintTokensLeft={hintTokens} cityName={currentEvent?.city ?? ''} />;

  if (shouldShowHunt) {
    const close = () => setJoinedLiveHunt(false);
    const toZone = () => cluesScrollRef.current?.scrollTo({ y: zoneY.current, animated: !reduced });
    return <View style={s.container}>
      <ScrollView ref={cluesScrollRef} refreshControl={refresh} showsVerticalScrollIndicator={false}
        contentContainerStyle={[s.liveBody, { paddingTop: insets.top + 12 }]}>
        <View style={[s.section, s.header]}>
          <View style={[s.inline, s.flex]}>
            <Signal alarm /><Text style={s.kicker} numberOfLines={1}>{t('liveNowPill')}</Text>
            {!!currentEvent?.title && <><View style={s.divider} /><Text style={s.liveCity} numberOfLines={1} accessibilityRole="header">{currentEvent.title}</Text></>}
          </View>
          <NightPress style={s.close} accessibilityLabel={t('backToHunt')} onPress={close}><X color={secondary} size={25} strokeWidth={1.5} /></NightPress>
        </View>
        <View style={s.headerRule} />
        {eventWinner && <View style={s.winner}>
          <Text style={s.kicker}>{t('weHaveWinner')}</Text>
          <Text style={s.subtitle}>{eventWinner.winnerUserId === user?.id ? t('youWon') : t('foundTheBounty', { name: eventWinner.winnerEmail || t('aHunter') })}</Text>
        </View>}
        <View>
          <View style={[s.toolsCard, huntMenuOpen && s.toolsCardOpen]}>
            <NightPress style={s.toolsHead} onPress={() => setHuntMenuOpen(prev => !prev)} accessibilityRole="button" accessibilityState={{ expanded: huntMenuOpen }}
              accessibilityLabel={`${t('huntTools')}, ${t('hintTokens')} ${hintTokens}/3`}>
              <Crosshair size={18} color={amber} />
              <Text style={s.rowText}>{t('huntTools')}</Text>
              <View style={s.tokenPill}><Lightbulb size={13} color={amber} /><Text style={s.tokenText}>{hintTokens}/3</Text></View>
              <View style={s.chevron}>{huntMenuOpen ? <ChevronUp size={16} color={white} /> : <ChevronDown size={16} color={white} />}</View>
            </NightPress>
            {huntMenuOpen && <Animated.View style={s.toolsList} entering={reduced ? undefined : FadeIn.duration(220)}>
              <NightPress style={s.row} onPress={() => setShowMeterConfirm(true)} disabled={distanceMeterUsed || isCalculatingDistance}>
                <Navigation size={18} color={distanceMeterUsed ? muted : amber} />
                <Text style={s.rowText}>{isCalculatingDistance ? t('calculating') : distanceMeterUsed ? t('distanceMeterUsed') : t('useDistanceMeter')}</Text>
                {!distanceMeterUsed && <Text style={s.detail}>1×</Text>}
              </NightPress>
              {measuredDistance !== null && <View style={s.row}><Target size={16} color={amber} />
                <Text style={s.rowText}>{t('metersAway', { n: measuredDistance })}</Text>
                {isBountyActive && <><Signal live /><Text style={s.detail}>{t('live')}</Text></>}
              </View>}
              <NightPress style={[s.row, { borderBottomWidth: 0 }]} onPress={() => setShowConnectModal(true)}><Users size={18} color={amber} />
                <Text style={s.rowText}>{t('connectWithHunters')}</Text>{connectionsCount > 0 && <Text style={s.detail}>{connectionsCount}</Text>}
                <ChevronRight size={16} color={muted} />
              </NightPress>
            </Animated.View>}
          </View>
        </View>
        <View style={s.section} onLayout={e => { zoneY.current = Math.max(0, e.nativeEvent.layout.y - insets.top - 12); }}>
          {eventZone && currentZoneRadius !== null && <View style={s.map}>
            <Text style={s.kicker}>{t('huntZoneLabel')} · {meters(currentZoneRadius)}</Text>
            <EventZoneMap centerLatitude={eventZone.centerLatitude} centerLongitude={eventZone.centerLongitude}
              radiusMeters={currentZoneRadius} zoneName={eventZone.zoneName ?? undefined} hideDivider />
          </View>}
        </View>
        {eventZone && currentZoneRadius !== null && <View style={s.zoneRule} />}
        <View onLayout={e => { cluesY.current = Math.max(0, e.nativeEvent.layout.y - insets.top - 12); }}>
          {liveClues.length ? <ClueDrop clues={liveClues} tokens={hintTokens} unlocked={unlockedHints} onHint={setShowHintConfirm} /> :
            <View style={[s.section, s.waiting]}>
              <View style={s.inline}><Clock size={18} color={amber} /><Text style={s.rowText}>{t('waitingTitle')}</Text></View>
              <Text style={s.body}>{t('waitingText')}</Text>
            </View>}
        </View>
        {isLiveWithTicket && <HunterRadar nearbyCount={nearbyCount} nearbyHunters={nearbyHunters} heading={radarHeading} isRefreshing={radarRefreshing} />}
      </ScrollView>
      {zoneAlert && <Animated.View key={zoneAlert.version} style={[s.zoneBanner, { top: insets.top + 6 }]}
        entering={reduced ? undefined : FadeInDown.duration(320)} exiting={reduced ? undefined : FadeOut.duration(220)}
        accessibilityLiveRegion="assertive">
        <NightPress style={s.zoneBannerBody} onPress={() => setZoneAlert(null)} accessibilityLabel={`${t('zoneShrinking')}, ${meters(zoneAlert.from)} → ${meters(zoneAlert.to)}`}>
          <Signal />
          <View style={s.flex}>
            <Text style={s.zoneBannerTitle} numberOfLines={1}>{t('zoneShrinking')}</Text>
            <Text style={s.detail} numberOfLines={1}>{meters(zoneAlert.from)} → {meters(zoneAlert.to)}</Text>
          </View>
          <NightPress style={s.viewZone} onPress={() => { setZoneAlert(null); toZone(); }}>
            <Text style={s.readMore}>{t('viewZone')}</Text>
          </NightPress>
        </NightPress>
      </Animated.View>}
      {notice && !zoneAlert && <Animated.View key={latestId} style={[s.notice, { top: insets.top + 8 }]} entering={reduced ? undefined : FadeInDown.duration(350)}>
        <NightPress style={s.noticeButton} onPress={() => { setNotice(false); cluesScrollRef.current?.scrollTo({ y: cluesY.current, animated: !reduced }); }}>
          <Signal once /><Text style={s.detail}>{t('newClueReceived')}</Text>
        </NightPress>
      </Animated.View>}
      {recap}
      <ConnectModal visible={showConnectModal} onClose={() => setShowConnectModal(false)} eventId={currentEvent?.id ?? ''} onConnectionMade={handleConnectionMade} />
      {showMeterConfirm && <Sheet onClose={() => setShowMeterConfirm(false)}>
        <Text style={s.kicker}>{t('useDistanceMeter')} · 1×</Text>
        <Text style={s.sheetTitle}>{t('meterConfirmTitle')}</Text><Text style={s.body}>{t('meterConfirmDesc')}</Text>
        <Action title={t('useDistanceMeter')} onPress={() => { setShowMeterConfirm(false); void handleDistanceMeter(); }} />
        <NightPress style={s.toggle} onPress={() => setShowMeterConfirm(false)}><Text style={s.detail}>{t('goBack')}</Text></NightPress>
      </Sheet>}
      {showHintConfirm !== null && <Sheet onClose={() => setShowHintConfirm(null)}>
        <Text style={s.kicker}>{t('tokensLeft', { n: hintTokens })}</Text>
        <Text style={s.sheetTitle}>{t('hintModalTitle')}</Text><Text style={s.body}>{t('hintModalDesc')}</Text>
        <Action title={t('reveal')} onPress={confirmUnlockHint} />
        <NightPress style={s.toggle} onPress={() => setShowHintConfirm(null)}><Text style={s.detail}>{t('cancel')}</Text></NightPress>
      </Sheet>}
      <GestureDetector gesture={edgeSwipe}><View style={s.edge} accessible={false} /></GestureDetector>
    </View>;
  }

  const date = currentEvent ? eventDate(currentEvent, language) : '';
  const completed = currentEvent?.status === 'completed';
  return <View style={s.container} onLayout={e => setViewport(e.nativeEvent.layout.height)}>
    {/* The photo stays put; the hero text and the ink panel below scroll over it. */}
    <View pointerEvents="none" style={[s.stickyPhoto, { height: heroHeight || viewport }]}>
      <Skyline event={currentEvent} />
    </View>
    <ScrollView refreshControl={refresh} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never">
      <View onLayout={e => setHeroHeight(e.nativeEvent.layout.height)}
        style={[s.hero, { minHeight: viewport, paddingTop: Math.max(insets.top + 130, viewport * 0.5) }]}>
        <LinearGradient pointerEvents="none" colors={['#02020400', '#020204E8', ink]} style={s.shade} />
        {currentEvent ? <Animated.View key={currentEvent.id} entering={reduced ? undefined : FadeInDown.duration(500)} style={s.summary}>
          <View style={s.inline}>
            {isHuntActive && <Signal alarm />}
            <Text style={s.kicker}>{isHuntActive ? t('liveNowPill') : completed ? t('completedPill') : t('nextHuntPill')}</Text>
            {!!countryName(currentEvent.country) && <Text style={s.detail}>{countryLabel(currentEvent.country)}</Text>}
          </View>
          <Text style={s.city} accessibilityRole="header">{currentEvent.title}</Text>
          <View style={s.underline}><SpeedLine width={82} color={currentEvent.accentColor || amber} /></View>
          {!isHuntActive && !!date && <NightPress testID="event-datetime-add-calendar" onPress={handleDateTimePress} accessibilityHint={t('addToCalendar')} style={s.dateHit}>
            <Text style={s.date}>{date}</Text>
            {!completed && <Countdown start={currentEvent.startTime} />}
          </NightPress>}
          <NightPress style={[s.pool, isHuntActive && { marginTop: 18 }]} onPress={() => setShowPrizeModal(true)} accessibilityHint={t('prizeDetailsTitle')}>
            <PoolSummary event={currentEvent} />
          </NightPress>
          {!!rcPurchaseError && <Text style={s.body}>{rcPurchaseError}</Text>}
          {!isLoggedIn ? <Action title={t('signupToClaim')} onPress={handlePurchaseTicket} /> : !hasTicket ?
            <Action title={isLoading ? sentence(t('processing')) : isEventFree ? sentence(t('claimTicket')) : t('buyTicketWithPrice', { price }).replace(t('buyTicket'), sentence(t('buyTicket')))}
              onPress={handlePurchaseTicket} disabled={!canPurchaseTicket || isLoading} /> : isHuntActive ?
            <Action title={sentence(t('joinLiveHunt'))} onPress={() => setJoinedLiveHunt(true)} /> :
            <NightPress style={[s.outline, s.inline]} disabled={completed} onPress={handleDateTimePress} accessibilityHint={t('addToCalendar')}>
              <Check size={18} color={amber} /><Text style={s.actionText}>{sentence(t('ticketClaimedTitle'))}</Text>
              {!completed && <CalendarDays size={18} color={amber} />}
            </NightPress>}
        </Animated.View> : <View style={s.summary}>
          {gameLoading ? <View style={s.inline}><Signal /><Text style={s.detail}>{t('loadingEventDetails')}</Text></View> : eventError ? <>
            <Text style={s.subtitle}>{t('unableToLoadEvent')}</Text>
            <Text style={s.body}>{['Load failed', 'Network request failed', 'Failed to fetch'].includes(eventError) ? t('errNoServer') : t('errGenericEvent', { error: eventError })}</Text>
            <Action title={isEventFetching ? t('retrying') : t('tryAgain')} onPress={() => void refetchEvent()} disabled={isEventFetching} />
          </> : <Text style={s.subtitle}>{t('noUpcomingHunts')}</Text>}
        </View>}
      </View>
      <View style={s.below}><View style={s.belowInner}>
        {nextEvent && completed && nextEvent.id !== currentEvent?.id && <View style={s.paragraph}>
          <Text style={s.kicker}>{t('nextHuntPill')}</Text>
          <Text style={s.sheetTitle}>{nextEvent.city}</Text>
          <View style={s.underline}><SpeedLine color={nextEvent.accentColor || amber} /></View>
          {!!countryName(nextEvent.country) && <Text style={s.detail}>{countryLabel(nextEvent.country)}</Text>}
          {!!nextEvent.dateLabel && <Text style={s.body}>{nextEvent.dateLabel}{nextEvent.timeLabel ? ` · ${nextEvent.timeLabel}` : ''}</Text>}
          {!!nextEvent.startISO && <Action title={t('addToCalendar')} onPress={handleNextHuntCalendar} />}
        </View>}
        {nextEventReady && !nextEvent && !nextEventLoading && completed && <Text style={s.body}>{t('noUpcomingHunts')}</Text>}
        <Text style={s.kicker}>{t('theHunt')}</Text>
        <Text style={s.subtitle}>{t('fourSteps')}</Text>
        {[[t('step1Title'), t('step1Text')], [t('step2Title'), isEventFree ? t('step2TextFree') : t('step2TextPaid', { price: ticketAmount.toFixed(2) })],
          [t('step3Title'), t('step3Text')], [t('step4Title'), t('step4Text')]].map(([title, text], index) =>
          <View key={title} style={s.step}><Text style={s.number}>0{index + 1}</Text><View style={s.flex}><Text style={s.stepTitle}>{title}</Text><Text style={s.body}>{text}</Text></View></View>)}
        {isLoggedIn && <HuntHistory userId={user?.id ?? null} />}
      </View></View>
    </ScrollView>
    {showPrizeModal && currentEvent && <PrizeSheet event={currentEvent} price={isEventFree ? sentence(t('free')) : price} onClose={() => setShowPrizeModal(false)} />}
    {calendarPrompt && <Sheet onClose={() => setCalendarPrompt(false)}>
      <Text style={s.kicker}>{date}</Text><Text style={s.sheetTitle}>{t('addCalendarTitle')}</Text><Text style={s.body}>{t('addCalendarMsg')}</Text>
      <Action title={t('add')} onPress={() => { setCalendarPrompt(false); void performAddToCalendar(); }} />
      <NightPress style={s.toggle} onPress={() => setCalendarPrompt(false)}><Text style={s.detail}>{t('cancel')}</Text></NightPress>
    </Sheet>}
    {showPaywall && <Sheet onClose={() => setShowPaywall(false)}>
      <View style={s.header}><Text style={s.kicker}>{t('getYourTicket')}</Text><NightPress style={s.close} accessibilityLabel={t('cancel')} onPress={() => setShowPaywall(false)}><X size={23} color={secondary} /></NightPress></View>
      <Text style={s.sheetTitle}>{price}</Text><Text style={s.subtitle}>{t('oneTimePurchase')}</Text>
      {currentEvent && <Text style={s.body}>{t('paywallPoolRow', { pool: money(currentEvent.prize), add: money(currentEvent.prizePerTicket) })}</Text>}
      <View style={s.rule} />
      {[t('ticketFeature1'), t('ticketFeature2'), t('ticketFeature3'), t('ticketFeature4')].map(feature => <View key={feature} style={s.row}><Check size={16} color={amber} /><Text style={s.rowText}>{feature}</Text></View>)}
      {!!rcPurchaseError && <Text style={s.body}>{rcPurchaseError}</Text>}
      <Action title={isPurchasing ? t('processing') : isOfferingLoading ? t('loading') : t('purchaseFor', { price })} onPress={handleConfirmPurchase} disabled={isPurchasing || isOfferingLoading} />
      <NightPress style={s.toggle} onPress={handleRestore} disabled={isRestoring}><Text style={s.detail}>{isRestoring ? t('restoring') : t('restorePrevious')}</Text></NightPress>
      <View style={s.links}>
        <NightPress style={s.legalLink} onPress={() => Linking.openURL('https://bounty-website-omega.vercel.app/terms')}><Text style={s.link}>{t('termsOfService')}</Text></NightPress>
        <NightPress style={s.legalLink} onPress={() => Linking.openURL('https://bounty-website-omega.vercel.app/privacy')}><Text style={s.link}>{t('privacyPolicy')}</Text></NightPress>
      </View>
      <Text style={s.body}>{t('chargedTo', { account: Platform.OS === 'ios' ? t('appleId') : t('googleAccount') })}</Text>
    </Sheet>}
    <PrizePoolCelebration visible={!!celebration} onClose={() => setCelebration(null)} previousPrize={celebration?.previous ?? 0}
      newPrize={celebration?.current ?? 0} addedAmount={celebration?.added ?? 0} playerCount={celebration?.playerCount ?? 0} />
    {recap}
  </View>;
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: ink },
  flex: { flex: 1 },
  inline: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  hero: { justifyContent: 'flex-end', overflow: 'hidden', paddingBottom: 18 },
  photo: { width: '100%', height: '78%', top: '6%', position: 'absolute' },
  shade: { position: 'absolute', bottom: 0, width: '100%', height: '39%' },
  zoneArt: { position: 'absolute', top: '38.5%', left: '45%', width: '46%', maxWidth: 305, aspectRatio: 2.44 },
  pin: { position: 'absolute', left: '50%', top: '50%', marginTop: -17, marginLeft: -8 },
  secondPin: { position: 'absolute', left: '94%', top: '-25%', marginTop: -16, marginLeft: -8 },
  summary: { width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 23 },
  kicker: { color: secondary, fontSize: 13, letterSpacing: 2.45, fontWeight: '500', textTransform: 'uppercase', flexShrink: 1 },
  city: { color: white, fontSize: 39, letterSpacing: -0.7, fontWeight: '400', marginTop: 4 },
  underline: { marginTop: 6, marginBottom: 5 },
  dateHit: { minHeight: 34, justifyContent: 'center', paddingBottom: 14, marginBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#FFFFFF24' },
  date: { fontSize: 17, lineHeight: 23, fontVariant: ['tabular-nums'], color: '#D8D8DD' },
  pool: { minHeight: 36, flexDirection: 'row', alignItems: 'center', paddingBottom: 6 },
  poolText: { color: secondary, fontSize: 12.5, letterSpacing: 1.6, fontWeight: '500', textTransform: 'uppercase', fontVariant: ['tabular-nums'], marginBottom: 2 },
  prizeRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  prizeLabel: { flexShrink: 1, fontSize: 15, color: secondary },
  countdown: { fontSize: 15, lineHeight: 21, fontVariant: ['tabular-nums'], color: secondary, marginTop: 3 },
  prize: { color: amber, fontSize: 32, lineHeight: 38, fontWeight: '600', letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  stickyPhoto: { position: 'absolute', top: 0, left: 0, right: 0 },
  dot: { height: 9, width: 9, borderRadius: 5, backgroundColor: amber },
  outline: { borderWidth: 1.45, borderRadius: 14, borderColor: amber, minHeight: 45, alignItems: 'center', justifyContent: 'center', marginTop: 15, paddingVertical: 10, paddingHorizontal: 14 },
  actionText: { color: amber, fontSize: 16, textAlign: 'center', fontWeight: '600' },
  disabled: { opacity: 0.48 },
  legalLink: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' },
  below: { width: '100%', paddingHorizontal: 23, paddingTop: 38, paddingBottom: 52, backgroundColor: ink },
  belowInner: { width: '100%', maxWidth: 620, alignSelf: 'center' },
  step: { paddingVertical: 18, borderBottomColor: line, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 18 },
  number: { color: amber, fontSize: 13, letterSpacing: 1.3, paddingTop: 2 },
  stepTitle: { color: white, fontSize: 16, fontWeight: '500' },
  body: { color: muted, fontSize: 14, lineHeight: 21, marginTop: 6 },
  subtitle: { color: secondary, fontSize: 16, lineHeight: 23, marginTop: 6 },
  detail: { color: secondary, fontSize: 14, lineHeight: 20, flexShrink: 1 },
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  scrim: { flex: 1, backgroundColor: '#05050952' },
  sheet: { backgroundColor: '#111114', borderTopWidth: 1, borderColor: line, borderTopLeftRadius: 25, borderTopRightRadius: 25, flexShrink: 1, width: '100%', maxWidth: 620, overflow: 'hidden' },
  handle: { width: 46, height: 5, borderRadius: 4, alignSelf: 'center', marginTop: 13, marginBottom: 22, backgroundColor: '#747479' },
  sheetBody: { paddingHorizontal: 24, paddingBottom: 12 },
  sheetTitle: { fontSize: 23, fontWeight: '400', color: white, marginTop: 13, letterSpacing: -0.25 },
  rule: { height: 1.2, backgroundColor: amber, marginTop: 16, marginBottom: 7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: line, minHeight: 46, paddingVertical: 10, paddingHorizontal: 4 },
  rowText: { flex: 1, fontSize: 16, lineHeight: 22, color: white },
  hunters: { marginTop: 22, paddingHorizontal: 5, flexDirection: 'row', justifyContent: 'space-evenly', gap: 10 },
  avatar: { flexShrink: 1, width: 48, aspectRatio: 1, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#222226' },
  toggle: { flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center', paddingVertical: 9, minHeight: 44, marginTop: 7 },
  paragraph: { marginVertical: 14 },
  links: { flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center', flexWrap: 'wrap', columnGap: 15 },
  link: { color: secondary, fontSize: 13, textDecorationLine: 'underline' },
  liveBody: { maxWidth: 620, width: '100%', alignSelf: 'center', paddingBottom: 36 },
  section: { paddingHorizontal: 20 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 10, gap: 12 },
  headerRule: { height: StyleSheet.hairlineWidth, backgroundColor: line, marginBottom: 16 },
  toolsCard: { marginHorizontal: 20, borderRadius: 14, backgroundColor: '#141417', borderWidth: StyleSheet.hairlineWidth, borderColor: line, overflow: 'hidden' },
  toolsCardOpen: { backgroundColor: '#1B1B1F' },
  toolsHead: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 14 },
  toolsList: { paddingHorizontal: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line },
  tokenPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, height: 26, borderRadius: 13, backgroundColor: '#FAB01C1F' },
  tokenText: { color: amber, fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  chevron: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF14' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -9 },
  clueMeta: { color: secondary, fontSize: 14, marginTop: 6, fontVariant: ['tabular-nums'] },
  clueText: { fontSize: 21, lineHeight: 29, color: white, fontWeight: '400', marginTop: 10, marginBottom: 6 },
  clueCard: { height: CARD_HEIGHT, borderRadius: 18, backgroundColor: '#141417', borderWidth: 1, borderColor: line, overflow: 'hidden' },
  pager: { marginHorizontal: -20 },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 22 },
  pagerContent: { paddingHorizontal: CARD_SIDE, gap: CARD_GAP },
  clueMediaBox: { height: 104, backgroundColor: '#1B1B1F' },
  clueTextBox: { flex: 1, padding: 16, justifyContent: 'space-between' },
  clueTextTop: { flexShrink: 1, gap: 6 },
  clueCardText: { color: white, fontSize: 16, lineHeight: 22, fontWeight: '600', flexShrink: 1 },
  readMoreRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 8 },
  readMore: { color: amber, fontSize: 15, fontWeight: '600' },
  sheetMedia: { marginTop: 16 },
  divider: { width: StyleSheet.hairlineWidth * 2, height: 18, backgroundColor: line },
  liveCity: { color: white, fontSize: 22, fontWeight: '600', letterSpacing: -0.3, flexShrink: 1 },
  // The map above ends with 21 pt of padding; matching it below centres the text before the radar.
  waiting: { paddingTop: 0, paddingBottom: 21 },
  zoneBanner: { position: 'absolute', left: 14, right: 14, maxWidth: 620, alignSelf: 'center' },
  zoneBannerBody: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#141417', borderRadius: 12, borderBottomWidth: 1.5, borderBottomColor: amber, paddingLeft: 16, paddingRight: 6, minHeight: 58 },
  zoneBannerTitle: { color: white, fontSize: 13, letterSpacing: 2, fontWeight: '600', textTransform: 'uppercase' },
  viewZone: { minHeight: 44, minWidth: 44, paddingHorizontal: 10, justifyContent: 'center' },
  hintWrap: { alignSelf: 'center', width: '100%' },
  revealed: { marginTop: 14, borderRadius: 18, backgroundColor: '#141417', borderWidth: 1, borderColor: line, padding: 16 },
  hint: { flexDirection: 'row', gap: 11, minHeight: 48, borderRadius: 18, backgroundColor: '#141417', borderWidth: 1.1 },
  rail: { marginTop: 18, marginBottom: 18, flexGrow: 0 },
  railRow: { position: 'absolute', top: 0, flexDirection: 'row', alignItems: 'center', height: CHIP },
  marker: { position: 'absolute', left: 0, bottom: 0, width: 36 },
  railItem: { flexDirection: 'row', alignItems: 'center' },
  chipHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  chip: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: '#515156', justifyContent: 'center', alignItems: 'center', backgroundColor: '#141417' },
  chipText: { color: secondary, fontSize: 12, fontVariant: ['tabular-nums'] },
  join: { height: 1, width: 13, backgroundColor: line },
  activeChip: { backgroundColor: amber, borderColor: amber },
  map: { gap: 14, paddingTop: 21, paddingBottom: 12 },
  zoneRule: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.dark.border, marginBottom: 21 },
  winner: { marginBottom: 18, marginHorizontal: 20, borderLeftWidth: 2, borderLeftColor: amber, paddingLeft: 14 },
  notice: { position: 'absolute', alignSelf: 'center' },
  noticeButton: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: '#1B1B1F', borderColor: line, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 12, paddingHorizontal: 18, borderRadius: 14 },
});
