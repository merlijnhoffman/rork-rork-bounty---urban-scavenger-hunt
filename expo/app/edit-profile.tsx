import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { ArrowLeft, Camera, Check, ImageIcon, Trash2, User } from 'lucide-react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import C from '@/constants/colors';
import { NightPress } from '@/components/NightPress';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  ProfileError,
  USERNAME_PATTERN,
  profileQueryKey,
  removeAvatar,
  saveUsername,
  uploadAvatar,
  useProfile,
} from '@/lib/profile';

interface SheetAction {
  text: string;
  style?: 'cancel' | 'destructive';
  icon?: React.ReactNode;
  onPress?: () => void;
}

interface Notice {
  title: string;
  message?: string;
  actions: SheetAction[];
}

type PickedImage = { uri: string; width: number; height: number };

export default function EditProfileScreen() {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { user } = useAuth();
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const profile = useProfile(user?.id);

  const savedUsername = profile.data?.username ?? '';
  const avatarUrl = profile.data?.avatar_url ?? null;
  const [username, setUsername] = useState<string>(savedUsername);
  const [touched, setTouched] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  // Fill the field once the saved profile arrives, unless the user already typed.
  useEffect(() => {
    if (!touched) setUsername(savedUsername);
  }, [savedUsername, touched]);
  useEffect(() => setAvatarFailed(false), [avatarUrl]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(id);
  }, [toast]);

  const errorText = useCallback((error: unknown) => {
    const code = error instanceof ProfileError ? error.code : 'failed';
    if (code === 'invalid') return t('errUsernameInvalid');
    if (code === 'taken') return t('errUsernameTaken');
    if (code === 'setup') return t('errProfileSetup');
    return t('errProfileFailed');
  }, [t]);

  const refresh = useCallback(() => {
    if (user) void queryClient.invalidateQueries({ queryKey: profileQueryKey(user.id) });
  }, [queryClient, user]);

  const succeed = useCallback((message: string) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setToast(message);
    refresh();
  }, [refresh]);

  const fail = useCallback((error: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    if (__DEV__) console.log('profile_save_failed', error instanceof Error ? error.message : String(error));
    setNotice({ title: t('editProfile'), message: errorText(error), actions: [{ text: t('ok') }] });
  }, [errorText, t]);

  const usernameMutation = useMutation({
    mutationFn: (value: string) => saveUsername(user!.id, user?.email ?? undefined, value),
    onSuccess: value => {
      setUsername(value ?? '');
      setTouched(false);
      succeed(t('profileSaved'));
    },
    onError: error => {
      if (error instanceof ProfileError && (error.code === 'invalid' || error.code === 'taken')) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        setFieldError(errorText(error));
      } else {
        fail(error);
      }
    },
  });

  const photoMutation = useMutation({
    mutationFn: (image: PickedImage | null) =>
      image
        ? uploadAvatar(user!.id, user?.email ?? undefined, image.uri, { width: image.width, height: image.height }).then(() => 'updated' as const)
        : removeAvatar(user!.id).then(() => 'removed' as const),
    onSuccess: result => succeed(result === 'updated' ? t('photoUpdated') : t('photoRemoved')),
    onError: fail,
  });

  const askSettings = useCallback((message: string) => {
    setNotice({
      title: t('photoAccessTitle'),
      message,
      actions: [
        { text: t('openSettings'), onPress: () => void Linking.openURL('app-settings:').catch(() => Linking.openSettings()) },
        { text: t('cancel'), style: 'cancel' },
      ],
    });
  }, [t]);

  const pick = useCallback(async (source: 'camera' | 'library') => {
    try {
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
      };
      let result: ImagePicker.ImagePickerResult;
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          askSettings(t('cameraAccessMsg'));
          return;
        }
        result = await ImagePicker.launchCameraAsync(options);
      } else {
        if (Platform.OS === 'android') {
          const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!permission.granted && !permission.canAskAgain) {
            askSettings(t('photoAccessMsg'));
            return;
          }
        }
        result = await ImagePicker.launchImageLibraryAsync(options);
      }
      const asset = result.canceled ? null : result.assets?.[0];
      if (!asset) return;
      photoMutation.mutate({ uri: asset.uri, width: asset.width, height: asset.height });
    } catch (error) {
      fail(error);
    }
  }, [askSettings, fail, photoMutation, t]);

  const openPhotoSheet = useCallback(() => {
    const actions: SheetAction[] = [];
    if (Platform.OS !== 'web') {
      actions.push({ text: t('takePhoto'), icon: <Camera size={18} color={C.dark.text} />, onPress: () => void pick('camera') });
    }
    actions.push({ text: t('chooseFromLibrary'), icon: <ImageIcon size={18} color={C.dark.text} />, onPress: () => void pick('library') });
    if (avatarUrl) {
      actions.push({ text: t('removePhoto'), style: 'destructive', icon: <Trash2 size={18} color={C.status.danger} />, onPress: () => photoMutation.mutate(null) });
    }
    actions.push({ text: t('cancel'), style: 'cancel' });
    setNotice({ title: t('profilePhoto'), actions });
  }, [avatarUrl, photoMutation, pick, t]);

  const respond = (action?: SheetAction) => {
    setNotice(null);
    // Let the sheet close before a system picker opens over it.
    if (action?.onPress) setTimeout(action.onPress, 250);
  };

  const trimmed = username.trim();
  const changed = trimmed !== savedUsername;
  const validFormat = trimmed === '' || USERNAME_PATTERN.test(trimmed);
  const canSave = !!user && changed && validFormat && !usernameMutation.isPending;

  const save = () => {
    if (!validFormat) {
      setFieldError(t('errUsernameInvalid'));
      return;
    }
    if (!canSave) return;
    setFieldError(null);
    usernameMutation.mutate(trimmed);
  };

  const metadata = user?.user_metadata;
  const nameCandidates: unknown[] = [savedUsername, metadata?.full_name, metadata?.name, user?.email?.split('@')[0]];
  const name = nameCandidates.find((v): v is string => typeof v === 'string' && !!v.trim())?.trim();
  const photoBusy = photoMutation.isPending;
  const enter = (delay: number) => (reduced ? undefined : FadeInDown.duration(360).delay(delay));

  return (
    <View style={s.container}>
      <Image accessible={false} source={require('../assets/images/rooftops.jpg')} style={s.art} />
      <LinearGradient pointerEvents="none" colors={['transparent', C.dark.background]} style={s.gradient} />
      <View style={[s.header, { paddingTop: insets.top + 4 }]}>
        <NightPress
          accessibilityLabel={t('tabProfile')}
          style={s.backButton}
          onPress={() => router.back()}
          activeOpacity={0.7}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <ArrowLeft color={C.dark.text} size={22} />
        </NightPress>
        <Text style={s.headerTitle} accessibilityRole="header">{t('editProfile')}</Text>
        <View style={s.headerSpacer} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={[s.scrollContent, { paddingBottom: insets.bottom + 40 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Animated.View entering={enter(0)} style={s.identity}>
            <NightPress
              accessibilityLabel={avatarUrl ? t('changePhoto') : t('addPhoto')}
              onPress={openPhotoSheet}
              disabled={!user || photoBusy}
              hitSlop={10}
            >
              <View style={s.avatar}>
                {avatarUrl && !avatarFailed ? (
                  <Image accessible={false} source={{ uri: avatarUrl }} style={s.avatarImage} onError={() => setAvatarFailed(true)} />
                ) : name ? (
                  <Text style={s.initial}>{Array.from(name)[0].toUpperCase()}</Text>
                ) : (
                  <User color={C.dark.text} size={42} />
                )}
                {photoBusy && (
                  <View style={s.avatarBusy}>
                    <ActivityIndicator color={C.accent.primary} />
                  </View>
                )}
              </View>
              <View style={s.cameraBadge}>
                <Camera size={15} color={C.dark.background} strokeWidth={2.2} />
              </View>
            </NightPress>
            <NightPress onPress={openPhotoSheet} disabled={!user || photoBusy} hitSlop={10}>
              <Text style={s.photoLink}>{avatarUrl ? t('changePhoto') : t('addPhoto')}</Text>
            </NightPress>
          </Animated.View>

          <Animated.View entering={enter(70)} style={s.section}>
            <Text style={s.sectionTitle}>{t('usernameLabel')}</Text>
            <View style={[s.inputRow, !!fieldError && s.inputRowError]}>
              <Text style={s.at}>@</Text>
              <TextInput
                value={username}
                onChangeText={value => {
                  setTouched(true);
                  setFieldError(null);
                  setUsername(value.replace(/\s/g, ''));
                }}
                placeholder={t('usernamePlaceholder')}
                placeholderTextColor={C.dark.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                maxLength={20}
                returnKeyType="done"
                onSubmitEditing={save}
                editable={!!user && !usernameMutation.isPending}
                style={s.input}
                accessibilityLabel={t('usernameLabel')}
              />
              {!changed && !!savedUsername && <Check size={18} color={C.accent.primary} />}
            </View>
            {fieldError ? (
              <Animated.Text entering={reduced ? undefined : FadeIn.duration(180)} style={s.errorText} accessibilityLiveRegion="polite">
                {fieldError}
              </Animated.Text>
            ) : (
              <Text style={s.helpText}>{t('usernameHelp')}</Text>
            )}

            <NightPress
              style={[s.saveButton, !canSave && s.saveButtonDisabled]}
              onPress={save}
              disabled={!canSave}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSave, busy: usernameMutation.isPending }}
            >
              <Text style={[s.saveLabel, !canSave && s.saveLabelDisabled]}>
                {usernameMutation.isPending ? t('savingProfile') : t('saveProfile')}
              </Text>
            </NightPress>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>

      {toast && (
        <Animated.View
          entering={reduced ? undefined : FadeInDown.duration(220)}
          exiting={reduced ? undefined : FadeOut.duration(200)}
          style={[s.toast, { bottom: insets.bottom + 28 }]}
          accessibilityLiveRegion="polite"
          pointerEvents="none"
        >
          <Check size={16} color={C.accent.primary} />
          <Text style={s.toastText}>{toast}</Text>
        </Animated.View>
      )}

      {notice && (
        <Modal transparent animationType="none" onRequestClose={() => respond(notice.actions.find(a => a.style === 'cancel'))}>
          <Animated.View entering={reduced ? undefined : FadeIn.duration(230)} style={[s.scrim, { paddingTop: insets.top + 20 }]}>
            <NightPress style={StyleSheet.absoluteFill} onPress={() => respond(notice.actions.find(a => a.style === 'cancel'))} accessibilityLabel={t('cancel')} />
            <Animated.View key={notice.title} entering={reduced ? undefined : FadeInDown.springify().damping(22).stiffness(150)} style={s.sheet}>
              <ScrollView contentContainerStyle={{ padding: 24, paddingBottom: insets.bottom + 16 }}>
                <Text style={s.sheetTitle} accessibilityRole="header">{notice.title}</Text>
                {!!notice.message && <Text style={s.message}>{notice.message}</Text>}
                {notice.actions.map(action => (
                  <NightPress key={action.text} onPress={() => respond(action)} style={s.sheetAction}>
                    {action.icon}
                    <Text
                      style={[
                        s.sheetActionLabel,
                        action.style === 'destructive' ? { color: C.status.danger } : action.style === 'cancel' ? { color: C.dark.textSecondary } : action.icon ? null : { color: C.accent.primary },
                      ]}
                    >
                      {action.text}
                    </Text>
                  </NightPress>
                ))}
              </ScrollView>
            </Animated.View>
          </Animated.View>
        </Modal>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.dark.background },
  art: { position: 'absolute', width: '100%', height: 320, opacity: 0.16 },
  gradient: { position: 'absolute', width: '100%', height: 320 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.dark.border,
  },
  backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: {
    flex: 1,
    fontSize: 13,
    letterSpacing: 2,
    textTransform: 'uppercase',
    fontWeight: '500',
    color: C.dark.text,
    textAlign: 'center',
  },
  headerSpacer: { width: 44 },
  scrollContent: { padding: 24, width: '100%', maxWidth: 570, alignSelf: 'center' },
  identity: { alignItems: 'center', marginTop: 12, marginBottom: 36, gap: 14 },
  avatar: {
    width: 112,
    height: 112,
    borderRadius: 56,
    borderWidth: 1.5,
    borderColor: C.accent.primary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: 106, height: 106, borderRadius: 53 },
  avatarBusy: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(2,2,4,0.6)', alignItems: 'center', justifyContent: 'center' },
  initial: { color: C.dark.text, fontSize: 46, fontWeight: '500' },
  cameraBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.accent.primary,
    borderWidth: 3,
    borderColor: C.dark.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoLink: { color: C.accent.primary, fontSize: 15, fontWeight: '500' },
  section: { marginBottom: 28 },
  sectionTitle: { fontSize: 11, fontWeight: '500', color: C.dark.textSecondary, textTransform: 'uppercase', letterSpacing: 2, marginBottom: 8 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: C.dark.border,
    minHeight: 54,
  },
  inputRowError: { borderBottomColor: C.status.danger },
  at: { color: C.dark.textMuted, fontSize: 18 },
  input: { flex: 1, color: C.dark.text, fontSize: 18, paddingVertical: 12 },
  helpText: { color: C.dark.textMuted, fontSize: 13, lineHeight: 19, marginTop: 10 },
  errorText: { color: C.status.danger, fontSize: 13, lineHeight: 19, marginTop: 10 },
  saveButton: {
    marginTop: 28,
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: C.accent.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonDisabled: { backgroundColor: C.dark.cardElevated },
  saveLabel: { color: C.dark.background, fontSize: 15, fontWeight: '600', letterSpacing: 0.4 },
  saveLabelDisabled: { color: C.dark.textMuted },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 22,
    backgroundColor: C.dark.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.dark.borderLight,
  },
  toastText: { color: C.dark.text, fontSize: 14 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    maxHeight: '100%',
    width: '100%',
    maxWidth: 570,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: C.dark.surface,
    overflow: 'hidden',
    borderTopColor: C.dark.borderLight,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sheetTitle: { fontSize: 19, fontWeight: '500', color: C.dark.text, marginBottom: 10 },
  message: { fontSize: 15, color: C.dark.textSecondary, lineHeight: 23, marginBottom: 24 },
  sheetAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 17,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.dark.borderLight,
  },
  sheetActionLabel: { fontSize: 16, color: C.dark.text },
});
