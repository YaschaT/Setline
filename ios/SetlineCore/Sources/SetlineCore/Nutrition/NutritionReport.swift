import Foundation

/// Kcal, protein, carbs and fat a day, averaged over the complete days of a
/// stretch: what a week or a month came to, the way a dietitian reads it.
///
/// Partly logged days — under half the kcal goal — are left out, as they
/// are everywhere else: a day with only breakfast written down would make
/// the month look leaner than it was.
public struct MacroAverages: Equatable, Sendable {
    public let calories: Double
    public let protein: Double
    public let carbs: Double
    public let fat: Double
    /// The complete days these were worked out from.
    public let days: Int

    public init(calories: Double, protein: Double, carbs: Double, fat: Double, days: Int) {
        self.calories = calories
        self.protein = protein
        self.carbs = carbs
        self.fat = fat
        self.days = days
    }

    /// The complete days among `days`, averaged; nil when there are none.
    public static func make(_ days: [NutritionHistory.Day]) -> MacroAverages? {
        let complete = days.filter(\.isComplete)
        guard !complete.isEmpty else { return nil }
        let count = Double(complete.count)
        return MacroAverages(
            calories: complete.reduce(0) { $0 + $1.summary.calories } / count,
            protein: complete.reduce(0) { $0 + $1.summary.protein } / count,
            carbs: complete.reduce(0) { $0 + $1.summary.carbs } / count,
            fat: complete.reduce(0) { $0 + $1.summary.fat } / count,
            days: complete.count
        )
    }

    public func value(of macro: Macro) -> Double {
        switch macro {
        case .protein: return protein
        case .carbs: return carbs
        case .fat: return fat
        }
    }

    /// A macro's target in grams; 0 where there is none.
    public static func target(_ macro: Macro, in targets: NutritionTargets?) -> Double {
        guard let targets else { return 0 }
        switch macro {
        case .protein: return Double(targets.protein)
        case .carbs: return Double(targets.carbs)
        case .fat: return Double(targets.fat)
        }
    }
}

/// How a macro's daily average sits against its target. Within a tenth
/// either way is on target, as a normal swing; past a fifth is worth a look.
/// More protein than the target is never a problem.
public enum MacroFit: Equatable, Sendable {
    case onTarget
    case over(meaningful: Bool)
    case under(meaningful: Bool)

    /// Within this share of the target, either way, an average is on it.
    public static let band = 0.1
    /// Past this share of the target an average is worth acting on.
    public static let meaningfulShare = 0.2

    public var isMeaningful: Bool {
        switch self {
        case .over(let meaningful), .under(let meaningful): return meaningful
        case .onTarget: return false
        }
    }

    /// Nil without a target to measure against.
    public static func judge(_ macro: Macro, average: Double, target: Double) -> MacroFit? {
        guard target > 0 else { return nil }
        if average > target * (1 + band) {
            return macro == .protein ? .onTarget : .over(meaningful: average > target * (1 + meaningfulShare))
        }
        if average < target * (1 - band) {
            return .under(meaningful: average < target * (1 - meaningfulShare))
        }
        return .onTarget
    }
}

/// A week of protein, carbs and fat: each as grams a day against its target,
/// and how it moved on the week before. The week card draws it under its
/// chart, in the hero's three columns.
public struct MacroWeek: Equatable, Sendable {
    public struct Row: Identifiable, Equatable, Sendable {
        public let macro: Macro
        /// Grams a day, over the week's complete days.
        public let average: Double
        /// Grams; 0 without a target.
        public let target: Double
        /// Nil without a target.
        public let fit: MacroFit?
        /// Grams a day against the week before; nil with nothing to compare.
        public let change: Double?
        public var id: String { macro.rawValue }
    }

    public let averages: MacroAverages
    public let rows: [Row]
    /// Kcal a day against the week before; nil with nothing to compare.
    public let calorieChange: Double?

    public init(averages: MacroAverages, rows: [Row], calorieChange: Double?) {
        self.averages = averages
        self.rows = rows
        self.calorieChange = calorieChange
    }

