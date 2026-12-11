import XCTest
@testable import SetlineCore

/// Cardio, stretching and warm-ups: what is kept, how it reads, the warm-up
/// chosen for a workout, and the timer's clock.
final class DayActivityTests: XCTestCase {

    private let now = LegacyAdapter.isoDate("2026-12-11T09:00:00.000Z")!

    // MARK: Reading

    func testAnInclineWalkSaysOnlyWhatWasSet() {
        let walk = DayActivity(date: "2026-12-11", kind: .cardio, machine: .inclineWalk, minutes: 30,
                               incline: 12, speed: 5, zone: 2)
        XCTAssertEqual(walk.summary, "30 min · 12 % · 5 km/h · Zone 2")
        XCTAssertEqual(walk.title, "Incline walk")

        let bike = DayActivity(date: "2026-12-11", kind: .cardio, machine: .bike, minutes: 20, level: 8)
        XCTAssertEqual(bike.summary, "20 min · level 8")

        let stretch = DayActivity(date: "2026-12-11", kind: .stretch, minutes: 15)
        XCTAssertEqual(stretch.summary, "15 min")
        XCTAssertEqual(DayActivity.number(5.5), "5.5")
        XCTAssertEqual(DayActivity.number(12.0), "12")
    }

    func testTheDayIsInTheOrderItWasDone() {
        let early = DayActivity(id: "a", date: "2026-12-11", kind: .stretch, minutes: 10, loggedAt: now)
        let late = DayActivity(id: "b", date: "2026-12-11", kind: .cardio, machine: .walk, minutes: 30,
                               loggedAt: now.addingTimeInterval(3600))
        let yesterday = DayActivity(id: "c", date: "2026-12-10", kind: .stretch, minutes: 10,
                                    loggedAt: now.addingTimeInterval(-86_400))
        let list = [late, yesterday, early]
        XCTAssertEqual(list.on("2026-12-11").map(\.id), ["a", "b"])
        XCTAssertEqual(list.last(.walk)?.id, "b")
        XCTAssertEqual(list.last(.stretch)?.id, "a", "the latest of the two stretches")
    }

    // MARK: Kept with the account

    func testAddedChangedAndRemovedByIdLeavingTheRestAlone() throws {
        let walk = DayActivity(id: "walk", date: "2026-12-11", kind: .cardio, machine: .inclineWalk, minutes: 30,
                               incline: 12, speed: 5, zone: 2, loggedAt: now)
        let stretch = DayActivity(id: "stretch", date: "2026-12-11", kind: .stretch, minutes: 15,
                                  link: "https://example.com/video", loggedAt: now)
        var state = LegacyState(raw: ["planMode": .string("personal")])
        state = StateMerge.apply([
            StateChange(.upsertDayActivity(try XCTUnwrap(LegacyAdapter.jsonValue(walk))), createdAt: now),
            StateChange(.upsertDayActivity(try XCTUnwrap(LegacyAdapter.jsonValue(stretch))), createdAt: now),
        ], to: state, now: now)
        XCTAssertEqual(LegacyAdapter.dayActivities(from: state).map(\.id), ["stretch", "walk"], "newest first")

        var longer = walk
        longer.minutes = 45
        state = StateMerge.apply([
            StateChange(.upsertDayActivity(try XCTUnwrap(LegacyAdapter.jsonValue(longer))), createdAt: now),
            StateChange(.removeDayActivity(id: "stretch"), createdAt: now),
        ], to: state, now: now)
        XCTAssertEqual(LegacyAdapter.dayActivities(from: state), [longer])
        XCTAssertEqual(state["planMode"], .string("personal"))
    }

