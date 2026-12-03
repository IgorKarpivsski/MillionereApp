import { Ionicons } from '@expo/vector-icons';
import type { ReportReason, Reward } from '@fm/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { maybeAskForRating } from '@/features/engage/RatePrompt';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  ZoomIn,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  appAlert,
  AppText,
  BottomSheet,
  Card,
  Confetti,
  EmptyState,
  Led,
  SparkBurst,
  StickerButton,
  useToast,
  Backdrop,
} from '@/design-system/components';
import { haptic } from '@/design-system/feedback/haptics';
import { useReducedMotion } from '@/design-system/feedback/reducedMotion';
import { playSound, preloadSounds } from '@/design-system/feedback/sound';
import { colors, palette, radius, space } from '@/design-system/tokens';
import { useEnergySheet } from '@/features/engage/EnergySheet';
import { useEnergy } from '@/features/engage/hooks';
import { TomorrowCard } from '@/features/engage/TomorrowCard';
import { quizApi } from '@/features/quiz/api';
import { PhotoCredits, QuestionImageView } from '@/features/quiz/QuestionImage';
import { AnswerTile, type AnswerState } from '@/features/quiz/ui';
import { askForRemindersOnce } from '@/features/reminders/useReminders';
import { markModeSeen, useSettingsStore } from '@/features/settings/store';
import { useAdReward, useStore } from '@/features/store/hooks';
import { gameFinished } from '@/features/store/interstitial';
import { ArmedChips, SessionTools, type FriendPick } from '@/features/boosts/SessionTools';
import { boostsApi, useBoosts } from '@/features/boosts/api';
import { BoostIcon } from '@/features/boosts/meta';
import { requestId } from '@/features/collection/api';
import { queryKeys } from '@/lib/queryClient';
import { useQueryClient } from '@tanstack/react-query';
import { championLevels, levelLabel, useWorldsConfig, worldBySlug } from '@/features/worlds/api';
import { useSession, type SessionState } from '@/features/worlds/useSession';
import { WorldBadge } from '@/features/worlds/WorldBadge';
import { ComboFlame, MidChest, RunCoins, RunLadder, SlothCheer } from '@/features/worlds/RunJuice';
import { useFly } from '@/features/home/RewardFly';
import { XpGain } from '@/features/profile/XpBar';
import { useMyState } from '@/features/profile/hooks';
import { shade } from '@/features/worlds/worldArt';
import { formatNumber, ltr } from '@/lib/format';
import { goHome } from '@/lib/goHome';
import { ShareResultButton } from '@/features/teen/ShareResult';
import { PerfectPrize, PostGameRank } from '@/features/teen/PostGame';
import { InviteNudge } from '@/features/referral/InviteNudge';
import { fmt, strings } from '@/lib/i18n';

const t = strings.session;
const REPORT_REASONS: ReportReason[] = ['wrong_answer', 'typo', 'unclear', 'other'];
const STARS_AT = [6, 8, 10];

/* ------------------------------------------------------------------ */
/* Clock: a shrinking bar                                              */
/* ------------------------------------------------------------------ */

function useSecondsLeft(deadlineAt: number | null, running: boolean, onZero: () => void): number {
  const calc = () => (deadlineAt ? Math.max(0, Math.ceil((deadlineAt - Date.now()) / 1000)) : 0);
  const [secs, setSecs] = useState(calc);
  const fired = useRef(false);
  const last = useRef(secs);
  useEffect(() => {
    fired.current = false;
    setSecs(calc());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadlineAt]);
  useEffect(() => {
    if (!running || !deadlineAt) return;
    const id = setInterval(() => {
      const v = calc();
      if (v !== last.current) {
        last.current = v;
        setSecs(v);
        if (v > 0 && v <= 5) {
          playSound('tick');
          haptic('select');
        }
      }
      if (v === 0 && !fired.current) {
        fired.current = true;
        onZero();
      }
    }, 200);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, deadlineAt, onZero]);
  return secs;
}

