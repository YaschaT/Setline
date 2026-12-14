import SwiftUI
import SetlineCore
import UserNotifications

/// Cardio, stretching or a warm-up: set it, run its timer, log it — or put
/// it on a day ahead, once or every week.
///
/// One sheet and one decision at a time: what it is, the two or three
/// settings it has, then the timer. Everything starts from what you did the
/// last time, so a regular incline walk is one tap.
struct ActivitySheet: View {
    enum Opening: Equatable {
        case new(DayActivity.Kind)
        case edit(DayActivity)
        /// Today's planned one, started or logged from the card.
        case planned(ActivityPlan)
        /// Cardio or stretching put on a date ahead; with a kind, the day is
        /// being made a cardio day or a stretching day.
        case plan(on: Date, kind: DayActivity.Kind? = nil, weekly: Bool = true)
        case editPlan(ActivityPlan, on: Date)
        /// A day gone by: what was done on it, logged for that date.
        case logOn(Date, DayActivity.Kind)

        var id: String {
            switch self {
            case .new(let kind): return "activity-\(kind.rawValue)"
            case .edit(let activity): return "activity-\(activity.id)"
            case .planned(let plan): return "activity-planned-\(plan.id)"
            case .plan(let date, let kind, _): return "activity-plan-\(Schedule.dateKey(date))-\(kind?.rawValue ?? "any")"
            case .editPlan(let plan, _): return "activity-editplan-\(plan.id)"
            case .logOn(let date, let kind): return "activity-log-\(Schedule.dateKey(date))-\(kind.rawValue)"
            }
        }
    }

    @Environment(AppState.self) private var app
    @Environment(\.openURL) private var openURL
    @Environment(\.dynamicTypeSize) private var typeSize

    let opening: Opening
    /// Today's workout, which the warm-up is chosen for.
    let workout: WorkoutDay?
    let onClose: () -> Void
    /// Called once something is planned or logged, before the sheet closes.
    let onSaved: (() -> Void)?

    @State private var kind: DayActivity.Kind
    @State private var machine: DayActivity.Machine
    @State private var minutes: Int
    @State private var incline: Double
    @State private var speed: Double
    @State private var level: Int
    @State private var zone: Int?
    @State private var link: String
    @State private var weekly: Bool
    @State private var confirmsRemovePlan = false

    @State private var startedAt: Date?
    @State private var pausedAt: Date?
    @State private var pausedFor: TimeInterval = 0
    @State private var finished = false
    @State private var confirmsDelete = false

    init(opening: Opening, workout: WorkoutDay?, history: [DayActivity], onClose: @escaping () -> Void,
         onSaved: (() -> Void)? = nil) {
        self.opening = opening
        self.workout = workout
        self.onClose = onClose
        self.onSaved = onSaved
        let base: DayActivity?
        let startKind: DayActivity.Kind
        var weekly = true
        switch opening {
        case .edit(let activity):
            base = activity
            startKind = activity.kind
        case .new(let kind):
            startKind = kind
            base = history.last(kind)
        case .planned(let plan):
            base = plan.activity(on: plan.date)
            startKind = plan.kind
        case .plan(_, let preset, let repeats):
            startKind = preset ?? .cardio
            base = history.last(startKind)
            weekly = repeats
        case .logOn(_, let preset):
            startKind = preset
            base = history.last(preset)
        case .editPlan(let plan, _):
            base = plan.activity(on: plan.date)
            startKind = plan.kind
            weekly = plan.weekly
        }
        _weekly = State(initialValue: weekly)
        let machine = base?.machine ?? history.last(.cardio)?.machine ?? .inclineWalk
        let defaults = machine.defaults
        _kind = State(initialValue: startKind)
        _machine = State(initialValue: machine)
        _minutes = State(initialValue: base?.minutes ?? (startKind == .stretch ? 15 : defaults.minutes))
        _incline = State(initialValue: base?.incline ?? defaults.incline ?? 12)
        _speed = State(initialValue: base?.speed ?? defaults.speed ?? 5)
        _level = State(initialValue: base?.level ?? defaults.level ?? 8)
        _zone = State(initialValue: base?.zone ?? (startKind == .cardio ? 2 : nil))
        _link = State(initialValue: base?.link ?? history.last(.stretch)?.link ?? "")
    }

