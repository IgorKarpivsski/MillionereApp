import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Settings } from '@fm/shared';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/**
 * Local mirror of the user's settings so haptics/sound/motion react instantly
 * and work offline. The server copy (user_settings) is the source of truth
 * across devices; `hydrateFromServer` runs whenever get_my_state returns.
 */
interface SettingsState {
  sound: boolean;
  music: boolean;
  haptics: boolean;
  reducedMotion: boolean;
  /** Accessibility: ~20% bigger text everywhere (on top of the system font size). Device-only. */
  largeText: boolean;
  /** Accessibility: 1.5x answer time (stored on the server, which enforces it). */
  extendedTime: boolean;
  /** האלוף ג'וניור: no clock, easier questions, bigger text (enforced on the server). */
  junior: boolean;
  /** Local reminder notifications (wheel, streak, tickets). Device-only. */
  reminders: boolean;
  remindersAsked: boolean;
  /** Last league week whose result popup was shown. */
  leagueSeenWeek: string | null;
  /** The rating popup is done for good (rated, or asked twice). Device-only. */
  reviewAsked: boolean;
  /** "Later" on the rating popup: don't ask again before this time (ms). Device-only. */
  rateNextAt: number | null;
  /** How many times the rating popup was shown. Device-only. */
  rateShown: number;
  /** Good results so far (the rating popup waits for a few). Device-only. */
  rateGood: number;
  /** Age band from the neutral age screen (null = not asked yet → treated as a child). Device-only. */
  ageBand: 'under13' | '13to15' | '16plus' | null;
  /** The first-run screens (notifications, age, about you, nickname) are done. Device-only. */
  onboarded: boolean;
  /** The sloth's guided tour of the home screen has been shown (or skipped). Device-only. */
  tourDone: boolean;
  /** Game modes already tried, so their "new!" chip goes away. Device-only. */
  seenModes: string[];
  /** The four-currencies explainer was shown. Device-only. */
  currencyHelpSeen: boolean;
  /** Israel day on which the "tomorrow's gift" card was last shown (at most once a day). Device-only. */
  tomorrowDay: string | null;
  /** When the "invite a friend" card after a good game was last used (ms). Device-only. */
  inviteNudgeAt: number | null;
  /** Israel day on which the monthly calendar popped up by itself (at most once a day). Device-only. */
  calendarDay: string | null;
  set: (patch: Partial<Omit<SettingsState, 'set' | 'hydrateFromServer'>>) => void;
  hydrateFromServer: (s: Settings) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      sound: true,
      music: true,
      haptics: true,
      reducedMotion: false,
      largeText: false,
      extendedTime: false,
      junior: false,
      reminders: true,
      remindersAsked: false,
      leagueSeenWeek: null,
      reviewAsked: false,
      rateNextAt: null,
      rateShown: 0,
      rateGood: 0,
      ageBand: null,
      onboarded: false,
      tourDone: false,
      seenModes: [],
      currencyHelpSeen: false,
      tomorrowDay: null,
      inviteNudgeAt: null,
      calendarDay: null,
      set: (patch) => set(patch),
      hydrateFromServer: (s) =>
        set({ sound: s.sound, music: s.music, haptics: s.haptics, reducedMotion: s.reduced_motion, extendedTime: s.extended_time, junior: s.junior }),
    }),
    {
      name: 'fm.settings.v1',
      storage: createJSONStorage(() => AsyncStorage),
      // v1: players who already answered the age question are past the first run
      version: 1,
      migrate: (persisted, version) => {
        const p = (persisted ?? {}) as Record<string, unknown>;
        if (version < 1) {
          const old = p.ageBand != null;
          return { ...p, onboarded: old, tourDone: old } as unknown as SettingsState;
        }
        return p as unknown as SettingsState;
      },
      partialize: ({ sound, music, haptics, reducedMotion, largeText, extendedTime, junior, reminders, remindersAsked, leagueSeenWeek, reviewAsked, rateNextAt, rateShown, rateGood, ageBand, onboarded, tourDone, seenModes, currencyHelpSeen, tomorrowDay, inviteNudgeAt, calendarDay }) => ({
        sound,
        music,
        haptics,
        reducedMotion,
        largeText,
        extendedTime,
        junior,
        reminders,
        remindersAsked,
        leagueSeenWeek,
        reviewAsked,
        rateNextAt,
        rateShown,
        rateGood,
        ageBand,
        onboarded,
        tourDone,
        seenModes,
        currencyHelpSeen,
        tomorrowDay,
        inviteNudgeAt,
        calendarDay,
      }),
    },
  ),
);

/** Remember that a mode was played (drops its "new!" chip on the home screen). */
export function markModeSeen(mode: string) {
  const { seenModes, set } = useSettingsStore.getState();
  if (!seenModes.includes(mode)) set({ seenModes: [...seenModes, mode] });
}