function TimerBar({
  deadlineAt,
  total,
  running,
  color,
}: {
  deadlineAt: number | null;
  total: number;
  running: boolean;
  color: string;
}) {
  const w = useSharedValue(1);
  useEffect(() => {
    if (!deadlineAt) return;
    const left = Math.max(0, deadlineAt - Date.now());
    w.value = Math.min(1, left / (total * 1000));
    if (running) w.value = withTiming(0, { duration: left, easing: Easing.linear });
  }, [deadlineAt, running, total, w]);
  const style = useAnimatedStyle(() => ({ width: `${w.value * 100}%` }));
  return (
    <View style={styles.timerTrack}>
      <Animated.View style={[styles.timerFill, { backgroundColor: color }, style]} />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Result                                                              */
/* ------------------------------------------------------------------ */

function BigStar({ lit, delay, size }: { lit: boolean; delay: number; size: number }) {
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!lit) return;
    const id = setTimeout(() => {
      playSound('answer_correct');
      haptic('success');
    }, delay + 150);
    return () => clearTimeout(id);
  }, [lit, delay]);
  return (
    <Animated.View entering={reduced ? undefined : ZoomIn.delay(delay).springify().damping(8)}>
      {lit ? (
        <SparkBurst
          count={9}
          radius={size * 1.1}
          delay={delay + 120}
          colorsList={['#FFC93C', '#FFFFFF', '#FFE08A']}
        />
      ) : null}
      <Ionicons name="star" size={size} color={lit ? colors.led : palette.night600} />
    </Animated.View>
  );
}

/** A failed level: a heart buys a few more questions instead of starting over. */
function ContinueOffer({ hearts, onContinue }: { hearts: number; onContinue: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data: boostState } = useBoosts();
  const [busy, setBusy] = useState(false);
  const price = boostState?.prices.heart ?? 150;
  const have = boostState?.counts.heart ?? hearts;
  return (
    <View style={styles.continueBox}>
      <BoostIcon boost="heart" size={46} count={have} />
      <View style={styles.flex}>
        <StickerButton
          label={have > 0 ? strings.heart.continue : fmt(strings.heart.buyContinue, { n: price })}
          tone="danger"
          fullWidth
          loading={busy}
          onPress={async () => {
            if (have < 1) {
              setBusy(true);
              try {
                await boostsApi.buy('heart', requestId());
                void qc.invalidateQueries({ queryKey: queryKeys.myState });
              } catch (e) {
                setBusy(false);
                toast(
                  (e as Error).message.includes('insufficient')
                    ? strings.boosts.noCoins
                    : strings.errors.generic,
                  'error',
                );
                return;
              }
            }
            onContinue();
          }}
        />
      </View>
    </View>
  );
}

