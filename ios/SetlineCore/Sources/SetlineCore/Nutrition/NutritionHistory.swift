import Foundation

/// The days before today, as eaten: each day's totals against the targets,
/// what fell short, and how the stretch adds up — so a weight goal can be
/// read against what was actually logged, not only the scale.
///
/// Today is left out: it is still being eaten.
public struct NutritionHistory: Equatable, Sendable {
    public enum Flag: String, Equatable, Sendable {
        case lowProtein, lowCarbs, overCalories, underCalories

        public var label: String {
            switch self {
            case .lowProtein: return "Low protein"
            case .lowCarbs: return "Low carbs"
            case .overCalories: return "Over kcal"
            case .underCalories: return "Under kcal"
            }
        }
    }

    public struct Day: Identifiable, Equatable, Sendable {
        public let date: Date
        public let summary: NutritionDay
        public let flags: [Flag]
        public var id: String { summary.dateKey }
        public var isLogged: Bool { !summary.entries.isEmpty }
        /// Calories within 100 kcal of the target and protein at 90 % or more.
        public var onTarget: Bool { isLogged && summary.hasTarget && flags.isEmpty }
        /// Where the day's kcal landed against its goal.
        public var kcalFit: KcalFit {
            NutritionHistory.fit(calories: summary.calories, target: summary.targets?.calories, isLogged: isLogged)
        }
        /// Logged, and not so far under the goal that most of it was
        /// probably never written down. Only these count in an average.
        public var isComplete: Bool { isLogged && kcalFit != .partial }
        public var isPartial: Bool { kcalFit == .partial }
    }

    /// How a day's kcal landed against its goal.
    public enum KcalFit: Equatable, Sendable {
        /// Nothing logged.
        case empty
        /// Something logged, but under half the goal: most likely not all
        /// of it was logged, so the day is left out of averages.
        case partial
        /// Logged, with no kcal goal to measure against.
        case noGoal
        /// Within `calorieBand` of the goal, either way.
        case onGoal
        /// More than `calorieBand` over the goal; `meaningful` once it is
        /// also more than a tenth of the goal — worth acting on.
        case over(meaningful: Bool)
        /// More than `calorieBand` under the goal; `meaningful` as for over.
        case short(meaningful: Bool)

        /// Over or under by enough to act on.
        public var isMeaningful: Bool {
            switch self {
            case .over(let meaningful), .short(let meaningful): return meaningful
            default: return false
            }
        }
    }

    /// Newest first.
    public let days: [Day]
    public let calorieTarget: Int?

    public var logged: [Day] { days.filter(\.isLogged) }
    /// The logged days that count: not partly logged.
    public var complete: [Day] { days.filter(\.isComplete) }
    /// The days with something logged, but under half the kcal goal.
    public var partial: [Day] { days.filter(\.isPartial) }

    /// The average of the complete days; nil when there are none. A day
    /// with only breakfast written down would drag it down and make the
    /// advice built on it wrong, so partly logged days are left out.
    public var averageCalories: Double? {
        let complete = complete
        guard !complete.isEmpty else { return nil }
        return complete.reduce(0) { $0 + $1.summary.calories } / Double(complete.count)
    }

    public var averageProtein: Double? {
        let complete = complete
        guard !complete.isEmpty else { return nil }
        return complete.reduce(0) { $0 + $1.summary.protein } / Double(complete.count)
    }

    /// The average against the kcal goal, judged like a day; nil without
    /// complete days.
    public var averageFit: KcalFit? {
        averageCalories.map { Self.fit(calories: $0, target: calorieTarget, judgesCompleteness: false) }
    }

    public var daysOnCalories: Int {
        complete.filter { !$0.flags.contains(.overCalories) && !$0.flags.contains(.underCalories) }.count
    }

    public var daysProteinHit: Int {
        complete.filter { !$0.flags.contains(.lowProtein) }.count
    }

    /// Kcal a day the logged average sits from the target, rounded to 10.
    public var averageGap: Int? {
        guard let target = calorieTarget, target > 0, let average = averageCalories else { return nil }
        return Int(((average - Double(target)) / 10).rounded()) * 10
    }

    public init(days: [Day], calorieTarget: Int?) {
        self.days = days
        self.calorieTarget = calorieTarget
    }

    /// `count` days of this stretch, starting `skipping` days back from its
    /// newest: a week of it, say, judged the same way.
    public func window(skipping: Int, count: Int) -> NutritionHistory {
        NutritionHistory(days: Array(days.dropFirst(skipping).prefix(count)), calorieTarget: calorieTarget)
    }

    public static func make(
        entries: [NutritionEntry],
        targets: NutritionTargets?,
        days count: Int = 14,
        before today: Date = Date(),
        calendar: Calendar = .current
    ) -> NutritionHistory {
        let start = calendar.startOfDay(for: today)
        let days: [Day] = (1...max(1, count)).compactMap { back in
            guard let date = calendar.date(byAdding: .day, value: -back, to: start) else { return nil }
            let summary = NutritionDay.make(entries: entries, on: date, targets: targets, calendar: calendar)
            return Day(date: date, summary: summary, flags: flags(summary))
        }
        return NutritionHistory(days: days, calorieTarget: targets.map(\.calories).flatMap { $0 > 0 ? $0 : nil })
    }

    /// How far a day may land from its kcal goal, either way, and still be
    /// on it: 100 kcal, a snack's worth.
    public static let calorieBand = 100.0
    /// A logged day under this share of its kcal goal is taken as partly logged.
    public static let completeShare = 0.5
    /// Past this share of the goal, and past the band, a gap is worth acting on.
    public static let meaningfulShare = 0.1

    /// Where `calories` land against a kcal goal of `target`. Normal
    /// day-to-day swings stay plain: only a gap past both the band and a
    /// tenth of the goal is meaningful.
    public static func fit(calories: Double, target: Int?, isLogged: Bool = true, judgesCompleteness: Bool = true) -> KcalFit {
        guard isLogged else { return .empty }
        guard let target, target > 0 else { return .noGoal }
        let goal = Double(target)
        if judgesCompleteness, calories < goal * completeShare { return .partial }
        let gap = calories - goal
        let meaningful = abs(gap) > max(calorieBand, goal * meaningfulShare)
        if gap > calorieBand { return .over(meaningful: meaningful) }
        if gap < -calorieBand { return .short(meaningful: meaningful) }
        return .onGoal
    }

    static func flags(_ day: NutritionDay) -> [Flag] {
        guard !day.entries.isEmpty, let targets = day.targets else { return [] }
        var flags: [Flag] = []
        if targets.calories > 0 {
            let gap = day.calories - Double(targets.calories)
            if gap > calorieBand { flags.append(.overCalories) }
            if gap < -calorieBand { flags.append(.underCalories) }
        }
        if targets.protein > 0, day.protein < 0.9 * Double(targets.protein) { flags.append(.lowProtein) }
        if targets.carbs > 0, day.carbs < 0.7 * Double(targets.carbs) { flags.append(.lowCarbs) }
        return flags
    }
}
