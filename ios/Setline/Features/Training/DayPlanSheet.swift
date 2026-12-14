import SwiftUI
import SetlineCore

/// Artboards 41e–41g · "Wijzig deze dag".
///
/// One date, one assignment. The sheet says what the date holds now, offers
/// the sessions of the active programme, cardio, stretching, rest, and the
/// programme's own standard, and names what the button will do before it
/// does it. It changes what belongs to this date — never the exercises inside
/// a session, and never another date.
///
/// Cardio and Stretching are kinds of day, like Rest: a date without lifting
/// that holds them. Choosing one sets it up next (what, how long, every week
/// or once) and takes the lifting off the date once it's saved. A day gone by
/// logs it for that date instead.
///
/// A date whose session is logged cannot be assigned at all (41g): it belongs
/// to what was done on it, and the sheet points at the session instead. It
/// can still take cardio and stretching next to the workout.
struct DayPlanSheet: View {
    @Environment(AppState.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize

    let plan: DayPlan
    let onApply: (DayPlan.Option) -> Void
    let onOpenSession: (TrainingSession) -> Void
    let onClose: () -> Void

    @State private var chosen: Choice?
    @State private var activity: PlannedActivity?
    /// The activity sheet was opened to make this a cardio or stretching day.
    @State private var makesDay = false
    /// …and it saved one.
    @State private var saved = false

    private struct PlannedActivity: Identifiable {
        let opening: ActivitySheet.Opening
        var id: String { opening.id }
    }

    /// A row of the list: a session, rest or the standard, or a kind of day
    /// without lifting.
    private enum Choice: Equatable {
        case option(DayPlan.Option)
        case activity(DayActivity.Kind)

        var id: String {
            switch self {
            case .option(let option): return option.id
            case .activity(let kind): return "activity-\(kind.rawValue)"
            }
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            grip
            head

            if plan.isLocked {
                locked
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        options
                        Text(note(for: selection))
                            .slMeta()
                            .slLineHeight(SL.LineHeight.body, size: SL.TypeSize.meta)
                            .fixedSize(horizontal: false, vertical: true)
                            .foregroundStyle(SL.Ink.tertiary)
                            .padding(.top, 14)
                        if showsExtras { extrasSection.padding(.top, 26) }
                    }
                    // Room for the chosen row's fill, which reaches 12 past
                    // the text on each side.
                    .padding(.horizontal, 12)
                    .padding(.bottom, SL.Space.s3)
                }
                .padding(.horizontal, -12)
                .scrollBounceBehavior(.basedOnSize)
                Button { apply(selection) } label: { Text(confirmTitle(for: selection)) }
                    .buttonStyle(SLPrimaryButtonStyle())
                    .disabled(!canApply(selection))
                    .padding(.top, SL.Space.s2)
            }
        }
        .padding(.horizontal, SL.Space.gutterSession)
        .padding(.top, 10)
        .padding(.bottom, 34)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(SL.Surface.raised)
        .presentationDetents(detents)
        .presentationDragIndicator(.hidden)
        .presentationBackground(SL.Surface.raised)
        .sheet(item: $activity, onDismiss: afterActivity) { presented in
            ActivitySheet(opening: presented.opening, workout: nil, history: app.dayActivities,
                          onClose: { activity = nil }, onSaved: { saved = true })
        }
        .slRespondsToTextSize()
    }

    /// 41e opens tall enough to hold the programme; 41g has three lines to say
    /// and opens at the height of them, and more when cardio or stretching
    /// sits next to the session.
    private var detents: Set<PresentationDetent> {
        if typeSize.isAccessibilitySize { return [.large] }
        if plan.isLocked { return showsExtras ? [.medium, .large] : [.height(374)] }
        return [.large]
    }

    /// 41f opens on the way back, because undoing a change is the likeliest
    /// reason to open a date you set yourself; 41e opens on what it holds.
    private var selection: Choice {
        if let chosen { return chosen }
        if plan.isOverridden, let standard = plan.options.first(where: { $0.kind == .standard }) {
            return .option(standard)
        }
        if liftsFree, let kind = extras.kind { return .activity(kind) }
        return .option(plan.options.first { $0.isCurrent } ?? plan.options[0])
    }

    // MARK: - What the date holds

    private var extras: ActivityPlan.DayExtras { app.dayExtras(on: plan.dateKey) }
    private var isPast: Bool { plan.dateKey < Schedule.dateKey(Date()) }
    private var weekday: String { WeekPlan.fullWeekday(plan.date) }
    /// "Sa 12"
    private var when: String { "\(Schedule.weekdayLabel(plan.date)) \(Calendar.current.component(.day, from: plan.date))" }
    private var restOption: DayPlan.Option? { plan.options.first { $0.kind == .rest } }
    /// No workout on the date: a rest day, or what its cardio or stretching makes it.
    private var liftsFree: Bool { restOption?.isCurrent == true }
    /// "Upper": the workout the date holds, done or still ahead.
    private var workoutName: String? {
        plan.session?.dayLabel ?? plan.options.first { isSession($0) && $0.isCurrent }?.title
    }

    private func isCurrent(_ choice: Choice) -> Bool {
        switch choice {
        case .activity(let kind):
            return liftsFree && (extras.logged.contains { $0.kind == kind } || extras.open.contains { $0.kind == kind })
        case .option(let option):
            return option.kind == .rest ? option.isCurrent && extras.kind == nil : option.isCurrent
        }
    }

    // MARK: - What the sheet says about a choice

    private func note(for choice: Choice) -> String {
        switch choice {
        case .option(let option):
            if option.kind == .rest, !extras.open.isEmpty {
                let names = extras.open.map { $0.title.lowercased() }.joined(separator: " and ")
                return "No lifting and no \(names) on this date. Every other \(weekday) stays as it is."
            }
            return plan.note(for: option)
        case .activity(let kind):
            let name = kind == .cardio ? "cardio" : "stretching"
            if isPast { return "Log the \(name) you did on \(weekday). The day then counts as a \(name) day." }
            if isCurrent(choice) { return "\(when) is a \(name) day. Change it or take it off under On \(weekday)." }
            if let workoutName, !liftsFree {
                return "No \(workoutName) on this date, \(name) instead. Set it up next. Your plan itself stays as it is."
            }
            return "Set up the \(name) next: what, how long, and whether it comes back every \(weekday)."
        }
    }

    private func confirmTitle(for choice: Choice) -> String {
        switch choice {
        case .option(let option):
            if option.kind == .rest, liftsFree, !extras.open.isEmpty { return "Make \(when) a rest day" }
            return plan.confirmTitle(for: option)
        case .activity(let kind):
            let name = kind == .cardio ? "cardio" : "stretching"
            return isPast ? "Log \(name) for \(when)" : "Make \(when) a \(name) day"
        }
    }

    private func canApply(_ choice: Choice) -> Bool {
        switch choice {
        case .activity:
            return isPast || !isCurrent(choice)
        case .option(let option):
            if option.kind == .rest, !extras.open.isEmpty { return true }
            return plan.change(for: option, programKey: app.programKey) != nil
        }
    }

    private func apply(_ choice: Choice) {
        switch choice {
        case .activity(let kind):
            makesDay = true
            saved = false
            // A rest day comes back every week; a workout swapped out does so
            // only when asked.
            activity = PlannedActivity(opening: isPast
                ? .logOn(plan.date, kind)
                : .plan(on: plan.date, kind: kind, weekly: liftsFree))
        case .option(let option):
            if option.kind == .rest { takePlansOff() }
            if plan.change(for: option, programKey: app.programKey) != nil {
                onApply(option)
            } else {
                onClose()
            }
        }
    }

    /// Rest means nothing on the date: a weekly plan skips it, a one-off goes.
    private func takePlansOff() {
        for item in extras.open {
            if item.weekly { app.savePlan(item.skipping(plan.dateKey)) } else { app.removePlan(id: item.id) }
        }
    }

    /// Once a cardio or stretching day is set up, the lifting comes off the date.
    private func afterActivity() {
        defer { makesDay = false; saved = false }
        guard makesDay, saved else { return }
        if !isPast, let rest = restOption, plan.change(for: rest, programKey: app.programKey) != nil {
            onApply(rest)
        } else {
            onClose()
        }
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

    private var head: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(plan.title)
                .font(.sl(28, SL.Weight.semibold))
                .slNumerals()
                .foregroundStyle(SL.Ink.primary)
                .accessibilityAddTraits(.isHeader)

            HStack(spacing: SL.Space.s2) {
                // The same mark the rail draws for this date, so the sheet and
                // the rail never describe it differently.
                if plan.isLocked {
                    Circle().fill(SL.Ink.primary).frame(width: 7, height: 7)
                } else if plan.isOverridden {
                    Circle()
                        .strokeBorder(SL.Ink.secondary, style: StrokeStyle(lineWidth: 1, dash: [2, 1.6]))
                        .frame(width: 8, height: 8)
                }
                Text(stateLine)
                    .slBody()
                    .slNumerals()
                    .foregroundStyle(SL.Ink.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.top, plan.isLocked || plan.isOverridden ? 6 : 4)
        }
        .accessibilityElement(children: .combine)
    }

    /// "Now: stretching · from your plan" on a rest day that holds stretching.
    private var stateLine: String {
        guard !plan.isLocked, liftsFree, let title = extras.title else { return plan.state }
        return plan.state
            .replacingOccurrences(of: "rest day", with: title.lowercased())
            .replacingOccurrences(of: "Now: rest ·", with: "Now: \(title.lowercased()) ·")
    }

    // MARK: - 41g · a logged day

    private var locked: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("A logged day can't be changed. The date belongs to what you did.")
                .slBody()
                .slLineHeight(SL.LineHeight.body, size: SL.TypeSize.body)
                .fixedSize(horizontal: false, vertical: true)
                .foregroundStyle(SL.Ink.secondary)
                .slMeasure(32, fontSize: SL.TypeSize.body)
                .padding(.top, SL.Space.s4)

            if showsExtras {
                ScrollView {
                    extrasSection.padding(.top, SL.Space.s5)
                }
                .scrollBounceBehavior(.basedOnSize)
            }

            Spacer(minLength: SL.Space.s3)

            if let session = plan.session {
                Button { onOpenSession(session) } label: { Text("View session") }
                    .buttonStyle(SLOutlineButtonStyle())
            }
            Button(action: onClose) {
                Text("Close")
                    .slBody(SL.Weight.medium)
                    .foregroundStyle(SL.Ink.secondary)
                    .frame(maxWidth: .infinity)
                    .frame(height: SL.Space.hitMin)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }

    // MARK: - Cardio and stretching on this date

    /// Planned ones from today on; a day gone by keeps what was logged.
    private var planned: [ActivityPlan.OnDay] { isPast ? [] : app.plannedActivities(on: plan.dateKey) }

    /// Logged, and not already shown as a plan that's done.
    private var loggedApart: [DayActivity] {
        let done = Set(planned.compactMap { $0.done?.id })
        return app.dayActivities.on(plan.dateKey).filter { $0.kind != .warmup && !done.contains($0.id) }
    }

    /// Next to a workout, cardio and stretching are added here; without one
    /// they are the day itself, chosen in the list above.
    private var addsNextToWorkout: Bool {
        plan.isLocked || (!isPast && !liftsFree && workoutName != nil)
    }

    private var showsExtras: Bool {
        !planned.isEmpty || !loggedApart.isEmpty || addsNextToWorkout
    }

    private var extrasSection: some View {
        VStack(alignment: .leading, spacing: 0) {
            eyebrow(addsNextToWorkout && workoutName != nil ? "WITH \(workoutName!.uppercased())" : "ON \(weekday.uppercased())")
            ForEach(planned) { item in
                extraRow(
                    symbol: item.plan.symbol,
                    title: item.plan.title,
                    detail: [item.done == nil ? nil : "Done", item.plan.summary, item.plan.weekly ? "every \(weekday)" : nil]
                        .compactMap { $0 }.joined(separator: " · ")
                ) {
                    makesDay = false
                    activity = PlannedActivity(opening: .editPlan(item.plan, on: plan.date))
                }
                .accessibilityHint("Change it, or take it off")
            }
            ForEach(loggedApart) { logged in
                extraRow(symbol: logged.symbol, title: logged.title, detail: "Done · \(logged.summary)") {
                    makesDay = false
                    activity = PlannedActivity(opening: .edit(logged))
                }
                .accessibilityHint("Change or delete it")
            }
            if addsNextToWorkout {
                ActivityKindPair(iconSize: 32) { kind in
                    makesDay = false
                    activity = PlannedActivity(opening: addOpening(kind))
                }
                .padding(.horizontal, -SL.Space.s4)
            }
        }
    }

    /// Today once trained: log it now. A day gone by: log it for that day.
    /// Otherwise it's planned.
    private func addOpening(_ kind: DayActivity.Kind) -> ActivitySheet.Opening {
        if isPast { return .logOn(plan.date, kind) }
        if plan.isLocked { return .new(kind) }
        return .plan(on: plan.date, kind: kind)
    }

    private func extraRow(symbol: String, title: String, detail: String?, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: SL.Space.s3) {
                Image(systemName: symbol)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(SL.Ink.primary)
                    .frame(width: 32, height: 32)
                    .background(RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous).fill(SL.Surface.raised2))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .slLead()
                        .foregroundStyle(SL.Ink.primary)
                    if let detail {
                        Text(detail)
                            .slMeta()
                            .slNumerals()
                            .foregroundStyle(SL.Ink.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                Spacer(minLength: SL.Space.s2)
                SLGlyph(name: .chevronRight, size: 13).foregroundStyle(SL.Ink.tertiary)
            }
            .frame(minHeight: 54)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(SLRowButtonStyle())
        .accessibilityElement(children: .combine)
    }

    // MARK: - 41e/41f · what this date can hold

    private var options: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 41f puts the way back first, because undoing a change is the
            // likeliest reason to open a changed day.
            if plan.isOverridden, let standard = plan.options.first(where: { $0.kind == .standard }) {
                row(.option(standard), title: standard.title, hint: standard.hint).padding(.top, 18)
                eyebrow("OR PICK ANOTHER").padding(.top, 18)
            } else {
                eyebrow(sessionsTitle).padding(.top, 22)
            }

            ForEach(plan.options.filter { isSession($0) && !isOwn($0) }) { option in
                row(.option(option), title: option.title, hint: option.hint)
            }

            // The lifter's own workouts, under their own name.
            let own = plan.options.filter { isOwn($0) }
            if !own.isEmpty {
                eyebrow("YOUR WORKOUTS").padding(.top, 18)
                ForEach(own) { option in row(.option(option), title: option.title, hint: option.hint) }
            }

            SLHairline().padding(.vertical, 10)

            // Days without lifting: cardio, stretching, rest.
            ForEach([DayActivity.Kind.cardio, .stretch], id: \.self) { kind in
                row(.activity(kind), title: ActivitySheet.kindTitle(kind), hint: activityHint(kind))
            }
            ForEach(plan.options.filter { !isSession($0) && !($0.kind == .standard && plan.isOverridden) }) { option in
                row(.option(option), title: option.title,
                    hint: option.kind == .rest && extras.kind != nil ? nil : option.hint)
            }
        }
    }

    /// "current", or what it would replace.
    private func activityHint(_ kind: DayActivity.Kind) -> String? {
        if isCurrent(.activity(kind)) { return "current" }
        if isPast { return "log it" }
        if !liftsFree, let workoutName { return "instead of \(workoutName)" }
        return nil
    }

    private var sessionsTitle: String {
        let names = app.plan.map(\.short)
        guard !names.isEmpty else { return "SESSION FROM YOUR PLAN" }
        return "SESSION FROM \(names.prefix(3).joined(separator: " / ").uppercased())"
    }

    private func isOwn(_ option: DayPlan.Option) -> Bool {
        if case .session(let id) = option.kind { return CustomWorkout.isCustom(dayID: id) }
        return false
    }

    private func isSession(_ option: DayPlan.Option) -> Bool {
        if case .session = option.kind { return true }
        return false
    }

    private func eyebrow(_ text: String) -> some View {
        Text(text)
            .font(.sl(SL.TypeSize.micro, SL.Weight.medium))
            .tracking(SL.TypeSize.micro * 0.06)
            .foregroundStyle(SL.Ink.tertiary)
            .padding(.bottom, 6)
    }

    private func row(_ choice: Choice, title: String, hint: String?) -> some View {
        let isChosen = choice.id == selection.id
        let dimmed: Bool = {
            if case .option(let option) = choice { return option.kind == .standard && !plan.isOverridden }
            return false
        }()
        return Button {
            withAnimation(.easeOut(duration: SL.Motion.fast)) { chosen = choice }
        } label: {
            HStack(spacing: SL.Space.s3) {
                Text(title)
                    .slLead()
                    .foregroundStyle(dimmed ? SL.Ink.tertiary : SL.Ink.primary)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: SL.Space.s2)
                if let hint {
                    Text(hint)
                        .slMeta()
                        .slNumerals()
                        .foregroundStyle(SL.Ink.tertiary)
                        .lineLimit(1)
                }
                // 20pt of room whether the tick is there or not, so nothing
                // shifts when the choice moves.
                SLGlyph(name: .check, size: 16)
                    .foregroundStyle(SL.Ink.primary)
                    .frame(width: 20)
                    .opacity(isChosen ? 1 : 0)
            }
            .padding(.horizontal, 12)
            .frame(minHeight: 50)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous)
                    .fill(isChosen ? SL.Surface.raised2 : .clear)
            )
            .overlay(
                RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous)
                    .strokeBorder(isChosen ? SL.Surface.selection : .clear, lineWidth: 1)
            )
            .padding(.horizontal, -12)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel([title, hint].compactMap { $0 }.joined(separator: ", "))
        .accessibilityAddTraits(isChosen ? [.isSelected, .isButton] : .isButton)
    }
}
