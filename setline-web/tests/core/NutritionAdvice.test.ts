// Port of ios/SetlineCore/Tests/SetlineCoreTests/NutritionAdviceTests.swift.
import { test } from "node:test";
import { NutritionTargets } from "../../src/core/Domain/Model";
import { Schedule } from "../../src/core/Engine/Schedule";
import { MonthAdvice, MonthPace, MonthWeight } from "../../src/core/Nutrition/NutritionAdvice";
import { NutritionEntry } from "../../src/core/Nutrition/NutritionDay";
import { MonthReport, MonthReport_Point } from "../../src/core/Nutrition/NutritionReport";
import type { WeightGoal } from "../../src/core/Progress/WeightGoal";
import { assertClose, assertEqual, assertFalse, assertLessThan, assertNil, assertTrue } from "../helpers";

// Calendar: Gregorian, Europe/Brussels — the zone the test run is pinned to.
const targets = NutritionTargets.make({ calories: 2250, protein: 165, carbs: 240, fat: 70 });
const today = new Date(2026, 11, 15, 9);
const november = new Date(2026, 10, 20);
const september = new Date(2026, 8, 1);
/** Mornings through November, three or four days apart. */
const mornings = [1, 4, 8, 11, 15, 18, 22, 25, 29];

function food(day: number, o: { kcal: number; protein: number; carbs: number; fat: number }): NutritionEntry {
  const date = new Date(2026, 10, day, 12);
  return NutritionEntry.make({
    id: `f${day}-${o.kcal}`, date: Schedule.dateKey(date), meal: "Lunch",
    name: "Food", calories: o.kcal, protein: o.protein, carbs: o.carbs, fat: o.fat,
  });
}

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

function onTarget(): NutritionEntry[] {
  return range(1, 30).map((d) => food(d, { kcal: 2250, protein: 165, carbs: 240, fat: 70 }));
}

function weigh(day: number, kg: number, month = 11): { date: Date; kg: number } {
  return { date: new Date(2026, month - 1, day, 7), kg };
}

/** November's mornings on a straight line, `perDay` kilos a day from 80. */
function line(perDay: number): { date: Date; kg: number }[] {
  return mornings.map((d) => weigh(d, 80 + perDay * (d - 1)));
}

function report(entries: NutritionEntry[], o: { weighIns?: { date: Date; kg: number }[]; goal?: WeightGoal; since?: Date } = {}): MonthReport {
  return MonthReport.make({ entries, targets, month: november, today, weighIns: o.weighIns, goal: o.goal, goalSince: o.since });
}

// MARK: - Weight

test("testTheMonthsWeightIsReadAlongALine", () => {
  const weight = MonthWeight.make(line(0.05));
  assertEqual(weight?.weighIns, 9);
  assertEqual(weight?.first, 80);
  assertClose(weight?.last, 81.4, 1e-9);
  assertEqual(weight?.days, 28);
  assertClose(weight?.weeklyKg, 0.35, 1e-9);
  assertLessThan(weight?.weeklyError ?? 1, 0.1);
});

test("testAFewWeighInsGiveNoPace", () => {
  assertNil(MonthWeight.make([weigh(1, 80), weigh(15, 80.5), weigh(29, 81)])?.weeklyKg);
  assertNil(MonthWeight.make([weigh(1, 80), weigh(4, 80.2), weigh(8, 80.4), weigh(11, 80.6)])?.weeklyKg);
  assertNil(MonthWeight.make([]));
  assertEqual(MonthWeight.make([weigh(10, 80)])?.weighIns, 1);
});

// MARK: - Pace

