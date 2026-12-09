import SwiftUI
import SetlineCore

// MARK: - Height, sex and age

/// Height, sex and age. Kept with the account (`iosBodyProfile`) next to the
/// goal; this phone keeps a copy to read at once.
enum BodyProfilePreference {
    private static let key = "setline.bodyProfile"

    /// AppState's way to send a change to the account.
    /// Set once at launch and called on the main thread, where the screens change it.
    nonisolated(unsafe) static var onChange: ((JSONValue) -> Void)?

    static var profile: BodyProfile? {
        get { UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode(BodyProfile.self, from: $0) } }
        set {
            writeLocal(newValue)
            onChange?(newValue.flatMap { LegacyAdapter.jsonValue($0) } ?? .null)
        }
    }

    static var localValue: JSONValue? { profile.flatMap { LegacyAdapter.jsonValue($0) } }

    /// The account's value, copied here; `nil` (the account has none yet)
    /// leaves this phone's own.
    static func mirror(_ value: JSONValue?) {
        guard let value else { return }
        let profile: BodyProfile? = value == .null ? nil : LegacyAdapter.decodeValue(value)
        guard profile != self.profile else { return }
        writeLocal(profile)
    }

    private static func writeLocal(_ profile: BodyProfile?) {
        UserDefaults.standard.set(profile.flatMap { try? JSONEncoder().encode($0) }, forKey: key)
    }
}

/// Everything the plan reads, worked out once per look.
///
/// One source of truth: the daily target is the one the account holds — set
/// by you, or taken over from the plan by you. The plan's own figures are an
/// estimate, shown as one and never applied without a tap. The verdict
/// trusts the scale first; without a weight trend yet, it measures what was
/// eaten against your target over the complete days of the last 14, and says
/// which days those were.
struct NutritionPlan {
    let goal: WeightGoal?
    let profile: BodyProfile?
    let latestKg: Double?
    let check: GoalCheck?
    let energy: EnergyCheck?
    let direction: EnergyCheck.Direction
    /// The last 14 days before today.
    let history: NutritionHistory
    /// The account's daily targets: the ones every screen uses.
    let targets: NutritionTargets?

    enum Tone { case positive, neutral, attention }

    /// The verdict needs three whole days of food, not three days with a snack.
    static let daysNeeded = 3

    @MainActor
    static func make(app: AppState, goal: WeightGoal?, profile: BodyProfile?) -> NutritionPlan {
        let progress = BodyProgress.make(metrics: app.metrics)
        let latest = progress.latest.map { NSDecimalNumber(decimal: $0.weightKg).doubleValue }
        let check = goal.map {
            GoalCheck.evaluate(goal: $0, weighIns: GoalCheck.weighIns(progress), startedAt: GoalPreference.since)
        }
        let history = app.nutritionHistory()
        let enough = history.complete.count >= daysNeeded
        let targets = app.targets
        let energy: EnergyCheck? = {
            guard let goal, let profile, let latest, profile.isValid() else { return nil }
            return EnergyCheck.make(
                profile: profile,
                weightKg: latest,
                goal: goal,
                workoutsPerWeek: EnergyCheck.workoutsPerWeek(sessionDates: app.sessions.map(\.date)),
                calorieTarget: targets.map(\.calories).flatMap { $0 > 0 ? $0 : nil },
                averageKcal: enough ? history.averageCalories : nil,
                averageProtein: enough ? history.averageProtein : nil
            )
        }()
        // What was eaten is measured against your own target when there is
        // one, so this card and the day's card never disagree.
        let intake: EnergyCheck.Status = {
            guard enough else { return .unknown }
            guard history.calorieTarget != nil, let fit = history.averageFit else { return energy?.intake ?? .unknown }
            switch fit {
            case .over(true): return .high
            case .short(true): return .low
            default: return .good
            }
        }()
        return NutritionPlan(goal: goal, profile: profile, latestKg: latest, check: check, energy: energy,
                             direction: EnergyCheck.direction(trend: check?.verdict, intake: intake),
                             history: history, targets: targets)
    }

    var isSetUp: Bool { goal != nil && profile != nil && latestKg != nil }

