import Foundation

/// Asking Tally whether a logged item's numbers are right — what people do
/// by pasting it into a chatbot. The meal scan answers it: the item goes in
/// as the plate, with one line asking for a check, and Tally's plate comes
/// back with its own numbers for that amount.
public enum FoodCheck {
    public enum Kind: String, Equatable, Sendable {
        /// Within `tolerance` of what was logged.
        case close
        /// Tally thinks it is worth more than was logged.
        case higher
        case lower
    }

    public struct Verdict: Equatable, Sendable {
        public let kind: Kind
        /// Tally's one line about it.
        public let say: String
        public let calories: Double
        public let protein: Double
        public let carbs: Double
        public let fat: Double
        /// Tally's kcal minus the logged kcal.
        public let difference: Double

        public init(kind: Kind, say: String, calories: Double, protein: Double, carbs: Double, fat: Double, difference: Double) {
            self.kind = kind
            self.say = say
            self.calories = calories
            self.protein = protein
            self.carbs = carbs
            self.fat = fat
            self.difference = difference
        }
    }

    /// Within this share of the logged kcal, or `slack` kcal, the numbers
    /// count as right: two honest estimates of a plate differ by that much.
    public static let tolerance = 0.1
    public static let slack: Double = 30

    /// What Tally is asked: this one item, as it was logged.
    public static func request(for entry: NutritionEntry) -> FoodScanRequest {
        let grams = entry.isWeighed ? (entry.amount ?? 0) : 0
        let item = ScannedFood(
            name: entry.name, grams: grams, calories: entry.calories,
            protein: entry.protein, carbs: entry.carbs, fat: entry.fat, confidence: .medium
        )
        return FoodScanRequest(imageJPEG: nil, text: question(for: entry), plate: [item])
    }

    /// "Check this item I logged: Spaghetti bolognese, 350 g, 420 kcal, …"
    public static func question(for entry: NutritionEntry) -> String {
        func number(_ value: Double) -> String {
            value == value.rounded() ? String(Int(value)) : String(format: "%.1f", value)
        }
        let portion = entry.portion ?? "one portion"
        return "Check this item I logged: \(entry.name), \(portion), \(number(entry.calories)) kcal, "
            + "\(number(entry.protein)) g protein, \(number(entry.carbs)) g carbs, \(number(entry.fat)) g fat. "
            + "Return the same item at the same amount with the values you believe are right. Ask no question."
    }

    /// Tally's answer read against the entry. Nil when Tally named no food.
    public static func verdict(for entry: NutritionEntry, answer: FoodScanAnswer) -> Verdict? {
        guard !answer.items.isEmpty else { return nil }
        func sum(_ value: (ScannedFood) -> Double) -> Double {
            (answer.items.reduce(0) { $0 + value($1) } * 10).rounded() / 10
        }
        let calories = sum(\.calories).rounded()
        let difference = calories - entry.calories
        let allowed = max(slack, entry.calories * tolerance)
        let kind: Kind = abs(difference) <= allowed ? .close : difference > 0 ? .higher : .lower
        return Verdict(
            kind: kind, say: answer.say, calories: calories,
            protein: sum(\.protein), carbs: sum(\.carbs), fat: sum(\.fat), difference: difference
        )
    }

    /// The entry with Tally's numbers, at the same amount and everything
    /// else as it was.
    public static func applied(_ verdict: Verdict, to entry: NutritionEntry) -> NutritionEntry {
        entry.with(calories: verdict.calories, protein: verdict.protein, carbs: verdict.carbs, fat: verdict.fat)
    }
}
