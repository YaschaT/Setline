// Port of ios/SetlineCore/Tests/SetlineCoreTests/SwapListTests.swift.
import { test } from "node:test";
import { CustomExercise } from "../../src/core/Domain/Substitution";
import { MuscleGroup } from "../../src/core/Domain/MuscleGroup";
import { SwapList } from "../../src/core/Engine/SwapList";
import { assertEqual, assertFalse, assertGreaterThan, assertTrue } from "../helpers";
import { Fixtures } from "./Fixtures";

const rows = SwapList.rows({ sessions: [] });

test("testEveryExerciseIsOfferedOncePerName", () => {
  const names = rows.map((r) => r.name.toLowerCase());
  assertEqual(names.length, new Set(names).size);
  assertEqual(names.filter((n) => n === "cable lateral raise").length, 1);
  // The paused bench shares the flat bench's history, but it is a different lift to choose.
  assertTrue(names.includes("flat bench press"));
  assertTrue(names.includes("paused bench press"));
  assertGreaterThan(rows.length, 60);
});

test("testTheVersionTrainedLastStandsForItsName", () => {
  const session = Fixtures.session({ id: "s", daysAgo: 3, exerciseID: "upper-lateral", sets: [{ weight: 10, reps: 12 }] });
  const trained = SwapList.rows({ sessions: [session] });
  assertEqual(trained.find((r) => r.name === "Cable lateral raise")?.exerciseID, "upper-lateral");
  assertEqual(rows.find((r) => r.name === "Cable lateral raise")?.exerciseID, "push-lateral");
});

test("testTheExerciseItselfAndTodaysOthersAreLeftOut", () => {
  const left = SwapList.candidates(rows, { current: "upper-lateral", excluding: new Set(["incline-bench"]) });
  assertFalse(left.some((r) => r.name === "Cable lateral raise"));
  assertFalse(left.some((r) => r.name === "Incline bench press"));
  assertTrue(left.some((r) => r.name === "Flat bench press"));
  assertEqual(left.length, rows.length - 2);
});

test("testThePausedAndTheFlatBenchOfferEachOtherFirst", () => {
  const paused = SwapList.sections(rows, { current: "upper-paused-bench", group: "borst", excluding: new Set() });
  assertEqual(paused[0]?.group, "borst");
  assertEqual(paused[0]?.rows[0]?.name, "Flat bench press");
  assertFalse(paused.flatMap((s) => s.rows).some((r) => r.name === "Paused bench press"));

  const flat = SwapList.sections(rows, { current: "flat-bench", group: "borst", excluding: new Set() });
  assertEqual(flat[0]?.rows[0]?.name, "Paused bench press");
});

test("testTheOwnGroupComesFirstAndEveryCandidateIsListedOnce", () => {
  const sections = SwapList.sections(rows, { current: "pressdown", group: "armen", excluding: new Set() });
  assertEqual(sections.map((s) => s.group), ["armen", "borst", "rug", "schouders", "benen", "core"] as MuscleGroup[]);
  const listed = sections.flatMap((s) => s.rows).map((r) => r.exerciseID);
  assertEqual(listed.length, new Set(listed).size);
  assertEqual(listed.length, SwapList.candidates(rows, { current: "pressdown", excluding: new Set() }).length);
  assertFalse(sections.some((s) => s.rows.length === 0));
});

test("testTheClosestMatchesAreNotRepeatedButCanBeSearched", () => {
  const sections = SwapList.sections(rows, { current: "flat-bench", group: "borst", excluding: new Set(), listed: new Set(["incline-bench"]) });
  assertFalse(sections.flatMap((s) => s.rows).some((r) => r.exerciseID === "incline-bench"));
  const found = SwapList.search("incline", { in: rows, current: "flat-bench", excluding: new Set() });
  assertEqual(found[0]?.name, "Incline bench press");
  assertTrue(SwapList.search("bench", { in: rows, current: "flat-bench", excluding: new Set() }).every((r) => r.name !== "Flat bench press"));
});

test("testOwnExercisesAreThereToo", () => {
  const custom = CustomExercise.make({ name: "Landmine press", isCompound: true, muscleGroup: "schouders" });
  const withOwn = SwapList.rows({ sessions: [], custom: [custom] });
  const sections = SwapList.sections(withOwn, { current: "flat-bench", group: "borst", excluding: new Set() });
  assertTrue(sections.find((s) => s.group === "schouders")?.rows.some((r) => r.name === "Landmine press") ?? false);
});

test("testWithoutAGroupTheSixKeepTheirOrder", () => {
  const sections = SwapList.sections(rows, { current: "my-own-thing", group: undefined, excluding: new Set() });
  assertEqual(sections.map((s) => s.group), MuscleGroup.allCases);
});
