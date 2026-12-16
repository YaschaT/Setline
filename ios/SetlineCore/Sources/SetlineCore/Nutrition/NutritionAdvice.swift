import Foundation

/// The month's weigh-ins: where the scale started and ended, and the pace
/// between, read the way the goal check reads it — a least-squares line,
/// so one heavy morning doesn't move it.
public struct MonthWeight: Equatable, Sendable {
    /// Weigh-ins in the month.
    public let weighIns: Int
    /// The month's first and last weigh-in, kilos.
    public let first: Double
    public let last: Double
    /// Days from the first weigh-in to the last.
    public let days: Int
    /// The line's pace, kilos a week; nil with too few weigh-ins to read one.
    public let weeklyKg: Double?
    /// How sure that pace is: its standard error, kilos a week.
    public let weeklyError: Double?

    public init(weighIns: Int, first: Double, last: Double, days: Int, weeklyKg: Double?, weeklyError: Double?) {
        self.weighIns = weighIns
        self.first = first
        self.last = last
        self.days = days
        self.weeklyKg = weeklyKg
        self.weeklyError = weeklyError
    }

    /// Nil without a weigh-in.
    public static func make(_ weighIns: [(date: Date, kg: Double)]) -> MonthWeight? {
        let sorted = weighIns.filter { $0.kg > 0 }.sorted { $0.date < $1.date }
        guard let first = sorted.first, let last = sorted.last else { return nil }
        let pace = trend(sorted)
        return MonthWeight(
            weighIns: sorted.count,
            first: first.kg,
            last: last.kg,
            days: Int((last.date.timeIntervalSince(first.date) / 86_400).rounded()),
            weeklyKg: pace?.weekly,
            weeklyError: pace?.error
        )
    }

    /// The least-squares pace and its standard error, kilos a week. The
    /// scatter around the line is pooled with the typical day-to-day swing,
    /// as the goal check does, so a few lucky weigh-ins don't look certain.
    /// Nil with fewer than four weigh-ins, or under two weeks apart.
    static func trend(_ points: [(date: Date, kg: Double)]) -> (weekly: Double, error: Double)? {
        guard points.count >= GoalCheck.minimumWeighIns, let start = points.first?.date, let end = points.last?.date,
              Int((end.timeIntervalSince(start) / 86_400).rounded()) >= GoalCheck.minimumDays
        else { return nil }
        let xs = points.map { $0.date.timeIntervalSince(start) / 86_400 }
        let ys = points.map(\.kg)
        let n = Double(points.count)
        let mx = xs.reduce(0, +) / n, my = ys.reduce(0, +) / n
        let sxx = zip(xs, xs).map { ($0 - mx) * ($1 - mx) }.reduce(0, +)
        guard sxx > 0 else { return nil }
        let sxy = zip(xs, ys).map { ($0 - mx) * ($1 - my) }.reduce(0, +)
        let slope = sxy / sxx
        let residuals = zip(xs, ys).map { x, y in y - (my + slope * (x - mx)) }
        let swing = GoalCheck.typicalSwing * (points.last?.kg ?? 0)
        let variance = (residuals.map { $0 * $0 }.reduce(0, +) + GoalCheck.swingWeight * swing * swing)
            / (n - 2 + GoalCheck.swingWeight)
        return (slope * 7, (variance / sxx).squareRoot() * 7)
    }
}

/// The month's weight pace against the goal, and what to do about it.
public struct MonthPace: Equatable, Sendable {
    public enum Fit: String, Equatable, Sendable {
        case onTrack, tooSlow, tooFast, wrongWay
        /// Outside the range by less than the weigh-ins' own uncertainty.
        case unclear
    }

    public let goal: WeightGoal
    /// Kilos a week; negative is a loss.
    public let weeklyKg: Double
    /// The goal's range in kilos a week at this weight.
    public let targetKg: ClosedRange<Double>
    public let fit: Fit
    /// About how many kcal a day more (positive) or less (negative) would
    /// bring the pace to the middle of the range; nil when on track or
    /// unclear. Never more than `maximumStep` at once.
    public let dailyKcalAdjustment: Int?

    public init(goal: WeightGoal, weeklyKg: Double, targetKg: ClosedRange<Double>, fit: Fit, dailyKcalAdjustment: Int?) {
        self.goal = goal
        self.weeklyKg = weeklyKg
        self.targetKg = targetKg
        self.fit = fit
        self.dailyKcalAdjustment = dailyKcalAdjustment
    }

    /// Dietitians change a target in steps; a bigger gap is closed over
    /// more than one month.
    public static let maximumStep = 500

    public var isOffTrack: Bool { fit == .tooSlow || fit == .tooFast || fit == .wrongWay }

