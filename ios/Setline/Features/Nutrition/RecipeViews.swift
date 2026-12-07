import SwiftUI
import SetlineCore

/// Recipes in Add food, under their own tab: the ones for the meal being
/// added to, each a row that says what it is worth before it is opened — the
/// calories and all three macros, how long it takes, what kind of cooking,
/// and whether it fits what is left of the day.
struct RecipeList: View {
    let meal: Meal
    let caloriesLeft: Double?
    let display: NumberDisplay
    let onOpen: (Recipe) -> Void

    var body: some View {
        let recipes = Recipes.for(meal)
        VStack(alignment: .leading, spacing: SL.Space.s2) {
            Text("\(recipes.count) high-protein \(MealSection.title(of: meal == .preWorkout ? .snack : meal).lowercased()) recipes · values per serving")
                .slMeta()
                .foregroundStyle(SL.Ink.tertiary)
            ForEach(recipes) { recipe in
                RecipeRow(recipe: recipe, display: display, fits: recipe.fits(caloriesLeft: caloriesLeft)) { onOpen(recipe) }
            }
            Text("Values worked out per ingredient from USDA FoodData Central.")
                .slMeta()
                .foregroundStyle(SL.Ink.tertiary)
                .padding(.top, SL.Space.s1)
        }
    }
}

/// One recipe as a row card: photo, name, time and kind; the calories with
/// the three macros as numbers and as one split bar.
struct RecipeRow: View {
    let recipe: Recipe
    let display: NumberDisplay
    let fits: Bool?
    let onOpen: () -> Void

    var body: some View {
        let m = recipe.macros
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: SL.Space.s3) {
                HStack(alignment: .top, spacing: SL.Space.s3) {
                    RecipePhoto(name: recipe.imageName, size: 52)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(recipe.name)
                            .slBody(SL.Weight.semibold)
                            .foregroundStyle(SL.Ink.primary)
                            .fixedSize(horizontal: false, vertical: true)
                        HStack(spacing: 6) {
                            HStack(spacing: 3) {
                                SLGlyph(name: .clock, size: 11, fixed: true)
                                Text("\(recipe.minutes) min")
                            }
                            if let tag = recipe.tags.first(where: { $0 != .quick }) {
                                Text("·")
                                Text(tag.rawValue)
                            }
                        }
                        .font(.sl(SL.TypeSize.micro, SL.Weight.medium))
                        .foregroundStyle(SL.Ink.secondary)
                        .lineLimit(1)
                    }
                    Spacer(minLength: 0)
                    SLGlyph(name: .chevronRight, size: 13).foregroundStyle(SL.Ink.tertiary)
                        .padding(.top, 4)
                }
                HStack(alignment: .firstTextBaseline, spacing: SL.Space.s4) {
                    figure(display.whole(Decimal(m.calories)), "kcal", lead: true)
                    figure(display.whole(Decimal(m.protein)), "P")
                    figure(display.whole(Decimal(m.carbs)), "C")
                    figure(display.whole(Decimal(m.fat)), "F")
                    Spacer(minLength: 0)
                    if fits == true {
                        Text("Fits your day")
                            .font(.sl(SL.TypeSize.micro, SL.Weight.semibold))
                            .foregroundStyle(SL.Signal.action)
                            .padding(.horizontal, SL.Space.s2)
                            .padding(.vertical, 4)
                            .background(Capsule().fill(SL.Signal.actionTint))
                            .fixedSize()
                    }
                }
                MacroSplitBar(recipe: recipe, height: 5)
            }
            .padding(SL.Space.s4)
            .background(RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous).fill(SL.Surface.raised2))
            .contentShape(Rectangle())
        }
        .buttonStyle(SLPressStyle(scale: 0.98))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(recipe.name), \(recipe.minutes) minutes, \(display.kcal(Decimal(m.calories))), \(display.whole(Decimal(m.protein))) grams of protein, \(display.whole(Decimal(m.carbs))) carbs, \(display.whole(Decimal(m.fat))) fat\(fits == true ? ", fits your day" : "")")
        .accessibilityHint("Opens the recipe")
    }

    private func figure(_ value: String, _ label: String, lead: Bool = false) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 2) {
            Text(value)
                .font(.sl(lead ? SL.TypeSize.lead : SL.TypeSize.body, SL.Weight.semibold))
                .foregroundStyle(SL.Ink.primary)
            Text(label)
                .font(.sl(SL.TypeSize.micro, SL.Weight.medium))
                .foregroundStyle(SL.Ink.secondary)
        }
        .monospacedDigit()
    }
}

/// Where the energy comes from: protein, carbs and fat as one bar, protein
/// in lime and the other two in quieter shades of it.
struct MacroSplitBar: View {
    let recipe: Recipe
    var height: CGFloat = 6