    /// Nil when the week has no complete day: there is nothing to average.
    /// `earlier` is the stretch it is compared with; without a complete day
    /// there, nothing is compared.
    public static func make(week: NutritionHistory, before earlier: NutritionHistory?, targets: NutritionTargets?) -> MacroWeek? {
        guard let averages = MacroAverages.make(week.days) else { return nil }
        let previous = earlier.flatMap { MacroAverages.make($0.days) }
        let rows = Macro.allCases.map { macro -> Row in
            let average = averages.value(of: macro)
            let target = MacroAverages.target(macro, in: targets)
            return Row(
                macro: macro,
                average: average,
                target: target,
                fit: MacroFit.judge(macro, average: average, target: target),
                change: previous.map { average - $0.value(of: macro) }
            )
        }
        return MacroWeek(averages: averages, rows: rows, calorieChange: previous.map { averages.calories - $0.calories })
    }

    /// "+12 g", "−8 g", "Same": a change, whole, with a real minus sign.
    public static func changeText(_ change: Double, unit: String, display: NumberDisplay = .english) -> String {
        let whole = change.rounded()
        if whole == 0 { return "Same" }
        let magnitude = display.whole(Decimal(abs(whole)))
        return whole > 0 ? "+\(magnitude) \(unit)" : "−\(magnitude) \(unit)"
    }
}

/// A month of eating, as it is taken to a dietitian: the daily averages of
/// the whole month and of each week in it, how many days were logged and
/// how many in full, and a short plain verdict — "You're doing well", or
/// what to look at. `text` says the same in plain words, to share.
///
/// Only days that are over count: in the month still running, up to
/// yesterday.
public struct MonthReport: Equatable, Sendable {
    /// A week of the month, Monday to Sunday, cut to the month's own days.
    public struct Week: Identifiable, Equatable, Sendable {
        public let id: String
        /// "1–6 Dec", "14 Dec"
        public let label: String
        public let days: [NutritionHistory.Day]
        /// Nil when none of its days was complete.
        public let averages: MacroAverages?

        public var logged: Int { days.filter(\.isLogged).count }
    }

    /// One thing worth a look, in the month's own numbers.
    public struct Point: Equatable, Sendable {
        public enum Topic: String, Equatable, Sendable {
            case calories, protein, carbs, fat, logging
        }

        public let topic: Topic
        /// A day on average; for logging, the complete days.
        public let value: Double
        /// The target; for logging, the days counted.
        public let target: Double

        public init(topic: Topic, value: Double, target: Double) {
            self.topic = topic
            self.value = value
            self.target = target
        }

        /// "Protein: 128 g a day, under the 165 g target"
        public func text(display: NumberDisplay = .english) -> String {
            let side = value > target ? "over" : "under"
            switch topic {
            case .calories:
                let gap = display.whole(Decimal(abs(value - target).rounded()))
                return "Calories: \(display.kcal(Decimal(value.rounded()))) a day, \(gap) \(side) the \(display.kcal(Decimal(target))) target"
            case .protein, .carbs, .fat:
                let name = topic == .protein ? "Protein" : topic == .carbs ? "Carbs" : "Fat"
                return "\(name): \(display.whole(Decimal(value.rounded()))) g a day, \(side) the \(display.whole(Decimal(target))) g target"
            case .logging:
                let complete = Int(value)
                let counted = Int(target)
                return "Logged in full on \(complete) of \(counted) days, so the averages may miss what wasn't written down"
            }
        }
    }

    public enum Verdict: Equatable, Sendable {
        case doingWell
        case lookAt([Point])
        /// Fewer complete days than `minimumDays`.
        case tooFewDays
        /// No kcal target to judge against.
        case noTargets
    }

    /// The month's first day.
    public let month: Date
    /// "November 2026"
    public let title: String
    /// The days counted, oldest first.
    public let days: [NutritionHistory.Day]
    public let targets: NutritionTargets?
    /// The month isn't over yet: its days so far, up to yesterday.
    public let isOngoing: Bool
    /// "1–14 Dec": the days counted; nil when there are none.
    public let period: String?
    public let weeks: [Week]
    /// The month's complete days, averaged; nil without any.
    public let averages: MacroAverages?
    public let verdict: Verdict

    /// A verdict needs this many complete days.
    public static let minimumDays = 7
    /// Under this share of the days logged in full, the averages may not
    /// tell the whole story, and the verdict says so.
    public static let loggingShare = 0.5