    /// What is still missing before the check can run, in order.
    var missing: [String] {
        var out: [String] = []
        if goal == nil { out.append("your goal") }
        if latestKg == nil { out.append("your weight") }
        if profile == nil { out.append("height, sex and age") }
        return out
    }

    private var calorieTarget: Int? { targets.map(\.calories).flatMap { $0 > 0 ? $0 : nil } }
    private var enough: Bool { history.complete.count >= Self.daysNeeded }
    private var trendDecides: Bool {
        guard let check else { return false }
        return check.needsAction || check.verdict == .onTrack
    }

    var headline: String {
        guard isSetUp else { return "Set up your plan" }
        if let check, trendDecides { return check.headline }
        guard enough else { return "Log a few whole days" }
        if calorieTarget != nil, let fit = history.averageFit {
            switch fit {
            case .onGoal: return "On target"
            case .over(true): return "Above your target"
            case .short(true): return "Below your target"
            default: return "Close to your target"
            }
        }
        switch direction {
        case .right: return "You're heading the right way"
        case .off: return energy?.intake == .high ? "Eating above the estimate" : "Eating below the estimate"
        case .unknown: return "Log a few whole days"
        }
    }

    var sentence: String {
        guard isSetUp else {
            return "Add \(PlanCopy.list(missing)) and Setline checks your eating against what science says works for you."
        }
        if let check, check.needsAction {
            return [trendWords(check), fix].compactMap { $0 }.joined(separator: " ")
        }
        if let check, check.verdict == .onTrack {
            return "Your weight moves at the pace your \(check.goal.title.lowercased()) asks for\(check.weeklyKg.map { ": \(PlanCopy.signedKg($0)) a week" } ?? "")."
        }
        guard enough, let average = history.averageCalories else {
            return "Log your food on \(Self.daysNeeded) whole days and your weight a few mornings."
        }
        let avg = PlanCopy.thousands(Int(average.rounded()))
        if let target = calorieTarget {
            let gap = PlanCopy.thousands(Int(abs(average - Double(target)).rounded()))
            switch history.averageFit {
            case .onGoal?: return "You average \(avg) kcal a day, close to your \(PlanCopy.thousands(target)) kcal target."
            case .over?: return "You average \(avg) kcal a day, \(gap) over your \(PlanCopy.thousands(target)) kcal target."
            case .short?: return "You average \(avg) kcal a day, \(gap) under your \(PlanCopy.thousands(target)) kcal target."
            default: break
            }
        }
        guard let energy else { return "You average \(avg) kcal a day." }
        switch energy.intake {
        case .good: return "You eat inside the \(PlanCopy.kcal(energy.calorieRange)) a \(goal!.title.lowercased()) asks for. The scale confirms it in a week or two."
        case .high: return "You eat about \(PlanCopy.thousands(PlanCopy.round50((energy.averageKcal ?? 0) - energy.calorieRange.upperBound))) kcal a day more than a \(goal!.title.lowercased()) asks for."
        case .low: return "You eat about \(PlanCopy.thousands(PlanCopy.round50(energy.calorieRange.lowerBound - (energy.averageKcal ?? 0)))) kcal a day less than a \(goal!.title.lowercased()) asks for."
        case .unknown: return "Log your food for \(Self.daysNeeded) whole days and Setline compares it with the \(PlanCopy.kcal(energy.calorieRange)) your goal asks for."
        }
    }

    /// What the verdict was worked out from, so it can be trusted.
    var basis: String? {
        guard isSetUp else { return nil }
        if let check, trendDecides {
            return "From your weigh-ins over the last \(check.days) days."
        }
        let complete = history.complete.count
        let partial = history.partial.count
        guard complete > 0 else {
            return partial > 0 ? "\(partial) partly logged \(partial == 1 ? "day" : "days") in the last 14 — a day counts once it reaches half your goal." : nil
        }
        var line = "\(enough ? "Average of" : "So far") \(complete) complete \(complete == 1 ? "day" : "days") in the last 14"
        if partial > 0 { line += "; \(partial) partly logged left out" }
        return line + "."
    }