    var body: some View {
        let split = recipe.energySplit
        GeometryReader { proxy in
            HStack(spacing: 2) {
                Capsule().fill(SL.Signal.action).frame(width: max(0, proxy.size.width * split.protein - 1))
                Capsule().fill(SL.Signal.action.opacity(0.45)).frame(width: max(0, proxy.size.width * split.carbs - 1))
                Capsule().fill(SL.Signal.action.opacity(0.2)).frame(width: max(0, proxy.size.width * split.fat - 1))
            }
        }
        .frame(height: height)
        .accessibilityHidden(true)
    }
}

/// The main ingredient's photo, graded down to sit on the dark ground.
struct RecipePhoto: View {
    let name: String
    let size: CGFloat

    var body: some View {
        SLFoodPhoto(source: .asset(name), cornerRadius: size / 2)
            .saturation(0.7)
            .overlay(Circle().fill(SL.Surface.ground.opacity(0.32)))
            .frame(width: size, height: size)
            .clipShape(Circle())
            .overlay(Circle().strokeBorder(SL.Surface.hairlineStrong, lineWidth: 1.5))
            .accessibilityHidden(true)
    }
}

/// A recipe, opened: what it gives at the servings chosen and how much of
/// what is left of the day that is; what goes in, each with its own
/// calories — ticked off while you shop or cook — how to make it, and the
/// two things to do with it: log it, or keep it as a meal of your own.
struct RecipeSheet: View {
    let recipe: Recipe
    let display: NumberDisplay
    let caloriesLeft: Double?
    let onLog: (Meal, Double) -> Void
    /// Copies it into My meals, where it can be changed.
    let onSave: (() -> Void)?
    let onClose: () -> Void

    @State private var ticked: Set<Int> = []
    @State private var meal: Meal
    @State private var servings: Double = 1
    @State private var saved = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// `servings` is where the stepper starts: a meal idea opens at the
    /// servings it was offered at.
    init(recipe: Recipe, display: NumberDisplay, meal: Meal? = nil, servings: Double = 1, caloriesLeft: Double? = nil,
         onLog: @escaping (Meal, Double) -> Void, onSave: (() -> Void)? = nil, onClose: @escaping () -> Void) {
        _servings = State(initialValue: servings)
        self.recipe = recipe
        self.display = display
        self.caloriesLeft = caloriesLeft
        self.onLog = onLog
        self.onSave = onSave
        self.onClose = onClose
        let start = meal ?? recipe.meal
        _meal = State(initialValue: start == .preWorkout ? .snack : start)
    }