    public var counted: Int { days.count }
    public var logged: Int { days.filter(\.isLogged).count }
    public var complete: Int { days.filter(\.isComplete).count }
    public var partial: Int { days.filter(\.isPartial).count }
    /// Complete days within the kcal band of the goal.
    public var daysOnCalories: Int { days.filter { $0.isComplete && $0.kcalFit == .onGoal }.count }
    /// Complete days at 90 % or more of the protein target.
    public var daysProteinHit: Int { days.filter { $0.isComplete && !$0.flags.contains(.lowProtein) }.count }
    public var hasTargets: Bool { (targets?.calories ?? 0) > 0 }

    public static func make(
        entries: [NutritionEntry],
        targets: NutritionTargets?,
        month date: Date,
        today: Date = Date(),
        calendar: Calendar = .current
    ) -> MonthReport {
        let first = calendar.date(from: calendar.dateComponents([.year, .month], from: date)) ?? calendar.startOfDay(for: date)
        let next = calendar.date(byAdding: .month, value: 1, to: first) ?? first
        let todayStart = calendar.startOfDay(for: today)
        let end = min(next, todayStart)
        let count = max(0, calendar.dateComponents([.day], from: first, to: end).day ?? 0)
        let calorieTarget = targets.map(\.calories).flatMap { $0 > 0 ? $0 : nil }
        let history = count > 0
            ? NutritionHistory.make(entries: entries, targets: targets, days: count, before: end, calendar: calendar)
            : NutritionHistory(days: [], calorieTarget: calorieTarget)
        let days = Array(history.days.reversed())

        var weeks: [Week] = []
        var current: [NutritionHistory.Day] = []
        func close() {
            guard let start = current.first, let last = current.last else { return }
            weeks.append(Week(
                id: start.id,
                label: span(start.date, last.date, calendar: calendar),
                days: current,
                averages: MacroAverages.make(current)
            ))
            current = []
        }
        for day in days {
            if !current.isEmpty, calendar.component(.weekday, from: day.date) == 2 { close() }
            current.append(day)
        }
        close()

        let averages = MacroAverages.make(days)
        let complete = days.filter(\.isComplete).count
        return MonthReport(
            month: first,
            title: format(first, "MMMM yyyy", calendar: calendar),
            days: days,
            targets: targets,
            isOngoing: next > todayStart,
            period: days.first.flatMap { start in days.last.map { span(start.date, $0.date, calendar: calendar) } },
            weeks: weeks,
            averages: averages,
            verdict: judge(averages: averages, targets: targets, counted: days.count, complete: complete)
        )
    }

    /// The verdict: nothing worth a look is doing well. Calories count once
    /// the average is past both the band and a tenth of the goal; protein
    /// under 90 % of its target; carbs and fat past a fifth either way; and
    /// fewer than half the days logged in full.
    static func judge(averages: MacroAverages?, targets: NutritionTargets?, counted: Int, complete: Int) -> Verdict {
        guard let targets, targets.calories > 0 else { return .noTargets }
        guard let averages, complete >= minimumDays else { return .tooFewDays }
        var points: [Point] = []
        let kcal = NutritionHistory.fit(calories: averages.calories, target: targets.calories, judgesCompleteness: false)
        if kcal.isMeaningful {
            points.append(Point(topic: .calories, value: averages.calories, target: Double(targets.calories)))
        }
        for macro in Macro.allCases {
            let target = MacroAverages.target(macro, in: targets)
            guard let fit = MacroFit.judge(macro, average: averages.value(of: macro), target: target) else { continue }
            let worthALook = macro == .protein ? fit != .onTarget : fit.isMeaningful
            guard worthALook else { continue }
            let topic: Point.Topic = macro == .protein ? .protein : macro == .carbs ? .carbs : .fat
            points.append(Point(topic: topic, value: averages.value(of: macro), target: target))
        }
        if Double(complete) < Double(counted) * loggingShare {
            points.append(Point(topic: .logging, value: Double(complete), target: Double(counted)))
        }
        return points.isEmpty ? .doingWell : .lookAt(points)
    }

