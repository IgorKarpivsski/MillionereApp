import type { Reward } from '@fm/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { AppText, StickerButton, useToast } from '@/design-system/components';
import { haptic } from '@/design-system/feedback/haptics';
import { useReducedMotion } from '@/design-system/feedback/reducedMotion';
import { playSound } from '@/design-system/feedback/sound';
import { colors, palette, radius, space } from '@/design-system/tokens';
import { useAuth } from '@/features/auth/AuthProvider';
import { rpc } from '@/features/profile/api';
import { useSettingsStore } from '@/features/settings/store';
import { useTourStore } from '@/features/tour/Tour';
import { useGenderPromptPending } from '@/features/profile/gender';
import { fmt, strings } from '@/lib/i18n';
import { useRefreshEconomy } from './hooks';
import { RewardIcon, rewardLabel } from './rewards';

export interface LoginState {
  days: Reward[];
  day: number;
  claimable: boolean;
}
interface ClaimResult {
  day: number;
  reward: Reward;
  streak?: number;
  milestone?: Reward[];
  lucky?: Reward | null;
}

/** The big days of the month (0-based): 7, 14, 21 and 30. */
export const BIG_DAYS = [6, 13, 20, 29];
const t = strings.login;

/** Today's date in Israel (YYYY-MM-DD); close enough for "once a day". */
export function israelDay(): string {
  return new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
}

export function useLoginCalendar() {
  const { session } = useAuth();
  return useQuery({
    queryKey: ['login-calendar'],
    queryFn: () => rpc('login_state', undefined, (x) => x as LoginState),
    enabled: !!session,
    staleTime: 60_000,
  });
}

/** Today's cell pulses, so the eye lands on it. */
function Pulse({ off }: { off: boolean }) {
  const v = useSharedValue(0);
  useEffect(() => {
    if (off) return;
    v.value = withRepeat(
      withTiming(1, { duration: 800, easing: Easing.inOut(Easing.quad) }),
      -1,
      true,
    );
  }, [off, v]);
  const style = useAnimatedStyle(() => ({ opacity: 0.25 + 0.55 * v.value }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.pulse, style]} />
  );
}

