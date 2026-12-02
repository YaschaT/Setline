import Foundation

/// Which day of the plan falls on a given date.
///
/// Mirrors the web app: a per-date override wins, otherwise the default
/// week shape. Keys are `yyyy-MM-dd` in the device's calendar, the same
/// string the web app writes.
public enum Schedule {

    /// Index is `Calendar.component(.weekday)` − 1, i.e. 0 = Sunday, matching
    /// JavaScript's `Date#getDay()` so both clients agree.
    public static let defaultWeek: [Int: String] = [
        0: "rest", 1: "push", 2: "pull", 3: "legs", 4: "rest", 5: "lower", 6: "upper",
    ]

    /// What a `yyyy-MM-dd` `DateFormatter` in `calendar` writes, from the
    /// calendar's own components: this runs for every entry on every read,
    /// and a formatter per call was most of what drawing a day cost.
    public static func dateKey(_ date: Date, calendar: Calendar = .current) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return padded(parts.year ?? 0, to: 4) + "-" + padded(parts.month ?? 0, to: 2) + "-" + padded(parts.day ?? 0, to: 2)
    }

    private static func padded(_ value: Int, to width: Int) -> String {
        let digits = String(value)
        return digits.count >= width ? digits : String(repeating: "0", count: width - digits.count) + digits
    }

    /// "2026-10-11" back to the start of that day.
    public static func date(fromKey key: String, calendar: Calendar = .current) -> Date? {
        let parts = key.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }

    /// A week of your own, kept beside the dated changes: `week-1` is what
    /// every Monday holds (0 = Sunday, as in `defaultWeek`). It is scoped per
    /// program like every other change (`personal:week-1`), so it travels
    /// between phones and the web the way a moved day already does.
    public static func weekKey(_ index: Int) -> String { "week-\(index)" }

    /// The first date your own week holds for (`yyyy-MM-dd`): days before it
    /// keep the week they had, so nothing already past turns into a missed
    /// workout.
    public static let weekFromKey = "week-from"

    /// The weekday your own week puts on `date`, if it has one and it holds there.
    public static func ownWeekDay(for date: Date, overrides: [String: String], calendar: Calendar = .current) -> String? {
        if let from = overrides[weekFromKey], dateKey(date, calendar: calendar) < from { return nil }
        return overrides[weekKey(calendar.component(.weekday, from: date) - 1)]
    }

    /// The weekly plan's own entries only, without any dated change.
    public static func weekOnly(_ overrides: [String: String]) -> [String: String] {
        overrides.filter { $0.key.hasPrefix("week-") }
    }

    /// A date's change first, then your own week, then the program's.
    public static func canonicalDay(
        for date: Date,
        overrides: [String: String],
        calendar: Calendar = .current
    ) -> String {
        if let override = overrides[dateKey(date, calendar: calendar)] { return override }
        return ownWeekDay(for: date, overrides: overrides, calendar: calendar)
            ?? defaultWeek[calendar.component(.weekday, from: date) - 1] ?? "rest"
    }

    /// Resolves a canonical id onto the active plan, whose day ids are
    /// prefixed in the science plans (`science-push`, `science-ul-upper-a`).
    public static func day(for canonical: String, in plan: [WorkoutDay]) -> WorkoutDay? {
        if canonical == "rest" { return nil }
        if let exact = plan.first(where: { $0.id == canonical }) { return exact }
        return plan.first { $0.id.hasSuffix("-\(canonical)") }
            ?? plan.first { $0.id.contains(canonical) }
    }

    public static func mondayFirstWeek(containing date: Date, calendar: Calendar = .current) -> [Date] {
        var calendar = calendar
        calendar.firstWeekday = 2
        let start = calendar.dateInterval(of: .weekOfYear, for: date)?.start ?? date
        return (0..<7).compactMap { calendar.date(byAdding: .day, value: $0, to: start) }
    }

    /// Overrides are scoped per program, exactly as the web app scopes them:
    /// `personal:2026-09-17`, or `science-ppl-ul:2026-09-17`.
    public static func programKey(mode: String, sciencePlanID: String) -> String {
        mode == "personal" ? "personal" : "science-\(sciencePlanID)"
    }

    public static func overrideKey(
        for date: Date,
        mode: String,
        sciencePlanID: String,
        calendar: Calendar = .current
    ) -> String {
        "\(programKey(mode: mode, sciencePlanID: sciencePlanID)):\(dateKey(date, calendar: calendar))"
    }

    /// "Mo", "Tu" … as an `en_US` `EEEEEE` formatter writes them.
    public static func weekdayLabel(_ date: Date) -> String {
        let weekday = Calendar(identifier: .gregorian).component(.weekday, from: date)
        return ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"][weekday - 1]
    }
}
