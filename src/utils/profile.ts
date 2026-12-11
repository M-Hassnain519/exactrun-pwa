import { RunnerGender, RunnerProfile } from '../types/run';

const PROFILE_STORAGE_KEY = 'exactrun_profile_v1';

export const DEFAULT_PROFILE: RunnerProfile = {
  age: null,
  weightKg: 70,
  heightCm: 175,
  gender: 'unspecified',
};

export function loadRunnerProfile(): RunnerProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    const parsed = JSON.parse(raw) as Partial<RunnerProfile>;
    return {
      age:
        typeof parsed.age === 'number' && parsed.age >= 10 && parsed.age <= 120
          ? Math.round(parsed.age)
          : null,
      weightKg:
        typeof parsed.weightKg === 'number' &&
        parsed.weightKg >= 20 &&
        parsed.weightKg <= 350
          ? Number(parsed.weightKg.toFixed(1))
          : DEFAULT_PROFILE.weightKg,
      heightCm:
        typeof parsed.heightCm === 'number' &&
        parsed.heightCm >= 80 &&
        parsed.heightCm <= 260
          ? Math.round(parsed.heightCm)
          : DEFAULT_PROFILE.heightCm,
      gender: isValidGender(parsed.gender) ? parsed.gender : 'unspecified',
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}

function isValidGender(val: unknown): val is RunnerGender {
  return (
    val === 'unspecified' ||
    val === 'female' ||
    val === 'male' ||
    val === 'other'
  );
}

export function saveRunnerProfile(profile: RunnerProfile): RunnerProfile {
  const sanitized: RunnerProfile = {
    age:
      profile.age !== null && profile.age >= 10 && profile.age <= 120
        ? Math.round(profile.age)
        : null,
    weightKg: Math.min(350, Math.max(20, Number(profile.weightKg.toFixed(1)) || 70)),
    heightCm: Math.min(260, Math.max(80, Math.round(profile.heightCm) || 175)),
    gender: isValidGender(profile.gender) ? profile.gender : 'unspecified',
  };

  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage errors
  }

  return sanitized;
}

export type BMICategory = 'Underweight' | 'Normal' | 'Overweight' | 'Obese';

export interface BMIResult {
  value: number;
  category: BMICategory;
}

export function calculateBMI(weightKg: number, heightCm: number): BMIResult {
  const safeWeight = Math.max(20, weightKg);
  const heightM = Math.max(0.8, heightCm / 100);
  const rawBmi = safeWeight / (heightM * heightM);
  const value = Number(rawBmi.toFixed(1));

  let category: BMICategory = 'Normal';
  if (value < 18.5) {
    category = 'Underweight';
  } else if (value < 25) {
    category = 'Normal';
  } else if (value < 30) {
    category = 'Overweight';
  } else {
    category = 'Obese';
  }

  return { value, category };
}

export function cmToFeetInches(cm: number): { feet: number; inches: number } {
  const totalInches = Math.round(cm / 2.54);
  const feet = Math.floor(totalInches / 12);
  const inches = totalInches % 12;
  return { feet, inches };
}

export function feetInchesToCm(feet: number, inches: number): number {
  const safeFeet = Math.max(2, Math.min(8, Math.floor(feet) || 0));
  const safeInches = Math.max(0, Math.min(11, Math.floor(inches) || 0));
  return Math.round((safeFeet * 12 + safeInches) * 2.54);
}

/**
 * Realistic calorie expenditure based on ACSM horizontal running/walking VO2 equations
 * scaled by runner weight, pace intensity, and optional gender/age metabolic factors.
 */
export function calculateRunCalories(
  distanceKm: number,
  durationSec: number,
  profile: RunnerProfile
): number {
  if (distanceKm < 0.01 || durationSec <= 0) {
    return 0;
  }

  const durationMin = durationSec / 60;
  const speedMetersPerMin = Math.min(380, (distanceKm * 1000) / durationMin);

  // ACSM: running (>= 134 m/min ~ 8 km/h) vs jogging/walking (< 134 m/min)
  const vo2 =
    speedMetersPerMin >= 134
      ? 0.2 * speedMetersPerMin + 3.5
      : 0.1 * speedMetersPerMin + 3.5;

  let kcal = ((vo2 * profile.weightKg) / 200) * durationMin;

  if (profile.gender === 'female') {
    kcal *= 0.94;
  }
  if (profile.age !== null && profile.age > 35) {
    const ageFactor = Math.max(0.88, 1 - (profile.age - 35) * 0.002);
    kcal *= ageFactor;
  }

  return Math.max(1, Math.round(kcal));
}
