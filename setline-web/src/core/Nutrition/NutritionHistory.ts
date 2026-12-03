import type { NutritionTargets } from "../Domain/Model";
import { addDays, startOfDay } from "../Support/calendar";
import { rounded } from "../Support/swift";
import { NutritionDay, type NutritionEntry } from "./NutritionDay";

export type NutritionHistory_Flag = "lowProtein" | "lowCarbs" | "overCalories" | "underCalories";

export const NutritionHistory_Flag = {
  lowProtein: "lowProtein" as NutritionHistory_Flag,
  lowCarbs: "lowCarbs" as NutritionHistory_Flag,
  overCalories: "overCalories" as NutritionHistory_Flag,
  underCalories: "underCalories" as NutritionHistory_Flag,
  allCases: ["lowProtein", "lowCarbs", "overCalories", "underCalories"] as NutritionHistory_Flag[],

  label(self: NutritionHistory_Flag): string {
    switch (self) {
      case "lowProtein": return "Low protein";
      case "lowCarbs": return "Low carbs";
      case "overCalories": return "Over kcal";
      case "underCalories": return "Under kcal";
    }
  },
};

export interface NutritionHistory_Day {
  date: Date;
  summary: NutritionDay;
  flags: NutritionHistory_Flag[];
}

export const NutritionHistory_Day = {
  id(self: NutritionHistory_Day): string {
    return self.summary.dateKey;
  },
  isLogged(self: NutritionHistory_Day): boolean {
    return self.summary.entries.length !== 0;
  },
  /** Calories within 100 kcal of the target and protein at 90 % or more. */
  onTarget(self: NutritionHistory_Day): boolean {
    return NutritionHistory_Day.isLogged(self) && NutritionDay.hasTarget(self.summary) && self.flags.length === 0;
  },
  /** Where the day's kcal landed against its goal. */
  kcalFit(self: NutritionHistory_Day): NutritionHistory_KcalFit {
    return NutritionHistory.fit({
      calories: self.summary.calories, target: self.summary.targets?.calories, isLogged: NutritionHistory_Day.isLogged(self),
    });
  },
  /**
   * Logged, and not so far under the goal that most of it was probably
   * never written down. Only these count in an average.
   */
  isComplete(self: NutritionHistory_Day): boolean {
    return NutritionHistory_Day.isLogged(self) && NutritionHistory_Day.kcalFit(self).kind !== "partial";
  },
  isPartial(self: NutritionHistory_Day): boolean {
    return NutritionHistory_Day.kcalFit(self).kind === "partial";
  },
};

/**
 * How a day's kcal landed against its goal.
 * - empty: nothing logged.
 * - partial: something logged, but under half the goal — most likely not all
 *   of it was logged, so the day is left out of averages.
 * - noGoal: logged, with no kcal goal to measure against.
 * - onGoal: within `calorieBand` of the goal, either way.
 * - over / short: past the band; `meaningful` once the gap is also more than a
 *   tenth of the goal — worth acting on.
 */
export type NutritionHistory_KcalFit =
  | { kind: "empty" }
  | { kind: "partial" }
  | { kind: "noGoal" }
  | { kind: "onGoal" }
  | { kind: "over"; meaningful: boolean }
  | { kind: "short"; meaningful: boolean };

export const NutritionHistory_KcalFit = {
  /** Over or under by enough to act on. */
  isMeaningful(self: NutritionHistory_KcalFit): boolean {
    return (self.kind === "over" || self.kind === "short") && self.meaningful;
  },
};

/**
 * The days before today, as eaten: each day's totals against the targets,
 * what fell short, and how the stretch adds up — so a weight goal can be
 * read against what was actually logged, not only the scale.
 *
 * Today is left out: it is still being eaten.
 */
export interface NutritionHistory {
  /** Newest first. */
  days: NutritionHistory_Day[];
  calorieTarget?: number;
}

