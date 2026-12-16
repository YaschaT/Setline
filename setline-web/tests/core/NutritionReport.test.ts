// Port of ios/SetlineCore/Tests/SetlineCoreTests/NutritionReportTests.swift.
import { test } from "node:test";
import { NutritionTargets } from "../../src/core/Domain/Model";
import { Schedule } from "../../src/core/Engine/Schedule";
import { NutritionEntry } from "../../src/core/Nutrition/NutritionDay";
import { NutritionHistory } from "../../src/core/Nutrition/NutritionHistory";
import { MacroAverages, MacroFit, MacroWeek, MonthReport, MonthReport_Point, MonthReport_Week } from "../../src/core/Nutrition/NutritionReport";
import { addDays } from "../../src/core/Support/calendar";
import { assertEqual, assertFalse, assertNil, assertTrue } from "../helpers";

// Calendar: Gregorian, Europe/Brussels — the zone the test run is pinned to.
const targets = NutritionTargets.make({ calories: 2250, protein: 165, carbs: 240, fat: 70 });
const today = new Date(2026, 11, 15, 9);
const november = new Date(2026, 10, 20);
const december = new Date(2026, 11, 3);

function food(month: number, day: number, o: { kcal: number; protein: number; carbs: number; fat: number }): NutritionEntry {
  const date = new Date(2026, month - 1, day, 12);
  return NutritionEntry.make({
    id: `f${month}-${day}-${o.kcal}`, date: Schedule.dateKey(date), meal: "Lunch",
    name: "Food", calories: o.kcal, protein: o.protein, carbs: o.carbs, fat: o.fat,
  });
}

function back(days: number, o: { kcal: number; protein: number; carbs: number; fat: number }): NutritionEntry {
  const date = addDays(today, -days);
  return NutritionEntry.make({
    id: `b${days}-${o.kcal}`, date: Schedule.dateKey(date), meal: "Lunch",
    name: "Food", calories: o.kcal, protein: o.protein, carbs: o.carbs, fat: o.fat,
  });
}

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

// MARK: - Averages

test("testAveragesLeaveOutPartlyLoggedDays", () => {
  const history = NutritionHistory.make({
    entries: [back(1, { kcal: 2200, protein: 150, carbs: 230, fat: 70 }),
      back(2, { kcal: 2400, protein: 170, carbs: 250, fat: 80 }),
      back(3, { kcal: 600, protein: 30, carbs: 60, fat: 20 })],
    targets, days: 7, before: today,
  });
  const averages = MacroAverages.make(history.days);
  assertEqual(averages, { calories: 2300, protein: 160, carbs: 240, fat: 75, days: 2 });
  assertNil(MacroAverages.make(NutritionHistory.window(history, { skipping: 3, count: 4 }).days));
});

test("testMacroFitKeepsANormalSwingOnTarget", () => {
  assertEqual(MacroFit.judge("fat", { average: 75, target: 70 }), { kind: "onTarget" });
  assertEqual(MacroFit.judge("fat", { average: 80, target: 70 }), { kind: "over", meaningful: false });
  assertEqual(MacroFit.judge("fat", { average: 90, target: 70 }), { kind: "over", meaningful: true });
  assertEqual(MacroFit.judge("carbs", { average: 200, target: 240 }), { kind: "under", meaningful: false });
  assertEqual(MacroFit.judge("carbs", { average: 150, target: 240 }), { kind: "under", meaningful: true });
  assertEqual(MacroFit.judge("protein", { average: 150, target: 165 }), { kind: "onTarget" });
  assertEqual(MacroFit.judge("protein", { average: 140, target: 165 }), { kind: "under", meaningful: false });
  assertEqual(MacroFit.judge("protein", { average: 230, target: 165 }), { kind: "onTarget" });
  assertNil(MacroFit.judge("fat", { average: 70, target: 0 }));
});

// MARK: - A week

test("testWeekComparesWithTheWeekBefore", () => {
  const entries = range(1, 5).map((d) => back(d, { kcal: 2250, protein: 160, carbs: 240, fat: 70 }));
  entries.push(back(6, { kcal: 500, protein: 30, carbs: 50, fat: 10 }));
  entries.push(...range(8, 14).map((d) => back(d, { kcal: 2100, protein: 148, carbs: 250, fat: 60 })));
  const history = NutritionHistory.make({ entries, targets, days: 14, before: today });
  const week = MacroWeek.make({
    week: NutritionHistory.window(history, { skipping: 0, count: 7 }),
    before: NutritionHistory.window(history, { skipping: 7, count: 7 }), targets,
  });
  assertEqual(week?.averages.days, 5);
  assertEqual(week?.rows.map((r) => r.macro), ["protein", "carbs", "fat"]);
  assertEqual(week?.rows.map((r) => r.average), [160, 240, 70]);
  assertEqual(week?.rows.map((r) => r.target), [165, 240, 70]);
  assertEqual(week?.rows.map((r) => r.fit), [{ kind: "onTarget" }, { kind: "onTarget" }, { kind: "onTarget" }]);
  assertEqual(week?.rows.map((r) => r.change), [12, -10, 10]);
  assertEqual(week?.calorieChange, 150);
});

