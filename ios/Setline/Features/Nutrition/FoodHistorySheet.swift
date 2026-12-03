import SwiftUI
import SetlineCore

/// Everything that was logged, a month at a time.
///
/// On top, the month as a calendar: a day with food on it is filled, with a
/// dot for how it landed against the kcal goal — lime on it, white a normal
/// swing either way, amber further off, a ring when it was only partly
/// logged. Under it every logged day of that month, newest first: what it
/// came to, from what hour to what hour, and each food at the time it was
/// logged. A day in the calendar scrolls to it; "Edit this day" shows it on
/// the Nutrition screen, where it can be added to and changed.
struct FoodHistorySheet: View {
    @Environment(AppState.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// Shows a day, by its date key, on the Nutrition screen.
    let onOpen: (String) -> Void
    let onClose: () -> Void

    /// The month on show, as its first day.
    @State private var month = FoodHistorySheet.firstOfMonth(Date())

    /// "21:40" in the time column; it grows with the text.
    @ScaledMetric(relativeTo: .body) private var timeWidth: CGFloat = 42

    /// A day of the month with food on it.
    private struct LoggedDay: Identifiable {
        let key: String
        let date: Date
        let summary: NutritionDay
        let fit: NutritionHistory.KcalFit
        /// Still being eaten: never called short or partly logged.
        let isToday: Bool
        var id: String { key }
    }

    var body: some View {
        let byDay = Dictionary(grouping: app.nutritionEntries, by: \.date)
        let todayKey = Schedule.dateKey(Date())
        let loggedKeys = byDay.keys.filter { $0 <= todayKey }.sorted()
        let days = monthDays(byDay, todayKey: todayKey)
        return ScrollViewReader { proxy in
            SLSheet(title: "History", subtitle: subtitle(loggedKeys), onClose: onClose) {
                VStack(alignment: .leading, spacing: SL.Space.s5) {
                    monthCard(days, first: loggedKeys.first, proxy: proxy)
                    if days.isEmpty {
                        emptyMonth
                    } else {
                        LazyVStack(alignment: .leading, spacing: SL.Space.s4) {
                            ForEach(days) { day in
                                dayCard(day).id(day.key)
                            }
                        }
                    }
                }
                .padding(.top, SL.Space.s2)
            }
        }
    }

    // MARK: - The month

    private var hasGoal: Bool { (app.targets?.calories ?? 0) > 0 }

    static func firstOfMonth(_ date: Date) -> Date {
        let calendar = Calendar.current
        return calendar.date(from: calendar.dateComponents([.year, .month], from: date)) ?? date
    }

    /// "38 days logged since 12 Oct"
    private func subtitle(_ keys: [String]) -> String {
        guard let first = keys.first.flatMap({ Schedule.date(fromKey: $0) }) else { return "Nothing logged yet" }
        let sameYear = Calendar.current.isDate(first, equalTo: Date(), toGranularity: .year)
        let since = sameYear
            ? first.formatted(.dateTime.day().month(.abbreviated))
            : first.formatted(.dateTime.day().month(.abbreviated).year())
        return "\(keys.count) \(keys.count == 1 ? "day" : "days") logged since \(since)"
    }

    /// The month's days with food on them, newest first.
    private func monthDays(_ byDay: [String: [NutritionEntry]], todayKey: String) -> [LoggedDay] {
        let calendar = Calendar.current
        guard let range = calendar.range(of: .day, in: .month, for: month) else { return [] }
        return range.reversed().compactMap { number -> LoggedDay? in
            guard let date = calendar.date(byAdding: .day, value: number - 1, to: month) else { return nil }
            let key = Schedule.dateKey(date)
            guard key <= todayKey, let entries = byDay[key], !entries.isEmpty else { return nil }
            let summary = NutritionDay(dateKey: key, entries: entries, targets: app.targets)
            let isToday = key == todayKey
            let fit = NutritionHistory.fit(calories: summary.calories, target: app.targets?.calories,
                                           judgesCompleteness: !isToday)
            return LoggedDay(key: key, date: date, summary: summary, fit: fit, isToday: isToday)
        }
    }

    private func monthCard(_ days: [LoggedDay], first: String?, proxy: ScrollViewProxy) -> some View {
        let thisMonth = Self.firstOfMonth(Date())
        let earliest = first.flatMap { Schedule.date(fromKey: $0) }.map(Self.firstOfMonth) ?? thisMonth
        let byKey = Dictionary(uniqueKeysWithValues: days.map { ($0.key, $0) })
        // At the largest sizes the month goes above its arrows, so
        // "November" is never broken in two to make room for them.
        let large = typeSize.isAccessibilitySize
        let head = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
            : AnyLayout(HStackLayout(spacing: SL.Space.s1))
        return VStack(alignment: .leading, spacing: SL.Space.s3) {
            head {
                Text(month.formatted(.dateTime.month(.wide).year()))
                    .slLead()
                    .foregroundStyle(SL.Ink.primary)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                if !large { Spacer(minLength: SL.Space.s2) }
                HStack(spacing: 0) {
                    pageButton(.chevronLeft, label: "Earlier month", enabled: month > earliest) { step(-1) }
                    pageButton(.chevronRight, label: "Later month", enabled: month < thisMonth) { step(1) }
                }
                .padding(.leading, large ? -5 : 0)
            }
            .frame(minHeight: SL.Space.hitMin)
            VStack(spacing: SL.Space.s1) {
                weekdayRow
                monthGrid(byKey, proxy: proxy)
            }
            monthSummary(days)
            if hasGoal { legend }
        }
        .padding(.horizontal, SL.Space.s4)
        .padding(.top, SL.Space.s2)
        .padding(.bottom, SL.Space.s4)
        .historyWell()
    }

    private func step(_ months: Int) {
        guard let next = Calendar.current.date(byAdding: .month, value: months, to: month) else { return }
        withAnimation(.easeOut(duration: SL.Motion.duration(SL.Motion.fast, reduceMotion: reduceMotion))) {
            month = next
        }
    }

    private func pageButton(_ glyph: SLGlyph.Name, label: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            SLGlyph(name: glyph, size: 13, fixed: true)
                .foregroundStyle(enabled ? SL.Ink.primary : SL.Ink.tertiary.opacity(0.5))
                .frame(width: 34, height: 34)
                .background(Circle().fill(SL.Surface.raised2))
                .frame(width: SL.Space.hitMin, height: SL.Space.hitMin)
                .contentShape(Rectangle())
        }
        .buttonStyle(SLPressStyle(scale: 0.9))
        .disabled(!enabled)
        .accessibilityLabel(label)
    }

