import React, { useEffect, useState } from 'react';
import { ImageBackground, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInUp, useReducedMotion, ZoomIn } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { TicketCheck } from 'lucide-react-native';
import { NightPress } from './NightPress';
import { useLanguage } from '@/contexts/LanguageContext';
import Colors from '@/constants/colors';

interface PrizePoolCelebrationProps {
  visible: boolean;
  onClose: () => void;
  previousPrize: number;
  newPrize: number;
  addedAmount: number;
  playerCount: number;
}

function euro(value: number) {
  return `€${Math.max(0, value).toFixed(2)}`;
}

function PrizeTotal({from, to}: {from:number; to:number}) {
  const reduced = useReducedMotion();
  const [amount, setAmount] = useState(reduced ? to : from);
  useEffect(() => {
    if (reduced || from === to) return;
    const start = Date.now();
    const timer = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / 900);
      setAmount(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      if (p === 1) clearInterval(timer);
    }, 32);
    return () => clearInterval(timer);
  }, [from, to, reduced]);
  return <Text accessibilityLabel={euro(to)} style={s.total}>{euro(amount)}</Text>;
}

export default function PrizePoolCelebration({visible, onClose, previousPrize, newPrize, addedAmount, playerCount}: PrizePoolCelebrationProps) {
  const {t} = useLanguage();
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!visible) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    let player: AudioPlayer | undefined;
    try {
      player = createAudioPlayer(require('../assets/notification_sound.wav'));
      player.play();
    } catch (error) { console.warn('Ticket chime unavailable', error); }
    return () => { player?.release(); };
  }, [visible]);
  if (!visible) return null;
  return <Modal visible animationType={reduced ? 'none' : 'fade'} transparent onRequestClose={onClose}>
    <ImageBackground style={s.backdrop} source={require('../assets/images/arches.jpg')} imageStyle={{opacity:0.24}}>
      <ScrollView contentContainerStyle={s.content}>
        <Animated.View style={s.receipt} entering={reduced ? undefined : FadeInUp.duration(380)}>
          <Animated.View entering={reduced ? undefined : ZoomIn.duration(460)} style={s.seal}>
            <TicketCheck size={28} strokeWidth={1.5} color={Colors.accent.primary}/>
          </Animated.View>
          <Text style={s.title}>{t('prizePoolLive')}</Text>
          <PrizeTotal from={previousPrize} to={newPrize}/>
          <Animated.View entering={reduced ? undefined : FadeIn.delay(160).duration(480)} style={s.details}>
            <Text style={s.amount}>{t('youAdded', {amount:euro(addedAmount)})}</Text>
            <Text style={s.text}>{t('huntersJoined', {count:String(playerCount)})}</Text>
            <Text style={s.text}>{t('poolGrowsSub')}</Text>
          </Animated.View>
          <View style={s.rule}/>
          <NightPress style={s.button} onPress={onClose}><Text style={s.amount}>{t('celebrateButton')}</Text></NightPress>
        </Animated.View>
      </ScrollView>
    </ImageBackground>
  </Modal>;
}

const s = StyleSheet.create({
  backdrop:{flex:1, backgroundColor:Colors.dark.background},
  content:{flexGrow:1, justifyContent:'center', alignItems:'center', paddingHorizontal:22, paddingVertical:60},
  receipt:{width:'100%', maxWidth:380, padding:24, alignItems:'center', backgroundColor:'#101014F5', borderRadius:20, borderWidth:StyleSheet.hairlineWidth, borderColor:Colors.dark.borderLight},
  seal:{padding:17, borderWidth:1, borderRadius:40, borderColor:Colors.accent.primary, marginVertical:12, shadowColor:Colors.accent.primary, shadowRadius:22, shadowOpacity:0.35, shadowOffset:{width:0,height:0}},
  title:{fontSize:12, letterSpacing:2.4, textTransform:'uppercase', color:Colors.dark.textSecondary, marginTop:14, textAlign:'center'},
  total:{fontSize:27, fontVariant:['tabular-nums'], fontWeight:'500', color:Colors.dark.text, marginVertical:12},
  details:{gap:8, alignItems:'center'},
  text:{color:Colors.dark.textSecondary, fontSize:14, textAlign:'center', lineHeight:21},
  amount:{color:Colors.accent.primary, fontSize:16, textAlign:'center', fontWeight:'500'},
  rule:{marginVertical:24, width:'100%', borderTopWidth:StyleSheet.hairlineWidth, borderColor:Colors.dark.borderLight},
  button:{width:'100%', padding:14, borderRadius:12, borderWidth:1, borderColor:Colors.accent.primary},
});
