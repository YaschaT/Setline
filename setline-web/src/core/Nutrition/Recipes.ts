import { Schedule } from "../Engine/Schedule";
import { rounded } from "../Support/swift";
import { Meal, NutritionEntry } from "./NutritionDay";

export interface Recipe_Macros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export const Recipe_Macros = {
  make(calories: number, protein: number, carbs: number, fat: number): Recipe_Macros {
    return { calories, protein, carbs, fat };
  },
};

export interface Recipe_Ingredient {
  name: string;
  grams: number;
  /** How it is said in the list: "60 g", "3 eggs", "1 tbsp". */
  amount: string;
  per100: Recipe_Macros;
}

export const Recipe_Ingredient = {
  make(name: string, grams: number, amount: string | undefined, per100: Recipe_Macros): Recipe_Ingredient {
    return { name, grams, amount: amount ?? `${Math.trunc(grams)} g`, per100 };
  },

  /** What this ingredient brings to the recipe, at `servings`. */
  macros(self: Recipe_Ingredient, a: { servings?: number } = {}): Recipe_Macros {
    const factor = (self.grams * (a.servings ?? 1)) / 100;
    return Recipe_Macros.make(
      rounded(self.per100.calories * factor), rounded(self.per100.protein * factor * 10) / 10,
      rounded(self.per100.carbs * factor * 10) / 10, rounded(self.per100.fat * factor * 10) / 10,
    );
  },

  /**
   * How the list says it for `servings`: weighed amounts in grams, counted
   * ones as "2 × 1 scoop".
   */
  amount(self: Recipe_Ingredient, a: { servings: number }): string {
    if (a.servings === 1) return self.amount;
    if (self.amount === `${Math.trunc(self.grams)} g`) return `${Math.trunc(rounded(self.grams * a.servings))} g`;
    return `${Recipe.servingsLabel(a.servings)} × ${self.amount}`;
  },
};

/** What kind of cooking a recipe asks for, said as a chip. */
export type Recipe_Tag = "Under 10 min" | "No cooking" | "Vegetarian" | "Plant-based" | "Meal prep";

export const Recipe_Tag = {
  quick: "Under 10 min" as Recipe_Tag,
  noCook: "No cooking" as Recipe_Tag,
  vegetarian: "Vegetarian" as Recipe_Tag,
  plantBased: "Plant-based" as Recipe_Tag,
  mealPrep: "Meal prep" as Recipe_Tag,
  allCases: ["Under 10 min", "No cooking", "Vegetarian", "Plant-based", "Meal prep"] as Recipe_Tag[],
};

/**
 * High-protein recipes for each meal of the day, written for SETLINE: what
 * goes in, in grams, and how to make it in a few plain steps.
 *
 * Every number is worked out from the ingredients — the same USDA FoodData
 * Central values per 100 g the quick adds use — never typed in, so a recipe
 * and a logged portion of the same food always agree. Each recipe borrows
 * the photo of its main ingredient, so no new imagery has to be licensed.
 */
export interface Recipe {
  id: string;
  name: string;
  meal: Meal;
  minutes: number;
  /** One line on why it is in the list. */
  summary: string;
  ingredients: Recipe_Ingredient[];
  steps: string[];
  /** The main ingredient's photo. */
  imageName: string;
  /** The kinds that are written down; `tags` adds the ones the numbers say. */
  kinds?: Recipe_Tag[];
}

