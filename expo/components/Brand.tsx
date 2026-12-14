import React from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import Colors from '@/constants/colors';

export function BountyLogo({width, style}: {width: number; style?: StyleProp<ViewStyle>}) {
  return <View pointerEvents="none" style={[{width, height: Math.round(width * 0.91)}, style]}>
    <Image source={require('@/assets/images/runner.png')} accessibilityLabel="BOUNTY" accessible resizeMode="contain" style={{width:'100%',height:'100%'}} />
  </View>;
}

export function SpeedLine({width = 62, color = Colors.accent.primary}: {width?: number; color?: string}) {
  return <View pointerEvents="none" style={{width, height: 3, flexDirection:'row', gap: 3, transform:[{skewX:'-24deg'}]}}>
    <View style={{width:4, backgroundColor:color, opacity:0.5}} />
    <View style={{width:7, backgroundColor:color, opacity:0.8}} />
    <View style={{flex:1, backgroundColor:color}} />
  </View>;
}
