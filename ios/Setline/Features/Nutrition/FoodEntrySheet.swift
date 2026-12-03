import SwiftUI
import SetlineCore

/// One logged item, every part of it changeable: what it is called, how much
/// of it, what that is worth, which meal and which day — and a second
/// opinion from Tally on the numbers, the check people otherwise paste into
/// a chatbot.
///
/// The amount leads: stepping it or typing it rescales the numbers under it.
/// Typing a number instead writes it over, and the amount then scales from
/// there. Only this entry is written, and only when Save is tapped; its id
/// and the hour it was logged at are kept unless it moves to another day.
struct FoodEntrySheet: View {
    @Environment(AppState.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize

    let entry: NutritionEntry
    let onSave: (NutritionEntry) -> Void
    let onDelete: (NutritionEntry) -> Void
    /// Logs the same item again, today. Offered on an item from another day.
    var onRelog: ((NutritionEntry) -> Void)? = nil

    @State private var name: String
    @State private var amount: Double
    @State private var amountText: String
    /// The item at `base.amount`, the numbers the amount scales from.
    @State private var base: NutritionEntry
    @State private var calories: String
    @State private var protein: String
    @State private var carbs: String
    @State private var fat: String
    @State private var meal: Meal
    @State private var dayKey: String
    @State private var dayDate: Date?
    /// Whether anything has been changed yet. The segment opens on the heading
    /// the day reads this entry under, which for a pre-workout item is not the
    /// name it was stored with — so "changed" has to mean touched.
    @State private var touched = false
    @State private var check: Check = .idle
    @FocusState private var focused: Field?

    /// What is selected in each number field: all of it, the moment it is
    /// tapped, so a number typed in writes over the old one.
    @State private var picks: [Field: TextSelection] = [:]

    private func pick(_ field: Field) -> Binding<TextSelection?> {
        Binding(get: { picks[field] }, set: { picks[field] = $0 })
    }

    private enum Field: Hashable { case name, amount, calories, protein, carbs, fat }

    enum Check: Equatable {
        case idle
        case asking
        case verdict(FoodCheck.Verdict)
        case applied
        case failed(String)
    }

    init(
        entry: NutritionEntry,
        onSave: @escaping (NutritionEntry) -> Void,
        onDelete: @escaping (NutritionEntry) -> Void,
        onRelog: ((NutritionEntry) -> Void)? = nil
    ) {
        self.entry = entry
        self.onSave = onSave
        self.onDelete = onDelete
        self.onRelog = onRelog
        _name = State(initialValue: entry.name)
        _amount = State(initialValue: entry.amount ?? 0)
        _amountText = State(initialValue: entry.amount.map { Self.plain($0) } ?? "")
        _base = State(initialValue: entry)
        _calories = State(initialValue: Self.plain(entry.calories))
        _protein = State(initialValue: Self.plain(entry.protein))
        _carbs = State(initialValue: Self.plain(entry.carbs))
        _fat = State(initialValue: Self.plain(entry.fat))
        _meal = State(initialValue: Self.heading(of: entry))
        _dayKey = State(initialValue: entry.date)
    }

    /// Where the day reads this entry: its own meal, or Snacks for pre-workout
    /// and for a name this app does not know — the same reading `NutritionDay`
    /// groups by, so the sheet and the day never disagree.
    private static func heading(of entry: NutritionEntry) -> Meal {
        guard let stored = Meal(rawValue: entry.meal) else { return .snack }
        return MealSection.headings.contains { $0.0 == stored } ? stored : .snack
    }

    /// "120", "12.5" — a number as it is typed back.
    private static func plain(_ value: Double) -> String {
        value == value.rounded() ? String(Int(value)) : String(format: "%.1f", value)
    }

    private func value(_ text: String) -> Double { NumberInput.value(text) }

    /// Calories as typed, or from the macros when the field is left empty.
    private var energy: Double {
        let typed = value(calories)
        return typed > 0 || calories.trimmingCharacters(in: .whitespaces) == "0"
            ? typed
            : NutritionEntry.calories(protein: value(protein), carbs: value(carbs), fat: value(fat))
    }

    /// What is on screen, as it would be saved.
    private var edited: NutritionEntry {
        let trimmed = name.trimmingCharacters(in: .whitespaces)
        var result = entry.with(
            name: trimmed.isEmpty ? entry.name : trimmed,
            calories: energy, protein: value(protein), carbs: value(carbs), fat: value(fat),
            amount: entry.amount == nil || amount <= 0 ? nil : amount
        )
        result = result.filed(under: meal)
        if let dayDate, dayKey != entry.date { result = result.moved(to: dayDate) }
        return result
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            grip

            // The item scrolls and the actions stay put: at accessibility
            // sizes this sheet is taller than the screen.
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    head

                    if entry.amount != nil {
                        quantity.padding(.top, SL.Space.s5)
                    }
                    numbers.padding(.top, entry.amount != nil ? SL.Space.s4 : SL.Space.s5)
                    tallyCheck.padding(.top, SL.Space.s4)

                    eyebrow("MEAL")
                        .padding(.top, SL.Space.s6)
                        .padding(.bottom, SL.Space.s2)
                    MealSegment(selection: $meal)
                        .onChange(of: meal) { _, _ in touched = true }

                    dayRow.padding(.top, SL.Space.s4)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.bottom, SL.Space.s4)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)