export const Recipe = {
  /** The whole recipe, one serving, rounded as the app rounds a portion. */
  macros(self: Recipe, a: { servings?: number } = {}): Recipe_Macros {
    const servings = a.servings ?? 1;
    const sum = (value: (m: Recipe_Macros) => number) =>
      rounded(self.ingredients.reduce((total, i) => total + (value(i.per100) * i.grams) / 100, 0) * servings);
    return Recipe_Macros.make(sum((m) => m.calories), sum((m) => m.protein), sum((m) => m.carbs), sum((m) => m.fat));
  },

  grams(self: Recipe): number {
    return self.ingredients.reduce((total, i) => total + i.grams, 0);
  },

  /** Quick first, then what is written down. */
  tags(self: Recipe): Recipe_Tag[] {
    return [...(self.minutes <= 10 ? [Recipe_Tag.quick] : []), ...(self.kinds ?? [])];
  },

  /**
   * Of the energy, the share protein, carbs and fat give (4 · 4 · 9), each
   * 0…1. What the split bar on the recipe draws.
   */
  energySplit(self: Recipe): { protein: number; carbs: number; fat: number } {
    const m = Recipe.macros(self);
    const total = m.protein * 4 + m.carbs * 4 + m.fat * 9;
    if (!(total > 0)) return { protein: 0, carbs: 0, fat: 0 };
    return { protein: (m.protein * 4) / total, carbs: (m.carbs * 4) / total, fat: (m.fat * 9) / total };
  },

  /**
   * Whether one serving fits in what is left of the day: no more than the
   * calories left (with 10 % to spare). Undefined without a calorie target.
   */
  fits(self: Recipe, a: { caloriesLeft?: number }): boolean | undefined {
    if (a.caloriesLeft === undefined) return undefined;
    return Recipe.macros(self).calories <= a.caloriesLeft * 1.1;
  },

  /** "½", "1", "1½", "2". */
  servingsLabel(servings: number): string {
    const whole = Math.trunc(servings);
    const half = servings - whole >= 0.5;
    if (half) return whole === 0 ? "½" : `${whole}½`;
    return `${whole}`;
  },

  /** What logging it writes: one entry, the recipe's name and totals. */
  entry(self: Recipe, a: { id: string; date: Date; meal?: Meal; servings?: number }): NutritionEntry {
    const servings = a.servings ?? 1;
    const m = Recipe.macros(self, { servings });
    return NutritionEntry.make({
      id: a.id,
      date: Schedule.dateKey(a.date),
      meal: a.meal ?? self.meal,
      name: self.name,
      calories: m.calories,
      protein: m.protein,
      carbs: m.carbs,
      fat: m.fat,
      amount: rounded(Recipe.grams(self) * servings),
      unit: "g",
      loggedAt: a.date,
    });
  },

  /** Swift `==`: the same recipe is the same id. */
  equals(lhs: Recipe, rhs: Recipe): boolean {
    return lhs.id === rhs.id;
  },
};

function recipe(r: Recipe): Recipe {
  return r;
}

// Per 100 g, rounded from USDA FoodData Central.
const oats = Recipe_Macros.make(389, 17, 66, 7);
const milk = Recipe_Macros.make(47, 3.4, 4.8, 1.6);
const whey = Recipe_Macros.make(400, 80, 8, 6);
const banana = Recipe_Macros.make(89, 1.1, 23, 0.3);
const blueberries = Recipe_Macros.make(57, 0.7, 14.5, 0.3);
const quark = Recipe_Macros.make(67, 12, 4, 0.2);
const honey = Recipe_Macros.make(304, 0.3, 82, 0);
const eggs = Recipe_Macros.make(143, 12.6, 0.7, 9.5);
const spinach = Recipe_Macros.make(23, 2.9, 3.6, 0.4);
const bread = Recipe_Macros.make(247, 13, 41, 3.4);
const oliveOil = Recipe_Macros.make(884, 0, 0, 100);
const chicken = Recipe_Macros.make(165, 31, 0, 3.6);
const rice = Recipe_Macros.make(130, 2.7, 28, 0.3);
const broccoli = Recipe_Macros.make(34, 2.8, 7, 0.4);
const soySauce = Recipe_Macros.make(53, 8, 4.9, 0.6);
const tuna = Recipe_Macros.make(116, 26, 0, 1);
const wrap = Recipe_Macros.make(300, 9, 50, 7);
const avocado = Recipe_Macros.make(160, 2, 8.5, 14.7);
const tomatoes = Recipe_Macros.make(18, 0.9, 3.9, 0.2);
const yogurt = Recipe_Macros.make(59, 10, 3.6, 0.4);
const lentils = Recipe_Macros.make(116, 9, 20, 0.4);
const feta = Recipe_Macros.make(264, 14, 4, 21);
const cucumber = Recipe_Macros.make(15, 0.7, 3.6, 0.1);
const salmon = Recipe_Macros.make(208, 20, 0, 13);
const sweetPotato = Recipe_Macros.make(86, 1.6, 20, 0.1);
const pasta = Recipe_Macros.make(348, 14, 71, 2.5);
const beef = Recipe_Macros.make(137, 21, 0, 5.5);
const passata = Recipe_Macros.make(30, 1.4, 5.5, 0.2);
const tofu = Recipe_Macros.make(144, 17.3, 2.8, 8.7);
const cottage = Recipe_Macros.make(81, 10.5, 4.8, 2.3);
const apple = Recipe_Macros.make(52, 0.3, 14, 0.2);
const cinnamon = Recipe_Macros.make(247, 4, 81, 1.2);
const peanutButter = Recipe_Macros.make(588, 25, 20, 50);
const turkey = Recipe_Macros.make(135, 30, 0, 1);

