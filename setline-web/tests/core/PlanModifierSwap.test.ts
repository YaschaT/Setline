// Port of ios/SetlineCore/Tests/SetlineCoreTests/PlanModifierSwapTests.swift
//
// The Upper day plans a paused bench press: two seconds on the chest, and a
// note that says so. Swapped for flat bench press, today or in the plan, the
// pause stayed on the rows — so the flat bench found no history done that
// way and started over with a calibration set.
import { describe, test } from "node:test";
import { ExerciseResult, LegacyPrescriptionNote, LoggedSet, PlannedExercise, SetPrescription, TrainingSession } from "../../src/core/Domain/Model";
import { SessionSlot } from "../../src/core/Domain/SessionSlot";
import { SetModifiers } from "../../src/core/Domain/Vocabulary";
import { ExerciseHistory } from "../../src/core/Engine/ExerciseHistory";
import { addDays } from "../../src/core/Support/calendar";
import { closedRange } from "../../src/core/Support/range";
import { deepEqual } from "../../src/core/Support/swift";
import { assertEqual, assertNil, assertNotNil, assertTrue } from "../helpers";

describe("PlanModifierSwapTests", () => {
  const paused = SetModifiers.make({ pauseEnabled: true, pauseSeconds: 2 });
  const pausedBench = PlannedExercise.make({
    exerciseID: "upper-paused-bench",
    role: "primaryStrength",
    sets: Array.from({ length: 3 }, () => SetPrescription.make({ repRange: closedRange(4, 6), targetRIR: closedRange(2, 2) })),
    modifiers: paused,
    authoredNote: LegacyPrescriptionNote.make({ prescription: "3×4–6", load: "105–110 kg · 2 sec pause · RIR 2", rest: "4 min" }),
  });
  const slot = () => SessionSlot.make({ position: 0, plan: pausedBench, exerciseName: "Paused bench press" });

  test("testThePlannedExerciseKeepsItsPause", () => {
    const s = slot();
    assertTrue(s.active.sets.every((row) => deepEqual(row.modifiers, paused)));
    assertEqual(SessionSlot.activePlanned(s).modifiers, paused);
    assertNotNil(SessionSlot.activePlanned(s).authoredNote);
  });

  test("testASwapForTodayLeavesThePauseBehind", () => {
    let s = SessionSlot.swap(slot(), { to: "flat-bench", name: "Flat bench press", temporary: true });
    assertTrue(s.active.sets.every((row) => deepEqual(row.modifiers, SetModifiers.none)));
    assertEqual(SessionSlot.activePlanned(s).modifiers, SetModifiers.none);
    assertNil(SessionSlot.activePlanned(s).authoredNote);

    let added: LoggedSet;
    [s, added] = SessionSlot.addSet(s, { fallbackWeightKg: 100 });
    assertEqual(added.modifiers, SetModifiers.none);
  });

  test("testSwappingBackBringsThePauseBack", () => {
    let s = SessionSlot.swap(slot(), { to: "flat-bench", name: "Flat bench press", temporary: true });
    s = SessionSlot.swap(s, { to: "upper-paused-bench", name: "Paused bench press", temporary: true });
    assertTrue(s.active.sets.every((row) => deepEqual(row.modifiers, paused)));
    assertEqual(SessionSlot.activePlanned(s).modifiers, paused);
  });

  test("testAPermanentSwapLeavesItBehindToo", () => {
    const s = SessionSlot.swap(slot(), { to: "flat-bench", name: "Flat bench press", temporary: false });
    assertTrue(s.active.sets.every((row) => deepEqual(row.modifiers, SetModifiers.none)));
    assertEqual(SessionSlot.activePlanned(s).modifiers, SetModifiers.none);
  });

  test("testTheFlatBenchFindsItsOwnHistory", () => {
    const earlier = TrainingSession.make({
      id: "push",
      date: addDays(new Date(), -7),
      dayID: "push",
      dayLabel: "Push",
      completion: 100,
      results: [
        ExerciseResult.make({
          exerciseID: "flat-bench",
          name: "Flat bench press",
          sets: [LoggedSet.make({ index: 0, weightKg: 100, reps: 6 }), LoggedSet.make({ index: 1, weightKg: 100, reps: 6 })],
        }),
      ],
    });
    const s = SessionSlot.swap(slot(), { to: "flat-bench", name: "Flat bench press", temporary: true });
    const planned = SessionSlot.activePlanned(s);
    const history = ExerciseHistory.build({ exerciseID: planned.exerciseID, modifiers: planned.modifiers, from: [earlier], before: new Date() });
    assertEqual(history.appearances.length, 1);
  });

  test("testAReplacementInThePlanDropsThePauseAndTheNote", () => {
    const replaced = PlannedExercise.replaced(pausedBench, { by: "flat-bench" });
    assertEqual(replaced.exerciseID, "flat-bench");
    assertEqual(replaced.modifiers, SetModifiers.none);
    assertNil(replaced.authoredNote);
    assertEqual(replaced.sets, pausedBench.sets);
    assertEqual(replaced.role, pausedBench.role);
    assertEqual(PlannedExercise.replaced(pausedBench, { by: "upper-paused-bench" }), pausedBench);
  });
});
