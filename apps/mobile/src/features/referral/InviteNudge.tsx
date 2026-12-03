import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText, Card, Sloth, StickerButton } from '@/design-system/components';
import { colors, space } from '@/design-system/tokens';
import { useSettingsStore } from '@/features/settings/store';
import { strings } from '@/lib/i18n';

const t = strings.referral;
const DAYS = 2 * 24 * 60 * 60 * 1000;

/**
 * After a good game (shown at most once every two days): "send the game to a friend". A good result is
 * the moment a player most wants to share, and every friend who joins brings both of them a prize.
 */
export function InviteNudge({ good }: { good: boolean }) {
  const last = useSettingsStore((s) => s.inviteNudgeAt);
  const [show] = useState(() => good && Date.now() - (last ?? 0) > DAYS);
  if (!show) return null;
  const open = () => {
    useSettingsStore.getState().set({ inviteNudgeAt: Date.now() });
    router.push('/invite');
  };
  return (
    <Card kind="panel" padding={space.md} style={styles.card}>
      <View style={styles.row}>
        <Sloth size={64} />
        <View style={styles.flex}>
          <AppText variant="label">{t.nudgeTitle}</AppText>
          <AppText variant="caption" color={colors.textMuted}>
            {t.nudgeBody}
          </AppText>
        </View>
      </View>
      <StickerButton label={t.nudgeCta} icon="gift" size="sm" fullWidth onPress={open} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  flex: { flex: 1 },
});
