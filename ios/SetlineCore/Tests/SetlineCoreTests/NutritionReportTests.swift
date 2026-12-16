import XCTest
@testable import SetlineCore

final class NutritionReportTests: XCTestCase {
    private var calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Brussels")!
        return calendar
    }()
    private let targets = NutritionTargets(calories: 2250, protein: 165, carbs: 240, fat: 70)
    private var today: Date { calendar.date(from: DateComponents(year: 2026, month: 12, day: 15, hour: 9))! }
    private var november: Date { calendar.date(from: DateComponents(year: 2026, month: 11, day: 20))! }
    private var december: Date { calendar.date(from: DateComponents(year: 2026, month: 12, day: 3))! }

    private func food(_ month: Int, _ day: Int, kcal: Double, protein: Double, carbs: Double, fat: Double) -> NutritionEntry {
        let date = calendar.date(from: DateComponents(year: 2026, month: month, day: day, hour: 12))!
        return NutritionEntry(id: "f\(month)-\(day)-\(kcal)", date: Schedule.dateKey(date, calendar: calendar), meal: "Lunch",
                              name: "Food", calories: kcal, protein: protein, carbs: carbs, fat: fat)
    }

    private func back(_ days: Int, kcal: Double, protein: Double, carbs: Double, fat: Double) -> NutritionEntry {
        let date = calendar.date(byAdding: .day, value: -days, to: today)!
        return NutritionEntry(id: "b\(days)-\(kcal)", date: Schedule.dateKey(date, calendar: calendar), meal: "Lunch",
                              name: "Food", calories: kcal, protein: protein, carbs: carbs, fat: fat)
    }

    // MARK: - Averages

    func testAveragesLeaveOutPartlyLoggedDays() {
        let history = NutritionHistory.make(
            entries: [back(1, kcal: 2200, protein: 150, carbs: 230, fat: 70),
                      back(2, kcal: 2400, protein: 170, carbs: 250, fat: 80),
                      back(3, kcal: 600, protein: 30, carbs: 60, fat: 20)],
            targets: targets, days: 7, before: today, calendar: calendar)
        let averages = MacroAverages.make(history.days)
        XCTAssertEqual(averages, MacroAverages(calories: 2300, protein: 160, carbs: 240, fat: 75, days: 2))
        XCTAssertNil(MacroAverages.make(history.window(skipping: 3, count: 4).days))
    }

    func testMacroFitKeepsANormalSwingOnTarget() {
        XCTAssertEqual(MacroFit.judge(.fat, average: 75, target: 70), .onTarget)
        XCTAssertEqual(MacroFit.judge(.fat, average: 80, target: 70), .over(meaningful: false))
        XCTAssertEqual(MacroFit.judge(.fat, average: 90, target: 70), .over(meaningful: true))
        XCTAssertEqual(MacroFit.judge(.carbs, average: 200, target: 240), .under(meaningful: false))
        XCTAssertEqual(MacroFit.judge(.carbs, average: 150, target: 240), .under(meaningful: true))
        XCTAssertEqual(MacroFit.judge(.protein, average: 150, target: 165), .onTarget)
        XCTAssertEqual(MacroFit.judge(.protein, average: 140, target: 165), .under(meaningful: false))
        XCTAssertEqual(MacroFit.judge(.protein, average: 230, target: 165), .onTarget)
        XCTAssertNil(MacroFit.judge(.fat, average: 70, target: 0))
    }

    // MARK: - A week

    func testWeekComparesWithTheWeekBefore() {
        var entries = (1...5).map { back($0, kcal: 2250, protein: 160, carbs: 240, fat: 70) }
        entries.append(back(6, kcal: 500, protein: 30, carbs: 50, fat: 10))
        entries += (8...14).map { back($0, kcal: 2100, protein: 148, carbs: 250, fat: 60) }
        let history = NutritionHistory.make(entries: entries, targets: targets, days: 14, before: today, calendar: calendar)
        let week = MacroWeek.make(week: history.window(skipping: 0, count: 7),
                                  before: history.window(skipping: 7, count: 7), targets: targets)
        XCTAssertEqual(week?.averages.days, 5)
        XCTAssertEqual(week?.rows.map(\.macro), [.protein, .carbs, .fat])
        XCTAssertEqual(week?.rows.map(\.average), [160, 240, 70])
        XCTAssertEqual(week?.rows.map(\.target), [165, 240, 70])
        XCTAssertEqual(week?.rows.map(\.fit), [.onTarget, .onTarget, .onTarget])
        XCTAssertEqual(week?.rows.map(\.change), [12, -10, 10])
        XCTAssertEqual(week?.calorieChange, 150)
    }

    func testWeekWithoutCompleteDaysHasNothingToShow() {
        let history = NutritionHistory.make(entries: [back(2, kcal: 600, protein: 30, carbs: 60, fat: 20)],
                                            targets: targets, days: 7, before: today, calendar: calendar)
        XCTAssertNil(MacroWeek.make(week: history, before: nil, targets: targets))
    }

    func testWeekWithNothingBeforeItComparesNothing() {
        let history = NutritionHistory.make(entries: [back(1, kcal: 2250, protein: 120, carbs: 300, fat: 95)],
                                            targets: targets, days: 14, before: today, calendar: calendar)
        let week = MacroWeek.make(week: history.window(skipping: 0, count: 7),
                                  before: history.window(skipping: 7, count: 7), targets: targets)
        XCTAssertEqual(week?.rows.map(\.change), [nil, nil, nil])
        XCTAssertNil(week?.calorieChange)
        XCTAssertEqual(week?.rows.map(\.fit), [.under(meaningful: true), .over(meaningful: true), .over(meaningful: true)])
    }

    func testWeekWithoutTargetsHasNoFit() {
        let history = NutritionHistory.make(entries: [back(1, kcal: 2250, protein: 120, carbs: 300, fat: 95)],
                                            targets: nil, days: 7, before: today, calendar: calendar)
        let week = MacroWeek.make(week: history, before: nil, targets: nil)
        XCTAssertEqual(week?.rows.map(\.target), [0, 0, 0])
        XCTAssertEqual(week?.rows.map(\.fit), [nil, nil, nil])
    }

    func testChangeTextIsWholeWithARealMinus() {
        XCTAssertEqual(MacroWeek.changeText(12.4, unit: "g"), "+12 g")
        XCTAssertEqual(MacroWeek.changeText(-7.6, unit: "g"), "−8 g")
        XCTAssertEqual(MacroWeek.changeText(0.4, unit: "g"), "Same")
        XCTAssertEqual(MacroWeek.changeText(-0.4, unit: "g"), "Same")
        XCTAssertEqual(MacroWeek.changeText(1240, unit: "kcal"), "+1,240 kcal")
    }

    // MARK: - A month

    func testAMonthThatIsOverCountsEveryDayInMondayWeeks() {
        let report = MonthReport.make(entries: [food(11, 3, kcal: 2250, protein: 165, carbs: 240, fat: 70)],
                                      targets: targets, month: november, today: today, calendar: calendar)
        XCTAssertEqual(report.title, "November 2026")
        XCTAssertEqual(report.counted, 30)
        XCTAssertFalse(report.isOngoing)
        XCTAssertEqual(report.period, "1–30 Nov")
        // 1 November 2026 is a Sunday, the 30th a Monday.
        XCTAssertEqual(report.weeks.map(\.label), ["1 Nov", "2–8 Nov", "9–15 Nov", "16–22 Nov", "23–29 Nov", "30 Nov"])
        XCTAssertEqual(report.weeks.map(\.days.count), [1, 7, 7, 7, 7, 1])
        XCTAssertEqual(report.weeks.map(\.logged), [0, 1, 0, 0, 0, 0])
        XCTAssertEqual(report.weeks[1].averages?.days, 1)
    }

    func testTheRunningMonthCountsUpToYesterday() {
        let entries = (1...15).map { food(12, $0, kcal: 2250, protein: 165, carbs: 240, fat: 70) }
        let report = MonthReport.make(entries: entries, targets: targets, month: december, today: today, calendar: calendar)
        XCTAssertTrue(report.isOngoing)
        XCTAssertEqual(report.counted, 14)
        XCTAssertEqual(report.logged, 14)
        XCTAssertEqual(report.period, "1–14 Dec")
        XCTAssertEqual(report.weeks.map(\.label), ["1–6 Dec", "7–13 Dec", "14 Dec"])
        XCTAssertEqual(report.verdict, .doingWell)
        XCTAssertEqual(report.headline, "You're doing well")
        XCTAssertEqual(report.detail, "Over 14 complete days, calories, protein, carbs and fat stayed close to your targets.")
    }

    func testAMonthCloseToItsTargetsIsDoingWell() {
        let entries = (2...25).map { food(11, $0, kcal: 2250, protein: 160, carbs: 235, fat: 72) }
        let report = MonthReport.make(entries: entries, targets: targets, month: november, today: today, calendar: calendar)
        XCTAssertEqual(report.complete, 24)
        XCTAssertEqual(report.daysOnCalories, 24)
        XCTAssertEqual(report.daysProteinHit, 24)
        XCTAssertEqual(report.verdict, .doingWell)
    }

    func testWhatToLookAtComesInTheMonthsOwnNumbers() {
        let entries = (1...30).map { food(11, $0, kcal: 2700, protein: 120, carbs: 250, fat: 100) }
        let report = MonthReport.make(entries: entries, targets: targets, month: november, today: today, calendar: calendar)
        XCTAssertEqual(report.points.map(\.topic), [.calories, .protein, .fat])
        XCTAssertEqual(report.headline, "3 things to look at")
        XCTAssertEqual(report.detail, "Based on 30 complete days.")
        XCTAssertEqual(report.points.map { $0.text() }, [
            "Calories: 2,700 kcal a day, 450 over the 2,250 kcal target",
            "Protein: 120 g a day, under the 165 g target",
            "Fat: 100 g a day, over the 70 g target",
        ])
    }

    func testANormalSwingInCaloriesOrCarbsIsNotWorthALook() {
        // 2,450 is 200 over: past the band, but not past a tenth of the goal.
        let entries = (1...30).map { food(11, $0, kcal: 2450, protein: 170, carbs: 200, fat: 80) }
        let report = MonthReport.make(entries: entries, targets: targets, month: november, today: today, calendar: calendar)
        XCTAssertEqual(report.verdict, .doingWell)
    }

    func testTooFewCompleteDaysGetNoVerdict() {
        let early = calendar.date(from: DateComponents(year: 2026, month: 12, day: 5, hour: 9))!
        let entries = (1...4).map { food(12, $0, kcal: 2250, protein: 165, carbs: 240, fat: 70) }
        let report = MonthReport.make(entries: entries, targets: targets, month: december, today: early, calendar: calendar)
        XCTAssertEqual(report.counted, 4)
        XCTAssertEqual(report.verdict, .tooFewDays)
        XCTAssertEqual(report.headline, "Too few days to judge")
        XCTAssertEqual(report.detail, "A verdict needs 7 complete days; this month has 4 so far.")
    }

    func testWithoutTargetsThereIsNothingToJudge() {
        let entries = (1...30).map { food(11, $0, kcal: 2250, protein: 165, carbs: 240, fat: 70) }
        let report = MonthReport.make(entries: entries, targets: nil, month: november, today: today, calendar: calendar)
        XCTAssertEqual(report.verdict, .noTargets)
        XCTAssertEqual(report.averages?.days, 30)
        XCTAssertFalse(report.text().contains("Daily targets"))
        XCTAssertTrue(report.text().contains("Days logged: 30 of 30\n"))
    }

    func testAMonthStillToComeCountsNothing() {
        let january = calendar.date(from: DateComponents(year: 2027, month: 1, day: 10))!
        let report = MonthReport.make(entries: [], targets: targets, month: january, today: today, calendar: calendar)
        XCTAssertEqual(report.counted, 0)
        XCTAssertTrue(report.weeks.isEmpty)
        XCTAssertNil(report.period)
        XCTAssertNil(report.averages)
        XCTAssertEqual(report.verdict, .tooFewDays)
    }

    func testTheTextToShareReadsAsAWhole() {
        var entries = (2...9).map { food(11, $0, kcal: 2200, protein: 150, carbs: 230, fat: 75) }
        entries.append(food(11, 10, kcal: 800, protein: 40, carbs: 90, fat: 30))
        let report = MonthReport.make(entries: entries, targets: targets, month: november, today: today, calendar: calendar)
        XCTAssertEqual(report.text(), """
        Nutrition summary · November 2026

        One thing to look at
        Based on 8 complete days.
        • Logged in full on 8 of 30 days, so the averages may miss what wasn't written down

        Daily targets: 2,250 kcal · 165 g protein · 240 g carbs · 70 g fat
        Days logged: 9 of 30 · 8 complete · 1 partly logged
        Calories on target: 8 of 8 complete days
        Protein target reached: 8 of 8 complete days

        Fat: 31 % of calories

        Average a day
        Month: 2,200 kcal · 150 g protein · 230 g carbs · 75 g fat
        1 Nov: nothing logged
        2–8 Nov: 2,200 kcal · 150 g protein · 230 g carbs · 75 g fat (7 days)
        9–15 Nov: 2,200 kcal · 150 g protein · 230 g carbs · 75 g fat (1 day)
        16–22 Nov: nothing logged
        23–29 Nov: nothing logged
        30 Nov: nothing logged

        For next month
        • Log every day in full. 8 of 30 days were logged in full. Write the off days down too, even roughly: the averages can only use the days that are there.
        • Weigh in through the month. No weigh-ins this month. Weigh 3–4 mornings a week — after the toilet, before eating or drinking — so the next summary can read your trend and check the target against it.

        Averages count complete days only: a day under half the calorie target is taken as partly logged.
        Sent from Setline
        """)
    }

    func testTheRunningMonthSaysSoFarInItsTitle() {
        let entries = (1...14).map { food(12, $0, kcal: 2250, protein: 165, carbs: 240, fat: 70) }
        let report = MonthReport.make(entries: entries, targets: targets, month: december, today: today, calendar: calendar)
        XCTAssertTrue(report.text().hasPrefix("Nutrition summary · December 2026 (1–14 Dec so far)\n"))
    }
}
