import Foundation

/// What a picker that adds an exercise offers before anything is typed: the
/// exercises the day planned that the workout doesn't hold, then exercises
/// like the ones it does.
///
/// Used wherever an exercise goes into a workout — a saved one, corrected
/// afterwards, or one in progress — so the exercise you forgot to log is one
/// tap away, and so is the machine you used instead. Search still runs over
/// the whole catalogue; this only decides what sits at the top.
public enum ExerciseSuggestions {

    /// An exercise like one in the workout, and which one.
    public struct Similar: Equatable, Sendable, Identifiable {
        public let row: ExercisePicker.Row
        /// The name of the exercise in the workout it is like.
        public let like: String

        public var id: String { row.exerciseID }

        public init(row: ExercisePicker.Row, like: String) {
            self.row = row
            self.like = like
        }
    }

    /// An exercise of the workout to find like ones for, by the name the
    /// workout shows it under.
    public struct Source: Equatable, Sendable {
        public let exerciseID: String
        public let name: String

        public init(exerciseID: String, name: String) {
            self.exerciseID = exerciseID
            self.name = name
        }
    }

    /// The two lists, planned first.
    public struct Lists: Equatable, Sendable {
        public let planned: [ExercisePicker.Row]
        public let similar: [Similar]

        public init(planned: [ExercisePicker.Row] = [], similar: [Similar] = []) {
            self.planned = planned
            self.similar = similar
        }

        public var isEmpty: Bool { planned.isEmpty && similar.isEmpty }
    }

    /// How many like exercises the picker shows: enough for a choice, few
    /// enough that the muscle groups stay in reach.
    public static let similarLimit = 6

    /// The workout a saved session was: its own day while the plan or your
    /// own workouts still hold it, else what the schedule puts on its date —
    /// a freestyle session, or a workout deleted since.
    public static func plannedDay(
        for session: TrainingSession,
        plan: [WorkoutDay],
        overrides: [String: String],
        calendar: Calendar = .current
    ) -> WorkoutDay? {
        ownDay(for: session, plan: plan) ?? scheduledDay(on: session.date, plan: plan, overrides: overrides, calendar: calendar)
    }

    /// The session's own workout, when it still exists: the one its set
    /// counts were made against.
    public static func ownDay(for session: TrainingSession, plan: [WorkoutDay]) -> WorkoutDay? {
        guard let day = Schedule.day(for: session.dayID, in: plan), !day.exercises.isEmpty else { return nil }
        return day
    }

    /// The workout the schedule puts on a date, if it holds one.
    public static func scheduledDay(
        on date: Date,
        plan: [WorkoutDay],
        overrides: [String: String],
        calendar: Calendar = .current
    ) -> WorkoutDay? {
        let canonical = Schedule.canonicalDay(for: date, overrides: overrides, calendar: calendar)
        guard let day = Schedule.day(for: canonical, in: plan), !day.exercises.isEmpty else { return nil }
        return day
    }

    /// The exercises a saved session holds, and the ones they stood in for:
    /// a planned exercise swapped for another was done, as the other.
    public static func held(in session: TrainingSession) -> [String] {
        session.results.flatMap { result in
            [result.exerciseID] + result.sets.compactMap(\.substitutedFrom)
        }
    }

    /// What the plan holds that the workout doesn't, in the plan's order. The
    /// same exercise under another id (`push-shoulder`, `upper-shoulder`)
    /// counts as there.
    public static func missing(planned: [String], workout: [String]) -> [String] {
        var seen = Set(workout.map(canonical))
        return planned.filter { seen.insert(canonical($0)).inserted }
    }

    /// The two lists.
    ///
    /// - Parameters:
    ///   - rows: what the picker offers. An exercise without a row is not
    ///     suggested, because the picker could not show it.
    ///   - planned: the day's exercises, in its order.
    ///   - workout: the exercises the workout holds. None is suggested.
    ///   - similarTo: the exercises to find like ones for, the one most
    ///     likely asked about first, each by the name the workout shows.
    ///   - alternatives: the exercises like one, best first — the swap list's
    ///     own ranking.
    ///
    /// Like exercises are taken in turns, the best of each first, so a long
    /// workout never fills the list with one exercise's alternatives.
    public static func make(
        rows: [ExercisePicker.Row],
        planned: [String],
        workout: [String],
        similarTo: [Source],
        alternatives: (String) -> [String],
        limit: Int = similarLimit
    ) -> Lists {
        var byCanonical: [String: ExercisePicker.Row] = [:]
        for row in rows where byCanonical[canonical(row.exerciseID)] == nil {
            byCanonical[canonical(row.exerciseID)] = row
        }
        let plannedRows = missing(planned: planned, workout: workout).compactMap { byCanonical[canonical($0)] }

        var taken = Set(workout.map(canonical)).union(plannedRows.map { canonical($0.exerciseID) })
        var asked: Set<String> = []
        let sources: [(name: String, options: [String])] = similarTo.compactMap { source in
            guard asked.insert(canonical(source.exerciseID)).inserted else { return nil }
            return (source.name, alternatives(source.exerciseID))
        }

        var similar: [Similar] = []
        var round = 0
        while similar.count < limit, sources.contains(where: { $0.options.count > round }) {
            for source in sources where source.options.count > round && similar.count < limit {
                let key = canonical(source.options[round])
                guard let row = byCanonical[key], taken.insert(key).inserted else { continue }
                similar.append(Similar(row: row, like: source.name))
            }
            round += 1
        }
        return Lists(planned: plannedRows, similar: similar)
    }

    /// The first set of an exercise added afterwards: the first set of the
    /// last time it was done before that day, else no weight and the bottom
    /// of what the plan asked for that day (8 reps when it asked nothing).
    public static func firstSet(
        exerciseID: String,
        planned: PlannedExercise?,
        sessions: [TrainingSession],
        before date: Date
    ) -> LoggedSet {
        let history = ExerciseHistory.build(exerciseID: exerciseID, modifiers: .none, from: sessions, before: date)
        if let last = history.mostRecent?.sets.first {
            return LoggedSet(index: 0, weightKg: last.weightKg, reps: last.reps, origin: .sessionAdded)
        }
        return LoggedSet(index: 0, reps: planned?.sets.first?.repRange.lowerBound ?? 8, origin: .sessionAdded)
    }

    /// One id per physical exercise.
    public static func canonical(_ id: String) -> String {
        ExerciseMetadata.canonicalID[id] ?? id
    }
}
