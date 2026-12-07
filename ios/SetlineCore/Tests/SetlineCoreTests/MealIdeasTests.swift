import XCTest
@testable import SetlineCore

/// The meal ideas card: recipes that fit what is left of today, for the goal.
final class MealIdeasTests: XCTestCase {

    private let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Brussels")!
        calendar.firstWeekday = 2
        return calendar
    }()

    private func at(_ hour: Int, _ minute: Int = 0) -> Date {
        calendar.date(from: DateComponents(year: 2026, month: 12, day: 4, hour: hour, minute: minute))!
    }

    private func entry(_ meal: Meal, calories: Double, protein: Double = 0) -> NutritionEntry {
        NutritionEntry(id: "\(meal.rawValue)-\(calories)", date: "2026-12-04", meal: meal.rawValue, name: meal.label,
                       calories: calories, protein: protein, carbs: 0, fat: 0)
    }

    private func day(_ entries: [NutritionEntry], calories: Int = 2800, protein: Int = 160) -> NutritionDay {
        NutritionDay(dateKey: "2026-12-04", entries: entries,
                     targets: NutritionTargets(calories: calories, protein: protein, carbs: 300, fat: 80))
    }

    /// 2,800 target, 1,900 eaten over breakfast and lunch: 900 left at dinner.
    private var evening: NutritionDay {
        day([entry(.ontbijt, calories: 700, protein: 40), entry(.lunch, calories: 1200, protein: 58)])
    }

    func testWithoutACalorieTargetThereIsNoCard() {
        let open = NutritionDay(dateKey: "2026-12-04", entries: [], targets: nil)
        XCTAssertNil(MealIdeas.suggest(meal: .avondeten, day: open, goal: .leanBulk, now: at(19), calendar: calendar))
    }

    func testWithAlmostNothingLeftThereIsNoCard() {
        let full = day([entry(.ontbijt, calories: 1400), entry(.lunch, calories: 1300)])
        XCTAssertNil(MealIdeas.suggest(meal: .avondeten, day: full, goal: .leanBulk, now: at(19), calendar: calendar))
    }

    func testTheLastMealOfTheDayIsAimedAtAllThatIsLeft() throws {
        let card = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: .leanBulk, now: at(19), calendar: calendar))
        XCTAssertEqual(card.caloriesLeft, 900)
        XCTAssertEqual(card.budget, 900)
        XCTAssertTrue(card.later.isEmpty)
        XCTAssertEqual(card.proteinLeft, 62)
        XCTAssertEqual(card.ideas.count, 3)
    }

    func testAnEarlierMealLeavesRoomForTheMealsStillToCome() throws {
        let morning = day([entry(.ontbijt, calories: 1000)])
        let card = try XCTUnwrap(MealIdeas.suggest(meal: .lunch, day: morning, goal: nil, now: at(12, 30), calendar: calendar))
        XCTAssertEqual(card.later, [.avondeten])
        XCTAssertEqual(card.budget, (1800.0 * 35 / 75).rounded(), "lunch's share beside dinner")
    }

    func testALeanBulkFillsTheRoomWithAProperMealsProtein() throws {
        let card = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: .leanBulk, now: at(19), calendar: calendar))
        for idea in card.ideas {
            XCTAssertGreaterThanOrEqual(idea.macros.calories, 900 * 0.75, "\(idea.recipe.name) leaves too much room")
            XCTAssertLessThanOrEqual(idea.macros.calories, 900 * 1.05, "\(idea.recipe.name) goes too far over")
            XCTAssertGreaterThanOrEqual(idea.macros.protein, 30, "\(idea.recipe.name)")
        }
    }

    func testACutNeverGoesOverAndNeverDoublesUp() throws {
        let card = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: .cut, now: at(19), calendar: calendar))
        for idea in card.ideas {
            XCTAssertLessThanOrEqual(idea.macros.calories, card.budget, idea.recipe.name)
            XCTAssertLessThanOrEqual(idea.servings, 1.5, idea.recipe.name)
            XCTAssertGreaterThanOrEqual(idea.leaves, 0)
        }
    }

    func testACutPutsProteinFirst() throws {
        let cut = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: .cut, now: at(19), calendar: calendar))
        let bulk = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: .bulk, now: at(19), calendar: calendar))
        func density(_ ideas: [MealIdeas.Idea]) -> Double {
            ideas.reduce(0) { $0 + $1.macros.protein / $1.macros.calories } / Double(ideas.count)
        }
        XCTAssertGreaterThan(density(cut.ideas), density(bulk.ideas))
    }

    func testTheIdeasFollowWhatIsLeft() throws {
        let lighter = day([entry(.ontbijt, calories: 900), entry(.lunch, calories: 1400)])
        let small = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: lighter, goal: .leanBulk, now: at(19), calendar: calendar))
        let large = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: .leanBulk, now: at(19), calendar: calendar))
        XCTAssertEqual(small.budget, 500)
        XCTAssertTrue(small.ideas.allSatisfy { $0.macros.calories <= 500 * 1.05 })
        XCTAssertGreaterThan(large.ideas[0].macros.calories, small.ideas[0].macros.calories)
    }

    func testWhatAnIdeaLeavesIsWhatIsLeftAfterIt() throws {
        let card = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: .maintain, now: at(19), calendar: calendar))
        for idea in card.ideas {
            XCTAssertEqual(idea.leaves, 900 - idea.macros.calories)
            XCTAssertEqual(idea.macros, idea.recipe.macros(servings: idea.servings))
            XCTAssertTrue(MealIdeas.servingSteps.contains(idea.servings))
        }
    }

    func testNoTwoIdeasAreBuiltOnTheSameMainIngredient() throws {
        for goal in [nil] + WeightGoal.allCases.map(Optional.some) {
            let card = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: goal, now: at(19), calendar: calendar))
            XCTAssertEqual(Set(card.ideas.map(\.recipe.imageName)).count, card.ideas.count)
        }
    }

    func testASnackBeforeDinnerIsASnacksShare() throws {
        let afternoon = day([entry(.ontbijt, calories: 700), entry(.lunch, calories: 1100)])
        let card = try XCTUnwrap(MealIdeas.suggest(meal: .snack, day: afternoon, goal: .leanBulk, now: at(15, 30), calendar: calendar))
        XCTAssertEqual(card.later, [.avondeten])
        XCTAssertEqual(card.budget, (1000.0 * 10 / 50).rounded())
        XCTAssertTrue(card.ideas.allSatisfy { $0.recipe.meal == .snack })
    }

    func testASnackAfterTheLastMealMayBeAQuickBreakfastToFillTheRoom() throws {
        let late = day([entry(.ontbijt, calories: 700), entry(.lunch, calories: 800), entry(.avondeten, calories: 700)])
        let card = try XCTUnwrap(MealIdeas.suggest(meal: .snack, day: late, goal: .bulk, now: at(21), calendar: calendar))
        XCTAssertEqual(card.budget, 600)
        XCTAssertTrue(card.ideas.contains { $0.recipe.meal == .ontbijt }, card.ideas.map(\.recipe.name).joined(separator: ", "))
        XCTAssertTrue(card.ideas.allSatisfy { $0.recipe.minutes <= 10 })
    }

    func testABreakfastIsABreakfast() throws {
        let card = try XCTUnwrap(MealIdeas.suggest(meal: .ontbijt, day: day([]), goal: .leanBulk, now: at(8), calendar: calendar))
        XCTAssertEqual(card.later, [.lunch, .avondeten])
        XCTAssertEqual(card.budget, 700)
        XCTAssertTrue(card.ideas.allSatisfy { $0.recipe.meal == .ontbijt })
    }

    // MARK: - Kinds

    func testEveryIdeaOfAKindIsOfThatKind() throws {
        for kind in MealIdeas.Kind.allCases where kind != .best {
            let card = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: .leanBulk, kind: kind,
                                                       now: at(19), limit: MealIdeas.most, calendar: calendar))
            XCTAssertEqual(card.kind, kind)
            XCTAssertFalse(card.ideas.isEmpty, kind.title)
            XCTAssertTrue(card.ideas.allSatisfy { kind.admits($0.recipe) }, kind.title)
        }
    }

    func testAKindLooksBeyondTheMealsOwnRecipesButLeadsWithThem() throws {
        let card = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: .leanBulk, kind: .vegetarian,
                                                   now: at(19), limit: MealIdeas.most, calendar: calendar))
        let names = card.ideas.map(\.recipe.name).joined(separator: ", ")
        XCTAssertTrue(card.ideas.contains { $0.recipe.meal == .ontbijt }, names)
        let suits = card.ideas.map { MealIdeas.suits($0.recipe, .avondeten) }
        XCTAssertEqual(suits, suits.sorted { $0 && !$1 }, "dinner and lunch recipes first: \(names)")
        XCTAssertTrue(suits.first == true, names)
    }

    func testHighProteinIsAtLeastAThirdOfTheEnergyFromProtein() throws {
        let card = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: nil, kind: .highProtein,
                                                   now: at(19), limit: MealIdeas.most, calendar: calendar))
        for idea in card.ideas {
            XCTAssertGreaterThanOrEqual(idea.macros.protein * 4 / idea.macros.calories, 0.33, idea.recipe.name)
        }
    }

    func testAKindWithNothingThatFitsKeepsTheCardWithNoIdeas() throws {
        // 750 left before dinner: a snack's share is 150 kcal, less than
        // half of any meal-prep recipe.
        let afternoon = day([entry(.ontbijt, calories: 900), entry(.lunch, calories: 1150)])
        let card = try XCTUnwrap(MealIdeas.suggest(meal: .snack, day: afternoon, goal: .cut, kind: .mealPrep,
                                                   now: at(15), calendar: calendar))
        XCTAssertEqual(card.budget, 150)
        XCTAssertTrue(card.ideas.isEmpty)
        XCTAssertNotNil(MealIdeas.suggest(meal: .snack, day: afternoon, goal: .cut, now: at(15), calendar: calendar))
    }

    func testTheCardCanOfferSixIdeasForMore() throws {
        let card = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: .leanBulk,
                                                   now: at(19), limit: MealIdeas.most, calendar: calendar))
        XCTAssertEqual(card.ideas.count, 6)
        XCTAssertEqual(Set(card.ideas.map(\.id)).count, 6)
        let three = try XCTUnwrap(MealIdeas.suggest(meal: .avondeten, day: evening, goal: .leanBulk, now: at(19), calendar: calendar))
        XCTAssertEqual(Array(card.ideas.prefix(3)), three.ideas, "more only adds; the first three stay")
    }
}