    /// Off track only when the gap to the range is bigger than the pace's
    /// own uncertainty, as the goal check rules.
    public static func judge(goal: WeightGoal, weeklyKg weekly: Double, error: Double, kg: Double) -> MonthPace {
        let range = goal.weeklyRange
        let target = (range.lowerBound * kg)...(range.upperBound * kg)
        let gap = weekly < target.lowerBound ? target.lowerBound - weekly
            : weekly > target.upperBound ? weekly - target.upperBound : 0
        let fit: Fit
        if target.contains(weekly) {
            fit = .onTrack
        } else if gap < GoalCheck.confidence * error {
            fit = .unclear
        } else {
            let wantsGain = target.lowerBound > 0, wantsLoss = target.upperBound < 0
            if (wantsGain && weekly < 0) || (wantsLoss && weekly > 0) {
                fit = .wrongWay
            } else if wantsGain || wantsLoss {
                fit = abs(weekly) < min(abs(target.lowerBound), abs(target.upperBound)) ? .tooSlow : .tooFast
            } else {
                fit = .wrongWay
            }
        }
        var adjustment: Int?
        if fit != .onTrack, fit != .unclear {
            let middle = (target.lowerBound + target.upperBound) / 2
            let step = Int(((middle - weekly) * GoalCheck.kcalPerKg / 7 / 50).rounded()) * 50
            adjustment = max(-maximumStep, min(maximumStep, step))
        }
        return MonthPace(goal: goal, weeklyKg: weekly, targetKg: target, fit: fit, dailyKcalAdjustment: adjustment)
    }

    /// "gaining 0.35 kg a week", "holding steady"
    public static func paceText(_ weekly: Double, display: NumberDisplay = .english) -> String {
        let kg = step(weekly)
        if kg == 0 { return "holding steady" }
        return "\(weekly > 0 ? "gaining" : "losing") \(display.number(Decimal(kg))) kg a week"
    }

    /// "a gain of 0.1–0.2 kg a week", "staying within 0.1 kg a week"
    public func targetText(display: NumberDisplay = .english) -> String {
        let low = Self.step(min(abs(targetKg.lowerBound), abs(targetKg.upperBound)))
        let high = Self.step(max(abs(targetKg.lowerBound), abs(targetKg.upperBound)))
        let span = low == high ? display.number(Decimal(high)) : "\(display.number(Decimal(low)))–\(display.number(Decimal(high)))"
        if targetKg.upperBound < 0 { return "a loss of \(span) kg a week" }
        if targetKg.lowerBound > 0 { return "a gain of \(span) kg a week" }
        return "staying within \(display.number(Decimal(high))) kg a week"
    }

    /// "a lean bulk asks for a gain of 0.1–0.2 kg a week"
    public func rangeText(display: NumberDisplay = .english) -> String {
        let target = targetText(display: display)
        if targetKg.upperBound < 0 || targetKg.lowerBound > 0 { return "\(Self.phrase(goal)) asks for \(target)" }
        return "\(Self.phrase(goal)) asks to stay within \(target.replacingOccurrences(of: "staying within ", with: ""))"
    }

    /// "On track", "Too fast"
    public var fitLabel: String {
        switch fit {
        case .onTrack: return "On track"
        case .tooSlow: return "Too slow"
        case .tooFast: return "Too fast"
        case .wrongWay: return goal == .maintain || goal == .recomp ? "Drifting" : "Wrong way"
        case .unclear: return "Not clear yet"
        }
    }

    /// "a cut", "maintaining"
    public static func phrase(_ goal: WeightGoal) -> String {
        switch goal {
        case .cut: return "a cut"
        case .maintain: return "maintaining"
        case .recomp: return "a recomp"
        case .leanBulk: return "a lean bulk"
        case .bulk: return "a bulk"
        }
    }

    /// Kilos a week to the nearest 0.05: a scale's pace means no more.
    static func step(_ kg: Double) -> Double { (abs(kg) * 20).rounded() / 20 }
}

/// Saturdays and Sundays against the weekdays, kcal a day, over the
/// complete days of each.
public struct WeekendGap: Equatable, Sendable {
    public let weekend: Double
    public let weekday: Double
    public var gap: Double { weekend - weekday }
    /// A gap smaller than this is the normal swing between days: not shown.
    public static let noticeable = 100.0
    public var isNoticeable: Bool { abs(gap) >= Self.noticeable }

    public init(weekend: Double, weekday: Double) {
        self.weekend = weekend
        self.weekday = weekday
    }

