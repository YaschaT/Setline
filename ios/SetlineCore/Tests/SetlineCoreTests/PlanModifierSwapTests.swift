import XCTest
@testable import SetlineCore

// MARK: - A swap leaves the plan's pause behind
//
// The Upper day plans a paused bench press: two seconds on the chest, and a
// note that says so. Swapped for flat bench press, today or in the plan, the
// pause stayed on the rows — so the flat bench found no history done that
// way and started over with a calibration set.

final class PlanModifierSwapTests: XCTestCase {

    private let paused = SetModifiers(pauseEnabled: true, pauseSeconds: 2)

    private var pausedBench: PlannedExercise {
        PlannedExercise(
            exerciseID: "upper-paused-bench",
            role: .primaryStrength,
            sets: Array(repeating: SetPrescription(repRange: 4...6, targetRIR: 2...2), count: 3),
            modifiers: paused,
            authoredNote: LegacyPrescriptionNote(prescription: "3×4–6", load: "105–110 kg · 2 sec pause · RIR 2", rest: "4 min")
        )
    }

    private func slot() -> SessionSlot {
        SessionSlot(position: 0, plan: pausedBench, exerciseName: "Paused bench press")
    }

    func testThePlannedExerciseKeepsItsPause() {
        let slot = slot()
        XCTAssertTrue(slot.active.sets.allSatisfy { $0.modifiers == paused })
        XCTAssertEqual(slot.activePlanned.modifiers, paused)
        XCTAssertNotNil(slot.activePlanned.authoredNote)
    }

    func testASwapForTodayLeavesThePauseBehind() {
        var slot = slot()
        slot.swap(to: "flat-bench", name: "Flat bench press", temporary: true)
        XCTAssertTrue(slot.active.sets.allSatisfy { $0.modifiers == .none })
        XCTAssertEqual(slot.activePlanned.modifiers, .none)
        XCTAssertNil(slot.activePlanned.authoredNote)

        let added = slot.addSet(fallbackWeightKg: 100)
        XCTAssertEqual(added.modifiers, .none)
    }

    func testSwappingBackBringsThePauseBack() {
        var slot = slot()
        slot.swap(to: "flat-bench", name: "Flat bench press", temporary: true)
        slot.swap(to: "upper-paused-bench", name: "Paused bench press", temporary: true)
        XCTAssertTrue(slot.active.sets.allSatisfy { $0.modifiers == paused })
        XCTAssertEqual(slot.activePlanned.modifiers, paused)
    }

    func testAPermanentSwapLeavesItBehindToo() {
        var slot = slot()
        slot.swap(to: "flat-bench", name: "Flat bench press", temporary: false)
        XCTAssertTrue(slot.active.sets.allSatisfy { $0.modifiers == .none })
        XCTAssertEqual(slot.activePlanned.modifiers, .none)
    }

    func testTheFlatBenchFindsItsOwnHistory() {
        let earlier = TrainingSession(
            id: "push",
            date: Calendar(identifier: .gregorian).date(byAdding: .day, value: -7, to: Date())!,
            dayID: "push",
            dayLabel: "Push",
            completion: 100,
            results: [ExerciseResult(exerciseID: "flat-bench", name: "Flat bench press", sets: [
                LoggedSet(index: 0, weightKg: 100, reps: 6),
                LoggedSet(index: 1, weightKg: 100, reps: 6),
            ])]
        )
        var slot = slot()
        slot.swap(to: "flat-bench", name: "Flat bench press", temporary: true)
        let planned = slot.activePlanned
        let history = ExerciseHistory.build(exerciseID: planned.exerciseID, modifiers: planned.modifiers, from: [earlier], before: Date())
        XCTAssertEqual(history.appearances.count, 1)
    }

    func testAReplacementInThePlanDropsThePauseAndTheNote() {
        let replaced = pausedBench.replaced(by: "flat-bench")
        XCTAssertEqual(replaced.exerciseID, "flat-bench")
        XCTAssertEqual(replaced.modifiers, .none)
        XCTAssertNil(replaced.authoredNote)
        XCTAssertEqual(replaced.sets, pausedBench.sets)
        XCTAssertEqual(replaced.role, pausedBench.role)
        XCTAssertEqual(pausedBench.replaced(by: "upper-paused-bench"), pausedBench)
    }
}
