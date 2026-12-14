import XCTest
@testable import SetlineCore

/// Cardio and stretching planned ahead: which dates a plan is on, how a
/// logged activity ticks it off, and how it is kept with the account.
final class ActivityPlanTests: XCTestCase {

    private let now = LegacyAdapter.isoDate("2026-12-11T09:00:00.000Z")!
    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }

    // 2026-12-11 is a Friday.
    private func walk(weekly: Bool, id: String = "walk") -> ActivityPlan {
        ActivityPlan(id: id, date: "2026-12-11", weekly: weekly, kind: .cardio, machine: .inclineWalk,
                     minutes: 30, incline: 12, speed: 5, zone: 2, createdAt: now)
    }

    // MARK: Which dates

    func testAOneOffIsOnItsOwnDateOnly() {
        let plan = walk(weekly: false)
        XCTAssertTrue(plan.applies(on: "2026-12-11", calendar: calendar))
        XCTAssertFalse(plan.applies(on: "2026-12-18", calendar: calendar))
    }

    func testAWeeklyPlanIsOnTheSameWeekdayFromItsFirstDateOn() {
        let plan = walk(weekly: true)
        XCTAssertTrue(plan.applies(on: "2026-12-18", calendar: calendar), "the next Friday")
        XCTAssertTrue(plan.applies(on: "2027-01-01", calendar: calendar), "into the new year")
        XCTAssertFalse(plan.applies(on: "2026-12-12", calendar: calendar), "a Saturday")
        XCTAssertFalse(plan.applies(on: "2026-12-04", calendar: calendar), "the Friday before it was made")
    }

    func testASkippedDateIsLeftOutAndTheRestStay() {
        let plan = walk(weekly: true).skipping("2026-12-18")
        XCTAssertFalse(plan.applies(on: "2026-12-18", calendar: calendar))
        XCTAssertTrue(plan.applies(on: "2026-12-25", calendar: calendar))
        XCTAssertEqual(plan.skipping("2026-12-18").skips, ["2026-12-18"], "skipping twice keeps one")
    }

    func testItsOwnFirstDateCanBeSkippedToo() {
        let plan = walk(weekly: true).skipping("2026-12-11")
        XCTAssertFalse(plan.applies(on: "2026-12-11", calendar: calendar))
        XCTAssertTrue(plan.applies(on: "2026-12-18", calendar: calendar))
    }

    func testItLogsWithItsOwnSettings() {
        let activity = walk(weekly: true).activity(on: "2026-12-18")
        XCTAssertEqual(activity.date, "2026-12-18")
        XCTAssertEqual(activity.planID, "walk")
        XCTAssertEqual(activity.summary, "30 min · 12 % · 5 km/h · Zone 2")
    }

    // MARK: Done

    func testWhatWasStartedFromThePlanTicksItOff() {
        let stretch = ActivityPlan(id: "stretch", date: "2026-12-11", weekly: true, kind: .stretch, minutes: 15,
                                   createdAt: now.addingTimeInterval(60))
        var logged = walk(weekly: true).activity(on: "2026-12-11")
        logged.minutes = 25
        let day = ActivityPlan.onDay("2026-12-11", plans: [stretch, walk(weekly: true)], activities: [logged],
                                     calendar: calendar)
        XCTAssertEqual(day.map(\.plan.id), ["walk", "stretch"], "in the order they were planned")
        XCTAssertEqual(day.first?.done?.minutes, 25)
        XCTAssertNil(day.last?.done)
    }

    func testTheSameKindLoggedFromTheCardCountsToo() {
        let bike = DayActivity(date: "2026-12-18", kind: .cardio, machine: .bike, minutes: 20, level: 8, loggedAt: now)
        let incline = DayActivity(date: "2026-12-18", kind: .cardio, machine: .inclineWalk, minutes: 30, loggedAt: now)
        let onBike = ActivityPlan.onDay("2026-12-18", plans: [walk(weekly: true)], activities: [bike], calendar: calendar)
        XCTAssertNil(onBike.first?.done, "a bike ride isn't the incline walk")
        let walked = ActivityPlan.onDay("2026-12-18", plans: [walk(weekly: true)], activities: [incline], calendar: calendar)
        XCTAssertNotNil(walked.first?.done)
    }

    func testOneActivityTicksOffOnePlan() {
        let first = ActivityPlan(id: "a", date: "2026-12-11", weekly: false, kind: .stretch, minutes: 10, createdAt: now)
        let second = ActivityPlan(id: "b", date: "2026-12-11", weekly: false, kind: .stretch, minutes: 10,
                                  createdAt: now.addingTimeInterval(60))
        let stretched = DayActivity(date: "2026-12-11", kind: .stretch, minutes: 10, loggedAt: now)
        let day = ActivityPlan.onDay("2026-12-11", plans: [first, second], activities: [stretched], calendar: calendar)
        XCTAssertEqual(day.map { $0.done != nil }, [true, false])
    }

    // MARK: What kind of day

    func testADayWithCardioIsACardioDayEvenWithStretchingToo() {
        let stretch = ActivityPlan(id: "s", date: "2026-12-11", weekly: true, kind: .stretch, minutes: 15, createdAt: now)
        let day = ActivityPlan.extras(on: "2026-12-18", today: "2026-12-12", plans: [stretch, walk(weekly: true)],
                                      activities: [], calendar: calendar)
        XCTAssertEqual(day.kind, .cardio)
        XCTAssertEqual(day.title, "Cardio")
        XCTAssertEqual(day.symbol, "figure.walk")
        XCTAssertFalse(day.isDone)
        let stretching = ActivityPlan.extras(on: "2026-12-18", today: "2026-12-12", plans: [stretch],
                                             activities: [], calendar: calendar)
        XCTAssertEqual(stretching.title, "Stretching")
    }

    func testADayGoneByCountsOnlyWhatWasLogged() {
        let plans = [walk(weekly: true)]
        XCTAssertTrue(ActivityPlan.extras(on: "2026-12-11", today: "2026-12-12", plans: plans, activities: [],
                                          calendar: calendar).isEmpty, "planned, not done: nothing to show")
        let stretched = DayActivity(date: "2026-12-11", kind: .stretch, minutes: 10, loggedAt: now)
        let day = ActivityPlan.extras(on: "2026-12-11", today: "2026-12-12", plans: plans, activities: [stretched],
                                      calendar: calendar)
        XCTAssertEqual(day.kind, .stretch)
        XCTAssertTrue(day.isDone)
        XCTAssertEqual(day.parts, ["Stretching 10 min"])
    }

    func testAWarmUpBelongsToItsWorkout() {
        let warmup = DayActivity(date: "2026-12-11", kind: .warmup, minutes: 6, loggedAt: now)
        XCTAssertNil(ActivityPlan.extras(on: "2026-12-11", today: "2026-12-11", plans: [], activities: [warmup],
                                         calendar: calendar).kind)
    }

    func testWhatIsDoneComesFirstAndTheDayIsDoneOnceNothingIsLeft() {
        let stretch = ActivityPlan(id: "s", date: "2026-12-11", weekly: false, kind: .stretch, minutes: 15,
                                   createdAt: now.addingTimeInterval(60))
        let walked = walk(weekly: false).activity(on: "2026-12-11")
        let day = ActivityPlan.extras(on: "2026-12-11", today: "2026-12-11", plans: [walk(weekly: false), stretch],
                                      activities: [walked], calendar: calendar)
        XCTAssertEqual(day.parts, ["Incline walk 30 min", "Stretching 15 min"])
        XCTAssertFalse(day.isDone)
        let both = ActivityPlan.extras(on: "2026-12-11", today: "2026-12-11", plans: [walk(weekly: false)],
                                       activities: [walked], calendar: calendar)
        XCTAssertTrue(both.isDone)
    }

    // MARK: Kept with the account

    func testAddedChangedAndRemovedByIdLeavingTheRestAlone() throws {
        let stretch = ActivityPlan(id: "stretch", date: "2026-12-13", weekly: true, kind: .stretch, minutes: 15,
                                   link: "https://example.com/video", createdAt: now)
        var state = LegacyState(raw: ["planMode": .string("personal")])
        state = StateMerge.apply([
            StateChange(.upsertActivityPlan(try XCTUnwrap(LegacyAdapter.jsonValue(walk(weekly: true)))), createdAt: now),
            StateChange(.upsertActivityPlan(try XCTUnwrap(LegacyAdapter.jsonValue(stretch))), createdAt: now),
        ], to: state, now: now)
        XCTAssertEqual(LegacyAdapter.activityPlans(from: state).map(\.id), ["stretch", "walk"], "newest first")

        let skipped = walk(weekly: true).skipping("2026-12-18")
        state = StateMerge.apply([
            StateChange(.upsertActivityPlan(try XCTUnwrap(LegacyAdapter.jsonValue(skipped))), createdAt: now),
            StateChange(.removeActivityPlan(id: "stretch"), createdAt: now),
        ], to: state, now: now)
        XCTAssertEqual(LegacyAdapter.activityPlans(from: state), [skipped])
        XCTAssertEqual(state["planMode"], .string("personal"))
    }

    func testAChangeSurvivesTheTripThroughTheDevice() throws {
        let change = StateChange(.upsertActivityPlan(try XCTUnwrap(LegacyAdapter.jsonValue(walk(weekly: true)))),
                                 createdAt: now)
        let data = try StateChange.encoder.encode([change, StateChange(.removeActivityPlan(id: "walk"), createdAt: now)])
        let back = try StateChange.decoder.decode([StateChange].self, from: data)
        XCTAssertEqual(back.map(\.kind), [change.kind, .removeActivityPlan(id: "walk")])
    }

    func testTheWebsShapeReadsTheSame() throws {
        let value = try JSONValue(jsonText: Data("""
        {"id":"p1","date":"2026-12-13","weekly":true,"skips":["2026-12-20"],"kind":"stretch","minutes":15,
         "link":"https://example.com/video","createdAt":1797000000}
        """.utf8))
        let plan: ActivityPlan? = LegacyAdapter.decodeValue(value)
        XCTAssertEqual(plan?.kind, .stretch)
        XCTAssertEqual(plan?.applies(on: "2026-12-27", calendar: calendar), true)
        XCTAssertEqual(plan?.applies(on: "2026-12-20", calendar: calendar), false)

        let logged = try JSONValue(jsonText: Data("""
        {"id":"a1","date":"2026-12-13","kind":"stretch","minutes":15,"planID":"p1","loggedAt":1797000000}
        """.utf8))
        let activity: DayActivity? = LegacyAdapter.decodeValue(logged)
        XCTAssertEqual(activity?.planID, "p1")
    }
}