    /// Two complete weekend days and four weekdays at least.
    public static func make(_ days: [NutritionHistory.Day], calendar: Calendar = .current) -> WeekendGap? {
        let complete = days.filter(\.isComplete)
        // Saturday and Sunday, wherever the phone is set.
        func isWeekend(_ day: NutritionHistory.Day) -> Bool {
            let weekday = calendar.component(.weekday, from: day.date)
            return weekday == 1 || weekday == 7
        }
        let weekend = complete.filter(isWeekend)
        let weekday = complete.filter { !isWeekend($0) }
        guard weekend.count >= 2, weekday.count >= 4 else { return nil }
        return WeekendGap(
            weekend: weekend.reduce(0) { $0 + $1.summary.calories } / Double(weekend.count),
            weekday: weekday.reduce(0) { $0 + $1.summary.calories } / Double(weekday.count)
        )
    }
}

/// One piece of advice for the month ahead, in the way a sports dietitian
/// would put it: what to change, by how much, and why. General guidance
/// from the sports-nutrition literature (see `EnergyCheck.sources`), not a
/// diagnosis.
public struct MonthAdvice: Equatable, Sendable, Identifiable {
    public enum Topic: String, Equatable, Sendable {
        case logging, adherence, target, keepTarget, protein, fat, weekends, weighIns, goal, keepGoing
    }

    public let topic: Topic
    /// "Lower your target to about 2,000 kcal"
    public let title: String
    /// Why, in the month's own numbers.
    public let text: String

    public init(topic: Topic, title: String, text: String) {
        self.topic = topic
        self.title = title
        self.text = text
    }

    public var id: String { topic.rawValue }
    /// Advice to keep things as they are rather than change something.
    public var isPositive: Bool { topic == .keepTarget || topic == .keepGoing }

    /// At most this many, the most important first.
    public static let maximum = 4
    /// Weekends this many kcal a day above the weekdays are worth a word.
    public static let weekendGap = 300.0
    /// Fat under this share of the calories is too little; over the other,
    /// it crowds out the carbs training runs on.
    public static let fatShare = 0.20 ... 0.40
    /// Protein for lifting without a goal: the Morton et al. range.
    public static let proteinPerKg = 1.6 ... 2.2