function ResultView({
  s,
  world,
  color,
  levels,
  onAgain,
  onNext,
  onContinue,
  xpBefore,
}: {
  xpBefore: number | null;
  s: SessionState;
  world: string;
  color: string;
  levels: number;
  onAgain: () => void;
  onNext: (() => void) | null;
  onContinue: () => void;
}) {
  const reduced = useReducedMotion();
  const sum = s.summary!;
  const quick = sum.world === 'mix';
  const { data: store } = useStore();
  useEffect(() => {
    // Between-games ad (every few games, never for "no ads" players), after the stars land.
    const id = setTimeout(() => {
      if (store) void gameFinished(store.ad_free);
    }, 2600);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // The notifications question comes after the first win (once), not on the first screen.
    const st = useSettingsStore.getState();
    if (sum.stars >= 1 && !st.remindersAsked && st.reminders) {
      const id = setTimeout(() => void askForRemindersOnce(), 1800);
      return () => clearTimeout(id);
    }
    if (sum.correct < 7 || st.reviewAsked) return;
    const id = setTimeout(maybeAskForRating, 2200);
    return () => clearTimeout(id);
  }, [sum.correct]);
  const title = quick
    ? t.quickDone
    : sum.stars === 3
      ? t.perfect
      : sum.stars > 0
        ? t.passed
        : t.failed;
  return (
    <ScrollView contentContainerStyle={styles.result}>
      <LinearGradient
        colors={[shade(color, -0.2) + 'CC', shade(color, -0.5) + '00']}
        style={styles.resultGlow}
      />
      {sum.stars === 3 || sum.correct === sum.total || sum.leveled_up ? <Confetti /> : null}
      <View style={styles.starsRow}>
        <BigStar lit={sum.stars >= 1} delay={250} size={64} />
        <View style={styles.starMid}>
          <BigStar lit={sum.stars >= 2} delay={550} size={84} />
        </View>
        <BigStar lit={sum.stars >= 3} delay={850} size={64} />
      </View>
      <AppText variant="title" align="center">
        {title}
      </AppText>
      <AppText color={colors.textMuted} align="center">
        {quick
          ? fmt(t.correctOf, { n: sum.correct, total: sum.total })
          : `${world} · ${levelLabel(sum.level, levels)} · ${fmt(t.correctOf, { n: sum.correct, total: sum.total })}`}
      </AppText>

      <Card kind="sticker" style={styles.finalCard}>
        <View style={styles.earned}>
          <Animated.View
            entering={reduced ? undefined : FadeInDown.delay(300)}
            style={styles.earnedTile}
          >
            <Led size="ledM">{ltr(`+${formatNumber(sum.coins)}`)}</Led>
            <AppText variant="caption" color={colors.textDim}>
              {strings.quiz.earnedCoins}
            </AppText>
          </Animated.View>
          <Animated.View
            entering={reduced ? undefined : FadeInDown.delay(420)}
            style={styles.earnedTile}
          >
            <Led size="ledM" color={colors.text}>
              {formatNumber(sum.prize_points)}
            </Led>
            <AppText variant="caption" color={colors.textDim}>
              {t.score}
            </AppText>
          </Animated.View>
          <Animated.View
            entering={reduced ? undefined : FadeInDown.delay(540)}
            style={styles.earnedTile}
          >
            <Led size="ledM" color={colors.correct}>
              {ltr(`+${sum.xp}`)}
            </Led>
            <AppText variant="caption" color={colors.textDim}>
              {strings.quiz.earnedXp}
            </AppText>
          </Animated.View>
        </View>
        {xpBefore != null && sum.xp > 0 ? <XpGain before={xpBefore} gained={sum.xp} /> : null}
        {sum.coins_breakdown && sum.coins > 0 ? (
          <AppText
            variant="caption"
            color={colors.textMuted}
            align="center"
            style={styles.breakdown}
          >
            {coinsBreakdown(sum.coins_breakdown, sum.coins)}
          </AppText>
        ) : null}
        <AppText variant="caption" color={colors.textDim} align="center">
          {t.scoreNote}
        </AppText>
        {sum.chest ? (
          <Animated.View entering={reduced ? undefined : ZoomIn.delay(900)}>
            <Pressable
              onPress={() => router.push('/(tabs)/packs')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.chest, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="gift" size={22} color={colors.textOnBright} />
              <AppText variant="label" color={colors.textOnBright} style={styles.flex}>
                {sum.first_win
                  ? t.chestFirst
                  : sum.chest === 'gold'
                    ? fmt(t.chestGold, { n: sum.level })
                    : t.chestSilver}
              </AppText>
              <Ionicons name="chevron-back" size={18} color={colors.textOnBright} />
            </Pressable>
          </Animated.View>
        ) : null}
        {sum.leveled_up && xpBefore == null ? (
          <Animated.View entering={reduced ? undefined : ZoomIn.delay(700)} style={styles.levelUp}>
            <AppText variant="label" color={colors.textOnBright} align="center">
              {fmt(strings.quiz.levelUp, { n: sum.player_level })}
            </AppText>
          </Animated.View>
        ) : null}
      </Card>

      <TomorrowCard />
      <InviteNudge good={sum.stars >= 2 || (quick && sum.correct >= 7)} />

      {sum.perfect ? <PerfectPrize prize={sum.perfect} /> : null}
      {sum.champion_opened ? (
        <Card kind="sticker" padding={space.md}>
          <AppText variant="heading" color={colors.led} align="center">
            {`👑 ${strings.champion.opened}`}
          </AppText>
          <AppText color={colors.textMuted} align="center">
            {strings.champion.body}
          </AppText>
        </Card>
      ) : null}
      {sum.can_continue ? <ContinueOffer hearts={sum.hearts} onContinue={onContinue} /> : null}
      {onNext ? (
        <StickerButton label={t.nextLevel} icon="arrow-back" size="lg" fullWidth onPress={onNext} />
      ) : null}
      <StickerButton
        label={quick ? t.playAgain : sum.stars > 0 ? strings.worlds.replay : t.again}
        icon="refresh"
        size={onNext ? 'md' : 'lg'}
        tone={onNext ? 'ghost' : 'primary'}
        fullWidth
        onPress={onAgain}
      />
      <DoubleCoins runId={s.payload?.run_id} coins={sum.coins} />
      <PostGameRank runId={s.payload?.run_id} points={sum.prize_points} double={false} />
      <ShareResultButton
        big={quick ? `${sum.correct}/${sum.total}` : '⭐'.repeat(Math.max(1, sum.stars))}
        line={
          quick
            ? fmt(t.share, { n: sum.correct, w: t.quickDone })
            : fmt(strings.teen.shareSession, { stars: sum.stars, level: sum.level, world })
        }
      />
      <View style={styles.endRow}>
        {quick ? null : (
          <StickerButton
            label={t.toMap}
            icon="map"
            tone="ghost"
            style={styles.flex}
            onPress={() => router.back()}
          />
        )}
        <StickerButton
          label={t.home}
          icon="home"
          tone="ghost"
          style={styles.flex}
          onPress={goHome}
        />
      </View>
    </ScrollView>
  );
}

/** "7 נכונות × 12 = 84 · בונוס כוכבים +120 · ×2 = 408": where the coins came from. */
function coinsBreakdown(
  b: { correct: number; per: number; stars: number; mult: number },
  total: number,
): string {
  const parts = [
    fmt(t.coinsCorrect, { n: b.correct, per: b.per, sum: formatNumber(b.correct * b.per) }),
  ];
  if (b.stars > 0) parts.push(fmt(t.coinsStars, { n: formatNumber(b.stars) }));
  if (b.mult > 1) parts.push(`×${b.mult}`);
  // with nothing but correct answers the first part already ends in the total
  return parts.length === 1 ? parts[0]! : `${parts.join(' · ')} = ${formatNumber(total)}`;
}

function DoubleCoins({ runId, coins }: { runId?: string; coins: number }) {
  const ad = useAdReward();
  const toast = useToast();
  const [done, setDone] = useState(false);
  if (!runId || coins <= 0 || done) return null;
  return (
    <StickerButton
      label={fmt(ad.adFree ? strings.store.doubleNoAd : strings.store.double, {
        n: formatNumber(ad.adFree ? coins : coins * 2),
      })}
      icon={ad.adFree ? 'gift' : 'tv'}
      tone={ad.adFree ? 'outline' : 'ad'}
      tag={ad.adFree ? undefined : strings.store.adTag}
      fullWidth
      loading={ad.busy}
      onPress={async () => {
        const r = await ad.run('double_run', runId);
        if (r) {
          setDone(true);
          playSound('coins');
          toast(fmt(strings.store.doubled, { n: formatNumber(coins) }), 'success');
        }
      }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function SessionScreen() {
  useEffect(() => markModeSeen('session'), []);
  const params = useLocalSearchParams<{ world?: string; level?: string; run?: string }>();
  const { height: screenH, width: screenW } = useWindowDimensions();
  const launchFly = useFly((x) => x.launch);
  const { data: me } = useMyState();
  const xpAtStart = useRef<number | null>(null);
  const [chest, setChest] = useState<Reward | null>(null);
  const [chestOpened, setChestOpened] = useState(false);
  const [target, setTarget] = useState({
    world: params.world ?? 'mix',
    level: params.level ? Number(params.level) : null,
  });
  const worlds = useWorldsConfig();
  const w = worldBySlug(worlds, target.world);
  const {
    state: s,
    start,
    answer,
    timeUp,
    next,
    fifty,
    boost,
    hint,
    callFriend,
    continueRun,
    retry,
  } = useSession(target.world, target.level, params.run);
  useEffect(() => {
    // the XP before this game, for the level bar on the result screen
    if (s.phase === 'question' && s.payload?.rung === 1 && me) xpAtStart.current = me.profile.xp;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.phase, s.payload?.run_id]);
  const [friendPick, setFriendPick] = useState<FriendPick | null>(null);
  const { data: energy } = useEnergy();
  const showEnergy = useEnergySheet((x) => x.show);
  const toast = useToast();
  const reduced = useReducedMotion();
  const [reportOpen, setReportOpen] = useState(false);
  const total = s.payload?.total ?? 10;
  const qWorld = worldBySlug(worlds, s.payload?.question_world ?? target.world);

  useEffect(() => {
    preloadSounds([
      'whistle',
      'tick',
      'answer_lock',
      'answer_correct',
      'answer_wrong',
      'coins',
      'combo_2',
      'combo_3',
      'combo_4',
      'combo_5',
      'chest_open',
    ]);
    void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (s.notice === 'no_coins') toast(t.noCoins, 'error');
    else if (s.notice === 'offline') toast(strings.call.noneOnline, 'info');
    else if (s.notice === 'ad_cap') toast(strings.errors.rateLimited, 'info');
    else if (s.notice === 'lifeline' || s.notice === 'no_boost') toast(strings.boosts.used, 'info');
  }, [s.notice, toast]);
  useEffect(() => {
    if (s.reveal?.shielded) toast(strings.boosts.shieldSaved, 'success');
  }, [s.reveal, toast]);

  // A right answer: its coins fly into the counter, and a surprise chest may pop.
  useEffect(() => {
    const r = s.reveal;
    if (!r) return;
    if (r.coins > 0)
      launchFly({
        from: { x: screenW / 2, y: screenH * 0.62 },
        kind: 'run',
        label: fmt(strings.juice.flyLabel, { n: r.coins }),
      });
    if (r.midChest) {
      setChestOpened(true);
      const id = setTimeout(() => setChest(r.midChest), 900);
      return () => clearTimeout(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.reveal]);

  // A right answer moves on by itself (after the chest, if one opened); a wrong one waits so the player can read the explanation.
  useEffect(() => {
    if (s.phase !== 'reveal' || s.reveal?.result !== 'correct' || s.summary || s.reveal.midChest)
      return;
    const id = setTimeout(() => void next(), 1900);
    return () => clearTimeout(id);
  }, [s.phase, s.reveal, s.summary, next]);

  const secs = useSecondsLeft(s.deadlineAt, s.phase === 'question', timeUp);
  // האלוף ג'וניור: no clock on screen (the server gives an hour per question)
  const junior = useSettingsStore((x) => x.junior);
  // the sloth's reaction and the explanation sit under the question; with a photo they'd be below the fold
  const bodyScroll = useRef<ScrollView>(null);
  useEffect(() => {
    if (!s.reveal) return;
    const id = setTimeout(() => bodyScroll.current?.scrollToEnd({ animated: true }), 380);
    return () => clearTimeout(id);
  }, [s.reveal]);

  const exit = useCallback(() => {
    if (s.phase === 'finished' || s.phase === 'error' || !s.payload) {
      router.back();
      return true;
    }
    if (s.summary) {
      void next();
      return true;
    }
    appAlert(t.exitTitle, t.exitBody, [
      { text: t.keep, style: 'cancel' },
      { text: t.exit, style: 'destructive', onPress: () => router.back() },
    ]);
    return true;
  }, [s.phase, s.payload, s.summary, next]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', exit);
    return () => sub.remove();
  }, [exit]);

  const again = useCallback(
    (lvl?: number) => {
      if (energy && !energy.unlimited && energy.tickets < 1) {
        showEnergy();
        return;
      }
      const nextTarget = { world: target.world, level: lvl ?? target.level };
      setTarget(nextTarget);
      setChestOpened(false);
      void start(nextTarget);
    },
    [energy, showEnergy, start, target],
  );

  if (s.phase === 'error') {
    const noEnergy = s.notice === 'no_energy';
    const locked = s.notice === 'locked';
    return (
      <SafeAreaView style={styles.root}>
        <Backdrop />
        <View style={styles.center}>
          <EmptyState
            icon={
              noEnergy
                ? 'ticket-outline'
                : s.notice === 'locked'
                  ? 'lock-closed-outline'
                  : 'cloud-offline-outline'
            }
            title={
              noEnergy
                ? strings.engage.outTitle
                : s.notice === 'locked'
                  ? t.lockedErr
                  : strings.quiz.error
            }
            body={
              noEnergy ? strings.engage.freeModes : locked ? t.lockedBody : strings.errors.network
            }
            actionLabel={
              noEnergy ? strings.engage.refillNow : locked ? t.toMap : strings.common.retry
            }
            onAction={noEnergy ? showEnergy : locked ? () => router.back() : () => void retry()}
          />
          {locked ? null : (
            <StickerButton label={t.home} tone="ghost" onPress={() => router.back()} />
          )}
        </View>
      </SafeAreaView>
    );
  }

  if (s.phase === 'finished' && s.summary) {
    const sum = s.summary;
    const canNext =
      sum.world !== 'mix' && sum.stars > 0 && sum.level < w.levels + championLevels(w.levels);
    return (
      <SafeAreaView style={styles.root}>
        <Backdrop />
        <ResultView
          s={s}
          world={w.name}
          color={w.color}
          levels={w.levels}
          onAgain={() => again()}
          onNext={canNext ? () => again(sum.level + 1) : null}
          onContinue={() => void continueRun()}
          xpBefore={xpAtStart.current}
        />
      </SafeAreaView>
    );
  }

  const q = s.payload?.question;
  if (!s.payload || !q) {
    return (
      <SafeAreaView style={styles.root}>
        <Backdrop />
        <View style={styles.center}>
          <Animated.View entering={reduced ? undefined : ZoomIn.springify()}>
            <WorldBadge icon={w.icon} color={w.color} size={110} />
          </Animated.View>
          <AppText variant="title">{w.name}</AppText>
          {target.level ? (
            <AppText color={colors.textMuted}>{levelLabel(target.level, w.levels)}</AppText>
          ) : null}
          <AppText color={colors.textMuted}>{t.starting}</AppText>
          <View style={styles.tip}>
            <Ionicons name="flash" size={16} color={colors.led} />
            <AppText variant="caption" color={colors.text} style={styles.bold}>
              {t.speedTip}
            </AppText>
          </View>
          <ActivityIndicator color={colors.led} />
        </View>
      </SafeAreaView>
    );
  }

  const rung = s.payload.rung;
  const answering = s.phase === 'question';
  // photo questions and small phones: 2x2 answers take less height
  const picAnswers = q.answers.some((a) => !!a.image);
  const compact = !!q.image || picAnswers || screenH < 760;
  const reveal = s.reveal;
  const used5050 = s.payload.lifelines_used.filter((x) => x === '5050').length;
  const correctSoFar = s.results.filter(Boolean).length;

  const stateFor = (slot: number): AnswerState => {
    if (q.removed.includes(slot)) return 'removed';
    if (reveal) {
      if (slot === reveal.correctSlot)
        return reveal.pickedSlot === slot ? 'correctPicked' : 'correctMissed';
      if (slot === reveal.pickedSlot) return 'wrongPicked';
      return 'dim';
    }
    if (s.picked === slot) return 'picked';
    if (s.phase === 'locked') return 'dim';
    return 'idle';
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <Backdrop />
      <LinearGradient
        colors={[shade(qWorld.color, -0.45) + 'CC', shade(qWorld.color, -0.6) + '00']}
        style={styles.bgGlow}
      />
      <View style={styles.top}>
        <Pressable
          onPress={exit}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={t.exit}
        >
          <Ionicons name="close" size={26} color={colors.textMuted} />
        </Pressable>
        <View style={styles.topMid}>
          <RunLadder
            results={s.results}
            total={total}
            current={rung}
            chestAt={CHEST_AT}
            chestOpened={chestOpened}
          />
          <View style={styles.starGoal}>
            {STARS_AT.map((n) => (
              <Ionicons
                key={n}
                name="star"
                size={14}
                color={correctSoFar >= n ? colors.led : palette.night600}
              />
            ))}
          </View>
        </View>
        <ArmedChips shield={s.payload.shield} doubled={s.payload.doubled} />
        <View style={styles.scoreBox} accessible accessibilityLabel={`${t.score} ${s.score}`}>
          <Led size="number">{formatNumber(s.score)}</Led>
        </View>
      </View>

      <ScrollView
        ref={bodyScroll}
        style={styles.flex}
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.qHead}>
          <WorldBadge icon={qWorld.icon} color={qWorld.color} size={34} />
          <AppText variant="label" color={colors.textMuted} style={styles.flex}>
            {qWorld.name}
            {s.payload.level ? ` · ${levelLabel(s.payload.level, w.levels)}` : ''}
          </AppText>
          <ComboFlame
            combo={reveal?.result === 'correct' ? reveal.combo : reveal ? 0 : comboNow(s.results)}
          />
          <RunCoins coins={s.runCoins} />
          {junior ? null : (
            <Led size="ledM" color={secs <= 5 && answering ? colors.danger : colors.text}>
              {String(secs).padStart(2, '0')}
            </Led>
          )}
        </View>
        {junior ? null : (
          <TimerBar
            deadlineAt={s.deadlineAt}
            total={Math.max(q.seconds_left, 25)}
            running={answering}
            color={secs <= 5 ? colors.danger : qWorld.color}
          />
        )}
        {answering && !s.payload.frozen && !junior ? (
          <View
            style={styles.speedPill}
            accessible
            accessibilityLabel={fmt(t.speedA11y, { n: secs * POINTS_PER_SECOND })}
          >
            <Ionicons name="flash" size={14} color={colors.led} />
            <AppText variant="caption" color={colors.led} style={styles.bold}>
              {fmt(t.speedLive, { n: secs * POINTS_PER_SECOND })}
            </AppText>
          </View>
        ) : null}

        <Animated.View
          key={q.id}
          entering={reduced ? undefined : FadeInUp.duration(280)}
          style={styles.qCard}
        >
          <AppText variant="caption" color={colors.cardMuted} style={styles.bold}>
            {fmt(t.questionOf, { n: rung, total })} · {strings.quiz.difficulty[q.difficulty]}
          </AppText>
          <AppText variant="question" color={colors.cardText}>
            {q.text}
          </AppText>
          {q.image ? <QuestionImageView image={q.image} linkable={s.phase === 'reveal'} /> : null}
          {s.payload.question_author ? (
            <AppText variant="caption" color={colors.cardMuted}>
              {`✍️ ${fmt(strings.teen.questionBy, { name: s.payload.question_author })}`}
            </AppText>
          ) : null}
        </Animated.View>

        {friendPick && answering ? (
          <View style={styles.callBanner} accessibilityLiveRegion="polite">
            <Ionicons name="call" size={18} color={colors.correct} />
            <AppText variant="label" style={styles.flex}>
              {friendPick.slot == null
                ? fmt(strings.call.waiting, { name: friendPick.name, n: friendPick.waiting ?? '' })
                : fmt(strings.call.answered, { name: friendPick.name })}
            </AppText>
            {friendPick.slot == null ? <ActivityIndicator color={colors.correct} /> : null}
          </View>
        ) : null}

        {reveal ? (
          <Animated.View
            entering={reduced ? undefined : FadeInDown.springify().damping(16)}
            accessibilityLiveRegion="assertive"
          >
            <Card kind="soft" padding={space.md} style={styles.explain}>
              <SlothCheer
                key={`cheer-${rung}`}
                result={reveal.result}
                combo={reveal.combo}
                seed={rung * 7 + s.score}
              />
              <View style={styles.revealHead}>
                <AppText
                  variant="heading"
                  color={reveal.result === 'correct' ? colors.correct : colors.danger}
                  style={styles.flex}
                >
                  {reveal.result === 'correct'
                    ? t.correct
                    : reveal.result === 'timeout'
                      ? t.timeout
                      : junior
                        ? t.wrongJunior
                        : t.wrong}
                </AppText>
                {reveal.points > 0 ? (
                  <Animated.View entering={reduced ? undefined : ZoomIn.springify()}>
                    <Led size="ledM">{fmt(t.points, { n: reveal.points })}</Led>
                  </Animated.View>
                ) : null}
              </View>
              {reveal.comboBonus > 0 ? (
                <View style={styles.speedLine}>
                  <AppText variant="label" color={colors.prize} style={styles.bold}>
                    {fmt(strings.postGame.combo, { n: reveal.combo, b: reveal.comboBonus })}
                  </AppText>
                </View>
              ) : null}
              {reveal.speedBonus > 0 ? (
                <View style={styles.speedLine}>
                  <Ionicons name="flash" size={14} color={colors.led} />
                  <AppText variant="caption" color={colors.led} style={styles.bold}>
                    {fmt(t.speedGot, { n: reveal.speedBonus })}
                  </AppText>
                </View>
              ) : null}
              <AppText color={colors.textMuted}>{reveal.explanation}</AppText>
              <Pressable onPress={() => setReportOpen(true)} accessibilityRole="button" hitSlop={8}>
                <AppText variant="caption" color={colors.textDim} style={styles.link}>
                  {strings.quiz.report}
                </AppText>
              </Pressable>
            </Card>
          </Animated.View>
        ) : null}
      </ScrollView>
      {/* answers stay pinned above the tools: always on screen, even on small phones with a photo */}
      <View style={styles.answersDock}>
        <View style={compact ? styles.grid : styles.answers}>
          {q.answers.map((a, i) => (
            <AnswerTile
              key={`${q.id}-${a.slot}`}
              index={i}
              text={a.text}
              image={a.image}
              state={stateFor(a.slot)}
              disabled={!answering}
              expertPick={friendPick?.slot === a.slot}
              fill={!compact}
              onPress={() => void answer(a.slot)}
            />
          ))}
        </View>
        {picAnswers ? <PhotoCredits answers={q.answers} /> : null}
      </View>

      <View style={styles.footer}>
        {reveal ? (
          <Animated.View entering={reduced ? undefined : FadeIn}>
            <StickerButton
              label={s.summary ? t.finish : t.next}
              icon={s.summary ? 'star' : 'arrow-back'}
              size="lg"
              fullWidth
              onPress={() => void next()}
            />
          </Animated.View>
        ) : (
          <SessionTools
            payload={s.payload}
            answering={answering}
            busyTool={s.busyTool}
            busy5050={s.busy5050}
            used5050={used5050}
            onFifty={() => void fifty()}
            onBoost={boost}
            onHint={(pay) => void hint(pay)}
            onCall={callFriend}
            onFriendPick={setFriendPick}
          />
        )}
      </View>

      <MidChest
        reward={chest}
        onClose={() => {
          setChest(null);
          if (s.phase === 'reveal' && !s.summary) void next();
        }}
      />

      <BottomSheet
        visible={reportOpen}
        onClose={() => setReportOpen(false)}
        title={strings.quiz.reportTitle}
      >
        {REPORT_REASONS.map((r) => (
          <StickerButton
            key={r}
            label={strings.quiz.reportReasons[r]}
            tone="ghost"
            size="sm"
            fullWidth
            onPress={() => {
              setReportOpen(false);
              quizApi
                .report(q.id, r)
                .then(() => toast(strings.quiz.reportThanks, 'success'))
                .catch(() => toast(strings.errors.generic, 'error'));
            }}
          />
        ))}
      </BottomSheet>
    </SafeAreaView>
  );
}

/** Mirrors app_config 'session.rewards'.mid_chest_at on the server. */
const CHEST_AT = 5;

/** Right answers in a row at the end of the results so far. */
function comboNow(results: boolean[]): number {
  let n = 0;
  for (let i = results.length - 1; i >= 0 && results[i]; i--) n++;
  return n;
}

/** Mirrors app_config.session.points_per_second on the server. */
const POINTS_PER_SECOND = 10;

const styles = StyleSheet.create({
  endRow: { flexDirection: 'row', gap: space.sm, alignSelf: 'stretch' },
  speedPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(255,176,0,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,176,0,0.4)',
  },
  speedLine: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: -4 },
  tip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: 999,
    backgroundColor: 'rgba(255,176,0,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,176,0,0.4)',
  },
  root: { flex: 1, backgroundColor: colors.bgDeep },
  bgGlow: { position: 'absolute', top: 0, left: 0, right: 0, height: 320 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    padding: space.xl,
  },
  flex: { flex: 1 },
  bold: { fontFamily: 'IBMPlexSansHebrew_700Bold' },
  pressed: { transform: [{ scale: 0.97 }] },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
  },
  topMid: { flex: 1, alignItems: 'center', gap: 4 },
  starGoal: { flexDirection: 'row', gap: 2 },
  scoreBox: {
    minWidth: 64,
    alignItems: 'center',
    paddingHorizontal: space.sm,
    paddingVertical: 4,
    borderRadius: radius.chip,
    backgroundColor: colors.board,
    borderWidth: 2,
    borderColor: colors.border,
  },
  body: {
    paddingHorizontal: space.md,
    paddingTop: space.md,
    paddingBottom: space.lg,
    gap: space.md,
  },
  qHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  timerTrack: { height: 8, borderRadius: 4, backgroundColor: palette.night950, overflow: 'hidden' },
  timerFill: { height: 8, borderRadius: 4 },
  qCard: {
    backgroundColor: colors.card,
    borderRadius: radius.card,
    padding: space.lg,
    gap: space.sm,
    borderBottomWidth: 5,
    borderBottomColor: '#CFC6F2',
  },
  answers: { gap: space.sm },
  answersDock: { paddingHorizontal: space.md, paddingTop: space.xs },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: space.sm,
  },
  explain: { gap: space.xs },
  revealHead: { flexDirection: 'row', alignItems: 'center' },
  link: { textDecorationLine: 'underline', marginTop: space.xs },
  footer: { paddingHorizontal: space.md, paddingBottom: space.sm, paddingTop: space.xs },
  continueBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.card,
    backgroundColor: 'rgba(211,38,58,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,138,128,0.5)',
  },
  callBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.sm,
    borderRadius: radius.control,
    backgroundColor: 'rgba(30,158,90,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(61,220,132,0.5)',
  },
  fifty: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    height: 54,
    borderRadius: radius.board,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.board,
  },
  fiftyOff: { opacity: 0.45 },
  fiftyTag: {
    paddingHorizontal: space.sm,
    paddingVertical: 1,
    borderRadius: radius.chip,
    backgroundColor: colors.correct,
  },
  fiftyTagPaid: { backgroundColor: colors.led },
  result: { padding: space.xl, gap: space.lg, alignItems: 'center' },
  resultGlow: { position: 'absolute', top: 0, left: 0, right: 0, height: 360 },
  starsRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, marginTop: space.lg },
  starMid: { marginBottom: 18 },
  finalCard: { alignSelf: 'stretch', gap: space.lg },
  earned: { flexDirection: 'row', gap: space.sm },
  earnedTile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: space.md,
    borderRadius: radius.board,
    backgroundColor: colors.surfaceRaised,
  },
  breakdown: { marginTop: space.xs },
  chest: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.board,
    backgroundColor: colors.led,
  },
  levelUp: {
    alignSelf: 'center',
    paddingHorizontal: space.lg,
    paddingVertical: space.xs,
    borderRadius: radius.chip,
    backgroundColor: colors.correct,
  },
});
