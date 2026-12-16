import SwiftUI
import UIKit
import SetlineCore

/// Nutrition, a day at a time.
///
/// A strip of days on top picks the day the whole screen is about — today,
/// or any day of the last five weeks, which can be added to and corrected
/// like today. Under it the day against its goal ("1,240 / 3,100 kcal", what
/// is left, protein), then its four meals, each folded to one line of what
/// was eaten with its own ⊕ at any hour. A meal opens with a tap; tapping an
/// item then opens it to change anything, and a swipe deletes it.
///
/// Amber appears once, and only when the account's own log earns it: two or
/// more whole days in a row under the protein target.
struct NutritionHomeView: View {
    @Environment(AppState.self) private var app
    /// The avatar's way to Account, as on Training.
    var onAccount: () -> Void = {}
    /// The protein goal's moment has played for this date.
    @AppStorage("setline.nutrition.proteinCelebrated") private var proteinCelebrated = ""
    @State private var proteinPops = 0
    /// Counts every log, for the tap the phone gives back.
    @State private var logPulse = 0
    /// Which seven days the week card shows: 0 is the last seven, today on
    /// the right; 1 the seven before them, and so on.
    @State private var weekPage = 0
    /// The quick add just tapped, shown as added for a moment.
    @State private var addedIdea: String?
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase

    /// The clock this screen is reading. Held rather than asked for on every
    /// line, so the date, the meal the sheet opens on and what a tap logs are
    /// one moment; read again whenever the screen is come back to, so a phone
    /// left open over lunch does not still say ontbijt.
    @State private var now = Date()

    /// One sheet at a time, and one modifier for it: two `.sheet`s on the same
    /// view make iOS treat the first as a card with another on top of it, and
    /// draw it scaled back.
    @State private var sheet: Sheet?
    @State private var toast: Toast?

    enum Sheet: Identifiable {
        case add(Meal)
        case edit(NutritionEntry)
        case targets
        case plan
        case history
        /// A month's summary for a dietitian, by its first day.
        case monthReport(Date)
        /// A meal idea, at the servings and for the meal it was offered for.
        case recipe(Recipe, servings: Double, meal: Meal)

        var id: String {
            switch self {
            case .add(let meal): return "add-\(meal.rawValue)"
            case .recipe(let recipe, _, _): return "recipe-\(recipe.id)"
            case .edit(let entry): return "edit-\(entry.id)"
            case .targets: return "targets"
            case .plan: return "plan"
            case .history: return "history"
            case .monthReport(let month): return "month-\(month.timeIntervalSince1970)"
            }
        }
    }
    /// The row whose delete is showing, by entry id. One at a time.
    @State private var swiped: String?
    /// The meals opened to their items. Every meal starts folded to one
    /// line of what was eaten, so the screen doesn't grow with each add.
    @State private var openMeals: Set<Meal> = []
    /// The day the screen shows, by date key; nil is today.
    @State private var diaryDay: String?
    @AppStorage(NutritionReminders.mealsKey) private var mealReminders = false
    /// The offer to switch reminders on, once answered, isn't made again.
    @AppStorage("setline.reminders.offered") private var remindersOffered = false
    @State private var remindersDenied = false

    struct Toast: Identifiable {
        let id = UUID()
        let message: String
        let undo: (() -> Void)?
    }

    private var day: NutritionDay { app.nutrition(on: now) }

    /// How far back the strip reaches: five weeks.
    private static let daysBack = 35

    private var isToday: Bool { diaryDay == nil }

    /// The picked earlier day, when one is picked.
    private var shownPast: NutritionHistory.Day? {
        guard let diaryDay else { return nil }
        if let day = history.days.first(where: { $0.id == diaryDay }) { return day }
        // A day further back than the strip, opened from History.
        guard let date = Schedule.date(fromKey: diaryDay),
              let next = Calendar.current.date(byAdding: .day, value: 1, to: date) else { return nil }
        return app.nutritionHistory(days: 1, before: next).days.first
    }

    /// A day opened from History: on screen like one picked in the strip,
    /// with the strip turned to its week while it reaches that far.
    private func open(dayKey key: String) {
        let calendar = Calendar.current
        guard let date = Schedule.date(fromKey: key) else { return }
        let back = calendar.dateComponents([.day], from: calendar.startOfDay(for: date), to: calendar.startOfDay(for: now)).day ?? 0
        withAnimation(.easeOut(duration: SL.Motion.duration(SL.Motion.base, reduceMotion: reduceMotion))) {
            diaryDay = back <= 0 ? nil : key
            if back / 7 < Self.weekPages { weekPage = max(0, back / 7) }
        }
    }

    /// The day on screen: today, or the one picked in the strip.
    private var shown: NutritionDay { shownPast?.summary ?? day }

    /// The day as a date: now for today, the start of a picked day.
    private var selectedDate: Date { shownPast?.date ?? now }

    /// Where something added now lands: this moment today, or the picked day.
    private var addDate: Date { isToday ? Date() : selectedDate }

    /// What the hour suggests. The sheet opens there, one tap from any other
    /// meal.
    private var likely: Meal { Meal.likely(at: now) }

    /// The day's items in the order they are eaten: ontbijt, lunch, avondeten,
    /// snacks, each in the order it was logged.
    private var eaten: [(entry: NutritionEntry, section: MealSection)] {
        day.sections.flatMap { section in section.entries.map { ($0, section) } }
    }

    /// The in-app side of the meal reminders: a meal whose reminder time has
    /// passed with nothing logged says so here, above the meals, with the
    /// way to log it.
    @ViewBuilder
    private var mealNudge: some View {
        if isToday, let missing = MealWindow.missing(entries: app.nutritionEntries, now: now) {
            HStack(spacing: SL.Space.s3) {
                Image(systemName: "bell.badge.fill")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(SL.Ink.secondary)
                    .frame(width: 22)
                VStack(alignment: .leading, spacing: 1) {
                    Text("\(missing.label) isn't logged yet")
                        .slBody(SL.Weight.semibold)
                        .foregroundStyle(SL.Ink.primary)
                    Text("Log it now, or any time later — no meal closes.")
                        .slMeta()
                        .foregroundStyle(SL.Ink.secondary)
                }
                Spacer(minLength: SL.Space.s2)
                Button {
                    now = Date()
                    sheet = .add(missing.meal)
                } label: {
                    Text("Log")
                        .font(.sl(SL.TypeSize.body, SL.Weight.semibold))
                        .foregroundStyle(SL.Ink.primary)
                        .padding(.horizontal, SL.Space.s4)
                        .frame(minHeight: 36)
                        .background(Capsule().fill(SL.Surface.raised2))
                }
                .buttonStyle(SLPressStyle(scale: 0.94))
                .accessibilityLabel("Log \(missing.label.lowercased())")
            }
            .padding(.vertical, SL.Space.s3)
            .padding(.horizontal, SL.Space.s4)
            .slListCard(radius: SL.Radius.xl)
            .accessibilityElement(children: .contain)
        }
    }

