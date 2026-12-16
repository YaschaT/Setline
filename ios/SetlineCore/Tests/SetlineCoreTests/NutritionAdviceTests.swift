import XCTest
@testable import SetlineCore

final class NutritionAdviceTests: XCTestCase {
    private var calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Brussels")!
        return calendar
    }()
    private let targets = NutritionTargets(calories: 2250, protein: 165, carbs: 240, fat: 70)
    private var today: Date { calendar.date(from: DateComponents(year: 2026, month: 12, day: 15, hour: 9))! }
    private var november: Date { calendar.date(from: DateComponents(year: 2026, month: 11, day: 20))! }
    private var september: Date { calendar.date(from: DateComponents(year: 2026, month: 9, day: 1))! }
    /// Mornings through November, three or four days apart.
    private let mornings = [1, 4, 8, 11, 15, 18, 22, 25, 29]

    private func food(_ day: Int, kcal: Double, protein: Double, carbs: Double, fat: Double) -> NutritionEntry {
        let date = calendar.date(from: DateComponents(year: 2026, month: 11, day: day, hour: 12))!
        return NutritionEntry(id: "f\(day)-\(kcal)", date: Schedule.dateKey(date, calendar: calendar), meal: "Lunch",
                              name: "Food", calories: kcal, protein: protein, carbs: carbs, fat: fat)
    }

    private func onTarget() -> [NutritionEntry] {
        (1...30).map { food($0, kcal: 2250, protein: 165, carbs: 240, fat: 70) }
    }

    private func weigh(_ day: Int, _ kg: Double, month: Int = 11) -> (date: Date, kg: Double) {
        (calendar.date(from: DateComponents(year: 2026, month: month, day: day, hour: 7))!, kg)
    }

    /// November's mornings on a straight line, `perDay` kilos a day from 80.
    private func line(_ perDay: Double) -> [(date: Date, kg: Double)] {
        mornings.map { weigh($0, 80 + perDay * Double($0 - 1)) }
    }

    private func report(_ entries: [NutritionEntry], weighIns: [(date: Date, kg: Double)] = [],
                        goal: WeightGoal? = nil, since: Date? = nil) -> MonthReport {
        MonthReport.make(entries: entries, targets: targets, month: november, today: today,
                         weighIns: weighIns, goal: goal, goalSince: since, calendar: calendar)
    }

    // MARK: - Weight

    func testTheMonthsWeightIsReadAlongALine() {
        let weight = MonthWeight.make(line(0.05))
        XCTAssertEqual(weight?.weighIns, 9)
        XCTAssertEqual(weight?.first, 80)
        XCTAssertEqual(weight?.last ?? 0, 81.4, accuracy: 1e-9)
        XCTAssertEqual(weight?.days, 28)
        XCTAssertEqual(weight?.weeklyKg ?? 0, 0.35, accuracy: 1e-9)
        XCTAssertLessThan(weight?.weeklyError ?? 1, 0.1)
    }

    func testAFewWeighInsGiveNoPace() {
        XCTAssertNil(MonthWeight.make([weigh(1, 80), weigh(15, 80.5), weigh(29, 81)])?.weeklyKg)
        XCTAssertNil(MonthWeight.make([weigh(1, 80), weigh(4, 80.2), weigh(8, 80.4), weigh(11, 80.6)])?.weeklyKg)
        XCTAssertNil(MonthWeight.make([]))
        XCTAssertEqual(MonthWeight.make([weigh(10, 80)])?.weighIns, 1)
    }

    // MARK: - Pace

    func testThePaceIsJudgedAgainstTheGoal() {
        let fast = MonthPace.judge(goal: .leanBulk, weeklyKg: 0.35, error: 0.06, kg: 81.4)
        XCTAssertEqual(fast.fit, .tooFast)
        XCTAssertEqual(fast.dailyKcalAdjustment, -250)
        XCTAssertEqual(fast.fitLabel, "Too fast")
        XCTAssertEqual(fast.targetText(), "a gain of 0.1–0.2 kg a week")
        XCTAssertEqual(fast.rangeText(), "a lean bulk asks for a gain of 0.1–0.2 kg a week")
        XCTAssertEqual(MonthPace.paceText(0.35), "gaining 0.35 kg a week")

        let slow = MonthPace.judge(goal: .cut, weeklyKg: -0.1, error: 0.05, kg: 80)
        XCTAssertEqual(slow.fit, .tooSlow)
        // 550 would close the gap; a target moves 500 at most at once.
        XCTAssertEqual(slow.dailyKcalAdjustment, -500)
        XCTAssertEqual(slow.rangeText(), "a cut asks for a loss of 0.4–0.8 kg a week")
        XCTAssertEqual(MonthPace.paceText(-0.1), "losing 0.1 kg a week")

        XCTAssertEqual(MonthPace.judge(goal: .cut, weeklyKg: 0.2, error: 0.05, kg: 80).fit, .wrongWay)
        XCTAssertEqual(MonthPace.judge(goal: .cut, weeklyKg: 0.2, error: 0.05, kg: 80).fitLabel, "Wrong way")
        XCTAssertEqual(MonthPace.judge(goal: .cut, weeklyKg: -0.5, error: 0.05, kg: 80).fit, .onTrack)
        XCTAssertNil(MonthPace.judge(goal: .cut, weeklyKg: -0.5, error: 0.05, kg: 80).dailyKcalAdjustment)

        let drifting = MonthPace.judge(goal: .maintain, weeklyKg: 0.3, error: 0.05, kg: 80)
        XCTAssertEqual(drifting.fit, .wrongWay)
        XCTAssertEqual(drifting.fitLabel, "Drifting")
        XCTAssertEqual(drifting.rangeText(), "maintaining asks to stay within 0.1 kg a week")
        XCTAssertEqual(MonthPace.paceText(0.02), "holding steady")
    }

    func testAGapSmallerThanTheScalesSwingIsUnclear() {
        let pace = MonthPace.judge(goal: .cut, weeklyKg: -0.35, error: 0.1, kg: 80)
        XCTAssertEqual(pace.fit, .unclear)
        XCTAssertNil(pace.dailyKcalAdjustment)
        XCTAssertFalse(pace.isOffTrack)
    }

    // MARK: - The month

    func testAWeightOffTheGoalIsWorthALookAndMovesTheTarget() {
        let report = report(onTarget(), weighIns: line(0.05), goal: .leanBulk, since: september)
        XCTAssertEqual(report.pace?.fit, .tooFast)
        XCTAssertEqual(report.headline, "One thing to look at")
        XCTAssertEqual(report.points.map { $0.text() }, [
            "Weight: gaining 0.35 kg a week; a lean bulk asks for a gain of 0.1–0.2 kg a week",
        ])
        // 2,250 eaten while storing 0.35 kg a week: 2,250 − 0.35 × 7,700 / 7.
        XCTAssertEqual(report.maintenance, 1850)
        XCTAssertEqual(report.bodyKg ?? 0, 81.4, accuracy: 1e-9)
        XCTAssertEqual(report.proteinPerKg ?? 0, 165 / 81.4, accuracy: 1e-9)
        XCTAssertEqual(report.fatShare ?? 0, 0.28, accuracy: 1e-9)
        XCTAssertEqual(report.advice, [
            MonthAdvice(
                topic: .target,
                title: "Lower your target to about 2,000 kcal",
                text: "You ate close to your target and were gaining 0.35 kg a week; a lean bulk asks for a gain of 0.1–0.2 kg a week. About 250 kcal a day less should bring it there. Give it two to three weeks of weigh-ins before the next change."
            ),
        ])
        XCTAssertEqual(report.statLines(), [
            "Weight: 80 → 81.4 kg, gaining 0.35 kg a week (9 weigh-ins)",
            "Goal: Lean bulk, a gain of 0.1–0.2 kg a week · too fast",
            "Maintenance from food and weight: about 1,850 kcal a day",
            "Protein: 2 g per kg body weight · Fat: 28 % of calories",
        ])
    }

    func testAPaceOnTheGoalKeepsTheTarget() {
        let report = report(onTarget(), weighIns: line(0.02), goal: .leanBulk, since: september)
        XCTAssertEqual(report.pace?.fit, .onTrack)
        XCTAssertEqual(report.verdict, .doingWell)
        XCTAssertEqual(report.detail, "Over 30 complete days, calories, protein, carbs and fat stayed close to your targets, and your weight moved as your goal asks.")
        XCTAssertEqual(report.advice.map(\.topic), [.keepTarget])
        XCTAssertEqual(report.advice.first?.text, "You ate close to your target and were gaining 0.15 kg a week: a lean bulk asks for a gain of 0.1–0.2 kg a week, so this is the right amount of food.")
        XCTAssertTrue(report.advice.first?.isPositive ?? false)
    }

    func testEatingOffTheTargetComesBeforeChangingIt() {
        let over = (1...30).map { food($0, kcal: 2700, protein: 165, carbs: 240, fat: 70) }
        let plain = report(over)
        XCTAssertEqual(plain.advice.first, MonthAdvice(
            topic: .adherence,
            title: "Get closer to your target first",
            text: "You averaged 2,700 kcal a day, 450 over your 2,250 kcal target. Bring the average within about 100 kcal before changing the target, so the scale can show whether the target itself is right."
        ))

        // On a bulk, gaining as it should on 2,700: the target is what's off.
        let bulk = report(over, weighIns: line(0.05), goal: .bulk, since: september)
        XCTAssertEqual(bulk.pace?.fit, .onTrack)
        XCTAssertEqual(bulk.advice.first, MonthAdvice(
            topic: .target,
            title: "Make your target 2,700 kcal",
            text: "You averaged 2,700 kcal a day, 450 over your 2,250 kcal target, and were gaining 0.35 kg a week — right for a bulk. A target you actually eat to is easier to keep."
        ))
    }

    func testProteinFatAndWeekendsInTheMonthsOwnNumbers() {
        // Weekdays 2,100 kcal, weekends 2,600: on average right on target.
        let entries = (1...30).map { day -> NutritionEntry in
            let date = calendar.date(from: DateComponents(year: 2026, month: 11, day: day))!
            let weekday = calendar.component(.weekday, from: date)
            return weekday == 1 || weekday == 7
                ? food(day, kcal: 2600, protein: 120, carbs: 400, fat: 50)
                : food(day, kcal: 2100, protein: 110, carbs: 330, fat: 40)
        }
        let report = report(entries, weighIns: [weigh(10, 80)])
        XCTAssertEqual(report.weekend, WeekendGap(weekend: 2600, weekday: 2100))
        XCTAssertNil(report.maintenance)
        XCTAssertEqual(report.points.map(\.topic), [.protein, .carbs, .fat])
        // Protein, fat, weekends, weigh-ins, the goal: the first four.
        XCTAssertEqual(report.advice.map(\.topic), [.protein, .fat, .weekends, .weighIns])
        XCTAssertEqual(report.advice.map(\.text), [
            "You averaged 113 g a day, 1.4 g per kilo. For lifting, 1.6–2.2 g per kilo builds and keeps muscle: about 130–175 g a day for you. A protein source at every meal — eggs, quark or skyr, chicken, fish, tofu or legumes — closes most of the gap.",
            "Fat was 17 % of your calories. At least 20–25 % — about 50–65 g a day at your intake — keeps hormones and the vitamins that need fat on track. Olive oil, nuts, eggs and oily fish are easy ways in.",
            "Saturdays and Sundays came to 500 kcal a day more than weekdays (2,600 kcal against 2,100 kcal). Deciding the weekend's meals ahead keeps the week's average where you want it.",
            "One weigh-in this month. Weigh 3–4 mornings a week — after the toilet, before eating or drinking — so the next summary can read your trend and check the target against it.",
        ])
        XCTAssertTrue(report.statLines().contains("Weekends: +500 kcal a day against weekdays"))
        XCTAssertTrue(report.statLines().contains("Weight: 80 kg (1 weigh-in)"))
    }

    func testTheGoalsFirstWeekIsLeftOutOfThePace() {
        // Set on the 10th: from the 17th on, four weigh-ins over 11 days.
        let since = calendar.date(from: DateComponents(year: 2026, month: 11, day: 10, hour: 9))!
        let report = report(onTarget(), weighIns: line(0.05), goal: .cut, since: since)
        XCTAssertNotNil(report.weight?.weeklyKg)
        XCTAssertNil(report.pace)
        XCTAssertEqual(report.verdict, .doingWell)
        XCTAssertEqual(report.advice.map(\.topic), [.keepGoing])

        // A goal set after the month says nothing about it.
        let later = calendar.date(from: DateComponents(year: 2026, month: 12, day: 3))!
        XCTAssertNil(self.report(onTarget(), weighIns: line(0.05), goal: .cut, since: later).pace)
    }

    func testWeighInsOutsideTheMonthStayOut() {
        let weighIns = line(0.05) + [weigh(30, 70, month: 10), weigh(1, 90, month: 12)]
        let report = report(onTarget(), weighIns: weighIns)
        XCTAssertEqual(report.weight?.weighIns, 9)
        XCTAssertEqual(report.bodyKg ?? 0, 81.4, accuracy: 1e-9)
    }

    func testWithoutWeighInsOrAGoalTheAdviceAsksForThem() {
        let report = report(onTarget())
        XCTAssertEqual(report.advice.map(\.topic), [.weighIns, .goal])
        XCTAssertEqual(report.advice.first?.title, "Weigh in through the month")
        // Choosing a goal is the app's business, not the dietitian's.
        XCTAssertFalse(report.text().contains("Choose your goal"))
        XCTAssertTrue(report.text().contains("• Weigh in through the month. No weigh-ins this month."))
    }

    func testAWeekendGapNeedsEnoughDaysOfBoth() {
        let entries = (2...6).map { food($0, kcal: 2200, protein: 160, carbs: 240, fat: 70) } + [food(7, kcal: 3000, protein: 160, carbs: 300, fat: 90)]
        XCTAssertNil(report(entries).weekend)
    }
}