test("testWeekWithoutCompleteDaysHasNothingToShow", () => {
  const history = NutritionHistory.make({ entries: [back(2, { kcal: 600, protein: 30, carbs: 60, fat: 20 })], targets, days: 7, before: today });
  assertNil(MacroWeek.make({ week: history, before: undefined, targets }));
});

test("testWeekWithNothingBeforeItComparesNothing", () => {
  const history = NutritionHistory.make({ entries: [back(1, { kcal: 2250, protein: 120, carbs: 300, fat: 95 })], targets, days: 14, before: today });
  const week = MacroWeek.make({
    week: NutritionHistory.window(history, { skipping: 0, count: 7 }),
    before: NutritionHistory.window(history, { skipping: 7, count: 7 }), targets,
  });
  assertEqual(week?.rows.map((r) => r.change), [undefined, undefined, undefined]);
  assertNil(week?.calorieChange);
  assertEqual(week?.rows.map((r) => r.fit), [{ kind: "under", meaningful: true }, { kind: "over", meaningful: true }, { kind: "over", meaningful: true }]);
});

test("testWeekWithoutTargetsHasNoFit", () => {
  const history = NutritionHistory.make({ entries: [back(1, { kcal: 2250, protein: 120, carbs: 300, fat: 95 })], targets: undefined, days: 7, before: today });
  const week = MacroWeek.make({ week: history, before: undefined, targets: undefined });
  assertEqual(week?.rows.map((r) => r.target), [0, 0, 0]);
  assertEqual(week?.rows.map((r) => r.fit), [undefined, undefined, undefined]);
});

test("testChangeTextIsWholeWithARealMinus", () => {
  assertEqual(MacroWeek.changeText(12.4, { unit: "g" }), "+12 g");
  assertEqual(MacroWeek.changeText(-7.6, { unit: "g" }), "−8 g");
  assertEqual(MacroWeek.changeText(0.4, { unit: "g" }), "Same");
  assertEqual(MacroWeek.changeText(-0.4, { unit: "g" }), "Same");
  assertEqual(MacroWeek.changeText(1240, { unit: "kcal" }), "+1,240 kcal");
});

// MARK: - A month

test("testAMonthThatIsOverCountsEveryDayInMondayWeeks", () => {
  const report = MonthReport.make({ entries: [food(11, 3, { kcal: 2250, protein: 165, carbs: 240, fat: 70 })], targets, month: november, today });
  assertEqual(report.title, "November 2026");
  assertEqual(MonthReport.counted(report), 30);
  assertFalse(report.isOngoing);
  assertEqual(report.period, "1–30 Nov");
  // 1 November 2026 is a Sunday, the 30th a Monday.
  assertEqual(report.weeks.map((w) => w.label), ["1 Nov", "2–8 Nov", "9–15 Nov", "16–22 Nov", "23–29 Nov", "30 Nov"]);
  assertEqual(report.weeks.map((w) => w.days.length), [1, 7, 7, 7, 7, 1]);
  assertEqual(report.weeks.map(MonthReport_Week.logged), [0, 1, 0, 0, 0, 0]);
  assertEqual(report.weeks[1].averages?.days, 1);
});

test("testTheRunningMonthCountsUpToYesterday", () => {
  const entries = range(1, 15).map((d) => food(12, d, { kcal: 2250, protein: 165, carbs: 240, fat: 70 }));
  const report = MonthReport.make({ entries, targets, month: december, today });
  assertTrue(report.isOngoing);
  assertEqual(MonthReport.counted(report), 14);
  assertEqual(MonthReport.logged(report), 14);
  assertEqual(report.period, "1–14 Dec");
  assertEqual(report.weeks.map((w) => w.label), ["1–6 Dec", "7–13 Dec", "14 Dec"]);
  assertEqual(report.verdict, { kind: "doingWell" });
  assertEqual(MonthReport.headline(report), "You're doing well");
  assertEqual(MonthReport.detail(report), "Over 14 complete days, calories, protein, carbs and fat stayed close to your targets.");
});

test("testAMonthCloseToItsTargetsIsDoingWell", () => {
  const entries = range(2, 25).map((d) => food(11, d, { kcal: 2250, protein: 160, carbs: 235, fat: 72 }));
  const report = MonthReport.make({ entries, targets, month: november, today });
  assertEqual(MonthReport.complete(report), 24);
  assertEqual(MonthReport.daysOnCalories(report), 24);
  assertEqual(MonthReport.daysProteinHit(report), 24);
  assertEqual(report.verdict, { kind: "doingWell" });
});

