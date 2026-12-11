import Foundation

/// Cardio, stretching or a warm-up done on a day, next to (or instead of)
/// the workout: what it was, how long, and the few settings worth keeping —
/// an incline walk's incline and speed, a bike's level, the heart-rate zone.
/// Kept with the account (`iosDayActivities`), newest first, so the phone
/// and the web show the same day.
public struct DayActivity: Codable, Equatable, Sendable, Identifiable {
    public enum Kind: String, Codable, CaseIterable, Sendable {
        case cardio, stretch, warmup
    }

    /// The cardio machines (or ways) a gym offers, each with the one or
    /// two settings people actually set on it.
    public enum Machine: String, Codable, CaseIterable, Sendable {
        case inclineWalk, walk, run, bike, rower, stairs, elliptical

        public var title: String {
            switch self {
            case .inclineWalk: return "Incline walk"
            case .walk: return "Walk"
            case .run: return "Run"
            case .bike: return "Bike"
            case .rower: return "Rower"
            case .stairs: return "Stair climber"
            case .elliptical: return "Cross trainer"
            }
        }

        public var settings: [Setting] {
            switch self {
            case .inclineWalk: return [.incline, .speed]
            case .walk, .run: return [.speed]
            case .bike, .rower, .stairs, .elliptical: return [.level]
            }
        }

        /// A sensible first setting: the common 12 % / 5 km/h incline walk,
        /// an easy pace on the flat, a middle level on the rest.
        public var defaults: (minutes: Int, incline: Double?, speed: Double?, level: Int?) {
            switch self {
            case .inclineWalk: return (30, 12, 5.0, nil)
            case .walk: return (30, nil, 5.5, nil)
            case .run: return (20, nil, 9.0, nil)
            case .bike, .elliptical: return (20, nil, nil, 8)
            case .rower: return (15, nil, nil, 5)
            case .stairs: return (15, nil, nil, 6)
            }
        }
    }

    public enum Setting: String, Sendable {
        case incline, speed, level
    }

    public var id: String
    /// The day it belongs to, `yyyy-MM-dd`.
    public var date: String
    public var kind: Kind
    /// Cardio only.
    public var machine: Machine?
    public var minutes: Int
    /// Percent.
    public var incline: Double?
    /// Kilometres an hour.
    public var speed: Double?
    public var level: Int?
    /// Heart-rate zone 1…5; nil when not said.
    public var zone: Int?
    /// A follow-along video or page, for stretching.
    public var link: String?
    /// The moves of a warm-up, by name.
    public var moves: [String]?
    /// The plan it was started from (`ActivityPlan.id`), which it ticks off.
    public var planID: String?
    /// When it was logged, seconds since 1970 (a number, so both clients
    /// read it the same way).
    public var loggedAt: Double

    public init(id: String = UUID().uuidString, date: String, kind: Kind, machine: Machine? = nil, minutes: Int,
                incline: Double? = nil, speed: Double? = nil, level: Int? = nil, zone: Int? = nil,
                link: String? = nil, moves: [String]? = nil, loggedAt: Date = Date()) {
        self.id = id
        self.date = date
        self.kind = kind
        self.machine = machine
        self.minutes = minutes
        self.incline = incline
        self.speed = speed
        self.level = level
        self.zone = zone
        self.link = link
        self.moves = moves
        self.loggedAt = loggedAt.timeIntervalSince1970
    }

    public var title: String {
        switch kind {
        case .cardio: return machine?.title ?? "Cardio"
        case .stretch: return "Stretching"
        case .warmup: return "Warm-up"
        }
    }

    /// "figure.walk" and the like, for the row.
    public var symbol: String {
        switch kind {
        case .cardio:
            switch machine {
            case .run: return "figure.run"
            case .bike: return "figure.indoor.cycle"
            case .rower: return "figure.rower"
            case .stairs: return "figure.stair.stepper"
            case .elliptical: return "figure.elliptical"
            case .inclineWalk, .walk, nil: return "figure.walk"
            }
        case .stretch: return "figure.cooldown"
        case .warmup: return "flame"
        }
    }

