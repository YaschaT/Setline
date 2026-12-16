import type { NutritionTargets } from "../Domain/Model";
import { NumberDisplay } from "../Engine/NumberDisplay";
import { GoalCheck, WeightGoal } from "../Progress/WeightGoal";
import { timeIntervalSince } from "../Support/calendar";
import { ClosedRange } from "../Support/range";
import { rounded } from "../Support/swift";
import { NutritionHistory, NutritionHistory_Day } from "./NutritionHistory";
import { MonthReport, type MacroAverages } from "./NutritionReport";

/**
 * The month's weigh-ins: where the scale started and ended, and the pace
 * between, read the way the goal check reads it — a least-squares line, so
 * one heavy morning doesn't move it.
 */
export interface MonthWeight {
  /** Weigh-ins in the month. */
  weighIns: number;
  /** The month's first and last weigh-in, kilos. */
  first: number;
  last: number;
  /** Days from the first weigh-in to the last. */
  days: number;
  /** The line's pace, kilos a week; nil with too few weigh-ins to read one. */
  weeklyKg: number | undefined;
  /** How sure that pace is: its standard error, kilos a week. */
  weeklyError: number | undefined;
}

export const MonthWeight = {
  /** Nil without a weigh-in. */
  make(weighIns: { date: Date; kg: number }[]): MonthWeight | undefined {
    const sorted = weighIns.filter((w) => w.kg > 0).sort((a, b) => a.date.getTime() - b.date.getTime());
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    if (first === undefined || last === undefined) return undefined;
    const pace = MonthWeight.trend(sorted);
    return {
      weighIns: sorted.length,
      first: first.kg,
      last: last.kg,
      days: rounded(timeIntervalSince(last.date, first.date) / 86_400),
      weeklyKg: pace?.weekly,
      weeklyError: pace?.error,
    };
  },

  /**
   * The least-squares pace and its standard error, kilos a week. The scatter
   * around the line is pooled with the typical day-to-day swing, as the goal
   * check does, so a few lucky weigh-ins don't look certain. Nil with fewer
   * than four weigh-ins, or under two weeks apart.
   */
  trend(points: { date: Date; kg: number }[]): { weekly: number; error: number } | undefined {
    const start = points[0]?.date;
    const end = points[points.length - 1]?.date;
    if (points.length < GoalCheck.minimumWeighIns || start === undefined || end === undefined) return undefined;
    if (rounded(timeIntervalSince(end, start) / 86_400) < GoalCheck.minimumDays) return undefined;
    const xs = points.map((p) => timeIntervalSince(p.date, start) / 86_400);
    const ys = points.map((p) => p.kg);
    const n = points.length;
    const mx = xs.reduce((s, v) => s + v, 0) / n;
    const my = ys.reduce((s, v) => s + v, 0) / n;
    const sxx = xs.map((x) => (x - mx) * (x - mx)).reduce((s, v) => s + v, 0);
    if (!(sxx > 0)) return undefined;
    const sxy = xs.map((x, i) => (x - mx) * ((ys[i] ?? 0) - my)).reduce((s, v) => s + v, 0);
    const slope = sxy / sxx;
    const residuals = xs.map((x, i) => (ys[i] ?? 0) - (my + slope * (x - mx)));
    const swing = GoalCheck.typicalSwing * (points[points.length - 1]?.kg ?? 0);
    const variance = (residuals.map((r) => r * r).reduce((s, v) => s + v, 0) + GoalCheck.swingWeight * swing * swing) /
      (n - 2 + GoalCheck.swingWeight);
    return { weekly: slope * 7, error: Math.sqrt(variance / sxx) * 7 };
  },
};

/** "unclear": outside the range by less than the weigh-ins' own uncertainty. */
export type MonthPace_Fit = "onTrack" | "tooSlow" | "tooFast" | "wrongWay" | "unclear";