/** The 30-day gift calendar. Missing a day never resets it: the next gift simply waits. */
export function MonthCalendarModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = useRefreshEconomy();
  const reduced = useReducedMotion();
  const { data } = useLoginCalendar();
  const [busy, setBusy] = useState(false);
  const { data: streak } = useQuery({
    queryKey: ['streak'],
    queryFn: () => rpc('streak_state', undefined, (x) => x as { streak: number }),
    enabled: visible,
    staleTime: 60_000,
  });

  const claim = async () => {
    setBusy(true);
    try {
      const r = await rpc('login_claim', undefined, (x) => x as ClaimResult);
      haptic('success');
      const big = BIG_DAYS.includes(r.day) || !!r.milestone?.length;
      playSound(big ? 'level_up' : 'coins');
      toast(fmt(t.got, { label: rewardLabel(r.reward) }), 'success');
      if (r.milestone?.length)
        toast(fmt(strings.streak.milestoneGot, { n: r.streak ?? 0 }), 'success');
      if (r.lucky) toast(fmt(strings.streak.lucky, { label: rewardLabel(r.lucky) }), 'success');
      refresh();
      void qc.invalidateQueries({ queryKey: ['login-calendar'] });
      void qc.invalidateQueries({ queryKey: ['streak'] });
      onClose();
    } catch {
      toast(strings.errors.generic, 'error');
      void qc.invalidateQueries({ queryKey: ['login-calendar'] });
    } finally {
      setBusy(false);
    }
  };

  // One smooth fade-and-settle, started only once the window has its final size: a springy zoom
  // (or a first frame laid out before the status bar is accounted for) read as a jump.
  const shown = useSharedValue(0);
  const open = visible && !!data;
  useEffect(() => {
    if (!open) shown.value = 0;
  }, [open, shown]);
  const onLayout = () => {
    if (shown.value > 0) return;
    shown.value = reduced
      ? 1
      : withDelay(40, withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) }));
  };
  const scrimStyle = useAnimatedStyle(() => ({ opacity: shown.value }));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: 16 * (1 - shown.value) }, { scale: 0.97 + 0.03 * shown.value }],
  }));

  return (
    <Modal
      visible={open}
      transparent
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <Animated.View style={[styles.scrim, scrimStyle]} onLayout={onLayout}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t.close}
        />
        {data ? (
          <Animated.View style={[styles.card, cardStyle]} accessibilityViewIsModal>
            <LinearGradient
              colors={['#2A1870', '#160C40']}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.head}>
              <View style={styles.flex}>
                <AppText variant="title">{`🎁 ${t.title}`}</AppText>
                <AppText variant="caption" color={colors.textMuted}>
                  {t.body}
                </AppText>
              </View>
              <Pressable
                onPress={onClose}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={t.close}
                style={styles.x}
              >
                <AppText variant="label">✕</AppText>
              </Pressable>
            </View>
            <View style={styles.grid}>
              {data.days.map((r, i) => {
                const done = i < data.day || (i === data.day && !data.claimable);
                const today = i === data.day && data.claimable;
                const big = BIG_DAYS.includes(i);
                return (
                  <View
                    key={i}
                    style={[
                      styles.day,
                      big && styles.dayBig,
                      done && styles.dayDone,
                      today && styles.dayToday,
                    ]}
                    accessible
                    accessibilityLabel={`${fmt(t.day, { n: i + 1 })}: ${rewardLabel(r)}${done ? `, ${t.taken}` : today ? `, ${t.today}` : big ? `, ${t.bigDay}` : ''}`}
                  >
                    {today ? <Pulse off={reduced} /> : null}
                    <AppText style={[styles.num, today && styles.numToday]}>
                      {String(i + 1)}
                    </AppText>
                    <RewardIcon r={r} size={big ? 30 : 24} />
                    {done ? (
                      <View style={styles.check}>
                        <AppText style={styles.checkText}>✓</AppText>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
            {data.claimable ? (
              <StickerButton
                label={fmt(t.claimShort, { label: rewardLabel(data.days[data.day]!) })}
                icon="gift"
                tone="prize"
                size="lg"
                fullWidth
                loading={busy}
                onPress={() => void claim()}
              />
            ) : (
              <AppText variant="label" align="center" color={colors.led}>
                {t.takenToday}
              </AppText>
            )}
            <Pressable
              onPress={() => {
                onClose();
                router.push('/streak');
              }}
              accessibilityRole="button"
              style={styles.streak}
            >
              <AppText variant="caption" style={styles.bold}>
                {`🔥 ${fmt(t.streakLine, { n: streak?.streak ?? 0 })}`}
              </AppText>
              <AppText
                variant="caption"
                color={colors.textDim}
                style={styles.flex}
                numberOfLines={1}
              >
                {t.hint}
              </AppText>
            </Pressable>
          </Animated.View>
        ) : null}
      </Animated.View>
    </Modal>
  );
}

/**
 * Pops the calendar up by itself once a day while today's gift is waiting: only on a focused home
 * screen, after the first-run screens and the guided tour, and never over the tour.
 */
export function CalendarAutoPopup({ open, onOpen }: { open: boolean; onOpen: () => void }) {
  const { data } = useLoginCalendar();
  const onboarded = useSettingsStore((s) => s.onboarded);
  const tourDone = useSettingsStore((s) => s.tourDone);
  const seen = useSettingsStore((s) => s.calendarDay);
  const touring = useTourStore((s) => s.session !== null);
  // after a game the "boy or girl?" sheet may be up: never open on top of it
  const seenModes = useSettingsStore((s) => s.seenModes.length);
  const genderPending = useGenderPromptPending() && seenModes > 0;
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const today = israelDay();
  const due =
    !!data?.claimable &&
    onboarded &&
    tourDone &&
    !touring &&
    !genderPending &&
    focused &&
    !open &&
    seen !== today;
  useEffect(() => {
    if (!due) return;
    const id = setTimeout(() => {
      useSettingsStore.getState().set({ calendarDay: today });
      onOpen();
    }, 900);
    return () => clearTimeout(id);
  }, [due, today, onOpen]);
  return null;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontFamily: 'IBMPlexSansHebrew_700Bold' },
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.md,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.sheet,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: colors.led,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  x: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  day: {
    width: '18.2%',
    aspectRatio: 1,
    maxHeight: 64,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.16)',
    overflow: 'hidden',
  },
  dayBig: { backgroundColor: 'rgba(255,176,0,0.18)', borderColor: colors.led, borderWidth: 2 },
  dayDone: { opacity: 0.4 },
  dayToday: { backgroundColor: colors.led, borderColor: palette.chalk, borderWidth: 2.5 },
  pulse: { backgroundColor: '#FFF3C4', borderRadius: 12 },
  num: {
    position: 'absolute',
    top: 2,
    start: 5,
    fontSize: 10,
    lineHeight: 12,
    fontFamily: 'IBMPlexSansHebrew_700Bold',
    color: colors.textMuted,
  },
  numToday: { color: colors.textOnBright },
  check: {
    position: 'absolute',
    bottom: 2,
    end: 3,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkText: {
    fontSize: 10,
    lineHeight: 12,
    color: '#fff',
    fontFamily: 'IBMPlexSansHebrew_700Bold',
  },
  streak: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 4 },
});
