import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View, Text } from 'react-native';
import { NightPress as TouchableOpacity } from '@/components/NightPress';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { MapPin, Target, Crosshair, LocateFixed, RadioTower } from 'lucide-react-native';
import MapView, { Circle, Marker, PROVIDER_DEFAULT } from 'react-native-maps';
import * as Location from 'expo-location';
import Colors from '@/constants/colors';

interface EventZoneMapProps {
  centerLatitude: number;
  centerLongitude: number;
  radiusMeters: number;
  zoneName?: string;
  hideDivider?: boolean;
  /** Live bounty position — when provided, renders a stationary signal at the reported position */
  bountyLatitude?: number | null;
  bountyLongitude?: number | null;
  /** Whether the bounty is actively broadcasting (affects marker styling) */
  bountyActive?: boolean;
}

const AMBER = Colors.accent.primary;
const AMBER_MUTED = 'rgba(250, 176, 28, 0.08)';
const nightMap = [
  { elementType: 'geometry', stylers: [{ color: '#191B20' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#ADB0B8' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#111216' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#33363F' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#454449' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0A1018' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#172523' }] },
];

export default function EventZoneMap({
  centerLatitude,
  centerLongitude,
  radiusMeters,
  zoneName,
  hideDivider,
  bountyLatitude,
  bountyLongitude,
  bountyActive,
}: EventZoneMapProps) {
  const reduced = useReducedMotion();
  const mapRef = useRef<MapView | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [, setUserCoords] = useState<{ latitude: number; longitude: number } | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === 'granted' && mounted) {
          const loc = await Location.getLastKnownPositionAsync({});
          if (loc && mounted) {
            setUserCoords({ latitude: loc.coords.latitude, longitude: loc.coords.longitude });
          }
        }
      } catch (err) {
        if (__DEV__) console.warn('[EventZoneMap] location permission error:', err);
      } finally {
        if (mounted) setTimeout(() => setIsLoading(false), 800);
      }
    })();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!mapRef.current) return;
    mapRef.current.animateToRegion(
      {
        latitude: centerLatitude,
        longitude: centerLongitude,
        latitudeDelta: Math.max(0.005, (radiusMeters / 50000) * 2),
        longitudeDelta: Math.max(0.005, (radiusMeters / 50000) * 2),
      },
      reduced ? 0 : 600
    );
  }, [centerLatitude, centerLongitude, radiusMeters, reduced]);

  const centerOnZone = () => {
    mapRef.current?.animateToRegion(
      {
        latitude: centerLatitude,
        longitude: centerLongitude,
        latitudeDelta: Math.max(0.005, (radiusMeters / 50000) * 2),
        longitudeDelta: Math.max(0.005, (radiusMeters / 50000) * 2),
      },
      reduced ? 0 : 600
    );
  };

  const centerOnUser = async () => {
    try {
      const loc = await Location.getCurrentPositionAsync({});
      mapRef.current?.animateToRegion(
        {
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
          latitudeDelta: Math.max(0.005, (radiusMeters / 50000) * 2),
          longitudeDelta: Math.max(0.005, (radiusMeters / 50000) * 2),
        },
        reduced ? 0 : 600
      );
    } catch (err) {
      if (__DEV__) console.warn('[EventZoneMap] getCurrentPosition error:', err);
    }
  };

  return (
    <View style={[styles.container, hideDivider && { borderBottomWidth: 0 }]}>
      <View style={styles.mapWrapper}>
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          provider={PROVIDER_DEFAULT}
          initialRegion={{
            latitude: centerLatitude,
            longitude: centerLongitude,
            latitudeDelta: Math.max(0.005, (radiusMeters / 50000) * 2),
            longitudeDelta: Math.max(0.005, (radiusMeters / 50000) * 2),
          }}
          showsUserLocation
          userInterfaceStyle="dark"
          customMapStyle={Platform.OS === 'android' ? nightMap : undefined}
        >
          <Circle
            center={{ latitude: centerLatitude, longitude: centerLongitude }}
            radius={Math.max(1, radiusMeters)}
            fillColor={AMBER_MUTED}
            strokeColor={AMBER}
            strokeWidth={1.5}
          />

          {/* Live bounty marker */}
          {bountyLatitude != null && bountyLongitude != null && (
            <Marker
              key={bountyActive ? 'live' : 'idle'}
              anchor={{ x: 0.5, y: 0.5 }}
              coordinate={{ latitude: bountyLatitude, longitude: bountyLongitude }}
              tracksViewChanges={false}
            >
              <View style={[styles.bountyMarker, bountyActive && styles.bountyMarkerActive]}>
                <RadioTower
                  color={bountyActive ? Colors.accent.teal : Colors.dark.textSecondary}
                  size={18}
                />
              </View>
            </Marker>
          )}
        </MapView>

        {/* Map control buttons */}
        <View style={styles.mapControls}>
          <TouchableOpacity style={styles.mapBtn} onPress={centerOnZone} activeOpacity={0.7}>
            <Crosshair color={AMBER} size={18} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.mapBtn} onPress={centerOnUser} activeOpacity={0.7}>
            <LocateFixed color={Colors.dark.text} size={18} />
          </TouchableOpacity>
        </View>

        {isLoading && (
          <View style={styles.loadingOverlay} pointerEvents="none">
            <Animated.View entering={reduced ? undefined : FadeIn.duration(650)} style={styles.loadingDot} />
          </View>
        )}
      </View>

      <View style={styles.statsRow}>
        <View style={styles.statBox}>
          <Target color={AMBER} size={14} />
          <Text style={styles.statLabel}>Zone</Text>
          <Text style={styles.statValue}>{Math.max(1, Math.round(radiusMeters))}m</Text>
        </View>
        {!!zoneName && (
          <View style={styles.statBox}>
            <MapPin color={AMBER} size={14} />
            <Text style={styles.statLabel} numberOfLines={1}>{zoneName}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const C = Colors;
const styles = StyleSheet.create({
  container: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: C.dark.border,
    gap: 4,
  },
  mapWrapper: {
    height: 240,
    borderRadius: 10,
    overflow: 'hidden' as const,
    backgroundColor: C.dark.background,
  },
  mapControls: {
    position: 'absolute' as const,
    top: 10,
    right: 10,
    gap: 6,
    zIndex: 20,
  },
  mapBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(10,10,13,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  loadingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: AMBER },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  statsRow: {
    flexDirection: 'row' as const,
    gap: 8,
  },
  statBox: {
    flex: 1,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingHorizontal: 4,
    paddingVertical: 10,
    gap: 6,
  },
  statLabel: {
    fontSize: 11,
    color: C.dark.textSecondary,
    flexShrink: 1,
    fontWeight: '500' as const,
    textTransform: 'uppercase' as const,
    letterSpacing: 0.5,
  },
  statValue: {
    fontSize: 13,
    color: C.dark.text,
    fontWeight: '500' as const,
    fontVariant: ['tabular-nums'],
  },
  bountyMarkerActive: { borderColor: C.accent.teal },
  bountyMarker: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.dark.background,
    borderWidth: 1.5,
    borderColor: C.dark.textSecondary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
});
