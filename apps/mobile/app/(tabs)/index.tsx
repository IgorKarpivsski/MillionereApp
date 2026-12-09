import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { TopBar } from '@/components/TopBar';
import { AppText, BottomSheet, Icon, Screen, Sloth, StickerButton } from '@/design-system/components';
import { useReducedMotion } from '@/design-system/feedback/reducedMotion';
import { colors, space } from '@/design-system/tokens';
import { STAGE_IMAGE } from '@/features/collection/PackArt';
import { usePlaySession } from '@/features/engage/EnergySheet';
import { CalendarAutoPopup, MonthCalendarModal, useLoginCalendar } from '@/features/engage/LoginCalendar';
import { Bubble, type BubbleDef, useRewardBubbles } from '@/features/home/RewardBubbles';
import { useMyState } from '@/features/profile/hooks';
import { useUnreadTotal } from '@/features/social/hooks';
import { useMissions, useEvent } from '@/features/teen/api';
import { MissionsCard, NewbieBanner } from '@/features/teen/HomeCards';
import { TourTarget, useTourStore } from '@/features/tour/Tour';
import { useSettingsStore } from '@/features/settings/store';
import { useWorldsConfig, worldBySlug } from '@/features/worlds/api';
import { fmt, gx, strings } from '@/lib/i18n';
import { GenderPrompt } from '@/features/profile/gender';
import { showName } from '@/lib/names';

const t = strings.modes;
const h = strings.home;
/** One rail bubble with its label, and the gap under it. */
const SLOT = 86;

/** The one button that matters on the home screen breathes gently, and a shine sweeps over it. */
function Breathe({ off, children }: { off: boolean; children: ReactNode }) {
  const v = useSharedValue(0);
  const shine = useSharedValue(-1);
  useEffect(() => {
    if (off) return;
    v.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }), -1, true);
    shine.value = withRepeat(withSequence(withTiming(-1, { duration: 0 }), withDelay(1800, withTiming(1.4, { duration: 900, easing: Easing.out(Easing.quad) }))), -1);
    return () => {
      cancelAnimation(v);
      cancelAnimation(shine);
    };
  }, [off, v, shine]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1 + v.value * 0.035 }] }));
  const sweep = useAnimatedStyle(() => ({ transform: [{ translateX: shine.value * 260 }, { rotate: '20deg' }] }));
  return (
    <Animated.View style={[styles.stretch, style]}>
      {children}
      {off ? null : (
        <View pointerEvents="none" style={styles.shineClip}>
          <Animated.View style={[styles.shineBar, sweep]} />
        </View>
      )}
    </Animated.View>
  );
}

/** Spotlight beams sway over the stage, and a few sparkles twinkle. */
function StageLights({ off }: { off: boolean }) {
  const a = useSharedValue(0);
  useEffect(() => {
    if (off) return;
    a.value = withRepeat(withTiming(1, { duration: 3600, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(a);
  }, [off, a]);
  const left = useAnimatedStyle(() => ({ opacity: 0.18 + 0.14 * a.value, transform: [{ rotate: `${-18 + 10 * a.value}deg` }] }));
  const right = useAnimatedStyle(() => ({ opacity: 0.32 - 0.14 * a.value, transform: [{ rotate: `${18 - 10 * a.value}deg` }] }));
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.beam, styles.beamLeft, left]}>
        <LinearGradient colors={['rgba(255,236,170,0.9)', 'rgba(255,236,170,0)']} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <Animated.View style={[styles.beam, styles.beamRight, right]}>
        <LinearGradient colors={['rgba(190,170,255,0.9)', 'rgba(190,170,255,0)']} style={StyleSheet.absoluteFill} />
      </Animated.View>
      {off ? null : SPARKS.map((p, i) => <Spark key={i} {...p} index={i} />)}
    </View>
  );
}

