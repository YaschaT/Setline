import Foundation

/// Cardio or stretching put on a day ahead of time: once, on one date, or
/// every week on that weekday. Kept with the account (`iosActivityPlans`),
/// next to the workout a date holds and never in its place: "Change this
/// day" still decides the session, this only adds to it.
///
/// A plan is done on a date once something of its kind is logged that day,
/// so logging an incline walk from the card ticks off the planned one.
public struct ActivityPlan: Codable, Equatable, Sendable, Identifiable {
    public var id: String
    /// The date it was put on, `yyyy-MM-dd`; a weekly plan starts here.
    public var date: String
    /// Every week on the weekday of `date`.
    public var weekly: Bool
    /// The dates a weekly plan leaves out, `yyyy-MM-dd`.
    public var skips: [String]?
    /// Cardio or stretching; a warm-up comes with the workout itself.
    public var kind: DayActivity.Kind
    public var machine: DayActivity.Machine?
    public var minutes: Int
    public var incline: Double?
    public var speed: Double?
    public var level: Int?
    public var zone: Int?
    public var link: String?
    /// Seconds since 1970, which orders a day's plans.
    public var createdAt: Double

    public init(id: String = UUID().uuidString, date: String, weekly: Bool, skips: [String]? = nil,
                kind: DayActivity.Kind, machine: DayActivity.Machine? = nil, minutes: Int,
                incline: Double? = nil, speed: Double? = nil, level: Int? = nil, zone: Int? = nil,
                link: String? = nil, createdAt: Date = Date()) {
        self.id = id
        self.date = date
        self.weekly = weekly
        self.skips = skips
        self.kind = kind
        self.machine = machine
        self.minutes = minutes
        self.incline = incline
        self.speed = speed
        self.level = level
        self.zone = zone
        self.link = link
        self.createdAt = createdAt.timeIntervalSince1970
    }

    /// Whether it is on this date: its own date, or for a weekly plan the
    /// same weekday from its first date on, unless that date is skipped.
    public func applies(on dateKey: String, calendar: Calendar = .current) -> Bool {
        if (skips ?? []).contains(dateKey) { return false }
        if dateKey == date { return true }
        guard weekly, dateKey > date,
              let start = Self.day(date, calendar), let day = Self.day(dateKey, calendar) else { return false }
        return calendar.component(.weekday, from: start) == calendar.component(.weekday, from: day)
    }

    /// What it would log as on this date: the settings to start from.
    public func activity(on dateKey: String) -> DayActivity {
        var activity = DayActivity(date: dateKey, kind: kind, machine: machine, minutes: minutes,
                                   incline: incline, speed: speed, level: level, zone: zone, link: link)
        activity.planID = id
        return activity
    }

    public var title: String { activity(on: date).title }
    public var symbol: String { activity(on: date).symbol }
    public var summary: String { activity(on: date).summary }

    /// The same plan without this one date; a one-off has nothing left.
    public func skipping(_ dateKey: String) -> ActivityPlan {
        var plan = self
        plan.skips = Array(Set((skips ?? []) + [dateKey])).sorted()
        return plan
    }

    private static func day(_ key: String, _ calendar: Calendar) -> Date? {
        let parts = key.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
    }

    // MARK: - A day's plans

    /// One plan on one date, and what was logged for it, if anything.
    public struct OnDay: Equatable, Sendable, Identifiable {
        public let plan: ActivityPlan
        public let done: DayActivity?
        public var id: String { plan.id }
    }

    /// The date's plans in the order they were made, each matched to what
    /// was logged that day: first what was started from the plan itself,
    /// then anything else of the same kind (and machine, for cardio). One
    /// logged activity ticks off one plan at most.
    public static func onDay(_ dateKey: String, plans: [ActivityPlan], activities: [DayActivity],
                             calendar: Calendar = .current) -> [OnDay] {
        let todays = plans.filter { $0.applies(on: dateKey, calendar: calendar) }.sorted { $0.createdAt < $1.createdAt }
        var logged = activities.on(dateKey)
        var done: [String: DayActivity] = [:]
        for plan in todays {
            if let index = logged.firstIndex(where: { $0.planID == plan.id }) {
                done[plan.id] = logged.remove(at: index)
            }
        }
        for plan in todays where done[plan.id] == nil {
            if let index = logged.firstIndex(where: { $0.planID == nil && plan.matches($0) }) {
                done[plan.id] = logged.remove(at: index)
            }
        }
        return todays.map { OnDay(plan: $0, done: done[$0.id]) }
    }

    private func matches(_ activity: DayActivity) -> Bool {
        guard activity.kind == kind else { return false }
        return kind != .cardio || machine == nil || activity.machine == machine
    }

    // MARK: - What kind of day

    /// What a date holds besides lifting: the cardio and stretching logged on
    /// it and, from today on, what is still planned. A warm-up belongs to its
    /// workout, so it doesn't count. On a day without a workout this is what
    /// the day is: a cardio day, a stretching day.
    public struct DayExtras: Equatable, Sendable {
        public let logged: [DayActivity]
        public let open: [ActivityPlan]

        public init(logged: [DayActivity], open: [ActivityPlan]) {
            self.logged = logged
            self.open = open
        }

        /// Cardio when there is any, else stretching.
        public var kind: DayActivity.Kind? {
            let kinds = logged.map(\.kind) + open.map(\.kind)
            if kinds.contains(.cardio) { return .cardio }
            if kinds.contains(.stretch) { return .stretch }
            return nil
        }

        /// Something was done and nothing is left to do.
        public var isDone: Bool { !logged.isEmpty && open.isEmpty }
        public var isEmpty: Bool { logged.isEmpty && open.isEmpty }

        /// The figure of what the day is: its first cardio, or stretching.
        public var symbol: String? {
            guard let kind else { return nil }
            if let activity = logged.first(where: { $0.kind == kind }) { return activity.symbol }
            return open.first { $0.kind == kind }?.symbol
        }

        /// "Incline walk 30 min", "Stretching 15 min": done first, then planned.
        public var parts: [String] {
            logged.map { "\($0.title) \($0.minutes) min" } + open.map { "\($0.title) \($0.minutes) min" }
        }

        /// "Cardio", "Stretching": the day's name when it holds no workout.
        public var title: String? {
            switch kind {
            case .cardio: return "Cardio"
            case .stretch: return "Stretching"
            default: return nil
            }
        }
    }

    /// A date's extras. Plans count from today on; a day gone by keeps only
    /// what was logged on it.
    public static func extras(on dateKey: String, today: String, plans: [ActivityPlan], activities: [DayActivity],
                              calendar: Calendar = .current) -> DayExtras {
        let logged = activities.on(dateKey).filter { $0.kind != .warmup }
        let open = dateKey < today ? [] : onDay(dateKey, plans: plans, activities: activities, calendar: calendar)
            .filter { $0.done == nil }
            .map(\.plan)
        return DayExtras(logged: logged, open: open)
    }
}
