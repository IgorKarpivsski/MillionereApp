/* eslint-disable @typescript-eslint/no-require-imports */
import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  ZoomOut,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { INK } from '@/components/TabBar';
import { AppText } from '@/design-system/components';
import { haptic } from '@/design-system/feedback/haptics';
import { useReducedMotion } from '@/design-system/feedback/reducedMotion';
import { STAGE_IMAGE } from '@/features/collection/PackArt';
import type { BubbleDef } from './RewardBubbles';

const SLOTH_HEAD = require('../../../assets/mascot/sloth_head.webp');

type Point = { x: number; y: number };

/** Hard "sticker" drop from the design (no blur, straight down): a dark copy of the shape under it. */
export function Raised({
  h,
  radius,
  children,
  style,
}: {
  h: number;
  radius: number;
  children: ReactNode;
  style?: object;
}) {
  return (
    <View style={[{ paddingBottom: h }, style]}>
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { top: h, borderRadius: radius, backgroundColor: INK }]}
      />
      {children}
    </View>
  );
}

/** White label with the dark game outline. */
export function OutlinedLabel({ children, size = 12 }: { children: string; size?: number }) {
  return (
    <AppText numberOfLines={1} style={[styles.outlined, { fontSize: size, lineHeight: size + 5 }]}>
      {children}
    </AppText>
  );
}

/** The whole home screen sits on the stage picture: it slowly breathes, with a light beam and twinkles. */
export function HomeBackdrop() {
  const reduced = useReducedMotion();
  const zoom = useSharedValue(0);
  const beam = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    zoom.value = withRepeat(
      withTiming(1, { duration: 9000, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    beam.value = withRepeat(
      withTiming(1, { duration: 1750, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => {
      cancelAnimation(zoom);
      cancelAnimation(beam);
    };
  }, [reduced, zoom, beam]);
  const zoomStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1.04 + 0.05 * zoom.value }] }));
  const beamStyle = useAnimatedStyle(() => ({ opacity: 0.35 + 0.4 * beam.value }));
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.backdrop]}>
      <Animated.Image
        source={STAGE_IMAGE}
        resizeMode="cover"
        style={[StyleSheet.absoluteFill, styles.fullImg, zoomStyle]}
      />
      <Animated.View style={[styles.beam, beamStyle]}>
        <Svg width="100%" height="100%" viewBox="0 0 200 600" preserveAspectRatio="none">
          <Path d="M76 0 L124 0 L200 600 L0 600 Z" fill="rgba(255,230,150,0.35)" />
        </Svg>
      </Animated.View>
      {reduced ? null : TWINKLES.map((p, i) => <Twinkle key={i} {...p} index={i} />)}
    </View>
  );
}

const TWINKLES = [
  { top: '30%', left: '27%', size: 16, color: '#FFE69A' },
  { top: '45%', left: '74%', size: 12, color: '#FFFFFF' },
  { top: '56%', left: '24%', size: 14, color: '#FFD45C' },
  { top: '39%', left: '72%', size: 10, color: '#FFE69A' },
  { top: '64%', left: '77%', size: 12, color: '#FFFFFF' },
] as const;

function Twinkle({
  top,
  left,
  size,
  color,
  index,
}: {
  top: string;
  left: string;
  size: number;
  color: string;
  index: number;
}) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withDelay(
      index * 450,
      withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.sin) }), -1, true),
    );
    return () => cancelAnimation(v);
  }, [v, index]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.15 + 0.85 * v.value,
    transform: [{ scale: 0.6 + 0.55 * v.value }],
  }));
  return (
    <Animated.View
      style={[
        styles.twinkle,
        { top: top as `${number}%`, left: left as `${number}%`, width: size, height: size },
        style,
      ]}
    >
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d="M12 0l3 9 9 3-9 3-3 9-3-9-9-3 9-3z" fill={color} />
      </Svg>
    </Animated.View>
  );
}

