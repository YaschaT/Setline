import type { WeightGoal } from "../Progress/WeightGoal";
import { rounded } from "../Support/swift";
import { Meal, NutritionDay } from "./NutritionDay";
import { Recipe, Recipes, type Recipe_Macros } from "./Recipes";

// What the next meal could be, with what is left of today, for the goal
// being followed.
//
// The card on Nutrition asks one question: with this much left, what would
// make a good next meal? It answers with the app's own recipes, at a serving
// count (½, 1, 1½ or 2) that fills the meal's share of what is left — all of
// it when no main meal is still to come — leaning the way the goal leans:
// a cut stays under and puts protein first, a lean bulk fills the room with
// protein and carbs, a bulk eats up. Nothing is invented: every idea is a
// recipe in `Recipes.all`, and its numbers are the recipe's own.

/** One recipe, at the servings that fit. */
export interface MealIdeas_Idea {
  recipe: Recipe;
  servings: number;
  macros: Recipe_Macros;
  /** What is left of the day after it; below zero when it goes over. */
  leaves: number;
}

export const MealIdeas_Idea = {
  id(self: MealIdeas_Idea): string {
    return self.recipe.id;
  },
};

/** The card: which meal, what it aims at, and the ideas, best first. */
export interface MealIdeas_Suggestion {
  meal: Meal;
  /** The calories the meal is aimed at. */
  budget: number;
  caloriesLeft: number;
  /** Undefined without a protein target. */
  proteinLeft: number | undefined;
  goal: WeightGoal | undefined;
  /** The main meals still to come after this one, which keep their share. */
  later: Meal[];
  kind: MealIdeas_Kind;
  /**
   * Best first. Empty only for a kind with nothing that fits, so the card
   * can say so and offer the others.
   */
  ideas: MealIdeas_Idea[];
}

/**
 * What kind of idea is asked for. Best fit takes the recipes the meal may be;
 * every other kind looks through the whole collection — a quick breakfast
 * makes a fine late dinner — and keeps only its own kind.
 */
export type MealIdeas_Kind = "best" | "highProtein" | "quick" | "noCook" | "vegetarian" | "mealPrep";

export const MealIdeas_Kind = {
  allCases: ["best", "highProtein", "quick", "noCook", "vegetarian", "mealPrep"] as MealIdeas_Kind[],

  /** `Kind(rawValue:)`. */
  fromRawValue(rawValue: string): MealIdeas_Kind | undefined {
    return (MealIdeas_Kind.allCases as string[]).includes(rawValue) ? (rawValue as MealIdeas_Kind) : undefined;
  },

  title(self: MealIdeas_Kind): string {
    switch (self) {
      case "best": return "Best fit";
      case "highProtein": return "High protein";
      case "quick": return "Quick";
      case "noCook": return "No cooking";
      case "vegetarian": return "Vegetarian";
      case "mealPrep": return "Meal prep";
    }
  },

  /** How a sentence names its recipes: "No vegetarian recipe fits". */
  spoken(self: MealIdeas_Kind): string {
    switch (self) {
      case "best": return "";
      case "highProtein": return "high-protein";
      case "quick": return "quick";
      case "noCook": return "no-cook";
      case "vegetarian": return "vegetarian";
      case "mealPrep": return "meal-prep";
    }
  },

  /**
   * Whether a recipe is of this kind. High protein is at least 35 % of the
   * energy from protein; vegetarian takes plant-based too.
   */
  admits(self: MealIdeas_Kind, recipe: Recipe): boolean {
    const tags = Recipe.tags(recipe);
    switch (self) {
      case "best": return true;
      case "highProtein": return Recipe.energySplit(recipe).protein >= 0.35;
      case "quick": return tags.includes("Under 10 min");
      case "noCook": return tags.includes("No cooking");
      case "vegetarian": return tags.includes("Vegetarian") || tags.includes("Plant-based");
      case "mealPrep": return tags.includes("Meal prep");
    }
  },
};

/**
 * How a goal leans. `fill` is the share of the budget aimed at, `over` the
 * most an idea may reach; the rest weigh a recipe's energy split.
 */
interface Lean {
  fill: number;
  over: number;
  protein: number;
  carbs: number;
  fat: number;
  maxServings: number;
}