/** The month's weight pace against the goal, and what to do about it. */
export interface MonthPace {
  goal: WeightGoal;
  /** Kilos a week; negative is a loss. */
  weeklyKg: number;
  /** The goal's range in kilos a week at this weight. */
  targetKg: ClosedRange;
  fit: MonthPace_Fit;
  /**
   * About how many kcal a day more (positive) or less (negative) would bring
   * the pace to the middle of the range; nil when on track or unclear. Never
   * more than `maximumStep` at once.
   */
  dailyKcalAdjustment: number | undefined;
}

export const MonthPace = {
  /** Dietitians change a target in steps; a bigger gap is closed over more than one month. */
  maximumStep: 500,

  isOffTrack(self: MonthPace): boolean {
    return self.fit === "tooSlow" || self.fit === "tooFast" || self.fit === "wrongWay";
  },

  /** Off track only when the gap to the range is bigger than the pace's own uncertainty, as the goal check rules. */
  judge(goal: WeightGoal, a: { weeklyKg: number; error: number; kg: number }): MonthPace {
    const weekly = a.weeklyKg;
    const range = WeightGoal.weeklyRange(goal);
    const target: ClosedRange = { lowerBound: range.lowerBound * a.kg, upperBound: range.upperBound * a.kg };
    const gap = weekly < target.lowerBound ? target.lowerBound - weekly
      : weekly > target.upperBound ? weekly - target.upperBound : 0;
    let fit: MonthPace_Fit;
    if (ClosedRange.contains(target, weekly)) {
      fit = "onTrack";
    } else if (gap < GoalCheck.confidence * a.error) {
      fit = "unclear";
    } else {
      const wantsGain = target.lowerBound > 0;
      const wantsLoss = target.upperBound < 0;
      if ((wantsGain && weekly < 0) || (wantsLoss && weekly > 0)) {
        fit = "wrongWay";
      } else if (wantsGain || wantsLoss) {
        fit = Math.abs(weekly) < Math.min(Math.abs(target.lowerBound), Math.abs(target.upperBound)) ? "tooSlow" : "tooFast";
      } else {
        fit = "wrongWay";
      }
    }
    let adjustment: number | undefined;
    if (fit !== "onTrack" && fit !== "unclear") {
      const middle = (target.lowerBound + target.upperBound) / 2;
      const step = rounded(((middle - weekly) * GoalCheck.kcalPerKg) / 7 / 50) * 50;
      adjustment = Math.max(-MonthPace.maximumStep, Math.min(MonthPace.maximumStep, step));
    }
    return { goal, weeklyKg: weekly, targetKg: target, fit, dailyKcalAdjustment: adjustment };
  },

  /** "gaining 0.35 kg a week", "holding steady" */
  paceText(weekly: number, a: { display?: NumberDisplay } = {}): string {
    const display = a.display ?? NumberDisplay.english;
    const kg = MonthPace.step(weekly);
    if (kg === 0) return "holding steady";
    return `${weekly > 0 ? "gaining" : "losing"} ${NumberDisplay.number(display, kg)} kg a week`;
  },

  /** "a gain of 0.1–0.2 kg a week", "staying within 0.1 kg a week" */
  targetText(self: MonthPace, a: { display?: NumberDisplay } = {}): string {
    const display = a.display ?? NumberDisplay.english;
    const low = MonthPace.step(Math.min(Math.abs(self.targetKg.lowerBound), Math.abs(self.targetKg.upperBound)));
    const high = MonthPace.step(Math.max(Math.abs(self.targetKg.lowerBound), Math.abs(self.targetKg.upperBound)));
    const span = low === high ? NumberDisplay.number(display, high) : `${NumberDisplay.number(display, low)}–${NumberDisplay.number(display, high)}`;
    if (self.targetKg.upperBound < 0) return `a loss of ${span} kg a week`;
    if (self.targetKg.lowerBound > 0) return `a gain of ${span} kg a week`;
    return `staying within ${NumberDisplay.number(display, high)} kg a week`;
  },

  /** "a lean bulk asks for a gain of 0.1–0.2 kg a week" */
  rangeText(self: MonthPace, a: { display?: NumberDisplay } = {}): string {
    const target = MonthPace.targetText(self, a);
    if (self.targetKg.upperBound < 0 || self.targetKg.lowerBound > 0) return `${MonthPace.phrase(self.goal)} asks for ${target}`;
    return `${MonthPace.phrase(self.goal)} asks to stay within ${target.replace("staying within ", "")}`;
  },

  /** "On track", "Too fast" */
  fitLabel(self: MonthPace): string {
    switch (self.fit) {
      case "onTrack": return "On track";
      case "tooSlow": return "Too slow";
      case "tooFast": return "Too fast";
      case "wrongWay": return self.goal === "maintain" || self.goal === "recomp" ? "Drifting" : "Wrong way";
      case "unclear": return "Not clear yet";
    }
  },

  /** "a cut", "maintaining" */
  phrase(goal: WeightGoal): string {
    switch (goal) {
      case "cut": return "a cut";
      case "maintain": return "maintaining";
      case "recomp": return "a recomp";
      case "leanBulk": return "a lean bulk";
      case "bulk": return "a bulk";
    }
  },

  /** Kilos a week to the nearest 0.05: a scale's pace means no more. */
  step(kg: number): number {
    return rounded(Math.abs(kg) * 20) / 20;
  },
};

