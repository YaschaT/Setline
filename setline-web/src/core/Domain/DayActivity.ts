// DayActivity.swift — cardio, stretching or a warm-up done on a day, next
// to (or instead of) the workout: what it was, how long, and the few settings
// worth keeping — an incline walk's incline and speed, a bike's level, the
// heart-rate zone. Kept with the account (`iosDayActivities`), newest first,
// so the phone and the web show the same day.
import { ExerciseMetadata } from "../Catalog/ExerciseMetadata";
import type { Muscle } from "./ExerciseAttributes";

export type DayActivity_Kind = "cardio" | "stretch" | "warmup";
export type DayActivity_Machine = "inclineWalk" | "walk" | "run" | "bike" | "rower" | "stairs" | "elliptical";
export type DayActivity_Setting = "incline" | "speed" | "level";

export interface DayActivity {
  id: string;
  /** The day it belongs to, `yyyy-MM-dd`. */
  date: string;
  kind: DayActivity_Kind;
  /** Cardio only. */
  machine?: DayActivity_Machine;
  minutes: number;
  /** Percent. */
  incline?: number;
  /** Kilometres an hour. */
  speed?: number;
  level?: number;
  /** Heart-rate zone 1…5; absent when not said. */
  zone?: number;
  /** A follow-along video or page, for stretching. */
  link?: string;
  /** The moves of a warm-up, by name. */
  moves?: string[];
  /** The plan it was started from (`ActivityPlan.id`), which it ticks off. */
  planID?: string;
  /** When it was logged, seconds since 1970. */
  loggedAt: number;
}

const KINDS: readonly DayActivity_Kind[] = ["cardio", "stretch", "warmup"];
const MACHINES: readonly DayActivity_Machine[] = ["inclineWalk", "walk", "run", "bike", "rower", "stairs", "elliptical"];

export const Machine = {
  all: MACHINES,

  title(machine: DayActivity_Machine): string {
    switch (machine) {
      case "inclineWalk":
        return "Incline walk";
      case "walk":
        return "Walk";
      case "run":
        return "Run";
      case "bike":
        return "Bike";
      case "rower":
        return "Rower";
      case "stairs":
        return "Stair climber";
      case "elliptical":
        return "Cross trainer";
    }
  },

  settings(machine: DayActivity_Machine): DayActivity_Setting[] {
    switch (machine) {
      case "inclineWalk":
        return ["incline", "speed"];
      case "walk":
      case "run":
        return ["speed"];
      default:
        return ["level"];
    }
  },

  /** A sensible first setting: the common 12 % / 5 km/h incline walk, an easy pace on the flat, a middle level on the rest. */
  defaults(machine: DayActivity_Machine): { minutes: number; incline?: number; speed?: number; level?: number } {
    switch (machine) {
      case "inclineWalk":
        return { minutes: 30, incline: 12, speed: 5 };
      case "walk":
        return { minutes: 30, speed: 5.5 };
      case "run":
        return { minutes: 20, speed: 9 };
      case "bike":
      case "elliptical":
        return { minutes: 20, level: 8 };
      case "rower":
        return { minutes: 15, level: 5 };
      case "stairs":
        return { minutes: 15, level: 6 };
    }
  },
};