    private var editing: DayActivity? {
        if case .edit(let activity) = opening { return activity }
        return nil
    }

    /// The date being planned, in either planning mode.
    private var planDate: Date? {
        switch opening {
        case .plan(let date, _, _), .editPlan(_, let date): return date
        default: return nil
        }
    }

    /// A day gone by, logged for its own date.
    private var logDate: Date? {
        if case .logOn(let date, _) = opening { return date }
        return nil
    }

    /// Cardio or stretching chosen before the sheet opened: no picker then.
    private var presetKind: DayActivity.Kind? {
        switch opening {
        case .plan(_, let kind, _): return kind
        case .logOn(_, let kind): return kind
        default: return nil
        }
    }

    private var editingPlan: ActivityPlan? {
        if case .editPlan(let plan, _) = opening { return plan }
        return nil
    }

    private var startedPlan: ActivityPlan? {
        if case .planned(let plan) = opening { return plan }
        return nil
    }

    /// "Sunday"
    private var weekday: String { (planDate ?? logDate).map(WeekPlan.fullWeekday) ?? "" }

    private var warmup: GeneralWarmup {
        GeneralWarmup.make(exerciseIDs: workout?.exercises.map(\.exerciseID) ?? [])
    }

    /// The timer's steps, in seconds: the warm-up's moves, or one block.
    private var steps: [Int] {
        kind == .warmup ? warmup.moves.map(\.seconds) : [max(1, minutes) * 60]
    }