export const NutritionHistory = {
  /** How far a day may land from its kcal goal, either way, and still be on it: 100 kcal, a snack's worth. */
  calorieBand: 100,

  /** A logged day under this share of its kcal goal is taken as partly logged. */
  completeShare: 0.5,
  /** Past this share of the goal, and past the band, a gap is worth acting on. */
  meaningfulShare: 0.1,

  logged(self: NutritionHistory): NutritionHistory_Day[] {
    return self.days.filter(NutritionHistory_Day.isLogged);
  },

  /** The logged days that count: not partly logged. */
  complete(self: NutritionHistory): NutritionHistory_Day[] {
    return self.days.filter(NutritionHistory_Day.isComplete);
  },

  /** The days with something logged, but under half the kcal goal. */
  partial(self: NutritionHistory): NutritionHistory_Day[] {
    return self.days.filter(NutritionHistory_Day.isPartial);
  },

  /**
   * The average of the complete days; nil when there are none. A day with
   * only breakfast written down would drag it down and make the advice built
   * on it wrong, so partly logged days are left out.
   */
  averageCalories(self: NutritionHistory): number | undefined {
    const complete = NutritionHistory.complete(self);
    if (complete.length === 0) return undefined;
    return complete.reduce((total, day) => total + day.summary.calories, 0) / complete.length;
  },

  averageProtein(self: NutritionHistory): number | undefined {
    const complete = NutritionHistory.complete(self);
    if (complete.length === 0) return undefined;
    return complete.reduce((total, day) => total + day.summary.protein, 0) / complete.length;
  },

  /** The average against the kcal goal, judged like a day; nil without complete days. */
  averageFit(self: NutritionHistory): NutritionHistory_KcalFit | undefined {
    const average = NutritionHistory.averageCalories(self);
    if (average === undefined) return undefined;
    return NutritionHistory.fit({ calories: average, target: self.calorieTarget, judgesCompleteness: false });
  },

  daysOnCalories(self: NutritionHistory): number {
    return NutritionHistory.complete(self).filter((d) => !d.flags.includes("overCalories") && !d.flags.includes("underCalories")).length;
  },

  daysProteinHit(self: NutritionHistory): number {
    return NutritionHistory.complete(self).filter((d) => !d.flags.includes("lowProtein")).length;
  },

  /** `count` days of this stretch, starting `skipping` days back from its newest: a week of it, say, judged the same way. */
  window(self: NutritionHistory, a: { skipping: number; count: number }): NutritionHistory {
    return { days: self.days.slice(a.skipping, a.skipping + a.count), calorieTarget: self.calorieTarget };
  },

  /**
   * Where `calories` land against a kcal goal of `target`. Normal day-to-day
   * swings stay plain: only a gap past both the band and a tenth of the goal
   * is meaningful.
   */
  fit(a: { calories: number; target: number | undefined; isLogged?: boolean; judgesCompleteness?: boolean }): NutritionHistory_KcalFit {
    if (!(a.isLogged ?? true)) return { kind: "empty" };
    const target = a.target;
    if (target === undefined || !(target > 0)) return { kind: "noGoal" };
    if ((a.judgesCompleteness ?? true) && a.calories < target * NutritionHistory.completeShare) return { kind: "partial" };
    const gap = a.calories - target;
    const meaningful = Math.abs(gap) > Math.max(NutritionHistory.calorieBand, target * NutritionHistory.meaningfulShare);
    if (gap > NutritionHistory.calorieBand) return { kind: "over", meaningful };
    if (gap < -NutritionHistory.calorieBand) return { kind: "short", meaningful };
    return { kind: "onGoal" };
  },

  /** Kcal a day the logged average sits from the target, rounded to 10. */
  averageGap(self: NutritionHistory): number | undefined {
    const target = self.calorieTarget;
    const average = NutritionHistory.averageCalories(self);
    if (target === undefined || !(target > 0) || average === undefined) return undefined;
    return Math.trunc(rounded((average - target) / 10)) * 10;
  },

  make(a: { entries: NutritionEntry[]; targets: NutritionTargets | undefined; days?: number; before?: Date }): NutritionHistory {
    const count = a.days ?? 14;
    const today = a.before ?? new Date();
    const start = startOfDay(today);
    const days: NutritionHistory_Day[] = [];
    for (let back = 1; back <= Math.max(1, count); back++) {
      const date = addDays(start, -back);
      const summary = NutritionDay.makeEntries({ entries: a.entries, on: date, targets: a.targets });
      days.push({ date, summary, flags: NutritionHistory.flags(summary) });
    }
    const calories = a.targets?.calories;
    return { days, calorieTarget: calories !== undefined && calories > 0 ? calories : undefined };
  },

  flags(day: NutritionDay): NutritionHistory_Flag[] {
    const targets = day.targets;
    if (day.entries.length === 0 || targets === undefined) return [];
    const flags: NutritionHistory_Flag[] = [];
    if (targets.calories > 0) {
      const gap = day.calories - targets.calories;
      if (gap > NutritionHistory.calorieBand) flags.push("overCalories");
      if (gap < -NutritionHistory.calorieBand) flags.push("underCalories");
    }
    if (targets.protein > 0 && day.protein < 0.9 * targets.protein) flags.push("lowProtein");
    if (targets.carbs > 0 && day.carbs < 0.7 * targets.carbs) flags.push("lowCarbs");
    return flags;
  },
};