test("testThePaceIsJudgedAgainstTheGoal", () => {
  const fast = MonthPace.judge("leanBulk", { weeklyKg: 0.35, error: 0.06, kg: 81.4 });
  assertEqual(fast.fit, "tooFast");
  assertEqual(fast.dailyKcalAdjustment, -250);
  assertEqual(MonthPace.fitLabel(fast), "Too fast");
  assertEqual(MonthPace.targetText(fast), "a gain of 0.1–0.2 kg a week");
  assertEqual(MonthPace.rangeText(fast), "a lean bulk asks for a gain of 0.1–0.2 kg a week");
  assertEqual(MonthPace.paceText(0.35), "gaining 0.35 kg a week");

  const slow = MonthPace.judge("cut", { weeklyKg: -0.1, error: 0.05, kg: 80 });
  assertEqual(slow.fit, "tooSlow");
  // 550 would close the gap; a target moves 500 at most at once.
  assertEqual(slow.dailyKcalAdjustment, -500);
  assertEqual(MonthPace.rangeText(slow), "a cut asks for a loss of 0.4–0.8 kg a week");
  assertEqual(MonthPace.paceText(-0.1), "losing 0.1 kg a week");

  assertEqual(MonthPace.judge("cut", { weeklyKg: 0.2, error: 0.05, kg: 80 }).fit, "wrongWay");
  assertEqual(MonthPace.fitLabel(MonthPace.judge("cut", { weeklyKg: 0.2, error: 0.05, kg: 80 })), "Wrong way");
  assertEqual(MonthPace.judge("cut", { weeklyKg: -0.5, error: 0.05, kg: 80 }).fit, "onTrack");
  assertNil(MonthPace.judge("cut", { weeklyKg: -0.5, error: 0.05, kg: 80 }).dailyKcalAdjustment);

  const drifting = MonthPace.judge("maintain", { weeklyKg: 0.3, error: 0.05, kg: 80 });
  assertEqual(drifting.fit, "wrongWay");
  assertEqual(MonthPace.fitLabel(drifting), "Drifting");
  assertEqual(MonthPace.rangeText(drifting), "maintaining asks to stay within 0.1 kg a week");
  assertEqual(MonthPace.paceText(0.02), "holding steady");
});

test("testAGapSmallerThanTheScalesSwingIsUnclear", () => {
  const pace = MonthPace.judge("cut", { weeklyKg: -0.35, error: 0.1, kg: 80 });
  assertEqual(pace.fit, "unclear");
  assertNil(pace.dailyKcalAdjustment);
  assertFalse(MonthPace.isOffTrack(pace));
});

// MARK: - The month

test("testAWeightOffTheGoalIsWorthALookAndMovesTheTarget", () => {
  const r = report(onTarget(), { weighIns: line(0.05), goal: "leanBulk", since: september });
  assertEqual(r.pace?.fit, "tooFast");
  assertEqual(MonthReport.headline(r), "One thing to look at");
  assertEqual(MonthReport.points(r).map((p) => MonthReport_Point.text(p)), [
    "Weight: gaining 0.35 kg a week; a lean bulk asks for a gain of 0.1–0.2 kg a week",
  ]);
  // 2,250 eaten while storing 0.35 kg a week: 2,250 − 0.35 × 7,700 / 7.
  assertEqual(r.maintenance, 1850);
  assertClose(r.bodyKg, 81.4, 1e-9);
  assertClose(MonthReport.proteinPerKg(r), 165 / 81.4, 1e-9);
  assertClose(MonthReport.fatShare(r), 0.28, 1e-9);
  assertEqual(r.advice, [
    {
      topic: "target",
      title: "Lower your target to about 2,000 kcal",
      text: "You ate close to your target and were gaining 0.35 kg a week; a lean bulk asks for a gain of 0.1–0.2 kg a week. About 250 kcal a day less should bring it there. Give it two to three weeks of weigh-ins before the next change.",
    },
  ] as MonthAdvice[]);
  assertEqual(MonthReport.statLines(r), [
    "Weight: 80 → 81.4 kg, gaining 0.35 kg a week (9 weigh-ins)",
    "Goal: Lean bulk, a gain of 0.1–0.2 kg a week · too fast",
    "Maintenance from food and weight: about 1,850 kcal a day",
    "Protein: 2 g per kg body weight · Fat: 28 % of calories",
  ]);
});

test("testAPaceOnTheGoalKeepsTheTarget", () => {
  const r = report(onTarget(), { weighIns: line(0.02), goal: "leanBulk", since: september });
  assertEqual(r.pace?.fit, "onTrack");
  assertEqual(r.verdict, { kind: "doingWell" });
  assertEqual(MonthReport.detail(r), "Over 30 complete days, calories, protein, carbs and fat stayed close to your targets, and your weight moved as your goal asks.");
  assertEqual(r.advice.map((a) => a.topic), ["keepTarget"]);
  assertEqual(r.advice[0]?.text, "You ate close to your target and were gaining 0.15 kg a week: a lean bulk asks for a gain of 0.1–0.2 kg a week, so this is the right amount of food.");
  assertTrue(r.advice[0] !== undefined && MonthAdvice.isPositive(r.advice[0]));
});

