// Port of ios/SetlineCore/Tests/SetlineCoreTests/NutritionHistoryTests.swift.
import { test } from "node:test";
import { NutritionTargets } from "../../src/core/Domain/Model";
import { Schedule } from "../../src/core/Engine/Schedule";
import { Meal, NutritionEntry } from "../../src/core/Nutrition/NutritionDay";
import { NutritionHistory, NutritionHistory_Day } from "../../src/core/Nutrition/NutritionHistory";
import { addDays } from "../../src/core/Support/calendar";
import { assertClose, assertEqual, assertFalse, assertTrue } from "../helpers";

// Calendar: Gregorian, Europe/Brussels — the zone the test run is pinned to.
const targets = NutritionTargets.make({ calories: 2700, protein: 160, carbs: 330, fat: 80 });
const today = new Date(2026, 9, 11, 9);

function entry(back: number, o: { kcal: number; protein: number; carbs: number }): NutritionEntry {
  const date = addDays(today, -back);
  return NutritionEntry.make({
    id: `e${back}-${o.kcal}`, date: Schedule.dateKey(date), meal: "lunch",
    name: "Food", calories: o.kcal, protein: o.protein, carbs: o.carbs, fat: 60,
  });
}

test("testTodayIsLeftOutAndDaysRunNewestFirst", () => {
  const history = NutritionHistory.make({
    entries: [entry(0, { kcal: 900, protein: 50, carbs: 100 }), entry(1, { kcal: 2700, protein: 160, carbs: 330 })],
    targets, days: 7, before: today,
  });
  assertEqual(history.days.length, 7);
  assertEqual(NutritionHistory.logged(history).length, 1);
  assertTrue(NutritionHistory_Day.isLogged(history.days[0]));
  assertTrue(NutritionHistory_Day.onTarget(history.days[0]));
});

test("testFlagsLowProteinLowCarbsAndUnderCalories", () => {
  const history = NutritionHistory.make({
    entries: [entry(2, { kcal: 2000, protein: 120, carbs: 200 })],
    targets, days: 7, before: today,
  });
  const day = NutritionHistory.logged(history)[0];
  assertEqual(day.flags, ["underCalories", "lowProtein", "lowCarbs"]);
  assertFalse(NutritionHistory_Day.onTarget(day));
});

test("testAveragesCountOnlyLoggedDays", () => {
  const history = NutritionHistory.make({
    entries: [entry(1, { kcal: 2660, protein: 160, carbs: 300 }), entry(3, { kcal: 2200, protein: 140, carbs: 300 })],
    targets, days: 7, before: today,
  });
  assertClose(NutritionHistory.averageCalories(history) ?? 0, 2430, 0.1);
  assertEqual(NutritionHistory.averageGap(history), -270);
  assertEqual(NutritionHistory.daysOnCalories(history), 1);
  assertEqual(NutritionHistory.daysProteinHit(history), 1);
});

test("testOnTheKcalGoalMeansWithin100EitherWay", () => {
  const history = NutritionHistory.make({
    entries: [
      entry(1, { kcal: 2800, protein: 160, carbs: 330 }), entry(2, { kcal: 2801, protein: 160, carbs: 330 }),
      entry(3, { kcal: 2600, protein: 160, carbs: 330 }), entry(4, { kcal: 2599, protein: 160, carbs: 330 }),
    ],
    targets, days: 7, before: today,
  });
  assertEqual(history.days[0].flags, []);
  assertEqual(history.days[1].flags, ["overCalories"]);
  assertEqual(history.days[2].flags, []);
  assertEqual(history.days[3].flags, ["underCalories"]);
  assertEqual(NutritionHistory.daysOnCalories(history), 2);
});

