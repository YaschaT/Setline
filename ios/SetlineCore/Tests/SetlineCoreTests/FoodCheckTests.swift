import XCTest
@testable import SetlineCore

final class FoodCheckTests: XCTestCase {
    private let pasta = NutritionEntry(
        id: "a", date: "2026-12-01", meal: Meal.avondeten.rawValue, name: "Spaghetti bolognese",
        calories: 420, protein: 20, carbs: 60, fat: 10, amount: 350, unit: "g"
    )

    func testTheQuestionCarriesTheItemAsLogged() throws {
        let request = FoodCheck.request(for: pasta)
        XCTAssertNil(request.image)
        XCTAssertEqual(request.plate?.count, 1)
        XCTAssertEqual(
            request.text,
            "Check this item I logged: Spaghetti bolognese, 350 g, 420 kcal, 20 g protein, 60 g carbs, 10 g fat. "
                + "Return the same item at the same amount with the values you believe are right. Ask no question."
        )
        let json = String(data: try JSONEncoder().encode(request), encoding: .utf8) ?? ""
        XCTAssertTrue(json.contains("\"grams\":350"))
    }

    func testACountedItemGoesWithoutGrams() throws {
        let toast = NutritionEntry(id: "b", date: "2026-12-01", meal: "Ontbijt", name: "Toast",
                                   calories: 160, protein: 6, carbs: 28, fat: 2, amount: 2, unit: "slices")
        let json = String(data: try JSONEncoder().encode(FoodCheck.request(for: toast)), encoding: .utf8) ?? ""
        XCTAssertTrue(json.contains("\"grams\":0"))
        XCTAssertTrue(FoodCheck.question(for: toast).contains("Toast, 2 slices, 160 kcal"))
    }

    func testVerdicts() throws {
        func answer(_ kcal: Double) -> FoodScanAnswer {
            FoodScanAnswer(items: [ScannedFood(name: "Spaghetti bolognese", grams: 350, calories: kcal,
                                               protein: 28, carbs: 70, fat: 18)], say: "Looks like a big plate.")
        }
        XCTAssertEqual(FoodCheck.verdict(for: pasta, answer: answer(450))?.kind, .close)
        let higher = try XCTUnwrap(FoodCheck.verdict(for: pasta, answer: answer(610)))
        XCTAssertEqual(higher.kind, .higher)
        XCTAssertEqual(higher.difference, 190)
        XCTAssertEqual(FoodCheck.verdict(for: pasta, answer: answer(300))?.kind, .lower)
        XCTAssertNil(FoodCheck.verdict(for: pasta, answer: FoodScanAnswer(items: [])))

        let fixed = FoodCheck.applied(higher, to: pasta)
        XCTAssertEqual(fixed.calories, 610)
        XCTAssertEqual(fixed.protein, 28)
        XCTAssertEqual(fixed.amount, 350)
        XCTAssertEqual(fixed.id, "a")
    }

    func testSmallItemsGetThirtyKcalOfSlack() {
        let apple = NutritionEntry(id: "c", date: "2026-12-01", meal: "Snack", name: "Apple",
                                   calories: 80, protein: 0, carbs: 20, fat: 0, amount: 150, unit: "g")
        let answer = FoodScanAnswer(items: [ScannedFood(name: "Apple", grams: 150, calories: 105, protein: 0.5, carbs: 25, fat: 0.3)])
        XCTAssertEqual(FoodCheck.verdict(for: apple, answer: answer)?.kind, .close)
    }
}
