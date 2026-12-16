import XCTest
@testable import SetlineCore

/// The swap sheet's "All exercises": everything that can stand in, past the
/// closest matches.
final class SwapListTests: XCTestCase {

    private func session(_ day: Int, _ id: String, _ name: String) -> TrainingSession {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Brussels")!
        return TrainingSession(
            id: "s-\(day)",
            date: calendar.date(from: DateComponents(year: 2026, month: 11, day: day, hour: 18))!,
            dayID: "upper",
            dayLabel: "Upper",
            completion: 100,
            results: [ExerciseResult(exerciseID: id, name: name, sets: [LoggedSet(index: 0, weightKg: 20, reps: 12)])]
        )
    }

    private let rows = SwapList.rows(sessions: [])

    func testEveryExerciseIsOfferedOncePerName() {
        let names = rows.map { $0.name.lowercased() }
        XCTAssertEqual(names.count, Set(names).count)
        XCTAssertEqual(names.filter { $0 == "cable lateral raise" }.count, 1)
        // The paused bench shares the flat bench's history, but it is a
        // different lift to choose.
        XCTAssertTrue(names.contains("flat bench press"))
        XCTAssertTrue(names.contains("paused bench press"))
        XCTAssertGreaterThan(rows.count, 60)
    }

    func testTheVersionTrainedLastStandsForItsName() {
        let trained = SwapList.rows(sessions: [session(10, "upper-lateral", "Cable lateral raise")])
        XCTAssertEqual(trained.first { $0.name == "Cable lateral raise" }?.exerciseID, "upper-lateral")
        XCTAssertEqual(rows.first { $0.name == "Cable lateral raise" }?.exerciseID, "push-lateral")
    }

    func testTheExerciseItselfAndTodaysOthersAreLeftOut() {
        let left = SwapList.candidates(rows, current: "upper-lateral", excluding: ["incline-bench"])
        XCTAssertFalse(left.contains { $0.name == "Cable lateral raise" })
        XCTAssertFalse(left.contains { $0.name == "Incline bench press" })
        XCTAssertTrue(left.contains { $0.name == "Flat bench press" })
        XCTAssertEqual(left.count, rows.count - 2)
    }

    func testThePausedAndTheFlatBenchOfferEachOtherFirst() {
        let paused = SwapList.sections(rows, current: "upper-paused-bench", group: .borst, excluding: [])
        XCTAssertEqual(paused.first?.group, .borst)
        XCTAssertEqual(paused.first?.rows.first?.name, "Flat bench press")
        XCTAssertFalse(paused.flatMap(\.rows).contains { $0.name == "Paused bench press" })

        let flat = SwapList.sections(rows, current: "flat-bench", group: .borst, excluding: [])
        XCTAssertEqual(flat.first?.rows.first?.name, "Paused bench press")
    }

    func testTheOwnGroupComesFirstAndEveryCandidateIsListedOnce() {
        let sections = SwapList.sections(rows, current: "pressdown", group: .armen, excluding: [])
        XCTAssertEqual(sections.map(\.group), [.armen, .borst, .rug, .schouders, .benen, .core])
        let listed = sections.flatMap(\.rows).map(\.exerciseID)
        XCTAssertEqual(listed.count, Set(listed).count)
        XCTAssertEqual(listed.count, SwapList.candidates(rows, current: "pressdown", excluding: []).count)
        XCTAssertFalse(sections.contains { $0.rows.isEmpty })
    }

    func testTheClosestMatchesAreNotRepeatedButCanBeSearched() {
        let sections = SwapList.sections(rows, current: "flat-bench", group: .borst, excluding: [], listed: ["incline-bench"])
        XCTAssertFalse(sections.flatMap(\.rows).contains { $0.exerciseID == "incline-bench" })
        let found = SwapList.search("incline", in: rows, current: "flat-bench", excluding: [])
        XCTAssertEqual(found.first?.name, "Incline bench press")
        XCTAssertTrue(SwapList.search("bench", in: rows, current: "flat-bench", excluding: []).allSatisfy { $0.name != "Flat bench press" })
    }

    func testOwnExercisesAreThereToo() {
        let custom = CustomExercise(name: "Landmine press", isCompound: true, muscleGroup: .schouders)
        let withOwn = SwapList.rows(sessions: [], custom: [custom])
        let sections = SwapList.sections(withOwn, current: "flat-bench", group: .borst, excluding: [])
        XCTAssertTrue(sections.first { $0.group == .schouders }?.rows.contains { $0.name == "Landmine press" } ?? false)
    }

    func testWithoutAGroupTheSixKeepTheirOrder() {
        let sections = SwapList.sections(rows, current: "my-own-thing", group: nil, excluding: [])
        XCTAssertEqual(sections.map(\.group), MuscleGroup.allCases)
    }
}
