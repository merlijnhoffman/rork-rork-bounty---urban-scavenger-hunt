import React from 'react';
import { Platform, Pressable, StyleSheet, type TouchableOpacityProps } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, withSpring } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

const Control = Animated.createAnimatedComponent(Pressable);

export function NightPress({style, activeOpacity = 0.76, onPressIn, onPressOut, onPress, haptic = true, ...props}: TouchableOpacityProps & {haptic?: boolean}) {
  const pressed = useSharedValue(0);
  const reduced = useReducedMotion();
  const flat = StyleSheet.flatten(style);
  const scale = !reduced && !flat?.transform;
  const opacity = typeof flat?.opacity === 'number' ? flat.opacity : 1;
  const feedback = useAnimatedStyle(() => ({
    opacity: opacity * (1 - pressed.value * (1 - activeOpacity)),
    ...(scale ? { transform: [{scale: 1 - pressed.value * 0.026}] } : {}),
  }));
  const passive = props.disabled || (!onPress && !props.onLongPress && !onPressIn);
  return <Control accessibilityRole="button" {...props} style={[style, !passive && feedback]}
    onPressIn={event => {
      pressed.value = withTiming(1, {duration: 80});
      onPressIn?.(event);
    }}
    onPressOut={event => {
      pressed.value = withSpring(0, {damping: 22, stiffness: 350, overshootClamping: true});
      onPressOut?.(event);
    }}
    onPress={onPress ? event => {
      if (haptic && Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => {});
      onPress(event);
    } : undefined}
  />;
}