export const MealIdeas = {
  /** Below this much left there is no card: what fits is a piece of fruit. */
  smallestLeft: 150,

  /** How many ideas the card can show: three at first, the rest on asking. */
  most: 6,

  /** The day's main meals, in the order they are eaten. */
  mainMeals: [Meal.ontbijt, Meal.lunch, Meal.avondeten] as Meal[],

  /** The servings an idea is offered at. */
  servingSteps: [0.5, 1, 1.5, 2],

  /**
   * The share of the day each meal is usually given: a lighter breakfast,
   * the larger meals later, a snack a tenth.
   */
  weight(meal: Meal): number {
    switch (meal) {
      case "Ontbijt": return 25;
      case "Lunch": return 35;
      case "Avondeten": return 40;
      case "Snack":
      case "Pre-workout": return 10;
    }
  },

  /**
   * The main meals still to come after `meal` that have nothing logged.
   * After a snack that is what comes after the hour's own meal.
   */
  later(a: { than: Meal; eaten: Set<Meal>; now: Date }): Meal[] {
    const anchor = MealIdeas.mainMeals.includes(a.than) ? a.than : Meal.likely({ at: a.now });
    const index = MealIdeas.mainMeals.indexOf(anchor);
    if (index < 0) return [];
    return MealIdeas.mainMeals.slice(index + 1).filter((meal) => !a.eaten.has(meal));
  },

  /**
   * What the meal is aimed at: all that is left when no main meal is to
   * come, else its share beside the ones that are.
   */
  budget(a: { for: Meal; caloriesLeft: number; later: Meal[] }): number {
    if (a.later.length === 0) return a.caloriesLeft;
    const rest = a.later.reduce((total, meal) => total + MealIdeas.weight(meal), 0);
    const own = MealIdeas.weight(a.for);
    return rounded((a.caloriesLeft * own) / (own + rest));
  },

  lean(goal: WeightGoal | undefined): Lean {
    switch (goal) {
      case "cut": return { fill: 0.82, over: 1.0, protein: 3.0, carbs: 0, fat: -2.0, maxServings: 1.5 };
      case "recomp": return { fill: 0.92, over: 1.02, protein: 2.4, carbs: 0.4, fat: -1.2, maxServings: 2 };
      case "leanBulk": return { fill: 0.95, over: 1.05, protein: 1.4, carbs: 2.2, fat: -1.0, maxServings: 2 };
      case "bulk": return { fill: 1.0, over: 1.1, protein: 0.8, carbs: 1.6, fat: 0.4, maxServings: 2 };
      default: return { fill: 0.95, over: 1.05, protein: 1.2, carbs: 0.6, fat: -0.4, maxServings: 2 };
    }
  },

  /**
   * The recipes a meal may be: lunch and dinner stand in for each other;
   * a snack with room for more also takes the quick breakfasts. Any other
   * kind than best fit looks through every recipe of that kind.
   */
  candidates(meal: Meal, budget: number, kind: MealIdeas_Kind = "best"): Recipe[] {
    if (kind !== "best") {
      // The meal's own recipes first, so equal scores keep them on top.
      const all = Recipes.all.filter((recipe) => MealIdeas_Kind.admits(kind, recipe));
      const own = meal === Meal.preWorkout ? Meal.snack : meal;
      return [...all.filter((r) => r.meal === own), ...all.filter((r) => r.meal !== own)];
    }
    switch (meal) {
      case "Ontbijt":
        return Recipes.for(Meal.ontbijt);
      case "Lunch":
      case "Avondeten": {
        const other = meal === Meal.lunch ? Meal.avondeten : Meal.lunch;
        return [...Recipes.for(meal), ...Recipes.for(other)];
      }
      case "Snack":
      case "Pre-workout": {
        const snacks = Recipes.for(Meal.snack);
        if (!(budget > 400)) return snacks;
        return [...snacks, ...Recipes.for(Meal.ontbijt).filter((recipe) => recipe.minutes <= 10)];
      }
    }
  },

  /** Whether a recipe is the kind of thing eaten at this meal: lunch and dinner stand in for each other. */
  suits(recipe: Recipe, meal: Meal): boolean {
    switch (meal) {
      case "Lunch":
      case "Avondeten":
        return recipe.meal === Meal.lunch || recipe.meal === Meal.avondeten;
      case "Ontbijt":
        return recipe.meal === Meal.ontbijt;
      case "Snack":
      case "Pre-workout":
        return recipe.meal === Meal.snack;
    }
  },

  /**
   * The card for `meal`, or undefined when there is nothing to aim at: no
   * calorie target, too little left, or no recipe at all that fits. A kind
   * with nothing that fits still gets its card, with no ideas, so the other
   * kinds stay one tap away.
   */
  suggest(a: {
    meal: Meal;
    day: NutritionDay;
    goal: WeightGoal | undefined;
    kind?: MealIdeas_Kind;
    now?: Date;
    limit?: number;
  }): MealIdeas_Suggestion | undefined {
    const kind = a.kind ?? "best";
    const now = a.now ?? new Date();
    const limit = a.limit ?? 3;
    if (!NutritionDay.hasTarget(a.day)) return undefined;
    const left = NutritionDay.remaining(a.day);
    if (!(left >= MealIdeas.smallestLeft)) return undefined;
    const proteinTarget = NutritionDay.target(a.day, { for: "protein" });
    const proteinLeft = proteinTarget > 0 ? Math.max(0, proteinTarget - NutritionDay.total(a.day, { of: "protein" })) : undefined;
    const eaten = new Set(a.day.entries.flatMap((entry) => {
      const meal = Meal.fromRawValue(entry.meal);
      return meal !== undefined ? [meal] : [];
    }));
    const later = MealIdeas.later({ than: a.meal, eaten, now });
    const budget = MealIdeas.budget({ for: a.meal, caloriesLeft: left, later });
    const proteinShare = proteinLeft !== undefined ? (proteinLeft * budget) / left : undefined;
    const ideas = MealIdeas.pick({ for: a.meal, budget, caloriesLeft: left, proteinShare, goal: a.goal, kind, limit });
    if (ideas.length === 0) {
      // Nothing of this kind fits: the card stays only while best fit has
      // something, to switch back to.
      if (kind === "best") return undefined;
      if (MealIdeas.pick({ for: a.meal, budget, caloriesLeft: left, proteinShare, goal: a.goal, kind: "best", limit: 1 }).length === 0) {
        return undefined;
      }
    }
    return { meal: a.meal, budget, caloriesLeft: left, proteinLeft, goal: a.goal, later, kind, ideas };
  },

  /**
   * The best `limit` recipes for a budget, each at its best servings, and
   * no two built on the same main ingredient while others are left.
   *
   * - proteinShare: the protein this meal would ideally bring — its share
   *   of the protein left. Undefined without a protein target.
   */
  pick(a: {
    for: Meal;
    budget: number;
    caloriesLeft: number;
    proteinShare: number | undefined;
    goal: WeightGoal | undefined;
    kind?: MealIdeas_Kind;
    limit: number;
  }): MealIdeas_Idea[] {
    const kind = a.kind ?? "best";
    const lean = MealIdeas.lean(a.goal);
    const scored: { score: number; order: number; idea: MealIdeas_Idea }[] = [];
    MealIdeas.candidates(a.for, a.budget, kind).forEach((recipe, order) => {
      let best: { score: number; idea: MealIdeas_Idea } | undefined;
      for (const servings of MealIdeas.servingSteps) {
        if (servings > lean.maxServings) continue;
        const score = MealIdeas.score(recipe, { servings, meal: a.for, budget: a.budget, proteinShare: a.proteinShare, lean });
        if (score === undefined) continue;
        if (best === undefined || score > best.score) {
          const macros = Recipe.macros(recipe, { servings });
          best = { score, idea: { recipe, servings, macros, leaves: a.caloriesLeft - macros.calories } };
        }
      }
      if (best !== undefined) scored.push({ score: best.score, order, idea: best.idea });
    });
    // A kind looks through every meal's recipes; the ones that suit this
    // meal lead, so vegetarian dinner ideas start with a dinner.
    const tier = (idea: MealIdeas_Idea) => (kind === "best" || MealIdeas.suits(idea.recipe, a.for) ? 0 : 1);
    scored.sort((left, right) => {
      const t = tier(left.idea) - tier(right.idea);
      if (t !== 0) return t;
      return left.score !== right.score ? right.score - left.score : left.order - right.order;
    });

    const picked: MealIdeas_Idea[] = [];
    const used = new Set<string>();
    for (const item of scored) {
      if (picked.length >= a.limit || used.has(item.idea.recipe.imageName)) continue;
      picked.push(item.idea);
      used.add(item.idea.recipe.imageName);
    }
    for (const item of scored) {
      if (picked.length >= a.limit || picked.some((idea) => idea.recipe.id === item.idea.recipe.id)) continue;
      picked.push(item.idea);
    }
    return picked;
  },

  /**
   * How well a recipe at these servings answers the meal; undefined when it
   * goes past what the goal allows or is too small to be the meal.
   */
  score(
    recipe: Recipe,
    a: { servings: number; meal: Meal; budget: number; proteinShare: number | undefined; lean: Lean },
  ): number | undefined {
    if (!(a.budget > 0)) return undefined;
    const macros = Recipe.macros(recipe, { servings: a.servings });
    const ratio = macros.calories / a.budget;
    if (!(ratio <= a.lean.over && ratio >= 0.45)) return undefined;

    // Close to the aim matters most: a third of the way off is nothing.
    const fit = 1 - Math.min(1, Math.abs(ratio - a.lean.fill) / 0.35);
    const split = Recipe.energySplit(recipe);
    // Protein both as a share of the energy and as the grams the meal
    // should bring, when the day has a target to bring them toward.
    const density = Math.min(1, split.protein / 0.35);
    const coverage =
      a.proteinShare !== undefined ? (a.proteinShare <= 0 ? 1 : Math.min(1, macros.protein / a.proteinShare)) : density;
    let score = 2 * fit + (a.lean.protein * (density + coverage)) / 2 + a.lean.carbs * split.carbs + a.lean.fat * split.fat;
    if (recipe.meal === a.meal || (a.meal === Meal.preWorkout && recipe.meal === Meal.snack)) score += 0.5;
    // A whole recipe reads simplest; halves and doubles need a reason.
    if (a.servings !== 1) score -= 0.15;
    if (a.servings === 2) score -= 0.1;
    return score;
  },
};
