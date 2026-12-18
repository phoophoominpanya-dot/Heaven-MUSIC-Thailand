import type { PerformancePreference, PerformanceTier } from '../types/music';

export interface DevicePerformanceProfile {
  recommendedTier: PerformanceTier;
  cores: number | null;
  memoryGb: number | null;
  reducedMotion: boolean;
  smallScreen: boolean;
  saveData: boolean;
}

export function detectDevicePerformance(): DevicePerformanceProfile {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      recommendedTier: 'high',
      cores: null,
      memoryGb: null,
      reducedMotion: false,
      smallScreen: false,
      saveData: false,
    };
  }

  let cores: number | null = null;
  try {
    if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency > 0) {
      cores = navigator.hardwareConcurrency;
    }
  } catch {
    // ignore
  }

  let memoryGb: number | null = null;
  try {
    const dm = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
    if (typeof dm === 'number' && dm > 0) {
      memoryGb = dm;
    }
  } catch {
    // ignore
  }

  let reducedMotion = false;
  try {
    reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    // ignore
  }

  let saveData = false;
  try {
    const conn = (navigator as unknown as { connection?: { saveData?: boolean } }).connection;
    saveData = Boolean(conn?.saveData);
  } catch {
    // ignore
  }

  const smallScreen = window.innerWidth < 768;

  let recommendedTier: PerformanceTier = 'high';
  if (
    reducedMotion ||
    saveData ||
    (cores !== null && cores <= 4) ||
    (memoryGb !== null && memoryGb <= 2)
  ) {
    recommendedTier = 'lite';
  } else if (
    smallScreen ||
    (cores !== null && cores <= 7) ||
    (memoryGb !== null && memoryGb <= 4)
  ) {
    recommendedTier = 'balanced';
  }

  return {
    recommendedTier,
    cores,
    memoryGb,
    reducedMotion,
    smallScreen,
    saveData,
  };
}

export function resolveEffectivePerformanceTier(
  preference: PerformancePreference,
  batterySaver: boolean,
  detected: DevicePerformanceProfile
): PerformanceTier {
  if (batterySaver) return 'lite';
  if (preference !== 'auto') return preference;
  return detected.recommendedTier;
}
