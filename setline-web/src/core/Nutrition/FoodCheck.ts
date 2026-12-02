import { formatF } from "../Support/nutrition";
import { rounded } from "../Support/swift";
import { FoodScanRequest, ScannedFood, type FoodScanAnswer } from "./FoodLookup";
import { NutritionEntry } from "./NutritionDay";

/**
 * Asking Tally whether a logged item's numbers are right — what people do
 * by pasting it into a chatbot. The meal scan answers it: the item goes in
 * as the plate, with one line asking for a check, and Tally's plate comes
 * back with its own numbers for that amount.
 */
export type FoodCheck_Kind = "close" | "higher" | "lower";

export interface FoodCheck_Verdict {
  kind: FoodCheck_Kind;
  /** Tally's one line about it. */
  say: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Tally's kcal minus the logged kcal. */
  difference: number;
}

function number(value: number): string {
  return value === rounded(value) ? String(Math.trunc(value)) : formatF(value, 1);
}

export const FoodCheck = {
  /**
   * Within this share of the logged kcal, or `slack` kcal, the numbers
   * count as right: two honest estimates of a plate differ by that much.
   */
  tolerance: 0.1,
  slack: 30,

  /** What Tally is asked: this one item, as it was logged. */
  request(entry: NutritionEntry): FoodScanRequest {
    const grams = NutritionEntry.isWeighed(entry) ? (entry.amount ?? 0) : 0;
    const item = ScannedFood.make({
      name: entry.name, grams, calories: entry.calories,
      protein: entry.protein, carbs: entry.carbs, fat: entry.fat, confidence: "medium",
    });
    return FoodScanRequest.make({ imageJPEG: undefined, text: FoodCheck.question(entry), plate: [item] });
  },

  /** "Check this item I logged: Spaghetti bolognese, 350 g, 420 kcal, …" */
  question(entry: NutritionEntry): string {
    const portion = NutritionEntry.portion(entry) ?? "one portion";
    return `Check this item I logged: ${entry.name}, ${portion}, ${number(entry.calories)} kcal, `
      + `${number(entry.protein)} g protein, ${number(entry.carbs)} g carbs, ${number(entry.fat)} g fat. `
      + "Return the same item at the same amount with the values you believe are right. Ask no question.";
  },

  /** Tally's answer read against the entry. Undefined when Tally named no food. */
  verdict(entry: NutritionEntry, answer: FoodScanAnswer): FoodCheck_Verdict | undefined {
    if (answer.items.length === 0) return undefined;
    const sum = (value: (f: ScannedFood) => number) =>
      rounded(answer.items.reduce((total, f) => total + value(f), 0) * 10) / 10;
    const calories = rounded(sum((f) => f.calories));
    const difference = calories - entry.calories;
    const allowed = Math.max(FoodCheck.slack, entry.calories * FoodCheck.tolerance);
    const kind: FoodCheck_Kind = Math.abs(difference) <= allowed ? "close" : difference > 0 ? "higher" : "lower";
    return {
      kind, say: answer.say, calories,
      protein: sum((f) => f.protein), carbs: sum((f) => f.carbs), fat: sum((f) => f.fat), difference,
    };
  },

  /** The entry with Tally's numbers, at the same amount and everything else as it was. */
  applied(verdict: FoodCheck_Verdict, entry: NutritionEntry): NutritionEntry {
    return NutritionEntry.with(entry, {
      calories: verdict.calories, protein: verdict.protein, carbs: verdict.carbs, fat: verdict.fat,
    });
  },
};