test("testEatingOffTheTargetComesBeforeChangingIt", () => {
  const over = range(1, 30).map((d) => food(d, { kcal: 2700, protein: 165, carbs: 240, fat: 70 }));
  const plain = report(over);
  assertEqual(plain.advice[0], {
    topic: "adherence",
    title: "Get closer to your target first",
    text: "You averaged 2,700 kcal a day, 450 over your 2,250 kcal target. Bring the average within about 100 kcal before changing the target, so the scale can show whether the target itself is right.",
  } as MonthAdvice);

  // On a bulk, gaining as it should on 2,700: the target is what's off.
  const bulk = report(over, { weighIns: line(0.05), goal: "bulk", since: september });
  assertEqual(bulk.pace?.fit, "onTrack");
  assertEqual(bulk.advice[0], {
    topic: "target",
    title: "Make your target 2,700 kcal",
    text: "You averaged 2,700 kcal a day, 450 over your 2,250 kcal target, and were gaining 0.35 kg a week — right for a bulk. A target you actually eat to is easier to keep.",
  } as MonthAdvice);
});

test("testProteinFatAndWeekendsInTheMonthsOwnNumbers", () => {
  // Weekdays 2,100 kcal, weekends 2,600: on average right on target.
  const entries = range(1, 30).map((d) => {
    const weekday = new Date(2026, 10, d).getDay();
    return weekday === 0 || weekday === 6
      ? food(d, { kcal: 2600, protein: 120, carbs: 400, fat: 50 })
      : food(d, { kcal: 2100, protein: 110, carbs: 330, fat: 40 });
  });
  const r = report(entries, { weighIns: [weigh(10, 80)] });
  assertEqual(r.weekend, { weekend: 2600, weekday: 2100 });
  assertNil(r.maintenance);
  assertEqual(MonthReport.points(r).map((p) => p.topic), ["protein", "carbs", "fat"]);
  // Protein, fat, weekends, weigh-ins, the goal: the first four.
  assertEqual(r.advice.map((a) => a.topic), ["protein", "fat", "weekends", "weighIns"]);
  assertEqual(r.advice.map((a) => a.text), [
    "You averaged 113 g a day, 1.4 g per kilo. For lifting, 1.6–2.2 g per kilo builds and keeps muscle: about 130–175 g a day for you. A protein source at every meal — eggs, quark or skyr, chicken, fish, tofu or legumes — closes most of the gap.",
    "Fat was 17 % of your calories. At least 20–25 % — about 50–65 g a day at your intake — keeps hormones and the vitamins that need fat on track. Olive oil, nuts, eggs and oily fish are easy ways in.",
    "Saturdays and Sundays came to 500 kcal a day more than weekdays (2,600 kcal against 2,100 kcal). Deciding the weekend's meals ahead keeps the week's average where you want it.",
    "One weigh-in this month. Weigh 3–4 mornings a week — after the toilet, before eating or drinking — so the next summary can read your trend and check the target against it.",
  ]);
  assertTrue(MonthReport.statLines(r).includes("Weekends: +500 kcal a day against weekdays"));
  assertTrue(MonthReport.statLines(r).includes("Weight: 80 kg (1 weigh-in)"));
});

test("testTheGoalsFirstWeekIsLeftOutOfThePace", () => {
  // Set on the 10th: from the 17th on, four weigh-ins over 11 days.
  const since = new Date(2026, 10, 10, 9);
  const r = report(onTarget(), { weighIns: line(0.05), goal: "cut", since });
  assertTrue(r.weight?.weeklyKg !== undefined);
  assertNil(r.pace);
  assertEqual(r.verdict, { kind: "doingWell" });
  assertEqual(r.advice.map((a) => a.topic), ["keepGoing"]);

  // A goal set after the month says nothing about it.
  const later = new Date(2026, 11, 3);
  assertNil(report(onTarget(), { weighIns: line(0.05), goal: "cut", since: later }).pace);
});

test("testWeighInsOutsideTheMonthStayOut", () => {
  const weighIns = [...line(0.05), weigh(30, 70, 10), weigh(1, 90, 12)];
  const r = report(onTarget(), { weighIns });
  assertEqual(r.weight?.weighIns, 9);
  assertClose(r.bodyKg, 81.4, 1e-9);
});

test("testWithoutWeighInsOrAGoalTheAdviceAsksForThem", () => {
  const r = report(onTarget());
  assertEqual(r.advice.map((a) => a.topic), ["weighIns", "goal"]);
  assertEqual(r.advice[0]?.title, "Weigh in through the month");
  // Choosing a goal is the app's business, not the dietitian's.
  assertFalse(MonthReport.text(r).includes("Choose your goal"));
  assertTrue(MonthReport.text(r).includes("• Weigh in through the month. No weigh-ins this month."));
});

test("testAWeekendGapNeedsEnoughDaysOfBoth", () => {
  const entries = [...range(2, 6).map((d) => food(d, { kcal: 2200, protein: 160, carbs: 240, fat: 70 })), food(7, { kcal: 3000, protein: 160, carbs: 300, fat: 90 })];
  assertNil(report(entries).weekend);
});
