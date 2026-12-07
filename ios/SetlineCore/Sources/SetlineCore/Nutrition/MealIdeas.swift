import Foundation

/// What the next meal could be, with what is left of today, for the goal
/// being followed.
///
/// The card on Nutrition asks one question: with this much left, what would
/// make a good next meal? It answers with the app's own recipes, at a serving
/// count (½, 1, 1½ or 2) that fills the meal's share of what is left — all of
/// it when no main meal is still to come — leaning the way the goal leans:
/// a cut stays under and puts protein first, a lean bulk fills the room with
/// protein and carbs, a bulk eats up. Nothing is invented: every idea is a
/// recipe in `Recipes.all`, and its numbers are the recipe's own.
public enum MealIdeas {

    /// One recipe, at the servings that fit.
    public struct Idea: Identifiable, Equatable, Sendable {
        public let recipe: Recipe
        public let servings: Double
        public let macros: Recipe.Macros
        /// What is left of the day after it; below zero when it goes over.
        public let leaves: Double

        public var id: String { recipe.id }
    }

    /// The card: which meal, what it aims at, and the ideas, best first.
    public struct Suggestion: Equatable, Sendable {
        public let meal: Meal
        /// The calories the meal is aimed at.
        public let budget: Double
        public let caloriesLeft: Double
        /// Nil without a protein target.
        public let proteinLeft: Double?
        public let goal: WeightGoal?
        /// The main meals still to come after this one, which keep their share.
        public let later: [Meal]
        public let kind: Kind
        /// Best first. Empty only for a kind with nothing that fits, so the
        /// card can say so and offer the others.
        public let ideas: [Idea]
    }

    /// What kind of idea is asked for. Best fit takes the recipes the meal
    /// may be; every other kind looks through the whole collection — a quick
    /// breakfast makes a fine late dinner — and keeps only its own kind.
    public enum Kind: String, CaseIterable, Identifiable, Sendable {
        case best, highProtein, quick, noCook, vegetarian, mealPrep

        public var id: String { rawValue }

        public var title: String {
            switch self {
            case .best: return "Best fit"
            case .highProtein: return "High protein"
            case .quick: return "Quick"
            case .noCook: return "No cooking"
            case .vegetarian: return "Vegetarian"
            case .mealPrep: return "Meal prep"
            }
        }

        /// How a sentence names its recipes: "No vegetarian recipe fits".
        public var spoken: String {
            switch self {
            case .best: return ""
            case .highProtein: return "high-protein"
            case .quick: return "quick"
            case .noCook: return "no-cook"
            case .vegetarian: return "vegetarian"
            case .mealPrep: return "meal-prep"
            }
        }

        /// Whether a recipe is of this kind. High protein is at least 35 %
        /// of the energy from protein; vegetarian takes plant-based too.
        public func admits(_ recipe: Recipe) -> Bool {
            switch self {
            case .best: return true
            case .highProtein: return recipe.energySplit.protein >= 0.35
            case .quick: return recipe.tags.contains(.quick)
            case .noCook: return recipe.tags.contains(.noCook)
            case .vegetarian: return recipe.tags.contains(.vegetarian) || recipe.tags.contains(.plantBased)
            case .mealPrep: return recipe.tags.contains(.mealPrep)
            }
        }
    }

    /// How many ideas the card can show: three at first, the rest on asking.
    public static let most = 6

    /// Below this much left there is no card: what fits is a piece of fruit.
    public static let smallestLeft: Double = 150

    /// The day's main meals, in the order they are eaten.
    public static let mainMeals: [Meal] = [.ontbijt, .lunch, .avondeten]

    /// The servings an idea is offered at.
    public static let servingSteps: [Double] = [0.5, 1, 1.5, 2]

    /// The share of the day each meal is usually given: a lighter breakfast,
    /// the larger meals later, a snack a tenth.
    static func weight(_ meal: Meal) -> Double {
        switch meal {
        case .ontbijt: return 25
        case .lunch: return 35
        case .avondeten: return 40
        case .snack, .preWorkout: return 10
        }
    }

