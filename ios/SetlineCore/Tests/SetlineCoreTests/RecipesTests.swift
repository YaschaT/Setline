import XCTest
@testable import SetlineCore

final class RecipesTests: XCTestCase {
    func testEveryMealHasRecipes() {
        for meal in [Meal.ontbijt, .lunch, .avondeten, .snack] {
            XCTAssertGreaterThanOrEqual(Recipes.for(meal).count, 3, meal.label)
        }
        XCTAssertEqual(Recipes.for(.preWorkout), Recipes.for(.snack))
    }

    func testMacrosAreTheSumOfTheIngredients() throws {
        let oats = try XCTUnwrap(Recipes.all.first { $0.id == "protein-oats" })
        // 60 g oats 233 + 250 ml milk 118 + 30 g whey 120 + 60 g banana 53 + 50 g blueberries 29 = 553
        XCTAssertEqual(oats.macros.calories, 553)
        // 10.2 + 8.5 + 24 + 0.7 + 0.4 = 43.8
        XCTAssertEqual(oats.macros.protein, 44)
    }

    func testEnergyAgreesWithTheMacros() {
        // 4 kcal per g of protein and carbs, 9 per g of fat — within 15 %,
        // so a typo in a per-100 g value shows up here.
        for recipe in Recipes.all {
            let m = recipe.macros
            let estimate = m.protein * 4 + m.carbs * 4 + m.fat * 9
            XCTAssertEqual(m.calories, estimate, accuracy: estimate * 0.15, recipe.name)
        }
    }

    func testEveryRecipeIsHighProtein() {
        for recipe in Recipes.all where recipe.meal != .snack {
            XCTAssertGreaterThanOrEqual(recipe.macros.protein, 25, recipe.name)
        }
    }

    func testLoggingWritesOneEntryWithTheTotals() throws {
        let bowl = try XCTUnwrap(Recipes.all.first { $0.id == "chicken-rice-bowl" })
        let entry = bowl.entry(id: "x", date: Date(timeIntervalSince1970: 0), meal: .avondeten)
        XCTAssertEqual(entry.name, "Chicken rice bowl")
        XCTAssertEqual(entry.meal, Meal.avondeten.rawValue)
        XCTAssertEqual(entry.calories, bowl.macros.calories)
        XCTAssertEqual(entry.protein, bowl.macros.protein)
    }

    func testEveryMealHasFiveRecipes() {
        for meal in [Meal.ontbijt, .lunch, .avondeten, .snack] {
            XCTAssertEqual(Recipes.for(meal).count, 5, meal.label)
        }
        XCTAssertEqual(Set(Recipes.all.map(\.id)).count, Recipes.all.count)
    }

    func testServingsScaleTheMacrosAndTheEntry() throws {
        let oats = try XCTUnwrap(Recipes.all.first { $0.id == "protein-oats" })
        XCTAssertEqual(oats.macros(servings: 2).calories, 1106)
        XCTAssertEqual(oats.macros(servings: 1).calories, oats.macros.calories)
        let entry = oats.entry(id: "x", date: Date(timeIntervalSince1970: 0), servings: 1.5)
        XCTAssertEqual(entry.calories, oats.macros(servings: 1.5).calories)
        XCTAssertEqual(entry.amount, (oats.grams * 1.5).rounded())
    }

    func testIngredientAmountsFollowTheServings() throws {
        let oats = try XCTUnwrap(Recipes.all.first { $0.id == "protein-oats" })
        XCTAssertEqual(oats.ingredients[0].amount(servings: 1), "60 g")
        XCTAssertEqual(oats.ingredients[0].amount(servings: 2), "120 g")
        XCTAssertEqual(oats.ingredients[2].amount(servings: 2), "2 × 1 scoop")
        XCTAssertEqual(oats.ingredients[2].amount(servings: 0.5), "½ × 1 scoop")
        XCTAssertEqual(oats.ingredients[0].macros().calories, 233)
    }

    func testTagsAndSplit() throws {
        let quark = try XCTUnwrap(Recipes.all.first { $0.id == "quark-bowl" })
        XCTAssertEqual(quark.tags, [.quick, .noCook, .vegetarian])
        let salmon = try XCTUnwrap(Recipes.all.first { $0.id == "salmon-tray" })
        XCTAssertEqual(salmon.tags, [])
        let split = quark.energySplit
        XCTAssertEqual(split.protein + split.carbs + split.fat, 1, accuracy: 0.0001)
        XCTAssertEqual(quark.fits(caloriesLeft: nil), nil)
        XCTAssertEqual(quark.fits(caloriesLeft: 2000), true)
        XCTAssertEqual(quark.fits(caloriesLeft: 100), false)
        XCTAssertEqual(Recipe.servingsLabel(0.5), "½")
        XCTAssertEqual(Recipe.servingsLabel(1.5), "1½")
        XCTAssertEqual(Recipe.servingsLabel(2), "2")
    }
}