    /// "Mo Tu We …", from the week's first day where the phone has it.
    private var weekdayRow: some View {
        let calendar = Calendar.current
        let symbols = calendar.shortStandaloneWeekdaySymbols
        let start = calendar.firstWeekday - 1
        let ordered = Array(symbols[start...] + symbols[..<start]).map { String($0.prefix(2)) }
        return HStack(spacing: 4) {
            ForEach(ordered.indices, id: \.self) { index in
                Text(ordered[index])
                    .font(.slCapped(SL.TypeSize.micro, SL.Weight.semibold, maxScale: 1.4))
                    .foregroundStyle(SL.Ink.tertiary)
                    .frame(maxWidth: .infinity)
            }
        }
        .accessibilityHidden(true)
    }

    private func monthGrid(_ byKey: [String: LoggedDay], proxy: ScrollViewProxy) -> some View {
        let calendar = Calendar.current
        let count = calendar.range(of: .day, in: .month, for: month)?.count ?? 30
        let lead = (calendar.component(.weekday, from: month) - calendar.firstWeekday + 7) % 7
        let slots: [Int?] = Array(repeating: nil, count: lead) + (1...count).map { $0 }
        let padded = slots + Array(repeating: nil, count: (7 - slots.count % 7) % 7)
        let weeks = stride(from: 0, to: padded.count, by: 7).map { Array(padded[$0 ..< $0 + 7]) }
        return VStack(spacing: 4) {
            ForEach(weeks.indices, id: \.self) { row in
                HStack(spacing: 4) {
                    ForEach(0 ..< 7, id: \.self) { column in
                        slot(weeks[row][column], byKey: byKey, proxy: proxy)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func slot(_ number: Int?, byKey: [String: LoggedDay], proxy: ScrollViewProxy) -> some View {
        if let number, let date = Calendar.current.date(byAdding: .day, value: number - 1, to: month) {
            let key = Schedule.dateKey(date)
            let todayKey = Schedule.dateKey(Date())
            dayCell(number, date: date, day: byKey[key], isToday: key == todayKey, isFuture: key > todayKey, proxy: proxy)
        } else {
            Color.clear.frame(maxWidth: .infinity, minHeight: 44)
        }
    }

    private func dayCell(_ number: Int, date: Date, day: LoggedDay?, isToday: Bool, isFuture: Bool, proxy: ScrollViewProxy) -> some View {
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
        let ink: Color = day != nil ? SL.Ink.primary : isFuture ? SL.Ink.tertiary.opacity(0.45) : SL.Ink.tertiary
        return Button {
            guard let day else { return }
            withAnimation(.easeOut(duration: SL.Motion.duration(SL.Motion.base, reduceMotion: reduceMotion))) {
                proxy.scrollTo(day.key, anchor: .top)
            }
        } label: {
            VStack(spacing: 3) {
                Text("\(number)")
                    .font(.slCapped(SL.TypeSize.meta, day == nil ? SL.Weight.regular : SL.Weight.semibold, maxScale: 1.4))
                    .slNumerals()
                    .foregroundStyle(ink)
                mark(day)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(shape.fill(day == nil ? Color.clear : SL.Surface.raised2))
            .overlay(shape.strokeBorder(isToday ? SL.Ink.primary.opacity(0.7) : Color.clear, lineWidth: 1.5))
            .contentShape(shape)
        }
        .buttonStyle(SLPressStyle(scale: 0.92))
        .disabled(day == nil)
        .accessibilityLabel(cellLabel(date, day: day, isToday: isToday))
        .accessibilityHint(day == nil ? "" : "Shows this day below")
    }

    /// The dot under a day: how it landed, at a glance.
    @ViewBuilder
    private func mark(_ day: LoggedDay?) -> some View {
        if let day, day.fit == .partial {
            Circle().strokeBorder(SL.Ink.secondary, lineWidth: 1.2).frame(width: 6, height: 6)
        } else if let day {
            Circle().fill(markInk(day)).frame(width: 6, height: 6)
        } else {
            Color.clear.frame(width: 6, height: 6)
        }
    }

    private func markInk(_ day: LoggedDay) -> Color {
        if day.fit == .onGoal { return SL.Signal.action }
        if day.isToday, case .short = day.fit { return SL.Ink.secondary }
        if day.fit.isMeaningful { return SL.Signal.attention }
        if day.fit == .noGoal { return SL.Ink.secondary }
        return SL.Ink.primary.opacity(0.75)
    }

    private func cellLabel(_ date: Date, day: LoggedDay?, isToday: Bool) -> String {
        let name = isToday ? "Today" : date.formatted(.dateTime.weekday(.wide).day().month(.wide))
        guard let day else { return "\(name), nothing logged" }
        var words = "\(name), \(app.display.kcal(Decimal(day.summary.calories)))"
        if let chip = chip(day) { words += ", \(chip.text)" }
        return words
    }

    /// "12 days logged · 5 on target", and the month's average of whole days.
    private func monthSummary(_ days: [LoggedDay]) -> some View {
        let complete = days.filter { !$0.isToday && $0.fit != .partial }
        let onTarget = days.filter { $0.fit == .onGoal }.count
        let average = complete.isEmpty ? nil : complete.reduce(0) { $0 + $1.summary.calories } / Double(complete.count)
        var headline = "\(days.count) \(days.count == 1 ? "day" : "days") logged"
        if hasGoal, !days.isEmpty { headline += " · \(onTarget) on target" }
        return VStack(alignment: .leading, spacing: 2) {
            Text(headline)
                .slBody(SL.Weight.semibold)
                .slNumerals()
                .foregroundStyle(SL.Ink.primary)
            if let average {
                Text("\(app.display.whole(Decimal(average.rounded()))) kcal a day on average, over \(complete.count) whole \(complete.count == 1 ? "day" : "days")")
                    .slMeta()
                    .slNumerals()
                    .foregroundStyle(SL.Ink.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.top, SL.Space.s1)
        .accessibilityElement(children: .combine)
    }

    private var legend: some View {
        let items: [(String, Color, Bool)] = [
            ("On target", SL.Signal.action, false),
            ("A bit off", SL.Ink.primary.opacity(0.75), false),
            ("Further off", SL.Signal.attention, false),
            ("Partly logged", SL.Ink.secondary, true),
        ]
        let row = ForEach(items.indices, id: \.self) { index in
            HStack(spacing: 5) {
                if items[index].2 {
                    Circle().strokeBorder(items[index].1, lineWidth: 1.2).frame(width: 6, height: 6)
                } else {
                    Circle().fill(items[index].1).frame(width: 6, height: 6)
                }
                Text(items[index].0)
                    .font(.sl(SL.TypeSize.micro, SL.Weight.medium))
                    .foregroundStyle(SL.Ink.secondary)
                    .fixedSize()
            }
        }
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: SL.Space.s3) { row }
            VStack(alignment: .leading, spacing: SL.Space.s1) { row }
        }
        .accessibilityHidden(true)
    }

    private var emptyMonth: some View {
        let current = month == Self.firstOfMonth(Date())
        return Text(current ? "Nothing logged this month yet." : "Nothing was logged in \(month.formatted(.dateTime.month(.wide))).")
            .slBody()
            .foregroundStyle(SL.Ink.secondary)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(SL.Space.s4)
            .historyWell()
    }

    // MARK: - A day

    private func dayCard(_ day: LoggedDay) -> some View {
        let sections = day.summary.sections.filter { !$0.isEmpty }
        let timed = day.summary.entries.contains { time($0) != nil }
        return VStack(alignment: .leading, spacing: 0) {
            dayHead(day)
                .padding(.horizontal, SL.Space.s4)
                .padding(.top, SL.Space.s4)
                .padding(.bottom, SL.Space.s3)
            ForEach(sections) { section in
                SLHairline()
                mealBlock(section, timed: timed)
            }
            SLHairline()
            editButton(day)
        }
        .historyWell()
    }

    private func dayHead(_ day: LoggedDay) -> some View {
        let summary = day.summary
        let count = summary.entries.count
        let meta = [timeSpan(summary.entries), "\(count) \(count == 1 ? "food" : "foods")"]
            .compactMap { $0 }
            .joined(separator: " · ")
        let title = Text(Self.dayTitle(day.date))
            .slLead()
            .foregroundStyle(SL.Ink.primary)
            .accessibilityAddTraits(.isHeader)
        let total = (Text(app.display.whole(Decimal(summary.calories.rounded())))
            .font(.sl(SL.TypeSize.lead, SL.Weight.bold))
            .foregroundColor(SL.Ink.primary)
            + Text(" kcal").font(.sl(SL.TypeSize.meta, SL.Weight.medium)).foregroundColor(SL.Ink.secondary))
            .slNumerals()
        return VStack(alignment: .leading, spacing: SL.Space.s2) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
                    title.lineLimit(1)
                    Spacer(minLength: SL.Space.s2)
                    total.fixedSize()
                }
                VStack(alignment: .leading, spacing: 2) {
                    title.fixedSize(horizontal: false, vertical: true)
                    total
                }
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: SL.Space.s2) {
                    Text(meta).slMeta().slNumerals().foregroundStyle(SL.Ink.secondary).lineLimit(1)
                    Spacer(minLength: SL.Space.s2)
                    fitChip(day)
                }
                VStack(alignment: .leading, spacing: SL.Space.s1) {
                    Text(meta).slMeta().slNumerals().foregroundStyle(SL.Ink.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                    fitChip(day)
                }
            }
            if hasGoal { kcalBar(day) }
            Text("\(grams(summary.protein)) protein · \(grams(summary.carbs)) carbs · \(grams(summary.fat)) fat")
                .slMeta()
                .slNumerals()
                .foregroundStyle(SL.Ink.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }

    private func grams(_ value: Double) -> String { "\(app.display.whole(Decimal(value.rounded()))) g" }

    /// The day against its goal: white until it is reached, lime on it,
    /// amber only once it is well past.
    private func kcalBar(_ day: LoggedDay) -> some View {
        let target = Double(app.targets?.calories ?? 0)
        let share = target > 0 ? min(1, day.summary.calories / target) : 0
        let ink: Color = {
            if day.fit == .onGoal { return SL.Signal.action }
            if case .over(meaningful: true) = day.fit { return SL.Signal.attention }
            if day.fit == .partial { return SL.Ink.secondary }
            return SL.Ink.primary
        }()
        return GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(SL.Surface.raised2)
                Capsule().fill(ink).frame(width: max(4, proxy.size.width * share))
            }
        }
        .frame(height: 4)
        .accessibilityHidden(true)
    }

    private struct Chip {
        let text: String
        let ink: Color
        let check: Bool
    }

    private func chip(_ day: LoggedDay) -> Chip? {
        guard let target = app.targets?.calories, target > 0 else { return nil }
        let gap = app.display.whole(Decimal(abs(day.summary.calories - Double(target)).rounded()))
        switch day.fit {
        case .onGoal: return Chip(text: "On target", ink: SL.Signal.action, check: true)
        case .over(let meaningful):
            return Chip(text: "\(gap) over", ink: meaningful ? SL.Signal.attention : SL.Ink.secondary, check: false)
        case .short(let meaningful):
            if day.isToday { return Chip(text: "\(gap) to go", ink: SL.Ink.secondary, check: false) }
            return Chip(text: "\(gap) under", ink: meaningful ? SL.Signal.attention : SL.Ink.secondary, check: false)
        case .partial: return Chip(text: "Partly logged", ink: SL.Ink.secondary, check: false)
        default: return nil
        }
    }

    @ViewBuilder
    private func fitChip(_ day: LoggedDay) -> some View {
        if let chip = chip(day) {
            HStack(spacing: 3) {
                if chip.check { SLGlyph(name: .check, size: 10, fixed: true) }
                Text(chip.text).font(.sl(SL.TypeSize.micro, SL.Weight.semibold)).slNumerals()
            }
            .foregroundStyle(chip.ink)
            .padding(.horizontal, SL.Space.s2)
            .frame(minHeight: 24)
            .background(Capsule().fill(chip.ink.opacity(0.14)))
            .fixedSize()
        }
    }

    private func mealBlock(_ section: MealSection, timed: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
                Text(section.title.uppercased())
                    .font(.sl(SL.TypeSize.micro, SL.Weight.semibold))
                    .tracking(SL.TypeSize.micro * 0.06)
                    .foregroundStyle(SL.Ink.secondary)
                Spacer(minLength: SL.Space.s2)
                Text(app.display.kcal(Decimal(section.calories.rounded())))
                    .font(.sl(SL.TypeSize.micro, SL.Weight.semibold))
                    .slNumerals()
                    .foregroundStyle(SL.Ink.tertiary)
            }
            .padding(.top, SL.Space.s3)
            .padding(.bottom, SL.Space.s1)
            .accessibilityElement(children: .combine)
            // A time is written once for foods logged together, as a chat
            // writes it once for messages sent together.
            ForEach(Array(section.entries.enumerated()), id: \.element.id) { index, entry in
                let repeats = index > 0 && time(section.entries[index - 1]) == time(entry)
                item(entry, timed: timed, showsTime: !repeats)
            }
        }
        .padding(.horizontal, SL.Space.s4)
        .padding(.bottom, SL.Space.s2)
    }

    /// One food: when, what and how much, and what it came to.
    private func item(_ entry: NutritionEntry, timed: Bool, showsTime: Bool) -> some View {
        let at = time(entry)
        let large = typeSize.isAccessibilitySize
        let detail = [entry.portion, "\(app.display.whole(Decimal(entry.protein.rounded()))) g protein"]
            .compactMap { $0 }
            .joined(separator: " · ")
        return SLAdaptiveRow(spacing: SL.Space.s3) {
            if timed {
                Text(showsTime ? at ?? "–" : "")
                    .slMeta(SL.Weight.semibold)
                    .slNumerals()
                    .foregroundStyle(at == nil ? SL.Ink.tertiary : SL.Ink.secondary)
                    .lineLimit(1)
                    .frame(width: large ? nil : timeWidth, alignment: .leading)
            }
        } main: {
            VStack(alignment: .leading, spacing: 1) {
                Text(entry.name)
                    .slBody()
                    .foregroundStyle(SL.Ink.primary)
                    .lineLimit(large ? 4 : 2)
                    .fixedSize(horizontal: false, vertical: true)
                Text(detail.slUnbroken)
                    .slMeta()
                    .slNumerals()
                    .foregroundStyle(SL.Ink.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        } trailing: {
            Text(app.display.whole(Decimal(entry.calories.rounded())))
                .slBody(SL.Weight.semibold)
                .slNumerals()
                .foregroundStyle(SL.Ink.primary)
                .fixedSize()
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([at.map { "At \($0)" }, entry.name, entry.portion, app.display.kcal(Decimal(entry.calories.rounded()))]
            .compactMap { $0 }
            .joined(separator: ", "))
    }

    private func editButton(_ day: LoggedDay) -> some View {
        Button { onOpen(day.key) } label: {
            HStack(spacing: 6) {
                Text(day.isToday ? "Edit today" : "Edit this day")
                    .slMeta(SL.Weight.semibold)
                Spacer(minLength: SL.Space.s2)
                SLGlyph(name: .chevronRight, size: 11)
            }
            .foregroundStyle(SL.Ink.secondary)
            .padding(.horizontal, SL.Space.s4)
            .frame(minHeight: SL.Space.hitMin)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint("Shows it on the Nutrition screen, to add or change food")
    }

    // MARK: - Hours

    /// The hour a food was logged, as long as it was logged on its own day:
    /// something added to yesterday this morning has no hour of its own.
    private func time(_ entry: NutritionEntry) -> String? {
        guard let at = entry.loggedAt, Schedule.dateKey(at) == entry.date else { return nil }
        return app.display.clock(at)
    }

    /// "8:12 – 21:40", from the first food of the day to the last.
    private func timeSpan(_ entries: [NutritionEntry]) -> String? {
        let moments = entries.compactMap { entry -> Date? in
            guard let at = entry.loggedAt, Schedule.dateKey(at) == entry.date else { return nil }
            return at
        }
        guard let first = moments.min(), let last = moments.max() else { return nil }
        let from = app.display.clock(first)
        let to = app.display.clock(last)
        return from == to ? "at \(from)" : "\(from) – \(to)"
    }

    /// "Today", "Yesterday", "Tuesday 1 Dec", with the year once it is not this one.
    private static func dayTitle(_ day: Date) -> String {
        let calendar = Calendar.current
        if calendar.isDateInToday(day) { return "Today" }
        if calendar.isDateInYesterday(day) { return "Yesterday" }
        if calendar.isDate(day, equalTo: Date(), toGranularity: .year) {
            return day.formatted(.dateTime.weekday(.wide).day().month(.abbreviated))
        }
        return day.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated).year())
    }
}

private extension View {
    /// A well on the sheet: the ground inside the hairline, as Add food's
    /// earlier days are drawn.
    func historyWell() -> some View {
        background(RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous).fill(SL.Surface.ground))
            .overlay(
                RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous)
                    .strokeBorder(SL.Surface.hairline, lineWidth: SL.Metric.border)
            )
    }
}