            if let onRelog, entry.date != Schedule.dateKey(Date()) {
                Button { onRelog(edited) } label: {
                    Label("Log again today", systemImage: "arrow.uturn.forward")
                }
                .buttonStyle(SLOutlineButtonStyle())
                .padding(.bottom, SL.Space.s2)
            }

            Button { onSave(edited) } label: { Text("Save") }
                .buttonStyle(SLPrimaryButtonStyle())
                .disabled(!touched || edited == entry || energy <= 0)

            Button { onDelete(entry) } label: {
                Text("Delete")
                    .slBody(SL.Weight.medium)
                    .foregroundStyle(SL.Ink.secondary)
                    .frame(maxWidth: .infinity)
                    .frame(minHeight: SL.Space.hitMin)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, SL.Space.gutterSession)
        .padding(.top, 10)
        .padding(.bottom, 34)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(SL.Surface.raised)
        .presentationDetents(typeSize.isAccessibilitySize ? [.large] : [.fraction(0.94)])
        .presentationDragIndicator(.hidden)
        .presentationBackground(SL.Surface.raised)
        .slRespondsToTextSize()
    }

    /// Kept as a favorite: one tap to log it again from Add food or the
    /// quick adds.
    private var favoriteButton: some View {
        let isFavorite = app.isFavorite(entry)
        return Button {
            app.toggleFavorite(entry)
            if !isFavorite { SLSound.pop.play() }
        } label: {
            Image(systemName: isFavorite ? "star.fill" : "star")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(isFavorite ? SL.Signal.action : SL.Ink.secondary)
                .frame(width: SL.Space.hitMin, height: SL.Space.hitMin)
                .background(Circle().fill(SL.Surface.raised2))
                .contentTransition(.symbolEffect(.replace))
        }
        .buttonStyle(SLPressStyle(scale: 0.9, bounces: true))
        .sensoryFeedback(.selection, trigger: isFavorite)
        .accessibilityLabel(isFavorite ? "Remove from favorites" : "Add to favorites")
    }

    // MARK: - Chrome

    private var grip: some View {
        Capsule()
            .fill(SL.Surface.hairlineStrong)
            .frame(width: 36, height: 5)
            .frame(maxWidth: .infinity)
            .padding(.bottom, 18)
            .accessibilityHidden(true)
    }

    /// The name, typed over in place, and where it sits in the day.
    private var head: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: SL.Space.s3) {
                TextField("", text: $name, prompt: Text("Name").foregroundColor(SL.Ink.tertiary))
                    .font(.sl(26, SL.Weight.semibold))
                    .foregroundStyle(SL.Ink.primary)
                    .tint(SL.Signal.action)
                    .textInputAutocapitalization(.sentences)
                    .focused($focused, equals: .name)
                    .submitLabel(.done)
                    .onChange(of: name) { _, _ in touched = true }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityLabel("Name")
                favoriteButton
            }
            HStack(spacing: 6) {
                Text(standing)
                    .slBody()
                    .slNumerals()
                    .foregroundStyle(SL.Ink.secondary)
                if focused != .name {
                    Image(systemName: "pencil")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(SL.Ink.tertiary)
                        .accessibilityHidden(true)
                }
            }
            .padding(.top, SL.Space.s1)
        }
    }

    private var standing: String {
        let heading = MealSection.title(of: Meal(rawValue: entry.meal) ?? .snack)
        guard let loggedAt = entry.loggedAt else { return heading }
        return "\(heading) · logged \(app.display.clock(loggedAt))"
    }

    // MARK: - How much of it

    /// The stepper, with the amount typed straight in the middle of it. The
    /// label says what one tap is worth, so the number never jumps by a
    /// surprise.
    private var quantity: some View {
        VStack(alignment: .leading, spacing: 0) {
            eyebrow("AMOUNT · PER \(stepLabel)")

            HStack(spacing: 0) {
                step("minus", by: -entry.step, label: "Less")
                Spacer(minLength: 0)
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    TextField("", text: $amountText, selection: pick(.amount))
                        .keyboardType(.decimalPad)
                        .font(.sl(28, SL.Weight.semibold))
                        .monospacedDigit()
                        .multilineTextAlignment(.trailing)
                        .fixedSize()
                        .foregroundStyle(SL.Ink.primary)
                        .tint(SL.Signal.action)
                        .focused($focused, equals: .amount)
                        .slSelectsAll(amountText, when: focused == .amount, selection: pick(.amount))
                        .onChange(of: amountText) { _, new in
                            let filtered = NumberInput.numericOnly(new)
                            if filtered != new { amountText = filtered; return }
                            guard focused == .amount else { return }
                            let typed = value(filtered)
                            if typed > 0 { setAmount(typed, typed: true) }
                        }
                        .accessibilityLabel("Amount")
                    Text(entry.unit ?? "")
                        .font(.sl(SL.TypeSize.lead, SL.Weight.medium))
                        .foregroundStyle(SL.Ink.secondary)
                }
                .contentShape(Rectangle())
                .onTapGesture { focused = .amount }
                Spacer(minLength: 0)
                step("plus", by: entry.step, label: "More")
            }
            .padding(.horizontal, 6)
            .frame(minHeight: 56)
            .frame(maxWidth: .infinity)
            .background(
                RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous)
                    .fill(SL.Surface.raised2)
            )
            .overlay(
                RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous)
                    .strokeBorder(focused == .amount ? SL.Signal.action : .clear, lineWidth: SL.Metric.border)
            )
            .padding(.top, SL.Space.s2)
        }
    }

    private var stepLabel: String {
        "\(app.display.number(Decimal(entry.step))) \(entry.unit ?? "")"
            .trimmingCharacters(in: .whitespaces)
            .uppercased()
    }

    private func step(_ symbol: String, by delta: Double, label: String) -> some View {
        Button { change(by: delta) } label: {
            Image(systemName: symbol)
                .font(.sl(SL.TypeSize.title, SL.Weight.medium))
                .foregroundStyle(canChange(by: delta) ? SL.Ink.primary : SL.Ink.tertiary)
                .frame(minWidth: SL.Space.hitMin, minHeight: SL.Space.hitMin)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!canChange(by: delta))
        .accessibilityLabel(label)
    }

    /// The step never takes the amount to nothing: an item that is not eaten is
    /// deleted, which is its own action below.
    private func canChange(by delta: Double) -> Bool { amount + delta >= entry.step }

    private func change(by delta: Double) {
        guard canChange(by: delta) else { return }
        focused = nil
        setAmount(((amount + delta) * 10).rounded() / 10, typed: false)
    }

    /// A new amount: the numbers follow it from the base.
    private func setAmount(_ new: Double, typed: Bool) {
        amount = new
        if !typed { amountText = Self.plain(new) }
        let scaled = base.scaled(to: new)
        calories = Self.plain(scaled.calories)
        protein = Self.plain(scaled.protein)
        carbs = Self.plain(scaled.carbs)
        fat = Self.plain(scaled.fat)
        touched = true
    }

    /// A number typed over: from now on the amount scales from what is on
    /// screen.
    private func rebase() {
        base = entry.with(calories: energy, protein: value(protein), carbs: value(carbs), fat: value(fat),
                          amount: entry.amount == nil || amount <= 0 ? nil : amount)
        touched = true
    }

    // MARK: - What that comes to

    /// The four numbers, each a field: the amount fills them in, and any of
    /// them can be written over.
    private var numbers: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: SL.Space.s2))
            : AnyLayout(HStackLayout(alignment: .top, spacing: SL.Space.s2))
        return VStack(alignment: .leading, spacing: SL.Space.s2) {
            eyebrow(entry.amount != nil ? "FOR THIS AMOUNT" : "VALUES")
            layout {
                numberField("kcal", text: $calories, field: .calories)
                numberField("Protein g", text: $protein, field: .protein)
                numberField("Carbs g", text: $carbs, field: .carbs)
                numberField("Fat g", text: $fat, field: .fat)
            }
        }
    }

    private func numberField(_ title: String, text: Binding<String>, field: Field) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.sl(SL.TypeSize.micro, SL.Weight.regular))
                .foregroundStyle(SL.Ink.tertiary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            TextField("", text: text, selection: pick(field), prompt: Text(field == .calories ? Self.plain(energy) : "0").foregroundColor(SL.Ink.tertiary))
                .keyboardType(.decimalPad)
                .font(.sl(SL.TypeSize.lead, SL.Weight.semibold))
                .monospacedDigit()
                .foregroundStyle(SL.Ink.primary)
                .tint(SL.Signal.action)
                .focused($focused, equals: field)
                .slSelectsAll(text.wrappedValue, when: focused == field, selection: pick(field))
                .onChange(of: text.wrappedValue) { _, new in
                    let filtered = NumberInput.numericOnly(new)
                    if filtered != new { text.wrappedValue = filtered; return }
                    if focused == field { rebase() }
                }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous).fill(SL.Surface.raised2))
        .overlay(
            RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous)
                .strokeBorder(focused == field ? SL.Signal.action : .clear, lineWidth: SL.Metric.border)
        )
        .contentShape(Rectangle())
        .onTapGesture { focused = field }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(title)
    }

    // MARK: - A second opinion

    /// Tally reads the item as written and says what it would log for it.
    @ViewBuilder
    private var tallyCheck: some View {
        VStack(alignment: .leading, spacing: SL.Space.s3) {
            switch check {
            case .idle, .applied:
                Button {
                    focused = nil
                    Task { await askTally() }
                } label: {
                    HStack(spacing: SL.Space.s3) {
                        Image(systemName: "sparkles")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(SL.Signal.onAction)
                            .frame(width: 32, height: 32)
                            .background(Circle().fill(SL.Signal.action))
                        VStack(alignment: .leading, spacing: 1) {
                            Text(check == .applied ? "Tally's numbers are in" : "Check with Tally")
                                .slBody(SL.Weight.semibold)
                                .foregroundStyle(SL.Ink.primary)
                            Text(check == .applied ? "Save to keep them, or check again." : "AI double-checks these numbers")
                                .slMeta()
                                .foregroundStyle(SL.Ink.secondary)
                        }
                        Spacer(minLength: 0)
                        SLGlyph(name: .chevronRight, size: 13).foregroundStyle(SL.Ink.tertiary)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            case .asking:
                HStack(spacing: SL.Space.s3) {
                    ProgressView().tint(SL.Signal.action)
                    Text("Tally is checking…").slBody().foregroundStyle(SL.Ink.secondary)
                }
                .frame(minHeight: 32)
            case .failed(let message):
                HStack(alignment: .top, spacing: SL.Space.s3) {
                    Image(systemName: "exclamationmark.circle.fill").foregroundStyle(SL.Signal.attention)
                    VStack(alignment: .leading, spacing: SL.Space.s1) {
                        Text(message).slMeta().foregroundStyle(SL.Ink.primary).fixedSize(horizontal: false, vertical: true)
                        Button("Try again") { Task { await askTally() } }
                            .font(.sl(SL.TypeSize.meta, SL.Weight.semibold))
                            .foregroundStyle(SL.Signal.action)
                    }
                }
            case .verdict(let verdict):
                verdictView(verdict)
            }
        }
        .padding(SL.Space.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous).fill(SL.Surface.raised2))
        .overlay(RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous).strokeBorder(SL.Signal.action.opacity(0.3), lineWidth: SL.Metric.border))
        .animation(.snappy, value: check)
    }

    private func verdictView(_ verdict: FoodCheck.Verdict) -> some View {
        let shown = edited
        let headline: String = {
            switch verdict.kind {
            case .close: return "Looks right"
            case .higher: return "Tally thinks it's more: \(app.display.whole(Decimal(verdict.calories))) kcal"
            case .lower: return "Tally thinks it's less: \(app.display.whole(Decimal(verdict.calories))) kcal"
            }
        }()
        return VStack(alignment: .leading, spacing: SL.Space.s3) {
            HStack(alignment: .top, spacing: SL.Space.s3) {
                Image(systemName: verdict.kind == .close ? "checkmark.circle.fill" : "sparkles")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(verdict.kind == .close ? SL.Signal.action : SL.Signal.attention)
                VStack(alignment: .leading, spacing: 2) {
                    Text(headline)
                        .slBody(SL.Weight.semibold)
                        .slNumerals()
                        .foregroundStyle(SL.Ink.primary)
                        .fixedSize(horizontal: false, vertical: true)
                    if !verdict.say.isEmpty {
                        Text(verdict.say).slMeta().foregroundStyle(SL.Ink.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            HStack(spacing: 0) {
                compare("kcal", mine: shown.calories, tally: verdict.calories)
                compare("Protein", mine: shown.protein, tally: verdict.protein)
                compare("Carbs", mine: shown.carbs, tally: verdict.carbs)
                compare("Fat", mine: shown.fat, tally: verdict.fat)
            }
            if verdict.kind != .close {
                HStack(spacing: SL.Space.s2) {
                    Button {
                        let applied = FoodCheck.applied(verdict, to: edited)
                        calories = Self.plain(applied.calories)
                        protein = Self.plain(applied.protein)
                        carbs = Self.plain(applied.carbs)
                        fat = Self.plain(applied.fat)
                        rebase()
                        check = .applied
                    } label: {
                        Text("Use Tally's numbers")
                            .font(.sl(SL.TypeSize.body, SL.Weight.semibold))
                            .foregroundStyle(SL.Signal.onAction)
                            .padding(.horizontal, SL.Space.s4)
                            .frame(minHeight: 38)
                            .background(Capsule().fill(SL.Signal.action))
                    }
                    .buttonStyle(SLPressStyle(scale: 0.95))
                    Button("Keep mine") { check = .idle }
                        .font(.sl(SL.TypeSize.body, SL.Weight.medium))
                        .foregroundStyle(SL.Ink.secondary)
                        .frame(minHeight: 38)
                }
            }
            Text("An AI estimate — a label or a scale beats it.")
                .font(.sl(SL.TypeSize.micro, SL.Weight.regular))
                .foregroundStyle(SL.Ink.tertiary)
        }
    }

    private func compare(_ title: String, mine: Double, tally: Double) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(title).font(.sl(SL.TypeSize.micro, SL.Weight.regular)).foregroundStyle(SL.Ink.tertiary)
            Text(app.display.whole(Decimal(tally)))
                .slBody(SL.Weight.semibold)
                .foregroundStyle(SL.Ink.primary)
            Text("yours \(app.display.whole(Decimal(mine)))")
                .font(.sl(SL.TypeSize.micro, SL.Weight.regular))
                .foregroundStyle(SL.Ink.secondary)
        }
        .monospacedDigit()
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func askTally() async {
        check = .asking
        let asked = edited
        switch await app.scanMeal(FoodCheck.request(for: asked)) {
        case .answer(let answer):
            if let verdict = FoodCheck.verdict(for: asked, answer: answer) {
                check = .verdict(verdict)
            } else {
                check = .failed("Tally couldn't put numbers on this one. Try a more specific name.")
            }
        case .unavailable(let message):
            check = .failed(message)
        }
    }

    // MARK: - Which day

    /// The last two weeks, today first. An item moved to another day goes
    /// there with its meal's usual time.
    private var dayOptions: [(key: String, date: Date, label: String)] {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: Date())
        return (0..<14).compactMap { back in
            guard let date = calendar.date(byAdding: .day, value: -back, to: today) else { return nil }
            let label = back == 0 ? "Today" : back == 1 ? "Yesterday"
                : date.formatted(.dateTime.weekday(.wide).day().month(.abbreviated))
            return (Schedule.dateKey(date), date, label)
        }
    }

    private var dayRow: some View {
        let options = dayOptions
        let current = options.first { $0.key == dayKey }?.label ?? dayKey
        return HStack {
            eyebrow("DAY")
            Spacer()
            Menu {
                ForEach(options, id: \.key) { option in
                    Button {
                        dayKey = option.key
                        dayDate = option.date
                        touched = true
                    } label: {
                        if option.key == dayKey { Label(option.label, systemImage: "checkmark") } else { Text(option.label) }
                    }
                }
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "calendar")
                        .font(.system(size: 13, weight: .semibold))
                    Text(current)
                    SLGlyph(name: .chevronDown, size: 11)
                }
                .font(.sl(SL.TypeSize.body, SL.Weight.semibold))
                .foregroundStyle(SL.Ink.primary)
                .padding(.horizontal, SL.Space.s3)
                .frame(minHeight: 40)
                .background(Capsule().fill(SL.Surface.raised2))
            }
            .accessibilityLabel("Day, \(current)")
        }
    }

    private func eyebrow(_ text: String) -> some View {
        Text(text)
            .font(.sl(SL.TypeSize.micro, SL.Weight.medium))
            .tracking(SL.TypeSize.micro * 0.06)
            .foregroundStyle(SL.Ink.tertiary)
    }
}