    /// "30 min · 12 % · 5 km/h · Zone 2": only what was set.
    public var summary: String {
        var parts = ["\(minutes) min"]
        if kind == .cardio, let machine {
            for setting in machine.settings {
                switch setting {
                case .incline: if let incline { parts.append("\(Self.number(incline)) %") }
                case .speed: if let speed { parts.append("\(Self.number(speed)) km/h") }
                case .level: if let level { parts.append("level \(level)") }
                }
            }
        }
        if let zone { parts.append("Zone \(zone)") }
        if kind == .warmup, let moves, !moves.isEmpty { parts.append(moves.count == 1 ? "1 move" : "\(moves.count) moves") }
        return parts.joined(separator: " · ")
    }

    /// "5", "5.5", "12": no trailing zero, a point for the decimal.
    public static func number(_ value: Double) -> String {
        let rounded = (value * 10).rounded() / 10
        return rounded == rounded.rounded() ? String(Int(rounded)) : String(format: "%.1f", rounded)
    }
}

public extension Array where Element == DayActivity {
    /// The day's, oldest first, the order they were done in.
    func on(_ dateKey: String) -> [DayActivity] {
        filter { $0.date == dateKey }.sorted { $0.loggedAt < $1.loggedAt }
    }

    /// The last time this machine was used, to start from its settings.
    func last(_ machine: DayActivity.Machine) -> DayActivity? {
        filter { $0.machine == machine }.max { $0.loggedAt < $1.loggedAt }
    }

    func last(_ kind: DayActivity.Kind) -> DayActivity? {
        filter { $0.kind == kind }.max { $0.loggedAt < $1.loggedAt }
    }
}

// MARK: - Heart-rate zones

/// The five zones as shares of maximum heart rate, the maximum estimated
/// from age with Tanaka's formula (208 − 0.7 × age), which fits adults
/// better than 220 − age.
public enum HeartZone {
    public static let zones = 1...5

    public static func maxHeartRate(age: Int) -> Int {
        Int((208 - 0.7 * Double(age)).rounded())
    }

    /// Zone 2 at 30: about 112–131 bpm.
    public static func range(zone: Int, age: Int) -> ClosedRange<Int> {
        let max = Double(maxHeartRate(age: age))
        let low = 0.4 + 0.1 * Double(zone)
        return Int((max * low).rounded())...Int((max * (low + 0.1)).rounded())
    }

    /// How the zone feels, in a line: what to go by without a watch.
    public static func feel(_ zone: Int) -> String {
        switch zone {
        case 1: return "Very easy: a warm-up pace."
        case 2: return "Easy: you can still talk in full sentences."
        case 3: return "Steady: talking takes effort."
        case 4: return "Hard: a few words at a time."
        default: return "All out: no talking."
        }
    }
}

// MARK: - A warm-up for the workout

/// Five minutes or so before the first lift, chosen from what the workout
/// trains: a few minutes of easy cardio to get warm, then four dynamic or
/// band moves for the joints the day loads. Static holds are left for
/// after training, and each lift still has its own ramp-up sets.
public struct GeneralWarmup: Equatable, Sendable {
    public struct Move: Equatable, Sendable, Identifiable {
        public let id: String
        public let name: String
        /// "15 reps", "10 per side", "3 min easy".
        public let detail: String
        public let seconds: Int
        public let band: Bool
    }

    public let moves: [Move]
    public var seconds: Int { moves.reduce(0) { $0 + $1.seconds } }
    public var minutes: Int { Int((Double(seconds) / 60).rounded()) }

    enum Region: CaseIterable { case push, pull, legs, core }

    static let pulse = Move(id: "easy-cardio", name: "Easy cardio", detail: "3 min · bike or rower", seconds: 180, band: false)