    /// The main meals still to come after `meal` that have nothing logged.
    /// After a snack that is what comes after the hour's own meal.
    public static func later(than meal: Meal, eaten: Set<Meal>, now: Date, calendar: Calendar = .current) -> [Meal] {
        let anchor = mainMeals.contains(meal) ? meal : Meal.likely(at: now, calendar: calendar)
        guard let index = mainMeals.firstIndex(of: anchor) else { return [] }
        return mainMeals[(index + 1)...].filter { !eaten.contains($0) }
    }

    /// What the meal is aimed at: all that is left when no main meal is to
    /// come, else its share beside the ones that are.
    public static func budget(for meal: Meal, caloriesLeft: Double, later: [Meal]) -> Double {
        guard !later.isEmpty else { return caloriesLeft }
        let rest = later.reduce(0) { $0 + weight($1) }
        return (caloriesLeft * weight(meal) / (weight(meal) + rest)).rounded()
    }

    /// How a goal leans. `fill` is the share of the budget aimed at, `over`
    /// the most an idea may reach; the rest weigh a recipe's energy split.
    struct Lean {
        let fill: Double
        let over: Double
        let protein: Double
        let carbs: Double
        let fat: Double
        let maxServings: Double
    }

    static func lean(_ goal: WeightGoal?) -> Lean {
        switch goal {
        case .cut: return Lean(fill: 0.82, over: 1.0, protein: 3.0, carbs: 0, fat: -2.0, maxServings: 1.5)
        case .recomp: return Lean(fill: 0.92, over: 1.02, protein: 2.4, carbs: 0.4, fat: -1.2, maxServings: 2)
        case .leanBulk: return Lean(fill: 0.95, over: 1.05, protein: 1.4, carbs: 2.2, fat: -1.0, maxServings: 2)
        case .bulk: return Lean(fill: 1.0, over: 1.1, protein: 0.8, carbs: 1.6, fat: 0.4, maxServings: 2)
        case .maintain, nil: return Lean(fill: 0.95, over: 1.05, protein: 1.2, carbs: 0.6, fat: -0.4, maxServings: 2)
        }
    }

    /// The recipes a meal may be: lunch and dinner stand in for each other;
    /// a snack with room for more also takes the quick breakfasts. Any other
    /// kind than best fit looks through every recipe of that kind.
    static func candidates(for meal: Meal, budget: Double, kind: Kind = .best) -> [Recipe] {
        guard kind == .best else {
            // The meal's own recipes first, so equal scores keep them on top.
            let all = Recipes.all.filter(kind.admits)
            let own = meal == .preWorkout ? Meal.snack : meal
            return all.filter { $0.meal == own } + all.filter { $0.meal != own }
        }
        switch meal {
        case .ontbijt:
            return Recipes.for(.ontbijt)
        case .lunch, .avondeten:
            let other: Meal = meal == .lunch ? .avondeten : .lunch
            return Recipes.for(meal) + Recipes.for(other)
        case .snack, .preWorkout:
            let snacks = Recipes.for(.snack)
            guard budget > 400 else { return snacks }
            return snacks + Recipes.for(.ontbijt).filter { $0.minutes <= 10 }
        }
    }

    /// The card for `meal`, or nil when there is nothing to aim at: no
    /// calorie target, too little left, or no recipe at all that fits. A kind
    /// with nothing that fits still gets its card, with no ideas, so the
    /// other kinds stay one tap away.
    public static func suggest(
        meal: Meal,
        day: NutritionDay,
        goal: WeightGoal?,
        kind: Kind = .best,
        now: Date = Date(),
        limit: Int = 3,
        calendar: Calendar = .current
    ) -> Suggestion? {
        guard day.hasTarget else { return nil }
        let left = day.remaining
        guard left >= smallestLeft else { return nil }
        let proteinTarget = day.target(for: .protein)
        let proteinLeft = proteinTarget > 0 ? max(0, proteinTarget - day.total(of: .protein)) : nil
        let eaten = Set(day.entries.compactMap { Meal(rawValue: $0.meal) })
        let later = later(than: meal, eaten: eaten, now: now, calendar: calendar)
        let budget = budget(for: meal, caloriesLeft: left, later: later)
        let proteinShare = proteinLeft.map { $0 * budget / left }
        let ideas = pick(for: meal, budget: budget, caloriesLeft: left, proteinShare: proteinShare,
                         goal: goal, kind: kind, limit: limit)
        if ideas.isEmpty {
            // Nothing of this kind fits: the card stays only while best fit
            // has something, to switch back to.
            guard kind != .best,
                  !pick(for: meal, budget: budget, caloriesLeft: left, proteinShare: proteinShare,
                        goal: goal, kind: .best, limit: 1).isEmpty else { return nil }
        }
        return Suggestion(meal: meal, budget: budget, caloriesLeft: left, proteinLeft: proteinLeft,
                          goal: goal, later: later, kind: kind, ideas: ideas)
    }