/** Saturdays and Sundays against the weekdays, kcal a day, over the complete days of each. */
export interface WeekendGap {
  weekend: number;
  weekday: number;
}

export const WeekendGap = {
  /** A gap smaller than this is the normal swing between days: not shown. */
  noticeable: 100.0,

  gap(self: WeekendGap): number {
    return self.weekend - self.weekday;
  },

  isNoticeable(self: WeekendGap): boolean {
    return Math.abs(WeekendGap.gap(self)) >= WeekendGap.noticeable;
  },

  /** Two complete weekend days and four weekdays at least. */
  make(days: NutritionHistory_Day[]): WeekendGap | undefined {
    const complete = days.filter(NutritionHistory_Day.isComplete);
    // Saturday and Sunday, wherever the phone is set.
    const isWeekend = (day: NutritionHistory_Day) => day.date.getDay() === 0 || day.date.getDay() === 6;
    const weekend = complete.filter(isWeekend);
    const weekday = complete.filter((d) => !isWeekend(d));
    if (weekend.length < 2 || weekday.length < 4) return undefined;
    return {
      weekend: weekend.reduce((s, d) => s + d.summary.calories, 0) / weekend.length,
      weekday: weekday.reduce((s, d) => s + d.summary.calories, 0) / weekday.length,
    };
  },
};

export type MonthAdvice_Topic =
  | "logging" | "adherence" | "target" | "keepTarget" | "protein" | "fat" | "weekends" | "weighIns" | "goal" | "keepGoing";

/**
 * One piece of advice for the month ahead, in the way a sports dietitian
 * would put it: what to change, by how much, and why. General guidance from
 * the sports-nutrition literature (see `EnergyCheck.sources`), not a
 * diagnosis.
 */
export interface MonthAdvice {
  topic: MonthAdvice_Topic;
  /** "Lower your target to about 2,000 kcal" */
  title: string;
  /** Why, in the month's own numbers. */
  text: string;
}

