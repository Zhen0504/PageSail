type CapacitorHapticsPlugin = {
  impact?: (options: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void>;
};

type CapacitorLike = {
  Plugins?: {
    Haptics?: CapacitorHapticsPlugin;
  };
  Haptics?: CapacitorHapticsPlugin;
};

declare global {
  interface Window {
    Capacitor?: CapacitorLike;
  }
}

export const triggerMediumHaptic = async (): Promise<boolean> => {
  try {
    const capacitor = window.Capacitor;
    const impact =
      capacitor?.Plugins?.Haptics?.impact || capacitor?.Haptics?.impact;
    if (typeof impact === 'function') {
      await impact({ style: 'MEDIUM' });
      return true;
    }
  } catch (error) {
    console.warn('[Haptics] Capacitor medium impact failed', error);
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      return navigator.vibrate([18, 12, 28]);
    }
  } catch (error) {
    console.warn('[Haptics] navigator.vibrate fallback failed', error);
  }

  return false;
};
