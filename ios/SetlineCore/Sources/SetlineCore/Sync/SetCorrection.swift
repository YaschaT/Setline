import Foundation

/// One logged set, corrected after the fact.
///
/// A correction carries only the values a set was logged with, and names the
/// set by the only identity the shared wire format has: the session's id, the
/// exercise result inside it, and the set's place in that result's list. Sets
/// have no id on the wire — `LoggedSet.id` is minted while parsing and is
/// gone on the next read — so position is what both clients agree on, and it
/// is what `StateMerge` already uses to keep a set's unknown fields.
///
/// Nothing else about the set is touched: whether it was a warm-up, what it
/// stood in for, whether the program prescribed it or the session added it,
/// and any field a newer client wrote all stay exactly as stored.
/// One set to take out of a stored session.
///
/// Named exactly the way a correction names one — the exercise it was logged
/// under, which result that is when a session holds the same exercise twice,
/// and its place in that result — so removing a set and correcting one speak
/// the same language about where a set sits.
public struct SetRemoval: Codable, Hashable, Sendable {
    public let exerciseID: String
    public let occurrence: Int
    public let setIndex: Int

    public init(exerciseID: String, occurrence: Int = 0, setIndex: Int) {
        self.exerciseID = exerciseID
        self.occurrence = occurrence
        self.setIndex = setIndex
    }
}

public struct SetCorrection: Codable, Hashable, Sendable {

    /// The exercise the set was logged under, as the session stored it.
    public let exerciseID: String
    /// Which result with that exercise id, when a session holds more than one
    /// (a swap back to an exercise already done). Zero for the first.
    public let occurrence: Int
    /// The set's place in that result's list.
    public let setIndex: Int

    public let weightKg: Decimal
    public let reps: Int
    public let rirReported: Int?
    public let pausedReps: Int?
    public let partialReps: Int?
    public let pauseEnabled: Bool
    public let pauseSeconds: Double?

    public init(
        exerciseID: String,
        occurrence: Int = 0,
        setIndex: Int,
        weightKg: Decimal,
        reps: Int,
        rirReported: Int? = nil,
        pausedReps: Int? = nil,
        partialReps: Int? = nil,
        pauseEnabled: Bool = false,
        pauseSeconds: Double? = nil
    ) {
        self.exerciseID = exerciseID
        self.occurrence = occurrence
        self.setIndex = setIndex
        self.weightKg = weightKg
        self.reps = reps
        self.rirReported = rirReported
        self.pausedReps = pausedReps
        self.partialReps = partialReps
        self.pauseEnabled = pauseEnabled
        self.pauseSeconds = pauseSeconds
    }

    /// The set as it now reads, for a set already stored in that session.
    public init(exerciseID: String, occurrence: Int = 0, setIndex: Int, set: LoggedSet) {
        self.init(
            exerciseID: exerciseID,
            occurrence: occurrence,
            setIndex: setIndex,
            weightKg: set.weightKg ?? 0,
            reps: set.reps,
            rirReported: set.rirReported,
            pausedReps: set.pausedReps,
            partialReps: set.partialReps,
            pauseEnabled: set.modifiers.pauseEnabled,
            pauseSeconds: set.modifiers.pauseSeconds
        )
    }

    /// A stored set is a logged set: history holds what was performed, so a
    /// correction may change what a set says and never whether it happened.
    /// Removing a set is a deletion, which this operation deliberately is not.
    public var isLogged: Bool { weightKg >= 0 && reps > 0 }

    /// The corrected values laid over the set as stored, in the same shapes
    /// the app writes a set with. Keys neither client's set model owns are
    /// left untouched; `rir` and `partialReps` are removed when the
    /// correction clears them, because absent is how both clients read "none".
    public func applied(to stored: [String: JSONValue]) -> [String: JSONValue] {
        var object = stored
        object["weight"] = .string("\(weightKg)")
        object["reps"] = .string("\(reps)")
        object["pausedReps"] = .string(pausedReps.map { "\($0)" } ?? "")
        object["pauseSeconds"] = .string(pauseSeconds.map { "\(Int($0))" } ?? "")
        object["pauseEnabled"] = .bool(pauseEnabled)
        if let rirReported {
            object["rir"] = .number(Decimal(rirReported))
        } else {
            object.removeValue(forKey: "rir")
        }
        if let partialReps, partialReps > 0 {
            object["partialReps"] = .number(Decimal(partialReps))
        } else {
            object.removeValue(forKey: "partialReps")
        }
        // Reps per side that no longer match the corrected reps would say two
        // different things about one set: the correction wins.
        if let left = object["repsLeft"]?.intValue, let right = object["repsRight"]?.intValue,
           min(left, right) != reps {
            object.removeValue(forKey: "repsLeft")
            object.removeValue(forKey: "repsRight")
        }
        return object
    }
}

