import Foundation

/// Every exercise the swap sheet can switch to, past the closest matches.
///
/// The ranker stops at what truly replaces an exercise, which is right for
/// the first answer and too narrow for "show me everything". This list does
/// not judge: it is the whole catalogue and the account's own exercises,
/// filed under the six muscle groups with the exercise's own group first, so
/// anything can be picked. The closest matches stay above it, and are not
/// listed twice.
///
/// One row per name. The catalogue files some exercises under an id per
/// training day — four ids for the cable lateral raise — and those are one
/// choice. The paused bench press shares the flat bench's id for its history,
/// but to someone swapping they are two lifts, so both are offered, and the
/// other one comes first in its group: it is the swap most often wanted.
public enum SwapList {
    public struct Section: Equatable, Sendable, Identifiable {
        public let group: MuscleGroup
        public let rows: [ExercisePicker.Row]
        public var id: String { group.rawValue }

        public init(group: MuscleGroup, rows: [ExercisePicker.Row]) {
            self.group = group
            self.rows = rows
        }
    }

    /// The picker's rows, one per name: of the ids behind a name, the one
    /// trained most recently, else the catalogue's own, else the first.
    public static func rows(
        sessions: [TrainingSession],
        favorites: Set<String> = [],
        catalog: [String: Exercise] = ExerciseCatalog.all,
        custom: [CustomExercise] = []
    ) -> [ExercisePicker.Row] {
        let all = ExercisePicker.rows(
            sessions: sessions, favorites: favorites, catalog: catalog, custom: custom, mergesAliases: false
        )
        let byName = Dictionary(grouping: all) { $0.name.lowercased() }
        var seen: Set<String> = []
        return all.compactMap { row in
            let name = row.name.lowercased()
            guard seen.insert(name).inserted, let members = byName[name] else { return nil }
            let trained = members.filter { $0.lastTrained != nil }.max { $0.lastTrained! < $1.lastTrained! }
            return trained ?? members.first { canonical($0.exerciseID) == $0.exerciseID } ?? members[0]
        }
    }

    /// The rows that can stand in: never the exercise itself, under any of
    /// its ids, and never one already in today's session.
    public static func candidates(
        _ rows: [ExercisePicker.Row], current: String, excluding: Set<String>
    ) -> [ExercisePicker.Row] {
        let taken = excluding.union([current])
        return rows.filter { row in !taken.contains { same(row, as: $0) } }
    }

    /// The groups in reading order: the exercise's own group first, then the
    /// rest as the picker lists them. Each holds the other version of the
    /// same lift first, then what was logged, newest first, then the rest by
    /// name; a group with nothing left in it is left out.
    public static func sections(
        _ rows: [ExercisePicker.Row],
        current: String,
        group: MuscleGroup?,
        excluding: Set<String>,
        listed: Set<String> = []
    ) -> [Section] {
        let left = candidates(rows, current: current, excluding: excluding)
            .filter { row in !listed.contains { same(row, as: $0) } }
        let order = group.map { first in [first] + MuscleGroup.allCases.filter { $0 != first } }
            ?? MuscleGroup.allCases
        let own = canonical(current)
        return order.compactMap { group in
            let inside = ExercisePicker.rows(in: group, of: left)
            guard !inside.isEmpty else { return nil }
            let sibling = inside.filter { canonical($0.exerciseID) == own }
            return Section(group: group, rows: sibling + inside.filter { canonical($0.exerciseID) != own })
        }
    }

    /// Typed search over the same rows. The closest matches are found too:
    /// someone typing a name wants that name, wherever it sits.
    public static func search(
        _ query: String, in rows: [ExercisePicker.Row], current: String, excluding: Set<String>
    ) -> [ExercisePicker.Row] {
        ExercisePicker.search(query, in: candidates(rows, current: current, excluding: excluding))
    }

    /// The same choice: the same id, or another id of the same exercise
    /// under the same name.
    static func same(_ row: ExercisePicker.Row, as id: String) -> Bool {
        if row.exerciseID == id { return true }
        guard canonical(row.exerciseID) == canonical(id),
              let name = ExerciseCatalog.exercise(id)?.name
        else { return false }
        return name.caseInsensitiveCompare(row.name) == .orderedSame
    }

    static func canonical(_ id: String) -> String {
        ExerciseMetadata.canonicalID[id] ?? id
    }
}