    /// "You're doing well", "2 things to look at"
    public var headline: String {
        switch verdict {
        case .doingWell: return "You're doing well"
        case .lookAt(let points): return points.count == 1 ? "One thing to look at" : "\(points.count) things to look at"
        case .tooFewDays: return "Too few days to judge"
        case .noTargets: return "No targets to compare with"
        }
    }

    /// The line under the headline.
    public var detail: String {
        let complete = complete
        let days = "\(complete) complete \(complete == 1 ? "day" : "days")"
        switch verdict {
        case .doingWell: return "Over \(days), calories, protein, carbs and fat stayed close to your targets."
        case .lookAt: return "Based on \(days)."
        case .tooFewDays:
            return isOngoing
                ? "A verdict needs \(Self.minimumDays) complete days; this month has \(complete) so far."
                : "A verdict needs \(Self.minimumDays) complete days; this month had \(complete)."
        case .noTargets: return "Set your daily targets to see how the month compares."
        }
    }

    public var points: [Point] {
        if case .lookAt(let points) = verdict { return points }
        return []
    }

    /// "2,280 kcal · 152 g protein · 236 g carbs · 74 g fat"
    public static func line(_ averages: MacroAverages, display: NumberDisplay = .english) -> String {
        [
            display.kcal(Decimal(averages.calories.rounded())),
            "\(display.whole(Decimal(averages.protein.rounded()))) g protein",
            "\(display.whole(Decimal(averages.carbs.rounded()))) g carbs",
            "\(display.whole(Decimal(averages.fat.rounded()))) g fat",
        ].joined(separator: " · ")
    }

    /// The month in plain text, for a message or an email to a dietitian.
    public func text(display: NumberDisplay = .english) -> String {
        var lines: [String] = []
        var head = "Nutrition summary · \(title)"
        if isOngoing, let period { head += " (\(period) so far)" }
        lines.append(head)
        lines.append("")
        lines.append(headline)
        lines.append(detail)
        for point in points { lines.append("• \(point.text(display: display))") }
        lines.append("")
        if let targets, hasTargets {
            lines.append("Daily targets: " + [
                display.kcal(Decimal(targets.calories)),
                "\(display.whole(Decimal(targets.protein))) g protein",
                "\(display.whole(Decimal(targets.carbs))) g carbs",
                "\(display.whole(Decimal(targets.fat))) g fat",
            ].joined(separator: " · "))
        }
        var logging = "Days logged: \(logged) of \(counted)"
        if hasTargets { logging += " · \(complete) complete · \(partial) partly logged" }
        lines.append(logging)
        if hasTargets, complete > 0 {
            lines.append("Calories on target: \(daysOnCalories) of \(complete) complete days")
            if (targets?.protein ?? 0) > 0 {
                lines.append("Protein target reached: \(daysProteinHit) of \(complete) complete days")
            }
        }
        lines.append("")
        lines.append("Average a day")
        lines.append("Month: " + (averages.map { Self.line($0, display: display) } ?? "no complete days"))
        for week in weeks {
            if let averages = week.averages {
                lines.append("\(week.label): \(Self.line(averages, display: display)) (\(averages.days) \(averages.days == 1 ? "day" : "days"))")
            } else if week.logged > 0 {
                lines.append("\(week.label): no complete days (\(week.logged) logged)")
            } else {
                lines.append("\(week.label): nothing logged")
            }
        }
        if hasTargets {
            lines.append("")
            lines.append("Averages count complete days only: a day under half the calorie target is taken as partly logged.")
        }
        lines.append("Sent from Setline")
        return lines.joined(separator: "\n")
    }

    /// "1–6 Dec", or "14 Dec" for a single day.
    static func span(_ start: Date, _ end: Date, calendar: Calendar) -> String {
        if calendar.isDate(start, inSameDayAs: end) { return format(start, "d MMM", calendar: calendar) }
        return "\(format(start, "d", calendar: calendar))–\(format(end, "d MMM", calendar: calendar))"
    }

    static func format(_ date: Date, _ pattern: String, calendar: Calendar) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.calendar = calendar
        formatter.timeZone = calendar.timeZone
        formatter.dateFormat = pattern
        return formatter.string(from: date)
    }
}
