import Foundation

/// What this account has eaten before — the two lists the add sheet offers
/// (42c: "VAAK BIJ AVONDETEN", "RECENT").
///
/// Both are read from the account's own entries. Nothing is suggested that was
/// never logged here, no food is invented, and no portion is guessed: a row is
/// a previous entry, offered again exactly as it was written.
public enum FoodMemory {

    /// What is logged at this meal most often, the most recent version of each
    /// winning ties. Entries from `excluding` — usually today — are left out,
    /// so the sheet does not offer what is already on the plate.
    public static func often(
        at meal: Meal,
        in entries: [NutritionEntry],
        excluding dateKey: String? = nil,
        limit: Int = 3
    ) -> [NutritionEntry] {
        let candidates = entries.enumerated().filter { _, entry in
            entry.meal == meal.rawValue && entry.date != dateKey && !entry.name.isEmpty
        }
        var counts: [String: Int] = [:]
        var latest: [String: (offset: Int, entry: NutritionEntry)] = [:]
        for (offset, entry) in candidates {
            let key = entry.name.lowercased()
            counts[key, default: 0] += 1
            if let held = latest[key], held.offset > offset { continue }
            latest[key] = (offset, entry)
        }
        return latest.values
            .sorted { left, right in
                let leftCount = counts[left.entry.name.lowercased()] ?? 0
                let rightCount = counts[right.entry.name.lowercased()] ?? 0
                if leftCount != rightCount { return leftCount > rightCount }
                return left.offset > right.offset
            }
            .prefix(limit)
            .map(\.entry)
    }

    /// The last things logged, newest first and one row per food, whatever
    /// meal they were logged at. "Newest" is when it was logged: its own
    /// stamp, so a food added to an earlier day a minute ago comes first;
    /// an entry without one counts from the start of its day, after the
    /// ones logged later that day, in the order it was written. Leave
    /// `excluding` out to keep today's own food in: what was just eaten is
    /// what is asked for again most.
    public static func recent(
        in entries: [NutritionEntry],
        excluding dateKey: String? = nil,
        limit: Int = 5,
        calendar: Calendar = .current
    ) -> [NutritionEntry] {
        var days: [String: Date] = [:]
        var stamped: [(offset: Int, moment: Date, entry: NutritionEntry)] = []
        stamped.reserveCapacity(entries.count)
        for (offset, entry) in entries.enumerated() where entry.date != dateKey && !entry.name.isEmpty {
            stamped.append((offset, moment(of: entry, days: &days, calendar: calendar), entry))
        }
        stamped.sort { left, right in
            left.moment != right.moment ? left.moment > right.moment : left.offset > right.offset
        }
        var seen: Set<String> = []
        var rows: [NutritionEntry] = []
        for item in stamped {
            let key = item.entry.name.lowercased()
            guard !seen.contains(key) else { continue }
            seen.insert(key)
            rows.append(item.entry)
            if rows.count == limit { break }
        }
        return rows
    }

    /// When an entry was logged: its own stamp, else the start of its day.
    /// Days are parsed once each.
    static func moment(of entry: NutritionEntry, days: inout [String: Date], calendar: Calendar) -> Date {
        if let loggedAt = entry.loggedAt { return loggedAt }
        if let known = days[entry.date] { return known }
        let day = Schedule.date(fromKey: entry.date, calendar: calendar) ?? .distantPast
        days[entry.date] = day
        return day
    }

    /// What a Recent row says about when it was eaten: "lunch today",
    /// "dinner yesterday", "breakfast Tue" within the week, "snack 24 Nov"
    /// before that. The day is the one it was logged to.
    public static func eaten(_ entry: NutritionEntry, now: Date = Date(), calendar: Calendar = .current) -> String {
        let meal = Meal(rawValue: entry.meal)?.spoken ?? entry.meal.lowercased()
        guard let day = Schedule.date(fromKey: entry.date, calendar: calendar) else { return meal }
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: day), to: calendar.startOfDay(for: now)).day ?? 0
        let when: String
        switch days {
        case 0: when = "today"
        case 1: when = "yesterday"
        case 2...6: when = formatted(day, "EEE", calendar)
        default: when = formatted(day, "d MMM", calendar)
        }
        return meal.isEmpty ? when : "\(meal) \(when)"
    }

    private static func formatted(_ date: Date, _ format: String, _ calendar: Calendar) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.timeZone = calendar.timeZone
        formatter.dateFormat = format
        return formatter.string(from: date).replacingOccurrences(of: ".", with: "")
    }

    /// The same food, logged again: a new entry on this date and meal, at the
    /// amount it was eaten at before.
    ///
    /// `date` says which day it belongs to; `loggedAt` is the moment it is
    /// logged, which is now. The two were once one value — the moment the
    /// food screen was opened — so a lunch logged at 12:40 on a screen opened
    /// at 12:00 was stamped 12:00.
    public static func repeated(
        _ entry: NutritionEntry,
        on date: Date,
        meal: Meal,
        id: @autoclosure () -> String = "food-\(Int(Date().timeIntervalSince1970 * 1000))",
        loggedAt: Date = Date(),
        calendar: Calendar = .current
    ) -> NutritionEntry {
        NutritionEntry(
            id: id(),
            date: Schedule.dateKey(date, calendar: calendar),
            meal: meal.rawValue,
            name: entry.name,
            calories: entry.calories,
            protein: entry.protein,
            carbs: entry.carbs,
            fat: entry.fat,
            amount: entry.amount,
            unit: entry.unit,
            loggedAt: loggedAt
        )
    }
}
