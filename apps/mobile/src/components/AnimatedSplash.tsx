/* eslint-disable @typescript-eslint/no-require-imports */
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { AppText } from '@/design-system/components';
import { useReducedMotion } from '@/design-system/feedback/reducedMotion';

const ICON = require('../../assets/images/splash-icon.png');
/** Same as the native splash, so the hand-over is seamless. */
const BG = '#1E1250';
const RAYS = 12;

/**
 * Takes over from the static launch screen: the sloth pops, light rays spin up, the name lands
 * with a shine, and the whole thing fades into the app (about 1.6 s; a short fade with reduced motion).
 */
export function AnimatedSplash({ onDone }: { onDone: () => void }) {
  const reduced = useReducedMotion();
  const pop = useSharedValue(1);
  const rays = useSharedValue(0);
  const spin = useSharedValue(0);
  const title = useSharedValue(0);
  const shine = useSharedValue(-1);
  const out = useSharedValue(1);

  useEffect(() => {
    const finish = () => {
      out.value = withTiming(0, { duration: reduced ? 250 : 380 }, (ok) => {
        if (ok) runOnJS(onDone)();
      });
    };
    if (reduced) {
      title.value = 1;
      const id = setTimeout(finish, 350);
      return () => clearTimeout(id);
    }
    pop.value = withSequence(withTiming(0.86, { duration: 140 }), withSpring(1.08, { damping: 7, stiffness: 180 }), withTiming(1, { duration: 160 }));
    rays.value = withDelay(120, withTiming(1, { duration: 420 }));
    spin.value = withTiming(1, { duration: 1700, easing: Easing.out(Easing.quad) });
    title.value = withDelay(380, withSpring(1, { damping: 9, stiffness: 140 }));
    shine.value = withDelay(800, withTiming(1.4, { duration: 600, easing: Easing.inOut(Easing.quad) }));
    const id = setTimeout(finish, 1300);
    return () => clearTimeout(id);
  }, [reduced, onDone, pop, rays, spin, title, shine, out]);

  const root = useAnimatedStyle(() => ({ opacity: out.value }));
  const icon = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }, { translateY: -40 * title.value }] }));
  const rayStyle = useAnimatedStyle(() => ({ opacity: 0.55 * rays.value, transform: [{ translateY: -40 * title.value }, { rotate: `${spin.value * 120}deg` }, { scale: 0.6 + 0.6 * rays.value }] }));
  const titleStyle = useAnimatedStyle(() => ({ opacity: title.value, transform: [{ translateY: 40 + 20 * (1 - title.value) }, { scale: 0.7 + 0.3 * title.value }] }));
  const shineStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shine.value * 220 }, { rotate: '20deg' }] }));

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, root]} pointerEvents="none">
      <Animated.View style={[styles.rays, rayStyle]}>
        {Array.from({ length: RAYS }, (_, i) => (
          <View key={i} style={[styles.ray, { transform: [{ rotate: `${(360 / RAYS) * i}deg` }] }]}>
            <LinearGradient colors={['rgba(255,214,90,0)', 'rgba(255,214,90,0.9)']} style={styles.rayFill} />
          </View>
        ))}
      </Animated.View>
      <Animated.View style={[styles.iconWrap, icon]}>
        <Image source={ICON} style={styles.icon} />
      </Animated.View>
      <Animated.View style={[styles.titleWrap, titleStyle]}>
        <AppText style={styles.small}>טריוויה</AppText>
        <View style={styles.bigClip}>
          <AppText style={styles.big}>האלוף</AppText>
          <Animated.View style={[styles.shine, shineStyle]} />
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const SIZE = 180;
const styles = StyleSheet.create({
  root: { backgroundColor: BG, alignItems: 'center', justifyContent: 'center', zIndex: 100, elevation: 100 },
  rays: { position: 'absolute', width: 420, height: 420, alignItems: 'center', justifyContent: 'center' },
  ray: { position: 'absolute', width: 26, height: 420, alignItems: 'center' },
  rayFill: { width: 26, height: 210, borderTopLeftRadius: 13, borderTopRightRadius: 13 },
  iconWrap: { width: SIZE, height: SIZE, borderRadius: 36, overflow: 'hidden', borderWidth: 3, borderColor: '#FFD65A' },
  icon: { width: '100%', height: '100%' },
  titleWrap: { position: 'absolute', top: '50%', marginTop: SIZE / 2 - 10, alignItems: 'center' },
  small: { fontFamily: 'IBMPlexSansHebrew_700Bold', fontSize: 22, lineHeight: 28, color: '#FFFFFF' },
  bigClip: { overflow: 'hidden', paddingHorizontal: 8 },
  big: {
    fontFamily: 'IBMPlexSansHebrew_700Bold',
    fontSize: 52,
    lineHeight: 64,
    color: '#FFD65A',
    textShadowColor: 'rgba(255,150,0,0.7)',
    textShadowRadius: 14,
  },
  shine: { position: 'absolute', top: -10, bottom: -10, left: '30%', width: 28, backgroundColor: 'rgba(255,255,255,0.55)' },
});