    private var isRunning: Bool { startedAt != nil }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            grip
            if isRunning {
                timer
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: SL.Space.s5) {
                        head
                        if editing == nil, editingPlan == nil, startedPlan == nil, presetKind == nil { kindPicker }
                        switch kind {
                        case .cardio: cardioSettings
                        case .stretch: stretchSettings
                        case .warmup: warmupMoves
                        }
                        if planDate != nil { repeatRow }
                    }
                    .padding(.bottom, SL.Space.s4)
                }
                .scrollBounceBehavior(.basedOnSize)
                actions
            }
        }
        .padding(.horizontal, SL.Space.gutterSession)
        .padding(.top, 10)
        .padding(.bottom, SL.Space.s5)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(SL.Surface.raised)
        .presentationDetents([.large])
        .presentationDragIndicator(.hidden)
        .presentationBackground(SL.Surface.raised)
        .interactiveDismissDisabled(isRunning)
        .sensoryFeedback(.success, trigger: finished) { _, now in now }
        .onDisappear {
            UIApplication.shared.isIdleTimerDisabled = false
            Self.cancelNotice()
        }
        .alert("Delete this \(editing.map { $0.kind == .stretch ? "stretch" : $0.title.lowercased() } ?? "activity")?",
               isPresented: $confirmsDelete) {
            Button("Cancel", role: .cancel) {}
            Button("Delete", role: .destructive) {
                if let editing { app.removeActivity(id: editing.id) }
                onClose()
            }
        }
        .confirmationDialog(removeTitle, isPresented: $confirmsRemovePlan, titleVisibility: .visible) {
            if let plan = editingPlan, let date = planDate {
                if plan.weekly {
                    Button("Only \(Self.dayAndDate(date))", role: .destructive) {
                        app.savePlan(plan.skipping(Schedule.dateKey(date)))
                        onClose()
                    }
                    Button("Every \(weekday)", role: .destructive) {
                        app.removePlan(id: plan.id)
                        onClose()
                    }
                } else {
                    Button("Remove", role: .destructive) {
                        app.removePlan(id: plan.id)
                        onClose()
                    }
                }
            }
            Button("Cancel", role: .cancel) {}
        }
        .slRespondsToTextSize()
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
        HStack(alignment: .firstTextBaseline) {
            Text(headTitle)
                .font(.sl(28, SL.Weight.semibold))
                .foregroundStyle(SL.Ink.primary)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: SL.Space.s2)
            Button(action: onClose) {
                Text("Close")
                    .font(.sl(SL.TypeSize.body, SL.Weight.medium))
                    .foregroundStyle(SL.Ink.secondary)
                    .frame(minHeight: SL.Space.hitMin)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }

    private var headTitle: String {
        if let editing { return editing.title }
        if let plan = editingPlan ?? startedPlan { return plan.title }
        if let presetKind { return "\(Self.kindTitle(presetKind)) on \(weekday)" }
        if planDate != nil { return "Add to \(weekday)" }
        return "Add to today"
    }

    private var removeTitle: String {
        guard let plan = editingPlan else { return "" }
        return plan.weekly ? "Take \(plan.title.lowercased()) off" : "Take \(plan.title.lowercased()) off \(weekday)?"
    }

    /// "Sunday 20 Dec"
    static func dayAndDate(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.dateFormat = "EEEE d MMM"
        return formatter.string(from: date)
    }

    /// A warm-up comes with the workout, so only cardio and stretching are planned.
    private var kinds: [DayActivity.Kind] {
        planDate == nil ? DayActivity.Kind.allCases : [.cardio, .stretch]
    }

    private var kindPicker: some View {
        HStack(spacing: SL.Space.s2) {
            ForEach(kinds, id: \.self) { option in
                SLChip(title: Self.kindTitle(option), look: kind == option ? .selected : .unselected) {
                    guard kind != option else { return }
                    kind = option
                    switch option {
                    case .stretch: minutes = app.dayActivities.last(.stretch)?.minutes ?? 15
                    case .cardio:
                        choose(machine)
                        if zone == nil { zone = 2 }
                    case .warmup: break
                    }
                }
            }
        }
    }

    static func kindTitle(_ kind: DayActivity.Kind) -> String {
        switch kind {
        case .cardio: return "Cardio"
        case .stretch: return "Stretching"
        case .warmup: return "Warm-up"
        }
    }

    // MARK: - Cardio

    private var cardioSettings: some View {
        VStack(alignment: .leading, spacing: SL.Space.s4) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: SL.Space.s2) {
                    ForEach(DayActivity.Machine.allCases, id: \.self) { option in
                        SLChip(title: option.title, look: machine == option ? .selected : .unselected) {
                            choose(option)
                        }
                    }
                }
            }
            .scrollClipDisabled()

            VStack(spacing: 0) {
                minutesRow
                ForEach(machine.settings, id: \.self) { setting in
                    SLHairline()
                    settingRow(setting)
                }
            }
            .padding(.horizontal, SL.Space.s4)
            .slCard(radius: SL.Radius.lg)

            zonePicker
        }
    }

    /// A machine starts from how you last set it, or from a common setting.
    private func choose(_ option: DayActivity.Machine) {
        machine = option
        let last = app.dayActivities.last(option)
        let defaults = option.defaults
        minutes = last?.minutes ?? defaults.minutes
        if let value = last?.incline ?? defaults.incline { incline = value }
        if let value = last?.speed ?? defaults.speed { speed = value }
        if let value = last?.level ?? defaults.level { level = value }
    }

    @ViewBuilder
    private func settingRow(_ setting: DayActivity.Setting) -> some View {
        switch setting {
        case .incline:
            adjustRow("Incline", value: "\(DayActivity.number(incline)) %",
                      minus: { incline = max(0, incline - 0.5) }, plus: { incline = min(30, incline + 0.5) })
        case .speed:
            adjustRow("Speed", value: "\(DayActivity.number(speed)) km/h",
                      minus: { speed = max(1, ((speed - 0.5) * 10).rounded() / 10) },
                      plus: { speed = min(25, ((speed + 0.5) * 10).rounded() / 10) })
        case .level:
            adjustRow("Level", value: "\(level)", minus: { level = max(1, level - 1) }, plus: { level = min(30, level + 1) })
        }
    }

    private var minutesRow: some View {
        adjustRow("Minutes", value: "\(minutes)",
                  minus: { minutes = max(1, minutes - (minutes > 10 ? 5 : 1)) },
                  plus: { minutes = min(240, minutes + (minutes >= 10 ? 5 : 1)) })
    }

    /// Label on the left, − value + on the right: one line a setting.
    private func adjustRow(_ label: String, value: String, minus: @escaping () -> Void, plus: @escaping () -> Void) -> some View {
        HStack(spacing: SL.Space.s2) {
            Text(label)
                .slBody()
                .foregroundStyle(SL.Ink.secondary)
            Spacer(minLength: SL.Space.s2)
            roundButton("minus", label: "Less \(label.lowercased())", action: minus)
            Text(value)
                .font(.sl(SL.TypeSize.lead, SL.Weight.semibold))
                .monospacedDigit()
                .foregroundStyle(SL.Ink.primary)
                .frame(minWidth: 84)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .accessibilityLabel("\(label) \(value)")
            roundButton("plus", label: "More \(label.lowercased())", action: plus)
        }
        .frame(minHeight: 56)
    }

    private func roundButton(_ symbol: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(SL.Ink.primary)
                .frame(width: 36, height: 36)
                .background(Circle().fill(SL.Surface.raised2))
                .frame(width: SL.Space.hitMin, height: SL.Space.hitMin)
                .contentShape(Circle())
        }
        .buttonStyle(SLPressStyle(scale: 0.9, bounces: true))
        .accessibilityLabel(label)
    }

    private var zonePicker: some View {
        VStack(alignment: .leading, spacing: SL.Space.s2) {
            SLOverline(text: "Heart-rate zone")
                .padding(.leading, SL.Space.s1)
            HStack(spacing: 6) {
                ForEach(Array(HeartZone.zones), id: \.self) { value in
                    Button { zone = zone == value ? nil : value } label: {
                        Text("\(value)")
                            .font(.sl(SL.TypeSize.lead, zone == value ? SL.Weight.semibold : SL.Weight.medium))
                            .foregroundStyle(zone == value ? SL.Ink.primary : SL.Ink.secondary)
                            .frame(maxWidth: .infinity, minHeight: SL.Space.hitMin)
                            .background(
                                RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous)
                                    .fill(zone == value ? SL.Surface.raised2 : SL.Surface.raised)
                            )
                            .overlay(
                                RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous)
                                    .strokeBorder(zone == value ? SL.Surface.selection : SL.Surface.hairlineStrong, lineWidth: 1)
                            )
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Zone \(value)")
                    .accessibilityAddTraits(zone == value ? .isSelected : [])
                }
            }
            Text(zoneLine)
                .slMeta()
                .slNumerals()
                .foregroundStyle(SL.Ink.secondary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.leading, SL.Space.s1)
        }
    }

    /// "Easy: you can still talk in full sentences. About 112–131 bpm."
    private var zoneLine: String {
        guard let zone else { return "Not set. Tap a zone to keep it with the walk." }
        var line = HeartZone.feel(zone)
        if let age = BodyProfilePreference.profile?.age(), (13...100).contains(age) {
            let range = HeartZone.range(zone: zone, age: age)
            line += " About \(range.lowerBound)–\(range.upperBound) bpm."
        }
        return line
    }

    // MARK: - Stretching

    private var stretchSettings: some View {
        VStack(alignment: .leading, spacing: SL.Space.s4) {
            minutesRow
                .padding(.horizontal, SL.Space.s4)
                .slCard(radius: SL.Radius.lg)

            VStack(alignment: .leading, spacing: SL.Space.s2) {
                SLOverline(text: "Follow along · optional")
                    .padding(.leading, SL.Space.s1)
                HStack(spacing: SL.Space.s2) {
                    TextField("", text: $link, prompt: Text("Paste a video link").foregroundStyle(SL.Ink.tertiary))
                        .font(.sl(SL.TypeSize.body, SL.Weight.regular))
                        .foregroundStyle(SL.Ink.primary)
                        .tint(SL.Signal.action)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .padding(.horizontal, SL.Space.s4)
                        .frame(minHeight: 48)
                        .background(RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous).fill(SL.Surface.raised2))
                    if let url = linkURL {
                        Button { openURL(url) } label: { Text("Open").padding(.horizontal, SL.Space.s4) }
                            .buttonStyle(SLOutlineButtonStyle())
                            .fixedSize()
                    }
                }
            }
            Text("Hold each stretch 30–60 seconds, breathing slowly. After training, or on a day off.")
                .slMeta()
                .foregroundStyle(SL.Ink.tertiary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.leading, SL.Space.s1)
        }
    }

    private var linkURL: URL? {
        let text = link.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        let full = text.contains("://") ? text : "https://\(text)"
        guard let url = URL(string: full), let host = url.host, host.contains(".") else { return nil }
        return url
    }

    // MARK: - Warm-up

    private var warmupMoves: some View {
        VStack(alignment: .leading, spacing: SL.Space.s3) {
            SLSectionHead(title: workout.map { "For \($0.short)" } ?? "Full body", meta: "about \(warmup.minutes) min")
            VStack(spacing: 0) {
                ForEach(Array(warmup.moves.enumerated()), id: \.element.id) { index, move in
                    if index > 0 { SLHairline() }
                    HStack(alignment: .firstTextBaseline, spacing: SL.Space.s3) {
                        Text(move.name)
                            .slBody(SL.Weight.medium)
                            .foregroundStyle(SL.Ink.primary)
                        if move.band {
                            Text("band")
                                .slMeta()
                                .foregroundStyle(SL.Ink.tertiary)
                        }
                        Spacer(minLength: SL.Space.s2)
                        Text(move.detail)
                            .slMeta()
                            .foregroundStyle(SL.Ink.secondary)
                            .multilineTextAlignment(.trailing)
                    }
                    .padding(.vertical, 14)
                }
            }
            .padding(.horizontal, SL.Space.s4)
            .slCard(radius: SL.Radius.lg)
            Text("Easy cardio warms you up; the moves wake up the joints \(workout == nil ? "you'll use" : "today loads"). Each lift still gets its own ramp-up sets.")
                .slMeta()
                .foregroundStyle(SL.Ink.tertiary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.leading, SL.Space.s1)
        }
    }

    // MARK: - Every week

    private var repeatRow: some View {
        Toggle(isOn: $weekly) {
            VStack(alignment: .leading, spacing: 1) {
                Text("Every \(weekday)")
                    .slBody(SL.Weight.medium)
                    .foregroundStyle(SL.Ink.primary)
                Text(weekly ? "Repeats each week. Change a single week from its day." : "Only on \(planDate.map(Self.dayAndDate) ?? weekday).")
                    .slMeta()
                    .foregroundStyle(SL.Ink.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .tint(SL.Signal.action)
        .padding(.horizontal, SL.Space.s4)
        .padding(.vertical, SL.Space.s3)
        .frame(minHeight: 56)
        .slCard(radius: SL.Radius.lg)
    }

    /// What the sheet holds now, as a plan for its date.
    private var planSnapshot: ActivityPlan? {
        guard let date = planDate else { return nil }
        let settings = machine.settings
        let cardio = kind == .cardio
        var plan = ActivityPlan(
            date: Schedule.dateKey(date), weekly: weekly, kind: kind,
            machine: cardio ? machine : nil, minutes: minutes,
            incline: cardio && settings.contains(.incline) ? incline : nil,
            speed: cardio && settings.contains(.speed) ? speed : nil,
            level: cardio && settings.contains(.level) ? level : nil,
            zone: cardio ? zone : nil,
            link: kind == .stretch ? linkURL?.absoluteString : nil
        )
        if let existing = editingPlan {
            plan.id = existing.id
            plan.createdAt = existing.createdAt
            // A weekly plan keeps the week it started and the weeks it skips.
            plan.date = existing.weekly && weekly ? existing.date : Schedule.dateKey(date)
            plan.skips = weekly ? existing.skips : nil
        }
        return plan
    }

    // MARK: - The two ways out

    private var actions: some View {
        VStack(spacing: SL.Space.s1) {
            if editingPlan != nil {
                Button("Save") {
                    if let plan = planSnapshot { app.savePlan(plan) }
                    onClose()
                }
                .buttonStyle(SLPrimaryButtonStyle())
                Button { confirmsRemovePlan = true } label: { Text("Remove").foregroundStyle(SL.Signal.loss) }
                    .buttonStyle(SLQuietButtonStyle())
            } else if planDate != nil {
                Button(weekly ? "Plan every \(weekday)" : "Plan for \(weekday)") {
                    if let plan = planSnapshot { app.savePlan(plan) }
                    onSaved?()
                    onClose()
                }
                .buttonStyle(SLPrimaryButtonStyle())
            } else if logDate != nil {
                Button("Log for \(weekday)") { log(from: nil) }
                    .buttonStyle(SLPrimaryButtonStyle())
            } else if let editing {
                Button("Save") { log(from: editing) }
                    .buttonStyle(SLPrimaryButtonStyle())
                Button { confirmsDelete = true } label: { Text("Delete").foregroundStyle(SL.Signal.loss) }
                    .buttonStyle(SLQuietButtonStyle())
            } else {
                Button { start() } label: {
                    Label(kind == .warmup ? "Start warm-up" : "Start \(minutes)-min timer", systemImage: "play.fill")
                }
                .buttonStyle(SLPrimaryButtonStyle())
                Button("Already done? Log it") { log(from: nil) }
                    .buttonStyle(SLQuietButtonStyle())
            }
        }
        .padding(.top, SL.Space.s2)
    }

    // MARK: - The timer

    private func elapsed(at now: Date) -> TimeInterval {
        guard let startedAt else { return 0 }
        return max(0, (pausedAt ?? now).timeIntervalSince(startedAt) - pausedFor)
    }

    private func start() {
        startedAt = Date()
        pausedAt = nil
        pausedFor = 0
        finished = false
        UIApplication.shared.isIdleTimerDisabled = true
        scheduleNotice(after: Double(steps.reduce(0, +)))
    }

    private func togglePause() {
        if let pausedAt {
            pausedFor += Date().timeIntervalSince(pausedAt)
            self.pausedAt = nil
            scheduleNotice(after: Double(steps.reduce(0, +)) - elapsed(at: Date()))
        } else {
            pausedAt = Date()
            Self.cancelNotice()
        }
    }

    /// Jumps to the start of the next move.
    private func skip(from index: Int) {
        guard let startedAt else { return }
        let target = RoutineClock.start(of: index + 1, durations: steps)
        let shift = target - elapsed(at: Date())
        self.startedAt = startedAt.addingTimeInterval(-shift)
        if pausedAt == nil { scheduleNotice(after: Double(steps.reduce(0, +)) - target) }
    }

    private var timer: some View {
        TimelineView(.periodic(from: .now, by: 0.25)) { context in
            let ran = elapsed(at: context.date)
            let position = RoutineClock.position(durations: steps, elapsed: ran)
            VStack(spacing: 0) {
                timerFace(position: position, ran: ran)
                Spacer(minLength: SL.Space.s4)
                timerActions(position: position)
            }
            .onChange(of: position == nil) { _, done in
                if done { finished = true }
            }
        }
    }

    private func timerFace(position: (index: Int, remaining: Double)?, ran: TimeInterval) -> some View {
        let total = Double(steps.reduce(0, +))
        return VStack(spacing: SL.Space.s3) {
            Text(timerTitle)
                .slLead()
                .foregroundStyle(SL.Ink.secondary)
                .padding(.top, SL.Space.s6)
            if kind == .warmup, let position {
                let move = warmup.moves[position.index]
                Text(move.name)
                    .font(.sl(SL.TypeSize.title, SL.Weight.semibold))
                    .foregroundStyle(SL.Ink.primary)
                    .multilineTextAlignment(.center)
                Text(move.detail)
                    .slBody()
                    .foregroundStyle(SL.Ink.secondary)
            }
            Text(position.map { RoutineClock.label($0.remaining) } ?? "Done")
                .font(.sl(76, SL.Weight.semibold))
                .monospacedDigit()
                .foregroundStyle(position == nil ? SL.Signal.action : SL.Ink.primary)
                .contentTransition(.numericText())
                .accessibilityLabel(position == nil ? "Done" : "\(Int(position!.remaining.rounded(.up))) seconds left")
            ProgressView(value: min(ran, total), total: max(total, 1))
                .tint(SL.Ink.secondary)
                .frame(maxWidth: 240)
            if kind == .warmup, let position, position.index + 1 < warmup.moves.count {
                Text("Next: \(warmup.moves[position.index + 1].name)")
                    .slMeta()
                    .foregroundStyle(SL.Ink.tertiary)
            } else if kind == .cardio {
                Text(cardioSnapshot.summary.replacingOccurrences(of: "\(minutes) min · ", with: ""))
                    .slMeta()
                    .foregroundStyle(SL.Ink.tertiary)
            }
            if kind == .stretch, let url = linkURL {
                Button { openURL(url) } label: { Text("Open video").padding(.horizontal, SL.Space.s4) }
                    .buttonStyle(SLOutlineButtonStyle())
                    .fixedSize()
                    .padding(.top, SL.Space.s2)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private var timerTitle: String {
        switch kind {
        case .cardio: return machine.title
        case .stretch: return "Stretching"
        case .warmup: return workout.map { "Warm-up for \($0.short)" } ?? "Warm-up"
        }
    }

    private func timerActions(position: (index: Int, remaining: Double)?) -> some View {
        VStack(spacing: SL.Space.s2) {
            Button(position == nil ? "Log it" : "Finish and log") { log(from: nil) }
                .buttonStyle(SLPrimaryButtonStyle())
            if position != nil {
                HStack(spacing: SL.Space.s2) {
                    Button(pausedAt == nil ? "Pause" : "Resume") { togglePause() }
                        .buttonStyle(SLOutlineButtonStyle())
                    if kind == .warmup, let position, position.index + 1 < warmup.moves.count {
                        Button("Next move") { skip(from: position.index) }
                            .buttonStyle(SLOutlineButtonStyle())
                    }
                }
            }
            Button {
                startedAt = nil
                pausedAt = nil
                UIApplication.shared.isIdleTimerDisabled = false
                Self.cancelNotice()
            } label: {
                Text("Stop without logging").foregroundStyle(SL.Ink.secondary)
            }
            .buttonStyle(SLQuietButtonStyle())
        }
    }

    // MARK: - Logging

    /// What the sheet holds now, as it would be kept.
    private var cardioSnapshot: DayActivity {
        let settings = machine.settings
        return DayActivity(
            date: Schedule.dateKey(Date()), kind: .cardio, machine: machine, minutes: minutes,
            incline: settings.contains(.incline) ? incline : nil,
            speed: settings.contains(.speed) ? speed : nil,
            level: settings.contains(.level) ? level : nil,
            zone: zone
        )
    }

    private func log(from existing: DayActivity?) {
        var minutesDone = kind == .warmup ? max(1, warmup.minutes) : minutes
        if startedAt != nil {
            let total = Double(steps.reduce(0, +))
            minutesDone = max(1, Int((min(elapsed(at: Date()), total) / 60).rounded()))
        }
        var activity: DayActivity
        switch kind {
        case .cardio:
            activity = cardioSnapshot
        case .stretch:
            activity = DayActivity(date: Schedule.dateKey(Date()), kind: .stretch, minutes: minutes,
                                   link: linkURL?.absoluteString)
        case .warmup:
            activity = DayActivity(date: Schedule.dateKey(Date()), kind: .warmup, minutes: minutesDone,
                                   moves: warmup.moves.map(\.name))
        }
        activity.minutes = minutesDone
        activity.planID = startedPlan?.id
        if let logDate {
            // Kept on its own day, at noon, so it sorts within that day.
            activity.date = Schedule.dateKey(logDate)
            activity.loggedAt = (Calendar.current.date(bySettingHour: 12, minute: 0, second: 0, of: logDate) ?? logDate).timeIntervalSince1970
        }
        if let existing {
            activity.id = existing.id
            activity.date = existing.date
            activity.loggedAt = existing.loggedAt
            if existing.kind == .warmup, startedAt == nil {
                activity.moves = existing.moves
                activity.minutes = existing.minutes
            }
        }
        app.saveActivity(activity)
        UIApplication.shared.isIdleTimerDisabled = false
        Self.cancelNotice()
        onSaved?()
        onClose()
    }

    // MARK: - The notice when time is up

    private static let noticeID = "setline.activity.finished"

    /// Only where notifications are already allowed: the timer never asks.
    private func scheduleNotice(after seconds: Double) {
        Self.cancelNotice()
        guard seconds >= 5 else { return }
        let title = timerTitle
        Task {
            let center = UNUserNotificationCenter.current()
            guard await center.notificationSettings().authorizationStatus == .authorized else { return }
            let content = UNMutableNotificationContent()
            content.title = "\(title) done"
            content.body = "Open Setline to log it."
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
            try? await center.add(UNNotificationRequest(identifier: Self.noticeID, content: content, trigger: trigger))
        }
    }

    private static func cancelNotice() {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [noticeID])
    }
}