/** A rail shortcut as a chunky square tile (gift, wheel, missions…), tilted a little and wiggling now and then. */
export function Tile({ b, index }: { b: BubbleDef; index: number }) {
  const reduced = useReducedMotion();
  const ref = useRef<View>(null);
  const [busy, setBusy] = useState(false);
  const wig = useSharedValue(0);
  const press = useSharedValue(1);
  const dot = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    // a short shake once every ~4 s, each tile at its own moment
    wig.value = withDelay(
      index * 600,
      withRepeat(
        withSequence(
          withTiming(0, { duration: 3400 }),
          withTiming(-9, { duration: 120 }),
          withTiming(8, { duration: 160 }),
          withTiming(-4, { duration: 120 }),
          withTiming(0, { duration: 120 }),
        ),
        -1,
      ),
    );
    if (b.ready)
      dot.value = withRepeat(
        withTiming(1, { duration: 600, easing: Easing.inOut(Easing.quad) }),
        -1,
        true,
      );
    else dot.value = 0;
    return () => {
      cancelAnimation(wig);
      cancelAnimation(dot);
    };
  }, [reduced, index, b.ready, wig, dot]);
  const tilt = index % 2 === 0 ? 3 : -3;
  const tileStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${wig.value}deg` }, { scale: press.value }],
  }));
  const dotStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.18 * dot.value }] }));

  const tap = async () => {
    if (busy) return;
    haptic('tap');
    press.value = withSequence(
      withTiming(0.88, { duration: 80 }),
      withTiming(1.08, { duration: 130 }),
      withTiming(1, { duration: 110 }),
    );
    const at = await new Promise<Point>((res) =>
      ref.current
        ? ref.current.measureInWindow((x, y, w, h) => res({ x: x + w / 2, y: y + h / 2 }))
        : res({ x: 0, y: 0 }),
    );
    setBusy(true);
    try {
      await b.onPress(at);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Animated.View
      entering={reduced ? undefined : FadeIn.delay(80 + index * 70)}
      exiting={reduced ? undefined : ZoomOut.duration(240)}
      style={styles.slot}
    >
      <Pressable
        onPress={() => void tap()}
        accessibilityRole="button"
        accessibilityLabel={b.badge ? `${b.label}, ${b.badge}` : b.label}
        hitSlop={4}
        style={{ transform: [{ rotate: `${tilt}deg` }], alignItems: 'center' }}
      >
        <Animated.View style={tileStyle}>
          <Raised h={5} radius={20}>
            <View ref={ref} collapsable={false} style={styles.tile}>
              <View style={styles.tileClip}>
                <LinearGradient colors={b.colors} style={StyleSheet.absoluteFill} />
                <View style={styles.tileShine} />
                {busy ? <ActivityIndicator color="#FFFFFF" /> : b.icon}
              </View>
              {b.badge && b.ready ? (
                <Animated.View style={[styles.dot, dotStyle]}>
                  <AppText numberOfLines={1} style={styles.dotText}>
                    {b.badge}
                  </AppText>
                </Animated.View>
              ) : b.badge ? (
                <View style={styles.chip}>
                  <AppText numberOfLines={1} style={styles.chipText}>
                    {b.badge}
                  </AppText>
                </View>
              ) : null}
            </View>
          </Raised>
        </Animated.View>
        <View style={styles.labelGap}>
          <OutlinedLabel>{b.label}</OutlinedLabel>
        </View>
      </Pressable>
    </Animated.View>
  );
}

/** The big green play button: breathes, a shine sweeps over it, the sloth waves from its corner. */
export function PlayButton({
  title,
  subtitle,
  onPress,
}: {
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  const reduced = useReducedMotion();
  const breathe = useSharedValue(0);
  const shine = useSharedValue(-1);
  const press = useSharedValue(1);
  useEffect(() => {
    if (reduced) return;
    breathe.value = withRepeat(
      withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }),
      -1,
      true,
    );
    shine.value = withRepeat(
      withSequence(
        withTiming(-1, { duration: 0 }),
        withDelay(1200, withTiming(1.4, { duration: 1100, easing: Easing.out(Easing.quad) })),
      ),
      -1,
    );
    return () => {
      cancelAnimation(breathe);
      cancelAnimation(shine);
    };
  }, [reduced, breathe, shine]);
  const style = useAnimatedStyle(() => ({
    transform: [{ scale: (1 + 0.035 * breathe.value) * press.value }],
  }));
  const sweep = useAnimatedStyle(() => ({
    transform: [{ translateX: shine.value * 300 }, { rotate: '20deg' }],
  }));
  return (
    <Animated.View style={[styles.stretch, style]}>
      <Raised h={7} radius={26}>
        <Pressable
          onPressIn={() => (press.value = withTiming(0.96, { duration: 80 }))}
          onPressOut={() => (press.value = withTiming(1, { duration: 120 }))}
          onPress={() => {
            haptic('tap');
            onPress();
          }}
          accessibilityRole="button"
          accessibilityLabel={`${title}, ${subtitle}`}
          style={styles.play}
        >
          <View style={styles.playClip}>
            <LinearGradient
              colors={['#8CF27A', '#34C759', '#1FA64A']}
              locations={[0, 0.55, 1]}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.playShineTop} />
            {reduced ? null : <Animated.View style={[styles.playSweep, sweep]} />}
            <View style={styles.thumb}>
              <Image source={SLOTH_HEAD} style={styles.thumbImg} resizeMode="cover" />
            </View>
            <View style={styles.playText}>
              <AppText numberOfLines={1} style={styles.playTitle}>
                {title}
              </AppText>
              <AppText numberOfLines={1} style={styles.playSub}>
                {subtitle}
              </AppText>
            </View>
            <Svg width={34} height={34} viewBox="0 0 24 24">
              <Path
                d="M17 5L8 12l9 7z"
                fill="#FFFFFF"
                stroke={INK}
                strokeWidth={1.8}
                strokeLinejoin="round"
              />
            </Svg>
          </View>
        </Pressable>
      </Raised>
    </Animated.View>
  );
}

/** A small colored mode button under the play button. */
export function ModeButton({
  label,
  colors,
  shadow,
  icon,
  onPress,
}: {
  label: string;
  colors: [string, string];
  shadow: string;
  icon: ReactNode;
  onPress: () => void;
}) {
  return (
    <Raised h={4} radius={16} style={styles.flex}>
      <Pressable
        onPress={() => {
          haptic('tap');
          onPress();
        }}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [styles.mode, pressed && styles.pressed]}
      >
        <View style={styles.modeClip}>
          <LinearGradient colors={colors} style={StyleSheet.absoluteFill} />
          {icon}
          <AppText numberOfLines={1} style={[styles.modeText, { textShadowColor: shadow }]}>
            {label}
          </AppText>
        </View>
      </Pressable>
    </Raised>
  );
}

export function BoltIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Path
        d="M13 2L4 14h7l-1 8 9-12h-7z"
        fill="#FFD45C"
        stroke={INK}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function HouseIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Path
        d="M3 11l9-7 9 7v10H3z"
        fill="#FFFFFF"
        stroke={INK}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
      <Path d="M10 14h4v7h-4z" fill="#FF8AC8" stroke={INK} strokeWidth={1.4} />
    </Svg>
  );
}

const TILE = 58;
const styles = StyleSheet.create({
  stretch: { alignSelf: 'stretch' },
  flex: { flex: 1 },
  pressed: { transform: [{ scale: 0.96 }] },
  backdrop: { backgroundColor: '#1B0B4A', overflow: 'hidden' },
  fullImg: { width: '100%', height: '100%' },
  beam: { position: 'absolute', top: 0, left: '24%', width: '52%', height: '72%' },
  twinkle: { position: 'absolute' },
  outlined: {
    fontFamily: 'IBMPlexSansHebrew_700Bold',
    color: '#FFFFFF',
    textAlign: 'center',
    textShadowColor: INK,
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 2,
  },
  slot: { alignItems: 'center', width: 74 },
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: 20,
    borderWidth: 3,
    borderColor: INK,
    backgroundColor: INK,
  },
  tileClip: {
    flex: 1,
    borderRadius: 17,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileShine: {
    position: 'absolute',
    top: 0,
    start: 0,
    end: 0,
    height: 3,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  dot: {
    position: 'absolute',
    top: -9,
    left: -9,
    minWidth: 22,
    height: 22,
    paddingHorizontal: 5,
    borderRadius: 11,
    backgroundColor: '#FF2D55',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotText: {
    fontFamily: 'IBMPlexSansHebrew_700Bold',
    fontSize: 11,
    lineHeight: 14,
    color: '#FFFFFF',
  },
  chip: {
    position: 'absolute',
    bottom: -10,
    alignSelf: 'center',
    paddingHorizontal: 7,
    borderRadius: 999,
    backgroundColor: INK,
  },
  chipText: {
    fontFamily: 'IBMPlexSansHebrew_700Bold',
    fontSize: 11,
    lineHeight: 15,
    color: '#FFD45C',
  },
  labelGap: { marginTop: 9 },
  play: { height: 84, borderRadius: 26, borderWidth: 3, borderColor: INK, backgroundColor: INK },
  playClip: {
    flex: 1,
    borderRadius: 23,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingStart: 10,
    paddingEnd: 14,
  },
  playShineTop: {
    position: 'absolute',
    top: 0,
    start: 0,
    end: 0,
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.5)',
  },
  playSweep: {
    position: 'absolute',
    top: -20,
    bottom: -20,
    left: '40%',
    width: 50,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  thumb: {
    width: 62,
    height: 62,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    overflow: 'hidden',
    backgroundColor: '#7B5CF0',
  },
  thumbImg: { width: '100%', height: '120%' },
  playText: { flex: 1, gap: 2 },
  playTitle: {
    fontFamily: 'IBMPlexSansHebrew_700Bold',
    fontSize: 30,
    lineHeight: 38,
    color: '#FFFFFF',
    textShadowColor: '#0E6B2C',
    textShadowOffset: { width: 0, height: 3 },
    textShadowRadius: 1,
  },
  playSub: {
    fontFamily: 'IBMPlexSansHebrew_700Bold',
    fontSize: 13,
    lineHeight: 17,
    color: '#F0FFE8',
    textShadowColor: '#0E6B2C',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 1,
  },
  mode: {
    height: 44,
    borderRadius: 16,
    borderWidth: 2.5,
    borderColor: INK,
    backgroundColor: INK,
  },
  modeClip: {
    flex: 1,
    borderRadius: 13.5,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  modeText: {
    fontFamily: 'IBMPlexSansHebrew_700Bold',
    fontSize: 15,
    lineHeight: 20,
    color: '#FFFFFF',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 1,
  },
});