test("testWhatToLookAtComesInTheMonthsOwnNumbers", () => {
  const entries = range(1, 30).map((d) => food(11, d, { kcal: 2700, protein: 120, carbs: 250, fat: 100 }));
  const report = MonthReport.make({ entries, targets, month: november, today });
  assertEqual(MonthReport.points(report).map((p) => p.topic), ["calories", "protein", "fat"]);
  assertEqual(MonthReport.headline(report), "3 things to look at");
  assertEqual(MonthReport.detail(report), "Based on 30 complete days.");
  assertEqual(MonthReport.points(report).map((p) => MonthReport_Point.text(p)), [
    "Calories: 2,700 kcal a day, 450 over the 2,250 kcal target",
    "Protein: 120 g a day, under the 165 g target",
    "Fat: 100 g a day, over the 70 g target",
  ]);
});

test("testANormalSwingInCaloriesOrCarbsIsNotWorthALook", () => {
  // 2,450 is 200 over: past the band, but not past a tenth of the goal.
  const entries = range(1, 30).map((d) => food(11, d, { kcal: 2450, protein: 170, carbs: 200, fat: 80 }));
  const report = MonthReport.make({ entries, targets, month: november, today });
  assertEqual(report.verdict, { kind: "doingWell" });
});

test("testTooFewCompleteDaysGetNoVerdict", () => {
  const early = new Date(2026, 11, 5, 9);
  const entries = range(1, 4).map((d) => food(12, d, { kcal: 2250, protein: 165, carbs: 240, fat: 70 }));
  const report = MonthReport.make({ entries, targets, month: december, today: early });
  assertEqual(MonthReport.counted(report), 4);
  assertEqual(report.verdict, { kind: "tooFewDays" });
  assertEqual(MonthReport.headline(report), "Too few days to judge");
  assertEqual(MonthReport.detail(report), "A verdict needs 7 complete days; this month has 4 so far.");
});

test("testWithoutTargetsThereIsNothingToJudge", () => {
  const entries = range(1, 30).map((d) => food(11, d, { kcal: 2250, protein: 165, carbs: 240, fat: 70 }));
  const report = MonthReport.make({ entries, targets: undefined, month: november, today });
  assertEqual(report.verdict, { kind: "noTargets" });
  assertEqual(report.averages?.days, 30);
  assertFalse(MonthReport.text(report).includes("Daily targets"));
  assertTrue(MonthReport.text(report).includes("Days logged: 30 of 30\n"));
});

test("testAMonthStillToComeCountsNothing", () => {
  const january = new Date(2027, 0, 10);
  const report = MonthReport.make({ entries: [], targets, month: january, today });
  assertEqual(MonthReport.counted(report), 0);
  assertTrue(report.weeks.length === 0);
  assertNil(report.period);
  assertNil(report.averages);
  assertEqual(report.verdict, { kind: "tooFewDays" });
});

test("testTheTextToShareReadsAsAWhole", () => {
  const entries = range(2, 9).map((d) => food(11, d, { kcal: 2200, protein: 150, carbs: 230, fat: 75 }));
  entries.push(food(11, 10, { kcal: 800, protein: 40, carbs: 90, fat: 30 }));
  const report = MonthReport.make({ entries, targets, month: november, today });
  assertEqual(MonthReport.text(report), [
    "Nutrition summary · November 2026",
    "",
    "One thing to look at",
    "Based on 8 complete days.",
    "• Logged in full on 8 of 30 days, so the averages may miss what wasn't written down",
    "",
    "Daily targets: 2,250 kcal · 165 g protein · 240 g carbs · 70 g fat",
    "Days logged: 9 of 30 · 8 complete · 1 partly logged",
    "Calories on target: 8 of 8 complete days",
    "Protein target reached: 8 of 8 complete days",
    "",
    "Fat: 31 % of calories",
    "",
    "Average a day",
    "Month: 2,200 kcal · 150 g protein · 230 g carbs · 75 g fat",
    "1 Nov: nothing logged",
    "2–8 Nov: 2,200 kcal · 150 g protein · 230 g carbs · 75 g fat (7 days)",
    "9–15 Nov: 2,200 kcal · 150 g protein · 230 g carbs · 75 g fat (1 day)",
    "16–22 Nov: nothing logged",
    "23–29 Nov: nothing logged",
    "30 Nov: nothing logged",
    "",
    "For next month",
    "• Log every day in full. 8 of 30 days were logged in full. Write the off days down too, even roughly: the averages can only use the days that are there.",
    "• Weigh in through the month. No weigh-ins this month. Weigh 3–4 mornings a week — after the toilet, before eating or drinking — so the next summary can read your trend and check the target against it.",
    "",
    "Averages count complete days only: a day under half the calorie target is taken as partly logged.",
    "Sent from Setline",
  ].join("\n"));
});

test("testTheRunningMonthSaysSoFarInItsTitle", () => {
  const entries = range(1, 14).map((d) => food(12, d, { kcal: 2250, protein: 165, carbs: 240, fat: 70 }));
  const report = MonthReport.make({ entries, targets, month: december, today });
  assertTrue(MonthReport.text(report).startsWith("Nutrition summary · December 2026 (1–14 Dec so far)\n"));
});
