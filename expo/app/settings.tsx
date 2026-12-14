import React, { useCallback, useState } from 'react';
import Animated, { FadeIn, FadeInDown, useAnimatedStyle, useReducedMotion, withTiming } from 'react-native-reanimated';
import Constants from 'expo-constants';
import { NightPress } from '@/components/NightPress';
import { PulseDot } from '@/components/HuntHistory';
import {
  StyleSheet,
  Text,
  View,
  Image,
  ScrollView,
  Linking,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import {
  ArrowLeft,
  Shield,
  FileText,
  LogOut,
  ChevronRight,
  Trash2,
  HelpCircle,
  RefreshCw,
  Download,
  ToggleLeft,
  ToggleRight,
  Globe,
  Check,
  ChevronDown,
} from 'lucide-react-native';
import { router } from 'expo-router';
import Colors from '@/constants/colors';
import { useAuth } from '@/contexts/AuthContext';
import { usePayment } from '@/contexts/PaymentContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { LANGUAGE_NAMES, LANGUAGE_ORDER } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

interface SheetAction {
  text: string;
  style?: 'cancel' | 'destructive';
  onPress?: () => void;
}

interface Notice {
  title: string;
  message: string;
  actions: SheetAction[];
}

const C = Colors;

const TERMS_URL = 'https://bounty-website-omega.vercel.app/terms';
const SUPPORT_URL = 'https://bounty-website-omega.vercel.app/support';
const SUPPORT_EMAIL = 'privacy@bounty.app';

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { user, signOut } = useAuth();
  const { restorePurchases, isRestoring, hasHuntAccess } = usePayment();
  const { language, setLanguage, t } = useLanguage();
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [locationConsent, setLocationConsent] = useState<boolean>(true);
  const [diagnosticConsent, setDiagnosticConsent] = useState<boolean>(true);
  const [langOpen, setLangOpen] = useState<boolean>(false);
  const reduced = useReducedMotion();
  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: withTiming(langOpen ? '180deg' : '0deg', { duration: reduced ? 0 : 200 }) }],
  }));
  const [notice, setNotice] = useState<Notice | null>(null);
  const showNotice = useCallback((title: string, message: string, actions?: SheetAction[]) => {
    setNotice({ title, message, actions: actions ?? [{ text: t('ok') }] });
  }, [t]);
  const respond = (action?: SheetAction) => {
    setNotice(null);
    action?.onPress?.();
  };

  const toggleLangOpen = useCallback(() => {
    setLangOpen(open => !open);
  }, []);

  const selectLanguage = useCallback(
    (code: (typeof LANGUAGE_ORDER)[number]) => {
      const changed = code !== language;
      setLangOpen(false);
      setLanguage(code);
      if (changed) {
        showNotice(t('languageSaved'), t('languageSavedMsg'));
      }
    },
    [language, setLanguage, t, showNotice],
  );

  const handleRestore = useCallback(async () => {
    try {
      await restorePurchases();
      showNotice(
        hasHuntAccess ? t('purchasesRestored') : t('noPurchasesFound'),
        hasHuntAccess
          ? t('purchasesRestoredMsg')
          : t('noPurchasesMsg'),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : t('errGeneric');
      showNotice(t('errRestoreFailed'), message);
    }
  }, [restorePurchases, hasHuntAccess, t, showNotice]);

  const performDelete = useCallback(async () => {
    try {
      setIsDeleting(true);
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        throw new Error(t('errDeleteSignIn'));
      }

      const { error } = await supabase.functions.invoke('delete-account', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (error) {
        throw new Error(error.message || t('errDeleteFailed'));
      }

      await supabase.auth.signOut();
      showNotice(
        t('accountDeletedTitle'),
        t('accountDeletedMsg'),
        [{ text: t('ok'), onPress: () => router.replace('/hunt') }],
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : t('errDeleteFailed');
      showNotice(
        t('errDeleteAccountTitle'),
        `${message}\n\n${t('deleteContactSupport')}`,
      );
    } finally {
      setIsDeleting(false);
    }
  }, [showNotice, t]);

  const handleDeleteAccount = useCallback(() => {
    showNotice(
      t('deleteAccount'),
      t('deleteAccountMsg'),
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('delete'),
          style: 'destructive',
          onPress: () => {
            showNotice(
              t('deleteSureTitle'),
              t('deleteSureMsg'),
              [
                { text: t('keepAccount'), style: 'cancel' },
                { text: t('deleteForever'), style: 'destructive', onPress: performDelete },
              ],
            );
          },
        },
      ],
    );
  }, [performDelete, showNotice, t]);

  const handleExportData = useCallback(async () => {
    try {
      setIsExporting(true);
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        throw new Error(t('errExportSignIn'));
      }

      const { error } = await supabase.functions.invoke('export-data', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (error) {
        throw new Error(error.message || t('errExportFailed'));
      }

      showNotice(
        t('exportRequestedTitle'),
        t('exportRequestedMsg'),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : t('errExportDataFailed');
      showNotice(t('exportFailedTitle'), `${message}\n\n${t('exportContactSupport', { email: SUPPORT_EMAIL })}`);
    } finally {
      setIsExporting(false);
    }
  }, [showNotice, t]);

  const handleToggleConsent = useCallback((type: 'location' | 'diagnostic') => {
    const label = type === 'location' ? t('locationData') : t('diagnosticData');
    showNotice(
      t('withdrawConsentTitle', { label }),
      t('withdrawConsentMsg'),
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('withdraw'),
          style: 'destructive',
          onPress: () => {
            if (type === 'location') {
              setLocationConsent(false);
            } else {
              setDiagnosticConsent(false);
            }
            showNotice(
              t('consentUpdatedTitle'),
              t('consentUpdatedMsg'),
              [{ text: t('ok') }],
            );
          },
        },
      ],
    );
  }, [showNotice, t]);

  const handleReenableConsent = useCallback((type: 'location' | 'diagnostic') => {
    if (type === 'location') {
      setLocationConsent(true);
    } else {
      setDiagnosticConsent(true);
    }
    showNotice(t('consentRestoredTitle'), t('consentRestoredMsg'));
  }, [showNotice, t]);

  const handleSignOut = useCallback(async () => {
    showNotice(t('signOut'), t('signOutMsg'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('signOut'),
        style: 'destructive',
        onPress: async () => {
          await signOut();
          router.back();
        },
      },
    ]);
  }, [signOut, showNotice, t]);

  const renderLink = useCallback((
    icon: React.ReactNode,
    title: string,
    onPress: () => void,
    options?: { danger?: boolean; right?: React.ReactNode; disabled?: boolean },
  ) => (
    <NightPress
      style={[styles.settingRow, options?.disabled && styles.settingRowDisabled]}
      onPress={onPress}
      activeOpacity={0.7}
      disabled={options?.disabled}
      key={title}
    >
      <View style={styles.settingIconWrap}>{icon}</View>
      <View style={styles.settingContent}>
        <Text style={[styles.settingTitle, options?.danger && styles.settingTitleDanger]}>{title}</Text>
      </View>
      {options?.right ?? <ChevronRight color={options?.danger ? C.status.danger : C.dark.textMuted} size={18} />}
    </NightPress>
  ), []);

  return (
    <View style={styles.container}>
      <Image accessible={false} source={require('../assets/images/rooftops.jpg')} style={styles.art} />
      <LinearGradient colors={['transparent', C.dark.background]} style={styles.gradient} />
        <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
          <NightPress accessibilityLabel={t('tabProfile')}
            style={styles.backButton}
            onPress={() => router.back()}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <ArrowLeft color={C.dark.text} size={22} />
          </NightPress>
          <Text style={styles.headerTitle}>{t('settingsTitle')}</Text>
          <View style={styles.headerSpacer} />
        </View>

        <Animated.ScrollView entering={reduced ? undefined : FadeIn.duration(440)}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>{t('sectionPurchases')}</Text>
            </View>
            <View style={styles.card}>
              {renderLink(
                isRestoring ? (
                  <PulseDot />
                ) : (
                  <RefreshCw color={C.dark.textSecondary} size={18} />
                ),
                isRestoring ? t('restoring') : t('restorePurchases'),
                handleRestore,
                { disabled: isRestoring },
              )}
            </View>
          </View>

          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>{t('sectionLanguage')}</Text>
            </View>
            <View style={styles.card}>
              <NightPress
                style={styles.settingRow}
                accessibilityState={{ expanded: langOpen }}
                onPress={toggleLangOpen}
                activeOpacity={0.7}
              >
                <View style={styles.settingIconWrap}>
                  <Globe color={C.dark.textSecondary} size={18} />
                </View>
                <View style={styles.settingContent}>
                  <Text style={styles.settingTitle}>
                    {LANGUAGE_NAMES[language]}
                  </Text>
                </View>
                <Animated.View style={chevronStyle}>
                  <ChevronDown color={C.dark.textMuted} size={18} />
                </Animated.View>
              </NightPress>
              {langOpen &&
                LANGUAGE_ORDER.map((code) => (
                  <React.Fragment key={code}>
                    <View style={styles.rowDivider} />
                    <NightPress
                      style={[styles.settingRow, { paddingLeft: 38 }]}
                      accessibilityState={{ selected: language === code }}
                      onPress={() => selectLanguage(code)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.settingContent}>
                        <Text
                          style={[
                            styles.settingTitle,
                            language === code && { color: C.accent.primary },
                          ]}
                        >
                          {LANGUAGE_NAMES[code]}
                        </Text>
                      </View>
                      {language === code && <Check color={C.accent.primary} size={18} />}
                    </NightPress>
                  </React.Fragment>
                ))}
            </View>
          </View>

          {user && (
            <View style={styles.section}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionTitle}>{t('sectionDataPrivacy')}</Text>
              </View>
              <View style={styles.card}>
                {renderLink(
                  <Shield color={C.dark.textSecondary} size={18} />,
                  t('privacyGdpr'),
                  () => router.push('/privacy' as any),
                )}
                <View style={styles.rowDivider} />
                {renderLink(
                  isExporting ? (
                    <PulseDot />
                  ) : (
                    <Download color={C.dark.textSecondary} size={18} />
                  ),
                  isExporting ? t('exporting') : t('exportData'),
                  handleExportData,
                  { disabled: isExporting, right: <ChevronRight color={C.dark.textMuted} size={18} /> },
                )}
                <View style={styles.rowDivider} />
                <NightPress
                  style={styles.settingRow}
                  accessibilityRole="switch" accessibilityState={{ checked: locationConsent }}
                  onPress={() =>
                    locationConsent
                      ? handleToggleConsent('location')
                      : handleReenableConsent('location')
                  }
                  activeOpacity={0.7}
                >
                  <View style={styles.settingIconWrap}>
                    {locationConsent ? (
                      <ToggleRight color={C.accent.primary} size={22} />
                    ) : (
                      <ToggleLeft color={C.dark.textMuted} size={22} />
                    )}
                  </View>
                  <View style={styles.settingContent}>
                    <Text style={styles.settingTitle}>{t('locationConsent')}</Text>
                    <Text style={styles.settingSubtitle}>
                      {locationConsent
                        ? t('locationConsentOn')
                        : t('locationConsentOff')}
                    </Text>
                  </View>
                </NightPress>
                <View style={styles.rowDivider} />
                <NightPress
                  style={styles.settingRow}
                  accessibilityRole="switch" accessibilityState={{ checked: diagnosticConsent }}
                  onPress={() =>
                    diagnosticConsent
                      ? handleToggleConsent('diagnostic')
                      : handleReenableConsent('diagnostic')
                  }
                  activeOpacity={0.7}
                >
                  <View style={styles.settingIconWrap}>
                    {diagnosticConsent ? (
                      <ToggleRight color={C.accent.primary} size={22} />
                    ) : (
                      <ToggleLeft color={C.dark.textMuted} size={22} />
                    )}
                  </View>
                  <View style={styles.settingContent}>
                    <Text style={styles.settingTitle}>{t('diagnosticData')}</Text>
                    <Text style={styles.settingSubtitle}>
                      {diagnosticConsent
                        ? t('diagnosticOn')
                        : t('diagnosticOff')}
                    </Text>
                  </View>
                </NightPress>
              </View>
            </View>
          )}

          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>{t('sectionAbout')}</Text>
            </View>
            <View style={styles.card}>
              {renderLink(
                <FileText color={C.dark.textSecondary} size={18} />,
                t('termsOfService'),
                () => Linking.openURL(TERMS_URL),
              )}
              <View style={styles.rowDivider} />
              {renderLink(
                <Shield color={C.dark.textSecondary} size={18} />,
                t('privacyGdpr').replace(' (GDPR)', ''),
                () => router.push('/privacy' as any),
              )}
              <View style={styles.rowDivider} />
              {renderLink(
                <HelpCircle color={C.dark.textSecondary} size={18} />,
                t('contactSupport'),
                () => Linking.openURL(SUPPORT_URL),
              )}
            </View>
          </View>

          {user && (
            <View style={styles.section}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionTitle, { color: C.dark.textSecondary }]}>{t('sectionAccount')}</Text>
              </View>
              <View style={styles.card}>
                {renderLink(
                  <LogOut color={C.dark.textSecondary} size={18} />,
                  t('signOut'),
                  handleSignOut,
                )}
                <View style={styles.rowDivider} />
                {renderLink(
                  isDeleting ? (
                    <PulseDot />
                  ) : (
                    <Trash2 color={C.status.danger} size={18} />
                  ),
                  isDeleting ? t('deleting') : t('deleteAccount'),
                  handleDeleteAccount,
                  { danger: true, disabled: isDeleting },
                )}
              </View>
            </View>
          )}

          {!!Constants.expoConfig?.version && <Text style={styles.versionText}>Bounty v{Constants.expoConfig.version}</Text>}
          <View style={{ height: insets.bottom + 40 }} />
        </Animated.ScrollView>
        {notice && (
          <Modal transparent animationType="none" onRequestClose={() => respond(notice.actions.find(action => action.style === 'cancel') ?? (notice.actions.length === 1 ? notice.actions[0] : undefined))}>
            <Animated.View entering={reduced ? undefined : FadeIn.duration(230)} style={[styles.scrim, { paddingTop: insets.top + 20 }]}>
              <Animated.View key={notice.title} entering={reduced ? undefined : FadeInDown.springify().damping(22).stiffness(150)} style={styles.sheet}>
                <ScrollView contentContainerStyle={{ padding: 24, paddingBottom: insets.bottom + 16 }}>
                  <Text style={styles.sheetTitle} accessibilityRole="header">{notice.title}</Text>
                  <Text style={styles.message}>{notice.message}</Text>
                  {notice.actions.map(action => (
                    <NightPress key={action.text} onPress={() => respond(action)} style={styles.sheetAction}>
                      <Text style={[styles.settingTitle, action.style === 'destructive' ? styles.settingTitleDanger : { color: C.accent.primary }]}>{action.text}</Text>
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

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.dark.background,
  },
  art: { position: 'absolute', width: '100%', height: 320, opacity: 0.16 },
  gradient: { position: 'absolute', width: '100%', height: 320 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { maxHeight: '100%', width: '100%', maxWidth: 570, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: C.dark.surface, overflow: 'hidden', borderTopColor: C.dark.borderLight, borderTopWidth: StyleSheet.hairlineWidth },
  sheetTitle: { fontSize: 19, fontWeight: '500', color: C.dark.text, marginBottom: 10 },
  message: { fontSize: 15, color: C.dark.textSecondary, lineHeight: 23, marginBottom: 24 },
  sheetAction: { alignItems: 'center', paddingVertical: 17, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.dark.borderLight },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.dark.border,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontSize: 13,
    letterSpacing: 2,
    textTransform: 'uppercase',
    fontWeight: '500',
    color: C.dark.text,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 44,
  },
  scrollContent: {
    padding: 24, width: '100%', maxWidth: 570, alignSelf: 'center',
  },
  section: {
    marginBottom: 28,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 5,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '500',
    color: C.dark.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 2,
  },
  card: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.dark.border,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    minHeight: 54,
    gap: 16,
  },
  settingRowDisabled: {
    opacity: 0.5,
  },
  settingIconWrap: {
    width: 22,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingContent: {
    flex: 1,
  },
  settingTitle: {
    fontSize: 16,
    fontWeight: '400',
    color: C.dark.text,
  },
  settingTitleDanger: {
    color: C.status.danger,
  },
  settingSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: C.dark.textMuted,
    marginTop: 4,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: C.dark.border,
    marginLeft: 38,
  },
  versionText: {
    fontSize: 12,
    color: C.dark.textMuted,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 12,
  },
});
