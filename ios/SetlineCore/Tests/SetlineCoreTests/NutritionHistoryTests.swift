import XCTest
@testable import SetlineCore

final class NutritionHistoryTests: XCTestCase {
    private var calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Brussels")!
        return calendar
    }()
    private let targets = NutritionTargets(calories: 2700, protein: 160, carbs: 330, fat: 80)
    private var today: Date { calendar.date(from: DateComponents(year: 2026, month: 10, day: 11, hour: 9))! }

    private func entry(_ back: Int, kcal: Double, protein: Double, carbs: Double) -> NutritionEntry {
        let date = calendar.date(byAdding: .day, value: -back, to: today)!
        return NutritionEntry(id: "e\(back)-\(kcal)", date: Schedule.dateKey(date, calendar: calendar), meal: "lunch",
                              name: "Food", calories: kcal, protein: protein, carbs: carbs, fat: 60)
    }

    func testTodayIsLeftOutAndDaysRunNewestFirst() {
        let history = NutritionHistory.make(entries: [entry(0, kcal: 900, protein: 50, carbs: 100), entry(1, kcal: 2700, protein: 160, carbs: 330)],
                                            targets: targets, days: 7, before: today, calendar: calendar)
        XCTAssertEqual(history.days.count, 7)
        XCTAssertEqual(history.logged.count, 1)
        XCTAssertTrue(history.days[0].isLogged)
        XCTAssertTrue(history.days[0].onTarget)
    }

    func testFlagsLowProteinLowCarbsAndUnderCalories() {
        let history = NutritionHistory.make(entries: [entry(2, kcal: 2000, protein: 120, carbs: 200)],
                                            targets: targets, days: 7, before: today, calendar: calendar)
        let day = history.logged[0]
        XCTAssertEqual(day.flags, [.underCalories, .lowProtein, .lowCarbs])
        XCTAssertFalse(day.onTarget)
    }

    func testAveragesCountOnlyLoggedDays() {
        let history = NutritionHistory.make(
            entries: [entry(1, kcal: 2660, protein: 160, carbs: 300), entry(3, kcal: 2200, protein: 140, carbs: 300)],
            targets: targets, days: 7, before: today, calendar: calendar)
        XCTAssertEqual(history.averageCalories ?? 0, 2430, accuracy: 0.1)
        XCTAssertEqual(history.averageGap, -270)
        XCTAssertEqual(history.daysOnCalories, 1)
        XCTAssertEqual(history.daysProteinHit, 1)
    }

    func testOnTheKcalGoalMeansWithin100EitherWay() {
        let history = NutritionHistory.make(
            entries: [entry(1, kcal: 2800, protein: 160, carbs: 330), entry(2, kcal: 2801, protein: 160, carbs: 330),
                      entry(3, kcal: 2600, protein: 160, carbs: 330), entry(4, kcal: 2599, protein: 160, carbs: 330)],
            targets: targets, days: 7, before: today, calendar: calendar)
        XCTAssertEqual(history.days[0].flags, [])
        XCTAssertEqual(history.days[1].flags, [.overCalories])
        XCTAssertEqual(history.days[2].flags, [])
        XCTAssertEqual(history.days[3].flags, [.underCalories])
        XCTAssertEqual(history.daysOnCalories, 2)
    }

    func testPartlyLoggedDaysAreLeftOutOfAverages() {
        // 1,300 of 2,700 is under half: most of that day was never logged.
        let history = NutritionHistory.make(
            entries: [entry(1, kcal: 2700, protein: 160, carbs: 330), entry(2, kcal: 1300, protein: 80, carbs: 150),
                      entry(3, kcal: 2500, protein: 150, carbs: 300)],
            targets: targets, days: 7, before: today, calendar: calendar)
        XCTAssertEqual(history.logged.count, 3)
        XCTAssertEqual(history.complete.count, 2)
        XCTAssertEqual(history.partial.map(\.id), [history.days[1].id])
        XCTAssertEqual(history.averageCalories ?? 0, 2600, accuracy: 0.1)
        XCTAssertEqual(history.daysOnCalories, 1)
        XCTAssertEqual(history.days[1].kcalFit, .partial)
        XCTAssertEqual(history.days[4].kcalFit, .empty)
    }

    func testOnlyGapsPastATenthOfTheGoalAreMeaningful() {
        // The band is 100; a tenth of 2,700 is 270.
        XCTAssertEqual(NutritionHistory.fit(calories: 2790, target: 2700), .onGoal)
        XCTAssertEqual(NutritionHistory.fit(calories: 2810, target: 2700), .over(meaningful: false))
        XCTAssertEqual(NutritionHistory.fit(calories: 2980, target: 2700), .over(meaningful: true))
        XCTAssertEqual(NutritionHistory.fit(calories: 2500, target: 2700), .short(meaningful: false))
        XCTAssertEqual(NutritionHistory.fit(calories: 2400, target: 2700), .short(meaningful: true))
        XCTAssertEqual(NutritionHistory.fit(calories: 1000, target: 2700), .partial)
        XCTAssertEqual(NutritionHistory.fit(calories: 1000, target: 2700, judgesCompleteness: false), .short(meaningful: true))
        XCTAssertEqual(NutritionHistory.fit(calories: 1000, target: nil), .noGoal)
        // On a small goal a tenth is less than the band: past the band is meaningful.
        XCTAssertEqual(NutritionHistory.fit(calories: 880, target: 800), .onGoal)
        XCTAssertEqual(NutritionHistory.fit(calories: 920, target: 800), .over(meaningful: true))
    }

    func testTheAverageIsJudgedAgainstTheGoal() {
        let history = NutritionHistory.make(
            entries: [entry(1, kcal: 2750, protein: 160, carbs: 330), entry(2, kcal: 2900, protein: 160, carbs: 330)],
            targets: targets, days: 7, before: today, calendar: calendar)
        XCTAssertEqual(history.averageFit, .over(meaningful: false))
        let empty = NutritionHistory.make(entries: [], targets: targets, days: 7, before: today, calendar: calendar)
        XCTAssertNil(empty.averageFit)
    }

    func testAWeekWindowKeepsTheGoal() {
        let history = NutritionHistory.make(
            entries: [entry(1, kcal: 2700, protein: 160, carbs: 330), entry(8, kcal: 2000, protein: 100, carbs: 200)],
            targets: targets, days: 14, before: today, calendar: calendar)
        let older = history.window(skipping: 7, count: 7)
        XCTAssertEqual(older.days.count, 7)
        XCTAssertEqual(older.calorieTarget, 2700)
        XCTAssertEqual(older.averageCalories ?? 0, 2000, accuracy: 0.1)
    }

    func testAMealEatenAWhileAgoMakesTheNextThingASnack() {
        let evening = calendar.date(from: DateComponents(year: 2026, month: 10, day: 11, hour: 21, minute: 30))!
        let key = Schedule.dateKey(evening, calendar: calendar)
        func dinner(_ hour: Int, _ minute: Int) -> NutritionEntry {
            NutritionEntry(id: "d\(hour)\(minute)", date: key, meal: Meal.avondeten.rawValue, name: "Pasta",
                           calories: 700, protein: 30, carbs: 90, fat: 20,
                           loggedAt: calendar.date(from: DateComponents(year: 2026, month: 10, day: 11, hour: hour, minute: minute)))
        }
        XCTAssertEqual(Meal.suggested(at: evening, entries: [], calendar: calendar), .avondeten)
        XCTAssertEqual(Meal.suggested(at: evening, entries: [dinner(19, 0)], calendar: calendar), .snack)
        XCTAssertEqual(Meal.suggested(at: evening, entries: [dinner(20, 45)], calendar: calendar), .avondeten)
    }
}