test("testPartlyLoggedDaysAreLeftOutOfAverages", () => {
  // 1,300 of 2,700 is under half: most of that day was never logged.
  const history = NutritionHistory.make({
    entries: [
      entry(1, { kcal: 2700, protein: 160, carbs: 330 }), entry(2, { kcal: 1300, protein: 80, carbs: 150 }),
      entry(3, { kcal: 2500, protein: 150, carbs: 300 }),
    ],
    targets, days: 7, before: today,
  });
  assertEqual(NutritionHistory.logged(history).length, 3);
  assertEqual(NutritionHistory.complete(history).length, 2);
  assertEqual(NutritionHistory.partial(history).map(NutritionHistory_Day.id), [NutritionHistory_Day.id(history.days[1])]);
  assertClose(NutritionHistory.averageCalories(history) ?? 0, 2600, 0.1);
  assertEqual(NutritionHistory.daysOnCalories(history), 1);
  assertEqual(NutritionHistory_Day.kcalFit(history.days[1]), { kind: "partial" });
  assertEqual(NutritionHistory_Day.kcalFit(history.days[4]), { kind: "empty" });
});

test("testOnlyGapsPastATenthOfTheGoalAreMeaningful", () => {
  // The band is 100; a tenth of 2,700 is 270.
  const fit = (calories: number, target: number | undefined, judgesCompleteness?: boolean) =>
    NutritionHistory.fit({ calories, target, judgesCompleteness });
  assertEqual(fit(2790, 2700), { kind: "onGoal" });
  assertEqual(fit(2810, 2700), { kind: "over", meaningful: false });
  assertEqual(fit(2980, 2700), { kind: "over", meaningful: true });
  assertEqual(fit(2500, 2700), { kind: "short", meaningful: false });
  assertEqual(fit(2400, 2700), { kind: "short", meaningful: true });
  assertEqual(fit(1000, 2700), { kind: "partial" });
  assertEqual(fit(1000, 2700, false), { kind: "short", meaningful: true });
  assertEqual(fit(1000, undefined), { kind: "noGoal" });
  // On a small goal a tenth is less than the band: past the band is meaningful.
  assertEqual(fit(880, 800), { kind: "onGoal" });
  assertEqual(fit(920, 800), { kind: "over", meaningful: true });
});

test("testTheAverageIsJudgedAgainstTheGoal", () => {
  const history = NutritionHistory.make({
    entries: [entry(1, { kcal: 2750, protein: 160, carbs: 330 }), entry(2, { kcal: 2900, protein: 160, carbs: 330 })],
    targets, days: 7, before: today,
  });
  assertEqual(NutritionHistory.averageFit(history), { kind: "over", meaningful: false });
  const empty = NutritionHistory.make({ entries: [], targets, days: 7, before: today });
  assertEqual(NutritionHistory.averageFit(empty), undefined);
});

test("testAWeekWindowKeepsTheGoal", () => {
  const history = NutritionHistory.make({
    entries: [entry(1, { kcal: 2700, protein: 160, carbs: 330 }), entry(8, { kcal: 2000, protein: 100, carbs: 200 })],
    targets, days: 14, before: today,
  });
  const older = NutritionHistory.window(history, { skipping: 7, count: 7 });
  assertEqual(older.days.length, 7);
  assertEqual(older.calorieTarget, 2700);
  assertClose(NutritionHistory.averageCalories(older) ?? 0, 2000, 0.1);
});

test("testAMealEatenAWhileAgoMakesTheNextThingASnack", () => {
  const evening = new Date(2026, 9, 11, 21, 30);
  const key = Schedule.dateKey(evening);
  const dinner = (hour: number, minute: number) => NutritionEntry.make({
    id: `d${hour}${minute}`, date: key, meal: Meal.avondeten, name: "Pasta",
    calories: 700, protein: 30, carbs: 90, fat: 20, loggedAt: new Date(2026, 9, 11, hour, minute),
  });
  assertEqual(Meal.suggested({ at: evening, entries: [] }), Meal.avondeten);
  assertEqual(Meal.suggested({ at: evening, entries: [dinner(19, 0)] }), Meal.snack);
  assertEqual(Meal.suggested({ at: evening, entries: [dinner(20, 45)] }), Meal.avondeten);
});
