import XCTest
@testable import SetlineCore

final class ExerciseSuggestionsTests: XCTestCase {
    private let rows = ExercisePicker.rows(sessions: [])

    private func ids(_ rows: [ExercisePicker.Row]) -> [String] { rows.map(\.exerciseID) }

    private func source(_ id: String, _ name: String) -> ExerciseSuggestions.Source {
        ExerciseSuggestions.Source(exerciseID: id, name: name)
    }

    /// A Monday, which the default week makes a Push day.
    private let monday = Schedule.date(fromKey: "2026-11-30")!

    private func session(dayID: String, date: Date? = nil, results: [ExerciseResult]) -> TrainingSession {
        TrainingSession(id: "s", date: date ?? monday, dayID: dayID, dayLabel: "Push", completion: 100, results: results)
    }

    func testThePlannedExercisesTheWorkoutDoesNotHoldComeInThePlansOrder() {
        let lists = ExerciseSuggestions.make(
            rows: rows,
            planned: ["flat-bench", "incline-bench", "pec-fly", "pressdown"],
            workout: ["incline-bench", "flat-bench"],
            similarTo: [],
            alternatives: { _ in [] }
        )
        XCTAssertEqual(ids(lists.planned), ["pec-fly", "pressdown"])
        XCTAssertTrue(lists.similar.isEmpty)
    }

    func testTheSameExerciseUnderAnotherIdCountsAsThere() {
        XCTAssertEqual(ExerciseSuggestions.missing(planned: ["upper-shoulder", "upper-lateral"], workout: ["push-shoulder"]), ["upper-lateral"])
    }

    func testLikeExercisesAreTakenInTurnsBestFirst() {
        let options = [
            "flat-bench": ["incline-bench", "chest-press-machine", "pec-fly"],
            "pressdown": ["overhead-triceps", "push-up"],
        ]
        let lists = ExerciseSuggestions.make(
            rows: rows,
            planned: [],
            workout: ["flat-bench", "pressdown"],
            similarTo: [source("flat-bench", "Flat bench press"), source("pressdown", "Triceps pressdown")],
            alternatives: { options[$0] ?? [] }
        )
        XCTAssertEqual(lists.similar.map(\.row.exerciseID), ["incline-bench", "overhead-triceps", "chest-press-machine", "push-up", "pec-fly"])
        XCTAssertEqual(lists.similar.map(\.like), ["Flat bench press", "Triceps pressdown", "Flat bench press", "Triceps pressdown", "Flat bench press"])
    }

    func testAnExerciseIsLikeTheOneTheWorkoutNamesNotItsAlias() {
        let lists = ExerciseSuggestions.make(
            rows: rows,
            planned: [],
            workout: ["upper-paused-bench"],
            similarTo: [source("upper-paused-bench", "Paused bench press"), source("flat-bench", "Flat bench press")],
            alternatives: { _ in ["incline-bench", "pec-fly"] }
        )
        XCTAssertEqual(lists.similar.map(\.like), ["Paused bench press", "Paused bench press"])
    }

    func testNothingInTheWorkoutOrAlreadyPlannedIsOfferedAsLikeIt() {
        let lists = ExerciseSuggestions.make(
            rows: rows,
            planned: ["pec-fly"],
            workout: ["flat-bench", "incline-bench"],
            similarTo: [source("flat-bench", "Flat bench press")],
            alternatives: { _ in ["incline-bench", "pec-fly", "chest-press-machine", "chest-press-machine"] }
        )
        XCTAssertEqual(ids(lists.planned), ["pec-fly"])
        XCTAssertEqual(lists.similar.map(\.row.exerciseID), ["chest-press-machine"])
    }

    func testTheListStopsAtItsLimit() {
        let lists = ExerciseSuggestions.make(
            rows: rows,
            planned: [],
            workout: [],
            similarTo: [source("flat-bench", "Flat bench press")],
            alternatives: { _ in self.rows.map(\.exerciseID).filter { $0 != "flat-bench" } },
            limit: 3
        )
        XCTAssertEqual(lists.similar.count, 3)
    }