    private func trendWords(_ check: GoalCheck) -> String? {
        guard let weekly = check.weeklyKg else { return nil }
        let pace = "\(PlanCopy.kgPlain(check.targetKg.lowerBound))–\(PlanCopy.kgPlain(check.targetKg.upperBound)) kg"
        return "Your weight moved \(PlanCopy.signedKg(weekly)) a week; a \(check.goal.title.lowercased()) aims for \(pace)."
    }

    private var fix: String? {
        guard let kcal = check?.dailyKcalAdjustment, kcal != 0 else { return nil }
        let change = "About \(kcal > 0 ? "+" : "−")\(abs(kcal)) kcal a day fixes it"
        guard let target = calorieTarget else { return change + "." }
        return change + ": a target of \(PlanCopy.thousands(target + kcal)) kcal."
    }

    /// Where the target stands next to the estimate — said, never applied.
    var estimateLine: String? {
        guard isSetUp, let energy, let goal else { return nil }
        let range = PlanCopy.kcal(energy.calorieRange)
        let name = goal.title.lowercased()
        guard calorieTarget != nil else { return "Estimate for a \(name): \(range) and \(energy.proteinRange.lowerBound)–\(energy.proteinRange.upperBound) g protein." }
        switch energy.target {
        case .good: return "Your target fits the estimate for a \(name): \(range)."
        case .high: return "Your target is above the estimate for a \(name): \(range). Your weigh-ins will tell which is right."
        case .low: return "Your target is below the estimate for a \(name): \(range). Your weigh-ins will tell which is right."
        case .unknown: return nil
        }
    }

    /// Whether today's targets are the plan's estimate, taken over.
    var targetIsEstimate: Bool {
        guard let energy, let targets else { return false }
        let kcal = (energy.calorieRange.lowerBound + energy.calorieRange.upperBound) / 2
        let protein = (energy.proteinRange.lowerBound + energy.proteinRange.upperBound) / 2
        return targets.calories == kcal && targets.protein == protein
    }

    var tone: Tone {
        guard isSetUp else { return .positive }
        if let check, trendDecides { return check.needsAction ? .attention : .positive }
        guard enough else { return .neutral }
        if calorieTarget != nil, let fit = history.averageFit {
            if fit == .onGoal { return .positive }
            return fit.isMeaningful ? .attention : .neutral
        }
        switch direction {
        case .right: return .positive
        case .off: return .attention
        case .unknown: return .neutral
        }
    }

    var ink: Color {
        switch tone {
        case .positive: return SL.Signal.action
        case .neutral: return SL.Ink.secondary
        case .attention: return SL.Signal.attention
        }
    }

    /// The weigh-in check while it cannot judge yet. The card on Nutrition
    /// leads with it then: the week card right above already says how the
    /// eating went, and the scale is what only the plan can speak for.
    var trendPending: GoalCheck? {
        guard isSetUp, let check, !trendDecides else { return nil }
        return check
    }

    /// What eating against your own target came to, for the plan sheet's
    /// "Your average" row: the same judgement as the week card's.
    var averageStatus: EnergyCheck.Status? {
        guard enough, calorieTarget != nil, let fit = history.averageFit else { return nil }
        switch fit {
        case .onGoal: return .good
        case .over(true): return .high
        case .short(true): return .low
        default: return nil
        }
    }

    var symbol: String {
        guard isSetUp else { return "scope" }
        switch tone {
        case .positive: return "checkmark.circle.fill"
        case .attention: return "exclamationmark.triangle.fill"
        case .neutral: return enough ? "equal.circle.fill" : "hourglass"
        }
    }
}

enum PlanCopy {
    /// "About 1,150", not "1,154": the estimate isn't that exact.
    static func round50(_ value: Int) -> Int { max(50, Int((Double(value) / 50).rounded()) * 50) }
    static func thousands(_ value: Int) -> String { value.formatted(.number.grouping(.automatic).locale(Locale(identifier: "en_GB"))) }
    static func kcal(_ range: ClosedRange<Int>) -> String { "\(thousands(range.lowerBound))–\(thousands(range.upperBound)) kcal" }
    static func list(_ parts: [String]) -> String {
        switch parts.count {
        case 0: return ""
        case 1: return parts[0]
        default: return parts.dropLast().joined(separator: ", ") + " and " + parts.last!
        }
    }
    static func kg(_ value: Double) -> String { String(format: "%.1f", value) }
    static func kgPlain(_ value: Double) -> String { String(format: "%.2f", value) }
    /// "+0.12 kg", "−0.30 kg".
    static func signedKg(_ value: Double) -> String {
        String(format: "%@%.2f kg", value > 0 ? "+" : value < 0 ? "−" : "", abs(value))
    }
}

