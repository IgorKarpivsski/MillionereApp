import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { AppText } from '@/design-system/components';
import { haptic } from '@/design-system/feedback/haptics';
import { useReducedMotion } from '@/design-system/feedback/reducedMotion';
import { TourTarget } from '@/features/tour/Tour';

/** Dark outline used all over the game UI (tiles, buttons, the bar's top edge). */
export const INK = '#1A0A3D';
const BAR = '#2A1475';

/** The tab icons from the approved home design (colorful, outlined; drawn here, not fonts). */
function TabIcon({ name, size = 28, active }: { name: string; size?: number; active: boolean }) {
  const s = { width: size, height: size, viewBox: '0 0 24 24' };
  switch (name) {
    case 'index':
      return (
        <Svg {...s}>
          <Path
            d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"
            fill={active ? '#FFFFFF' : '#FFD45C'}
            stroke={INK}
            strokeWidth={1.8}
            strokeLinejoin="round"
          />
        </Svg>
      );
    case 'play':
      return (
        <Svg {...s}>
          <Circle cx={12} cy={12} r={9} fill="#4FD1FF" stroke={INK} strokeWidth={1.8} />
          <Path
            d="M10 8l6 4-6 4z"
            fill="#FFFFFF"
            stroke={INK}
            strokeWidth={1.4}
            strokeLinejoin="round"
          />
        </Svg>
      );
    case 'packs':
      return (
        <Svg {...s}>
          <Path
            d="M4 9l2-5h12l2 5z"
            fill="#FF5A7A"
            stroke={INK}
            strokeWidth={1.8}
            strokeLinejoin="round"
          />
          <Rect x={5} y={9} width={14} height={11} fill="#FFE69A" stroke={INK} strokeWidth={1.8} />
          <Rect x={10} y={13} width={4} height={7} fill="#46D37A" stroke={INK} strokeWidth={1.4} />
        </Svg>
      );
    case 'collection':
      return (
        <Svg {...s}>
          <Rect
            x={5}
            y={3}
            width={15}
            height={18}
            rx={2}
            fill="#B07BFF"
            stroke={INK}
            strokeWidth={1.8}
          />
          <Rect
            x={8}
            y={6.5}
            width={9}
            height={6}
            rx={1}
            fill="#FFFFFF"
            stroke={INK}
            strokeWidth={1.4}
          />
        </Svg>
      );
    default:
      return (
        <Svg {...s}>
          <Path d="M7 4h10v5a5 5 0 0 1-10 0z" fill="#FFD45C" stroke={INK} strokeWidth={1.8} />
          <Path
            d="M10 15h4v3h3v3H7v-3h3z"
            fill="#FFD45C"
            stroke={INK}
            strokeWidth={1.8}
            strokeLinejoin="round"
          />
        </Svg>
      );
  }
}

/** Routes reachable from elsewhere (e.g. the profile from the top bar) but not shown as tabs. */
const HIDDEN = new Set(['profile']);

/** The active tab rises out of the bar as a gold tile; the others sit flat. */
function Tab({
  label,
  name,
  focused,
  onPress,
}: {
  label: string;
  name: string;
  focused: boolean;
  onPress: () => void;
}) {
  const reduced = useReducedMotion();
  const pop = useSharedValue(1);
  useEffect(() => {
    if (focused && !reduced)
      pop.value = withSequence(
        withTiming(0.82, { duration: 70 }),
        withSpring(1, { damping: 9, stiffness: 240 }),
      );
  }, [focused, reduced, pop]);
  const lift = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  let icon: ReactNode = <TabIcon name={name} active={focused} />;
  if (focused) {
    icon = (
      <View style={styles.raisedBase}>
        <View style={styles.raisedDrop} />
        <View style={styles.raised}>
          <LinearGradient
            colors={['#FFD45C', '#F29000']}
            style={[StyleSheet.absoluteFill, styles.raisedFill]}
          />
          <View style={styles.raisedShine} />
          <TabIcon name={name} active />
        </View>
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => {
        haptic('select');
        onPress();
      }}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={label}
      style={styles.tab}
    >
      <Animated.View style={[styles.iconSlot, lift]}>{icon}</Animated.View>
      <AppText numberOfLines={1} style={[styles.label, focused ? styles.labelOn : null]}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** Solid game-style tab bar from the approved design. Order follows the route order (rightmost first in RTL). */
export function TabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) + 4 }]}
      accessibilityRole="tablist"
    >
      {state.routes.map((route, i) => {
        if (HIDDEN.has(route.name)) return null;
        const options = descriptors[route.key]?.options;
        const label = typeof options?.title === 'string' ? options.title : route.name;
        const focused = state.index === i;
        return (
          <TourTarget key={route.key} id={`tab-${route.name}`} style={styles.tabWrap}>
            <Tab
              name={route.name}
              label={label}
              focused={focused}
              onPress={() => {
                const event = navigation.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
              }}
            />
          </TourTarget>
        );
      })}
    </View>
  );
}

/** The bar's own height above the system inset (tabs + padding + top edge). */
export const TAB_BAR_HEIGHT = 66;

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    start: 0,
    end: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: BAR,
    borderTopWidth: 3,
    borderTopColor: INK,
    paddingTop: 6,
    paddingHorizontal: 8,
  },
  tabWrap: { flex: 1 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 3, minHeight: 50 },
  // the raised tile is taller than the slot and grows upward out of the bar
  iconSlot: { height: 30, alignItems: 'center', justifyContent: 'flex-end' },
  raised: {
    width: 52,
    height: 52,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: INK,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: INK,
  },
  // the hard 3D drop under the tile (a dark copy, no blur)
  raisedBase: { paddingBottom: 4 },
  raisedDrop: {
    position: 'absolute',
    top: 4,
    start: 0,
    end: 0,
    bottom: 0,
    borderRadius: 18,
    backgroundColor: INK,
  },
  raisedFill: { borderRadius: 15 },
  raisedShine: {
    position: 'absolute',
    top: 0,
    start: 0,
    end: 0,
    height: 3,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  label: {
    fontFamily: 'IBMPlexSansHebrew_700Bold',
    fontSize: 11,
    lineHeight: 14,
    color: '#C9B8FF',
  },
  labelOn: {
    color: '#FFFFFF',
    textShadowColor: INK,
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 1,
  },
});