export const MonthAdvice = {
  /** At most this many, the most important first. */
  maximum: 4,
  /** Weekends this many kcal a day above the weekdays are worth a word. */
  weekendGap: 300.0,
  /** Fat under this share of the calories is too little; over the other, it crowds out the carbs training runs on. */
  fatShare: { lowerBound: 0.2, upperBound: 0.4 } as ClosedRange,
  /** Protein for lifting without a goal: the Morton et al. range. */
  proteinPerKg: { lowerBound: 1.6, upperBound: 2.2 } as ClosedRange,

  id(self: MonthAdvice): string {
    return self.topic;
  },

  /** Advice to keep things as they are rather than change something. */
  isPositive(self: MonthAdvice): boolean {
    return self.topic === "keepTarget" || self.topic === "keepGoing";
  },

  /**
   * What the month asks for, most important first: logging, then eating to
   * the target, then the target itself against the scale, protein, fat,
   * weekends, weigh-ins and the goal.
   */
  make(a: {
    targets: NutritionTargets | undefined;
    averages: MacroAverages | undefined;
    counted: number;
    complete: number;
    weight: MonthWeight | undefined;
    pace: MonthPace | undefined;
    goal: WeightGoal | undefined;
    bodyKg: number | undefined;
    weekend: WeekendGap | undefined;
    display?: NumberDisplay;
  }): MonthAdvice[] {
    const display = a.display ?? NumberDisplay.english;
    const out: MonthAdvice[] = [];
    const averages = a.averages;
    const enough = averages !== undefined && a.complete >= MonthReport.minimumDays;
    const pace = a.pace;

    if (a.counted >= MonthReport.minimumDays && a.complete < a.counted * MonthReport.loggingShare) {
      out.push({
        topic: "logging",
        title: "Log every day in full",
        text: `${a.complete} of ${a.counted} days were logged in full. Write the off days down too, even roughly: the averages can only use the days that are there.`,
      });
    }

    const target = a.targets?.calories;
    if (enough && averages !== undefined && target !== undefined && target > 0) {
      const kcal = NumberDisplay.kcal(display, rounded(averages.calories));
      const gap = NumberDisplay.whole(display, rounded(Math.abs(averages.calories - target)));
      const side = averages.calories > target ? "over" : "under";
      const fit = NutritionHistory.fit({ calories: averages.calories, target, judgesCompleteness: false });
      if ((fit.kind === "over" || fit.kind === "short") && fit.meaningful) {
        if (pace !== undefined && pace.fit === "onTrack") {
          const suggested = MonthAdvice.round50(averages.calories);
          out.push({
            topic: "target",
            title: `Make your target ${NumberDisplay.kcal(display, suggested)}`,
            text: `You averaged ${kcal} a day, ${gap} ${side} your ${NumberDisplay.kcal(display, target)} target, and were ${MonthPace.paceText(pace.weeklyKg, { display })} — right for ${MonthPace.phrase(pace.goal)}. A target you actually eat to is easier to keep.`,
          });
        } else {
          out.push({
            topic: "adherence",
            title: "Get closer to your target first",
            text: `You averaged ${kcal} a day, ${gap} ${side} your ${NumberDisplay.kcal(display, target)} target. Bring the average within about 100 kcal before changing the target, so the scale can show whether the target itself is right.`,
          });
        }
      } else if (pace !== undefined) {
        const paceText = MonthPace.paceText(pace.weeklyKg, { display });
        const step = pace.dailyKcalAdjustment;
        if (pace.fit === "onTrack") {
          out.push({
            topic: "keepTarget",
            title: "Keep your target",
            text: `You ate close to your target and were ${paceText}: ${MonthPace.rangeText(pace, { display })}, so this is the right amount of food.`,
          });
        } else if (MonthPace.isOffTrack(pace) && step !== undefined && step !== 0) {
          const suggested = MonthAdvice.round50(averages.calories + step);
          out.push({
            topic: "target",
            title: `${step < 0 ? "Lower" : "Raise"} your target to about ${NumberDisplay.kcal(display, suggested)}`,
            text: `You ate close to your target and were ${paceText}; ${MonthPace.rangeText(pace, { display })}. About ${NumberDisplay.whole(display, Math.abs(step))} kcal a day ${step < 0 ? "less" : "more"} should bring it there. Give it two to three weeks of weigh-ins before the next change.`,
          });
        }
      }
    }

    const bodyKg = a.bodyKg;
    if (enough && averages !== undefined && bodyKg !== undefined && bodyKg > 0) {
      const perKg = averages.protein / bodyKg;
      const range = a.goal !== undefined ? WeightGoal.proteinPerKg(a.goal) : MonthAdvice.proteinPerKg;
      if (perKg < range.lowerBound * 0.95) {
        const low = MonthAdvice.round5(range.lowerBound * bodyKg);
        const high = MonthAdvice.round5(range.upperBound * bodyKg);
        const why = a.goal === "cut"
          ? `On a cut, ${MonthAdvice.perKgText(range, display)} g per kilo holds on to muscle`
          : `For lifting, ${MonthAdvice.perKgText(range, display)} g per kilo builds and keeps muscle`;
        out.push({
          topic: "protein",
          title: "Eat more protein",
          text: `You averaged ${NumberDisplay.whole(display, rounded(averages.protein))} g a day, ${NumberDisplay.number(display, rounded(perKg * 10) / 10)} g per kilo. ${why}: about ${NumberDisplay.whole(display, low)}–${NumberDisplay.whole(display, high)} g a day for you. A protein source at every meal — eggs, quark or skyr, chicken, fish, tofu or legumes — closes most of the gap.`,
        });
      }
    }

    if (enough && averages !== undefined && averages.calories > 0) {
      const share = (averages.fat * 9) / averages.calories;
      const percent = NumberDisplay.whole(display, rounded(share * 100));
      if (share < MonthAdvice.fatShare.lowerBound) {
        const low = MonthAdvice.round5((0.2 * averages.calories) / 9);
        const high = MonthAdvice.round5((0.25 * averages.calories) / 9);
        out.push({
          topic: "fat",
          title: "Keep a little more fat in",
          text: `Fat was ${percent} % of your calories. At least 20–25 % — about ${NumberDisplay.whole(display, low)}–${NumberDisplay.whole(display, high)} g a day at your intake — keeps hormones and the vitamins that need fat on track. Olive oil, nuts, eggs and oily fish are easy ways in.`,
        });
      } else if (share > MonthAdvice.fatShare.upperBound) {
        const low = MonthAdvice.round5((0.25 * averages.calories) / 9);
        const high = MonthAdvice.round5((0.35 * averages.calories) / 9);
        out.push({
          topic: "fat",
          title: "Swap some fat for carbs",
          text: `Fat was ${percent} % of your calories, which leaves less room for the carbs that fuel training. Around 25–35 % is usual: about ${NumberDisplay.whole(display, low)}–${NumberDisplay.whole(display, high)} g a day at your intake.`,
        });
      }
    }

    const weekend = a.weekend;
    if (enough && weekend !== undefined && WeekendGap.gap(weekend) >= MonthAdvice.weekendGap) {
      out.push({
        topic: "weekends",
        title: "Plan the weekends",
        text: `Saturdays and Sundays came to ${NumberDisplay.whole(display, rounded(WeekendGap.gap(weekend)))} kcal a day more than weekdays (${NumberDisplay.kcal(display, rounded(weekend.weekend))} against ${NumberDisplay.kcal(display, rounded(weekend.weekday))}). Deciding the weekend's meals ahead keeps the week's average where you want it.`,
      });
    }

    if (a.weight?.weeklyKg === undefined) {
      const count = a.weight?.weighIns ?? 0;
      out.push({
        topic: "weighIns",
        title: count === 0 ? "Weigh in through the month" : "Weigh in more often",
        text: `${count === 0 ? "No weigh-ins" : count === 1 ? "One weigh-in" : `${count} weigh-ins`} this month. Weigh 3–4 mornings a week — after the toilet, before eating or drinking — so the next summary can read your trend and check the target against it.`,
      });
    }

    if (a.goal === undefined) {
      out.push({
        topic: "goal",
        title: "Choose your goal",
        text: "Pick cut, maintain or bulk on Progress, so the summary can check your weight against what you're after.",
      });
    }

    if (out.length === 0 && enough) {
      out.push({
        topic: "keepGoing",
        title: "Keep going",
        text: "Calories, protein, carbs and fat all fit your targets this month. Keep the same targets next month.",
      });
    }
    return out.slice(0, MonthAdvice.maximum);
  },

  round50(value: number): number {
    return rounded(value / 50) * 50;
  },

  round5(value: number): number {
    return rounded(value / 5) * 5;
  },

  /** "1.6–2.2" */
  perKgText(range: ClosedRange, display: NumberDisplay): string {
    return `${NumberDisplay.number(display, range.lowerBound)}–${NumberDisplay.number(display, range.upperBound)}`;
  },
};
