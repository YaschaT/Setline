import type { NutritionTargets } from "../Domain/Model";
import { NumberDisplay } from "../Engine/NumberDisplay";
import { GoalCheck, WeightGoal } from "../Progress/WeightGoal";
import { addDays, addMonths, addingTimeInterval, daysBetween, formatEnUS, isSameDay, startOfDay } from "../Support/calendar";
import { distantPast } from "../Support/progress";
import { rounded } from "../Support/swift";
import { MonthAdvice, MonthPace, MonthWeight, WeekendGap } from "./NutritionAdvice";
import { Macro, type NutritionEntry } from "./NutritionDay";
import { NutritionHistory, NutritionHistory_Day, type NutritionHistory_KcalFit } from "./NutritionHistory";

/**
 * Kcal, protein, carbs and fat a day, averaged over the complete days of a
 * stretch: what a week or a month came to, the way a dietitian reads it.
 *
 * Partly logged days — under half the kcal goal — are left out, as they are
 * everywhere else: a day with only breakfast written down would make the
 * month look leaner than it was.
 */
export interface MacroAverages {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** The complete days these were worked out from. */
  days: number;
}

export const MacroAverages = {
  /** The complete days among `days`, averaged; nil when there are none. */
  make(days: NutritionHistory_Day[]): MacroAverages | undefined {
    const complete = days.filter(NutritionHistory_Day.isComplete);
    if (complete.length === 0) return undefined;
    const count = complete.length;
    return {
      calories: complete.reduce((total, day) => total + day.summary.calories, 0) / count,
      protein: complete.reduce((total, day) => total + day.summary.protein, 0) / count,
      carbs: complete.reduce((total, day) => total + day.summary.carbs, 0) / count,
      fat: complete.reduce((total, day) => total + day.summary.fat, 0) / count,
      days: complete.length,
    };
  },

  value(self: MacroAverages, a: { of: Macro }): number {
    switch (a.of) {
      case "protein": return self.protein;
      case "carbs": return self.carbs;
      case "fat": return self.fat;
    }
  },

  /** A macro's target in grams; 0 where there is none. */
  target(macro: Macro, a: { in: NutritionTargets | undefined }): number {
    const targets = a.in;
    if (targets === undefined) return 0;
    switch (macro) {
      case "protein": return targets.protein;
      case "carbs": return targets.carbs;
      case "fat": return targets.fat;
    }
  },
};

/**
 * How a macro's daily average sits against its target. Within a tenth either
 * way is on target, as a normal swing; past a fifth is worth a look. More
 * protein than the target is never a problem.
 */
export type MacroFit =
  | { kind: "onTarget" }
  | { kind: "over"; meaningful: boolean }
  | { kind: "under"; meaningful: boolean };

export const MacroFit = {
  /** Within this share of the target, either way, an average is on it. */
  band: 0.1,
  /** Past this share of the target an average is worth acting on. */
  meaningfulShare: 0.2,

  isMeaningful(self: MacroFit): boolean {
    return self.kind !== "onTarget" && self.meaningful;
  },

  /** Nil without a target to measure against. */
  judge(macro: Macro, a: { average: number; target: number }): MacroFit | undefined {
    const { average, target } = a;
    if (!(target > 0)) return undefined;
    if (average > target * (1 + MacroFit.band)) {
      return macro === "protein" ? { kind: "onTarget" } : { kind: "over", meaningful: average > target * (1 + MacroFit.meaningfulShare) };
    }
    if (average < target * (1 - MacroFit.band)) {
      return { kind: "under", meaningful: average < target * (1 - MacroFit.meaningfulShare) };
    }
    return { kind: "onTarget" };
  },
};

export interface MacroWeek_Row {
  macro: Macro;
  /** Grams a day, over the week's complete days. */
  average: number;
  /** Grams; 0 without a target. */
  target: number;
  /** Nil without a target. */
  fit: MacroFit | undefined;
  /** Grams a day against the week before; nil with nothing to compare. */
  change: number | undefined;
}

