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

        var id: String {
            switch self {
            case .add(let meal): return "add-\(meal.rawValue)"
            case .edit(let entry): return "edit-\(entry.id)"
            case .targets: return "targets"
            case .plan: return "plan"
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
        return history.days.first { $0.id == diaryDay }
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
    /// passed with nothing logged says so here, with the way to log it; and
    /// while reminders are off, the app offers them once.
    @ViewBuilder
    private var mealNudge: some View {
        if isToday, let missing = MealWindow.missing(entries: app.nutritionEntries, now: now) {
            HStack(spacing: SL.Space.s3) {
                Image(systemName: "bell.badge.fill")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(SL.Signal.attention)
                    .frame(width: 36, height: 36)
                    .background(Circle().fill(SL.Signal.attention.opacity(0.14)))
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
                        .foregroundStyle(SL.Signal.onAction)
                        .padding(.horizontal, SL.Space.s4)
                        .frame(minHeight: 36)
                        .background(Capsule().fill(SL.Signal.action))
                }
                .buttonStyle(SLPressStyle(scale: 0.94))
                .accessibilityLabel("Log \(missing.label.lowercased())")
            }
            .padding(SL.Space.s3)
            .background(RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous).fill(SL.Surface.raised))
            .overlay(RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous).strokeBorder(SL.Signal.attention.opacity(0.35), lineWidth: 1))
            .accessibilityElement(children: .contain)
        } else if isToday, !mealReminders, !remindersOffered {
            HStack(alignment: .top, spacing: SL.Space.s3) {
                Image(systemName: "bell.fill")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(SL.Signal.action)
                    .frame(width: 36, height: 36)
                    .background(Circle().fill(SL.Signal.actionTint))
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
                                .foregroundStyle(SL.Signal.onAction)
                                .padding(.horizontal, SL.Space.s4)
                                .frame(minHeight: 36)
                                .background(Capsule().fill(SL.Signal.action))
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
            .padding(SL.Space.s3)
            .background(RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous).fill(SL.Surface.raised))
        }
    }

    /// Weight, goal and whether the eating fits it: where people look for it.
    /// Read again whenever the plan sheet closes.
    @State private var planRevision = 0
    private var planCard: some View {
        let _ = planRevision
        return NutritionPlanCard(
            plan: NutritionPlan.make(app: app, goal: GoalPreference.goal, profile: BodyProfilePreference.profile),
            onOpen: { sheet = .plan }
        )
    }

    var body: some View {
        ScrollView {
            // 24 between sections, 8 from a section's head to its card.
            VStack(alignment: .leading, spacing: SL.Space.s6) {
                // The day, then the week it sits in, then what it was made
                // of and ideas for what is still missing — Training's order:
                // today's card first, the week's card under it.
                hero
                // Erased: the phone's Debug stack is 1 MB, and this screen's
                // type grows with every block (`iphone-debug-stack-overflow`).
                AnyView(daysCard)
                mealNudge
                mealsSection
                ideasSection
                planCard
            }
            .padding(.horizontal, SL.Space.gutterSession)
            .padding(.top, SL.Metric.tabContentTop)
            .padding(.bottom, SL.Space.s6)
        }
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
            #endif
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { now = Date() }
        }
    }

    // MARK: - What is left

    /// Over the target there is nothing left to eat: the card says by how much
    /// it was passed, in amber. Without a target there is nothing to count
    /// down from, so the loud number is what the day has come to.
    private var over: Double {
        guard shown.hasTarget, let target = shown.targets?.calories else { return 0 }
        return max(0, shown.calories - Double(target))
    }

    /// Where the day on screen stands against its kcal goal. Within 100 kcal
    /// of it, either way, is on it — the strip and the week count read it the
    /// same way. Today is still being eaten, so it is never short.
    private enum KcalFit { case noGoal, open, reached, over, short }

    private var kcalFit: KcalFit {
        guard shown.hasTarget, let target = shown.targets?.calories else { return .noGoal }
        let gap = shown.calories - Double(target)
        if gap > NutritionHistory.calorieBand { return .over }
        if gap >= -NutritionHistory.calorieBand { return .reached }
        return isToday ? .open : .short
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
        switch kcalFit {
        case .noGoal: return "Set a daily goal"
        case .over: return "\(app.display.whole(Decimal(over))) kcal over"
        case .short: return "\(left) kcal short"
        case .open: return "\(left) kcal left"
        case .reached:
            // Within 100 of the goal; the big number above says by how much.
            return isToday && shown.remaining > 0 ? "\(left) kcal left" : "Goal reached"
        }
    }

    /// Lime while the goal is in reach or reached, amber over it, plain when
    /// a day ended short of it.
    private var leftInk: Color {
        switch kcalFit {
        case .over: return SL.Signal.attention
        case .short, .noGoal: return SL.Ink.secondary
        case .open, .reached: return SL.Signal.action
        }
    }

    private var proteinLine: String? {
        guard proteinTarget > 0 else { return nil }
        if proteinMet { return "Protein goal hit" }
        let left = app.display.whole(Decimal(max(0, proteinTarget - proteinEaten)))
        return isToday ? "\(left) g protein to go" : "\(left) g protein short"
    }

    /// The day against its goal, as people read a fuel gauge: what was eaten
    /// over the goal ("1,240 / 3,100 kcal"), the bar between them, and what
    /// is left under it. Protein is the goal the day is won by — the ring
    /// beside the number fills toward it, and meeting it lights the card.
    private var hero: some View {
        let target = Double(shown.targets?.calories ?? 0)
        let eaten = shown.calories
        let fit = kcalFit
        let isOver = fit == .over
        return VStack(alignment: .leading, spacing: 0) {
            heroEyebrow

            HStack(alignment: .center, spacing: SL.Space.s3) {
                Button { sheet = .targets } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(app.display.whole(Decimal(eaten)))
                            .font(.slCapped(52, SL.Weight.bold, maxScale: 1.2, relativeTo: .largeTitle))
                            .tracking(-1.5)
                            .monospacedDigit()
                            .foregroundStyle(isOver ? SL.Signal.attention : SL.Ink.primary)
                            .contentTransition(.numericText(value: eaten))
                            .lineLimit(1)
                            .minimumScaleFactor(0.6)
                        Text(shown.hasTarget ? "/ \(app.display.whole(Decimal(target))) kcal" : "kcal eaten")
                            .slLead(SL.Weight.medium)
                            .slNumerals()
                            .foregroundStyle(SL.Ink.secondary)
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .animation(reduceMotion ? nil : .snappy, value: eaten)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(shown.hasTarget
                    ? "\(app.display.whole(Decimal(eaten))) of \(app.display.kcal(Decimal(target))) eaten. \(leftLine)."
                    : "\(app.display.kcal(Decimal(eaten))) eaten. \(leftLine).")
                .accessibilityHint("Opens your daily targets")

                if proteinTarget > 0 { proteinRing }
            }
            .padding(.top, SL.Space.s1)

            if shown.hasTarget {
                SLBar(fraction: shown.consumed, height: 8,
                      fill: isOver ? SL.Signal.attention : fit == .short ? SL.Ink.secondary : SL.Signal.action)
                    .padding(.top, SL.Space.s3)
            }

            HStack(spacing: SL.Space.s2) {
                Text(leftLine)
                    .slBody(SL.Weight.semibold)
                    .slNumerals()
                    .foregroundStyle(leftInk)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Spacer(minLength: SL.Space.s2)
                if let proteinLine {
                    HStack(spacing: 4) {
                        if proteinMet { SLGlyph(name: .check, size: 12) }
                        Text(proteinLine).slMeta(SL.Weight.semibold).slNumerals().lineLimit(1)
                    }
                    .foregroundStyle(proteinMet ? SL.Signal.action : SL.Ink.secondary)
                }
            }
            .padding(.top, SL.Space.s2)
            .accessibilityElement(children: .combine)

            Rectangle()
                .fill(proteinMet ? SL.Signal.action.opacity(0.18) : SL.Surface.hairline)
                .frame(height: SL.Metric.border)
                .padding(.horizontal, -SL.Space.s5)
                .padding(.vertical, SL.Space.s5)

            macroRow

            Button {
                // The clock is read again as the sheet opens: a screen left
                // open since breakfast must not log lunch as breakfast, or on
                // yesterday's date.
                let moment = Date()
                now = moment
                sheet = .add(heroMeal)
            } label: {
                HStack(spacing: 10) {
                    SLGlyph(name: .plus, size: 16)
                    Text(heroAction)
                }
            }
            .buttonStyle(SLPrimaryButtonStyle())
            .padding(.top, SL.Space.s5)
            .accessibilityHint("Opens on \(heroMeal.spoken)")
        }
        .padding(SL.Space.s5)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            ZStack {
                SL.Surface.raised
                RadialGradient(colors: [SL.Signal.action.opacity(proteinMet ? 0.24 : 0.1), .clear],
                               center: .topTrailing, startRadius: 0, endRadius: proteinMet ? 380 : 280)
            }
        )
        .clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 28, style: .continuous)
                .strokeBorder(proteinMet ? SL.Signal.action.opacity(0.45) : SL.Surface.hairlineStrong.opacity(0.6), lineWidth: SL.Metric.border)
        )
        .shadow(color: proteinMet ? SL.Signal.action.opacity(0.14) : .clear, radius: 24)
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.4), value: proteinMet)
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

    /// Which day the card is about, and the way back to today from another.
    private var heroEyebrow: some View {
        HStack(spacing: SL.Space.s2) {
            Text(isToday ? "TODAY" : selectedDate.formatted(.dateTime.weekday(.wide).day().month(.abbreviated)).uppercased())
                .font(.sl(SL.TypeSize.micro, SL.Weight.semibold))
                .tracking(SL.TypeSize.micro * 0.08)
                .foregroundStyle(SL.Ink.secondary)
                .lineLimit(1)
            if let past = shownPast, past.onTarget {
                flagChip("On target", ink: SL.Signal.recovery)
            }
            Spacer(minLength: 0)
            if !isToday {
                Button {
                    withAnimation(.easeOut(duration: SL.Motion.base)) { diaryDay = nil }
                } label: {
                    HStack(spacing: 2) {
                        Text("Back to today")
                        SLGlyph(name: .chevronRight, size: 11, fixed: true)
                    }
                    .font(.sl(SL.TypeSize.meta, SL.Weight.semibold))
                    .foregroundStyle(SL.Signal.action)
                    .frame(minHeight: 32)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .frame(minHeight: 32)
    }

    /// Today: the meal the clock suggests. Another day: its first empty
    /// meal, since that is most likely what was forgotten.
    private var heroMeal: Meal {
        if isToday { return likely == .preWorkout ? .snack : likely }
        return shown.sections.first(where: \.isEmpty)?.meal ?? .snack
    }

    private var heroAction: String {
        guard isToday else {
            return "Add to \(selectedDate.formatted(.dateTime.weekday(.wide)))"
        }
        // "Log lunch" until lunch has something in it; then what the tap
        // does is add to it.
        return day.sections.first { $0.meal == heroMeal }?.isEmpty == false
            ? "Add to \(heroMeal.spoken)" : "Log \(heroMeal.spoken)"
    }

    /// Protein against its target, as a ring where Training keeps Tally: the
    /// one number the day is won by. Full, it turns into a check.
    private var proteinRing: some View {
        let fraction = min(1, proteinEaten / max(proteinTarget, 1))
        return ZStack {
            Circle().stroke(SL.Signal.action.opacity(0.14), lineWidth: 6)
            Circle()
                .trim(from: 0, to: fraction)
                .stroke(SL.Signal.action, style: StrokeStyle(lineWidth: 6, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .animation(reduceMotion ? nil : .spring(response: 0.8, dampingFraction: 0.8).delay(0.2), value: fraction)
            if proteinMet {
                SLGlyph(name: .check, size: 20, fixed: true)
                    .foregroundStyle(SL.Signal.action)
                    .transition(.scale(scale: 0.3).combined(with: .opacity))
            } else {
                VStack(spacing: 0) {
                    Text("\(Int((fraction * 100).rounded()))%")
                        .font(.slFixed(14, SL.Weight.bold))
                        .monospacedDigit()
                        .foregroundStyle(SL.Ink.primary)
                    Text("protein")
                        .font(.slFixed(9, SL.Weight.medium))
                        .foregroundStyle(SL.Ink.secondary)
                }
            }
        }
        .frame(width: 60, height: 60)
        .keyframeAnimator(initialValue: 1.0, trigger: proteinPops) { ring, scale in
            ring.scaleEffect(scale)
        } keyframes: { _ in
            SpringKeyframe(1.18, duration: 0.18)
            SpringKeyframe(1.0, duration: 0.4, spring: .bouncy)
        }
        .accessibilityElement()
        .accessibilityLabel(proteinMet ? "Protein goal hit" : "\(Int((fraction * 100).rounded())) percent of your protein")
    }

    /// The macros as Training's stat row: a number over a word, a thin bar
    /// under each against its target, hairlines between.
    private var macroRow: some View {
        HStack(alignment: .top, spacing: 0) {
            ForEach(Array(Macro.allCases.enumerated()), id: \.element) { index, macro in
                let total = shown.total(of: macro)
                let target = shown.target(for: macro)
                let isOver = target > 0 && total > target
                HStack(spacing: 0) {
                    if index > 0 {
                        Rectangle().fill(SL.Surface.hairline).frame(width: SL.Metric.border, height: 46)
                            .padding(.trailing, SL.Space.s4)
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(alignment: .firstTextBaseline, spacing: 1) {
                            Text(app.display.whole(Decimal(total)))
                                .font(.sl(SL.TypeSize.title, SL.Weight.semibold))
                                .foregroundStyle(isOver ? SL.Signal.attention : SL.Ink.primary)
                                .contentTransition(.numericText(value: total))
                            Text(target > 0 ? "/\(app.display.whole(Decimal(target))) g" : " g")
                                .slMeta()
                                .foregroundStyle(SL.Ink.secondary)
                        }
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.75)
                        Text(macro.label.lowercased())
                            .slMeta()
                            .foregroundStyle(SL.Ink.secondary)
                        if target > 0 {
                            SLBar(fraction: shown.fraction(of: macro), height: 4,
                                  fill: isOver ? SL.Signal.attention : SL.Signal.action.opacity([1, 0.6, 0.4][min(index, 2)]))
                                .padding(.trailing, SL.Space.s3)
                        }
                    }
                    Spacer(minLength: 0)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(target > 0
                    ? "\(macro.label), \(app.display.whole(Decimal(total))) of \(app.display.whole(Decimal(target))) grams"
                    : "\(macro.label), \(app.display.whole(Decimal(total))) grams")
            }
        }
        .animation(reduceMotion ? nil : .snappy, value: shown.calories)
    }

    // MARK: - Quick adds

    /// Everyday foods with their photo, one tap to log at the meal the clock
    /// suggests. Protein-dense ones lead while protein is what is missing,
    /// and the head says how much is.
    private var ideasSection: some View {
        let proteinLeft = max(0, proteinTarget - proteinEaten)
        let ideas = FoodIdeas.ordered(proteinLeft: proteinLeft)
        let favorites = app.foodFavorites
        return VStack(alignment: .leading, spacing: SL.Space.s2) {
            // The card already says what protein is missing; the head says
            // what these are for.
            SLSectionHead(title: "Quick adds", meta: !favorites.isEmpty ? "favorites first" : proteinLeft > 0 ? "high protein first" : nil)
            // Two short rows rather than one row of tall cards: a quick add
            // is one tap, and should look like one — not like a recipe.
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHGrid(rows: [GridItem(.fixed(56), spacing: SL.Space.s2), GridItem(.fixed(56))], spacing: SL.Space.s2) {
                    ForEach(favorites) { favorite in
                        quickPill(
                            id: "fav-\(favorite.id)", name: favorite.name,
                            detail: "\(app.display.whole(Decimal(favorite.protein))) g protein · \(app.display.whole(Decimal(favorite.calories)))",
                            art: AnyView(Image(systemName: "star.fill")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(SL.Signal.action)
                                .frame(width: 36, height: 36)
                                .background(Circle().fill(SL.Signal.actionTint)))
                        ) { moment in
                            favorite.entry(id: "food-\(Int(moment.timeIntervalSince1970 * 1000))", on: addDate, meal: Meal.likely(at: moment))
                        }
                    }
                    ForEach(ideas) { idea in
                        quickPill(
                            id: idea.id, name: idea.name,
                            detail: "\(app.display.whole(Decimal(idea.protein))) g protein · \(app.display.whole(Decimal(idea.calories)))",
                            art: AnyView(SLFoodPhoto(source: .asset(idea.imageName), cornerRadius: 18)
                                .saturation(0.7)
                                .frame(width: 36, height: 36)
                                .clipShape(Circle())
                                .overlay(Circle().strokeBorder(SL.Surface.hairlineStrong, lineWidth: 1)))
                        ) { moment in
                            idea.entry(id: "food-\(Int(moment.timeIntervalSince1970 * 1000))", date: addDate, meal: Meal.likely(at: moment))
                        }
                    }
                }
                .padding(.horizontal, SL.Space.gutterSession)
            }
            .padding(.horizontal, -SL.Space.gutterSession)
        }
    }

    /// A quick add in one line: a small photo, the name and what it brings,
    /// and the add — which turns into a check for a moment once tapped.
    private func quickPill(id: String, name: String, detail: String, art: AnyView, entry: @escaping (Date) -> NutritionEntry) -> some View {
        let justAdded = addedIdea == id
        return Button {
            let moment = Date()
            now = moment
            add(entry(moment))
            addedIdea = id
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(1.4))
                if addedIdea == id { withAnimation(.easeOut(duration: 0.2)) { addedIdea = nil } }
            }
        } label: {
            HStack(spacing: SL.Space.s3) {
                art
                VStack(alignment: .leading, spacing: 1) {
                    Text(name)
                        .slBody(SL.Weight.semibold)
                        .foregroundStyle(SL.Ink.primary)
                        .lineLimit(1)
                    Text(detail)
                        .font(.sl(SL.TypeSize.micro, SL.Weight.regular))
                        .monospacedDigit()
                        .foregroundStyle(SL.Ink.secondary)
                        .lineLimit(1)
                }
                Spacer(minLength: SL.Space.s1)
                SLGlyph(name: justAdded ? .check : .plus, size: 12, fixed: true)
                    .foregroundStyle(justAdded ? SL.Signal.onAction : SL.Signal.action)
                    .frame(width: 28, height: 28)
                    .background(Circle().fill(justAdded ? SL.Signal.action : SL.Surface.raised2))
                    .contentTransition(.symbolEffect(.replace))
            }
            .padding(.leading, 10)
            .padding(.trailing, SL.Space.s2)
            .frame(width: 250, height: 56)
            .background(RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous).fill(SL.Surface.raised))
            .overlay(
                RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous)
                    .strokeBorder(justAdded ? SL.Signal.action.opacity(0.5) : SL.Surface.hairline, lineWidth: SL.Metric.border)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(SLPressStyle())
        .sensoryFeedback(.success, trigger: justAdded) { _, now in now }
        .animation(reduceMotion ? nil : .spring(response: 0.3, dampingFraction: 0.7), value: justAdded)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(name), \(detail)")
        .accessibilityHint(isToday ? "Adds it to \(likely.spoken)" : "Adds it to \(likely.spoken) on this day")
    }

    // MARK: - The days

    private var history: NutritionHistory { app.nutritionHistory(days: Self.daysBack, before: now) }

    /// The week under the day, as Training has it: how this week went so
    /// far, then five weeks of days to open, today on the right.
    private var daysCard: some View {
        VStack(alignment: .leading, spacing: SL.Space.s3) {
            weekOverline
            dayStrip
        }
        .padding(.horizontal, SL.Space.s5)
        .padding(.top, SL.Space.s4)
        .padding(.bottom, SL.Space.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(SL.Surface.raised)
        .clipShape(RoundedRectangle(cornerRadius: SL.Radius.xl, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: SL.Radius.xl, style: .continuous)
                .strokeBorder(SL.Surface.hairline, lineWidth: SL.Metric.border)
        )
        .accessibilityElement(children: .contain)
    }

    /// "This week · 2 of 3 on target": the days of this week before today,
    /// Monday first like Training's week. Today is still being eaten, so it
    /// is not counted yet. Without targets there is no target to be on, so
    /// it counts the days logged instead.
    private var weekOverline: some View {
        let today = Calendar.current.startOfDay(for: now)
        let keys = Set(Schedule.mondayFirstWeek(containing: now).filter { $0 < today }.map { Schedule.dateKey($0) })
        let past = history.days.filter { keys.contains($0.id) }
        // On target is the kcal goal, as the strip's numbers show it and the
        // fortnight line counts it.
        let counted = app.targets == nil ? past.filter(\.isLogged).count : past.filter(Self.onKcalGoal).count
        let text = past.isEmpty ? "This week"
            : app.targets == nil ? "This week · \(counted) of \(past.count) logged"
            : "This week · \(counted) of \(past.count) on target"
        return SLOverline(text: text, color: !past.isEmpty && counted == past.count ? SL.Signal.action : SL.Ink.secondary)
            .accessibilityLabel(text)
    }

    private static func onKcalGoal(_ day: NutritionHistory.Day) -> Bool {
        day.isLogged && day.summary.hasTarget
            && !day.flags.contains(.overCalories) && !day.flags.contains(.underCalories)
    }

    /// What a day came to: its kcal under the date, and under that a small
    /// gauge, the hero's bar in miniature. Full and lime when the day landed
    /// within 100 kcal of the goal, full and amber when it went more than
    /// 100 over, part-filled and grey when it fell more than 100 short — how
    /// far it got. Lime is kept for the days that made it, so a good week
    /// reads as a row of lime and a bad day stands out of it. Today is still
    /// being eaten, so its gauge only fills, in white. A dash when nothing
    /// was logged.
    private func dayKcal(_ summary: NutritionDay, flags: [NutritionHistory.Flag], isToday: Bool) -> DayKcal {
        guard !summary.entries.isEmpty else { return DayKcal(text: "–", ink: SL.Ink.tertiary, spoken: "Nothing logged") }
        let text = app.display.whole(Decimal(summary.calories))
        guard summary.hasTarget, let target = summary.targets?.calories, target > 0 else {
            return DayKcal(text: text, ink: SL.Ink.secondary, spoken: "\(text) kcal")
        }
        let reached = min(1, summary.calories / Double(target))
        if isToday {
            return DayKcal(text: text, ink: SL.Ink.primary, spoken: "\(text) kcal so far", fill: reached, gauge: SL.Ink.primary.opacity(0.75))
        }
        let gap = app.display.whole(Decimal(abs(summary.calories - Double(target)).rounded()))
        if flags.contains(.overCalories) {
            return DayKcal(text: text, ink: SL.Signal.attention, spoken: "\(text) kcal, \(gap) over your goal", fill: 1, gauge: SL.Signal.attention)
        }
        if flags.contains(.underCalories) {
            return DayKcal(text: text, ink: SL.Ink.secondary, spoken: "\(text) kcal, \(gap) short of your goal", fill: reached, gauge: SL.Ink.secondary)
        }
        return DayKcal(text: text, ink: SL.Ink.primary, spoken: "\(text) kcal, on your goal", fill: 1, gauge: SL.Signal.action)
    }

    private struct DayKcal {
        let text: String
        let ink: Color
        let spoken: String
        /// How full the gauge under the number is, 0…1.
        var fill: Double = 0
        /// Its colour; nil leaves the gauge out.
        var gauge: Color? = nil
    }

    /// Five weeks and today, today on the right: the weekday, the date, and
    /// what the day came to. Every day opens, and every day can be added to
    /// and corrected. It runs to the card's edges, so the days scroll under
    /// them.
    private var dayStrip: some View {
        let inset = SL.Space.s5
        let past = Array(history.days.reversed())
        return ScrollViewReader { reader in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: SL.Space.s1) {
                    ForEach(past) { day in
                        dayChip(date: day.date, key: day.id,
                                kcal: dayKcal(day.summary, flags: day.flags, isToday: false),
                                logged: day.isLogged)
                    }
                    dayChip(date: now, key: nil, kcal: dayKcal(day, flags: [], isToday: true), logged: !day.entries.isEmpty)
                    // The scroll lands on this, so today keeps the card's
                    // inset beside it instead of touching the edge.
                    Color.clear
                        .frame(width: inset - SL.Space.s1, height: 1)
                        .id("today")
                }
                .padding(.leading, inset)
            }
            .padding(.horizontal, -inset)
            .onAppear {
                reader.scrollTo("today", anchor: .trailing)
                #if DEBUG
                // `-SetlineFoodDay 2` opens the screen on the day before yesterday.
                let arguments = ProcessInfo.processInfo.arguments
                if let flag = arguments.firstIndex(of: "-SetlineFoodDay"), arguments.indices.contains(flag + 1),
                   let back = Int(arguments[flag + 1]), history.days.indices.contains(back - 1) {
                    diaryDay = history.days[back - 1].id
                }
                #endif
            }
            .onChange(of: diaryDay) { _, key in
                guard key == nil else { return }
                withAnimation(.easeOut(duration: SL.Motion.base)) { reader.scrollTo("today", anchor: .trailing) }
            }
        }
    }

    private func dayChip(date: Date, key: String?, kcal: DayKcal, logged: Bool) -> some View {
        let isSelected = diaryDay == key
        return Button {
            withAnimation(.easeOut(duration: SL.Motion.base)) { diaryDay = key }
        } label: {
            VStack(spacing: 3) {
                Text(key == nil ? "Today" : date.formatted(.dateTime.weekday(.abbreviated)))
                    .font(.sl(SL.TypeSize.micro, SL.Weight.medium))
                    .foregroundStyle(isSelected ? SL.Ink.primary : SL.Ink.secondary)
                    .lineLimit(1)
                Text(date.formatted(.dateTime.day()))
                    .font(.sl(SL.TypeSize.lead, SL.Weight.semibold))
                    .slNumerals()
                    .foregroundStyle(isSelected ? SL.Ink.primary : logged ? SL.Ink.primary : SL.Ink.secondary)
                Text(kcal.text)
                    .font(.slFixed(11, SL.Weight.semibold))
                    .slNumerals()
                    .foregroundStyle(kcal.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                dayGauge(kcal)
                    .padding(.top, 2)
            }
            .padding(.horizontal, 2)
            .frame(width: key == nil ? 52 : 46, height: 76)
            .background(
                RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous)
                    .fill(isSelected ? SL.Surface.raised2 : .clear)
            )
            .overlay(
                RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous)
                    .strokeBorder(isSelected ? SL.Surface.hairlineStrong : .clear, lineWidth: 1)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(SLPressStyle(scale: 0.94))
        .accessibilityLabel(key == nil ? "Today" : date.formatted(.dateTime.weekday(.wide).day().month(.wide)))
        .accessibilityValue(kcal.spoken)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    /// The day's gauge: a short track and how far the day filled it.
    private func dayGauge(_ kcal: DayKcal) -> some View {
        let width: CGFloat = 26
        return ZStack(alignment: .leading) {
            Capsule().fill(kcal.gauge == nil ? Color.clear : Color.white.opacity(0.08))
            Capsule()
                .fill(kcal.gauge ?? .clear)
                .frame(width: kcal.fill > 0 ? max(3, width * kcal.fill) : 0)
        }
        .frame(width: width, height: 3)
        .accessibilityHidden(true)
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
        let count = shownDay.entries.count
        return VStack(alignment: .leading, spacing: SL.Space.s2) {
            SLSectionHead(title: "Meals", meta: count == 0 ? nil : "\(count) \(count == 1 ? "item" : "items")")
            VStack(spacing: 0) {
                ForEach(Array(shownDay.sections.enumerated()), id: \.element.id) { index, section in
                    if index > 0 { SLHairline() }
                    mealBlock(section)
                }
            }
            .slBorderBox()
            .slListCard()
            if !history.logged.isEmpty { stretchLine }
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

    /// The meal's heading: its icon, name and totals, and while it is folded
    /// a line of what was in it. A meal with items opens with a tap.
    private func mealHeading(_ section: MealSection, isOpen: Bool) -> some View {
        let protein = section.entries.reduce(0) { $0 + $1.protein }
        return HStack(spacing: SL.Space.s3) {
            Image(systemName: Self.symbol(section.meal))
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(section.isEmpty ? SL.Ink.tertiary : SL.Signal.action)
                .frame(width: 34, height: 34)
                .background(Circle().fill(section.isEmpty ? SL.Surface.raised2 : SL.Signal.actionTint))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(section.title)
                    .slBody(SL.Weight.semibold)
                    .foregroundStyle(SL.Ink.primary)
                Text(section.isEmpty
                     ? "Nothing logged"
                     : "\(app.display.kcal(Decimal(section.calories))) · \(app.display.whole(Decimal(protein))) g protein")
                    .slMeta()
                    .slNumerals()
                    .foregroundStyle(SL.Ink.secondary)
                    .lineLimit(1)
                if !section.isEmpty, !isOpen {
                    Text(section.entries.map(\.name).joined(separator: ", "))
                        .slMeta()
                        .foregroundStyle(SL.Ink.tertiary)
                        .lineLimit(1)
                        .transition(.opacity)
                }
            }
            Spacer(minLength: SL.Space.s2)
            if !section.isEmpty {
                Image(systemName: "chevron.down")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(SL.Ink.tertiary)
                    .rotationEffect(.degrees(isOpen ? 180 : 0))
                    .accessibilityHidden(true)
            }
        }
        .padding(.vertical, SL.Space.s2)
        .frame(minHeight: 60)
        .contentShape(Rectangle())
    }

    private func mealBlock(_ section: MealSection) -> some View {
        let isOpen = openMeals.contains(section.meal)
        let count = section.entries.count
        return VStack(spacing: 0) {
            HStack(spacing: SL.Space.s2) {
                if section.isEmpty {
                    mealHeading(section, isOpen: false)
                        .accessibilityElement(children: .combine)
                } else {
                    Button { toggle(section.meal) } label: { mealHeading(section, isOpen: isOpen) }
                        .buttonStyle(SLPressStyle(scale: 0.98))
                        .accessibilityElement(children: .combine)
                        .accessibilityValue("\(count) \(count == 1 ? "item" : "items")")
                        .accessibilityHint(isOpen ? "Hides its items" : "Shows its items")
                        .accessibilityAddTraits(isOpen ? .isSelected : [])
                }
                Button { openAdd(section.meal) } label: {
                    SLGlyph(name: .plus, size: 14, fixed: true)
                        .foregroundStyle(SL.Signal.action)
                        .frame(width: 34, height: 34)
                        .background(Circle().fill(SL.Signal.actionTint))
                        .frame(minWidth: SL.Space.hitMin, minHeight: SL.Space.hitMin)
                        .contentShape(Rectangle())
                }
                .buttonStyle(SLPressStyle(scale: 0.88, bounces: true))
                .accessibilityLabel("Add to \(section.title.lowercased())")
            }
            .padding(.leading, SL.Space.s4)
            .padding(.trailing, SL.Space.s2)

            if isOpen {
                ForEach(section.entries) { entry in
                    row(entry, in: section)
                        .overlay(alignment: .top) { SLHairline().padding(.leading, SL.Space.s4) }
                }
                .transition(.opacity)
            }
        }
    }

    /// "Last 14 days · avg 2,350 kcal · on target 4/6 · protein 3/6"
    private var stretchLine: some View {
        let fortnight = app.nutritionHistory(before: now)
        let logged = fortnight.logged.count
        var parts = ["Last 14 days"]
        if let average = fortnight.averageCalories { parts.append("avg \(app.display.whole(Decimal(average))) kcal") }
        if fortnight.calorieTarget != nil, logged > 0 {
            parts.append("on target \(fortnight.daysOnCalories)/\(logged)")
            parts.append("protein \(fortnight.daysProteinHit)/\(logged)")
        }
        return HStack(spacing: SL.Space.s2) {
            Image(systemName: "chart.bar.fill")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(SL.Ink.tertiary)
            Text(parts.joined(separator: " · "))
                .slMeta()
                .slNumerals()
                .foregroundStyle(SL.Ink.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, SL.Space.s1)
        .padding(.top, SL.Space.s1)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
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
        show("\(entry.name) added to \(mealName(entry).lowercased())") {
            Task { await app.removeFood(id: entry.id) }
        }
    }

    /// A meal scan's items, in one go, with one undo for all of them.
    private func addAll(_ entries: [NutritionEntry]) {
        let entries = entries.map(stamped)
        guard !entries.isEmpty else { return }
        Task { for entry in entries { await app.log(food: entry) } }
        SLSound.pop.play()
        show(entries.count == 1 ? "\(entries[0].name) added" : "\(entries.count) items added") {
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