const SPARKS = [
  { top: '12%', left: '30%', size: 14 },
  { top: '22%', left: '66%', size: 10 },
  { top: '48%', left: '24%', size: 9 },
  { top: '8%', left: '52%', size: 11 },
  { top: '38%', left: '74%', size: 13 },
] as const;

function Spark({ top, left, size, index }: { top: string; left: string; size: number; index: number }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withDelay(index * 520, withRepeat(withSequence(withTiming(1, { duration: 700 }), withTiming(0, { duration: 900 }), withTiming(0, { duration: 1200 })), -1));
    return () => cancelAnimation(v);
  }, [v, index]);
  const style = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ scale: 0.5 + v.value * 0.7 }, { rotate: `${v.value * 45}deg` }] }));
  return (
    <Animated.Text style={[styles.spark, { top: top as `${number}%`, left: left as `${number}%`, fontSize: size }, style]}>
      ✦
    </Animated.Text>
  );
}

/** The sloth on the podium, with a game tip (a new one every few seconds, or on tap). */
function StageSloth({ size }: { size: number }) {
  const { data } = useMyState();
  const name = showName(data?.profile.username) ?? '';
  const gender = data?.profile.gender;
  const reduced = useReducedMotion();
  // first a hello, then tips; a different start each time the app opens
  const lines = useMemo(() => {
    const hello = t.slothHello[Math.floor(Math.random() * t.slothHello.length)]!;
    const start = Math.floor(Math.random() * h.tips.length);
    const tips = [...h.tips.slice(start), ...h.tips.slice(0, start)];
    return [name ? fmt(hello, { name }) : t.slothHello[2]!, ...tips];
  }, [name]);
  const [i, setI] = useState(0);
  // the tip stays put during the guided tour, so nothing moves while spotlit
  const touring = useTourStore((st) => st.session !== null);
  useEffect(() => {
    if (reduced || touring) return;
    const id = setInterval(() => setI((x) => (x + 1) % lines.length), 7000);
    return () => clearInterval(id);
  }, [lines.length, reduced, touring]);
  const line = gx(lines[i % lines.length]!, gender);
  return (
    <Pressable onPress={() => setI((x) => (x + 1) % lines.length)} accessibilityRole="button" accessibilityLabel={`${line}. ${h.tipA11y}`} style={styles.slothWrap}>
      <Sloth size={size} say={line} />
    </Pressable>
  );
}

/** Every prize, gift and shortcut on the stage's two side rails. */
function useRail(openCalendar: () => void, openMissions: () => void): BubbleDef[] {
  const bubbles = useRewardBubbles();
  const { data: cal } = useLoginCalendar();
  const { data: missions } = useMissions();
  const unread = useUnreadTotal();
  const missionsReady = missions
    ? [...missions.missions, ...(missions.week?.missions ?? [])].filter((m) => !m.claimed && m.progress >= m.target).length
    : 0;
  const calendar: BubbleDef = {
    key: 'calendar',
    label: h.railCalendar,
    colors: ['#FFC93C', '#FF7A2F'],
    icon: <Icon name="daily" size={36} />,
    ready: !!cal?.claimable,
    badge: cal ? fmt(strings.bubbles.day, { n: cal.day + 1 }) : undefined,
    onPress: openCalendar,
  };
  const missionsB: BubbleDef = {
    key: 'missions',
    label: h.railMissions,
    colors: ['#6A5CFF', '#3B2A8F'],
    icon: <Icon name="trophy" size={34} />,
    ready: missionsReady > 0,
    badge: missionsReady > 0 ? String(missionsReady) : undefined,
    onPress: openMissions,
  };
  const invite: BubbleDef = {
    key: 'invite',
    label: h.railInvite,
    colors: ['#FF6FB5', '#FF9F43'],
    icon: <Icon name="gift" size={34} />,
    ready: false,
    onPress: () => router.push('/invite'),
  };
  const friends: BubbleDef = {
    key: 'friends',
    label: h.railFriends,
    colors: ['#14A3B8', '#2F5FD0'],
    icon: <Icon name="friends" size={34} />,
    ready: unread > 0,
    badge: unread > 0 ? String(unread) : undefined,
    onPress: () => router.push('/friends'),
  };
  // the old one-tap daily gift is now the calendar
  const rest = bubbles.filter((b) => b.key !== 'login');
  return [calendar, missionsB, ...rest, invite, friends];
}

