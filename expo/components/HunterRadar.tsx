import React, { useEffect, useRef } from 'react';
import { StyleSheet, View, Text } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { Radar, RefreshCw } from 'lucide-react-native';
import Colors from '@/constants/colors';
import { useLanguage } from '@/contexts/LanguageContext';
import type { NearbyHunter } from '@/hooks/useHunterRadar';

interface HunterRadarProps {
  nearbyCount: number;
  nearbyHunters: NearbyHunter[];
  /** Device heading in degrees (0 = north). null = no magnetometer → north-up. */
  heading?: number | null;
  /** True while nearby-hunter data is being refetched. */
  isRefreshing?: boolean;
}

const COMPASS_LABELS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const radarSize = 192;
const center = radarSize / 2;
const maxRadius = center - 8;

const RangeGrid = React.memo(function RangeGrid() {
  return (
    <Svg width={radarSize} height={radarSize}>
      {[29, 58, 87].map(r => (
        <Circle key={r} cx={center} cy={center} r={r} stroke={Colors.dark.borderLight} strokeWidth={0.75} fill="none" />
      ))}
      <Path d="M96 9V183M9 96H183" stroke={Colors.dark.border} strokeWidth={0.75} />
      {Array.from({ length: 72 }, (_, i) => (
        <Line key={i} x1={center} x2={center} y1={1} y2={i % 9 === 0 ? 8 : 4}
          stroke={i % 9 === 0 ? Colors.dark.textSecondary : Colors.dark.borderLight}
          transform={`rotate(${i * 5} ${center} ${center})`} />
      ))}
    </Svg>
  );
});

export default function HunterRadar({ nearbyCount, nearbyHunters, heading, isRefreshing }: HunterRadarProps) {
  const { t } = useLanguage();
  const reduced = useReducedMotion();
  const sweep = useSharedValue(0);
  const spin = useSharedValue(0);
  const compass = useSharedValue(0);
  const rotationRef = useRef(0);

  useEffect(() => {
    if (reduced) return;
    sweep.value = withRepeat(withTiming(360, { duration: 6400, easing: Easing.linear }), -1);
    return () => cancelAnimation(sweep);
  }, [reduced, sweep]);

  useEffect(() => {
    if (!isRefreshing || reduced) return;
    spin.value = 0;
    spin.value = withRepeat(withTiming(360, { duration: 1400, easing: Easing.linear }), -1);
    return () => cancelAnimation(spin);
  }, [isRefreshing, reduced, spin]);

  // Keep the shortest compass rotation, even when heading crosses north.
  useEffect(() => {
    if (heading == null) return;
    const current = rotationRef.current;
    const delta = ((((-heading - current) % 360) + 540) % 360) - 180;
    rotationRef.current = current + delta;
    compass.value = reduced ? rotationRef.current : withSpring(rotationRef.current, { damping: 16, stiffness: 110 });
  }, [heading, compass, reduced]);

  const dialStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${compass.value}deg` }] }));
  const sweepStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${sweep.value}deg` }] }));
  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));
  // Animate the signal halo only, never displace a reported bearing or range.
  const haloStyle = useAnimatedStyle(() => ({ opacity: reduced ? 0.2 : 0.22 + 0.12 * Math.sin(sweep.value * Math.PI / 90) }));

  const hunterDots = nearbyHunters.slice(0, 12).map((hunter, idx) => {
    const angleRad = (hunter.bearing * Math.PI) / 180;
    const distRatio = Math.min(hunter.distance / 500, 1);
    const r = distRatio * maxRadius * 0.85;
    const x = center + r * Math.sin(angleRad);
    const y = center - r * Math.cos(angleRad);
    return { x, y, idx };
  });

  const dominantDirection = (() => {
    if (nearbyHunters.length === 0) return null;
    const sectors: number[] = new Array(8).fill(0);
    for (const h of nearbyHunters) {
      const sector = Math.round(h.bearing / 45) % 8;
      sectors[sector]++;
    }
    const maxSector = sectors.indexOf(Math.max(...sectors));
    return COMPASS_LABELS[maxSector];
  })();

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Radar color={Colors.dark.textSecondary} size={16} />
        <Text style={styles.headerText}>{t('radarTitle')}</Text>
        {isRefreshing ? (
          <Animated.View style={spinStyle}>
            <RefreshCw color={Colors.accent.teal} size={13} />
          </Animated.View>
        ) : <View style={styles.liveDot} />}
      </View>
      <View style={styles.scope}>
        <RangeGrid />
        <Animated.View style={[StyleSheet.absoluteFill, dialStyle]}>
          {!reduced && (
            <Animated.View style={[StyleSheet.absoluteFill, sweepStyle]}>
              <Svg width={radarSize} height={radarSize}>
                <Path d="M96 96L158 35A87 87 0 0 1 183 96Z" fill={Colors.accent.primary} opacity={0.04} />
                <Path d="M96 96L177 64A87 87 0 0 1 183 96Z" fill={Colors.accent.primary} opacity={0.06} />
                <Path d="M96 96H183" stroke={Colors.accent.primary} opacity={0.75} />
              </Svg>
            </Animated.View>
          )}
          {heading != null && <Text style={styles.north}>N</Text>}
          {hunterDots.map(dot => (
            <View key={dot.idx} style={[styles.hunter, { left: dot.x - 5, top: dot.y - 5 }]}>
              <Animated.View style={[styles.halo, haloStyle]} />
            </View>
          ))}
          <View style={styles.player} />
        </Animated.View>
      </View>
      <View style={styles.infoRow}>
        <Text style={styles.countText}>
          {nearbyCount === 0 ? t('radarNoHunters') : nearbyCount === 1 ? t('radarOneHunter') : t('radarManyHunters', { n: nearbyCount })}
        </Text>
        {dominantDirection && nearbyCount > 0 && <Text style={styles.directionText}>{dominantDirection}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingVertical: 18, marginBottom: 18, borderColor: Colors.dark.border, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 18, alignSelf: 'stretch', paddingHorizontal: 20 },
  headerText: { flex: 1, fontSize: 11, fontWeight: '500', color: Colors.dark.textSecondary, textTransform: 'uppercase', letterSpacing: 2 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Colors.accent.teal },
  scope: { width: radarSize, height: radarSize, borderRadius: center, backgroundColor: Colors.dark.background },
  north: { position: 'absolute', top: 6, left: center - 7, width: 14, backgroundColor: Colors.dark.background, textAlign: 'center', color: Colors.dark.text, fontSize: 10, fontWeight: '600' },
  player: { position: 'absolute', top: center - 5, left: center - 5, width: 10, height: 10, borderRadius: 5, backgroundColor: Colors.accent.primary, borderWidth: 1, borderColor: Colors.dark.background },
  hunter: { position: 'absolute', width: 10, height: 10, borderRadius: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.accent.teal, borderWidth: 1, borderColor: Colors.dark.background },
  halo: { position: 'absolute', width: 17, height: 17, borderRadius: 9, backgroundColor: Colors.accent.teal },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 },
  countText: { fontSize: 14, flexShrink: 1, color: Colors.dark.text },
  directionText: { fontSize: 12, paddingLeft: 12, borderLeftWidth: 1, borderColor: Colors.dark.borderLight, color: Colors.dark.textSecondary, letterSpacing: 1 },
});