    /// The best `limit` recipes for a budget, each at its best servings, and
    /// no two built on the same main ingredient while others are left.
    ///
    /// - proteinShare: the protein this meal would ideally bring — its share
    ///   of the protein left. Nil without a protein target.
    static func pick(
        for meal: Meal,
        budget: Double,
        caloriesLeft: Double,
        proteinShare: Double?,
        goal: WeightGoal?,
        kind: Kind = .best,
        limit: Int
    ) -> [Idea] {
        let lean = lean(goal)
        var scored: [(score: Double, order: Int, idea: Idea)] = []
        for (order, recipe) in candidates(for: meal, budget: budget, kind: kind).enumerated() {
            var best: (score: Double, idea: Idea)?
            for servings in servingSteps where servings <= lean.maxServings {
                guard let score = score(recipe, servings: servings, meal: meal, budget: budget,
                                        proteinShare: proteinShare, lean: lean) else { continue }
                if best == nil || score > best!.score {
                    let macros = recipe.macros(servings: servings)
                    best = (score, Idea(recipe: recipe, servings: servings, macros: macros,
                                        leaves: caloriesLeft - macros.calories))
                }
            }
            if let best { scored.append((best.score, order, best.idea)) }
        }
        // A kind looks through every meal's recipes; the ones that suit this
        // meal lead, so vegetarian dinner ideas start with a dinner.
        func tier(_ idea: Idea) -> Int { kind == .best || suits(idea.recipe, meal) ? 0 : 1 }
        scored.sort { left, right in
            let (a, b) = (tier(left.idea), tier(right.idea))
            if a != b { return a < b }
            return left.score != right.score ? left.score > right.score : left.order < right.order
        }

        var picked: [Idea] = []
        var used: Set<String> = []
        for item in scored where picked.count < limit && !used.contains(item.idea.recipe.imageName) {
            picked.append(item.idea)
            used.insert(item.idea.recipe.imageName)
        }
        for item in scored where picked.count < limit && !picked.contains(where: { $0.id == item.idea.id }) {
            picked.append(item.idea)
        }
        return picked
    }

    /// Whether a recipe is the kind of thing eaten at this meal: lunch and
    /// dinner stand in for each other.
    static func suits(_ recipe: Recipe, _ meal: Meal) -> Bool {
        switch meal {
        case .lunch, .avondeten: return recipe.meal == .lunch || recipe.meal == .avondeten
        case .ontbijt: return recipe.meal == .ontbijt
        case .snack, .preWorkout: return recipe.meal == .snack
        }
    }

    /// How well a recipe at these servings answers the meal; nil when it
    /// goes past what the goal allows or is too small to be the meal.
    static func score(
        _ recipe: Recipe,
        servings: Double,
        meal: Meal,
        budget: Double,
        proteinShare: Double?,
        lean: Lean
    ) -> Double? {
        guard budget > 0 else { return nil }
        let macros = recipe.macros(servings: servings)
        let ratio = macros.calories / budget
        guard ratio <= lean.over, ratio >= 0.45 else { return nil }

        // Close to the aim matters most: a third of the way off is nothing.
        let fit = 1 - min(1, abs(ratio - lean.fill) / 0.35)
        let split = recipe.energySplit
        // Protein both as a share of the energy and as the grams the meal
        // should bring, when the day has a target to bring them toward.
        let density = min(1, split.protein / 0.35)
        let coverage = proteinShare.map { share in share <= 0 ? 1 : min(1, macros.protein / share) } ?? density
        var score = 2 * fit
            + lean.protein * (density + coverage) / 2
            + lean.carbs * split.carbs
            + lean.fat * split.fat
        if recipe.meal == meal || (meal == .preWorkout && recipe.meal == .snack) { score += 0.5 }
        // A whole recipe reads simplest; halves and doubles need a reason.
        if servings != 1 { score -= 0.15 }
        if servings == 2 { score -= 0.1 }
        return score
    }
}