    /// While reminders are off, the app offers them once: under the meals,
    /// so the meals stay on the first screen.
    @ViewBuilder
    private var remindersOffer: some View {
        if isToday, !mealReminders, !remindersOffered,
           MealWindow.missing(entries: app.nutritionEntries, now: now) == nil {
            HStack(alignment: .top, spacing: SL.Space.s3) {
                Image(systemName: "bell.fill")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(SL.Ink.secondary)
                    .frame(width: 22)
                    .padding(.top, 2)
                VStack(alignment: .leading, spacing: SL.Space.s2) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Get a nudge when a meal isn't logged")
                            .slBody(SL.Weight.semibold)
                            .foregroundStyle(SL.Ink.primary)
                        Text(remindersDenied
                             ? "Notifications are off for Setline. Turn them on in Settings › Setline › Notifications."
                             : "Breakfast at 10:30, lunch at 14:30, dinner at 20:30 — only when nothing is logged yet.")
                            .slMeta()
                            .foregroundStyle(SL.Ink.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    HStack(spacing: SL.Space.s2) {
                        Button {
                            Task {
                                if await NutritionReminders.requestPermission() {
                                    mealReminders = true
                                    remindersOffered = true
                                    await NutritionReminders.update(app: app)
                                } else {
                                    remindersDenied = true
                                }
                            }
                        } label: {
                            Text(remindersDenied ? "Try again" : "Turn on")
                                .font(.sl(SL.TypeSize.body, SL.Weight.semibold))
                                .foregroundStyle(SL.Ink.primary)
                                .padding(.horizontal, SL.Space.s4)
                                .frame(minHeight: 36)
                                .background(Capsule().fill(SL.Surface.raised2))
                        }
                        .buttonStyle(SLPressStyle(scale: 0.94))
                        Button("Not now") { remindersOffered = true }
                            .font(.sl(SL.TypeSize.body, SL.Weight.medium))
                            .foregroundStyle(SL.Ink.secondary)
                            .frame(minHeight: 36)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.vertical, SL.Space.s3)
            .padding(.horizontal, SL.Space.s4)
            .slListCard(radius: SL.Radius.xl)
        }
    }

    /// Weight, goal and whether the eating fits it: where people look for it.
    /// Read again whenever the plan sheet closes.
    @State private var planRevision = 0
    /// The kind of meal idea asked for, kept between visits.
    @AppStorage("setline.mealIdeas.kind") private var ideaKind = MealIdeas.Kind.best.rawValue
    /// Whether the ideas card shows all it has, or the first three.
    @State private var moreIdeas = false
    private var planCard: some View {
        let _ = planRevision
        return NutritionPlanCard(
            plan: NutritionPlan.make(app: app, goal: GoalPreference.goal, profile: BodyProfilePreference.profile),
            onOpen: { sheet = .plan }
        )
    }

    var body: some View {
        ScrollViewReader { reader in
            ScrollView {
                // 24 between sections, 8 from a section's head to its card.
                // Status, then the way to log, then what the day was made of,
                // shortcuts, the week, and last the coaching.
                VStack(alignment: .leading, spacing: SL.Space.s6) {
                    hero.id("top")
                    // Erased: the phone's Debug stack is 1 MB, and this screen's
                    // type grows with every block (`iphone-debug-stack-overflow`).
                    AnyView(mealNudge)
                    AnyView(mealsSection)
                    AnyView(remindersOffer)
                    AnyView(mealIdeasSection)
                    AnyView(ideasSection)
                    AnyView(weekSection)
                    AnyView(monthSection)
                    planCard
                }
                .padding(.horizontal, SL.Space.gutterSession)
                .padding(.top, SL.Metric.tabContentTop)
                .padding(.bottom, SL.Space.s6)
            }
            // A day picked in the week below opens at the top, in the card.
            .onChange(of: diaryDay) { _, _ in
                withAnimation(.easeOut(duration: SL.Motion.duration(SL.Motion.base, reduceMotion: reduceMotion))) {
                    reader.scrollTo("top", anchor: .top)
                }
            }
        }
        .sensoryFeedback(.success, trigger: logPulse)
        .slTabHeader { header }
        .scrollDismissesKeyboard(.immediately)
        .safeAreaInset(edge: .bottom) {
            // The undo sits above the tab bar, where a deleted row can be put
            // back without anything being covered.
            if let toast {
                SLUndoToast(message: toast.message, onUndo: toast.undo, onDismiss: { self.toast = nil })
                    .padding(.horizontal, SL.Space.gutterSession)
                    .padding(.bottom, SL.Space.s2)
                    .transition(.opacity)
            }
        }
        .animation(
            .easeOut(duration: SL.Motion.duration(SL.Motion.base, reduceMotion: reduceMotion)),
            value: toast?.id
        )
        .task(id: toast?.id) {
            // The undo leaves after the design system's window — except while
            // VoiceOver runs, where a five-second target is a timing trap
            // (WCAG 2.2.1) and it waits to be dismissed.
            guard let id = toast?.id, !UIAccessibility.isVoiceOverRunning else { return }
            try? await Task.sleep(for: .seconds(SL.Metric.undoWindow))
            if toast?.id == id { toast = nil }
        }
        .sheet(item: $sheet, onDismiss: { planRevision += 1 }) { which in
            switch which {
            case .add(let meal):
                AddFoodSheet(date: addDate, meal: meal, caloriesLeft: shown.hasTarget ? shown.remaining : nil, onLog: { entry in
                    sheet = nil
                    add(entry)
                }, onLogAll: { entries in
                    sheet = nil
                    addAll(entries)
                }, onClose: {
                    sheet = nil
                })
            case .edit(let entry):
                FoodEntrySheet(
                    entry: entry,
                    onSave: { changed in
                        sheet = nil
                        save(changed, was: entry)
                    },
                    onDelete: { removed in
                        sheet = nil
                        delete(removed)
                    },
                    onRelog: { again in
                        sheet = nil
                        let moment = Date()
                        now = moment
                        add(FoodMemory.repeated(again, on: moment, meal: Meal.likely(at: moment)))
                    }
                )
            case .plan:
                NutritionPlanSheet(onClose: {
                    sheet = nil
                    planRevision += 1
                })
                .presentationDragIndicator(.visible)
            case .recipe(let recipe, let servings, let meal):
                RecipeSheet(recipe: recipe, display: app.display, meal: meal, servings: servings,
                            caloriesLeft: shown.hasTarget ? shown.remaining : nil, onLog: { meal, servings in
                    sheet = nil
                    let moment = Date()
                    now = moment
                    add(recipe.entry(id: Self.newID(moment), date: moment, meal: meal, servings: servings))
                }, onSave: {
                    app.saveMeal(SavedMeal(recipe: recipe))
                }, onClose: {
                    sheet = nil
                })
                .presentationDragIndicator(.visible)
            case .monthReport(let month):
                MonthReportSheet(month: month, onClose: { sheet = nil })
            case .history:
                FoodHistorySheet(onOpen: { key in
                    sheet = nil
                    open(dayKey: key)
                }, onClose: {
                    sheet = nil
                })
            case .targets:
                TargetsSheet(targets: app.targets) { changes in
                    sheet = nil
                    Task { await app.record(changes) }
                } onClose: {
                    sheet = nil
                }
            }
        }
        .slRespondsToTextSize()
        .onAppear {
            now = Date()
            #if DEBUG
            if ProcessInfo.processInfo.arguments.contains("-SetlineAddFood") { sheet = .add(likely) }
            if ProcessInfo.processInfo.arguments.contains("-SetlineFoodHistory") { sheet = .history }
            // `-SetlineMonthReport 1` opens last month's summary; 0 this month's.
            let arguments = ProcessInfo.processInfo.arguments
            if let flag = arguments.firstIndex(of: "-SetlineMonthReport"), arguments.indices.contains(flag + 1),
               let back = Int(arguments[flag + 1]),
               let month = Calendar.current.date(byAdding: .month, value: -back, to: now) {
                sheet = .monthReport(month)
            }
            #endif
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { now = Date() }
        }
    }

    // MARK: - What is left

    /// Over the target there is nothing left to eat: the card says by how much
    /// it was passed. Without a target there is nothing to count down from.
    private var over: Double {
        guard shown.hasTarget, let target = shown.targets?.calories else { return 0 }
        return max(0, shown.calories - Double(target))
    }

    /// Where the day on screen stands against its kcal goal. Within 100 kcal
    /// of it, either way, is on it — the week card reads it the same way. A
    /// gap only turns amber once it is also more than a tenth of the goal:
    /// a normal day's swing is not a warning. Today is still being eaten, so
    /// it is never short.
    private enum DayFit: Equatable { case noGoal, open, reached, over(Bool), short(Bool), partial }

    private var dayFit: DayFit {
        guard shown.hasTarget, let target = shown.targets?.calories else { return .noGoal }
        if !isToday, shownPast?.isPartial == true { return .partial }
        switch NutritionHistory.fit(calories: shown.calories, target: target, judgesCompleteness: false) {
        case .over(let meaningful): return .over(meaningful)
        case .short(let meaningful): return isToday ? .open : .short(meaningful)
        case .onGoal: return .reached
        default: return .noGoal
        }
    }

    // MARK: - The head

    /// Training's head, so the tabs read as one app: the avatar to Account,
    /// the tab's name and the date, and one round button — here the targets.
    private var header: some View {
        SLTabHeader(title: "Nutrition", subtitle: SLDateText.long(selectedDate), onAccount: onAccount) {
            SLHeaderButton(glyph: .target, label: "Daily targets") { sheet = .targets }
        }
    }

    // MARK: - The day

    private var proteinTarget: Double { shown.target(for: .protein) }
    private var proteinEaten: Double { shown.total(of: .protein) }
    private var proteinMet: Bool { proteinTarget > 0 && proteinEaten >= proteinTarget }

    /// "1,860 kcal left" today; on a day that ended, how it ended: on the
    /// goal, over it or short of it.
    private var leftLine: String {
        let left = app.display.whole(Decimal(shown.remaining))
        switch dayFit {
        case .noGoal: return "Set a daily goal"
        case .over: return "\(app.display.whole(Decimal(over))) kcal over"
        case .short, .partial: return "\(left) kcal short"
        case .open: return "\(left) kcal left"
        case .reached:
            // Within 100 of the goal; the number beside it says by how much.
            return isToday && shown.remaining > 0 ? "\(left) kcal left" : "Goal reached"
        }
    }

    private var showsReachedCheck: Bool {
        dayFit == .reached && !(isToday && shown.remaining > 0)
    }

    /// Lime means one thing on this screen besides Log food: you got there.
    /// On the way it is plain white; amber only for a gap worth acting on;
    /// grey for a normal swing or a day that was partly logged.
    private var leftInk: Color {
        switch dayFit {
        case .reached: return SL.Signal.action
        case .open: return SL.Ink.primary
        case .over(let meaningful), .short(let meaningful): return meaningful ? SL.Signal.attention : SL.Ink.secondary
        case .partial, .noGoal: return SL.Ink.secondary
        }
    }

    private var barInk: Color {
        switch dayFit {
        case .reached: return SL.Signal.action
        case .open, .noGoal: return SL.Ink.primary
        case .over(let meaningful), .short(let meaningful): return meaningful ? SL.Signal.attention : SL.Ink.secondary
        case .partial: return SL.Ink.secondary
        }
    }

    /// The day against its goal, as people read a fuel gauge: what was eaten
    /// over the goal ("1,240 / 3,100 kcal") with what is left beside it, the
    /// bar between them, the three macros in three equal columns, and the one
    /// way to log. Protein lives in its column, once.
    private var hero: some View {
        let target = Double(shown.targets?.calories ?? 0)
        let eaten = shown.calories
        return VStack(alignment: .leading, spacing: 0) {
            heroEyebrow

            Button { sheet = .targets } label: {
                // The left line sits beside the number while it fits, and
                // goes under it when it doesn't (large text, big numbers).
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline, spacing: SL.Space.s3) {
                        heroNumbers(eaten: eaten, target: target)
                        Spacer(minLength: 0)
                        leftText(short: false)
                    }
                    // "1,560 left": the kcal is said right beside it.
                    HStack(alignment: .firstTextBaseline, spacing: SL.Space.s3) {
                        heroNumbers(eaten: eaten, target: target)
                        Spacer(minLength: 0)
                        leftText(short: true)
                    }
                    VStack(alignment: .leading, spacing: SL.Space.s1) {
                        heroNumbers(eaten: eaten, target: target)
                        leftText(short: false)
                    }
                    // The largest sizes: the target goes under the number
                    // rather than being cut off beside it.
                    VStack(alignment: .leading, spacing: SL.Space.s1) {
                        heroNumbers(eaten: eaten, target: target, stacked: true)
                        leftText(short: false)
                    }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(shown.hasTarget
                ? "\(app.display.whole(Decimal(eaten))) of \(app.display.kcal(Decimal(target))) eaten. \(leftLine)."
                : "\(app.display.kcal(Decimal(eaten))) eaten. \(leftLine).")
            .accessibilityHint("Opens your daily targets")

            if shown.hasTarget {
                SLBar(fraction: shown.consumed, height: 8, fill: barInk)
                    .padding(.top, SL.Space.s3)
            }

            Rectangle()
                .fill(SL.Surface.hairline)
                .frame(height: SL.Metric.border)
                .padding(.vertical, SL.Space.s4)

            macroRow

            Button {
                // The clock is read again as the sheet opens: a screen left
                // open since breakfast must not log lunch as breakfast, or on
                // yesterday's date.
                now = Date()
                sheet = .add(heroMeal)
            } label: {
                HStack(spacing: 10) {
                    SLGlyph(name: .plus, size: 16)
                    Text(heroAction)
                }
            }
            .buttonStyle(SLPrimaryButtonStyle())
            .padding(.top, SL.Space.s4)
            .accessibilityHint("Opens on \(heroMeal.spoken); you can pick another meal there")
        }
        .padding(SL.Space.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: SL.Radius.xl, style: .continuous).fill(SL.Surface.raised))
        .overlay(
            RoundedRectangle(cornerRadius: SL.Radius.xl, style: .continuous)
                .strokeBorder(SL.Surface.hairline, lineWidth: SL.Metric.border)
        )
        .sensoryFeedback(.success, trigger: proteinPops)
        .onChange(of: proteinMet, initial: true) { _, met in
            // Only today's goal is celebrated: an old day looked at again
            // has nothing new to cheer.
            let key = Schedule.dateKey(now)
            guard met, isToday, proteinCelebrated != key else { return }
            proteinCelebrated = key
            proteinPops += 1
            SLSound.chime.play()
        }
    }

    /// "2,342 / 3,100 kcal": the eaten number stays white whatever happened;
    /// the line beside it says what that means.
    private func heroNumbers(eaten: Double, target: Double, stacked: Bool = false) -> some View {
        let layout = stacked
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 6))
        return layout {
            Text(app.display.whole(Decimal(eaten)))
                .font(.slCapped(44, SL.Weight.bold, maxScale: 1.2, relativeTo: .largeTitle))
                .tracking(-1.2)
                .monospacedDigit()
                .foregroundStyle(SL.Ink.primary)
                .contentTransition(.numericText(value: eaten))
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text(shown.hasTarget ? "/ \(app.display.whole(Decimal(target))) kcal" : "kcal eaten")
                .slLead(SL.Weight.medium)
                .slNumerals()
                .foregroundStyle(SL.Ink.secondary)
                .lineLimit(stacked ? 2 : 1)
        }
        .animation(reduceMotion ? nil : .snappy, value: eaten)
    }

    private func leftText(short: Bool) -> some View {
        HStack(spacing: 4) {
            if showsReachedCheck { SLGlyph(name: .check, size: 12, fixed: true) }
            Text(short && shown.hasTarget ? leftLine.replacingOccurrences(of: " kcal ", with: " ") : leftLine)
                .font(.sl(SL.TypeSize.body, SL.Weight.semibold))
                .slNumerals()
                .lineLimit(1)
        }
        .foregroundStyle(leftInk)
    }

    /// Which day the card is about, and the way back to today from another.
    private var heroEyebrow: some View {
        HStack(spacing: SL.Space.s2) {
            Text(isToday ? "TODAY" : selectedDate.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated)).uppercased())
                .font(.sl(SL.TypeSize.micro, SL.Weight.semibold))
                .tracking(SL.TypeSize.micro * 0.08)
                .foregroundStyle(SL.Ink.secondary)
                .lineLimit(1)
            if let past = shownPast, past.onTarget {
                flagChip("On target", ink: SL.Signal.action)
            } else if let past = shownPast, past.isPartial {
                flagChip("Partly logged", ink: SL.Ink.secondary)
            }
            Spacer(minLength: 0)
            if !isToday {
                Button {
                    withAnimation(.easeOut(duration: SL.Motion.base)) { diaryDay = nil }
                } label: {
                    HStack(spacing: 2) {
                        Text("Back to today")
                            .lineLimit(1)
                        SLGlyph(name: .chevronRight, size: 11, fixed: true)
                    }
                    .fixedSize()
                    .font(.sl(SL.TypeSize.meta, SL.Weight.semibold))
                    .foregroundStyle(SL.Signal.action)
                    .frame(minHeight: SL.Space.hitMin)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .frame(minHeight: 32)
    }

    /// Today: the meal the clock suggests — or a snack, once that meal was
    /// eaten a while ago. Another day: its first empty meal, since that is
    /// most likely what was forgotten. Log food, the quick adds and "See
    /// all" all go here; the sheet is one tap from any other meal.
    private var heroMeal: Meal {
        if isToday {
            let suggested = Meal.suggested(at: now, entries: app.nutritionEntries)
            return suggested == .preWorkout ? .snack : suggested
        }
        return shown.sections.first(where: \.isEmpty)?.meal ?? .snack
    }

    private var heroAction: String {
        isToday ? "Log food" : "Log food for \(selectedDate.formatted(.dateTime.weekday(.wide)))"
    }

    // MARK: - Macros

    /// Protein, carbs and fat as three equal columns: the name, eaten over
    /// target, a thin bar, and what is left. A few grams past a target is a
    /// normal day and stays plain; only more than a tenth over turns amber.
    /// More protein than the target is never a problem.
    private var macroRow: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: SL.Space.s3))
            : AnyLayout(HStackLayout(alignment: .top, spacing: SL.Space.s4))
        return layout {
            ForEach(Macro.allCases, id: \.self) { macro in
                macroColumn(macro)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .animation(reduceMotion ? nil : .snappy, value: shown.calories)
    }

    private struct MacroStatus {
        let text: String?
        let ink: Color
        let bar: Color
        var met = false
    }

    private func macroStatus(_ macro: Macro, total: Double, target: Double) -> MacroStatus {
        // White on the way, lime once the goal is hit.
        guard target > 0 else { return MacroStatus(text: nil, ink: SL.Ink.secondary, bar: SL.Ink.primary) }
        let gap = total.rounded() - target.rounded()
        if gap == 0 || (macro == .protein && gap > 0) {
            return MacroStatus(text: "Goal hit", ink: SL.Signal.action, bar: SL.Signal.action, met: true)
        }
        if gap > 0 {
            let meaningful = total > target * (1 + NutritionHistory.meaningfulShare) && gap >= 5
            return MacroStatus(text: "\(app.display.whole(Decimal(gap))) g over",
                               ink: meaningful ? SL.Signal.attention : SL.Ink.secondary,
                               bar: meaningful ? SL.Signal.attention : SL.Ink.primary)
        }
        let left = app.display.whole(Decimal(-gap))
        return MacroStatus(text: isToday ? "\(left) g left" : "\(left) g short", ink: SL.Ink.secondary, bar: SL.Ink.primary)
    }

    private func macroColumn(_ macro: Macro) -> some View {
        let total = shown.total(of: macro)
        let target = shown.target(for: macro)
        let status = macroStatus(macro, total: total, target: target)
        return VStack(alignment: .leading, spacing: 4) {
            Text(macro.label)
                .slMeta()
                .foregroundStyle(SL.Ink.secondary)
                .lineLimit(1)
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text(app.display.whole(Decimal(total)))
                    .font(.sl(SL.TypeSize.title, SL.Weight.semibold))
                    .foregroundStyle(SL.Ink.primary)
                    .contentTransition(.numericText(value: total))
                Text(target > 0 ? "/\(app.display.whole(Decimal(target))) g" : "g")
                    .slMeta()
                    .foregroundStyle(SL.Ink.secondary)
            }
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            if target > 0 {
                SLBar(fraction: min(1, total / target), height: 4, fill: status.bar)
                    .padding(.top, 2)
            }
            if let text = status.text {
                HStack(spacing: 3) {
                    if status.met { SLGlyph(name: .check, size: 10, fixed: true) }
                    Text(text)
                        .font(.sl(SL.TypeSize.micro, SL.Weight.semibold))
                        .slNumerals()
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                .foregroundStyle(status.ink)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(target > 0
            ? "\(macro.label), \(app.display.whole(Decimal(total))) of \(app.display.whole(Decimal(target))) grams. \(status.text ?? "")"
            : "\(macro.label), \(app.display.whole(Decimal(total))) grams")
    }

    // MARK: - Quick adds

    /// One food a tap logs, with what it is and what it brings.
    private struct QuickAdd: Identifiable {
        let id: String
        let name: String
        let portion: String?
        let calories: Double
        let protein: Double
        let isFavorite: Bool
        /// The entry for this moment, on the day on screen, at this meal.
        let entry: (Date, Meal) -> NutritionEntry
    }

    /// Four at most, so they fit without scrolling sideways: favorites
    /// first, then what is often eaten at this meal, then everyday ideas —
    /// high-protein ones while protein is what is missing. "See all" opens
    /// the full lists. The day on screen is left out of "often", so a tap
    /// never reshuffles the cards under the finger.
    private var quickAdds: [QuickAdd] {
        var out: [QuickAdd] = []
        var names: Set<String> = []
        func offer(_ item: QuickAdd) {
            guard out.count < 4, names.insert(item.name.lowercased()).inserted else { return }
            out.append(item)
        }
        let date = addDate
        for favorite in app.foodFavorites {
            offer(QuickAdd(id: "fav-\(favorite.id)", name: favorite.name, portion: favorite.portion,
                           calories: favorite.calories, protein: favorite.protein, isFavorite: true) { moment, meal in
                favorite.entry(id: Self.newID(moment), on: date, meal: meal)
            })
        }
        for often in FoodMemory.often(at: heroMeal, in: app.nutritionEntries, excluding: Schedule.dateKey(selectedDate), limit: 4) {
            offer(QuickAdd(id: "often-\(often.id)", name: often.name, portion: often.portion,
                           calories: often.calories, protein: often.protein, isFavorite: false) { moment, meal in
                FoodMemory.repeated(often, on: date, meal: meal, id: Self.newID(moment), loggedAt: moment)
            })
        }
        for idea in FoodIdeas.ordered(proteinLeft: max(0, proteinTarget - proteinEaten)) {
            offer(QuickAdd(id: idea.id, name: idea.name, portion: idea.portion,
                           calories: idea.calories, protein: idea.protein, isFavorite: false) { moment, meal in
                idea.entry(id: Self.newID(moment), date: date, meal: meal)
            })
        }
        return out
    }

    private static func newID(_ moment: Date) -> String { "food-\(Int(moment.timeIntervalSince1970 * 1000))" }

    // MARK: - Meal ideas

    /// What the next meal could be: the app's recipes at the servings that
    /// fit what is left of today, picked for the goal in Plan. Today only,
    /// with a calorie target and enough left to plan a meal around; it
    /// follows every item logged, so it is always about what is left now.
    @ViewBuilder
    private var mealIdeasSection: some View {
        let _ = planRevision
        let kind = MealIdeas.Kind(rawValue: ideaKind) ?? .best
        if isToday, let card = MealIdeas.suggest(meal: heroMeal, day: shown, goal: GoalPreference.goal, kind: kind, now: now, limit: MealIdeas.most) {
            VStack(alignment: .leading, spacing: SL.Space.s2) {
                HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("\(card.meal == .snack ? "Snack" : card.meal.label) ideas")
                            .slLead()
                            .foregroundStyle(SL.Ink.primary)
                            .accessibilityAddTraits(.isHeader)
                        Text(ideasLeftLine(card))
                            .slMeta()
                            .slNumerals()
                            .foregroundStyle(SL.Ink.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: SL.Space.s2)
                    // The goal the ideas are picked for, and the way to change it.
                    Button { sheet = .plan } label: {
                        Text(card.goal?.title ?? "Set a goal")
                            .font(.sl(SL.TypeSize.meta, SL.Weight.semibold))
                            .foregroundStyle(SL.Ink.primary)
                            .padding(.horizontal, SL.Space.s3)
                            .frame(minHeight: 30)
                            .background(Capsule().fill(SL.Surface.raised2))
                            .frame(minHeight: SL.Space.hitMin)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .fixedSize()
                    .accessibilityLabel(card.goal.map { "Goal: \($0.title)" } ?? "Set a goal")
                    .accessibilityHint("Opens your plan")
                }
                .padding(.horizontal, SL.Space.s1)

                ideaKinds(kind)

                let shown = moreIdeas ? card.ideas : Array(card.ideas.prefix(Self.ideasFirst))
                VStack(spacing: 0) {
                    if shown.isEmpty {
                        Text("No \(kind.spoken) recipe fits about \(app.display.kcal(Decimal(card.budget))) for \(card.meal.spoken). Try another kind.")
                            .slBody()
                            .foregroundStyle(SL.Ink.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.vertical, SL.Space.s4)
                    }
                    ForEach(Array(shown.enumerated()), id: \.element.id) { index, idea in
                        mealIdeaRow(idea, meal: card.meal)
                            .overlay(alignment: .top) { if index > 0 { SLHairline() } }
                    }
                    if card.ideas.count > Self.ideasFirst {
                        Button {
                            withAnimation(.easeOut(duration: SL.Motion.duration(SL.Motion.base, reduceMotion: reduceMotion))) {
                                moreIdeas.toggle()
                            }
                        } label: {
                            HStack(spacing: SL.Space.s2) {
                                Text(moreIdeas ? "Show fewer" : "Show \(card.ideas.count - Self.ideasFirst) more")
                                    .slBody(SL.Weight.semibold)
                                    .foregroundStyle(SL.Ink.primary)
                                Spacer(minLength: SL.Space.s2)
                                SLGlyph(name: .chevronRight, size: 12)
                                    .rotationEffect(.degrees(moreIdeas ? -90 : 90))
                                    .foregroundStyle(SL.Ink.tertiary)
                            }
                            .frame(minHeight: SL.Space.hitMin)
                            .padding(.vertical, SL.Space.s1)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .overlay(alignment: .top) { SLHairline() }
                    }
                }
                .padding(.horizontal, SL.Space.s4)
                .slListCard(radius: SL.Radius.xl)

                Text(ideasWhy(card))
                    .slMeta()
                    .slLineHeight(SL.LineHeight.body, size: SL.TypeSize.meta)
                    .fixedSize(horizontal: false, vertical: true)
                    .foregroundStyle(SL.Ink.tertiary)
                    .padding(.horizontal, SL.Space.s1)
            }
        }
    }

    /// How many ideas show before "Show more".
    private static let ideasFirst = 3

    /// The kinds of idea, one row that scrolls to the screen's edges. The
    /// choice is kept, and the row opens on it; a new kind starts again at
    /// three ideas.
    private func ideaKinds(_ kind: MealIdeas.Kind) -> some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: SL.Space.s2) {
                    ForEach(MealIdeas.Kind.allCases) { option in
                        SLChip(title: option.title, look: option == kind ? .selected : .unselected, horizontalPadding: 14) {
                            guard option != kind else { return }
                            withAnimation(.easeOut(duration: SL.Motion.duration(SL.Motion.base, reduceMotion: reduceMotion))) {
                                ideaKind = option.rawValue
                                moreIdeas = false
                            }
                        }
                        .id(option)
                    }
                }
                .padding(.horizontal, SL.Space.gutterSession)
            }
            .onAppear { proxy.scrollTo(kind, anchor: .center) }
        }
        .padding(.horizontal, -SL.Space.gutterSession)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Kind of idea")
    }

    /// "900 kcal and 62 g protein left" — or, with meals still to come,
    /// the part of it this meal is aimed at.
    private func ideasLeftLine(_ card: MealIdeas.Suggestion) -> String {
        let protein = card.proteinLeft.flatMap { $0 >= 5 ? " and \(app.display.whole(Decimal($0))) g protein" : nil } ?? ""
        let left = "\(app.display.kcal(Decimal(card.caloriesLeft)))\(protein) left"
        guard !card.later.isEmpty else { return left }
        return "About \(app.display.kcal(Decimal(card.budget))) of your \(left)"
    }

    /// Why these: the goal's lean, and what the servings are set to.
    private func ideasWhy(_ card: MealIdeas.Suggestion) -> String {
        let lean: String
        switch card.goal {
        case .cut: lean = "Cut: high in protein, and never over what's left."
        case .recomp: lean = "Recomp: protein first, landing on your target."
        case .leanBulk: lean = "Lean bulk: plenty of protein and carbs to fill what's left."
        case .bulk: lean = "Bulk: filling, to reach your target."
        case .maintain: lean = "Maintain: balanced, landing on your target."
        case nil: lean = "Balanced picks. Set a goal in Plan for ideas made for it."
        }
        let room = card.later.isEmpty
            ? ""
            : " Room is kept for \(card.later.map(\.spoken).joined(separator: " and "))."
        let first: String
        switch card.meal {
        case .lunch, .avondeten: first = "lunches and dinners"
        case .ontbijt: first = "breakfasts"
        case .snack, .preWorkout: first = "snacks"
        }
        let kind = card.kind == .best ? "" : " \(card.kind.title) only, from every recipe: \(first) first."
        return "\(lean)\(kind)\(room) Servings are set to fit; tap one for the recipe."
    }

    /// One idea: the photo, the name, the servings with what they give,
    /// and what is left after it.
    private func mealIdeaRow(_ idea: MealIdeas.Idea, meal: Meal) -> some View {
        let servings = idea.servings == 1 ? "1 serving" : "\(Recipe.servingsLabel(idea.servings)) servings"
        let leaves: String = abs(idea.leaves) < 50
            ? "Right on what's left"
            : idea.leaves > 0
                ? "Leaves \(app.display.kcal(Decimal(idea.leaves)))"
                : "\(app.display.kcal(Decimal(-idea.leaves))) over"
        let numbers = "\(servings) · \(app.display.kcal(Decimal(idea.macros.calories))) · \(app.display.whole(Decimal(idea.macros.protein))) g protein"
        return Button {
            sheet = .recipe(idea.recipe, servings: idea.servings, meal: meal)
        } label: {
            HStack(spacing: SL.Space.s3) {
                RecipePhoto(name: idea.recipe.imageName, size: 48)
                VStack(alignment: .leading, spacing: 2) {
                    Text(idea.recipe.name)
                        .slBody(SL.Weight.semibold)
                        .foregroundStyle(SL.Ink.primary)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(numbers)
                        .slMeta()
                        .slNumerals()
                        .foregroundStyle(SL.Ink.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(leaves)
                        .slMeta()
                        .slNumerals()
                        .foregroundStyle(SL.Ink.tertiary)
                }
                Spacer(minLength: SL.Space.s2)
                SLGlyph(name: .chevronRight, size: 12)
                    .foregroundStyle(SL.Ink.tertiary)
            }
            .padding(.vertical, SL.Space.s3)
            .contentShape(Rectangle())
        }
        .buttonStyle(SLPressStyle(scale: 0.98))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(idea.recipe.name), \(numbers), \(leaves)")
        .accessibilityHint("Opens the recipe, set to \(servings), to log it to \(meal.spoken)")
        .accessibilityAddTraits(.isButton)
    }

    /// The head says where a tap goes before it is made; the cards are two
    /// to a row, whole names, portion and kcal with their units.
    private var ideasSection: some View {
        let items = quickAdds
        let columns = typeSize.isAccessibilitySize
            ? [GridItem(.flexible())]
            : [GridItem(.flexible(), spacing: SL.Space.s2), GridItem(.flexible())]
        let large = typeSize.isAccessibilitySize
        let whereTo = Text(isToday ? "to \(heroMeal.spoken)" : "to \(heroMeal.spoken), \(selectedDate.formatted(.dateTime.weekday(.abbreviated)))")
            .slMeta()
            .foregroundStyle(SL.Ink.secondary)
        return VStack(alignment: .leading, spacing: SL.Space.s2) {
            HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
                // At the largest sizes "to dinner" goes under the title, so
                // neither is cut off to make room for the other.
                VStack(alignment: .leading, spacing: 2) {
                    Text("Quick adds")
                        .slLead()
                        .foregroundStyle(SL.Ink.primary)
                        .accessibilityAddTraits(.isHeader)
                    if large { whereTo.fixedSize(horizontal: false, vertical: true) }
                }
                if !large { whereTo.lineLimit(1) }
                Spacer(minLength: SL.Space.s2)
                // A link like History, not lime: Log food is this screen's one
                // lime button.
                Button { openAdd(heroMeal) } label: {
                    HStack(spacing: 6) {
                        Text("See all").slMeta(SL.Weight.semibold)
                        SLGlyph(name: .chevronRight, size: 11)
                    }
                    .foregroundStyle(SL.Ink.secondary)
                    .frame(minHeight: SL.Space.hitMin)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityHint("Opens all your foods, meals and recipes")
            }
            .padding(.horizontal, SL.Space.s1)
            // A Grid, not a lazy one: the two cards of a row share one
            // height, so a short name never sits above a gap of its own.
            let perRow = columns.count
            let rows = stride(from: 0, to: items.count, by: perRow).map { Array(items[$0 ..< min($0 + perRow, items.count)]) }
            Grid(horizontalSpacing: SL.Space.s2, verticalSpacing: SL.Space.s2) {
                ForEach(rows.indices, id: \.self) { index in
                    GridRow {
                        ForEach(rows[index]) { quickCard($0) }
                    }
                }
            }
        }
    }

    /// A quick add: the name in full, then portion · kcal and protein. The
    /// whole card is the button; once tapped it says where the food went.
    private func quickCard(_ item: QuickAdd) -> some View {
        let justAdded = addedIdea == item.id
        let meal = heroMeal
        return Button {
            let moment = Date()
            now = moment
            add(item.entry(moment, meal))
            addedIdea = item.id
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(1.6))
                if addedIdea == item.id { withAnimation(.easeOut(duration: 0.2)) { addedIdea = nil } }
            }
        } label: {
            VStack(alignment: .leading, spacing: SL.Space.s2) {
                // The name gets the card's whole width; the add sits by the numbers.
                ((item.isFavorite ? Text(Image(systemName: "star.fill")).font(.system(size: 11, weight: .semibold)).foregroundColor(SL.Ink.secondary) + Text(" ") : Text(""))
                    + Text(item.name).font(.sl(SL.TypeSize.body, SL.Weight.semibold)).foregroundColor(SL.Ink.primary))
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                HStack(alignment: .bottom, spacing: SL.Space.s2) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(justAdded ? "Added to \(meal.spoken)" : [item.portion, app.display.kcal(Decimal(item.calories))].compactMap { $0 }.joined(separator: " · "))
                            .slMeta()
                            .slNumerals()
                            .foregroundStyle(justAdded ? SL.Signal.action : SL.Ink.secondary)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        Text("\(app.display.whole(Decimal(item.protein))) g protein")
                            .slMeta()
                            .slNumerals()
                            .foregroundStyle(SL.Ink.tertiary)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 0)
                    // Plain until it is tapped; lime is the moment it lands.
                    SLGlyph(name: justAdded ? .check : .plus, size: 12, fixed: true)
                        .foregroundStyle(justAdded ? SL.Signal.onAction : SL.Ink.primary)
                        .frame(width: 28, height: 28)
                        .background(Circle().fill(justAdded ? SL.Signal.action : SL.Surface.raised2))
                        .contentTransition(.symbolEffect(.replace))
                }
            }
            .padding(SL.Space.s3)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous).fill(SL.Surface.raised))
            .overlay(
                RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous)
                    .strokeBorder(justAdded ? SL.Signal.action.opacity(0.5) : SL.Surface.hairline, lineWidth: SL.Metric.border)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(SLPressStyle())
        .animation(reduceMotion ? nil : .spring(response: 0.3, dampingFraction: 0.7), value: justAdded)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([item.isFavorite ? "Favorite" : nil, item.name, item.portion,
                             app.display.kcal(Decimal(item.calories)),
                             "\(app.display.whole(Decimal(item.protein))) grams of protein"].compactMap { $0 }.joined(separator: ", "))
        .accessibilityValue(justAdded ? "Added" : "")
        .accessibilityHint(isToday ? "Adds it to \(meal.spoken)" : "Adds it to \(meal.spoken) on this day")
        .accessibilityAddTraits(.isButton)
    }

    // MARK: - The week

    /// A week further back than the strip, so its oldest week has seven
    /// days before it to be compared with.
    private var history: NutritionHistory { app.nutritionHistory(days: Self.daysBack + 7, before: now) }

    /// Pages of seven days back, as far as the history reaches.
    private static let weekPages = 5

    /// One day of the week card.
    private struct WeekDay: Identifiable {
        /// nil is today.
        let key: String?
        let date: Date
        let summary: NutritionDay
        let fit: NutritionHistory.KcalFit
        var id: String { key ?? "today" }
        var isToday: Bool { key == nil }
    }

    /// The days the page shows, oldest first. The first page is the last
    /// seven days with today on the right; each page before it is the seven
    /// days before that.
    private func weekDays(_ history: NutritionHistory) -> (days: [WeekDay], past: NutritionHistory, earlier: NutritionHistory) {
        let skip = weekPage == 0 ? 0 : 6 + (weekPage - 1) * 7
        let count = weekPage == 0 ? 6 : 7
        let past = history.window(skipping: skip, count: count)
        let earlier = history.window(skipping: skip + count, count: 7)
        var days = past.days.reversed().map { WeekDay(key: $0.id, date: $0.date, summary: $0.summary, fit: $0.kcalFit) }
        if weekPage == 0 {
            let fit = NutritionHistory.fit(calories: day.calories, target: day.targets?.calories,
                                           isLogged: !day.entries.isEmpty, judgesCompleteness: false)
            days.append(WeekDay(key: nil, date: now, summary: day, fit: fit))
        }
        return (days, past, earlier)
    }

    private var weekTitle: String {
        guard weekPage > 0 else { return "Last 7 days" }
        let (days, _, _) = weekDays(history)
        guard let first = days.first?.date, let last = days.last?.date else { return "Earlier" }
        let sameMonth = Calendar.current.isDate(first, equalTo: last, toGranularity: .month)
        return sameMonth
            ? "\(first.formatted(.dateTime.day()))–\(last.formatted(.dateTime.day().month(.abbreviated)))"
            : "\(first.formatted(.dateTime.day().month(.abbreviated))) – \(last.formatted(.dateTime.day().month(.abbreviated)))"
    }

    /// The last seven days, rolling — not the calendar week. What leads is
    /// the average of the complete days against the target; under it a bar
    /// for each day against a dashed target line. Today is still being
    /// eaten and partly logged days would drag the average down, so neither
    /// is counted, and the card says so.
    private var weekSection: some View {
        let history = self.history
        let page = weekDays(history)
        return VStack(alignment: .leading, spacing: SL.Space.s2) {
            HStack(spacing: SL.Space.s1) {
                Text(weekTitle)
                    .slLead()
                    .slNumerals()
                    .foregroundStyle(SL.Ink.primary)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: SL.Space.s2)
                pageButton(.chevronLeft, label: "Earlier days", enabled: weekPage < Self.weekPages - 1) { weekPage += 1 }
                pageButton(.chevronRight, label: "Later days", enabled: weekPage > 0) { weekPage -= 1 }
            }
            .padding(.leading, SL.Space.s1)
            .frame(minHeight: SL.Space.hitMin)
            VStack(alignment: .leading, spacing: SL.Space.s4) {
                weekSummary(page.past)
                weekChart(page.days, target: history.calorieTarget)
                if let macros = MacroWeek.make(week: page.past, before: page.earlier, targets: app.targets) {
                    weekMacros(macros)
                }
            }
            .padding(SL.Space.s4)
            .frame(maxWidth: .infinity, alignment: .leading)
            .slListCard(radius: SL.Radius.xl)
        }
        .onAppear {
            #if DEBUG
            // `-SetlineFoodDay 2` opens the screen on the day before yesterday.
            let arguments = ProcessInfo.processInfo.arguments
            if let flag = arguments.firstIndex(of: "-SetlineFoodDay"), arguments.indices.contains(flag + 1),
               let back = Int(arguments[flag + 1]), history.days.indices.contains(back - 1) {
                diaryDay = history.days[back - 1].id
            }
            #endif
        }
    }

    // MARK: - The month

    /// The month the month card shows, in months back: 0 is this one. Nil
    /// follows the calendar: in a month's first week, the month just over,
    /// which is the one worth reading then.
    @State private var monthPage: Int?
    /// Into a month this many days, the card opens on the month before.
    private static let lastMonthDays = 7
    /// How far back the card goes: a year.
    private static let monthPages = 12

    private var autoMonthPage: Int {
        let calendar = Calendar.current
        guard calendar.component(.day, from: now) <= Self.lastMonthDays,
              let last = calendar.date(byAdding: .month, value: -1, to: now) else { return 0 }
        let key = String(Schedule.dateKey(last).prefix(7))
        return app.nutritionEntries.contains(where: { $0.date.hasPrefix(key) }) ? 1 : 0
    }

    /// Months back to the first with food logged, a year at most.
    private var monthsWithFood: Int {
        guard let oldest = app.nutritionEntries.map(\.date).min(),
              let year = Int(oldest.prefix(4)), let month = Int(oldest.dropFirst(5).prefix(2)) else { return 0 }
        let calendar = Calendar.current
        let back = (calendar.component(.year, from: now) - year) * 12 + calendar.component(.month, from: now) - month
        return min(Self.monthPages, max(0, back))
    }

    /// A month at a glance, under the week: the verdict, kcal and the three
    /// macros a day, and the weight, with the arrows to earlier months. The
    /// card opens the whole summary, with the advice and the way to share it.
    private var monthSection: some View {
        let calendar = Calendar.current
        let page = monthPage ?? autoMonthPage
        let month = calendar.date(byAdding: .month, value: -page, to: now) ?? now
        let report = MonthReport.make(app: app, month: month)
        let earliest = max(monthsWithFood, page)
        return VStack(alignment: .leading, spacing: SL.Space.s2) {
            HStack(spacing: SL.Space.s1) {
                Text(monthTitle(report))
                    .slLead()
                    .slNumerals()
                    .foregroundStyle(SL.Ink.primary)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: SL.Space.s2)
                pageButton(.chevronLeft, label: "Earlier month", enabled: page < earliest) { monthPage = page + 1 }
                pageButton(.chevronRight, label: "Later month", enabled: page > 0) { monthPage = page - 1 }
            }
            .padding(.leading, SL.Space.s1)
            .frame(minHeight: SL.Space.hitMin)
            if report.logged == 0 {
                monthCard(report)
            } else {
                Button { sheet = .monthReport(report.month) } label: { monthCard(report) }
                    .buttonStyle(SLPressStyle(scale: 0.98))
                    .accessibilityHint("Opens the summary, with advice and the way to share it with your dietitian")
            }
        }
    }

    /// "December so far", "November", "November 2025"
    private func monthTitle(_ report: MonthReport) -> String {
        let calendar = Calendar.current
        let sameYear = calendar.component(.year, from: report.month) == calendar.component(.year, from: now)
        let name = report.month.formatted(sameYear ? .dateTime.month(.wide) : .dateTime.month(.wide).year())
        return report.isOngoing ? "\(name) so far" : name
    }

    private func monthCard(_ report: MonthReport) -> some View {
        let well = report.verdict == .doingWell
        let name = report.month.formatted(.dateTime.month(.wide))
        return VStack(alignment: .leading, spacing: SL.Space.s3) {
            if report.logged == 0 {
                Text(report.isOngoing ? "Nothing logged in \(name) yet." : "Nothing was logged in \(name).")
                    .slBody()
                    .foregroundStyle(SL.Ink.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
                        if well {
                            SLGlyph(name: .check, size: 13, fixed: true)
                                .foregroundStyle(SL.Signal.action)
                                .accessibilityHidden(true)
                        }
                        Text(report.headline)
                            .font(.sl(SL.TypeSize.lead, SL.Weight.semibold))
                            .foregroundStyle(well ? SL.Signal.action : SL.Ink.primary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Text(monthLine(report))
                        .slMeta()
                        .slNumerals()
                        .foregroundStyle(SL.Ink.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let averages = report.averages {
                    monthFigures(averages)
                }
                if let weight = report.weight {
                    Text("Weight \(MonthReport.weightSpan(weight, display: app.display))")
                        .slMeta()
                        .slNumerals()
                        .foregroundStyle(SL.Ink.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                SLHairline()
                HStack(spacing: SL.Space.s2) {
                    Image(systemName: "doc.text")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(SL.Ink.secondary)
                        .accessibilityHidden(true)
                    Text("Summary and advice for your dietitian")
                        .slBody(SL.Weight.semibold)
                        .foregroundStyle(SL.Ink.primary)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: SL.Space.s2)
                    SLGlyph(name: .chevronRight, size: 12, fixed: true)
                        .foregroundStyle(SL.Ink.tertiary)
                        .accessibilityHidden(true)
                }
            }
        }
        .padding(SL.Space.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .slListCard(radius: SL.Radius.xl)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    /// The first thing to look at, or what the verdict rests on.
    private func monthLine(_ report: MonthReport) -> String {
        let points = report.points
        guard let first = points.first else { return report.detail }
        let more = points.count - 1
        return more > 0 ? "\(first.text(display: app.display)) · \(more) more" : first.text(display: app.display)
    }

    /// "2,215 kcal · 156 g protein · 228 g carbs · 73 g fat", as four columns.
    private func monthFigures(_ averages: MacroAverages) -> some View {
        let figures: [(value: String, label: String)] = [
            (app.display.whole(Decimal(averages.calories.rounded())), "kcal"),
            ("\(app.display.whole(Decimal(averages.protein.rounded()))) g", "protein"),
            ("\(app.display.whole(Decimal(averages.carbs.rounded()))) g", "carbs"),
            ("\(app.display.whole(Decimal(averages.fat.rounded()))) g", "fat"),
        ]
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: SL.Space.s2))
            : AnyLayout(HStackLayout(alignment: .top, spacing: SL.Space.s3))
        return layout {
            ForEach(figures.indices, id: \.self) { index in
                VStack(alignment: .leading, spacing: 1) {
                    Text(figures[index].value)
                        .font(.sl(SL.TypeSize.body, SL.Weight.semibold))
                        .monospacedDigit()
                        .foregroundStyle(SL.Ink.primary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                    Text(figures[index].label)
                        .slMeta()
                        .foregroundStyle(SL.Ink.secondary)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("A day on average: " + figures.map { "\($0.value) \($0.label)" }.joined(separator: ", "))
    }

    private func pageButton(_ glyph: SLGlyph.Name, label: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button {
            withAnimation(.easeOut(duration: SL.Motion.duration(SL.Motion.fast, reduceMotion: reduceMotion))) { action() }
        } label: {
            SLGlyph(name: glyph, size: 13, fixed: true)
                .foregroundStyle(enabled ? SL.Ink.primary : SL.Ink.tertiary.opacity(0.5))
                .frame(width: 34, height: 34)
                .background(Circle().fill(SL.Surface.raised))
                .frame(width: SL.Space.hitMin, height: SL.Space.hitMin)
                .contentShape(Rectangle())
        }
        .buttonStyle(SLPressStyle(scale: 0.9))
        .disabled(!enabled)
        .accessibilityLabel(label)
    }

    /// "2,180 kcal a day" against the target, and what it was worked out from.
    private func weekSummary(_ past: NutritionHistory) -> some View {
        let complete = past.complete.count
        let partial = past.partial.count
        let target = past.calorieTarget
        let basis: String = {
            guard complete > 0 else {
                return partial > 0
                    ? "A day counts once it reaches half your goal."
                    : weekPage == 0 ? "Log a whole day to see your average." : "No food was logged these seven days."
            }
            var line = "Average of \(complete) complete \(complete == 1 ? "day" : "days")"
            if weekPage == 0 { line += " before today" }
            if let target { line += " · target\u{00A0}\(app.display.whole(Decimal(target)))\u{00A0}kcal" }
            return line
        }()
        let figure = Group {
            if let average = past.averageCalories {
                (Text(app.display.whole(Decimal(average.rounded())))
                    .font(.sl(SL.TypeSize.title, SL.Weight.bold))
                    .foregroundColor(SL.Ink.primary)
                 + Text(" kcal a day").font(.sl(SL.TypeSize.meta, SL.Weight.medium)).foregroundColor(SL.Ink.secondary))
                    .slNumerals()
            } else {
                Text(partial > 0 ? "\(partial) partly logged \(partial == 1 ? "day" : "days")"
                     : past.logged.isEmpty && weekPage > 0 ? "Nothing logged" : "No complete days yet")
                    .slBody(SL.Weight.semibold)
                    .foregroundStyle(SL.Ink.primary)
            }
        }
        let pill = Group {
            if let fit = past.averageFit, let average = past.averageCalories, let target { averagePill(fit, average: average, target: target) }
        }
        return VStack(alignment: .leading, spacing: 2) {
            // The verdict sits beside the average while both fit whole, and
            // goes under it at the largest sizes rather than cutting it off.
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
                    figure.lineLimit(1)
                    Spacer(minLength: SL.Space.s2)
                    pill
                }
                VStack(alignment: .leading, spacing: SL.Space.s1) {
                    figure.fixedSize(horizontal: false, vertical: true)
                    pill
                }
            }
            Text(basis)
                .slMeta()
                .slNumerals()
                .foregroundStyle(SL.Ink.secondary)
                .fixedSize(horizontal: false, vertical: true)
            if complete > 0, partial > 0 {
                Text("\(partial) partly logged \(partial == 1 ? "day" : "days") left out")
                    .slMeta()
                    .foregroundStyle(SL.Ink.tertiary)
            }
        }
        .accessibilityElement(children: .combine)
    }

    /// The average against the target, in words as well as colour.
    private func averagePill(_ fit: NutritionHistory.KcalFit, average: Double, target: Int) -> some View {
        let gap = app.display.whole(Decimal(abs(average - Double(target)).rounded()))
        let (text, ink, check): (String, Color, Bool) = {
            switch fit {
            case .onGoal: return ("On target", SL.Signal.action, true)
            case .over(let meaningful): return ("\(gap) over", meaningful ? SL.Signal.attention : SL.Ink.secondary, false)
            case .short(let meaningful): return ("\(gap) under", meaningful ? SL.Signal.attention : SL.Ink.secondary, false)
            default: return ("", SL.Ink.secondary, false)
            }
        }()
        return HStack(spacing: 3) {
            if check { SLGlyph(name: .check, size: 10, fixed: true) }
            Text(text).font(.sl(SL.TypeSize.micro, SL.Weight.semibold)).slNumerals()
        }
        .foregroundStyle(ink)
        .padding(.horizontal, SL.Space.s2)
        .frame(minHeight: 24)
        .background(Capsule().fill(ink.opacity(0.14)))
        .fixedSize()
    }

    private static let chartHeight: CGFloat = 64
    private static let chartLabel: CGFloat = 14
    /// How far the weekday under a bar may grow: three letters still fit a
    /// seventh of the card.
    private static let chartLabelScale: CGFloat = 1.6

    /// A bar a day against a dashed target line: lime on the goal, plain
    /// for a normal swing either way, amber only past a tenth of the goal.
    /// An outline is a partly logged day, a dash a day with nothing, the
    /// soft bar today so far. Each opens its day in the card on top.
    private func weekChart(_ days: [WeekDay], target: Int?) -> some View {
        let goal = Double(target ?? 0)
        let peak = max(goal * 1.25, days.map(\.summary.calories).max() ?? 0, 1)
        // The column's top padding, its label, the gap under it, then the bars.
        let lineY = SL.Space.s1 + Self.chartLabel + SL.Space.s1 + Self.chartHeight * (1 - goal / peak)
        return HStack(alignment: .bottom, spacing: 2) {
            ForEach(days) { weekColumn($0, peak: peak) }
        }
        .overlay(alignment: .topLeading) {
            if goal > 0 {
                Line()
                    .stroke(SL.Ink.secondary.opacity(0.6), style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
                    .frame(height: 1)
                    .offset(y: lineY)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
    }

    private struct Line: Shape {
        func path(in rect: CGRect) -> Path {
            Path { path in
                path.move(to: CGPoint(x: rect.minX, y: rect.midY))
                path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
            }
        }
    }

    private func weekColumn(_ item: WeekDay, peak: Double) -> some View {
        let isSelected = diaryDay == item.key
        let kcal = item.summary.calories
        let height = max(4, Self.chartHeight * min(1, kcal / peak))
        let look = barLook(item)
        return Button {
            withAnimation(.easeOut(duration: SL.Motion.base)) { diaryDay = item.key }
        } label: {
            VStack(spacing: SL.Space.s1) {
                Text(item.fit == .empty ? "–" : app.display.whole(Decimal(kcal)))
                    .font(.slFixed(10, SL.Weight.semibold))
                    .slNumerals()
                    .foregroundStyle(look.label)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .frame(height: Self.chartLabel)
                ZStack(alignment: .bottom) {
                    Color.clear
                    if item.fit == .empty {
                        Capsule().fill(SL.Ink.tertiary.opacity(0.6)).frame(width: 10, height: 2)
                    } else if item.fit == .partial {
                        RoundedRectangle(cornerRadius: 5, style: .continuous)
                            .strokeBorder(SL.Ink.secondary.opacity(0.7), style: StrokeStyle(lineWidth: 1.5, dash: [3, 2]))
                            .frame(width: 20, height: height)
                    } else {
                        RoundedRectangle(cornerRadius: 5, style: .continuous)
                            .fill(look.fill)
                            .frame(width: 20, height: height)
                    }
                }
                .frame(height: Self.chartHeight)
                VStack(spacing: 0) {
                    let weekday = Text(item.date.formatted(.dateTime.weekday(.abbreviated)))
                    // "Today" where it fits whole, its weekday where it
                    // doesn't; the highlight still says which day it is.
                    Group {
                        if item.isToday {
                            ViewThatFits(in: .horizontal) {
                                Text("Today")
                                weekday
                            }
                        } else {
                            weekday
                        }
                    }
                    // Seven columns share the card: past this size the labels
                    // would be cut to "…", so they stop growing here.
                    .font(.slCapped(SL.TypeSize.micro, isSelected ? SL.Weight.semibold : SL.Weight.medium, maxScale: Self.chartLabelScale))
                    .foregroundStyle(isSelected ? SL.Ink.primary : SL.Ink.secondary)
                    Text(item.date.formatted(.dateTime.day()))
                        .font(.slCapped(SL.TypeSize.micro, SL.Weight.regular, maxScale: Self.chartLabelScale))
                        .slNumerals()
                        .foregroundStyle(isSelected ? SL.Ink.primary : SL.Ink.tertiary)
                }
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            }
            .padding(.vertical, SL.Space.s1)
            .frame(maxWidth: .infinity)
            .background(
                RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous)
                    .fill(isSelected ? SL.Surface.raised2 : .clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(SLPressStyle(scale: 0.94))
        .accessibilityLabel(item.isToday ? "Today" : item.date.formatted(.dateTime.weekday(.wide).day().month(.wide)))
        .accessibilityValue(spokenFit(item))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private func barLook(_ item: WeekDay) -> (fill: Color, label: Color) {
        // Today is still being eaten: the hero's lime, faint, until it ends.
        // Today is still being eaten: white like the bar on top, lime once
        // it reaches the goal.
        if item.isToday { return (item.fit == .onGoal ? SL.Signal.action : SL.Ink.primary.opacity(0.4), SL.Ink.primary) }
        switch item.fit {
        case .onGoal: return (SL.Signal.action, SL.Ink.primary)
        case .over(let meaningful), .short(let meaningful):
            return meaningful ? (SL.Signal.attention, SL.Signal.attention) : (SL.Ink.secondary.opacity(0.55), SL.Ink.secondary)
        case .noGoal: return (SL.Ink.secondary.opacity(0.55), SL.Ink.secondary)
        case .partial, .empty: return (.clear, SL.Ink.tertiary)
        }
    }

    private func spokenFit(_ item: WeekDay) -> String {
        let kcal = app.display.whole(Decimal(item.summary.calories))
        let gap = item.summary.targets.map { app.display.whole(Decimal(abs(item.summary.calories - Double($0.calories)).rounded())) } ?? ""
        if item.isToday { return item.fit == .empty ? "Nothing logged yet" : "\(kcal) kcal so far" }
        switch item.fit {
        case .empty: return "Nothing logged"
        case .partial: return "\(kcal) kcal, partly logged, left out of the average"
        case .noGoal: return "\(kcal) kcal"
        case .onGoal: return "\(kcal) kcal, on your goal"
        case .over: return "\(kcal) kcal, \(gap) over your goal"
        case .short: return "\(kcal) kcal, \(gap) short of your goal"
        }
    }

    // MARK: - The week's macros

    /// Protein, carbs and fat over the same complete days as the average
    /// above: grams a day against the targets, in the hero's three columns,
    /// each with how it moved on the seven days before. Lime once an
    /// average is on target, as on the hero; amber only more than a fifth
    /// over.
    private func weekMacros(_ week: MacroWeek) -> some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: SL.Space.s3))
            : AnyLayout(HStackLayout(alignment: .top, spacing: SL.Space.s4))
        return VStack(alignment: .leading, spacing: SL.Space.s3) {
            SLHairline()
            layout {
                ForEach(week.rows) { row in
                    weekMacroColumn(row)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            if let change = week.calorieChange {
                Text(Self.changeLine(change))
                    .slMeta()
                    .slNumerals()
                    .foregroundStyle(SL.Ink.tertiary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    /// "Against the 7 days before: +120 kcal a day"
    private static func changeLine(_ change: Double) -> String {
        let text = MacroWeek.changeText(change, unit: "kcal")
        return text == "Same" ? "Against the 7 days before: the same kcal a day" : "Against the 7 days before: \(text) a day"
    }

    private func weekMacroColumn(_ row: MacroWeek.Row) -> some View {
        let average = app.display.whole(Decimal(row.average.rounded()))
        let target = app.display.whole(Decimal(row.target))
        let fill: Color = {
            switch row.fit {
            case .onTarget: return SL.Signal.action
            case .over(let meaningful): return meaningful ? SL.Signal.attention : SL.Ink.primary
            default: return SL.Ink.primary
            }
        }()
        return VStack(alignment: .leading, spacing: 4) {
            Text(row.macro.label)
                .slMeta()
                .foregroundStyle(SL.Ink.secondary)
                .lineLimit(1)
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text(average)
                    .font(.sl(SL.TypeSize.lead, SL.Weight.semibold))
                    .foregroundStyle(SL.Ink.primary)
                Text(row.target > 0 ? "/\(target) g" : "g")
                    .slMeta()
                    .foregroundStyle(SL.Ink.secondary)
            }
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            if row.target > 0 {
                SLBar(fraction: min(1, row.average / row.target), height: 4, fill: fill)
                    .padding(.top, 2)
            }
            if let change = row.change {
                Text(MacroWeek.changeText(change, unit: "g"))
                    .font(.sl(SL.TypeSize.micro, SL.Weight.semibold))
                    .slNumerals()
                    .foregroundStyle(SL.Ink.secondary)
                    .lineLimit(1)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spokenMacro(row))
    }

    private func spokenMacro(_ row: MacroWeek.Row) -> String {
        let average = app.display.whole(Decimal(row.average.rounded()))
        var words = row.target > 0
            ? "\(row.macro.label), \(average) of \(app.display.whole(Decimal(row.target))) grams a day"
            : "\(row.macro.label), \(average) grams a day"
        let gap = app.display.whole(Decimal(abs(row.average - row.target).rounded()))
        switch row.fit {
        case .onTarget: words += ", on target"
        case .over: words += ", \(gap) over target"
        case .under: words += ", \(gap) under target"
        case nil: break
        }
        if let change = row.change {
            let grams = Int(abs(change.rounded()))
            words += grams == 0 ? ", the same as the 7 days before"
                : ", \(grams) \(change > 0 ? "more" : "less") than the 7 days before"
        }
        return words
    }

    private func flagChip(_ text: String, ink: Color) -> some View {
        Text(text)
            .font(.sl(SL.TypeSize.micro, SL.Weight.semibold))
            .foregroundStyle(ink)
            .padding(.horizontal, SL.Space.s2)
            .padding(.vertical, 4)
            .background(Capsule().fill(ink.opacity(0.14)))
            .fixedSize()
    }

    // MARK: - The meals

    /// Opens Add food on this meal of the day on screen — at any hour, on
    /// any day. No meal closes.
    private func openAdd(_ meal: Meal) {
        now = Date()
        sheet = .add(meal)
    }

    /// The day's four meals, folded: what each came to and what was in it,
    /// with its own ⊕. A tap opens a meal to its items, each one tap from
    /// being changed.
    private var mealsSection: some View {
        let shownDay = shown
        return VStack(alignment: .leading, spacing: SL.Space.s2) {
            // Every earlier day, with the hour of each food, one tap away
            // from the meals it is a history of.
            HStack(alignment: .center, spacing: SL.Space.s2) {
                Text("Meals")
                    .slLead()
                    .foregroundStyle(SL.Ink.primary)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: SL.Space.s2)
                Button { sheet = .history } label: {
                    HStack(spacing: 6) {
                        SLGlyph(name: .clock, size: 13)
                        Text("History").slMeta(SL.Weight.semibold)
                        SLGlyph(name: .chevronRight, size: 11)
                    }
                    .foregroundStyle(SL.Ink.secondary)
                    .frame(minHeight: SL.Space.hitMin)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityHint("Every day you logged, with the time of each food")
            }
            .padding(.horizontal, SL.Space.s1)
            .padding(.vertical, -SL.Space.s2)
            VStack(spacing: 0) {
                ForEach(Array(shownDay.sections.enumerated()), id: \.element.id) { index, section in
                    if index > 0 { SLHairline() }
                    mealBlock(section)
                }
            }
            .slBorderBox()
            .slListCard(radius: SL.Radius.xl)
        }
    }

    private static func symbol(_ meal: Meal) -> String {
        switch meal {
        case .ontbijt: return "sunrise.fill"
        case .lunch: return "sun.max.fill"
        case .avondeten: return "moon.fill"
        default: return "carrot.fill"
        }
    }

    /// Opens a meal to its items, or folds it back to its one line.
    private func toggle(_ meal: Meal) {
        swiped = nil
        withAnimation(reduceMotion ? nil : .easeOut(duration: SL.Motion.base)) {
            if openMeals.contains(meal) { openMeals.remove(meal) } else { openMeals.insert(meal) }
        }
    }

    /// The meal's heading: its icon, name and how many foods, then what it
    /// came to. The names are one tap away, whole, rather than cut off here.
    private func mealHeading(_ section: MealSection, isOpen: Bool) -> some View {
        let protein = section.entries.reduce(0) { $0 + $1.protein }
        let count = section.entries.count
        return HStack(spacing: SL.Space.s3) {
            Image(systemName: Self.symbol(section.meal))
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(section.isEmpty ? SL.Ink.tertiary : SL.Ink.secondary)
                .frame(width: 22)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                // At the largest sizes the count goes under the name, so
                // "Lunch" is never broken in two to make room for it.
                let large = typeSize.isAccessibilitySize
                let layout = large
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: 1))
                    : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: SL.Space.s2))
                layout {
                    Text(section.title)
                        .slBody(SL.Weight.semibold)
                        .foregroundStyle(SL.Ink.primary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.75)
                    if count > 0 {
                        Text("\(count) \(count == 1 ? "food" : "foods")")
                            .slMeta()
                            .foregroundStyle(SL.Ink.tertiary)
                    }
                }
                Text(section.isEmpty
                     ? "Nothing logged"
                     : "\(app.display.kcal(Decimal(section.calories))) · \(app.display.whole(Decimal(protein))) g protein")
                    .slMeta()
                    .slNumerals()
                    .foregroundStyle(SL.Ink.secondary)
                    .lineLimit(large ? 3 : 1)
                    .minimumScaleFactor(0.85)
                    .fixedSize(horizontal: false, vertical: large)
            }
            Spacer(minLength: SL.Space.s2)
            if !section.isEmpty {
                Image(systemName: "chevron.down")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(isOpen ? SL.Ink.primary : SL.Ink.tertiary)
                    .rotationEffect(.degrees(isOpen ? 180 : 0))
                    .frame(width: 24, height: 24)
                    .background(Circle().fill(isOpen ? SL.Surface.raised2 : .clear))
                    .accessibilityHidden(true)
            }
        }
        .padding(.vertical, SL.Space.s2)
        .frame(minHeight: 56)
        .contentShape(Rectangle())
    }

    /// What the same meal held the day before, when today's is still empty:
    /// the way to eat the same breakfast again in one tap.
    private func yesterdays(_ meal: Meal) -> [NutritionEntry] {
        guard isToday, let before = history.days.first else { return [] }
        return before.summary.sections.first { $0.meal == meal }?.entries ?? []
    }

    private func repeatRow(_ section: MealSection, from entries: [NutritionEntry]) -> some View {
        let kcal = entries.reduce(0) { $0 + $1.calories }
        let large = typeSize.isAccessibilitySize
        let label = HStack(spacing: SL.Space.s2) {
            Image(systemName: "arrow.counterclockwise")
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(SL.Ink.secondary)
            Text("Same as yesterday")
                .foregroundStyle(SL.Ink.primary)
                .font(.sl(SL.TypeSize.meta, SL.Weight.semibold))
                .lineLimit(large ? 2 : 1)
                .fixedSize(horizontal: false, vertical: large)
                .layoutPriority(1)
        }
        let total = Text(app.display.kcal(Decimal(kcal)))
            .slMeta()
            .slNumerals()
            .foregroundStyle(SL.Ink.secondary)
            .lineLimit(1)
            .minimumScaleFactor(0.85)
        return Button { repeatYesterday(section, entries) } label: {
            // At the largest sizes the kcal goes under the words rather than
            // cutting them off.
            Group {
                if large {
                    VStack(alignment: .leading, spacing: 2) {
                        label
                        total
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, SL.Space.s1)
                } else {
                    HStack(spacing: SL.Space.s2) {
                        label
                        Spacer(minLength: SL.Space.s2)
                        total
                    }
                }
            }
            .foregroundStyle(SL.Signal.action)
            .padding(.leading, SL.Space.s4 + 22 + SL.Space.s3)
            .padding(.trailing, SL.Space.s4)
            .frame(minHeight: SL.Space.hitMin)
            .contentShape(Rectangle())
        }
        .buttonStyle(SLPressStyle(scale: 0.98))
        .padding(.bottom, SL.Space.s1)
        .accessibilityLabel("Log the same \(section.title.lowercased()) as yesterday: \(entries.map(\.name).joined(separator: ", ")), \(app.display.kcal(Decimal(kcal)))")
    }

    private func repeatYesterday(_ section: MealSection, _ entries: [NutritionEntry]) {
        let moment = Date()
        now = moment
        let stamp = Int(moment.timeIntervalSince1970 * 1000)
        let again = entries.enumerated().map { index, entry in
            FoodMemory.repeated(entry, on: moment, meal: section.meal, id: "food-\(stamp)-\(index)", loggedAt: moment)
        }
        addAll(again, to: section.title)
    }

    private func mealBlock(_ section: MealSection) -> some View {
        let isOpen = openMeals.contains(section.meal)
        let count = section.entries.count
        let before = section.isEmpty ? yesterdays(section.meal) : []
        return VStack(spacing: 0) {
            HStack(spacing: SL.Space.s2) {
                if section.isEmpty {
                    mealHeading(section, isOpen: false)
                        .accessibilityElement(children: .combine)
                } else {
                    Button { toggle(section.meal) } label: { mealHeading(section, isOpen: isOpen) }
                        .buttonStyle(SLPressStyle(scale: 0.98))
                        .accessibilityElement(children: .combine)
                        .accessibilityValue("\(count) \(count == 1 ? "food" : "foods")")
                        .accessibilityHint(isOpen ? "Hides its items" : "Shows its items")
                        .accessibilityAddTraits(isOpen ? .isSelected : [])
                }
                Button { openAdd(section.meal) } label: {
                    // Plain: Log food is the one lime button on this screen.
                    SLGlyph(name: .plus, size: 14, fixed: true)
                        .foregroundStyle(SL.Ink.primary)
                        .frame(width: 34, height: 34)
                        .background(Circle().fill(SL.Surface.raised2))
                        .frame(minWidth: SL.Space.hitMin, minHeight: SL.Space.hitMin)
                        .contentShape(Rectangle())
                }
                .buttonStyle(SLPressStyle(scale: 0.88, bounces: true))
                .accessibilityLabel("Add to \(section.title.lowercased())")
            }
            .padding(.leading, SL.Space.s4)
            .padding(.trailing, SL.Space.s2)

            if !before.isEmpty {
                repeatRow(section, from: before)
            }

            if isOpen {
                ForEach(section.entries) { entry in
                    row(entry, in: section)
                        .overlay(alignment: .top) { SLHairline().padding(.leading, SL.Space.s4) }
                }
                .transition(.opacity)
            }
        }
    }

    /// One logged item: when, what it was and which meal, and what it cost.
    /// Tapping it opens the item; a swipe offers to take it off the day.
    private func row(_ entry: NutritionEntry, in section: MealSection) -> some View {
        let isSwiped = swiped == entry.id

        return ZStack(alignment: .trailing) {
            Button { delete(entry) } label: {
                Text("Delete")
                    .slBody(SL.Weight.semibold)
                    .foregroundStyle(SL.Signal.loss)
                    .padding(.horizontal, SL.Space.s4)
                    .frame(maxHeight: .infinity)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .opacity(isSwiped ? 1 : 0)
            .accessibilityHidden(!isSwiped)

            // A plain row rather than a Button: a Button takes the whole
            // gesture, and a sideways drag across it would open the item
            // instead of offering to remove it.
            SLAdaptiveRow {
                Text(entry.loggedAt.map(Self.clock) ?? "")
                    .slBody(SL.Weight.semibold)
                    .slNumerals()
                    .foregroundStyle(SL.Ink.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .frame(width: typeSize.isAccessibilitySize ? nil : timeWidth, alignment: .leading)
            } main: {
                VStack(alignment: .leading, spacing: 3) {
                    Text(entry.name)
                        .slLead()
                        .slLineHeight(1.3, size: SL.TypeSize.lead)
                        .foregroundStyle(SL.Ink.primary)
                    Text(detail(entry, in: section).slUnbroken)
                        .slBody()
                        .slNumerals()
                        .foregroundStyle(SL.Ink.secondary)
                }
                .lineLimit(typeSize.isAccessibilitySize ? 4 : 2)
                .fixedSize(horizontal: false, vertical: true)
            } trailing: {
                (Text(app.display.whole(Decimal(entry.calories))).font(.sl(SL.TypeSize.lead, SL.Weight.semibold)).foregroundStyle(SL.Ink.primary)
                    + Text(" kcal").font(.sl(SL.TypeSize.meta, SL.Weight.regular)).foregroundStyle(SL.Ink.secondary))
                    .slNumerals()
                    .lineLimit(1)
                    .fixedSize()
            }
            .padding(.horizontal, SL.Space.s4)
            .padding(.vertical, SL.Space.s3)
            .frame(minHeight: 72)
            .background(SL.Surface.raised)
            .contentShape(Rectangle())
            .offset(x: isSwiped ? -Self.swipeReveal : 0)
            .onTapGesture { sheet = isSwiped ? nil : .edit(entry) }
        }
        .animation(
            .easeOut(duration: SL.Motion.duration(SL.Motion.fast, reduceMotion: reduceMotion)),
            value: isSwiped
        )
        // Beside the scroll view's own drag: only a sideways one is read, so
        // the day still scrolls under the finger.
        .simultaneousGesture(
            DragGesture(minimumDistance: 16)
                .onEnded { value in
                    guard abs(value.translation.width) > abs(value.translation.height) else { return }
                    swiped = value.translation.width < -24 ? entry.id : nil
                }
        )
        // A tap anywhere else puts a revealed row back.
        .onChange(of: sheet?.id) { _, _ in swiped = nil }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken(entry, in: section))
        .accessibilityHint("Double-tap to change the amount, meal or delete")
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { sheet = .edit(entry) }
        // A swipe is not reachable with VoiceOver, so the same delete is an
        // action on the row.
        .accessibilityAction(named: "Delete") { delete(entry) }
        // Holding a row keeps it as a favorite, or logs it again today.
        .contextMenu {
            Button {
                app.toggleFavorite(entry)
            } label: {
                Label(app.isFavorite(entry) ? "Remove from favorites" : "Add to favorites",
                      systemImage: app.isFavorite(entry) ? "star.slash" : "star")
            }
            Menu {
                ForEach(MealSection.headings.filter { $0.0 != section.meal }, id: \.1) { meal, title in
                    Button(title) { move(entry, to: meal) }
                }
            } label: {
                Label("Move to", systemImage: "arrow.left.arrow.right")
            }
            if entry.date != Schedule.dateKey(Date()) {
                Button {
                    let moment = Date()
                    now = moment
                    add(FoodMemory.repeated(entry, on: moment, meal: Meal.likely(at: moment)))
                } label: {
                    Label("Log again today", systemImage: "arrow.uturn.forward")
                }
            }
        }
        .accessibilityAction(named: app.isFavorite(entry) ? "Remove from favorites" : "Add to favorites") { app.toggleFavorite(entry) }
        .accessibilityActions {
            ForEach(MealSection.headings.filter { $0.0 != section.meal }, id: \.1) { meal, title in
                Button("Move to \(title.lowercased())") { move(entry, to: meal) }
            }
        }
    }

    private static let swipeReveal: CGFloat = 112

    /// 48 in the design; it has to grow with the text or "12:45" is cut.
    @ScaledMetric(relativeTo: .body) private var timeWidth: CGFloat = 48

    /// "12:45" — the hour it was logged, as the clock had it.
    private static func clock(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.dateFormat = "HH:mm"
        return formatter.string(from: date)
    }

    /// "100 g · 46 g protein"
    private func detail(_ entry: NutritionEntry, in section: MealSection) -> String {
        [
            entry.portion,
            "\(app.display.whole(Decimal(entry.protein))) g protein",
        ]
        .compactMap { $0 }
        .joined(separator: " · ")
    }

    private func spoken(_ entry: NutritionEntry, in section: MealSection) -> String {
        [
            entry.loggedAt.map { "logged at \(Self.clock($0))" },
            section.title,
            entry.name,
            entry.portion,
            app.display.kcal(Decimal(entry.calories)),
            "\(app.display.whole(Decimal(entry.protein))) grams of protein",
        ]
        .compactMap { $0 }
        .joined(separator: ", ")
    }

    // MARK: - Writing one entry

    /// Each of these touches one entry and nothing else in the account: the
    /// queue carries `upsertNutritionEntry` or `removeNutritionEntry` for that
    /// id, merged field by field at the far end.
    private func add(_ entry: NutritionEntry) {
        let entry = stamped(entry)
        Task { await app.log(food: entry) }
        SLSound.pop.play()
        logPulse += 1
        show("\(entry.name) added to \(mealName(entry).lowercased())") {
            Task { await app.removeFood(id: entry.id) }
        }
    }

    /// A meal scan's items, in one go, with one undo for all of them.
    private func addAll(_ entries: [NutritionEntry], to meal: String? = nil) {
        let entries = entries.map(stamped)
        guard !entries.isEmpty else { return }
        Task { for entry in entries { await app.log(food: entry) } }
        SLSound.pop.play()
        logPulse += 1
        let place = meal.map { " to \($0.lowercased())" } ?? ""
        show(entries.count == 1 ? "\(entries[0].name) added\(place)" : "\(entries.count) foods added\(place)") {
            Task { for entry in entries { await app.removeFood(id: entry.id) } }
        }
    }

    /// An item added to an earlier day says it was eaten at its meal's usual
    /// time there, not at the hour it was typed in.
    private func stamped(_ entry: NutritionEntry) -> NutritionEntry {
        guard entry.date != Schedule.dateKey(Date()), entry.date == Schedule.dateKey(selectedDate) else { return entry }
        let meal = Meal(rawValue: entry.meal) ?? .snack
        return NutritionEntry(
            id: entry.id, date: entry.date, meal: entry.meal, name: entry.name,
            calories: entry.calories, protein: entry.protein, carbs: entry.carbs, fat: entry.fat,
            amount: entry.amount, unit: entry.unit, loggedAt: meal.moment(on: selectedDate)
        )
    }

    private func save(_ changed: NutritionEntry, was previous: NutritionEntry) {
        guard changed != previous else { return }
        Task { await app.log(food: changed) }
        show("\(changed.name) updated") {
            Task { await app.log(food: previous) }
        }
    }

    /// The same item under another meal: nothing is deleted or typed again.
    private func move(_ entry: NutritionEntry, to meal: Meal) {
        let moved = NutritionEntry(
            id: entry.id, date: entry.date, meal: meal.rawValue, name: entry.name,
            calories: entry.calories, protein: entry.protein, carbs: entry.carbs, fat: entry.fat,
            amount: entry.amount, unit: entry.unit, loggedAt: entry.loggedAt
        )
        Task { await app.log(food: moved) }
        show("\(entry.name) moved to \(MealSection.title(of: meal).lowercased())") {
            Task { await app.log(food: entry) }
        }
    }

    private func delete(_ entry: NutritionEntry) {
        swiped = nil
        Task { await app.removeFood(id: entry.id) }
        show("\(entry.name) deleted") {
            Task { await app.log(food: entry) }
        }
    }

    private func mealName(_ entry: NutritionEntry) -> String {
        Meal(rawValue: entry.meal)?.label ?? "Snacks"
    }

    private func show(_ message: String, undo: (() -> Void)?) {
        toast = Toast(message: message, undo: undo.map { action in
            { action(); toast = nil }
        })
        AccessibilityNotification.Announcement(message).post()
    }
}
