// Port of ios/SetlineCore/Tests/SetlineCoreTests/MealIdeasTests.swift
import { describe, test } from "node:test";
import { NutritionTargets } from "../../src/core/Domain/Model";
import { MealIdeas, MealIdeas_Kind, type MealIdeas_Idea } from "../../src/core/Nutrition/MealIdeas";
import { Meal, NutritionDay, NutritionEntry } from "../../src/core/Nutrition/NutritionDay";
import { Recipe } from "../../src/core/Nutrition/Recipes";
import { WeightGoal } from "../../src/core/Progress/WeightGoal";
import { assertEqual, assertGreaterThan, assertGreaterThanOrEqual, assertLessThanOrEqual, assertNil, assertTrue } from "../helpers";

describe("MealIdeasTests", () => {
  const at = (hour: number, minute = 0) => new Date(2026, 11, 4, hour, minute);

  const entry = (meal: Meal, calories: number, protein = 0) =>
    NutritionEntry.make({ id: `${meal}-${calories}`, date: "2026-12-04", meal, name: Meal.label(meal), calories, protein, carbs: 0, fat: 0 });

  const day = (entries: NutritionEntry[], calories = 2800, protein = 160) =>
    NutritionDay.make({ dateKey: "2026-12-04", entries, targets: NutritionTargets.make({ calories, protein, carbs: 300, fat: 80 }) });

  /** 2,800 target, 1,900 eaten over breakfast and lunch: 900 left at dinner. */
  const evening = () => day([entry(Meal.ontbijt, 700, 40), entry(Meal.lunch, 1200, 58)]);

  const suggest = (meal: Meal, d: NutritionDay, goal: WeightGoal | undefined, now: Date) => {
    const card = MealIdeas.suggest({ meal, day: d, goal, now });
    if (card === undefined) throw new Error("expected a card");
    return card;
  };

  test("testWithoutACalorieTargetThereIsNoCard", () => {
    const open = NutritionDay.make({ dateKey: "2026-12-04", entries: [], targets: undefined });
    assertNil(MealIdeas.suggest({ meal: Meal.avondeten, day: open, goal: "leanBulk", now: at(19) }));
  });

  test("testWithAlmostNothingLeftThereIsNoCard", () => {
    const full = day([entry(Meal.ontbijt, 1400), entry(Meal.lunch, 1300)]);
    assertNil(MealIdeas.suggest({ meal: Meal.avondeten, day: full, goal: "leanBulk", now: at(19) }));
  });

  test("testTheLastMealOfTheDayIsAimedAtAllThatIsLeft", () => {
    const card = suggest(Meal.avondeten, evening(), "leanBulk", at(19));
    assertEqual(card.caloriesLeft, 900);
    assertEqual(card.budget, 900);
    assertTrue(card.later.length === 0);
    assertEqual(card.proteinLeft, 62);
    assertEqual(card.ideas.length, 3);
  });

  test("testAnEarlierMealLeavesRoomForTheMealsStillToCome", () => {
    const card = suggest(Meal.lunch, day([entry(Meal.ontbijt, 1000)]), undefined, at(12, 30));
    assertEqual(card.later, [Meal.avondeten]);
    assertEqual(card.budget, Math.round((1800 * 35) / 75));
  });

  test("testALeanBulkFillsTheRoomWithAProperMealsProtein", () => {
    for (const idea of suggest(Meal.avondeten, evening(), "leanBulk", at(19)).ideas) {
      assertGreaterThanOrEqual(idea.macros.calories, 900 * 0.75, idea.recipe.name);
      assertLessThanOrEqual(idea.macros.calories, 900 * 1.05, idea.recipe.name);
      assertGreaterThanOrEqual(idea.macros.protein, 30, idea.recipe.name);
    }
  });

  test("testACutNeverGoesOverAndNeverDoublesUp", () => {
    const card = suggest(Meal.avondeten, evening(), "cut", at(19));
    for (const idea of card.ideas) {
      assertLessThanOrEqual(idea.macros.calories, card.budget, idea.recipe.name);
      assertLessThanOrEqual(idea.servings, 1.5, idea.recipe.name);
      assertGreaterThanOrEqual(idea.leaves, 0);
    }
  });

  test("testACutPutsProteinFirst", () => {
    const density = (ideas: MealIdeas_Idea[]) => ideas.reduce((t, i) => t + i.macros.protein / i.macros.calories, 0) / ideas.length;
    assertGreaterThan(
      density(suggest(Meal.avondeten, evening(), "cut", at(19)).ideas),
      density(suggest(Meal.avondeten, evening(), "bulk", at(19)).ideas),
    );
  });

  test("testTheIdeasFollowWhatIsLeft", () => {
    const small = suggest(Meal.avondeten, day([entry(Meal.ontbijt, 900), entry(Meal.lunch, 1400)]), "leanBulk", at(19));
    const large = suggest(Meal.avondeten, evening(), "leanBulk", at(19));
    assertEqual(small.budget, 500);
    assertTrue(small.ideas.every((i) => i.macros.calories <= 500 * 1.05));
    assertGreaterThan(large.ideas[0].macros.calories, small.ideas[0].macros.calories);
  });

  test("testWhatAnIdeaLeavesIsWhatIsLeftAfterIt", () => {
    for (const idea of suggest(Meal.avondeten, evening(), "maintain", at(19)).ideas) {
      assertEqual(idea.leaves, 900 - idea.macros.calories);
      assertEqual(idea.macros, Recipe.macros(idea.recipe, { servings: idea.servings }));
      assertTrue(MealIdeas.servingSteps.includes(idea.servings));
    }
  });

  test("testNoTwoIdeasAreBuiltOnTheSameMainIngredient", () => {
    for (const goal of [undefined, ...WeightGoal.allCases]) {
      const card = suggest(Meal.avondeten, evening(), goal, at(19));
      assertEqual(new Set(card.ideas.map((i) => i.recipe.imageName)).size, card.ideas.length);
    }
  });

  test("testASnackBeforeDinnerIsASnacksShare", () => {
    const card = suggest(Meal.snack, day([entry(Meal.ontbijt, 700), entry(Meal.lunch, 1100)]), "leanBulk", at(15, 30));
    assertEqual(card.later, [Meal.avondeten]);
    assertEqual(card.budget, Math.round((1000 * 10) / 50));
    assertTrue(card.ideas.every((i) => i.recipe.meal === Meal.snack));
  });

  test("testASnackAfterTheLastMealMayBeAQuickBreakfastToFillTheRoom", () => {
    const late = day([entry(Meal.ontbijt, 700), entry(Meal.lunch, 800), entry(Meal.avondeten, 700)]);
    const card = suggest(Meal.snack, late, "bulk", at(21));
    assertEqual(card.budget, 600);
    assertTrue(card.ideas.some((i) => i.recipe.meal === Meal.ontbijt), card.ideas.map((i) => i.recipe.name).join(", "));
    assertTrue(card.ideas.every((i) => i.recipe.minutes <= 10));
  });

  test("testABreakfastIsABreakfast", () => {
    const card = suggest(Meal.ontbijt, day([]), "leanBulk", at(8));
    assertEqual(card.later, [Meal.lunch, Meal.avondeten]);
    assertEqual(card.budget, 700);
    assertTrue(card.ideas.every((i) => i.recipe.meal === Meal.ontbijt));
  });

  // MARK: - Kinds

  const ofKind = (kind: MealIdeas_Kind, goal: WeightGoal | undefined = "leanBulk") => {
    const card = MealIdeas.suggest({ meal: Meal.avondeten, day: evening(), goal, kind, now: at(19), limit: MealIdeas.most });
    if (card === undefined) throw new Error("expected a card");
    return card;
  };

  test("testEveryIdeaOfAKindIsOfThatKind", () => {
    for (const kind of MealIdeas_Kind.allCases.filter((k) => k !== "best")) {
      const card = ofKind(kind);
      assertEqual(card.kind, kind);
      assertTrue(card.ideas.length > 0, kind);
      assertTrue(card.ideas.every((i) => MealIdeas_Kind.admits(kind, i.recipe)), kind);
    }
  });

  test("testAKindLooksBeyondTheMealsOwnRecipesButLeadsWithThem", () => {
    const card = ofKind("vegetarian");
    const names = card.ideas.map((i) => i.recipe.name).join(", ");
    assertTrue(card.ideas.some((i) => i.recipe.meal === Meal.ontbijt), names);
    const suits = card.ideas.map((i) => MealIdeas.suits(i.recipe, Meal.avondeten));
    assertEqual(suits, [...suits].sort((a, b) => Number(b) - Number(a)), names);
    assertTrue(suits[0] === true, names);
  });

  test("testHighProteinIsAtLeastAThirdOfTheEnergyFromProtein", () => {
    for (const idea of ofKind("highProtein", undefined).ideas) {
      assertGreaterThanOrEqual((idea.macros.protein * 4) / idea.macros.calories, 0.33, idea.recipe.name);
    }
  });

  test("testAKindWithNothingThatFitsKeepsTheCardWithNoIdeas", () => {
    // 750 left before dinner: a snack's share is 150 kcal, less than half of any meal-prep recipe.
    const afternoon = day([entry(Meal.ontbijt, 900), entry(Meal.lunch, 1150)]);
    const card = MealIdeas.suggest({ meal: Meal.snack, day: afternoon, goal: "cut", kind: "mealPrep", now: at(15) });
    assertEqual(card?.budget, 150);
    assertTrue(card !== undefined && card.ideas.length === 0);
    assertTrue(MealIdeas.suggest({ meal: Meal.snack, day: afternoon, goal: "cut", now: at(15) }) !== undefined);
  });

  test("testTheCardCanOfferSixIdeasForMore", () => {
    const card = ofKind("best");
    assertEqual(card.ideas.length, 6);
    assertEqual(new Set(card.ideas.map((i) => i.recipe.id)).size, 6);
    assertEqual(card.ideas.slice(0, 3), suggest(Meal.avondeten, evening(), "leanBulk", at(19)).ideas);
  });

  // Not in the Swift suite: the web must pick what the phone picks. These
  // are the phone's own answers for the same days.
  test("thePicksMatchThePhone", () => {
    const names = (goal: WeightGoal | undefined) =>
      suggest(Meal.avondeten, evening(), goal, at(19)).ideas.map((i) => `${i.recipe.name} ×${i.servings}`);
    assertEqual(names("leanBulk"), ["Lean beef pasta ×1.5", "Chicken rice bowl ×1.5", "Honey soy salmon bowl ×1.5"]);
    assertEqual(names("cut"), ["Turkey lentil chili ×1", "Lean beef pasta ×1.5", "Tuna avocado wrap ×1.5"]);
    assertEqual(names("bulk"), ["Honey soy salmon bowl ×1.5", "Turkey lentil chili ×1.5", "Lean beef pasta ×1.5"]);
    const kinds = (kind: MealIdeas_Kind) => ofKind(kind).ideas.map((i) => `${i.recipe.name} ×${i.servings}`);
    assertEqual(kinds("vegetarian"), [
      "Egg avocado toast ×1.5", "Lentil feta salad ×2", "Tofu stir-fry ×1", "Protein oats ×1.5", "Banana oat shake ×1.5", "Quark berry bowl ×2",
    ]);
    assertEqual(kinds("mealPrep"), [
      "Lean beef pasta ×1.5", "Chicken rice bowl ×1.5", "Turkey lentil chili ×1", "Tofu stir-fry ×1", "Overnight protein oats ×1.5", "Chicken pasta salad ×1.5",
    ]);
  });
});
