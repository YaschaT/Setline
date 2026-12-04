// Port of ios/SetlineCore/Tests/SetlineCoreTests/ExerciseSuggestionsTests.swift
import { describe, test } from "node:test";
import { PlanCatalog } from "../../src/core/Catalog/PlanCatalog";
import { ExerciseResult, LoggedSet, PlannedExercise, SetPrescription, TrainingSession } from "../../src/core/Domain/Model";
import { Schedule } from "../../src/core/Engine/Schedule";
import { ExercisePicker, type ExercisePicker_Row } from "../../src/core/Progress/ExercisePicker";
import { ExerciseSuggestions, ExerciseSuggestions_Source } from "../../src/core/Progress/ExerciseSuggestions";
import { closedRange } from "../../src/core/Support/range";
import { assertEqual, assertFalse, assertNil, assertTrue } from "../helpers";

describe("ExerciseSuggestionsTests", () => {
  const rows = ExercisePicker.rowsSessions({ sessions: [] });

  const ids = (list: ExercisePicker_Row[]) => list.map((row) => row.exerciseID);

  const source = (id: string, name: string) => ExerciseSuggestions_Source.make({ exerciseID: id, name });

  /** A Monday, which the default week makes a Push day. */
  const monday = Schedule.dateFromKey({ fromKey: "2026-11-30" })!;

  function session(dayID: string, results: ExerciseResult[], date?: Date): TrainingSession {
    return TrainingSession.make({ id: "s", date: date ?? monday, dayID, dayLabel: "Push", completion: 100, results });
  }

  test("testThePlannedExercisesTheWorkoutDoesNotHoldComeInThePlansOrder", () => {
    const lists = ExerciseSuggestions.make({
      rows,
      planned: ["flat-bench", "incline-bench", "pec-fly", "pressdown"],
      workout: ["incline-bench", "flat-bench"],
      similarTo: [],
      alternatives: () => [],
    });
    assertEqual(ids(lists.planned), ["pec-fly", "pressdown"]);
    assertTrue(lists.similar.length === 0);
  });

  test("testTheSameExerciseUnderAnotherIdCountsAsThere", () => {
    assertEqual(ExerciseSuggestions.missing({ planned: ["upper-shoulder", "upper-lateral"], workout: ["push-shoulder"] }), ["upper-lateral"]);
  });

  test("testLikeExercisesAreTakenInTurnsBestFirst", () => {
    const options: Record<string, string[]> = {
      "flat-bench": ["incline-bench", "chest-press-machine", "pec-fly"],
      pressdown: ["overhead-triceps", "push-up"],
    };
    const lists = ExerciseSuggestions.make({
      rows,
      planned: [],
      workout: ["flat-bench", "pressdown"],
      similarTo: [source("flat-bench", "Flat bench press"), source("pressdown", "Triceps pressdown")],
      alternatives: (id) => options[id] ?? [],
    });
    assertEqual(
      lists.similar.map((s) => s.row.exerciseID),
      ["incline-bench", "overhead-triceps", "chest-press-machine", "push-up", "pec-fly"],
    );
    assertEqual(
      lists.similar.map((s) => s.like),
      ["Flat bench press", "Triceps pressdown", "Flat bench press", "Triceps pressdown", "Flat bench press"],
    );
  });

  test("testAnExerciseIsLikeTheOneTheWorkoutNamesNotItsAlias", () => {
    const lists = ExerciseSuggestions.make({
      rows,
      planned: [],
      workout: ["upper-paused-bench"],
      similarTo: [source("upper-paused-bench", "Paused bench press"), source("flat-bench", "Flat bench press")],
      alternatives: () => ["incline-bench", "pec-fly"],
    });
    assertEqual(lists.similar.map((s) => s.like), ["Paused bench press", "Paused bench press"]);
  });

  test("testNothingInTheWorkoutOrAlreadyPlannedIsOfferedAsLikeIt", () => {
    const lists = ExerciseSuggestions.make({
      rows,
      planned: ["pec-fly"],
      workout: ["flat-bench", "incline-bench"],
      similarTo: [source("flat-bench", "Flat bench press")],
      alternatives: () => ["incline-bench", "pec-fly", "chest-press-machine", "chest-press-machine"],
    });
    assertEqual(ids(lists.planned), ["pec-fly"]);
    assertEqual(lists.similar.map((s) => s.row.exerciseID), ["chest-press-machine"]);
  });

  test("testTheListStopsAtItsLimit", () => {
    const lists = ExerciseSuggestions.make({
      rows,
      planned: [],
      workout: [],
      similarTo: [source("flat-bench", "Flat bench press")],
      alternatives: () => rows.map((row) => row.exerciseID).filter((id) => id !== "flat-bench"),
      limit: 3,
    });
    assertEqual(lists.similar.length, 3);
  });

  test("testAnExerciseThePickerCannotShowIsNotSuggested", () => {
    const lists = ExerciseSuggestions.make({
      rows,
      planned: ["no-such-exercise", "pec-fly"],
      workout: [],
      similarTo: [source("my-own-machine", "My own machine"), source("flat-bench", "Flat bench press")],
      alternatives: () => ["no-such-exercise-either", "incline-bench"],
    });
    assertEqual(ids(lists.planned), ["pec-fly"]);
    assertEqual(lists.similar.map((s) => s.row.exerciseID), ["incline-bench"]);
    assertEqual(lists.similar.map((s) => s.like), ["My own machine"]);
  });

  test("testAnExerciseSwappedForAnotherStandsForThePlannedOne", () => {
    const set = LoggedSet.make({ index: 0, weightKg: 30, reps: 10, substitutedFrom: "flat-bench" });
    const saved = session("push", [ExerciseResult.make({ exerciseID: "chest-press-machine", name: "Chest press", sets: [set] })]);
    assertEqual(ExerciseSuggestions.held({ in: saved }), ["chest-press-machine", "flat-bench"]);
    assertFalse(
      ExerciseSuggestions.missing({ planned: ["flat-bench", "pec-fly"], workout: ExerciseSuggestions.held({ in: saved }) }).includes("flat-bench"),
    );
  });

  test("testAWorkoutIsPlannedAsItsOwnDayWhileThePlanHasIt", () => {
    const saved = session("pull", []);
    assertEqual(ExerciseSuggestions.plannedDay({ for: saved, plan: PlanCatalog.personal, overrides: {} })?.id, "pull");
    assertEqual(ExerciseSuggestions.ownDay({ for: saved, plan: PlanCatalog.personal })?.id, "pull");
  });

  test("testAFreestyleWorkoutIsPlannedAsWhatItsDateHeld", () => {
    const saved = session("freestyle", []);
    assertNil(ExerciseSuggestions.ownDay({ for: saved, plan: PlanCatalog.personal }));
    assertEqual(ExerciseSuggestions.plannedDay({ for: saved, plan: PlanCatalog.personal, overrides: {} })?.id, "push");
    const moved = { "2026-11-30": "legs" };
    assertEqual(ExerciseSuggestions.plannedDay({ for: saved, plan: PlanCatalog.personal, overrides: moved })?.id, "legs");
    assertNil(ExerciseSuggestions.plannedDay({ for: saved, plan: PlanCatalog.personal, overrides: { "2026-11-30": "rest" } }));
  });

  test("testTheFirstSetIsTheFirstSetOfTheLastTimeBeforeThatDay", () => {
    const earlier = TrainingSession.make({
      id: "a",
      date: new Date(monday.getTime() - 7 * 86_400_000),
      dayID: "push",
      dayLabel: "Push",
      completion: 100,
      results: [
        ExerciseResult.make({
          exerciseID: "pec-fly",
          name: "Pec fly",
          sets: [LoggedSet.make({ index: 0, weightKg: 50, reps: 12 }), LoggedSet.make({ index: 1, weightKg: 55, reps: 10 })],
        }),
      ],
    });
    const later = TrainingSession.make({
      id: "b",
      date: new Date(monday.getTime() + 86_400_000),
      dayID: "push",
      dayLabel: "Push",
      completion: 100,
      results: [ExerciseResult.make({ exerciseID: "pec-fly", name: "Pec fly", sets: [LoggedSet.make({ index: 0, weightKg: 70, reps: 8 })] })],
    });
    const set = ExerciseSuggestions.firstSet({ exerciseID: "pec-fly", planned: undefined, sessions: [later, earlier], before: monday });
    assertEqual(set.weightKg, 50);
    assertEqual(set.reps, 12);
    assertEqual(set.origin, "sessionAdded");
  });

  test("testWithoutHistoryTheFirstSetStartsAtTheBottomOfThePlan", () => {
    const plan = PlannedExercise.make({ exerciseID: "pec-fly", role: "accessory", sets: [SetPrescription.make({ repRange: closedRange(10, 15) })] });
    const planned = ExerciseSuggestions.firstSet({ exerciseID: "pec-fly", planned: plan, sessions: [], before: monday });
    assertNil(planned.weightKg);
    assertEqual(planned.reps, 10);
    assertEqual(ExerciseSuggestions.firstSet({ exerciseID: "pec-fly", planned: undefined, sessions: [], before: monday }).reps, 8);
  });
});