/// Sets added afterwards to one exercise of a saved workout: done, just not
/// logged at the time. They go after the sets already there.
public struct SetAddition: Hashable, Sendable {
    public let exerciseID: String
    /// Which result with that exercise id; zero for the first.
    public let occurrence: Int
    public let sets: [LoggedSet]

    public init(exerciseID: String, occurrence: Int = 0, sets: [LoggedSet]) {
        self.exerciseID = exerciseID
        self.occurrence = occurrence
        self.sets = sets
    }
}

public extension TrainingSession {
    /// The workout with the added sets in place, numbered after the sets each
    /// exercise already has. An exercise that isn't in the workout is skipped.
    func adding(_ additions: [SetAddition]) -> TrainingSession {
        var copy = self
        for addition in additions where !addition.sets.isEmpty {
            let matches = copy.results.indices.filter { copy.results[$0].exerciseID == addition.exerciseID }
            guard matches.indices.contains(addition.occurrence) else { continue }
            let index = matches[addition.occurrence]
            for set in addition.sets {
                var placed = set
                placed.index = copy.results[index].sets.count
                copy.results[index].sets.append(placed)
            }
        }
        return copy
    }

    /// Exercises done that day but not logged at the time, put after the ones
    /// already there, each with its sets numbered from one.
    ///
    /// An exercise the session's own workout planned, and that the session
    /// didn't hold, is the planned work done late: its working sets, up to as
    /// many as were planned, are planned sets, so "14 of 17 sets" becomes
    /// "17 of 17". Any beyond those, and every set of an exercise the plan
    /// didn't have, are extra, as every set added afterwards is. The count
    /// never passes what the session planned, and a session that never
    /// counted its sets keeps its percentage.
    func appending(_ added: [ExerciseResult], planned: [PlannedExercise]) -> TrainingSession {
        var copy = self
        let placed = addedResults(added, planned: planned).filter { !$0.sets.isEmpty }
        let done = placed.reduce(0) { total, result in total + result.sets.filter { $0.origin == .prescribed }.count }
        copy.results += placed
        if done > 0, let plannedCount = plannedSetCount, let completed = completedSetCount, plannedCount > 0 {
            let total = min(plannedCount, completed + done)
            copy.completedSetCount = total
            copy.completion = min(100, Int(Double(total) / Double(plannedCount) * 100))
        }
        return copy
    }

    /// Exercises added afterwards as `appending` stores them, one for each,
    /// in order: sets numbered from one, planned or extra. One without sets
    /// comes back as it is and stands for nothing. While a workout is being
    /// edited, this is what its added exercises will read once saved.
    func addedResults(_ added: [ExerciseResult], planned: [PlannedExercise]) -> [ExerciseResult] {
        var held = Set(ExerciseSuggestions.held(in: self).map(ExerciseSuggestions.canonical))
        return added.map { result in
            guard !result.sets.isEmpty else { return result }
            let key = ExerciseSuggestions.canonical(result.exerciseID)
            let plan = held.contains(key) ? nil : planned.first { ExerciseSuggestions.canonical($0.exerciseID) == key }
            held.insert(key)
            var owed = plan?.sets.count ?? 0
            var placed = result
            placed.sets = result.sets.enumerated().map { position, set in
                var set = set
                set.index = position
                if !set.isWarmup, owed > 0 {
                    set.origin = .prescribed
                    owed -= 1
                } else {
                    set.origin = .sessionAdded
                }
                return set
            }
            return placed
        }
    }
}
