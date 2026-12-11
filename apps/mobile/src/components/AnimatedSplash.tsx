/* eslint-disable @typescript-eslint/no-require-imports */
import { useEffect } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { AppText } from '@/design-system/components';
import { useReducedMotion } from '@/design-system/feedback/reducedMotion';

const SLOTH = require('../../assets/mascot/sloth.webp');
/** Same as the native launch screen (app.config splash), so the hand-over has no flash. */
const BG = '#1F1160';
/** The approved design is drawn on a 390×844 phone; everything is placed in those units. */
const W = 390;
const H = 844;
const CX = 195;
const CY = 350;

const STARS = [
  'M62 190 l5 12 12 5 -12 5 -5 12 -5 -12 -12 -5 12 -5z',
  'M320 240 l4 9 9 4 -9 4 -4 9 -4 -9 -9 -4 9 -4z',
  'M300 520 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z',
  'M80 470 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z',
  'M340 120 l3 6 6 3 -6 3 -3 6 -3 -6 -6 -3 6 -3z',
];

/** The purple stage of the launch screen: a radial glow, soft light rays and a few stars. */
function Backdrop() {
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      style={StyleSheet.absoluteFill}
    >
      <Defs>
        <RadialGradient
          id="bg"
          cx={CX}
          cy={CY + 20}
          rx={W * 0.9}
          ry={H * 0.55}
          gradientUnits="userSpaceOnUse"
        >
          <Stop offset="0" stopColor="#9B5CFF" />
          <Stop offset="0.45" stopColor="#5A2FD6" />
          <Stop offset="1" stopColor={BG} />
        </RadialGradient>
      </Defs>
      <Rect x={-400} y={-400} width={W + 800} height={H + 800} fill="url(#bg)" />
      <G fill="#FFFFFF" opacity={0.07}>
        <Path d={`M${CX} ${CY} L-60 0 L40 0 Z`} />
        <Path d={`M${CX} ${CY} L120 0 L210 0 Z`} />
        <Path d={`M${CX} ${CY} L290 0 L390 0 Z`} />
        <Path d={`M${CX} ${CY} L450 120 L450 260 Z`} />
        <Path d={`M${CX} ${CY} L-60 140 L-60 280 Z`} />
      </G>
      <G fill="#FFE69A">
        {STARS.map((d) => (
          <Path key={d} d={d} />
        ))}
      </G>
    </Svg>
  );
}

/** Two soft gold halos behind the sloth (their own layer, so they can breathe). */
function Halo() {
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      style={StyleSheet.absoluteFill}
    >
      <Circle cx={CX} cy={CY} r={150} fill="#FFD45C" opacity={0.18} />
      <Circle cx={CX} cy={CY} r={105} fill="#FFD45C" opacity={0.18} />
    </Svg>
  );
}

function Dot({ i, reduced }: { i: number; reduced: boolean }) {
  const v = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    v.value = withDelay(
      i * 180,
      withRepeat(
        withSequence(withTiming(1, { duration: 300 }), withTiming(0, { duration: 300 })),
        -1,
      ),
    );
  }, [i, reduced, v]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.3 + 0.7 * v.value,
    transform: [{ scale: 0.85 + 0.3 * v.value }],
  }));
  return <Animated.View style={[styles.dot, style]} />;
}

/**
 * Takes over from the plain launch color: the purple stage glows in, the sloth pops up,
 * the name lands, and the whole thing fades into the app (about 1.8 s; shorter with reduced motion).
 */
export function AnimatedSplash({ onDone }: { onDone: () => void }) {
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  // "slice": the 390×844 design covers the screen, centered (same as the SVG backdrop)
  const k = Math.max(width / W, height / H);
  const ox = (width - W * k) / 2;
  const oy = (height - H * k) / 2;

  const bg = useSharedValue(0);
  const sloth = useSharedValue(0);
  const halo = useSharedValue(0);
  const title = useSharedValue(0);
  const out = useSharedValue(1);

  useEffect(() => {
    const finish = () => {
      out.value = withTiming(0, { duration: reduced ? 220 : 360 }, (ok) => {
        if (ok) runOnJS(onDone)();
      });
    };
    if (reduced) {
      bg.value = 1;
      sloth.value = 1;
      title.value = 1;
      const id = setTimeout(finish, 450);
      return () => clearTimeout(id);
    }
    bg.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.quad) });
    sloth.value = withDelay(120, withSpring(1, { damping: 11, stiffness: 140 }));
    halo.value = withDelay(
      200,
      withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.sin) }), -1, true),
    );
    title.value = withDelay(450, withSpring(1, { damping: 12, stiffness: 150 }));
    const id = setTimeout(finish, 1500);
    return () => clearTimeout(id);
  }, [reduced, onDone, bg, sloth, halo, title, out]);

  const root = useAnimatedStyle(() => ({ opacity: out.value }));
  const bgStyle = useAnimatedStyle(() => ({ opacity: bg.value }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: bg.value * (0.7 + 0.3 * halo.value),
    transform: [{ scale: 0.96 + 0.08 * halo.value }],
  }));
  const slothStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, sloth.value * 1.5),
    transform: [{ translateY: 30 * (1 - sloth.value) }, { scale: 0.7 + 0.3 * sloth.value }],
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, title.value),
    transform: [{ translateY: 24 * (1 - title.value) }, { scale: 0.85 + 0.15 * title.value }],
  }));

  const at = (x: number, y: number, w: number, h: number) => ({
    position: 'absolute' as const,
    left: ox + x * k,
    top: oy + y * k,
    width: w * k,
    height: h * k,
  });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, root]} pointerEvents="none">
      <Animated.View style={[StyleSheet.absoluteFill, bgStyle]}>
        <Backdrop />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, haloStyle]}>
        <Halo />
      </Animated.View>
      <Animated.View style={[at(95, 190, 200, 260), slothStyle]}>
        <Image source={SLOTH} style={styles.fill} resizeMode="contain" />
      </Animated.View>
      <Animated.View style={[at(0, 470, W, 160), styles.titleWrap, titleStyle]}>
        <AppText
          style={[styles.small, { fontSize: 22 * k, lineHeight: 30 * k, letterSpacing: 3 * k }]}
        >
          טריוויה
        </AppText>
        <AppText
          style={[
            styles.big,
            { fontSize: 72 * k, lineHeight: 90 * k, textShadowOffset: { width: 0, height: 5 * k } },
          ]}
        >
          האלוף
        </AppText>
        <AppText style={[styles.tag, { fontSize: 15 * k, lineHeight: 22 * k }]}>
          מי יודע הכי הרבה?
        </AppText>
      </Animated.View>
      <View style={[styles.dots, { bottom: oy + 70 * k }]}>
        {[0, 1, 2].map((i) => (
          <Dot key={i} i={i} reduced={reduced} />
        ))}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: BG, zIndex: 100, elevation: 100 },
  fill: { width: '100%', height: '100%' },
  titleWrap: { alignItems: 'center' },
  small: { fontFamily: 'IBMPlexSansHebrew_700Bold', color: '#D9CCFF' },
  big: {
    fontFamily: 'IBMPlexSansHebrew_700Bold',
    color: '#FFD45C',
    textShadowColor: '#C46A00',
    textShadowRadius: 1,
  },
  tag: { fontFamily: 'IBMPlexSansHebrew_600SemiBold', color: '#EDE6FF' },
  dots: {
    position: 'absolute',
    start: 0,
    end: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FFD45C' },
});
