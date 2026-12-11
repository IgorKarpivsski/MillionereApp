import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/TopBar';
import { AppText, BottomSheet, Icon, Screen, Sloth } from '@/design-system/components';
import { useReducedMotion } from '@/design-system/feedback/reducedMotion';
import { space } from '@/design-system/tokens';
import { usePlaySession } from '@/features/engage/EnergySheet';
import {
  CalendarAutoPopup,
  MonthCalendarModal,
  useLoginCalendar,
} from '@/features/engage/LoginCalendar';
import { type BubbleDef, useRewardBubbles } from '@/features/home/RewardBubbles';
import {
  BoltIcon,
  HomeBackdrop,
  HouseIcon,
  ModeButton,
  PlayButton,
  Raised,
  Tile,
} from '@/features/home/HomeKit';
import { INK } from '@/components/TabBar';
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
/** One rail tile with its drop, its label, and the gap under it. */
const SLOT = 100;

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
    <Pressable
      onPress={() => setI((x) => (x + 1) % lines.length)}
      accessibilityRole="button"
      accessibilityLabel={`${line}. ${h.tipA11y}`}
      style={styles.slothWrap}
    >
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
    ? [...missions.missions, ...(missions.week?.missions ?? [])].filter(
        (m) => !m.claimed && m.progress >= m.target,
      ).length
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
  return [calendar, missionsB, ...rest, invite, friends].map((b) => ({
    ...b,
    colors: TILE_COLORS[b.key] ?? b.colors,
  }));
}

/** Tile colors from the approved home design. */
const TILE_COLORS: Record<string, [string, string]> = {
  calendar: ['#FF8A5C', '#E2401F'],
  wheel: ['#4FD1FF', '#1C82D6'],
  missions: ['#5BE08A', '#1E9E52'],
  packs: ['#B07BFF', '#6A35E0'],
  freepack: ['#5BE08A', '#14A3B8'],
  welcome: ['#FFD45C', '#F29000'],
  pass: ['#B07BFF', '#6A35E0'],
  invite: ['#FFD45C', '#F29000'],
  friends: ['#FF8AC8', '#D63C8A'],
};

/** The two side rails: as many bubbles as fit, prizes ready to collect first. */
function Rails({
  items,
  height,
  center,
}: {
  items: BubbleDef[];
  height: number;
  center: ReactNode;
}) {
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
          <Tile key={b.key} b={b} index={i * 2} />
        ))}
      </TourTarget>
      <View style={styles.center}>{center}</View>
      <View style={styles.col}>
        {end.map((b, i) => (
          <Tile key={b.key} b={b} index={i * 2 + 1} />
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
    <View style={styles.ribbonRow}>
      <Raised h={4} radius={10}>
        <Pressable
          onPress={() => router.push('/event')}
          accessibilityRole="button"
          accessibilityLabel={fmt(strings.teen.eventTitle, { world: w.name })}
          style={({ pressed }) => [styles.ribbon, pressed && styles.pressed]}
        >
          <LinearGradient colors={['#3C8CFF', '#1F5BD6']} style={StyleSheet.absoluteFill} />
          <AppText variant="label" style={styles.ribbonText} numberOfLines={1}>
            {`✨ ${fmt(h.eventRibbon, { world: w.name, mult: data.coins_mult })}`}
          </AppText>
        </Pressable>
      </Raised>
    </View>
  );
}

/** The stage: the sloth in the middle and the tile rails on both sides (the picture is the screen's backdrop). */
function Stage({
  openCalendar,
  openMissions,
}: {
  openCalendar: () => void;
  openMissions: () => void;
}) {
  const items = useRail(openCalendar, openMissions);
  const [height, setHeight] = useState(0);
  const slothSize = Math.max(90, Math.min(180, height * 0.45));
  return (
    <View style={styles.stage} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {height > 0 ? (
        <Rails items={items} height={height} center={<StageSloth size={slothSize} />} />
      ) : null}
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
  const [calendar, setCalendar] = useState(false);
  const [missions, setMissions] = useState(false);
  const openCalendar = useCallback(() => setCalendar(true), []);
  const openMissions = useCallback(() => setMissions(true), []);
  return (
    <Screen header={<TopBar />} scroll={false} backdrop={<HomeBackdrop />}>
      <NewbieBanner />
      <EventRibbon />
      <Stage openCalendar={openCalendar} openMissions={openMissions} />
      <TourTarget id="play" style={styles.stretch}>
        <PlayButton title={h.playCta} subtitle={h.playSub} onPress={() => play('mix')} />
      </TourTarget>
      <View style={styles.row}>
        <TourTarget id="modes" style={styles.flex}>
          <ModeButton
            label={h.allGames}
            colors={['#4FD1FF', '#1C82D6']}
            shadow="#0B4A80"
            icon={<BoltIcon />}
            onPress={() => router.push('/(tabs)/play')}
          />
        </TourTarget>
        <ModeButton
          label={h.familyRoom}
          colors={['#FF8AC8', '#D63C8A']}
          shadow="#7A1B4C"
          icon={<HouseIcon />}
          onPress={() => router.push('/family')}
        />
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
  pressed: { transform: [{ scale: 0.97 }] },
  row: { flexDirection: 'row', gap: space.sm },
  ribbonRow: { alignItems: 'center' },
  ribbon: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 22,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 2.5,
    borderColor: INK,
  },
  ribbonText: {
    fontFamily: 'IBMPlexSansHebrew_700Bold',
    color: '#FFFFFF',
    textShadowColor: '#12307A',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 1,
  },
  stage: { flex: 1, minHeight: 200 },
  rails: { flex: 1, flexDirection: 'row', alignItems: 'stretch' },
  col: { width: 74, alignItems: 'center', justifyContent: 'flex-start', gap: 14, paddingTop: 4 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  slothWrap: { alignSelf: 'stretch', alignItems: 'center' },
  sheetScroll: { maxHeight: 520 },
});