    func testAnExerciseThePickerCannotShowIsNotSuggested() {
        let lists = ExerciseSuggestions.make(
            rows: rows,
            planned: ["no-such-exercise", "pec-fly"],
            workout: [],
            similarTo: [source("my-own-machine", "My own machine"), source("flat-bench", "Flat bench press")],
            alternatives: { _ in ["no-such-exercise-either", "incline-bench"] }
        )
        XCTAssertEqual(ids(lists.planned), ["pec-fly"])
        XCTAssertEqual(lists.similar.map(\.row.exerciseID), ["incline-bench"])
        XCTAssertEqual(lists.similar.map(\.like), ["My own machine"])
    }

    func testAnExerciseSwappedForAnotherStandsForThePlannedOne() {
        var set = LoggedSet(index: 0, weightKg: 30, reps: 10)
        set.substitutedFrom = "flat-bench"
        let saved = session(dayID: "push", results: [ExerciseResult(exerciseID: "chest-press-machine", name: "Chest press", sets: [set])])
        XCTAssertEqual(ExerciseSuggestions.held(in: saved), ["chest-press-machine", "flat-bench"])
        XCTAssertFalse(ExerciseSuggestions.missing(planned: ["flat-bench", "pec-fly"], workout: ExerciseSuggestions.held(in: saved)).contains("flat-bench"))
    }

    func testAWorkoutIsPlannedAsItsOwnDayWhileThePlanHasIt() {
        let saved = session(dayID: "pull", results: [])
        XCTAssertEqual(ExerciseSuggestions.plannedDay(for: saved, plan: PlanCatalog.personal, overrides: [:])?.id, "pull")
        XCTAssertEqual(ExerciseSuggestions.ownDay(for: saved, plan: PlanCatalog.personal)?.id, "pull")
    }

    func testAFreestyleWorkoutIsPlannedAsWhatItsDateHeld() {
        let saved = session(dayID: "freestyle", results: [])
        XCTAssertNil(ExerciseSuggestions.ownDay(for: saved, plan: PlanCatalog.personal))
        XCTAssertEqual(ExerciseSuggestions.plannedDay(for: saved, plan: PlanCatalog.personal, overrides: [:])?.id, "push")
        let moved = ["2026-11-30": "legs"]
        XCTAssertEqual(ExerciseSuggestions.plannedDay(for: saved, plan: PlanCatalog.personal, overrides: moved)?.id, "legs")
        XCTAssertNil(ExerciseSuggestions.plannedDay(for: saved, plan: PlanCatalog.personal, overrides: ["2026-11-30": "rest"]))
    }

    func testTheFirstSetIsTheFirstSetOfTheLastTimeBeforeThatDay() {
        let earlier = TrainingSession(
            id: "a", date: monday.addingTimeInterval(-7 * 86_400), dayID: "push", dayLabel: "Push", completion: 100,
            results: [ExerciseResult(exerciseID: "pec-fly", name: "Pec fly", sets: [
                LoggedSet(index: 0, weightKg: 50, reps: 12),
                LoggedSet(index: 1, weightKg: 55, reps: 10),
            ])]
        )
        let later = TrainingSession(
            id: "b", date: monday.addingTimeInterval(86_400), dayID: "push", dayLabel: "Push", completion: 100,
            results: [ExerciseResult(exerciseID: "pec-fly", name: "Pec fly", sets: [LoggedSet(index: 0, weightKg: 70, reps: 8)])]
        )
        let set = ExerciseSuggestions.firstSet(exerciseID: "pec-fly", planned: nil, sessions: [later, earlier], before: monday)
        XCTAssertEqual(set.weightKg, 50)
        XCTAssertEqual(set.reps, 12)
        XCTAssertEqual(set.origin, .sessionAdded)
    }

    func testWithoutHistoryTheFirstSetStartsAtTheBottomOfThePlan() {
        let plan = PlannedExercise(exerciseID: "pec-fly", role: .accessory, sets: [SetPrescription(repRange: 10...15)])
        let planned = ExerciseSuggestions.firstSet(exerciseID: "pec-fly", planned: plan, sessions: [], before: monday)
        XCTAssertNil(planned.weightKg)
        XCTAssertEqual(planned.reps, 10)
        XCTAssertEqual(ExerciseSuggestions.firstSet(exerciseID: "pec-fly", planned: nil, sessions: [], before: monday).reps, 8)
    }
}
