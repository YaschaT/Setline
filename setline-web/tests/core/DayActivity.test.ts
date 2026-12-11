// Port of ios/SetlineCore/Tests/SetlineCoreTests/DayActivityTests.swift.
import { describe, test } from "node:test";
import { assertEqual, assertNil, assertTrue } from "../helpers";
import { DayActivity, GeneralWarmup, HeartZone, RoutineClock } from "../../src/core/Domain/DayActivity";
import { LegacyAdapter } from "../../src/core/Legacy/LegacyAdapter";
import { LegacyState } from "../../src/core/Legacy/LegacyState";
import type { JSONValue } from "../../src/core/Legacy/JSONValue";
import { StateChange } from "../../src/core/Sync/StateChange";
import { StateMerge } from "../../src/core/Sync/StateMerge";

/** Cardio, stretching and warm-ups: what is kept, how it reads, the warm-up chosen for a workout, and the timer's clock. */
describe("DayActivityTests", () => {
  const now = LegacyAdapter.isoDate("2026-12-11T09:00:00.000Z")!;
  const json = (activity: DayActivity) => JSON.parse(JSON.stringify(activity)) as JSONValue;

  // MARK: Reading

  test("testAnInclineWalkSaysOnlyWhatWasSet", () => {
    const walk = DayActivity.make({ date: "2026-12-11", kind: "cardio", machine: "inclineWalk", minutes: 30, incline: 12, speed: 5, zone: 2 });
    assertEqual(DayActivity.summary(walk), "30 min · 12 % · 5 km/h · Zone 2");
    assertEqual(DayActivity.title(walk), "Incline walk");
    const bike = DayActivity.make({ date: "2026-12-11", kind: "cardio", machine: "bike", minutes: 20, level: 8 });
    assertEqual(DayActivity.summary(bike), "20 min · level 8");
    assertEqual(DayActivity.summary(DayActivity.make({ date: "2026-12-11", kind: "stretch", minutes: 15 })), "15 min");
    assertEqual(DayActivity.number(5.5), "5.5");
    assertEqual(DayActivity.number(12), "12");
  });

  test("testTheDayIsInTheOrderItWasDone", () => {
    const early = DayActivity.make({ id: "a", date: "2026-12-11", kind: "stretch", minutes: 10, loggedAt: now });
    const late = DayActivity.make({ id: "b", date: "2026-12-11", kind: "cardio", machine: "walk", minutes: 30, loggedAt: new Date(now.getTime() + 3_600_000) });
    const yesterday = DayActivity.make({ id: "c", date: "2026-12-10", kind: "stretch", minutes: 10, loggedAt: new Date(now.getTime() - 86_400_000) });
    const list = [late, yesterday, early];
    assertEqual(DayActivity.on(list, "2026-12-11").map((a) => a.id), ["a", "b"]);
    assertEqual(DayActivity.lastMachine(list, "walk")?.id, "b");
    assertEqual(DayActivity.lastKind(list, "stretch")?.id, "a", "the latest of the two stretches");
  });

  // MARK: Kept with the account

  test("testAddedChangedAndRemovedByIdLeavingTheRestAlone", () => {
    const walk = DayActivity.make({ id: "walk", date: "2026-12-11", kind: "cardio", machine: "inclineWalk", minutes: 30, incline: 12, speed: 5, zone: 2, loggedAt: now });
    const stretch = DayActivity.make({ id: "stretch", date: "2026-12-11", kind: "stretch", minutes: 15, link: "https://example.com/video", loggedAt: now });
    let state = LegacyState.make({ raw: { planMode: "personal" } });
    state = StateMerge.apply(
      [
        StateChange.make({ kind: "upsertDayActivity", value: json(walk) }, { createdAt: now }),
        StateChange.make({ kind: "upsertDayActivity", value: json(stretch) }, { createdAt: now }),
      ],
      { to: state, now },
    );
    assertEqual(LegacyAdapter.dayActivities({ from: state }).map((a) => a.id), ["stretch", "walk"], "newest first");

    const longer = { ...walk, minutes: 45 };
    state = StateMerge.apply(
      [
        StateChange.make({ kind: "upsertDayActivity", value: json(longer) }, { createdAt: now }),
        StateChange.make({ kind: "removeDayActivity", id: "stretch" }, { createdAt: now }),
      ],
      { to: state, now },
    );
    assertEqual(LegacyAdapter.dayActivities({ from: state }), [longer]);
    assertEqual(LegacyState.get(state, "planMode"), "personal");
  });

  test("testAChangeSurvivesTheTripThroughTheDevice", () => {
    const walk = DayActivity.make({ id: "walk", date: "2026-12-11", kind: "cardio", machine: "inclineWalk", minutes: 30, loggedAt: now });
    const changes = [
      StateChange.make({ kind: "upsertDayActivity", value: json(walk) }, { createdAt: now }),
      StateChange.make({ kind: "removeDayActivity", id: "walk" }, { createdAt: now }),
    ];
    const back = changes.map((change) => StateChange.decode(JSON.parse(JSON.stringify(StateChange.encode(change)))));
    assertEqual(back.map((c) => c.kind), changes.map((c) => c.kind));
  });

  test("testThePhonesShapeReadsTheSame", () => {
    // What Swift's encoder writes: absent optionals are left out, numbers stay numbers.
    const activity = DayActivity.decode({ id: "w1", date: "2026-12-11", kind: "cardio", machine: "inclineWalk", minutes: 30, incline: 12, speed: 5, zone: 2, loggedAt: 1797000000.25 });
    assertEqual(activity?.machine, "inclineWalk");
    assertEqual(activity ? DayActivity.summary(activity) : "", "30 min · 12 % · 5 km/h · Zone 2");
    assertNil(DayActivity.decode({ id: "x", date: "2026-12-11", kind: "yoga", minutes: 10, loggedAt: 0 }));
  });

  // MARK: Heart-rate zones

  test("testZoneTwoAtThirty", () => {
    assertEqual(HeartZone.maxHeartRate(30), 187);
    assertEqual(HeartZone.range(2, 30), { low: 112, high: 131 });
    assertEqual(HeartZone.range(5, 30), { low: 168, high: 187 });
  });

  // MARK: The warm-up

  test("testABenchDayWarmsUpTheShoulders", () => {
    const warmup = GeneralWarmup.make(["flat-bench", "incline-bench", "db-lateral", "pressdown"]);
    assertEqual(warmup.moves[0].id, "easy-cardio");
    assertEqual(warmup.moves.slice(1).map((m) => m.id), ["band-pull-apart", "band-external-rotation", "scap-push-up", "arm-circles"]);
  });

  test("testALegDayWarmsUpTheHips", () => {
    const warmup = GeneralWarmup.make(["back-squat", "rdl", "leg-press", "lying-curl"]);
    assertEqual(warmup.moves.slice(1).map((m) => m.id), ["leg-swings", "glute-bridge", "bodyweight-squat", "band-lateral-walk"]);
  });

  test("testAnUpperDayMixesPushAndPull", () => {
    const warmup = GeneralWarmup.make(["flat-bench", "barbell-row", "overhead-press", "lat-pulldown"]);
    const ids = new Set(warmup.moves.map((m) => m.id));
    assertTrue(ids.has("band-pull-apart"));
    assertTrue(ids.has("band-face-pull"));
    assertEqual(warmup.moves.length, 5);
    assertEqual(ids.size, 5, "no move twice");
  });

  test("testExercisesItDoesNotKnowGetAFullBodyWarmup", () => {
    const warmup = GeneralWarmup.make(["custom-thing"]);
    assertEqual(warmup.moves.length, 5);
    const minutes = GeneralWarmup.minutes(warmup);
    assertTrue(minutes >= 5 && minutes <= 8);
  });

  // MARK: The timer

  test("testTheClockLandsOnTheRightStepAfterSleeping", () => {
    const steps = [180, 40, 50];
    assertEqual(RoutineClock.position(steps, 0)?.index, 0);
    assertEqual(RoutineClock.position(steps, 200)?.index, 1);
    assertEqual(RoutineClock.position(steps, 200)?.remaining, 20);
    assertEqual(RoutineClock.position(steps, 230)?.index, 2);
    assertNil(RoutineClock.position(steps, 270));
    assertEqual(RoutineClock.start(2, steps), 220);
    assertEqual(RoutineClock.label(245), "4:05");
    assertEqual(RoutineClock.label(0.2), "0:01");
  });
});