// MARK: - The card on Nutrition

/// The coaching, last on Nutrition: one verdict, what it rests on, and your
/// numbers — your weight, and the targets every screen uses, next to what
/// the plan estimates. One clear way in.
struct NutritionPlanCard: View {
    @Environment(AppState.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize
    let plan: NutritionPlan
    let onOpen: () -> Void

    var body: some View {
        // Until the scale can judge, the card speaks for the scale; the week
        // card above it already says how the eating went.
        let pending = plan.trendPending
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: SL.Space.s3) {
                HStack(spacing: SL.Space.s2) {
                    SLOverline(text: plan.goal.map { "Your plan · \($0.title)" } ?? "Your plan", color: SL.Ink.secondary)
                    Spacer(minLength: SL.Space.s2)
                    SLGlyph(name: .chevronRight, size: 12).foregroundStyle(SL.Ink.tertiary)
                }
                HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
                    // Nothing is reached before the plan is set up, so no lime.
                    Image(systemName: pending == nil ? plan.symbol : "hourglass")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(pending == nil && plan.isSetUp ? plan.ink : SL.Ink.secondary)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(pending?.headline ?? plan.headline).slLead(SL.Weight.semibold).foregroundStyle(SL.Ink.primary)
                        Text(pending?.detail(app.display) ?? plan.sentence)
                            .slMeta().slNumerals()
                            .foregroundStyle(SL.Ink.secondary)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                        if pending == nil, let basis = plan.basis {
                            Text(basis)
                                .font(.sl(SL.TypeSize.micro, SL.Weight.medium))
                                .slNumerals()
                                .foregroundStyle(SL.Ink.tertiary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                if plan.isSetUp {
                    SLHairline()
                    // Three columns while they fit; at the largest sizes a
                    // figure a line, so none is squeezed against a divider.
                    let large = typeSize.isAccessibilitySize
                    let layout = large
                        ? AnyLayout(VStackLayout(alignment: .leading, spacing: SL.Space.s2))
                        : AnyLayout(HStackLayout(spacing: 0))
                    layout {
                        figure(plan.latestKg.map { "\(PlanCopy.kg($0)) kg" } ?? "—", trendLabel)
                        if !large { divider }
                        if let kcal = plan.targets?.calories, kcal > 0 {
                            figure("\(PlanCopy.thousands(kcal))", "kcal target")
                        } else {
                            figure(plan.energy.map { PlanCopy.thousands(($0.calorieRange.lowerBound + $0.calorieRange.upperBound) / 2) } ?? "—", "kcal estimate")
                        }
                        if !large { divider }
                        if let protein = plan.targets?.protein, protein > 0 {
                            figure("\(protein) g", "protein target")
                        } else {
                            figure(plan.energy.map { "\($0.proteinRange.lowerBound) g+" } ?? "—", "protein estimate")
                        }
                    }
                    if let estimate = plan.estimateLine {
                        Text(estimate)
                            .slMeta().slNumerals()
                            .foregroundStyle(SL.Ink.tertiary)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                // Plain either way: Log food is the one lime button on Nutrition.
                Text(plan.isSetUp ? "Open your plan" : "Set up my plan")
                    .font(.sl(SL.TypeSize.body, SL.Weight.semibold))
                    .foregroundStyle(SL.Ink.primary)
                    .frame(maxWidth: .infinity, minHeight: 46)
                    .background(Capsule().fill(SL.Surface.raised2))
                    .padding(.top, SL.Space.s1)
            }
            .padding(SL.Space.s4)
            .background(RoundedRectangle(cornerRadius: SL.Radius.xl, style: .continuous).fill(SL.Surface.raised))
            .overlay(RoundedRectangle(cornerRadius: SL.Radius.xl, style: .continuous)
                .strokeBorder(pending == nil && plan.tone == .attention && plan.isSetUp ? SL.Signal.attention.opacity(0.4) : SL.Surface.hairline, lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(SLPressStyle(scale: 0.98))
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens your plan: weight, goal and what to eat")
    }

    private var trendLabel: String {
        guard let weekly = plan.check?.weeklyKg else { return "weight" }
        return String(format: "%@%.2f kg/wk", weekly > 0 ? "+" : weekly < 0 ? "−" : "", abs(weekly))
    }

    private var divider: some View {
        Rectangle().fill(SL.Surface.hairline).frame(width: 1, height: 30)
    }

    @ViewBuilder
    private func figure(_ value: String, _ label: String) -> some View {
        let number = Text(value).font(.sl(SL.TypeSize.lead, SL.Weight.bold)).slNumerals().foregroundStyle(SL.Ink.primary).lineLimit(1).minimumScaleFactor(0.7)
        let caption = Text(label).font(.sl(SL.TypeSize.micro, SL.Weight.medium)).slNumerals().foregroundStyle(SL.Ink.secondary)
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: 0) {
                number
                caption.fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            VStack(spacing: 2) {
                number
                caption.lineLimit(1).minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity)
        }
    }
}

// MARK: - The plan, in full

struct NutritionPlanSheet: View {
    @Environment(AppState.self) private var app
    let onClose: () -> Void

    @State private var goal = GoalPreference.goal
    @State private var profile = BodyProfilePreference.profile
    @State private var heightText = BodyProfilePreference.profile.map { String(Int($0.heightCm)) } ?? ""
    @State private var ageText = BodyProfilePreference.profile.map { String($0.age()) } ?? ""
    @State private var sex: BodyProfile.Sex? = BodyProfilePreference.profile?.sex
    @State private var choosingGoal = false
    @State private var weighing = false
    @State private var applied = false
    @State private var showsSources = false
    @FocusState private var field: Field?

    enum Field { case height, age }

    private var plan: NutritionPlan { NutritionPlan.make(app: app, goal: goal, profile: profile) }

    var body: some View {
        SLSheet(title: "Your plan", subtitle: "Your weight, your goal, and what to eat for it", onClose: onClose) {
            VStack(alignment: .leading, spacing: SL.Space.s5) {
                verdict
                weightSection
                aboutYou
                if let energy = plan.energy { science(energy) }
                sources
            }
        }
        .sheet(isPresented: $choosingGoal) {
            GoalSheet(latestKg: plan.latestKg, onPick: { picked in
                GoalPreference.goal = picked
                goal = picked
                choosingGoal = false
                Task { await NutritionReminders.update(app: app) }
            }, onClose: { choosingGoal = false })
        }
        .sheet(isPresented: $weighing) {
            WeighInSheet(date: Date(), existing: app.weighIn(), latest: plan.latestKg.map { Decimal($0) },
                         onSave: { weight in
                             weighing = false
                             Task { await app.saveWeighIn(weight) }
                         }, onClose: { weighing = false })
        }
    }

    private var verdict: some View {
        HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
            Image(systemName: plan.symbol)
                .font(.system(size: 17, weight: .bold))
                .foregroundStyle(plan.ink)
            VStack(alignment: .leading, spacing: 4) {
                Text(plan.headline).slLead(SL.Weight.bold).foregroundStyle(SL.Ink.primary)
                Text(plan.sentence).slBody().slNumerals().foregroundStyle(SL.Ink.secondary).fixedSize(horizontal: false, vertical: true)
                if let basis = plan.basis {
                    Text(basis).slMeta().slNumerals().foregroundStyle(SL.Ink.tertiary).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .padding(SL.Space.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous).fill(plan.ink.opacity(0.08)))
        .overlay(RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous).strokeBorder(plan.ink.opacity(0.3), lineWidth: 1))
        .accessibilityElement(children: .combine)
    }

    // MARK: Weight and goal

    private var weightSection: some View {
        VStack(alignment: .leading, spacing: SL.Space.s2) {
            SLOverline(text: "Weight & goal", color: SL.Ink.secondary)
            VStack(spacing: 0) {
                row(icon: "scalemass.fill", title: "Weight",
                    value: plan.latestKg.map { "\(PlanCopy.kg($0)) kg" } ?? "Not logged yet",
                    detail: plan.check?.weeklyKg.map { String(format: "%@%.2f kg a week, last weeks", $0 > 0 ? "+" : $0 < 0 ? "−" : "", abs($0)) },
                    action: app.weighIn() == nil ? "Log today" : "Edit today") { weighing = true }
                SLHairline().padding(.leading, 52)
                row(icon: "scope", title: "Goal", value: goal?.title ?? "No goal yet",
                    detail: plan.check.map { $0.headline }, action: goal == nil ? "Set goal" : "Change") { choosingGoal = true }
            }
            .slListCard()
        }
    }

    private func row(icon: String, title: String, value: String, detail: String?, action: String, perform: @escaping () -> Void) -> some View {
        // Plain: the sheet's one lime button is the estimate's "Use …", and
        // lime elsewhere here means a target was met.
        HStack(spacing: SL.Space.s3) {
            Image(systemName: icon)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(SL.Ink.secondary)
                .frame(width: 36, height: 36)
                .background(Circle().fill(SL.Surface.raised2))
            VStack(alignment: .leading, spacing: 1) {
                Text(title).slMeta().foregroundStyle(SL.Ink.secondary)
                Text(value).slBody(SL.Weight.semibold).slNumerals().foregroundStyle(SL.Ink.primary)
                if let detail { Text(detail).slMeta().slNumerals().foregroundStyle(SL.Ink.secondary) }
            }
            Spacer(minLength: SL.Space.s2)
            Button(action, action: perform)
                .font(.sl(SL.TypeSize.meta, SL.Weight.semibold))
                .foregroundStyle(SL.Ink.primary)
                .padding(.horizontal, SL.Space.s3)
                .frame(minHeight: 36)
                .background(Capsule().fill(SL.Surface.raised2))
                .buttonStyle(.plain)
        }
        .padding(SL.Space.s3)
    }

    // MARK: About you

    private var aboutYou: some View {
        VStack(alignment: .leading, spacing: SL.Space.s2) {
            SLOverline(text: "About you", color: SL.Ink.secondary)
            VStack(alignment: .leading, spacing: SL.Space.s3) {
                HStack(spacing: SL.Space.s2) {
                    ForEach(BodyProfile.Sex.allCases, id: \.self) { value in
                        let on = sex == value
                        Button {
                            sex = value
                            saveProfile()
                        } label: {
                            Text(value.label)
                                .font(.sl(SL.TypeSize.body, on ? SL.Weight.semibold : SL.Weight.medium))
                                .foregroundStyle(on ? SL.Signal.onAction : SL.Ink.primary)
                                .frame(maxWidth: .infinity, minHeight: 42)
                                .background(Capsule().fill(on ? SL.Signal.action : SL.Surface.raised2))
                        }
                        .buttonStyle(SLPressStyle(scale: 0.97))
                        .accessibilityAddTraits(on ? [.isSelected, .isButton] : .isButton)
                    }
                }
                HStack(spacing: SL.Space.s3) {
                    numberField("Height", text: $heightText, unit: "cm", focus: .height)
                    numberField("Age", text: $ageText, unit: "years", focus: .age)
                }
                Text(profile == nil
                     ? "Used only for the estimate below, and kept on this device."
                     : "Kept on this device. Used only for the estimate below.")
                    .slMeta().foregroundStyle(SL.Ink.tertiary)
            }
            .padding(SL.Space.s4)
            .slListCard()
        }
        .onChange(of: field) { _, now in if now == nil { saveProfile() } }
    }

    private func numberField(_ label: String, text: Binding<String>, unit: String, focus: Field) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).slMeta().foregroundStyle(SL.Ink.secondary)
            HStack(spacing: 6) {
                TextField(focus == .height ? "180" : "30", text: text)
                    .keyboardType(.numberPad)
                    .focused($field, equals: focus)
                    .font(.sl(SL.TypeSize.lead, SL.Weight.semibold))
                    .foregroundStyle(SL.Ink.primary)
                    .tint(SL.Signal.action)
                    .onChange(of: text.wrappedValue) { _, _ in saveProfile() }
                Text(unit).slMeta().foregroundStyle(SL.Ink.secondary)
            }
            .padding(.horizontal, SL.Space.s3)
            .frame(minHeight: 46)
            .background(RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous).fill(SL.Surface.raised2))
        }
        .frame(maxWidth: .infinity)
    }

    private func saveProfile() {
        guard let sex, let height = Double(heightText), let age = Int(ageText) else { return }
        let year = Calendar(identifier: .gregorian).component(.year, from: Date()) - age
        let candidate = BodyProfile(heightCm: height, sex: sex, birthYear: year)
        guard candidate.isValid() else { return }
        BodyProfilePreference.profile = candidate
        profile = candidate
    }

    // MARK: The science

    private func science(_ energy: EnergyCheck) -> some View {
        VStack(alignment: .leading, spacing: SL.Space.s2) {
            SLOverline(text: "What science says for you", color: SL.Ink.secondary)
            VStack(spacing: 0) {
                scienceRow("Maintenance", "\(PlanCopy.thousands(energy.maintenance)) kcal",
                           "Resting \(PlanCopy.thousands(energy.bmr)) kcal × \(String(format: "%.2f", energy.activityFactor)) for \(energy.activityLabel.lowercased())", status: nil)
                SLHairline()
                scienceRow("Estimate for a \(goal?.title.lowercased() ?? "goal")", PlanCopy.kcal(energy.calorieRange),
                           "Maintenance \(paceWords)", status: nil)
                SLHairline()
                // Your target is yours: next to the estimate it gets words,
                // not a warning. Your average is judged against your target,
                // as the week card judges it, so the sheet never says "On
                // target" in one place and "Too low" in the next.
                scienceRow(plan.targetIsEstimate ? "Your target · taken from this estimate" : "Your target · set by you",
                           app.targets.map { "\(PlanCopy.thousands($0.calories)) kcal" } ?? "None set",
                           targetWords(energy.target) + ". Every screen uses this one.",
                           status: app.targets == nil ? energy.target : nil)
                SLHairline()
                scienceRow("Your average · last 14 days", energy.averageKcal.map { "\(PlanCopy.thousands($0)) kcal a day" } ?? "Not enough logged",
                           intakeWords(energy),
                           status: app.targets == nil ? energy.intake : plan.averageStatus,
                           judgedByTarget: app.targets != nil)
                SLHairline()
                scienceRow("Protein", energy.averageProtein.map { "\($0) g a day" } ?? "Not enough logged",
                           "Aim for \(energy.proteinRange.lowerBound)–\(energy.proteinRange.upperBound) g", status: energy.protein)
                SLHairline()
                scienceRow("BMI", String(format: "%.1f", energy.bmi), "\(energy.bmiLabel). Muscle reads as weight here.", status: nil)
            }
            .slListCard()

            let kcal = (energy.calorieRange.lowerBound + energy.calorieRange.upperBound) / 2
            let protein = (energy.proteinRange.lowerBound + energy.proteinRange.upperBound) / 2
            if app.targets?.calories != kcal || app.targets?.protein != protein {
                Button(applied ? "Targets set" : "Use \(PlanCopy.thousands(kcal)) kcal and \(protein) g protein as my targets") {
                    Task {
                        await app.record([
                            StateChange(.setTarget(field: "calories", value: Decimal(kcal)), createdAt: Date()),
                            StateChange(.setTarget(field: "protein", value: Decimal(protein)), createdAt: Date()),
                        ])
                        applied = true
                    }
                }
                .buttonStyle(SLPrimaryButtonStyle())
                .disabled(applied)
                .padding(.top, SL.Space.s2)
            }
            Text("Estimates are within about 10 % for most people. Your weigh-ins are the final judge: Setline checks them against your goal.")
                .slMeta().foregroundStyle(SL.Ink.tertiary).fixedSize(horizontal: false, vertical: true)
        }
    }

    private var paceWords: String {
        switch goal {
        case .cut: return "minus 0.5–1 % of your weight a week"
        case .leanBulk, .bulk: return "plus a slow weekly gain"
        default: return "held steady"
        }
    }

    private func targetWords(_ status: EnergyCheck.Status) -> String {
        switch status {
        case .good: return "Inside the estimate"
        case .high: return "Above the estimate for your goal; your weigh-ins will tell which is right"
        case .low: return "Below the estimate for your goal; your weigh-ins will tell which is right"
        case .unknown: return "Set one below, or in Targets"
        }
    }

    private func intakeWords(_ energy: EnergyCheck) -> String {
        let complete = plan.history.complete.count
        let partial = plan.history.partial.count
        let days = "\(complete) complete \(complete == 1 ? "day" : "days")" + (partial > 0 ? ", \(partial) partly logged left out" : "")
        if let target = app.targets?.calories, target > 0, energy.averageKcal != nil {
            let words: String
            switch plan.history.averageFit {
            case .onGoal?: words = "Within 100 kcal of your target"
            case .over?: words = "Over your \(PlanCopy.thousands(target)) kcal target"
            case .short?: words = "Under your \(PlanCopy.thousands(target)) kcal target"
            default: words = "Against your \(PlanCopy.thousands(target)) kcal target"
            }
            return "\(words) · \(days)"
        }
        switch energy.intake {
        case .good: return "Inside the estimate · \(days)"
        case .high: return "Above the estimate · \(days)"
        case .low: return "Below the estimate · \(days)"
        case .unknown: return "Log \(NutritionPlan.daysNeeded) whole days of food to compare · \(days) so far"
        }
    }

    private func scienceRow(_ title: String, _ value: String, _ detail: String, status: EnergyCheck.Status?, judgedByTarget: Bool = false) -> some View {
        HStack(alignment: .top, spacing: SL.Space.s3) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).slMeta().foregroundStyle(SL.Ink.secondary)
                Text(value).slBody(SL.Weight.semibold).slNumerals().foregroundStyle(SL.Ink.primary)
                Text(detail).slMeta().slNumerals().foregroundStyle(SL.Ink.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: SL.Space.s2)
            if let status { badge(status, judgedByTarget: judgedByTarget) }
        }
        .padding(SL.Space.s3)
        .accessibilityElement(children: .combine)
    }

    private func badge(_ status: EnergyCheck.Status, judgedByTarget: Bool = false) -> some View {
        let (text, ink, symbol): (String, Color, String) = {
            switch status {
            case .good: return ("On target", SL.Signal.action, "checkmark")
            case .high: return (judgedByTarget ? "Over target" : "Too high", SL.Signal.attention, "arrow.up")
            case .low: return (judgedByTarget ? "Under target" : "Too low", SL.Signal.attention, "arrow.down")
            case .unknown: return ("No data", SL.Ink.secondary, "minus")
            }
        }()
        return HStack(spacing: 4) {
            Image(systemName: symbol).font(.system(size: 10, weight: .bold))
            Text(text).font(.sl(SL.TypeSize.micro, SL.Weight.bold))
        }
        .foregroundStyle(ink)
        .padding(.horizontal, 8)
        .frame(minHeight: 24)
        .background(Capsule().fill(ink.opacity(0.14)))
    }

    // MARK: Sources

    private var sources: some View {
        VStack(alignment: .leading, spacing: SL.Space.s2) {
            Button {
                withAnimation(.easeOut(duration: 0.2)) { showsSources.toggle() }
            } label: {
                HStack {
                    SLOverline(text: "Sources · \(EnergyCheck.sources.count)", color: SL.Ink.secondary)
                    Spacer()
                    Image(systemName: showsSources ? "chevron.up" : "chevron.down")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(SL.Ink.tertiary)
                }
                .frame(minHeight: SL.Space.hitMin)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if showsSources {
                VStack(alignment: .leading, spacing: SL.Space.s3) {
                    ForEach(EnergyCheck.sources) { source in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(source.claim).slMeta().foregroundStyle(SL.Ink.primary).fixedSize(horizontal: false, vertical: true)
                            Text(source.citation).font(.sl(SL.TypeSize.micro, SL.Weight.medium)).foregroundStyle(SL.Ink.tertiary)
                        }
                    }
                }
                .padding(SL.Space.s4)
                .slListCard()
            }
        }
    }
}