    func testAChangeSurvivesTheTripThroughTheDevice() throws {
        let walk = DayActivity(id: "walk", date: "2026-12-11", kind: .cardio, machine: .inclineWalk, minutes: 30,
                               incline: 12, speed: 5, zone: 2, loggedAt: now)
        let change = StateChange(.upsertDayActivity(try XCTUnwrap(LegacyAdapter.jsonValue(walk))), createdAt: now)
        let data = try StateChange.encoder.encode([change, StateChange(.removeDayActivity(id: "walk"), createdAt: now)])
        let back = try StateChange.decoder.decode([StateChange].self, from: data)
        XCTAssertEqual(back.map(\.kind), [change.kind, .removeDayActivity(id: "walk")])
    }

    func testTheWebsShapeReadsTheSame() throws {
        // What the web writes: plain numbers, no field it did not set.
        let value = try JSONValue(jsonText: Data("""
        {"id":"w1","date":"2026-12-11","kind":"cardio","machine":"inclineWalk","minutes":30,
         "incline":12,"speed":5,"zone":2,"loggedAt":1797000000}
        """.utf8))
        let activity: DayActivity? = LegacyAdapter.decodeValue(value)
        XCTAssertEqual(activity?.machine, .inclineWalk)
        XCTAssertEqual(activity?.summary, "30 min · 12 % · 5 km/h · Zone 2")
    }

    // MARK: Heart-rate zones

    func testZoneTwoAtThirty() {
        XCTAssertEqual(HeartZone.maxHeartRate(age: 30), 187)
        XCTAssertEqual(HeartZone.range(zone: 2, age: 30), 112...131)
        XCTAssertEqual(HeartZone.range(zone: 5, age: 30), 168...187)
    }

    // MARK: The warm-up

    func testABenchDayWarmsUpTheShoulders() {
        let warmup = GeneralWarmup.make(exerciseIDs: ["flat-bench", "incline-bench", "db-lateral", "pressdown"])
        XCTAssertEqual(warmup.moves.first?.id, "easy-cardio")
        XCTAssertEqual(warmup.moves.dropFirst().map(\.id),
                       ["band-pull-apart", "band-external-rotation", "scap-push-up", "arm-circles"])
    }

    func testALegDayWarmsUpTheHips() {
        let warmup = GeneralWarmup.make(exerciseIDs: ["back-squat", "rdl", "leg-press", "lying-curl"])
        XCTAssertEqual(warmup.moves.dropFirst().map(\.id),
                       ["leg-swings", "glute-bridge", "bodyweight-squat", "band-lateral-walk"])
    }

    func testAnUpperDayMixesPushAndPull() {
        let warmup = GeneralWarmup.make(exerciseIDs: ["flat-bench", "barbell-row", "overhead-press", "lat-pulldown"])
        let ids = Set(warmup.moves.map(\.id))
        XCTAssertTrue(ids.contains("band-pull-apart"))
        XCTAssertTrue(ids.contains("band-face-pull"))
        XCTAssertEqual(warmup.moves.count, 5)
        XCTAssertEqual(Set(warmup.moves.map(\.id)).count, 5, "no move twice")
    }

    func testExercisesItDoesNotKnowGetAFullBodyWarmup() {
        let warmup = GeneralWarmup.make(exerciseIDs: ["custom-thing"])
        XCTAssertEqual(warmup.moves.count, 5)
        XCTAssertTrue((5...8).contains(warmup.minutes))
    }

    // MARK: The timer

    func testTheClockLandsOnTheRightStepAfterSleeping() {
        let steps = [180, 40, 50]
        XCTAssertEqual(RoutineClock.position(durations: steps, elapsed: 0)?.index, 0)
        XCTAssertEqual(RoutineClock.position(durations: steps, elapsed: 200)?.index, 1)
        XCTAssertEqual(RoutineClock.position(durations: steps, elapsed: 200)?.remaining, 20)
        XCTAssertEqual(RoutineClock.position(durations: steps, elapsed: 230)?.index, 2)
        XCTAssertNil(RoutineClock.position(durations: steps, elapsed: 270))
        XCTAssertEqual(RoutineClock.start(of: 2, durations: steps), 220)
        XCTAssertEqual(RoutineClock.label(245), "4:05")
        XCTAssertEqual(RoutineClock.label(0.2), "0:01")
    }
}
