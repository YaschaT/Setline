import XCTest
@testable import SetlineCore

final class SetAdditionTests: XCTestCase {
    private func session() -> TrainingSession {
        TrainingSession(
            id: "s", date: Date(), dayID: "push", dayLabel: "Push", completion: 100,
            results: [
                ExerciseResult(exerciseID: "flat-bench", name: "Flat bench press", sets: [
                    LoggedSet(index: 0, weightKg: 100, reps: 6),
                    LoggedSet(index: 1, weightKg: 100, reps: 6),
                ]),
                ExerciseResult(exerciseID: "pec-fly", name: "Pec fly", sets: [LoggedSet(index: 0, weightKg: 40, reps: 12)]),
            ]
        )
    }

    func testAddedSetsGoAfterTheOnesThereNumberedOn() {
        let extra = LoggedSet(index: 99, weightKg: 100, reps: 5, origin: .sessionAdded)
        let updated = session().adding([SetAddition(exerciseID: "flat-bench", sets: [extra, extra])])
        XCTAssertEqual(updated.results[0].sets.map(\.index), [0, 1, 2, 3])
        XCTAssertEqual(updated.results[0].sets.last?.reps, 5)
        XCTAssertEqual(updated.results[1].sets.count, 1)
    }

    func testAnExerciseNotInTheWorkoutIsSkipped() {
        let base = session()
        let updated = base.adding([SetAddition(exerciseID: "squat", sets: [LoggedSet(index: 0, weightKg: 140, reps: 5)])])
        XCTAssertEqual(updated, base)
        XCTAssertEqual(updated.results.map(\.sets.count), [2, 1])
    }

    // MARK: - Exercises added afterwards

    private func counted(planned: Int = 17, completed: Int = 14) -> TrainingSession {
        var base = session()
        base.plannedSetCount = planned
        base.completedSetCount = completed
        base.completion = Int(Double(completed) / Double(planned) * 100)
        return base
    }

    private let plan = [
        PlannedExercise(exerciseID: "flat-bench", role: .primaryStrength, sets: Array(repeating: SetPrescription(repRange: 6...8), count: 3)),
        PlannedExercise(exerciseID: "push-lateral", role: .accessory, sets: Array(repeating: SetPrescription(repRange: 12...15), count: 3)),
    ]

    private func lateral(_ count: Int) -> ExerciseResult {
        ExerciseResult(
            exerciseID: "push-lateral", name: "Lateral raise",
            sets: (0..<count).map { _ in LoggedSet(index: 7, weightKg: 10, reps: 12, origin: .sessionAdded) }
        )
    }

    func testAnAddedExerciseGoesLastWithItsSetsNumberedFromOne() {
        let updated = session().appending([lateral(2)], planned: [])
        XCTAssertEqual(updated.results.map(\.exerciseID), ["flat-bench", "pec-fly", "push-lateral"])
        XCTAssertEqual(updated.results[2].sets.map(\.index), [0, 1])
        XCTAssertEqual(updated.results[0].sets.count, 2)
    }

    func testAPlannedExerciseAddedAfterwardsCountsAsThePlannedSets() {
        let updated = counted().appending([lateral(4)], planned: plan)
        XCTAssertEqual(updated.results[2].sets.map(\.origin), [.prescribed, .prescribed, .prescribed, .sessionAdded])
        XCTAssertEqual(updated.completedSetCount, 17)
        XCTAssertEqual(updated.plannedSetCount, 17)
        XCTAssertEqual(updated.completion, 100)
    }

    func testAnExerciseThePlanDidNotHaveIsExtraAndCountsNothing() {
        let base = counted()
        let squat = ExerciseResult(exerciseID: "hack-squat", name: "Hack squat", sets: [LoggedSet(index: 0, weightKg: 100, reps: 8)])
        let updated = base.appending([squat], planned: plan)
        XCTAssertEqual(updated.results[2].sets.map(\.origin), [.sessionAdded])
        XCTAssertEqual(updated.completedSetCount, 14)
        XCTAssertEqual(updated.completion, base.completion)
    }

    func testAnExerciseTheWorkoutAlreadyHeldIsNotCountedAgain() {
        let bench = ExerciseResult(exerciseID: "flat-bench", name: "Flat bench press", sets: [LoggedSet(index: 0, weightKg: 100, reps: 6)])
        let updated = counted().appending([bench], planned: plan)
        XCTAssertEqual(updated.results.last?.sets.map(\.origin), [.sessionAdded])
        XCTAssertEqual(updated.completedSetCount, 14)
    }

    func testTheCountNeverPassesWhatTheSessionPlanned() {
        let updated = counted(planned: 17, completed: 16).appending([lateral(3)], planned: plan)
        XCTAssertEqual(updated.completedSetCount, 17)
        XCTAssertEqual(updated.completion, 100)
    }

    func testASessionThatNeverCountedItsSetsKeepsItsPercentage() {
        var base = session()
        base.completion = 80
        let updated = base.appending([lateral(3)], planned: plan)
        XCTAssertNil(updated.completedSetCount)
        XCTAssertEqual(updated.completion, 80)
        XCTAssertEqual(updated.results[2].sets.map(\.origin), [.prescribed, .prescribed, .prescribed])
    }

    func testAnAddedExerciseWithoutSetsIsLeftOut() {
        let updated = counted().appending([lateral(0)], planned: plan)
        XCTAssertEqual(updated.results.count, 2)
        XCTAssertEqual(updated.completedSetCount, 14)
    }

    func testWhileEditingEachAddedExerciseReadsAsItWillBeSaved() {
        let pec = ExerciseResult(exerciseID: "pec-fly", name: "Pec fly", sets: [LoggedSet(index: 4, weightKg: 40, reps: 12)])
        let shown = counted().addedResults([lateral(0), lateral(4), pec], planned: plan)
        XCTAssertEqual(shown.count, 3)
        XCTAssertTrue(shown[0].sets.isEmpty)
        XCTAssertEqual(shown[1].sets.map(\.origin), [.prescribed, .prescribed, .prescribed, .sessionAdded])
        XCTAssertEqual(shown[2].sets.map(\.origin), [.sessionAdded])
        XCTAssertEqual(shown[2].sets.map(\.index), [0])
    }
}
