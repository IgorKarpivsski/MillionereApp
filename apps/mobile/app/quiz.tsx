import { useEnergySheet } from '@/features/engage/EnergySheet';
import { useCountdownTo, useEnergy } from '@/features/engage/hooks';
import { useDailyStatus } from '@/features/quiz/hooks';
import { Ionicons } from '@expo/vector-icons';
import { LADDER } from '@fm/economy-config';
import type { DailyStatus, LifelineKind, ReportReason } from '@fm/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import { maybeAskForRating } from '@/features/engage/RatePrompt';
import { askForRemindersOnce } from '@/features/reminders/useReminders';
import { gameFinished } from '@/features/store/interstitial';
import { markModeSeen, useSettingsStore } from '@/features/settings/store';
import Animated, { FadeIn, FadeInDown, ZoomIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  appAlert,
  AppText,
  BottomSheet,
  Card,
  EmptyState,
  Led,
  ProgressBar,
  StickerButton,
  TrophyLogo,
  useToast,
  Backdrop,
  Sloth,
} from '@/design-system/components';
import { haptic } from '@/design-system/feedback/haptics';
import { useReducedMotion } from '@/design-system/feedback/reducedMotion';
import { playSound, preloadSounds } from '@/design-system/feedback/sound';
import { colors, radius, space } from '@/design-system/tokens';
import { quizApi } from '@/features/quiz/api';
import { useAdReward, useStore } from '@/features/store/hooks';
import { AnswerTile, LifelineButton, type AnswerState } from '@/features/quiz/ui';
import { useQuizRun, type QuizRunState } from '@/features/quiz/useQuizRun';
import { formatNumber, ltr } from '@/lib/format';
import { goHome } from '@/lib/goHome';
import { fmt, strings } from '@/lib/i18n';
import { QuestionImageView } from '@/features/quiz/QuestionImage';
import { StreakFreezeCard } from '@/features/teen/StreakFreeze';

const t = strings.quiz;

const LIFELINES: ReadonlyArray<{
  kind: LifelineKind;
  label: string;
  icon: 'contrast-outline' | 'mic-outline' | 'people-outline' | 'tv-outline';
}> = [
  { kind: 'fifty', label: '50:50', icon: 'contrast-outline' },
  { kind: 'expert', label: t.lifelines.expert, icon: 'mic-outline' },
  { kind: 'fans', label: t.lifelines.fans, icon: 'people-outline' },
  { kind: 'var', label: 'VAR', icon: 'tv-outline' },
];

const REPORT_REASONS: ReportReason[] = ['wrong_answer', 'typo', 'unclear', 'other'];

function coinsAt(correct: number): number {
  return correct > 0 ? (LADDER[Math.min(correct, 12) - 1]?.coins ?? 0) : 0;
}

/* ------------------------------------------------------------------ */
/* Clock                                                               */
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

/* ------------------------------------------------------------------ */
/* Scoreboard header                                                   */
/* ------------------------------------------------------------------ */