export const DayActivity = {
  kinds: KINDS,

  make(a: Omit<DayActivity, "id" | "loggedAt"> & { id?: string; loggedAt?: Date }): DayActivity {
    const activity: DayActivity = {
      id: a.id ?? crypto.randomUUID().toUpperCase(),
      date: a.date,
      kind: a.kind,
      minutes: a.minutes,
      loggedAt: (a.loggedAt ?? new Date()).getTime() / 1000,
    };
    if (a.machine !== undefined) activity.machine = a.machine;
    if (a.incline !== undefined) activity.incline = a.incline;
    if (a.speed !== undefined) activity.speed = a.speed;
    if (a.level !== undefined) activity.level = a.level;
    if (a.zone !== undefined) activity.zone = a.zone;
    if (a.link !== undefined) activity.link = a.link;
    if (a.moves !== undefined) activity.moves = a.moves;
    if (a.planID !== undefined) activity.planID = a.planID;
    return activity;
  },

  title(activity: DayActivity): string {
    switch (activity.kind) {
      case "cardio":
        return activity.machine ? Machine.title(activity.machine) : "Cardio";
      case "stretch":
        return "Stretching";
      case "warmup":
        return "Warm-up";
    }
  },

  /** "30 min · 12 % · 5 km/h · Zone 2": only what was set. */
  summary(activity: DayActivity): string {
    const parts = [`${activity.minutes} min`];
    if (activity.kind === "cardio" && activity.machine) {
      for (const setting of Machine.settings(activity.machine)) {
        if (setting === "incline" && activity.incline !== undefined) parts.push(`${DayActivity.number(activity.incline)} %`);
        if (setting === "speed" && activity.speed !== undefined) parts.push(`${DayActivity.number(activity.speed)} km/h`);
        if (setting === "level" && activity.level !== undefined) parts.push(`level ${activity.level}`);
      }
    }
    if (activity.zone !== undefined) parts.push(`Zone ${activity.zone}`);
    if (activity.kind === "warmup" && activity.moves && activity.moves.length > 0) {
      parts.push(activity.moves.length === 1 ? "1 move" : `${activity.moves.length} moves`);
    }
    return parts.join(" · ");
  },

  /** "5", "5.5", "12": no trailing zero, a point for the decimal. */
  number(value: number): string {
    const rounded = Math.round(value * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  },

  /** The day's, oldest first, the order they were done in. */
  on(list: DayActivity[], dateKey: string): DayActivity[] {
    return list.filter((a) => a.date === dateKey).sort((a, b) => a.loggedAt - b.loggedAt);
  },

  /** The last time this machine (or kind) was used, to start from its settings. */
  lastMachine(list: DayActivity[], machine: DayActivity_Machine): DayActivity | undefined {
    return latest(list.filter((a) => a.machine === machine));
  },

  lastKind(list: DayActivity[], kind: DayActivity_Kind): DayActivity | undefined {
    return latest(list.filter((a) => a.kind === kind));
  },

  /** What storage gave back, kept only when it is an activity. */
  decode(raw: unknown): DayActivity | undefined {
    if (typeof raw !== "object" || raw === null) return undefined;
    const o = raw as Record<string, unknown>;
    const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
    if (typeof o.id !== "string" || typeof o.date !== "string") return undefined;
    if (!KINDS.includes(o.kind as DayActivity_Kind)) return undefined;
    const minutes = number(o.minutes);
    const loggedAt = number(o.loggedAt);
    if (minutes === undefined || loggedAt === undefined) return undefined;
    const activity: DayActivity = { id: o.id, date: o.date, kind: o.kind as DayActivity_Kind, minutes, loggedAt };
    if (MACHINES.includes(o.machine as DayActivity_Machine)) activity.machine = o.machine as DayActivity_Machine;
    const incline = number(o.incline);
    if (incline !== undefined) activity.incline = incline;
    const speed = number(o.speed);
    if (speed !== undefined) activity.speed = speed;
    const level = number(o.level);
    if (level !== undefined) activity.level = level;
    const zone = number(o.zone);
    if (zone !== undefined) activity.zone = zone;
    if (typeof o.link === "string") activity.link = o.link;
    if (Array.isArray(o.moves)) activity.moves = o.moves.filter((m): m is string => typeof m === "string");
    if (typeof o.planID === "string") activity.planID = o.planID;
    return activity;
  },
};

function latest(list: DayActivity[]): DayActivity | undefined {
  return list.reduce<DayActivity | undefined>((best, a) => (best === undefined || a.loggedAt > best.loggedAt ? a : best), undefined);
}

// MARK: - Heart-rate zones

/**
 * The five zones as shares of maximum heart rate, the maximum estimated from age with Tanaka's formula
 * (208 − 0.7 × age), which fits adults better than 220 − age.
 */
export const HeartZone = {
  zones: [1, 2, 3, 4, 5] as const,

  maxHeartRate(age: number): number {
    return Math.round(208 - 0.7 * age);
  },

  /** Zone 2 at 30: about 112–131 bpm. */
  range(zone: number, age: number): { low: number; high: number } {
    const max = HeartZone.maxHeartRate(age);
    const low = 0.4 + 0.1 * zone;
    return { low: Math.round(max * low), high: Math.round(max * (low + 0.1)) };
  },

  /** How the zone feels, in a line: what to go by without a watch. */
  feel(zone: number): string {
    switch (zone) {
      case 1:
        return "Very easy: a warm-up pace.";
      case 2:
        return "Easy: you can still talk in full sentences.";
      case 3:
        return "Steady: talking takes effort.";
      case 4:
        return "Hard: a few words at a time.";
      default:
        return "All out: no talking.";
    }
  },
};

// MARK: - A warm-up for the workout

export interface WarmupMove {
  id: string;
  name: string;
  /** "15 reps", "10 per side", "3 min easy". */
  detail: string;
  seconds: number;
  band: boolean;
}

export interface GeneralWarmup {
  moves: WarmupMove[];
}

type Region = "push" | "pull" | "legs" | "core";
const REGIONS: readonly Region[] = ["push", "pull", "legs", "core"];

const move = (id: string, name: string, detail: string, seconds: number, band = false): WarmupMove => ({ id, name, detail, seconds, band });

const PULSE = move("easy-cardio", "Easy cardio", "3 min · bike or rower", 180);

const LIBRARY: Record<Region, WarmupMove[]> = {
  push: [
    move("band-pull-apart", "Band pull-aparts", "15 reps", 40, true),
    move("band-external-rotation", "Band external rotations", "12 per side", 50, true),
    move("scap-push-up", "Scap push-ups", "10 reps", 30),
    move("arm-circles", "Arm circles", "10 each way", 30),
  ],
  pull: [
    move("band-face-pull", "Band face pulls", "15 reps", 40, true),
    move("cat-cow", "Cat-cow", "8 slow reps", 40),
    move("dead-hang", "Dead hang", "20 seconds", 30),
    move("arm-circles", "Arm circles", "10 each way", 30),
  ],
  legs: [
    move("leg-swings", "Leg swings", "10 per side", 45),
    move("glute-bridge", "Glute bridges", "12 reps", 40),
    move("bodyweight-squat", "Bodyweight squats", "12 reps", 40),
    move("band-lateral-walk", "Band lateral walks", "10 steps each way", 45, true),
  ],
  core: [
    move("worlds-greatest-stretch", "World's greatest stretch", "4 per side", 60),
    move("dead-bug", "Dead bugs", "8 per side", 40),
  ],
};

function region(muscle: Muscle): Region {
  switch (muscle) {
    case "chestUpper":
    case "chestMid":
    case "frontDelt":
    case "sideDelt":
    case "triceps":
      return "push";
    case "lat":
    case "upperBack":
    case "rearDelt":
    case "trap":
    case "biceps":
    case "forearm":
      return "pull";
    case "abs":
    case "obliques":
      return "core";
    default:
      return "legs";
  }
}

/**
 * Five minutes or so before the first lift, chosen from what the workout trains: a few minutes of easy cardio to get
 * warm, then four dynamic or band moves for the joints the day loads. Static holds are left for after training, and
 * each lift still has its own ramp-up sets.
 */
export const GeneralWarmup = {
  /** The warm-up for these exercises. Exercises Setline knows nothing about (your own) are left out; with none it knows, a full-body one. */
  make(exerciseIDs: string[]): GeneralWarmup {
    const load: Record<Region, number> = { push: 0, pull: 0, legs: 0, core: 0 };
    for (const id of exerciseIDs) {
      for (const part of ExerciseMetadata.attributes[id]?.primaryMuscles ?? []) load[region(part.muscle)] += part.weight;
    }
    const total = REGIONS.reduce((sum, r) => sum + load[r], 0);
    // The regions that carry at least a quarter of the work, heaviest first.
    let regions = REGIONS.filter((r) => total > 0 && load[r] / total >= 0.25).sort((a, b) => load[b] - load[a]);
    if (regions.length === 0) regions = ["legs", "push", "pull"];

    // Taken in turn from each region's list, four in all, none twice.
    const picked: WarmupMove[] = [];
    for (let round = 0; picked.length < 4 && round < 4; round += 1) {
      for (const r of regions) {
        if (picked.length >= 4) break;
        const candidate = LIBRARY[r][round];
        if (candidate && !picked.some((m) => m.id === candidate.id)) picked.push(candidate);
      }
    }
    return { moves: [PULSE, ...picked] };
  },

  seconds(warmup: GeneralWarmup): number {
    return warmup.moves.reduce((sum, m) => sum + m.seconds, 0);
  },

  minutes(warmup: GeneralWarmup): number {
    return Math.round(GeneralWarmup.seconds(warmup) / 60);
  },
};

// MARK: - The timer

/**
 * Where a timed routine is after so many seconds: which step, and how long is left in it. Read from the clock, never
 * from ticks, so a tab that slept still lands on the right step.
 */
export const RoutineClock = {
  /** Undefined once every step is done. */
  position(durations: number[], elapsed: number): { index: number; remaining: number } | undefined {
    let start = 0;
    for (let index = 0; index < durations.length; index += 1) {
      const end = start + durations[index];
      if (elapsed < end) return { index, remaining: end - elapsed };
      start = end;
    }
    return undefined;
  },

  /** The seconds at which a step starts, to jump to it. */
  start(index: number, durations: number[]): number {
    return durations.slice(0, Math.max(0, index)).reduce((sum, s) => sum + s, 0);
  },

  /** "4:05", "0:30", "12:00". */
  label(seconds: number): string {
    const whole = Math.max(0, Math.ceil(seconds));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  },
};
