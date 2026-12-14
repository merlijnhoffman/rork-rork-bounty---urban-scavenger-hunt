import { Tabs, usePathname } from 'expo-router';
import { Crosshair, User } from 'lucide-react-native';
import React, { useState } from 'react';
import { Easing, Platform, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import Colors from '@/constants/colors';
import { SpeedLine } from '@/components/Brand';
import { useLanguage } from '@/contexts/LanguageContext';

function Signal() {
  const profile = usePathname().endsWith('/profile');
  const [width, setWidth] = useState(0);
  const reduced = useReducedMotion();
  const x = width * (profile ? 0.75 : 0.25) - 18;
  const style = useAnimatedStyle(() => ({transform: [{translateX: reduced ? x : withTiming(x, {duration: 220})}]}));
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, {backgroundColor: '#101014FA'}]} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
    {width > 0 && <Animated.View style={[{width:36}, style]}><SpeedLine width={36} /></Animated.View>}
  </View>;
}

export default function TabLayout() {
  const { t } = useLanguage();
  const reduced = useReducedMotion();
  return (
    <Tabs screenListeners={{tabPress: () => {
      if (Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => {});
    }}} screenOptions={{
      animation: reduced ? 'none' : 'fade',
      ...(!reduced && {
        transitionSpec: {animation:'timing' as const, config:{duration:240, easing:Easing.out(Easing.cubic)}},
        sceneStyleInterpolator: ({current}) => ({sceneStyle:{
          opacity: current.progress.interpolate({inputRange:[-1,0,1],outputRange:[0,1,0]}),
          transform:[{translateX:current.progress.interpolate({inputRange:[-1,0,1],outputRange:[-16,0,16]})}],
        }}),
      }),
      sceneStyle: {backgroundColor: Colors.dark.background},
      tabBarActiveTintColor: Colors.accent.primary,
      tabBarInactiveTintColor: Colors.dark.textMuted,
      tabBarBackground: () => <Signal />,
      tabBarStyle: {backgroundColor:'transparent', borderTopColor:Colors.dark.border, borderTopWidth:StyleSheet.hairlineWidth, elevation:0},
      tabBarLabelStyle: {fontSize:11, fontWeight:'500', letterSpacing:0.35},
      headerShown: false,
    }}>
      <Tabs.Screen name="hunt" options={{title:t('tabHunt'),tabBarIcon: ({color}) => <Crosshair color={color} size={23} strokeWidth={1.5} />}} />
      <Tabs.Screen name="profile" options={{title:t('tabProfile'),tabBarIcon: ({color}) => <User color={color} size={23} strokeWidth={1.5} />}} />
    </Tabs>
  );
}
