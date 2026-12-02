// Port of ios/SetlineCore/Tests/SetlineCoreTests/RecipesTests.swift.
import { test } from "node:test";
import { Meal } from "../../src/core/Nutrition/NutritionDay";
import { Recipe, Recipe_Ingredient, Recipe_Tag, Recipes } from "../../src/core/Nutrition/Recipes";
import { assertClose, assertEqual, assertGreaterThanOrEqual, assertTrue } from "../helpers";

test("testEveryMealHasRecipes", () => {
  for (const meal of [Meal.ontbijt, Meal.lunch, Meal.avondeten, Meal.snack]) {
    assertGreaterThanOrEqual(Recipes.for(meal).length, 3, Meal.label(meal));
  }
  // Recipe's `==` compares ids.
  const pre = Recipes.for(Meal.preWorkout);
  const snack = Recipes.for(Meal.snack);
  assertTrue(pre.length === snack.length && pre.every((r, i) => Recipe.equals(r, snack[i])));
});

test("testMacrosAreTheSumOfTheIngredients", () => {
  const oats = Recipes.all.find((r) => r.id === "protein-oats");
  if (oats === undefined) throw new Error("XCTUnwrap failed");
  // 60 g oats 233 + 250 ml milk 118 + 30 g whey 120 + 60 g banana 53 + 50 g blueberries 29 = 553
  assertEqual(Recipe.macros(oats).calories, 553);
  // 10.2 + 8.5 + 24 + 0.7 + 0.4 = 43.8
  assertEqual(Recipe.macros(oats).protein, 44);
});

test("testEnergyAgreesWithTheMacros", () => {
  // 4 kcal per g of protein and carbs, 9 per g of fat — within 15 %,
  // so a typo in a per-100 g value shows up here.
  for (const recipe of Recipes.all) {
    const m = Recipe.macros(recipe);
    const estimate = m.protein * 4 + m.carbs * 4 + m.fat * 9;
    assertClose(m.calories, estimate, estimate * 0.15, recipe.name);
  }
});

test("testEveryRecipeIsHighProtein", () => {
  for (const recipe of Recipes.all) {
    if (recipe.meal === Meal.snack) continue;
    assertGreaterThanOrEqual(Recipe.macros(recipe).protein, 25, recipe.name);
  }
});

test("testLoggingWritesOneEntryWithTheTotals", () => {
  const bowl = Recipes.all.find((r) => r.id === "chicken-rice-bowl");
  if (bowl === undefined) throw new Error("XCTUnwrap failed");
  const entry = Recipe.entry(bowl, { id: "x", date: new Date(0), meal: Meal.avondeten });
  assertEqual(entry.name, "Chicken rice bowl");
  assertEqual(entry.meal, Meal.avondeten);
  assertEqual(entry.calories, Recipe.macros(bowl).calories);
  assertEqual(entry.protein, Recipe.macros(bowl).protein);
});

test("testEveryMealHasFiveRecipes", () => {
  for (const meal of [Meal.ontbijt, Meal.lunch, Meal.avondeten, Meal.snack]) {
    assertEqual(Recipes.for(meal).length, 5, Meal.label(meal));
  }
  assertEqual(new Set(Recipes.all.map((r) => r.id)).size, Recipes.all.length);
});

test("testServingsScaleTheMacrosAndTheEntry", () => {
  const oats = Recipes.all.find((r) => r.id === "protein-oats");
  if (oats === undefined) throw new Error("XCTUnwrap failed");
  assertEqual(Recipe.macros(oats, { servings: 2 }).calories, 1106);
  assertEqual(Recipe.macros(oats, { servings: 1 }).calories, Recipe.macros(oats).calories);
  const entry = Recipe.entry(oats, { id: "x", date: new Date(0), servings: 1.5 });
  assertEqual(entry.calories, Recipe.macros(oats, { servings: 1.5 }).calories);
  assertEqual(entry.amount, Math.round(Recipe.grams(oats) * 1.5));
});

test("testIngredientAmountsFollowTheServings", () => {
  const oats = Recipes.all.find((r) => r.id === "protein-oats");
  if (oats === undefined) throw new Error("XCTUnwrap failed");
  assertEqual(Recipe_Ingredient.amount(oats.ingredients[0], { servings: 1 }), "60 g");
  assertEqual(Recipe_Ingredient.amount(oats.ingredients[0], { servings: 2 }), "120 g");
  assertEqual(Recipe_Ingredient.amount(oats.ingredients[2], { servings: 2 }), "2 × 1 scoop");
  assertEqual(Recipe_Ingredient.amount(oats.ingredients[2], { servings: 0.5 }), "½ × 1 scoop");
  assertEqual(Recipe_Ingredient.macros(oats.ingredients[0]).calories, 233);
});

test("testTagsAndSplit", () => {
  const quark = Recipes.all.find((r) => r.id === "quark-bowl");
  const salmon = Recipes.all.find((r) => r.id === "salmon-tray");
  if (quark === undefined || salmon === undefined) throw new Error("XCTUnwrap failed");
  assertEqual(Recipe.tags(quark), [Recipe_Tag.quick, Recipe_Tag.noCook, Recipe_Tag.vegetarian]);
  assertEqual(Recipe.tags(salmon), []);
  const split = Recipe.energySplit(quark);
  assertClose(split.protein + split.carbs + split.fat, 1, 0.0001);
  assertEqual(Recipe.fits(quark, { caloriesLeft: undefined }), undefined);
  assertEqual(Recipe.fits(quark, { caloriesLeft: 2000 }), true);
  assertEqual(Recipe.fits(quark, { caloriesLeft: 100 }), false);
  assertEqual(Recipe.servingsLabel(0.5), "½");
  assertEqual(Recipe.servingsLabel(1.5), "1½");
  assertEqual(Recipe.servingsLabel(2), "2");
});