    var body: some View {
        let m = recipe.macros(servings: servings)
        ScrollView {
            VStack(alignment: .leading, spacing: SL.Space.s6) {
                HStack {
                    Spacer()
                    Button("Done", action: onClose)
                        .font(.sl(SL.TypeSize.body, SL.Weight.medium))
                        .foregroundStyle(SL.Ink.secondary)
                        .slHitTarget()
                }

                // The head: the photo, which meal, the name, the time.
                VStack(alignment: .leading, spacing: SL.Space.s3) {
                    HStack(alignment: .center, spacing: SL.Space.s4) {
                        RecipePhoto(name: recipe.imageName, size: 72)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(recipe.meal == .snack ? "SNACK" : recipe.meal.label.uppercased())
                                .font(.sl(SL.TypeSize.micro, SL.Weight.bold))
                                .tracking(1)
                                .foregroundStyle(SL.Ink.secondary)
                            Text(recipe.name)
                                .font(.sl(SL.TypeSize.title, SL.Weight.bold))
                                .foregroundStyle(SL.Ink.primary)
                                .fixedSize(horizontal: false, vertical: true)
                            Text("\(recipe.minutes) min · \(recipe.ingredients.count) ingredients · \(recipe.steps.count) steps")
                                .slMeta()
                                .foregroundStyle(SL.Ink.secondary)
                        }
                    }
                    Text(recipe.summary)
                        .slBody()
                        .foregroundStyle(SL.Ink.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                    if !recipe.tags.isEmpty {
                        HStack(spacing: SL.Space.s1) {
                            ForEach(recipe.tags, id: \.self) { tag in
                                Text(tag.rawValue)
                                    .font(.sl(SL.TypeSize.micro, SL.Weight.semibold))
                                    .foregroundStyle(SL.Ink.secondary)
                                    .padding(.horizontal, SL.Space.s2)
                                    .padding(.vertical, 4)
                                    .background(Capsule().fill(SL.Surface.raised2))
                                    .fixedSize()
                            }
                        }
                    }
                }

                nutritionCard(m)

                VStack(alignment: .leading, spacing: SL.Space.s2) {
                    SLSectionHead(title: "Ingredients", meta: ticked.isEmpty ? "tap to tick off" : "\(ticked.count) of \(recipe.ingredients.count)")
                    VStack(spacing: 0) {
                        ForEach(Array(recipe.ingredients.enumerated()), id: \.offset) { index, item in
                            ingredientRow(item, index: index)
                                .overlay(alignment: .top) { if index > 0 { SLHairline() } }
                        }
                    }
                    .padding(.horizontal, SL.Space.s4)
                    .background(RoundedRectangle(cornerRadius: SL.Radius.xl, style: .continuous).fill(SL.Surface.raised))
                    .overlay(RoundedRectangle(cornerRadius: SL.Radius.xl, style: .continuous).strokeBorder(SL.Surface.hairline, lineWidth: SL.Metric.border))
                }

                VStack(alignment: .leading, spacing: SL.Space.s3) {
                    SLSectionHead(title: "Method", meta: "\(recipe.steps.count) steps")
                    ForEach(Array(recipe.steps.enumerated()), id: \.offset) { index, step in
                        HStack(alignment: .firstTextBaseline, spacing: SL.Space.s3) {
                            Text("\(index + 1)")
                                .font(.slFixed(13, SL.Weight.bold))
                                .foregroundStyle(SL.Ink.primary)
                                .frame(width: 26, height: 26)
                                .background(Circle().fill(SL.Surface.raised2))
                                .overlay(Circle().strokeBorder(SL.Surface.hairlineStrong, lineWidth: 1))
                                .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 5 }
                            Text(step)
                                .slBody()
                                .foregroundStyle(SL.Ink.primary)
                                .lineSpacing(3)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .padding(.horizontal, SL.Space.s1)
                        .accessibilityElement(children: .combine)
                        .accessibilityLabel("Step \(index + 1). \(step)")
                    }
                }

                if let onSave {
                    Button {
                        onSave()
                        saved = true
                        SLSound.pop.play()
                    } label: {
                        Label(saved ? "Saved to My meals" : "Save to My meals to change it", systemImage: saved ? "checkmark" : "square.and.pencil")
                    }
                    .buttonStyle(SLOutlineButtonStyle())
                    .disabled(saved)
                }

                Text("Values worked out per ingredient from USDA FoodData Central.")
                    .slMeta()
                    .foregroundStyle(SL.Ink.tertiary)
            }
            .padding(.horizontal, SL.Space.gutterSession)
            .padding(.bottom, SL.Space.s6)
        }
        .background(SL.Surface.ground.ignoresSafeArea())
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: SL.Space.s2) {
                Menu {
                    ForEach([Meal.ontbijt, .lunch, .avondeten, .snack]) { item in
                        Button(item == .snack ? "Snacks" : item.label) { meal = item }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Text("Log to \(meal == .snack ? "snacks" : meal.spoken)")
                        SLGlyph(name: .chevronDown, size: 12)
                    }
                    .font(.sl(SL.TypeSize.meta, SL.Weight.medium))
                    .foregroundStyle(SL.Ink.secondary)
                    .frame(minHeight: 32)
                }
                Button { onLog(meal, servings) } label: {
                    HStack(spacing: 10) {
                        SLGlyph(name: .plus, size: 16)
                        Text(servings == 1
                             ? "Log this · \(display.whole(Decimal(m.calories))) kcal"
                             : "Log \(Recipe.servingsLabel(servings)) servings · \(display.whole(Decimal(m.calories))) kcal")
                    }
                }
                .buttonStyle(SLPrimaryButtonStyle())
            }
            .padding(.horizontal, SL.Space.gutterSession)
            .padding(.top, SL.Space.s2)
            .padding(.bottom, SL.Space.s3)
            .background(SL.Surface.ground.ignoresSafeArea(edges: .bottom))
        }
        .slRespondsToTextSize()
    }

    /// Servings, what they give, where it comes from, and what share of
    /// the day's calories left that is.
    private func nutritionCard(_ m: Recipe.Macros) -> some View {
        VStack(alignment: .leading, spacing: SL.Space.s4) {
            HStack {
                Text("Servings")
                    .slBody(SL.Weight.semibold)
                    .foregroundStyle(SL.Ink.primary)
                Spacer()
                HStack(spacing: 0) {
                    stepButton("minus", enabled: servings > 0.5) { servings = max(0.5, servings - 0.5) }
                    Text(Recipe.servingsLabel(servings))
                        .font(.sl(SL.TypeSize.lead, SL.Weight.semibold))
                        .monospacedDigit()
                        .foregroundStyle(SL.Ink.primary)
                        .frame(minWidth: 40)
                        .contentTransition(.numericText(value: servings))
                    stepButton("plus", enabled: servings < 6) { servings = min(6, servings + 0.5) }
                }
                .background(Capsule().fill(SL.Surface.raised2))
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Servings, \(Recipe.servingsLabel(servings))")
                .accessibilityAdjustableAction { direction in
                    switch direction {
                    case .increment: servings = min(6, servings + 0.5)
                    case .decrement: servings = max(0.5, servings - 0.5)
                    @unknown default: break
                    }
                }
            }

            HStack(alignment: .top, spacing: 0) {
                stat(display.whole(Decimal(m.calories)), "kcal")
                stat(display.whole(Decimal(m.protein)), "g protein")
                stat(display.whole(Decimal(m.carbs)), "g carbs")
                stat(display.whole(Decimal(m.fat)), "g fat")
            }

            VStack(alignment: .leading, spacing: SL.Space.s2) {
                MacroSplitBar(recipe: recipe, height: 8)
                let split = recipe.energySplit
                Text("\(Int((split.protein * 100).rounded())) % protein · \(Int((split.carbs * 100).rounded())) % carbs · \(Int((split.fat * 100).rounded())) % fat")
                    .slMeta()
                    .slNumerals()
                    .foregroundStyle(SL.Ink.secondary)
            }

            if let caloriesLeft {
                let share = caloriesLeft > 0 ? m.calories / caloriesLeft : 2
                HStack(spacing: SL.Space.s2) {
                    Image(systemName: share <= 1.1 ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                        .foregroundStyle(share <= 1.1 ? SL.Signal.action : SL.Signal.attention)
                    Text(caloriesLeft <= 0
                         ? "Your calories for the day are used up."
                         : share <= 1.1
                            ? "\(Int((share * 100).rounded())) % of the \(display.whole(Decimal(caloriesLeft))) kcal you have left"
                            : "\(display.whole(Decimal(m.calories - caloriesLeft))) kcal more than you have left")
                        .slMeta(SL.Weight.medium)
                        .slNumerals()
                        .foregroundStyle(SL.Ink.primary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .padding(SL.Space.s4)
        .background(RoundedRectangle(cornerRadius: SL.Radius.xl, style: .continuous).fill(SL.Surface.raised))
        .overlay(RoundedRectangle(cornerRadius: SL.Radius.xl, style: .continuous).strokeBorder(SL.Surface.hairline, lineWidth: SL.Metric.border))
        .animation(reduceMotion ? nil : .snappy, value: servings)
    }

    private func stepButton(_ symbol: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(enabled ? SL.Ink.primary : SL.Ink.tertiary)
                .frame(width: SL.Space.hitMin, height: 40)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .sensoryFeedback(.selection, trigger: servings)
    }

    private func stat(_ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value)
                .font(.sl(SL.TypeSize.title, SL.Weight.semibold))
                .monospacedDigit()
                .foregroundStyle(SL.Ink.primary)
                .contentTransition(.numericText())
            Text(label).slMeta().foregroundStyle(SL.Ink.secondary).lineLimit(1).minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func ingredientRow(_ item: Recipe.Ingredient, index: Int) -> some View {
        let on = ticked.contains(index)
        let kcal = item.macros(servings: servings).calories
        return Button {
            withAnimation(reduceMotion ? nil : .spring(response: 0.25, dampingFraction: 0.7)) {
                if on { ticked.remove(index) } else { ticked.insert(index) }
            }
        } label: {
            HStack(spacing: SL.Space.s3) {
                ZStack {
                    Circle().strokeBorder(on ? Color.clear : SL.Surface.mute, lineWidth: 1.5)
                    if on {
                        Circle().fill(SL.Signal.action)
                        SLGlyph(name: .check, size: 12, fixed: true).foregroundStyle(SL.Signal.onAction)
                    }
                }
                .frame(width: 24, height: 24)
                VStack(alignment: .leading, spacing: 1) {
                    Text(item.name)
                        .slBody()
                        .foregroundStyle(on ? SL.Ink.secondary : SL.Ink.primary)
                        .strikethrough(on, color: SL.Ink.tertiary)
                    Text(item.amount(servings: servings))
                        .slMeta()
                        .monospacedDigit()
                        .foregroundStyle(SL.Ink.secondary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text("\(display.whole(Decimal(kcal))) kcal")
                    .slMeta()
                    .monospacedDigit()
                    .foregroundStyle(SL.Ink.tertiary)
            }
            .frame(minHeight: 54)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.selection, trigger: on)
        .accessibilityLabel("\(item.name), \(item.amount(servings: servings)), \(display.kcal(Decimal(kcal)))")
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}