export const MacroWeek_Row = {
  id(self: MacroWeek_Row): string {
    return self.macro;
  },
};

/**
 * A week of protein, carbs and fat: each as grams a day against its target,
 * and how it moved on the week before. The week card draws it under its
 * chart, in the hero's three columns.
 */
export interface MacroWeek {
  averages: MacroAverages;
  rows: MacroWeek_Row[];
  /** Kcal a day against the week before; nil with nothing to compare. */
  calorieChange: number | undefined;
}

export const MacroWeek = {
  /**
   * Nil when the week has no complete day: there is nothing to average.
   * `before` is the stretch it is compared with; without a complete day
   * there, nothing is compared.
   */
  make(a: { week: NutritionHistory; before: NutritionHistory | undefined; targets: NutritionTargets | undefined }): MacroWeek | undefined {
    const averages = MacroAverages.make(a.week.days);
    if (averages === undefined) return undefined;
    const previous = a.before !== undefined ? MacroAverages.make(a.before.days) : undefined;
    const rows = Macro.allCases.map((macro): MacroWeek_Row => {
      const average = MacroAverages.value(averages, { of: macro });
      const target = MacroAverages.target(macro, { in: a.targets });
      return {
        macro,
        average,
        target,
        fit: MacroFit.judge(macro, { average, target }),
        change: previous !== undefined ? average - MacroAverages.value(previous, { of: macro }) : undefined,
      };
    });
    return { averages, rows, calorieChange: previous !== undefined ? averages.calories - previous.calories : undefined };
  },

  /** "+12 g", "−8 g", "Same": a change, whole, with a real minus sign. */
  changeText(change: number, a: { unit: string; display?: NumberDisplay }): string {
    const display = a.display ?? NumberDisplay.english;
    const whole = rounded(change);
    if (whole === 0) return "Same";
    const magnitude = NumberDisplay.whole(display, Math.abs(whole));
    return whole > 0 ? `+${magnitude} ${a.unit}` : `−${magnitude} ${a.unit}`;
  },
};

/** A week of the month, Monday to Sunday, cut to the month's own days. */
export interface MonthReport_Week {
  id: string;
  /** "1–6 Dec", "14 Dec" */
  label: string;
  days: NutritionHistory_Day[];
  /** Nil when none of its days was complete. */
  averages: MacroAverages | undefined;
}

export const MonthReport_Week = {
  logged(self: MonthReport_Week): number {
    return self.days.filter(NutritionHistory_Day.isLogged).length;
  },
};

export type MonthReport_Point_Topic = "calories" | "protein" | "carbs" | "fat" | "logging" | "weight";

/** One thing worth a look, in the month's own numbers. */
export interface MonthReport_Point {
  topic: MonthReport_Point_Topic;
  /** A day on average; for logging, the complete days; for weight, kilos a week. */
  value: number;
  /** The target; for logging, the days counted; 0 for weight. */
  target: number;
  /** For weight: the pace against the goal. */
  pace?: MonthPace;
}

export const MonthReport_Point = {
  /** "Protein: 128 g a day, under the 165 g target" */
  text(self: MonthReport_Point, a: { display?: NumberDisplay } = {}): string {
    const display = a.display ?? NumberDisplay.english;
    const side = self.value > self.target ? "over" : "under";
    switch (self.topic) {
      case "calories": {
        const gap = NumberDisplay.whole(display, rounded(Math.abs(self.value - self.target)));
        return `Calories: ${NumberDisplay.kcal(display, rounded(self.value))} a day, ${gap} ${side} the ${NumberDisplay.kcal(display, self.target)} target`;
      }
      case "protein":
      case "carbs":
      case "fat": {
        const name = self.topic === "protein" ? "Protein" : self.topic === "carbs" ? "Carbs" : "Fat";
        return `${name}: ${NumberDisplay.whole(display, rounded(self.value))} g a day, ${side} the ${NumberDisplay.whole(display, self.target)} g target`;
      }
      case "logging": {
        const complete = Math.trunc(self.value);
        const counted = Math.trunc(self.target);
        return `Logged in full on ${complete} of ${counted} days, so the averages may miss what wasn't written down`;
      }
      case "weight": {
        const paceText = MonthPace.paceText(self.value, { display });
        if (self.pace === undefined) return `Weight: ${paceText}`;
        return `Weight: ${paceText}; ${MonthPace.rangeText(self.pace, { display })}`;
      }
    }
  },
};