    static let library: [Region: [Move]] = [
        .push: [
            Move(id: "band-pull-apart", name: "Band pull-aparts", detail: "15 reps", seconds: 40, band: true),
            Move(id: "band-external-rotation", name: "Band external rotations", detail: "12 per side", seconds: 50, band: true),
            Move(id: "scap-push-up", name: "Scap push-ups", detail: "10 reps", seconds: 30, band: false),
            Move(id: "arm-circles", name: "Arm circles", detail: "10 each way", seconds: 30, band: false),
        ],
        .pull: [
            Move(id: "band-face-pull", name: "Band face pulls", detail: "15 reps", seconds: 40, band: true),
            Move(id: "cat-cow", name: "Cat-cow", detail: "8 slow reps", seconds: 40, band: false),
            Move(id: "dead-hang", name: "Dead hang", detail: "20 seconds", seconds: 30, band: false),
            Move(id: "arm-circles", name: "Arm circles", detail: "10 each way", seconds: 30, band: false),
        ],
        .legs: [
            Move(id: "leg-swings", name: "Leg swings", detail: "10 per side", seconds: 45, band: false),
            Move(id: "glute-bridge", name: "Glute bridges", detail: "12 reps", seconds: 40, band: false),
            Move(id: "bodyweight-squat", name: "Bodyweight squats", detail: "12 reps", seconds: 40, band: false),
            Move(id: "band-lateral-walk", name: "Band lateral walks", detail: "10 steps each way", seconds: 45, band: true),
        ],
        .core: [
            Move(id: "worlds-greatest-stretch", name: "World's greatest stretch", detail: "4 per side", seconds: 60, band: false),
            Move(id: "dead-bug", name: "Dead bugs", detail: "8 per side", seconds: 40, band: false),
        ],
    ]

    static func region(_ muscle: Muscle) -> Region {
        switch muscle {
        case .chestUpper, .chestMid, .frontDelt, .sideDelt, .triceps: return .push
        case .lat, .upperBack, .rearDelt, .trap, .biceps, .forearm: return .pull
        case .glute, .hamstring, .quad, .adductor, .calf, .lowerBack: return .legs
        case .abs, .obliques: return .core
        }
    }

    /// The warm-up for these exercises. Exercises Setline knows nothing
    /// about (your own) are left out; with none it knows, a full-body one.
    public static func make(exerciseIDs: [String]) -> GeneralWarmup {
        var load: [Region: Double] = [:]
        for id in exerciseIDs {
            for part in ExerciseMetadata.attributes[id]?.primaryMuscles ?? [] {
                load[region(part.muscle), default: 0] += part.weight
            }
        }
        let total = load.values.reduce(0, +)
        // The regions that carry at least a quarter of the work, heaviest first.
        var regions = Region.allCases
            .filter { total > 0 && (load[$0] ?? 0) / total >= 0.25 }
            .sorted { (load[$0] ?? 0) > (load[$1] ?? 0) }
        if regions.isEmpty { regions = [.legs, .push, .pull] }

        // Taken in turn from each region's list, four in all, none twice.
        var picked: [Move] = []
        var round = 0
        while picked.count < 4, round < 4 {
            for region in regions where picked.count < 4 {
                let list = library[region] ?? []
                if round < list.count, !picked.contains(where: { $0.id == list[round].id }) {
                    picked.append(list[round])
                }
            }
            round += 1
        }
        return GeneralWarmup(moves: [pulse] + picked)
    }
}

// MARK: - The timer

/// Where a timed routine is after so many seconds: which step, and how
/// long is left in it. Read from the clock, never from ticks, so a phone
/// that slept still lands on the right step.
public enum RoutineClock {
    /// Nil once every step is done.
    public static func position(durations: [Int], elapsed: Double) -> (index: Int, remaining: Double)? {
        var start = 0.0
        for (index, seconds) in durations.enumerated() {
            let end = start + Double(seconds)
            if elapsed < end { return (index, end - elapsed) }
            start = end
        }
        return nil
    }

    /// The seconds at which a step starts, to jump to it.
    public static func start(of index: Int, durations: [Int]) -> Double {
        Double(durations.prefix(max(0, index)).reduce(0, +))
    }

    /// "4:05", "0:30", "12:00".
    public static func label(_ seconds: Double) -> String {
        let whole = max(0, Int(seconds.rounded(.up)))
        return "\(whole / 60):" + String(format: "%02d", whole % 60)
    }
}
