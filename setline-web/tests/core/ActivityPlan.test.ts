// Port of ios/SetlineCore/Tests/SetlineCoreTests/ActivityPlanTests.swift.
import { describe, test } from "node:test";
import { assertEqual, assertNil, assertTrue } from "../helpers";
import { ActivityPlan, DayExtras } from "../../src/core/Domain/ActivityPlan";
import { DayActivity } from "../../src/core/Domain/DayActivity";
import { LegacyAdapter } from "../../src/core/Legacy/LegacyAdapter";
import { LegacyState } from "../../src/core/Legacy/LegacyState";
import type { JSONValue } from "../../src/core/Legacy/JSONValue";
import { StateChange } from "../../src/core/Sync/StateChange";
import { StateMerge } from "../../src/core/Sync/StateMerge";

/** Cardio and stretching planned ahead: which dates a plan is on, how a logged activity ticks it off, and how it is kept with the account. */
describe("ActivityPlanTests", () => {
  const now = LegacyAdapter.isoDate("2026-12-11T09:00:00.000Z")!;
  const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as JSONValue;
  const later = (seconds: number) => new Date(now.getTime() + seconds * 1000);

  // 2026-12-11 is a Friday.
  const walk = (weekly: boolean, id = "walk") =>
    ActivityPlan.make({ id, date: "2026-12-11", weekly, kind: "cardio", machine: "inclineWalk", minutes: 30, incline: 12, speed: 5, zone: 2, createdAt: now });

  // MARK: Which dates

  test("testAOneOffIsOnItsOwnDateOnly", () => {
    assertTrue(ActivityPlan.applies(walk(false), "2026-12-11"));
    assertTrue(!ActivityPlan.applies(walk(false), "2026-12-18"));
  });

  test("testAWeeklyPlanIsOnTheSameWeekdayFromItsFirstDateOn", () => {
    const plan = walk(true);
    assertTrue(ActivityPlan.applies(plan, "2026-12-18"), "the next Friday");
    assertTrue(ActivityPlan.applies(plan, "2027-01-01"), "into the new year");
    assertTrue(!ActivityPlan.applies(plan, "2026-12-12"), "a Saturday");
    assertTrue(!ActivityPlan.applies(plan, "2026-12-04"), "the Friday before it was made");
  });

  test("testASkippedDateIsLeftOutAndTheRestStay", () => {
    const plan = ActivityPlan.skipping(walk(true), "2026-12-18");
    assertTrue(!ActivityPlan.applies(plan, "2026-12-18"));
    assertTrue(ActivityPlan.applies(plan, "2026-12-25"));
    assertEqual(ActivityPlan.skipping(plan, "2026-12-18").skips, ["2026-12-18"], "skipping twice keeps one");
  });

  test("testItsOwnFirstDateCanBeSkippedToo", () => {
    const plan = ActivityPlan.skipping(walk(true), "2026-12-11");
    assertTrue(!ActivityPlan.applies(plan, "2026-12-11"));
    assertTrue(ActivityPlan.applies(plan, "2026-12-18"));
  });

  test("testItLogsWithItsOwnSettings", () => {
    const activity = ActivityPlan.activity(walk(true), "2026-12-18");
    assertEqual(activity.date, "2026-12-18");
    assertEqual(activity.planID, "walk");
    assertEqual(DayActivity.summary(activity), "30 min · 12 % · 5 km/h · Zone 2");
  });

  // MARK: Done

  test("testWhatWasStartedFromThePlanTicksItOff", () => {
    const stretch = ActivityPlan.make({ id: "stretch", date: "2026-12-11", weekly: true, kind: "stretch", minutes: 15, createdAt: later(60) });
    const logged = { ...ActivityPlan.activity(walk(true), "2026-12-11"), minutes: 25 };
    const day = ActivityPlan.onDay("2026-12-11", [stretch, walk(true)], [logged]);
    assertEqual(day.map((d) => d.plan.id), ["walk", "stretch"], "in the order they were planned");
    assertEqual(day[0].done?.minutes, 25);
    assertNil(day[1].done);
  });

  test("testTheSameKindLoggedFromTheCardCountsToo", () => {
    const bike = DayActivity.make({ date: "2026-12-18", kind: "cardio", machine: "bike", minutes: 20, level: 8, loggedAt: now });
    const incline = DayActivity.make({ date: "2026-12-18", kind: "cardio", machine: "inclineWalk", minutes: 30, loggedAt: now });
    assertNil(ActivityPlan.onDay("2026-12-18", [walk(true)], [bike])[0].done, "a bike ride isn't the incline walk");
    assertTrue(ActivityPlan.onDay("2026-12-18", [walk(true)], [incline])[0].done !== undefined);
  });

  test("testOneActivityTicksOffOnePlan", () => {
    const first = ActivityPlan.make({ id: "a", date: "2026-12-11", weekly: false, kind: "stretch", minutes: 10, createdAt: now });
    const second = ActivityPlan.make({ id: "b", date: "2026-12-11", weekly: false, kind: "stretch", minutes: 10, createdAt: later(60) });
    const stretched = DayActivity.make({ date: "2026-12-11", kind: "stretch", minutes: 10, loggedAt: now });
    const day = ActivityPlan.onDay("2026-12-11", [first, second], [stretched]);
    assertEqual(day.map((d) => d.done !== undefined), [true, false]);
  });

  // MARK: What kind of day

  test("testADayWithCardioIsACardioDayEvenWithStretchingToo", () => {
    const stretch = ActivityPlan.make({ id: "s", date: "2026-12-11", weekly: true, kind: "stretch", minutes: 15, createdAt: now });
    const day = ActivityPlan.extras("2026-12-18", "2026-12-12", [stretch, walk(true)], []);
    assertEqual(DayExtras.kind(day), "cardio");
    assertEqual(DayExtras.title(day), "Cardio");
    assertEqual(DayExtras.figure(day)?.machine, "inclineWalk");
    assertTrue(!DayExtras.isDone(day));
    const stretching = ActivityPlan.extras("2026-12-18", "2026-12-12", [stretch], []);
    assertEqual(DayExtras.title(stretching), "Stretching");
  });

  test("testADayGoneByCountsOnlyWhatWasLogged", () => {
    const plans = [walk(true)];
    assertTrue(DayExtras.isEmpty(ActivityPlan.extras("2026-12-11", "2026-12-12", plans, [])), "planned, not done: nothing to show");
    const stretched = DayActivity.make({ date: "2026-12-11", kind: "stretch", minutes: 10, loggedAt: now });
    const day = ActivityPlan.extras("2026-12-11", "2026-12-12", plans, [stretched]);
    assertEqual(DayExtras.kind(day), "stretch");
    assertTrue(DayExtras.isDone(day));
    assertEqual(DayExtras.parts(day), ["Stretching 10 min"]);
  });

  test("testAWarmUpBelongsToItsWorkout", () => {
    const warmup = DayActivity.make({ date: "2026-12-11", kind: "warmup", minutes: 6, loggedAt: now });
    assertNil(DayExtras.kind(ActivityPlan.extras("2026-12-11", "2026-12-11", [], [warmup])));
  });

  test("testWhatIsDoneComesFirstAndTheDayIsDoneOnceNothingIsLeft", () => {
    const stretch = ActivityPlan.make({ id: "s", date: "2026-12-11", weekly: false, kind: "stretch", minutes: 15, createdAt: later(60) });
    const walked = ActivityPlan.activity(walk(false), "2026-12-11");
    const day = ActivityPlan.extras("2026-12-11", "2026-12-11", [walk(false), stretch], [walked]);
    assertEqual(DayExtras.parts(day), ["Incline walk 30 min", "Stretching 15 min"]);
    assertTrue(!DayExtras.isDone(day));
    const both = ActivityPlan.extras("2026-12-11", "2026-12-11", [walk(false)], [walked]);
    assertTrue(DayExtras.isDone(both));
  });

  // MARK: Kept with the account

  test("testAddedChangedAndRemovedByIdLeavingTheRestAlone", () => {
    const stretch = ActivityPlan.make({ id: "stretch", date: "2026-12-13", weekly: true, kind: "stretch", minutes: 15, link: "https://example.com/video", createdAt: now });
    let state = LegacyState.make({ raw: { planMode: "personal" } });
    state = StateMerge.apply(
      [
        StateChange.make({ kind: "upsertActivityPlan", value: json(walk(true)) }, { createdAt: now }),
        StateChange.make({ kind: "upsertActivityPlan", value: json(stretch) }, { createdAt: now }),
      ],
      { to: state, now },
    );
    assertEqual(LegacyAdapter.activityPlans({ from: state }).map((p) => p.id), ["stretch", "walk"], "newest first");

    const skipped = ActivityPlan.skipping(walk(true), "2026-12-18");
    state = StateMerge.apply(
      [
        StateChange.make({ kind: "upsertActivityPlan", value: json(skipped) }, { createdAt: now }),
        StateChange.make({ kind: "removeActivityPlan", id: "stretch" }, { createdAt: now }),
      ],
      { to: state, now },
    );
    assertEqual(LegacyAdapter.activityPlans({ from: state }), [skipped]);
    assertEqual(LegacyState.get(state, "planMode"), "personal");
  });

  test("testAChangeSurvivesTheTripThroughTheDevice", () => {
    const changes = [
      StateChange.make({ kind: "upsertActivityPlan", value: json(walk(true)) }, { createdAt: now }),
      StateChange.make({ kind: "removeActivityPlan", id: "walk" }, { createdAt: now }),
    ];
    const back = changes.map((change) => StateChange.decode(JSON.parse(JSON.stringify(StateChange.encode(change)))));
    assertEqual(back.map((c) => c.kind), changes.map((c) => c.kind));
  });

  test("testThePhonesShapeReadsTheSame", () => {
    // What the phone writes, which the Swift test reads too.
    const plan = ActivityPlan.decode({
      id: "p1", date: "2026-12-13", weekly: true, skips: ["2026-12-20"], kind: "stretch", minutes: 15,
      link: "https://example.com/video", createdAt: 1797000000,
    });
    assertEqual(plan?.kind, "stretch");
    assertEqual(plan && ActivityPlan.applies(plan, "2026-12-27"), true);
    assertEqual(plan && ActivityPlan.applies(plan, "2026-12-20"), false);
    const logged = DayActivity.decode({ id: "a1", date: "2026-12-13", kind: "stretch", minutes: 15, planID: "p1", loggedAt: 1797000000 });
    assertEqual(logged?.planID, "p1");
  });
});