/**
 * - doingWell
 * - lookAt: the points worth a look.
 * - tooFewDays: fewer complete days than `minimumDays`.
 * - noTargets: no kcal target to judge against.
 */
export type MonthReport_Verdict =
  | { kind: "doingWell" }
  | { kind: "lookAt"; value: MonthReport_Point[] }
  | { kind: "tooFewDays" }
  | { kind: "noTargets" };

/**
 * A month of eating, as it is taken to a dietitian: the daily averages of the
 * whole month and of each week in it, how many days were logged and how many
 * in full, and a short plain verdict — "You're doing well", or what to look
 * at. `text` says the same in plain words, to share.
 *
 * Only days that are over count: in the month still running, up to
 * yesterday.
 */
export interface MonthReport {
  /** The month's first day. */
  month: Date;
  /** "November 2026" */
  title: string;
  /** The days counted, oldest first. */
  days: NutritionHistory_Day[];
  targets: NutritionTargets | undefined;
  /** The month isn't over yet: its days so far, up to yesterday. */
  isOngoing: boolean;
  /** "1–14 Dec": the days counted; nil when there are none. */
  period: string | undefined;
  weeks: MonthReport_Week[];
  /** The month's complete days, averaged; nil without any. */
  averages: MacroAverages | undefined;
  verdict: MonthReport_Verdict;
  /** The weight goal the month is read against; nil without one. */
  goal: WeightGoal | undefined;
  /** The month's weigh-ins; nil without any. */
  weight: MonthWeight | undefined;
  /** The last weigh-in up to the month's end, for protein per kilo. */
  bodyKg: number | undefined;
  /** The weight pace against the goal, from the weigh-ins after it settled; nil without a goal or too few weigh-ins. */
  pace: MonthPace | undefined;
  /** What the food and the scale together say maintenance is, kcal a day; nil without enough of either. */
  maintenance: number | undefined;
  weekend: WeekendGap | undefined;
  /** For the month ahead, most important first. */
  advice: MonthAdvice[];
}

