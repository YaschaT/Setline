// Port of ios/SetlineCore/Tests/SetlineCoreTests/SetAdditionTests.swift
import { describe, test } from "node:test";
import { ExerciseResult, LoggedSet, PlannedExercise, SetPrescription, TrainingSession } from "../../src/core/Domain/Model";
import { closedRange } from "../../src/core/Support/range";
import {
  SetAddition,
  TrainingSession_addedResults,
  TrainingSession_adding,
  TrainingSession_appending,
} from "../../src/core/Sync/SetCorrection";
import { assertEqual, assertNil, assertTrue } from "../helpers";

describe("SetAdditionTests", () => {
  function session(): TrainingSession {
    return TrainingSession.make({
      id: "s",
      date: new Date(),
      dayID: "push",
      dayLabel: "Push",
      completion: 100,
      results: [
        ExerciseResult.make({
          exerciseID: "flat-bench",
          name: "Flat bench press",
          sets: [LoggedSet.make({ index: 0, weightKg: 100, reps: 6 }), LoggedSet.make({ index: 1, weightKg: 100, reps: 6 })],
        }),
        ExerciseResult.make({ exerciseID: "pec-fly", name: "Pec fly", sets: [LoggedSet.make({ index: 0, weightKg: 40, reps: 12 })] }),
      ],
    });
  }

  test("testAddedSetsGoAfterTheOnesThereNumberedOn", () => {
    const extra = LoggedSet.make({ index: 99, weightKg: 100, reps: 5, origin: "sessionAdded" });
    const updated = TrainingSession_adding(session(), [SetAddition.make({ exerciseID: "flat-bench", sets: [extra, extra] })]);
    assertEqual(updated.results[0].sets.map((s) => s.index), [0, 1, 2, 3]);
    assertEqual(updated.results[0].sets[updated.results[0].sets.length - 1]?.reps, 5);
    assertEqual(updated.results[1].sets.length, 1);
  });

  test("testAnExerciseNotInTheWorkoutIsSkipped", () => {
    const base = session();
    const updated = TrainingSession_adding(base, [
      SetAddition.make({ exerciseID: "squat", sets: [LoggedSet.make({ index: 0, weightKg: 140, reps: 5 })] }),
    ]);
    assertEqual(updated, base);
    assertEqual(updated.results.map((r) => r.sets.length), [2, 1]);
  });

  // MARK: - Exercises added afterwards

  function counted(planned = 17, completed = 14): TrainingSession {
    return { ...session(), plannedSetCount: planned, completedSetCount: completed, completion: Math.trunc((completed / planned) * 100) };
  }

  const plan = [
    PlannedExercise.make({
      exerciseID: "flat-bench",
      role: "primaryStrength",
      sets: Array.from({ length: 3 }, () => SetPrescription.make({ repRange: closedRange(6, 8) })),
    }),
    PlannedExercise.make({
      exerciseID: "push-lateral",
      role: "accessory",
      sets: Array.from({ length: 3 }, () => SetPrescription.make({ repRange: closedRange(12, 15) })),
    }),
  ];

  function lateral(count: number): ExerciseResult {
    return ExerciseResult.make({
      exerciseID: "push-lateral",
      name: "Lateral raise",
      sets: Array.from({ length: count }, () => LoggedSet.make({ index: 7, weightKg: 10, reps: 12, origin: "sessionAdded" })),
    });
  }

  test("testAnAddedExerciseGoesLastWithItsSetsNumberedFromOne", () => {
    const updated = TrainingSession_appending(session(), [lateral(2)], { planned: [] });
    assertEqual(updated.results.map((r) => r.exerciseID), ["flat-bench", "pec-fly", "push-lateral"]);
    assertEqual(updated.results[2].sets.map((s) => s.index), [0, 1]);
    assertEqual(updated.results[0].sets.length, 2);
  });

  test("testAPlannedExerciseAddedAfterwardsCountsAsThePlannedSets", () => {
    const updated = TrainingSession_appending(counted(), [lateral(4)], { planned: plan });
    assertEqual(updated.results[2].sets.map((s) => s.origin), ["prescribed", "prescribed", "prescribed", "sessionAdded"]);
    assertEqual(updated.completedSetCount, 17);
    assertEqual(updated.plannedSetCount, 17);
    assertEqual(updated.completion, 100);
  });

  test("testAnExerciseThePlanDidNotHaveIsExtraAndCountsNothing", () => {
    const base = counted();
    const squat = ExerciseResult.make({ exerciseID: "hack-squat", name: "Hack squat", sets: [LoggedSet.make({ index: 0, weightKg: 100, reps: 8 })] });
    const updated = TrainingSession_appending(base, [squat], { planned: plan });
    assertEqual(updated.results[2].sets.map((s) => s.origin), ["sessionAdded"]);
    assertEqual(updated.completedSetCount, 14);
    assertEqual(updated.completion, base.completion);
  });

  test("testAnExerciseTheWorkoutAlreadyHeldIsNotCountedAgain", () => {
    const bench = ExerciseResult.make({ exerciseID: "flat-bench", name: "Flat bench press", sets: [LoggedSet.make({ index: 0, weightKg: 100, reps: 6 })] });
    const updated = TrainingSession_appending(counted(), [bench], { planned: plan });
    assertEqual(updated.results[updated.results.length - 1]?.sets.map((s) => s.origin), ["sessionAdded"]);
    assertEqual(updated.completedSetCount, 14);
  });

  test("testTheCountNeverPassesWhatTheSessionPlanned", () => {
    const updated = TrainingSession_appending(counted(17, 16), [lateral(3)], { planned: plan });
    assertEqual(updated.completedSetCount, 17);
    assertEqual(updated.completion, 100);
  });

  test("testASessionThatNeverCountedItsSetsKeepsItsPercentage", () => {
    const base = { ...session(), completion: 80 };
    const updated = TrainingSession_appending(base, [lateral(3)], { planned: plan });
    assertNil(updated.completedSetCount);
    assertEqual(updated.completion, 80);
    assertEqual(updated.results[2].sets.map((s) => s.origin), ["prescribed", "prescribed", "prescribed"]);
  });

  test("testAnAddedExerciseWithoutSetsIsLeftOut", () => {
    const updated = TrainingSession_appending(counted(), [lateral(0)], { planned: plan });
    assertEqual(updated.results.length, 2);
    assertEqual(updated.completedSetCount, 14);
  });

  test("testWhileEditingEachAddedExerciseReadsAsItWillBeSaved", () => {
    const pec = ExerciseResult.make({ exerciseID: "pec-fly", name: "Pec fly", sets: [LoggedSet.make({ index: 4, weightKg: 40, reps: 12 })] });
    const shown = TrainingSession_addedResults(counted(), [lateral(0), lateral(4), pec], { planned: plan });
    assertEqual(shown.length, 3);
    assertTrue(shown[0].sets.length === 0);
    assertEqual(shown[1].sets.map((s) => s.origin), ["prescribed", "prescribed", "prescribed", "sessionAdded"]);
    assertEqual(shown[2].sets.map((s) => s.origin), ["sessionAdded"]);
    assertEqual(shown[2].sets.map((s) => s.index), [0]);
  });
});
