// Port of ios/SetlineCore/Tests/SetlineCoreTests/FoodCheckTests.swift.
import { test } from "node:test";
import { FoodCheck } from "../../src/core/Nutrition/FoodCheck";
import { FoodScanAnswer, FoodScanRequest, ScannedFood } from "../../src/core/Nutrition/FoodLookup";
import { Meal, NutritionEntry } from "../../src/core/Nutrition/NutritionDay";
import { assertEqual, assertTrue } from "../helpers";

const pasta = NutritionEntry.make({
  id: "a", date: "2026-12-01", meal: Meal.avondeten, name: "Spaghetti bolognese",
  calories: 420, protein: 20, carbs: 60, fat: 10, amount: 350, unit: "g",
});

test("testTheQuestionCarriesTheItemAsLogged", () => {
  const request = FoodCheck.request(pasta);
  assertEqual(request.image, undefined);
  assertEqual(request.plate?.length, 1);
  assertEqual(
    request.text,
    "Check this item I logged: Spaghetti bolognese, 350 g, 420 kcal, 20 g protein, 60 g carbs, 10 g fat. "
      + "Return the same item at the same amount with the values you believe are right. Ask no question.",
  );
  assertTrue(FoodScanRequest.encode(request).includes('"grams":350'));
});

test("testACountedItemGoesWithoutGrams", () => {
  const toast = NutritionEntry.make({ id: "b", date: "2026-12-01", meal: "Ontbijt", name: "Toast",
    calories: 160, protein: 6, carbs: 28, fat: 2, amount: 2, unit: "slices" });
  assertTrue(FoodScanRequest.encode(FoodCheck.request(toast)).includes('"grams":0'));
  assertTrue(FoodCheck.question(toast).includes("Toast, 2 slices, 160 kcal"));
});

test("testVerdicts", () => {
  const answer = (kcal: number) => FoodScanAnswer.make({
    items: [ScannedFood.make({ name: "Spaghetti bolognese", grams: 350, calories: kcal, protein: 28, carbs: 70, fat: 18 })],
    say: "Looks like a big plate.",
  });
  assertEqual(FoodCheck.verdict(pasta, answer(450))?.kind, "close");
  const higher = FoodCheck.verdict(pasta, answer(610));
  if (higher === undefined) throw new Error("XCTUnwrap failed");
  assertEqual(higher.kind, "higher");
  assertEqual(higher.difference, 190);
  assertEqual(FoodCheck.verdict(pasta, answer(300))?.kind, "lower");
  assertEqual(FoodCheck.verdict(pasta, FoodScanAnswer.make({ items: [] })), undefined);

  const fixed = FoodCheck.applied(higher, pasta);
  assertEqual(fixed.calories, 610);
  assertEqual(fixed.protein, 28);
  assertEqual(fixed.amount, 350);
  assertEqual(fixed.id, "a");
});

test("testSmallItemsGetThirtyKcalOfSlack", () => {
  const apple = NutritionEntry.make({ id: "c", date: "2026-12-01", meal: "Snack", name: "Apple",
    calories: 80, protein: 0, carbs: 20, fat: 0, amount: 150, unit: "g" });
  const answer = FoodScanAnswer.make({ items: [ScannedFood.make({ name: "Apple", grams: 150, calories: 105, protein: 0.5, carbs: 25, fat: 0.3 })] });
  assertEqual(FoodCheck.verdict(apple, answer)?.kind, "close");
});