/** The two side rails: as many bubbles as fit, prizes ready to collect first. */
function Rails({ items, height, center }: { items: BubbleDef[]; height: number; center: ReactNode }) {
  const perCol = Math.max(2, Math.floor(height / SLOT));
  // keep the original order, but when space runs out drop what has nothing waiting first
  const keep = new Set(
    [...items]
      .map((b, i) => ({ b, i }))
      .sort((x, y) => Number(y.b.ready) - Number(x.b.ready) || x.i - y.i)
      .slice(0, perCol * 2)
      .map((x) => x.b.key),
  );
  const shown = items.filter((b) => keep.has(b.key));
  const start = shown.filter((_, i) => i % 2 === 0);
  const end = shown.filter((_, i) => i % 2 === 1);
  return (
    <View style={styles.rails}>
      <TourTarget id="bubbles" style={styles.col}>
        {start.map((b, i) => (
          <Bubble key={b.key} b={b} index={i * 2} />
        ))}
      </TourTarget>
      <View style={styles.center}>{center}</View>
      <View style={styles.col}>
        {end.map((b, i) => (
          <Bubble key={b.key} b={b} index={i * 2 + 1} />
        ))}
      </View>
    </View>
  );
}

/** This week's themed world, as a thin ribbon over the stage. */
function EventRibbon() {
  const { data } = useEvent();
  const worlds = useWorldsConfig();
  if (!data?.active) return null;
  const w = worldBySlug(worlds, data.world);
  return (
    <Pressable
      onPress={() => router.push('/event')}
      accessibilityRole="button"
      accessibilityLabel={fmt(strings.teen.eventTitle, { world: w.name })}
      style={({ pressed }) => [styles.ribbon, pressed && styles.pressed]}
    >
      <LinearGradient colors={['#FFB000', w.color, '#4B2A8A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      <AppText variant="label" style={styles.bold} numberOfLines={1}>
        {`✨ ${fmt(h.eventRibbon, { world: w.name, mult: data.coins_mult })}`}
      </AppText>
    </Pressable>
  );
}

/** The stage: background, lights, the sloth in the middle and the rails on both sides. */
function Stage({ openCalendar, openMissions }: { openCalendar: () => void; openMissions: () => void }) {
  const reduced = useReducedMotion();
  const items = useRail(openCalendar, openMissions);
  const [height, setHeight] = useState(0);
  const slothSize = Math.max(90, Math.min(170, height * 0.42));
  return (
    <View style={styles.stage} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      <Image source={STAGE_IMAGE} style={styles.stageImg} resizeMode="cover" />
      <LinearGradient colors={['rgba(13,8,40,0.55)', 'rgba(13,8,40,0)', 'rgba(13,8,40,0.65)']} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
      <StageLights off={reduced} />
      {height > 0 ? <Rails items={items} height={height - space.md} center={<StageSloth size={slothSize} />} /> : null}
    </View>
  );
}

/** First launch only: the sloth introduces himself and walks the new player around. */
function FirstTour() {
  const { data } = useMyState();
  const onboarded = useSettingsStore((s) => s.onboarded);
  const tourDone = useSettingsStore((s) => s.tourDone);
  const set = useSettingsStore((s) => s.set);
  const start = useTourStore((s) => s.start);
  const stop = useTourStore((s) => s.stop);
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const name = showName(data?.profile.username);
  const gender = data?.profile.gender;
  // (no waiting for a gender answer: the gender prompt itself waits for the tour, so a player
  // who skipped "about me" would never get either)
  useEffect(() => {
    if (!name || !onboarded || tourDone || !focused) return;
    // let the screen lay out (and the targets measure) before dimming it
    const id = setTimeout(() => start(name, gender, () => set({ tourDone: true })), 1400);
    return () => {
      clearTimeout(id);
      stop();
    };
  }, [name, gender, onboarded, tourDone, focused, start, stop, set]);
  return null;
}

/** Ask existing players whether they're a boy or a girl (once, after onboarding). */
function GenderPromptGate() {
  const onboarded = useSettingsStore((s) => s.onboarded);
  const tourDone = useSettingsStore((s) => s.tourDone);
  const seenModes = useSettingsStore((s) => s.seenModes);
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  // not over the tour, and not before the first game: let new players play first
  return <GenderPrompt enabled={onboarded && tourDone && seenModes.length > 0 && focused} />;
}

/** Home fits one screen: the stage with its rails, then the big play button and the ways in. */
export default function HomeScreen() {
  const play = usePlaySession();
  const reduced = useReducedMotion();
  const [calendar, setCalendar] = useState(false);
  const [missions, setMissions] = useState(false);
  const openCalendar = useCallback(() => setCalendar(true), []);
  const openMissions = useCallback(() => setMissions(true), []);
  return (
    <Screen header={<TopBar />} scroll={false}>
      <NewbieBanner />
      <EventRibbon />
      <Stage openCalendar={openCalendar} openMissions={openMissions} />
      <TourTarget id="play" style={styles.stretch}>
        <Breathe off={reduced}>
          <StickerButton label={h.playCta} icon="play" size="lg" tone="prize" fullWidth onPress={() => play('mix')} />
        </Breathe>
      </TourTarget>
      <View style={styles.row}>
        <TourTarget id="modes" style={styles.flex}>
          <StickerButton label={h.allGames} icon="game-controller" tone="outline" size="sm" fullWidth onPress={() => router.push('/(tabs)/play')} />
        </TourTarget>
        <View style={styles.flex}>
          <StickerButton label={h.familyRoom} icon="people" tone="outline" size="sm" fullWidth onPress={() => router.push('/family')} />
        </View>
      </View>
      <MonthCalendarModal visible={calendar} onClose={() => setCalendar(false)} />
      <BottomSheet visible={missions} onClose={() => setMissions(false)} title={h.missionsTitle}>
        <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
          <MissionsCard />
        </ScrollView>
      </BottomSheet>
      <CalendarAutoPopup open={calendar} onOpen={openCalendar} />
      <FirstTour />
      <GenderPromptGate />
    </Screen>
  );
}

const styles = StyleSheet.create({
  stretch: { alignSelf: 'stretch' },
  flex: { flex: 1 },
  bold: { fontFamily: 'IBMPlexSansHebrew_700Bold' },
  pressed: { transform: [{ scale: 0.97 }] },
  row: { flexDirection: 'row', gap: space.sm },
  ribbon: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: space.md,
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255,243,196,0.7)',
  },
  stage: {
    flex: 1,
    minHeight: 200,
    borderRadius: 26,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(255,214,140,0.45)',
    backgroundColor: '#1A0F4A',
  },
  stageImg: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  beam: { position: 'absolute', top: -40, width: 110, height: '120%', borderBottomLeftRadius: 80, borderBottomRightRadius: 80 },
  beamLeft: { left: '18%' },
  beamRight: { right: '18%' },
  spark: { position: 'absolute', color: '#FFF3C4' },
  rails: { flex: 1, flexDirection: 'row', alignItems: 'stretch', paddingVertical: space.sm, paddingHorizontal: 2 },
  col: { width: 76, alignItems: 'center', justifyContent: 'space-evenly' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  slothWrap: { alignSelf: 'stretch', alignItems: 'center' },
  shineClip: { ...StyleSheet.absoluteFillObject, overflow: 'hidden', borderRadius: 999 },
  shineBar: { position: 'absolute', top: -20, bottom: -20, left: '45%', width: 36, backgroundColor: 'rgba(255,255,255,0.35)' },
  sheetScroll: { maxHeight: 520 },
});