function Board({ s, onExit, daily }: { s: QuizRunState; onExit: () => void; daily: boolean }) {
  const reduced = useReducedMotion();
  const rung = s.payload?.rung ?? 1;
  // Classic: the champion scores once, when you miss. Daily: every miss is his goal.
  const rival = daily ? s.misses : s.reveal && s.reveal.result !== 'correct' ? 1 : 0;
  return (
    <View style={styles.board}>
      <Pressable
        onPress={onExit}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={t.exit}
      >
        <Ionicons name="close" size={24} color={colors.textDim} />
      </Pressable>
      <View
        style={styles.boardScore}
        accessible
        accessibilityLabel={`${t.you} ${s.score}, ${t.rival} ${rival}`}
      >
        <AppText variant="label">{t.you}</AppText>
        <View style={styles.digits}>
          <Animated.View
            key={`y${s.score}`}
            entering={reduced || s.score === 0 ? undefined : ZoomIn.springify().damping(9)}
          >
            <Led size="ledL">{s.score}</Led>
          </Animated.View>
          <Led size="ledL">:</Led>
          <Animated.View
            key={`r${rival}`}
            entering={reduced || rival === 0 ? undefined : ZoomIn.springify().damping(9)}
          >
            <Led size="ledL" color={rival ? colors.danger : colors.led}>
              {rival}
            </Led>
          </Animated.View>
        </View>
        <AppText variant="label">{t.rival}</AppText>
      </View>
      <Led size="number" color={colors.correct}>
        {ltr(`${Math.min(rung, 10)}/10`)}
      </Led>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Result                                                              */
/* ------------------------------------------------------------------ */

function ResultView({
  s,
  onAgain,
  daily,
}: {
  s: QuizRunState;
  onAgain: () => void;
  daily: boolean;
}) {
  const reduced = useReducedMotion();
  const sum = s.summary!;
  const won = daily ? sum.correct >= 6 : sum.status === 'won';
  const rival = daily
    ? 10 - sum.correct
    : sum.status === 'lost' || sum.status === 'timed_out'
      ? 1
      : 0;
  const { data: store } = useStore();
  useEffect(() => {
    const id = setTimeout(() => {
      if (store) void gameFinished(store.ad_free);
    }, 2600);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // After a finished game (never on first launch): ask once for reminders,
    // and after a good result, once ever, for a store rating.
    void askForRemindersOnce();
    if (useSettingsStore.getState().reviewAsked) return;
    const id = setTimeout(maybeAskForRating, 1800);
    return () => clearTimeout(id);
  }, []);
  const shareResult = () =>
    void Share.share({
      message: daily
        ? fmt(strings.share.daily, { n: sum.correct })
        : fmt(strings.share.classic, { n: sum.correct, p: formatNumber(sum.prize_points) }),
    });
  return (
    <ScrollView contentContainerStyle={styles.result} showsVerticalScrollIndicator={false}>
      <Animated.View entering={reduced ? undefined : ZoomIn.springify().damping(12)}>
        <TrophyLogo size={won ? 96 : 72} color={won ? colors.led : colors.border} />
      </Animated.View>
      <AppText variant="title" align="center">
        {daily ? (won ? t.dailyWin : t.dailyLose) : t.result[sum.status]}
      </AppText>
      <AppText color={colors.textMuted} align="center">
        {daily ? fmt(t.dailyBody, { n: sum.correct }) : t.resultBody[sum.status]}
      </AppText>
      {daily && sum.streak ? (
        <View style={styles.streakRow}>
          <Ionicons name="flame" size={22} color={colors.danger} />
          <AppText variant="heading">{fmt(t.streakNow, { n: sum.streak })}</AppText>
        </View>
      ) : null}
      {daily ? <StreakFreezeCard /> : null}

      <Card kind="sticker" style={styles.finalCard}>
        <View style={styles.finalScore}>
          <AppText variant="label">{t.you}</AppText>
          <Led size="ledXL" color={colors.text}>
            {sum.correct}
          </Led>
          <Led size="ledXL" color={colors.text}>
            :
          </Led>
          <Led size="ledXL" color={colors.text}>
            {rival}
          </Led>
          <AppText variant="label">{t.rival}</AppText>
        </View>
        <View style={styles.earned}>
          <Animated.View
            entering={reduced ? undefined : FadeInDown.delay(200)}
            style={styles.earnedTile}
          >
            <Led size="ledM">{ltr(`+${formatNumber(sum.coins)}`)}</Led>
            <AppText variant="caption" color={colors.textDim}>
              {t.earnedCoins}
            </AppText>
          </Animated.View>
          <Animated.View
            entering={reduced ? undefined : FadeInDown.delay(320)}
            style={styles.earnedTile}
          >
            <Led size="ledM" color={colors.text}>
              {formatNumber(sum.prize_points)}
            </Led>
            <AppText variant="caption" color={colors.textDim}>
              {t.earnedPoints}
            </AppText>
          </Animated.View>
          <Animated.View
            entering={reduced ? undefined : FadeInDown.delay(440)}
            style={styles.earnedTile}
          >
            <Led size="ledM" color={colors.correct}>
              {ltr(`+${sum.xp}`)}
            </Led>
            <AppText variant="caption" color={colors.textDim}>
              {t.earnedXp}
            </AppText>
          </Animated.View>
        </View>
        {sum.leveled_up ? (
          <Animated.View entering={reduced ? undefined : ZoomIn.delay(600)} style={styles.levelUp}>
            <AppText variant="label" color={colors.textOnBright} align="center">
              {fmt(t.levelUp, { n: sum.level })}
            </AppText>
          </Animated.View>
        ) : null}
      </Card>

      <DoubleCoins runId={s.payload?.run_id} coins={sum.coins} />
      {daily ? (
        <StickerButton
          label={t.toClassic}
          icon="flash"
          size="lg"
          fullWidth
          onPress={() => router.replace({ pathname: '/session', params: { world: 'mix' } })}
        />
      ) : (
        <StickerButton label={t.again} icon="refresh" size="lg" fullWidth onPress={onAgain} />
      )}
      <View style={styles.endRow}>
        <StickerButton label={t.home} icon="home" tone="ghost" style={styles.flex} onPress={goHome} />
        <Pressable
          onPress={shareResult}
          accessibilityRole="button"
          accessibilityLabel={strings.share.cta}
          hitSlop={6}
          style={({ pressed }) => [styles.shareIcon, pressed && { opacity: 0.7 }]}
        >
          <Ionicons name="share-social" size={22} color={colors.text} />
        </Pressable>
      </View>
    </ScrollView>
  );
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

/** Already played today: when the next challenge opens, and today's result. */
function DailyCountdown({ status }: { status: DailyStatus }) {
  const ends = useMemo(
    () => new Date(Date.now() + status.seconds_to_reset * 1000).toISOString(),
    [status.seconds_to_reset],
  );
  const left = useCountdownTo(ends);
  return (
    <SafeAreaView style={styles.root}>
      <Backdrop />
      <View style={[styles.center, styles.countdown]}>
        <Sloth size={150} say={t.dailyNextSay} />
        <AppText variant="heading" align="center">
          {t.dailyNextTitle}
        </AppText>
        <Led size="ledXL">{left ?? '00:00'}</Led>
        {status.correct != null ? (
          <AppText color={colors.textMuted} align="center">
            {fmt(t.dailyToday, { n: status.correct })}
          </AppText>
        ) : null}
        {status.streak > 0 ? (
          <AppText variant="label" color={colors.led} align="center">
            {`🔥 ${fmt(t.streakNow, { n: status.streak })}`}
          </AppText>
        ) : null}
        <StickerButton
          label={strings.modes.quick}
          icon="play"
          tone="prize"
          fullWidth
          onPress={() => router.replace({ pathname: '/session', params: { world: 'mix' } })}
        />
        <StickerButton label={t.home} tone="ghost" fullWidth onPress={() => router.back()} />
      </View>
    </SafeAreaView>
  );
}

export default function QuizScreen() {
  useEffect(() => markModeSeen('quiz'), []);
  const params = useLocalSearchParams<{ mode?: string }>();
  const daily = params.mode === 'daily';
  const total = daily ? 10 : 12;
  const {
    state: s,
    start,
    pick,
    next,
    lifeline,
    cashOut,
    whistle,
    retry,
  } = useQuizRun(daily ? 'daily' : 'classic');
  const { data: energy } = useEnergy();
  const showEnergy = useEnergySheet((x) => x.show);
  const toast = useToast();
  const reduced = useReducedMotion();
  const [reportOpen, setReportOpen] = useState(false);

  // the daily challenge is once a day: if it's already played, show the countdown instead of starting
  const { data: dailySt, isError: dailyErr } = useDailyStatus();
  const dailyDone = daily && dailySt?.state === 'done';
  // if the status can't load, start anyway: the server refuses a second daily run itself
  const dailyKnown = !daily || !!dailySt || dailyErr;
  const started = useRef(false);
  useEffect(() => {
    preloadSounds([
      'whistle',
      'tick',
      'answer_lock',
      'answer_correct',
      'answer_wrong',
      'var',
      'coins',
    ]);
  }, []);
  useEffect(() => {
    if (!dailyKnown || dailyDone || started.current) return;
    started.current = true;
    void start();
  }, [start, dailyKnown, dailyDone]);

  useEffect(() => {
    if (s.notice === 'var') toast(t.varOverturned, 'info');
  }, [s.notice, toast]);

  const secs = useSecondsLeft(s.deadlineAt, s.phase === 'question', whistle);
  const junior = useSettingsStore((x) => x.junior);

  const exit = useCallback(() => {
    if (s.phase === 'finished' || s.phase === 'error' || !s.payload) {
      router.back();
      return true;
    }
    if (s.summary) {
      void next();
      return true;
    }
    if (daily) {
      appAlert(t.exitTitle, t.dailyExitBody, [
        { text: t.keepPlaying, style: 'cancel' },
        { text: t.exit, onPress: () => router.back() },
      ]);
      return true;
    }
    const coins = coinsAt(s.score);
    if (coins > 0) {
      appAlert(t.cashOutTitle, fmt(t.cashOutBody, { n: formatNumber(coins) }), [
        { text: t.keepPlaying, style: 'cancel' },
        { text: t.cashOutConfirm, onPress: () => void cashOut() },
      ]);
    } else {
      appAlert(t.exitTitle, t.exitBodyNothing, [
        { text: t.keepPlaying, style: 'cancel' },
        {
          text: t.exit,
          style: 'destructive',
          onPress: () => {
            void cashOut();
            router.back();
          },
        },
      ]);
    }
    return true;
  }, [s.phase, s.payload, s.summary, s.score, next, cashOut, daily]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', exit);
    return () => sub.remove();
  }, [exit]);

  /* ---------- states without a question ---------- */

  if (dailyDone && dailySt && s.phase !== 'finished' && !s.payload) {
    return <DailyCountdown status={dailySt} />;
  }

  if (s.phase === 'error' && s.notice === 'no_energy') {
    return (
      <SafeAreaView style={styles.root}>
        <Backdrop />
        <View style={styles.center}>
          <EmptyState
            icon="ticket-outline"
            title={strings.engage.outTitle}
            body={strings.engage.freeModes}
            actionLabel={strings.engage.refillNow}
            onAction={showEnergy}
          />
          <StickerButton label={t.home} tone="ghost" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  if (s.phase === 'error') {
    return (
      <SafeAreaView style={styles.root}>
        <Backdrop />
        <View style={styles.center}>
          <EmptyState
            icon="cloud-offline-outline"
            title={t.error}
            body={strings.errors.network}
            actionLabel={strings.common.retry}
            onAction={() => void retry()}
          />
          <StickerButton label={t.home} tone="ghost" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  if (s.phase === 'finished' && s.summary) {
    return (
      <SafeAreaView style={styles.root}>
        <Backdrop />
        <ResultView
          s={s}
          daily={daily}
          onAgain={() =>
            energy && !energy.unlimited && energy.tickets < 1 ? showEnergy() : void start()
          }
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
          <TrophyLogo size={96} />
          <AppText color={colors.textMuted}>{t.starting}</AppText>
          <ActivityIndicator color={colors.led} />
        </View>
      </SafeAreaView>
    );
  }

  /* ---------- the question ---------- */

  const rung = s.payload.rung;
  const used = s.payload.lifelines_used;
  const hints = q.hints;
  const expert = hints.expert;
  const fans = hints.fans?.percents;
  const answering = s.phase === 'question';
  const reveal = s.reveal;

  const stateFor = (slot: number): AnswerState => {
    if (q.removed.includes(slot)) return 'removed';
    if (q.wrong_slots.includes(slot)) return 'overturned';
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

  const expertLine = expert
    ? fmt(
        expert.confidence === 'sure'
          ? t.expertSure
          : expert.confidence === 'think'
            ? t.expertThink
            : t.expertGuess,
        {
          a: q.answers.find((a) => a.slot === expert.slot)?.text ?? '',
        },
      )
    : null;

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <Backdrop />
      <Board s={s} daily={daily} onExit={exit} />

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
      >
        <ProgressBar
          value={(rung - 1 + (reveal ? 1 : 0)) / total}
          accessibilityLabel={fmt(t.questionOf, { n: rung, total })}
        />
        <View style={styles.infoRow}>
          <AppText variant="caption" color={colors.textDim}>
            {fmt(t.questionOf, { n: rung, total })} · {daily ? t.dailyTag : t.onTheLine}{' '}
            {daily ? null : (
              <AppText variant="caption" color={colors.led} style={styles.bold}>
                {formatNumber(LADDER[rung - 1]?.prizePoints ?? 0)}
              </AppText>
            )}
          </AppText>
          {junior ? null : (
            <View style={styles.clock}>
              <Led size="ledM" color={secs <= 10 && answering ? colors.danger : colors.text}>
                {String(secs).padStart(2, '0')}
              </Led>
              <AppText variant="caption" color={colors.textDim}>
                {t.seconds}
              </AppText>
            </View>
          )}
        </View>

        <Animated.View
          key={q.id}
          entering={reduced ? undefined : FadeIn.duration(250)}
          style={styles.qCard}
        >
          <View style={styles.chips}>
            {q.category_name ? (
              <View style={styles.chip}>
                <AppText variant="caption" color={colors.led} style={styles.bold}>
                  {q.category_name}
                </AppText>
              </View>
            ) : null}
            <AppText variant="caption" color={colors.cardMuted} style={styles.bold}>
              {t.difficulty[q.difficulty]}
            </AppText>
          </View>
          <AppText variant="question" color={colors.cardText}>
            {q.text}
          </AppText>
          {q.image ? <QuestionImageView image={q.image} /> : null}
        </Animated.View>

        {expertLine && !reveal ? (
          <View style={styles.hint}>
            <Ionicons name="mic" size={16} color={colors.led} />
            <AppText variant="bodyStrong" style={styles.flex}>
              {expertLine}
            </AppText>
          </View>
        ) : null}
        {q.var_armed && !reveal ? (
          <View style={[styles.hint, styles.hintVar]}>
            <Ionicons name="tv" size={16} color={colors.led} />
            <AppText variant="caption" style={styles.flex}>
              {t.varArmed}
            </AppText>
          </View>
        ) : null}

        {reveal ? (
          <Animated.View
            entering={reduced ? undefined : FadeInDown.springify().damping(16)}
            accessibilityLiveRegion="assertive"
          >
            <Card kind="soft" padding={space.md} style={styles.explain}>
              <AppText
                variant="heading"
                color={reveal.result === 'correct' ? colors.correct : colors.danger}
              >
                {reveal.result === 'correct'
                  ? t.correctTitle
                  : reveal.result === 'timeout'
                    ? t.timeoutTitle
                    : t.wrongTitle}
              </AppText>
              <AppText color={colors.textMuted}>{reveal.explanation}</AppText>
              <Pressable onPress={() => setReportOpen(true)} accessibilityRole="button" hitSlop={8}>
                <AppText variant="caption" color={colors.textDim} style={styles.link}>
                  {t.report}
                </AppText>
              </Pressable>
            </Card>
          </Animated.View>
        ) : null}
      </ScrollView>
      {/* answers stay pinned under the question: always on screen, even on small phones */}
      <View style={styles.answersDock}>
        <View style={styles.grid}>
          {q.answers.map((a, i) => (
            <AnswerTile
              key={`${q.id}-${a.slot}`}
              index={i}
              text={a.text}
              image={a.image}
              state={stateFor(a.slot)}
              fansPct={fans ? fans[a.slot] : undefined}
              expertPick={expert?.slot === a.slot && !reveal}
              disabled={!answering}
              onPress={() => void pick(a.slot)}
            />
          ))}
        </View>
      </View>

      <View style={styles.footer}>
        {reveal ? (
          <StickerButton
            label={s.summary ? t.toSummary : t.next}
            icon={s.summary ? 'trophy' : 'arrow-back'}
            size="lg"
            fullWidth
            onPress={() => void next()}
          />
        ) : (
          <>
            <View style={[styles.lifelines, daily && styles.hidden]}>
              {LIFELINES.map((l) => (
                <LifelineButton
                  key={l.kind}
                  label={l.label}
                  icon={l.icon}
                  used={used.includes(l.kind)}
                  armed={l.kind === 'var' && q.var_armed}
                  busy={s.busyLifeline === l.kind}
                  disabled={!answering || !!s.busyLifeline}
                  onPress={() => {
                    if (used.includes(l.kind)) toast(t.lifelineUsed, 'info');
                    else void lifeline(l.kind);
                  }}
                />
              ))}
            </View>
            {s.score > 0 && !daily ? (
              <StickerButton
                label={fmt(t.cashOut, { n: formatNumber(coinsAt(s.score)) })}
                tone="outline"
                size="sm"
                fullWidth
                disabled={!answering}
                onPress={exit}
              />
            ) : null}
          </>
        )}
      </View>

      <BottomSheet visible={reportOpen} onClose={() => setReportOpen(false)} title={t.reportTitle}>
        {REPORT_REASONS.map((r) => (
          <StickerButton
            key={r}
            label={t.reportReasons[r]}
            tone="ghost"
            size="sm"
            fullWidth
            onPress={() => {
              setReportOpen(false);
              quizApi
                .report(q.id, r)
                .then(() => toast(t.reportThanks, 'success'))
                .catch(() => toast(strings.errors.generic, 'error'));
            }}
          />
        ))}
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  countdown: { gap: space.md, padding: space.xl },
  scrollArea: { flex: 1 },
  answersDock: { paddingHorizontal: space.md, paddingTop: space.xs, paddingBottom: space.sm },
  root: { flex: 1, backgroundColor: colors.bgDeep },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.lg,
    padding: space.xl,
  },
  flex: { flex: 1 },
  bold: { fontFamily: 'IBMPlexSansHebrew_700Bold' },
  board: {
    marginHorizontal: space.md,
    marginTop: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.board,
    backgroundColor: colors.board,
    borderWidth: 2,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  boardScore: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  digits: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  body: {
    paddingHorizontal: space.md,
    paddingTop: space.md,
    paddingBottom: space.lg,
    gap: space.md,
  },
  infoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  clock: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  qCard: {
    backgroundColor: colors.card,
    borderRadius: radius.card,
    padding: space.lg,
    gap: space.sm,
  },
  chips: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  chip: {
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: colors.board,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: space.sm,
  },
  hint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.board,
    backgroundColor: colors.surfaceRaised,
  },
  hintVar: { borderWidth: 1, borderColor: colors.led },
  explain: { gap: space.xs },
  link: { textDecorationLine: 'underline', marginTop: space.xs },
  footer: {
    paddingHorizontal: space.md,
    paddingBottom: space.sm,
    paddingTop: space.xs,
    gap: space.sm,
  },
  lifelines: { flexDirection: 'row', gap: space.sm },
  hidden: { display: 'none' },
  streakRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  goal: {
    position: 'absolute',
    top: '30%',
    alignSelf: 'center',
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
    borderRadius: radius.card,
    backgroundColor: colors.board,
    borderWidth: 2,
    borderColor: colors.led,
  },
  result: { flexGrow: 1, justifyContent: 'center', padding: space.lg, gap: space.md, alignItems: 'center' },
  endRow: { flexDirection: 'row', gap: space.sm, alignSelf: 'stretch', alignItems: 'center' },
  shareIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.3)' },
  finalCard: { alignSelf: 'stretch', gap: space.lg },
  finalScore: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
  },
  earned: { flexDirection: 'row', gap: space.sm },
  earnedTile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: space.md,
    borderRadius: radius.board,
    backgroundColor: colors.surfaceRaised,
  },
  levelUp: {
    alignSelf: 'center',
    paddingHorizontal: space.lg,
    paddingVertical: space.xs,
    borderRadius: radius.chip,
    backgroundColor: colors.correct,
  },
});