export const MonthReport = {
  /** A verdict needs this many complete days. */
  minimumDays: 7,
  /** Under this share of the days logged in full, the averages may not tell the whole story, and the verdict says so. */
  loggingShare: 0.5,
  /** Maintenance is only worked out from this many complete days, beside a weight trend: fewer, and a few days' water swamp it. */
  maintenanceDays: 14,

  counted(self: MonthReport): number {
    return self.days.length;
  },
  logged(self: MonthReport): number {
    return self.days.filter(NutritionHistory_Day.isLogged).length;
  },
  complete(self: MonthReport): number {
    return self.days.filter(NutritionHistory_Day.isComplete).length;
  },
  partial(self: MonthReport): number {
    return self.days.filter(NutritionHistory_Day.isPartial).length;
  },
  /** Complete days within the kcal band of the goal. */
  daysOnCalories(self: MonthReport): number {
    return self.days.filter((d) => NutritionHistory_Day.isComplete(d) && NutritionHistory_Day.kcalFit(d).kind === "onGoal").length;
  },
  /** Complete days at 90 % or more of the protein target. */
  daysProteinHit(self: MonthReport): number {
    return self.days.filter((d) => NutritionHistory_Day.isComplete(d) && !d.flags.includes("lowProtein")).length;
  },
  hasTargets(self: MonthReport): boolean {
    return (self.targets?.calories ?? 0) > 0;
  },
  /** Protein a day per kilo of body weight. */
  proteinPerKg(self: MonthReport): number | undefined {
    if (self.averages === undefined || self.bodyKg === undefined || !(self.bodyKg > 0)) return undefined;
    return self.averages.protein / self.bodyKg;
  },
  /** The share of the calories that came from fat. */
  fatShare(self: MonthReport): number | undefined {
    if (self.averages === undefined || !(self.averages.calories > 0)) return undefined;
    return (self.averages.fat * 9) / self.averages.calories;
  },

  make(a: {
    entries: NutritionEntry[];
    targets: NutritionTargets | undefined;
    month: Date;
    today?: Date;
    weighIns?: { date: Date; kg: number }[];
    goal?: WeightGoal;
    goalSince?: Date;
    display?: NumberDisplay;
  }): MonthReport {
    const today = a.today ?? new Date();
    const first = new Date(a.month.getFullYear(), a.month.getMonth(), 1);
    const next = addMonths(first, 1);
    const todayStart = startOfDay(today);
    const end = next.getTime() < todayStart.getTime() ? next : todayStart;
    const count = Math.max(0, daysBetween(first, end));
    const calorieTarget = a.targets !== undefined && a.targets.calories > 0 ? a.targets.calories : undefined;
    const history: NutritionHistory = count > 0
      ? NutritionHistory.make({ entries: a.entries, targets: a.targets, days: count, before: end })
      : { days: [], calorieTarget };
    const days = [...history.days].reverse();

    const weeks: MonthReport_Week[] = [];
    let current: NutritionHistory_Day[] = [];
    const close = () => {
      const start = current[0];
      const last = current[current.length - 1];
      if (start === undefined || last === undefined) return;
      weeks.push({
        id: NutritionHistory_Day.id(start),
        label: MonthReport.span(start.date, last.date),
        days: current,
        averages: MacroAverages.make(current),
      });
      current = [];
    };
    for (const day of days) {
      if (current.length > 0 && day.date.getDay() === 1) close();
      current.push(day);
    }
    close();

    const averages = MacroAverages.make(days);
    const complete = days.filter(NutritionHistory_Day.isComplete).length;

    // Weigh-ins from the 1st up to the month's end, or today's.
    const tomorrow = addDays(todayStart, 1);
    const weighEnd = next.getTime() < tomorrow.getTime() ? next : tomorrow;
    const weighIns = a.weighIns ?? [];
    const inMonth = weighIns
      .filter((w) => w.date.getTime() >= first.getTime() && w.date.getTime() < weighEnd.getTime() && w.kg > 0)
      .sort((x, y) => x.date.getTime() - y.date.getTime());
    const weight = MonthWeight.make(inMonth);
    const before = weighIns.filter((w) => w.date.getTime() < weighEnd.getTime() && w.kg > 0);
    const bodyKg = before.length > 0 ? before.reduce((x, y) => (y.date.getTime() > x.date.getTime() ? y : x)).kg : undefined;
    // The goal's first week is water and glycogen, and weigh-ins from before
    // it belong to the old diet: the pace leaves both out.
    const pace = ((): MonthPace | undefined => {
      const goal = a.goal;
      if (goal === undefined) return undefined;
      if (a.goalSince !== undefined && a.goalSince.getTime() >= weighEnd.getTime()) return undefined;
      const settled = a.goalSince !== undefined ? addingTimeInterval(a.goalSince, GoalCheck.settlingDays * 86_400) : distantPast;
      const points = inMonth.filter((w) => w.date.getTime() >= settled.getTime());
      const trend = MonthWeight.trend(points);
      const kg = points[points.length - 1]?.kg;
      if (trend === undefined || kg === undefined) return undefined;
      return MonthPace.judge(goal, { weeklyKg: trend.weekly, error: trend.error, kg });
    })();
    // Energy in minus what the scale stored: about 7,700 kcal a kilo.
    const maintenance = ((): number | undefined => {
      const weekly = weight?.weeklyKg;
      if (averages === undefined || averages.days < MonthReport.maintenanceDays || weekly === undefined) return undefined;
      if (complete < days.length * MonthReport.loggingShare) return undefined;
      const value = MonthAdvice.round50(averages.calories - (weekly * GoalCheck.kcalPerKg) / 7);
      return value >= 1_000 && value <= 6_000 ? value : undefined;
    })();
    const weekend = WeekendGap.make(days);
    const advice = MonthAdvice.make({
      targets: a.targets, averages, counted: days.length, complete,
      weight, pace, goal: a.goal, bodyKg, weekend, display: a.display,
    });
    const firstDay = days[0];
    const lastDay = days[days.length - 1];
    return {
      month: first,
      title: formatEnUS(first, "MMMM yyyy"),
      days,
      targets: a.targets,
      isOngoing: next.getTime() > todayStart.getTime(),
      period: firstDay !== undefined && lastDay !== undefined ? MonthReport.span(firstDay.date, lastDay.date) : undefined,
      weeks,
      averages,
      verdict: MonthReport.judge({ averages, targets: a.targets, counted: days.length, complete, pace }),
      goal: a.goal,
      weight,
      bodyKg,
      pace,
      maintenance,
      weekend,
      advice,
    };
  },

  /**
   * The verdict: nothing worth a look is doing well. Calories count once the
   * average is past both the band and a tenth of the goal; protein under 90 %
   * of its target; carbs and fat past a fifth either way; and fewer than half
   * the days logged in full; and a weight pace off the goal by more than the
   * weigh-ins' own swing.
   */
  judge(a: { averages: MacroAverages | undefined; targets: NutritionTargets | undefined; counted: number; complete: number; pace?: MonthPace }): MonthReport_Verdict {
    const targets = a.targets;
    if (targets === undefined || !(targets.calories > 0)) return { kind: "noTargets" };
    const averages = a.averages;
    if (averages === undefined || a.complete < MonthReport.minimumDays) return { kind: "tooFewDays" };
    const points: MonthReport_Point[] = [];
    const kcal: NutritionHistory_KcalFit = NutritionHistory.fit({ calories: averages.calories, target: targets.calories, judgesCompleteness: false });
    if ((kcal.kind === "over" || kcal.kind === "short") && kcal.meaningful) {
      points.push({ topic: "calories", value: averages.calories, target: targets.calories });
    }
    for (const macro of Macro.allCases) {
      const target = MacroAverages.target(macro, { in: targets });
      const fit = MacroFit.judge(macro, { average: MacroAverages.value(averages, { of: macro }), target });
      if (fit === undefined) continue;
      const worthALook = macro === "protein" ? fit.kind !== "onTarget" : MacroFit.isMeaningful(fit);
      if (!worthALook) continue;
      points.push({ topic: macro, value: MacroAverages.value(averages, { of: macro }), target });
    }
    if (a.complete < a.counted * MonthReport.loggingShare) {
      points.push({ topic: "logging", value: a.complete, target: a.counted });
    }
    if (a.pace !== undefined && MonthPace.isOffTrack(a.pace)) {
      points.push({ topic: "weight", value: a.pace.weeklyKg, target: 0, pace: a.pace });
    }
    return points.length === 0 ? { kind: "doingWell" } : { kind: "lookAt", value: points };
  },

  /** "You're doing well", "2 things to look at" */
  headline(self: MonthReport): string {
    switch (self.verdict.kind) {
      case "doingWell": return "You're doing well";
      case "lookAt": return self.verdict.value.length === 1 ? "One thing to look at" : `${self.verdict.value.length} things to look at`;
      case "tooFewDays": return "Too few days to judge";
      case "noTargets": return "No targets to compare with";
    }
  },

  /** The line under the headline. */
  detail(self: MonthReport): string {
    const complete = MonthReport.complete(self);
    const days = `${complete} complete ${complete === 1 ? "day" : "days"}`;
    switch (self.verdict.kind) {
      case "doingWell":
        if (self.pace?.fit === "onTrack") {
          return `Over ${days}, calories, protein, carbs and fat stayed close to your targets, and your weight moved as your goal asks.`;
        }
        return `Over ${days}, calories, protein, carbs and fat stayed close to your targets.`;
      case "lookAt": return `Based on ${days}.`;
      case "tooFewDays":
        return self.isOngoing
          ? `A verdict needs ${MonthReport.minimumDays} complete days; this month has ${complete} so far.`
          : `A verdict needs ${MonthReport.minimumDays} complete days; this month had ${complete}.`;
      case "noTargets": return "Set your daily targets to see how the month compares.";
    }
  },

  points(self: MonthReport): MonthReport_Point[] {
    return self.verdict.kind === "lookAt" ? self.verdict.value : [];
  },

  /** "2,280 kcal · 152 g protein · 236 g carbs · 74 g fat" */
  line(averages: MacroAverages, a: { display?: NumberDisplay } = {}): string {
    const display = a.display ?? NumberDisplay.english;
    return [
      NumberDisplay.kcal(display, rounded(averages.calories)),
      `${NumberDisplay.whole(display, rounded(averages.protein))} g protein`,
      `${NumberDisplay.whole(display, rounded(averages.carbs))} g carbs`,
      `${NumberDisplay.whole(display, rounded(averages.fat))} g fat`,
    ].join(" · ");
  },

  /** The month in plain text, for a message or an email to a dietitian. */
  text(self: MonthReport, a: { display?: NumberDisplay } = {}): string {
    const display = a.display ?? NumberDisplay.english;
    const hasTargets = MonthReport.hasTargets(self);
    const complete = MonthReport.complete(self);
    const lines: string[] = [];
    let head = `Nutrition summary · ${self.title}`;
    if (self.isOngoing && self.period !== undefined) head += ` (${self.period} so far)`;
    lines.push(head);
    lines.push("");
    lines.push(MonthReport.headline(self));
    lines.push(MonthReport.detail(self));
    for (const point of MonthReport.points(self)) lines.push(`• ${MonthReport_Point.text(point, { display })}`);
    lines.push("");
    const targets = self.targets;
    if (targets !== undefined && hasTargets) {
      lines.push("Daily targets: " + [
        NumberDisplay.kcal(display, targets.calories),
        `${NumberDisplay.whole(display, targets.protein)} g protein`,
        `${NumberDisplay.whole(display, targets.carbs)} g carbs`,
        `${NumberDisplay.whole(display, targets.fat)} g fat`,
      ].join(" · "));
    }
    let logging = `Days logged: ${MonthReport.logged(self)} of ${MonthReport.counted(self)}`;
    if (hasTargets) logging += ` · ${complete} complete · ${MonthReport.partial(self)} partly logged`;
    lines.push(logging);
    if (hasTargets && complete > 0) {
      lines.push(`Calories on target: ${MonthReport.daysOnCalories(self)} of ${complete} complete days`);
      if ((self.targets?.protein ?? 0) > 0) {
        lines.push(`Protein target reached: ${MonthReport.daysProteinHit(self)} of ${complete} complete days`);
      }
    }
    const stats = MonthReport.statLines(self, { display });
    if (stats.length > 0) {
      lines.push("");
      lines.push(...stats);
    }
    lines.push("");
    lines.push("Average a day");
    lines.push("Month: " + (self.averages !== undefined ? MonthReport.line(self.averages, { display }) : "no complete days"));
    for (const week of self.weeks) {
      const averages = week.averages;
      if (averages !== undefined) {
        lines.push(`${week.label}: ${MonthReport.line(averages, { display })} (${averages.days} ${averages.days === 1 ? "day" : "days"})`);
      } else if (MonthReport_Week.logged(week) > 0) {
        lines.push(`${week.label}: no complete days (${MonthReport_Week.logged(week)} logged)`);
      } else {
        lines.push(`${week.label}: nothing logged`);
      }
    }
    // What the app asks of you (choosing a goal) is no news to a dietitian.
    const shared = self.advice.filter((item) => item.topic !== "goal");
    if (shared.length > 0) {
      lines.push("");
      lines.push("For next month");
      for (const item of shared) lines.push(`• ${item.title}. ${item.text}`);
    }
    if (hasTargets) {
      lines.push("");
      lines.push("Averages count complete days only: a day under half the calorie target is taken as partly logged.");
    }
    lines.push("Sent from Setline");
    return lines.join("\n");
  },

  /** Weight, the goal and what the month's numbers say beside the targets, a line each; none without the numbers behind them. */
  statLines(self: MonthReport, a: { display?: NumberDisplay } = {}): string[] {
    const display = a.display ?? NumberDisplay.english;
    const lines: string[] = [];
    if (self.weight !== undefined) {
      lines.push(`Weight: ${MonthReport.weightSpan(self.weight, { display })} (${MonthReport.weighInCount(self.weight.weighIns)})`);
    }
    if (self.goal !== undefined) {
      let line = `Goal: ${WeightGoal.title(self.goal)}`;
      if (self.pace !== undefined) line += `, ${MonthPace.targetText(self.pace, { display })} · ${MonthPace.fitLabel(self.pace).toLowerCase()}`;
      lines.push(line);
    }
    if (self.maintenance !== undefined) {
      lines.push(`Maintenance from food and weight: about ${NumberDisplay.kcal(display, self.maintenance)} a day`);
    }
    const ratios: string[] = [];
    const perKg = MonthReport.proteinPerKg(self);
    if (perKg !== undefined) ratios.push(`Protein: ${NumberDisplay.number(display, rounded(perKg * 10) / 10)} g per kg body weight`);
    const fatShare = MonthReport.fatShare(self);
    if (fatShare !== undefined) ratios.push(`Fat: ${NumberDisplay.whole(display, rounded(fatShare * 100))} % of calories`);
    if (ratios.length > 0) lines.push(ratios.join(" · "));
    if (self.weekend !== undefined && WeekendGap.isNoticeable(self.weekend)) {
      lines.push(`Weekends: ${MonthReport.signedKcal(WeekendGap.gap(self.weekend), { display })} a day against weekdays`);
    }
    return lines;
  },

  /** "79.9 → 81.4 kg, gaining 0.35 kg a week", or "81.4 kg" for one weigh-in. */
  weightSpan(weight: MonthWeight, a: { display?: NumberDisplay } = {}): string {
    const display = a.display ?? NumberDisplay.english;
    const first = NumberDisplay.number(display, rounded(weight.first * 10) / 10);
    const last = NumberDisplay.number(display, rounded(weight.last * 10) / 10);
    if (!(weight.weighIns > 1)) return `${last} kg`;
    let text = `${first} → ${last} kg`;
    if (weight.weeklyKg !== undefined) text += `, ${MonthPace.paceText(weight.weeklyKg, { display })}`;
    return text;
  },

  /** "8 weigh-ins" */
  weighInCount(count: number): string {
    return count === 1 ? "1 weigh-in" : `${count} weigh-ins`;
  },

  /** "+520 kcal", "−80 kcal" */
  signedKcal(value: number, a: { display?: NumberDisplay } = {}): string {
    const display = a.display ?? NumberDisplay.english;
    const whole = NumberDisplay.whole(display, rounded(Math.abs(value)));
    if (rounded(value) === 0) return `${whole} kcal`;
    return `${value > 0 ? "+" : "−"}${whole} kcal`;
  },

  /** "1–6 Dec", or "14 Dec" for a single day. */
  span(start: Date, end: Date): string {
    if (isSameDay(start, end)) return formatEnUS(start, "d MMM");
    return `${formatEnUS(start, "d")}–${formatEnUS(end, "d MMM")}`;
  },
};