const all = [
    // Breakfast
    recipe({ id: "protein-oats", name: "Protein oats", meal: Meal.ontbijt, minutes: 10,
           summary: "Slow carbs and a protein-heavy start to the day.",
           ingredients: [
               Recipe_Ingredient.make("Oats", 60, undefined, oats), Recipe_Ingredient.make("Semi-skimmed milk", 250, "250 ml", milk),
               Recipe_Ingredient.make("Whey protein", 30, "1 scoop", whey), Recipe_Ingredient.make("Banana", 60, "½ banana", banana),
               Recipe_Ingredient.make("Blueberries", 50, undefined, blueberries),
           ],
           steps: [
               "Bring the oats and milk to a gentle simmer and stir for 4–5 minutes until thick.",
               "Take the pan off the heat and stir in the whey until smooth — off the heat, so it does not clump.",
               "Slice the banana over the top and add the blueberries.",
           ],
           imageName: "FoodOats", kinds: [Recipe_Tag.vegetarian] }),
    recipe({ id: "quark-bowl", name: "Quark berry bowl", meal: Meal.ontbijt, minutes: 5,
           summary: "No cooking, done in five minutes.",
           ingredients: [
               Recipe_Ingredient.make("Quark", 250, undefined, quark), Recipe_Ingredient.make("Blueberries", 100, undefined, blueberries),
               Recipe_Ingredient.make("Oats", 30, undefined, oats), Recipe_Ingredient.make("Honey", 10, "2 tsp", honey),
           ],
           steps: [
               "Spoon the quark into a bowl and stir it until creamy.",
               "Top with the blueberries and scatter the oats over for crunch.",
               "Drizzle with the honey.",
           ],
           imageName: "FoodQuark", kinds: [Recipe_Tag.noCook, Recipe_Tag.vegetarian] }),
    recipe({ id: "spinach-scramble", name: "Spinach scramble on toast", meal: Meal.ontbijt, minutes: 10,
           summary: "Three eggs, greens and wholegrain bread.",
           ingredients: [
               Recipe_Ingredient.make("Eggs", 150, "3 eggs", eggs), Recipe_Ingredient.make("Spinach", 50, "2 handfuls", spinach),
               Recipe_Ingredient.make("Wholegrain bread", 70, "2 slices", bread), Recipe_Ingredient.make("Olive oil", 5, "1 tsp", oliveOil),
           ],
           steps: [
               "Toast the bread.",
               "Warm the oil in a pan over medium heat and wilt the spinach for a minute.",
               "Whisk the eggs with a pinch of salt, pour them in and stir slowly until just set.",
               "Pile onto the toast and finish with black pepper.",
           ],
           imageName: "FoodEggs", kinds: [Recipe_Tag.vegetarian] }),

    // Lunch
    recipe({ id: "chicken-rice-bowl", name: "Chicken rice bowl", meal: Meal.lunch, minutes: 20,
           summary: "The classic: lean protein, rice and greens.",
           ingredients: [
               Recipe_Ingredient.make("Chicken breast", 150, undefined, chicken), Recipe_Ingredient.make("Rice, cooked", 200, undefined, rice),
               Recipe_Ingredient.make("Broccoli", 100, undefined, broccoli), Recipe_Ingredient.make("Soy sauce", 10, "2 tsp", soySauce),
               Recipe_Ingredient.make("Olive oil", 5, "1 tsp", oliveOil),
           ],
           steps: [
               "Cut the chicken into strips and season with salt and pepper.",
               "Fry in the oil over medium-high heat for 6–7 minutes, turning, until cooked through.",
               "Steam or boil the broccoli for 4 minutes.",
               "Fill a bowl with the rice, add the chicken and broccoli, and pour over the soy sauce.",
           ],
           imageName: "FoodChicken", kinds: [Recipe_Tag.mealPrep] }),
    recipe({ id: "tuna-avocado-wrap", name: "Tuna avocado wrap", meal: Meal.lunch, minutes: 10,
           summary: "Pantry protein, ready in ten minutes.",
           ingredients: [
               Recipe_Ingredient.make("Tuna", 120, "1 can", tuna), Recipe_Ingredient.make("Wholewheat wrap", 60, "1 wrap", wrap),
               Recipe_Ingredient.make("Avocado", 50, "⅓ avocado", avocado), Recipe_Ingredient.make("Cherry tomatoes", 60, "5 tomatoes", tomatoes),
               Recipe_Ingredient.make("Greek yogurt", 30, "2 tbsp", yogurt),
           ],
           steps: [
               "Drain the tuna and mix it with the yogurt, salt and pepper.",
               "Mash the avocado and spread it over the wrap.",
               "Add the tuna and the halved tomatoes, then roll it up tightly and cut in two.",
           ],
           imageName: "FoodTuna", kinds: [Recipe_Tag.noCook] }),
    recipe({ id: "lentil-feta-salad", name: "Lentil feta salad", meal: Meal.lunch, minutes: 15,
           summary: "Plant protein and fibre that keeps you full.",
           ingredients: [
               Recipe_Ingredient.make("Lentils, cooked", 200, undefined, lentils), Recipe_Ingredient.make("Feta", 40, undefined, feta),
               Recipe_Ingredient.make("Cucumber", 100, "⅓ cucumber", cucumber), Recipe_Ingredient.make("Cherry tomatoes", 80, undefined, tomatoes),
               Recipe_Ingredient.make("Spinach", 30, "1 handful", spinach), Recipe_Ingredient.make("Olive oil", 10, "2 tsp", oliveOil),
           ],
           steps: [
               "Rinse and drain the lentils.",
               "Dice the cucumber and halve the tomatoes.",
               "Toss everything with the spinach, the oil and a squeeze of lemon.",
               "Crumble the feta over the top.",
           ],
           imageName: "FoodLentils", kinds: [Recipe_Tag.vegetarian, Recipe_Tag.mealPrep] }),

    // Dinner
    recipe({ id: "salmon-tray", name: "Salmon sweet potato tray", meal: Meal.avondeten, minutes: 30,
           summary: "One tray, omega-3s and slow carbs.",
           ingredients: [
               Recipe_Ingredient.make("Salmon", 150, "1 fillet", salmon), Recipe_Ingredient.make("Sweet potato", 250, "1 medium", sweetPotato),
               Recipe_Ingredient.make("Broccoli", 150, undefined, broccoli), Recipe_Ingredient.make("Olive oil", 10, "2 tsp", oliveOil),
           ],
           steps: [
               "Heat the oven to 200 °C.",
               "Cut the sweet potato into wedges, toss with half the oil and roast for 15 minutes.",
               "Add the salmon and the broccoli, drizzle with the rest of the oil and season.",
               "Roast 12 minutes more, until the salmon flakes.",
           ],
           imageName: "FoodSalmon" }),
    recipe({ id: "beef-pasta", name: "Lean beef pasta", meal: Meal.avondeten, minutes: 25,
           summary: "Comfort food, built around lean protein.",
           ingredients: [
               Recipe_Ingredient.make("Wholewheat pasta, dry", 90, undefined, pasta), Recipe_Ingredient.make("Lean beef mince", 125, undefined, beef),
               Recipe_Ingredient.make("Passata", 200, "200 ml", passata), Recipe_Ingredient.make("Spinach", 40, "1 handful", spinach),
           ],
           steps: [
               "Cook the pasta in salted water as the pack says.",
               "Brown the mince in a dry pan over high heat, breaking it up, for 5 minutes.",
               "Add the passata, season, and simmer for 10 minutes.",
               "Stir the spinach through until wilted, then toss with the drained pasta.",
           ],
           imageName: "FoodPasta", kinds: [Recipe_Tag.mealPrep] }),
    recipe({ id: "tofu-stir-fry", name: "Tofu stir-fry", meal: Meal.avondeten, minutes: 20,
           summary: "Fully plant-based and protein-rich.",
           ingredients: [
               Recipe_Ingredient.make("Tofu, firm", 200, undefined, tofu), Recipe_Ingredient.make("Rice, cooked", 180, undefined, rice),
               Recipe_Ingredient.make("Broccoli", 120, undefined, broccoli), Recipe_Ingredient.make("Soy sauce", 15, "1 tbsp", soySauce),
               Recipe_Ingredient.make("Olive oil", 10, "2 tsp", oliveOil),
           ],
           steps: [
               "Press the tofu dry with a towel and cut it into cubes.",
               "Fry in the oil over high heat for 8 minutes until golden on all sides.",
               "Add the broccoli and a splash of water, cover, and steam for 3 minutes.",
               "Stir in the soy sauce and serve over the rice.",
           ],
           imageName: "FoodTofu", kinds: [Recipe_Tag.plantBased, Recipe_Tag.mealPrep] }),

    // Snacks
    recipe({ id: "cottage-apple", name: "Cottage cheese & apple", meal: Meal.snack, minutes: 2,
           summary: "Sweet, crunchy, and slow-digesting protein.",
           ingredients: [
               Recipe_Ingredient.make("Cottage cheese", 200, undefined, cottage), Recipe_Ingredient.make("Apple", 150, "1 small apple", apple),
               Recipe_Ingredient.make("Cinnamon", 1, "a pinch", cinnamon),
           ],
           steps: [
               "Dice the apple.",
               "Spoon over the cottage cheese and dust with cinnamon.",
           ],
           imageName: "FoodCottage", kinds: [Recipe_Tag.noCook, Recipe_Tag.vegetarian] }),
    recipe({ id: "peanut-yogurt", name: "Peanut yogurt bowl", meal: Meal.snack, minutes: 3,
           summary: "Creamy and filling between meals.",
           ingredients: [
               Recipe_Ingredient.make("Greek yogurt", 200, undefined, yogurt), Recipe_Ingredient.make("Peanut butter", 15, "1 tbsp", peanutButter),
               Recipe_Ingredient.make("Blueberries", 60, undefined, blueberries),
           ],
           steps: [
               "Stir the peanut butter loosely through the yogurt, leaving ribbons.",
               "Top with the blueberries.",
           ],
           imageName: "FoodYogurt", kinds: [Recipe_Tag.noCook, Recipe_Tag.vegetarian] }),
    recipe({ id: "turkey-avocado-toast", name: "Turkey avocado toast", meal: Meal.snack, minutes: 5,
           summary: "A savoury snack between meals.",
           ingredients: [
               Recipe_Ingredient.make("Wholegrain bread", 35, "1 slice", bread), Recipe_Ingredient.make("Turkey breast", 60, "3 slices", turkey),
               Recipe_Ingredient.make("Avocado", 30, "¼ avocado", avocado),
           ],
           steps: [
               "Toast the bread and spread the avocado over it.",
               "Lay the turkey on top and finish with pepper and a little salt.",
           ],
           imageName: "FoodTurkey" }),
    // Added 2026-12: more to choose from, five a meal.
    recipe({ id: "overnight-oats", name: "Overnight protein oats", meal: Meal.ontbijt, minutes: 5,
           summary: "Made the night before, eaten cold from the jar.",
           ingredients: [
               Recipe_Ingredient.make("Oats", 50, undefined, oats), Recipe_Ingredient.make("Semi-skimmed milk", 200, "200 ml", milk),
               Recipe_Ingredient.make("Whey protein", 30, "1 scoop", whey), Recipe_Ingredient.make("Greek yogurt", 100, undefined, yogurt),
               Recipe_Ingredient.make("Blueberries", 50, undefined, blueberries),
           ],
           steps: [
               "Stir the oats, milk, whey and yogurt together in a jar until no powder is left.",
               "Close it and leave it in the fridge overnight, or at least 4 hours.",
               "Stir once more and top with the blueberries.",
           ],
           imageName: "FoodBlueberries", kinds: [Recipe_Tag.noCook, Recipe_Tag.vegetarian, Recipe_Tag.mealPrep] }),
    recipe({ id: "banana-shake", name: "Banana oat shake", meal: Meal.ontbijt, minutes: 3,
           summary: "Breakfast you can drink on the way.",
           ingredients: [
               Recipe_Ingredient.make("Semi-skimmed milk", 300, "300 ml", milk), Recipe_Ingredient.make("Whey protein", 30, "1 scoop", whey),
               Recipe_Ingredient.make("Banana", 120, "1 banana", banana), Recipe_Ingredient.make("Oats", 30, undefined, oats),
               Recipe_Ingredient.make("Peanut butter", 15, "1 tbsp", peanutButter),
           ],
           steps: [
               "Put everything in a blender, the milk first.",
               "Blend for 30 seconds until smooth; add a few ice cubes if you like it cold.",
           ],
           imageName: "FoodShake", kinds: [Recipe_Tag.noCook, Recipe_Tag.vegetarian] }),
    recipe({ id: "egg-avocado-toast", name: "Egg avocado toast", meal: Meal.lunch, minutes: 10,
           summary: "Eggs and cottage cheese make it a full protein lunch.",
           ingredients: [
               Recipe_Ingredient.make("Eggs", 150, "3 eggs", eggs), Recipe_Ingredient.make("Wholegrain bread", 70, "2 slices", bread),
               Recipe_Ingredient.make("Avocado", 50, "⅓ avocado", avocado), Recipe_Ingredient.make("Cottage cheese", 100, undefined, cottage),
               Recipe_Ingredient.make("Cherry tomatoes", 60, "5 tomatoes", tomatoes),
           ],
           steps: [
               "Boil the eggs for 7 minutes, cool them in cold water and peel.",
               "Toast the bread and mash the avocado over it.",
               "Spread the cottage cheese on top, then the sliced eggs and halved tomatoes.",
               "Finish with salt, pepper and chilli flakes.",
           ],
           imageName: "FoodAvocado", kinds: [Recipe_Tag.vegetarian] }),
    recipe({ id: "chicken-pasta-salad", name: "Chicken pasta salad", meal: Meal.lunch, minutes: 20,
           summary: "Keeps three days in the fridge — make it on Sunday.",
           ingredients: [
               Recipe_Ingredient.make("Wholewheat pasta, dry", 75, undefined, pasta), Recipe_Ingredient.make("Chicken breast", 120, undefined, chicken),
               Recipe_Ingredient.make("Cherry tomatoes", 80, undefined, tomatoes), Recipe_Ingredient.make("Spinach", 30, "1 handful", spinach),
               Recipe_Ingredient.make("Feta", 30, undefined, feta), Recipe_Ingredient.make("Olive oil", 5, "1 tsp", oliveOil),
           ],
           steps: [
               "Cook the pasta as the pack says, then rinse it cold and drain.",
               "Fry the chicken in the oil for 6–7 minutes until cooked through, and slice it.",
               "Toss the pasta, chicken, halved tomatoes and spinach together.",
               "Crumble the feta over and season with lemon, salt and pepper.",
           ],
           imageName: "FoodPasta", kinds: [Recipe_Tag.mealPrep] }),
    recipe({ id: "teriyaki-salmon-bowl", name: "Honey soy salmon bowl", meal: Meal.avondeten, minutes: 20,
           summary: "Sweet, salty and done in one pan.",
           ingredients: [
               Recipe_Ingredient.make("Salmon", 150, "1 fillet", salmon), Recipe_Ingredient.make("Rice, cooked", 180, undefined, rice),
               Recipe_Ingredient.make("Broccoli", 100, undefined, broccoli), Recipe_Ingredient.make("Soy sauce", 15, "1 tbsp", soySauce),
               Recipe_Ingredient.make("Honey", 10, "2 tsp", honey),
           ],
           steps: [
               "Stir the soy sauce and honey together.",
               "Fry the salmon skin-side down for 4 minutes, turn it, and cook 3 more.",
               "Pour the sauce into the pan and spoon it over the salmon as it thickens.",
               "Steam the broccoli and serve everything over the rice.",
           ],
           imageName: "FoodRice" }),
    recipe({ id: "turkey-lentil-chili", name: "Turkey lentil chili", meal: Meal.avondeten, minutes: 30,
           summary: "The most protein per plate, and better the next day.",
           ingredients: [
               Recipe_Ingredient.make("Turkey mince", 150, undefined, turkey), Recipe_Ingredient.make("Lentils, cooked", 150, undefined, lentils),
               Recipe_Ingredient.make("Passata", 200, "200 ml", passata), Recipe_Ingredient.make("Rice, cooked", 120, undefined, rice),
               Recipe_Ingredient.make("Olive oil", 5, "1 tsp", oliveOil),
           ],
           steps: [
               "Brown the mince in the oil over high heat for 5 minutes.",
               "Add a teaspoon each of cumin, paprika and chilli and stir for a minute.",
               "Add the passata and the lentils and simmer for 15 minutes.",
               "Serve over the rice.",
           ],
           imageName: "FoodLentils", kinds: [Recipe_Tag.mealPrep] }),
    recipe({ id: "quark-banana-pudding", name: "Banana quark pudding", meal: Meal.snack, minutes: 3,
           summary: "Tastes like dessert, eats like a shake.",
           ingredients: [
               Recipe_Ingredient.make("Quark", 200, undefined, quark), Recipe_Ingredient.make("Banana", 60, "½ banana", banana),
               Recipe_Ingredient.make("Honey", 5, "1 tsp", honey), Recipe_Ingredient.make("Cinnamon", 1, "a pinch", cinnamon),
           ],
           steps: [
               "Mash the banana with a fork.",
               "Stir it through the quark with the honey until smooth, and dust with cinnamon.",
           ],
           imageName: "FoodBanana", kinds: [Recipe_Tag.noCook, Recipe_Tag.vegetarian] }),
    recipe({ id: "turkey-wrap", name: "Turkey snack wrap", meal: Meal.snack, minutes: 5,
           summary: "Half a lunch, for when dinner is late.",
           ingredients: [
               Recipe_Ingredient.make("Wholewheat wrap", 60, "1 wrap", wrap), Recipe_Ingredient.make("Turkey breast", 60, "3 slices", turkey),
               Recipe_Ingredient.make("Greek yogurt", 30, "2 tbsp", yogurt), Recipe_Ingredient.make("Spinach", 20, "a handful", spinach),
           ],
           steps: [
               "Spread the yogurt over the wrap and season it.",
               "Lay the turkey and spinach on top, roll it up tightly and cut in two.",
           ],
           imageName: "FoodBread", kinds: [Recipe_Tag.noCook] }),
] as Recipe[];

export const Recipes = {
  all,

  /** Photos only recipes use, credited beside the quick adds' own. */
  photoCredits: [
    { name: "Lean beef pasta", credit: "HaJunkiyada · CC BY-SA 4.0 · Wikimedia Commons" },
  ] as { name: string; credit: string }[],

  /** The recipes for one meal. Pre-workout borrows the snacks. */
  for(meal: Meal): Recipe[] {
    const wanted: Meal = meal === Meal.preWorkout ? Meal.snack : meal;
    return all.filter((r) => r.meal === wanted);
  },
};