    /// What the month asks for, most important first: logging, then eating
    /// to the target, then the target itself against the scale, protein,
    /// fat, weekends, weigh-ins and the goal.
    static func make(
        targets: NutritionTargets?,
        averages: MacroAverages?,
        counted: Int,
        complete: Int,
        weight: MonthWeight?,
        pace: MonthPace?,
        goal: WeightGoal?,
        bodyKg: Double?,
        weekend: WeekendGap?,
        display: NumberDisplay = .english
    ) -> [MonthAdvice] {
        var out: [MonthAdvice] = []
        let enough = averages != nil && complete >= MonthReport.minimumDays

        if counted >= MonthReport.minimumDays, Double(complete) < Double(counted) * MonthReport.loggingShare {
            out.append(MonthAdvice(
                topic: .logging,
                title: "Log every day in full",
                text: "\(complete) of \(counted) days were logged in full. Write the off days down too, even roughly: the averages can only use the days that are there."
            ))
        }

        if enough, let averages, let target = targets?.calories, target > 0 {
            let kcal = display.kcal(Decimal(averages.calories.rounded()))
            let gap = display.whole(Decimal(abs(averages.calories - Double(target)).rounded()))
            let side = averages.calories > Double(target) ? "over" : "under"
            let fit = NutritionHistory.fit(calories: averages.calories, target: target, judgesCompleteness: false)
            if fit.isMeaningful {
                if let pace, pace.fit == .onTrack {
                    let suggested = round50(averages.calories)
                    out.append(MonthAdvice(
                        topic: .target,
                        title: "Make your target \(display.kcal(Decimal(suggested)))",
                        text: "You averaged \(kcal) a day, \(gap) \(side) your \(display.kcal(Decimal(target))) target, and were \(MonthPace.paceText(pace.weeklyKg, display: display)) — right for \(MonthPace.phrase(pace.goal)). A target you actually eat to is easier to keep."
                    ))
                } else {
                    out.append(MonthAdvice(
                        topic: .adherence,
                        title: "Get closer to your target first",
                        text: "You averaged \(kcal) a day, \(gap) \(side) your \(display.kcal(Decimal(target))) target. Bring the average within about 100 kcal before changing the target, so the scale can show whether the target itself is right."
                    ))
                }
            } else if let pace {
                let paceText = MonthPace.paceText(pace.weeklyKg, display: display)
                if pace.fit == .onTrack {
                    out.append(MonthAdvice(
                        topic: .keepTarget,
                        title: "Keep your target",
                        text: "You ate close to your target and were \(paceText): \(pace.rangeText(display: display)), so this is the right amount of food."
                    ))
                } else if pace.isOffTrack, let step = pace.dailyKcalAdjustment, step != 0 {
                    let suggested = round50(averages.calories + Double(step))
                    out.append(MonthAdvice(
                        topic: .target,
                        title: "\(step < 0 ? "Lower" : "Raise") your target to about \(display.kcal(Decimal(suggested)))",
                        text: "You ate close to your target and were \(paceText); \(pace.rangeText(display: display)). About \(display.whole(Decimal(abs(step)))) kcal a day \(step < 0 ? "less" : "more") should bring it there. Give it two to three weeks of weigh-ins before the next change."
                    ))
                }
            }
        }

        if enough, let averages, let bodyKg, bodyKg > 0 {
            let perKg = averages.protein / bodyKg
            let range = goal?.proteinPerKg ?? proteinPerKg
            if perKg < range.lowerBound * 0.95 {
                let low = round5(range.lowerBound * bodyKg), high = round5(range.upperBound * bodyKg)
                let why = goal == .cut
                    ? "On a cut, \(perKgText(range, display: display)) g per kilo holds on to muscle"
                    : "For lifting, \(perKgText(range, display: display)) g per kilo builds and keeps muscle"
                out.append(MonthAdvice(
                    topic: .protein,
                    title: "Eat more protein",
                    text: "You averaged \(display.whole(Decimal(averages.protein.rounded()))) g a day, \(display.number(Decimal((perKg * 10).rounded() / 10))) g per kilo. \(why): about \(display.whole(Decimal(low)))–\(display.whole(Decimal(high))) g a day for you. A protein source at every meal — eggs, quark or skyr, chicken, fish, tofu or legumes — closes most of the gap."
                ))
            }
        }

        if enough, let averages, averages.calories > 0 {
            let share = averages.fat * 9 / averages.calories
            let percent = display.whole(Decimal((share * 100).rounded()))
            if share < fatShare.lowerBound {
                let low = round5(0.20 * averages.calories / 9), high = round5(0.25 * averages.calories / 9)
                out.append(MonthAdvice(
                    topic: .fat,
                    title: "Keep a little more fat in",
                    text: "Fat was \(percent) % of your calories. At least 20–25 % — about \(display.whole(Decimal(low)))–\(display.whole(Decimal(high))) g a day at your intake — keeps hormones and the vitamins that need fat on track. Olive oil, nuts, eggs and oily fish are easy ways in."
                ))
            } else if share > fatShare.upperBound {
                let low = round5(0.25 * averages.calories / 9), high = round5(0.35 * averages.calories / 9)
                out.append(MonthAdvice(
                    topic: .fat,
                    title: "Swap some fat for carbs",
                    text: "Fat was \(percent) % of your calories, which leaves less room for the carbs that fuel training. Around 25–35 % is usual: about \(display.whole(Decimal(low)))–\(display.whole(Decimal(high))) g a day at your intake."
                ))
            }
        }

        if enough, let weekend, weekend.gap >= weekendGap {
            out.append(MonthAdvice(
                topic: .weekends,
                title: "Plan the weekends",
                text: "Saturdays and Sundays came to \(display.whole(Decimal(weekend.gap.rounded()))) kcal a day more than weekdays (\(display.kcal(Decimal(weekend.weekend.rounded()))) against \(display.kcal(Decimal(weekend.weekday.rounded())))). Deciding the weekend's meals ahead keeps the week's average where you want it."
            ))
        }

        if weight?.weeklyKg == nil {
            let count = weight?.weighIns ?? 0
            out.append(MonthAdvice(
                topic: .weighIns,
                title: count == 0 ? "Weigh in through the month" : "Weigh in more often",
                text: "\(count == 0 ? "No weigh-ins" : count == 1 ? "One weigh-in" : "\(count) weigh-ins") this month. Weigh 3–4 mornings a week — after the toilet, before eating or drinking — so the next summary can read your trend and check the target against it."
            ))
        }

        if goal == nil {
            out.append(MonthAdvice(
                topic: .goal,
                title: "Choose your goal",
                text: "Pick cut, maintain or bulk on Progress, so the summary can check your weight against what you're after."
            ))
        }

        if out.isEmpty, enough {
            out.append(MonthAdvice(
                topic: .keepGoing,
                title: "Keep going",
                text: "Calories, protein, carbs and fat all fit your targets this month. Keep the same targets next month."
            ))
        }
        return Array(out.prefix(maximum))
    }

    static func round50(_ value: Double) -> Int { Int((value / 50).rounded()) * 50 }
    static func round5(_ value: Double) -> Int { Int((value / 5).rounded()) * 5 }

    /// "1.6–2.2"
    static func perKgText(_ range: ClosedRange<Double>, display: NumberDisplay) -> String {
        "\(display.number(Decimal(range.lowerBound)))–\(display.number(Decimal(range.upperBound)))"
    }
}
