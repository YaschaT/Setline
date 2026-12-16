import SwiftUI
import SetlineCore

/// Everything that was logged, a month at a time.
///
/// On top, the month as a calendar: a day with food on it is filled, and a
/// dot marks only what stands out — lime on target, amber well off, a ring
/// when it was only partly logged. Under it the month in three numbers, then
/// every logged day, newest first, folded to one line: what it came to and
/// how it landed. A day opens to its foods, each at the time it was logged;
/// a day in the calendar opens it and scrolls to it. "Edit this day" shows
/// it on the Nutrition screen, where it can be added to and changed. The
/// first visit opens with how to read it, in the account's own numbers; the
/// legend brings that back.
struct FoodHistorySheet: View {
    @Environment(AppState.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// Shows a day, by its date key, on the Nutrition screen.
    let onOpen: (String) -> Void
    let onClose: () -> Void

    /// The month on show, as its first day.
    @State private var month = FoodHistorySheet.firstOfMonth(Date())
    /// The days opened to their foods, by date key.
    @State private var open: Set<String> = []
    /// Whether "How to read your history" has been put away.
    @AppStorage("setline.history.introSeen") private var introSeen = false
    /// The month whose summary for a dietitian is open.
    @State private var report: ReportMonth?

    private struct ReportMonth: Identifiable {
        let month: Date
        var id: Date { month }
    }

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
                    if !introSeen, !loggedKeys.isEmpty {
                        intro.id("intro")
                    }
                    monthCard(days, first: loggedKeys.first, proxy: proxy)
                    if days.isEmpty {
                        emptyMonth(firstEver: loggedKeys.isEmpty)
                    } else {
                        dayList(days)
                    }
                }
                .padding(.top, SL.Space.s2)
            }
            .sheet(item: $report) { which in
                MonthReportSheet(month: which.month, onClose: { report = nil })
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
            if hasGoal, introSeen { legend(proxy) }
            SLHairline()
            monthSummary(days)
            if !days.isEmpty { reportLink }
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
                open.insert(day.key)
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
        .accessibilityHint(day == nil ? "" : "Opens this day below")
    }

    /// The dot under a day, only where it stands out: on target, well off,
    /// or partly logged. A day a little either side keeps just its fill.
    @ViewBuilder
    private func mark(_ day: LoggedDay?) -> some View {
        if let day, day.fit == .partial {
            mark(ink: SL.Ink.secondary, ring: true)
        } else if let day, let ink = markInk(day) {
            mark(ink: ink, ring: false)
        } else {
            Color.clear.frame(width: 6, height: 6)
        }
    }

    private func markInk(_ day: LoggedDay) -> Color? {
        if day.fit == .onGoal { return SL.Signal.action }
        if day.isToday, case .short = day.fit { return nil }
        return day.fit.isMeaningful ? SL.Signal.attention : nil
    }

    private func cellLabel(_ date: Date, day: LoggedDay?, isToday: Bool) -> String {
        let name = isToday ? "Today" : date.formatted(.dateTime.weekday(.wide).day().month(.wide))
        guard let day else { return "\(name), nothing logged" }
        var words = "\(name), \(app.display.kcal(Decimal(day.summary.calories)))"
        if let chip = chip(day) { words += ", \(chip.text)" }
        return words
    }

    /// The month in three numbers: days logged, days on target, and the
    /// average of its whole days.
    private func monthSummary(_ days: [LoggedDay]) -> some View {
        let complete = days.filter { !$0.isToday && $0.fit != .partial }
        let onTarget = days.filter { $0.fit == .onGoal }.count
        let average = complete.isEmpty ? nil : complete.reduce(0) { $0 + $1.summary.calories } / Double(complete.count)
        var stats: [(value: String, label: String)] = [("\(days.count)", days.count == 1 ? "day logged" : "days logged")]
        if hasGoal { stats.append(("\(onTarget)", "on target")) }
        if let average { stats.append((app.display.whole(Decimal(average.rounded())), "kcal a day")) }
        var spoken = "\(days.count) \(days.count == 1 ? "day" : "days") logged"
        if hasGoal { spoken += ", \(onTarget) on target" }
        if let average {
            spoken += ", \(app.display.kcal(Decimal(average.rounded()))) a day on average over \(complete.count) whole \(complete.count == 1 ? "day" : "days")"
        }
        return HStack(alignment: .top, spacing: SL.Space.s3) {
            ForEach(stats.indices, id: \.self) { index in
                VStack(alignment: .leading, spacing: 2) {
                    Text(stats[index].value)
                        .font(.sl(SL.TypeSize.lead, SL.Weight.bold))
                        .slNumerals()
                        .foregroundStyle(SL.Ink.primary)
                    Text(stats[index].label)
                        .slMeta()
                        .foregroundStyle(SL.Ink.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken)
    }

    /// The month to take to a dietitian: its averages, its weeks and a
    /// verdict, ready to share. The month running so far, too.
    private var reportLink: some View {
        let current = month == Self.firstOfMonth(Date())
        return Button { report = ReportMonth(month: month) } label: {
            HStack(spacing: SL.Space.s3) {
                Image(systemName: "doc.text")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(SL.Ink.secondary)
                    .frame(width: 22)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Summary for your dietitian")
                        .slBody(SL.Weight.semibold)
                        .foregroundStyle(SL.Ink.primary)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(current ? "This month so far: averages, weight and advice" : "Averages, weight and advice for next month")
                        .slMeta()
                        .foregroundStyle(SL.Ink.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: SL.Space.s2)
                SLGlyph(name: .chevronRight, size: 11)
                    .foregroundStyle(SL.Ink.tertiary)
                    .accessibilityHidden(true)
            }
            .padding(SL.Space.s3)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous).fill(SL.Surface.raised2))
            .contentShape(Rectangle())
        }
        .buttonStyle(SLPressStyle(scale: 0.98))
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens the month's summary, to share")
    }

    /// Only the marks there are: a day a little off has none. A tap brings
    /// back how to read them.
    private func legend(_ proxy: ScrollViewProxy) -> some View {
        let items: [(String, Color, Bool)] = [
            ("On target", SL.Signal.action, false),
            ("Well off", SL.Signal.attention, false),
            ("Partly logged", SL.Ink.secondary, true),
        ]
        let row = ForEach(items.indices, id: \.self) { index in
            HStack(spacing: 5) {
                mark(ink: items[index].1, ring: items[index].2)
                Text(items[index].0)
                    .font(.sl(SL.TypeSize.micro, SL.Weight.medium))
                    .foregroundStyle(SL.Ink.secondary)
                    .fixedSize()
            }
        }
        let info = Image(systemName: "info.circle")
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(SL.Ink.tertiary)
        return Button {
            withAnimation(.easeOut(duration: SL.Motion.duration(SL.Motion.base, reduceMotion: reduceMotion))) {
                introSeen = false
                proxy.scrollTo("intro", anchor: .top)
            }
        } label: {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: SL.Space.s4) { row; Spacer(minLength: 0); info }
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: SL.Space.s1) { row }
                    Spacer(minLength: 0)
                    info
                }
            }
            .frame(minHeight: SL.Space.hitMin)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("What the marks mean")
        .accessibilityHint("Shows how to read your history")
    }

    private func mark(ink: Color, ring: Bool) -> some View {
        Group {
            if ring {
                Circle().strokeBorder(ink, lineWidth: 1.2)
            } else {
                Circle().fill(ink)
            }
        }
        .frame(width: 6, height: 6)
    }

    /// How to read the page, the first time: each mark in the account's own
    /// numbers, and where the foods are.
    private var intro: some View {
        let target = Double(app.targets?.calories ?? 0)
        let band = app.display.kcal(Decimal(NutritionHistory.calorieBand))
        let far = app.display.kcal(Decimal(max(NutritionHistory.calorieBand, target * NutritionHistory.meaningfulShare).rounded()))
        let half = app.display.kcal(Decimal((target * NutritionHistory.completeShare).rounded()))
        let rows: [IntroRow] = hasGoal
            ? [
                IntroRow(ink: SL.Signal.action, ring: false, title: "On target", detail: "within \(band) of your \(app.display.kcal(Decimal(target)))"),
                IntroRow(ink: nil, ring: false, title: "No dot", detail: "a little over or under"),
                IntroRow(ink: SL.Signal.attention, ring: false, title: "Well off", detail: "more than \(far) over or under"),
                IntroRow(ink: SL.Ink.secondary, ring: true, title: "Partly logged", detail: "under \(half), so it's left out of your average"),
            ]
            : []
        return VStack(alignment: .leading, spacing: SL.Space.s3) {
            Text("How to read your history")
                .slBody(SL.Weight.semibold)
                .foregroundStyle(SL.Ink.primary)
                .accessibilityAddTraits(.isHeader)
            Text(hasGoal
                 ? "Every day you log is in the calendar and the list. Each one shows how it landed against your target:"
                 : "Every day you log is in the calendar and the list. Set a calorie target in Plan, and each day shows how it landed.")
                .slMeta()
                .foregroundStyle(SL.Ink.secondary)
                .fixedSize(horizontal: false, vertical: true)
            if !rows.isEmpty {
                VStack(alignment: .leading, spacing: SL.Space.s2) {
                    ForEach(rows, id: \.title) { introLine($0) }
                }
            }
            Text("Tap a day to see what you ate and when, split into the same four meals as on Nutrition: breakfast, lunch, dinner and snacks.")
                .slMeta()
                .foregroundStyle(SL.Ink.secondary)
                .fixedSize(horizontal: false, vertical: true)
            Button {
                withAnimation(.easeOut(duration: SL.Motion.duration(SL.Motion.base, reduceMotion: reduceMotion))) {
                    introSeen = true
                }
            } label: {
                Text("Got it")
                    .slBody(SL.Weight.semibold)
                    .foregroundStyle(SL.Ink.primary)
                    .padding(.horizontal, SL.Space.s4)
                    .frame(minHeight: SL.Space.hitMin)
                    .background(Capsule().fill(SL.Surface.raised2))
                    .contentShape(Capsule())
            }
            .buttonStyle(SLPressStyle(scale: 0.96))
        }
        .padding(SL.Space.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .historyWell()
        .transition(.opacity)
    }

    private struct IntroRow {
        let ink: Color?
        let ring: Bool
        let title: String
        let detail: String
    }

    /// "● On target · within 100 kcal of your 2,400 kcal"
    private func introLine(_ row: IntroRow) -> some View {
        let words = Text(row.title).font(.sl(SL.TypeSize.meta, SL.Weight.semibold)).foregroundColor(SL.Ink.primary)
            + Text(" · \(row.detail)").font(.sl(SL.TypeSize.meta, SL.Weight.regular)).foregroundColor(SL.Ink.secondary)
        return HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
            swatch(row)
                .frame(width: 12)
                // Centred on the words' lower case, not sat on their line.
                .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 }
            words
                .slNumerals()
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func swatch(_ row: IntroRow) -> some View {
        if let ink = row.ink {
            mark(ink: ink, ring: row.ring)
        } else {
            // A filled day with no dot, as the calendar draws it.
            RoundedRectangle(cornerRadius: 2, style: .continuous)
                .fill(SL.Surface.raised2)
                .frame(width: 10, height: 10)
        }
    }

    private func emptyMonth(firstEver: Bool) -> some View {
        let current = month == Self.firstOfMonth(Date())
        let text = firstEver
            ? "Your history fills in as you log food: every day, what you ate and when, and how it landed against your target."
            : current ? "Nothing logged this month yet." : "Nothing was logged in \(month.formatted(.dateTime.month(.wide)))."
        return Text(text)
            .slBody()
            .foregroundStyle(SL.Ink.secondary)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(SL.Space.s4)
            .historyWell()
    }

    // MARK: - A day

    /// Every logged day of the month, one line each, in one well.
    private func dayList(_ days: [LoggedDay]) -> some View {
        LazyVStack(alignment: .leading, spacing: 0) {
            ForEach(Array(days.enumerated()), id: \.element.id) { index, day in
                VStack(alignment: .leading, spacing: 0) {
                    if index > 0 { SLHairline() }
                    dayRow(day)
                    if open.contains(day.key) { dayDetail(day) }
                }
                .id(day.key)
            }
        }
        .historyWell()
    }

    /// A day folded to one line: when, how many foods and how much protein;
    /// what it came to and how it landed. A tap opens its foods.
    private func dayRow(_ day: LoggedDay) -> some View {
        let summary = day.summary
        let count = summary.entries.count
        let isOpen = open.contains(day.key)
        let meta = "\(count) \(count == 1 ? "food" : "foods") · \(grams(summary.protein)) protein"
        let fit = chip(day)
        let title = Text(Self.dayTitle(day.date))
            .slBody(SL.Weight.semibold)
            .foregroundStyle(SL.Ink.primary)
        let total = Text(app.display.kcal(Decimal(summary.calories.rounded())))
            .slBody(SL.Weight.semibold)
            .slNumerals()
            .foregroundStyle(SL.Ink.primary)
        return Button {
            withAnimation(.easeOut(duration: SL.Motion.duration(SL.Motion.base, reduceMotion: reduceMotion))) {
                if isOpen { open.remove(day.key) } else { open.insert(day.key) }
            }
        } label: {
            HStack(spacing: SL.Space.s3) {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top, spacing: SL.Space.s2) {
                        VStack(alignment: .leading, spacing: 2) {
                            title.lineLimit(1)
                            Text(meta).slMeta().slNumerals().foregroundStyle(SL.Ink.secondary).lineLimit(1)
                        }
                        Spacer(minLength: SL.Space.s2)
                        VStack(alignment: .trailing, spacing: 2) {
                            total.fixedSize()
                            if let fit { fitLabel(fit).fixedSize() }
                        }
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        title.fixedSize(horizontal: false, vertical: true)
                        total
                        if let fit { fitLabel(fit) }
                        Text(meta).slMeta().slNumerals().foregroundStyle(SL.Ink.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                // Full width either way, so every row's chevron lines up.
                .frame(maxWidth: .infinity, alignment: .leading)
                SLGlyph(name: .chevronDown, size: 12)
                    .foregroundStyle(isOpen ? SL.Ink.primary : SL.Ink.tertiary)
                    .rotationEffect(.degrees(isOpen ? 180 : 0))
                    .frame(width: 24, height: 24)
                    .background(Circle().fill(isOpen ? SL.Surface.raised2 : .clear))
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, SL.Space.s4)
            .padding(.vertical, SL.Space.s3)
            .frame(minHeight: 60)
            .contentShape(Rectangle())
        }
        .buttonStyle(SLPressStyle(scale: 0.98))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([Self.dayTitle(day.date), app.display.kcal(Decimal(summary.calories.rounded())), fit?.text, meta]
            .compactMap { $0 }
            .joined(separator: ", "))
        .accessibilityValue(isOpen ? "Open" : "Folded")
        .accessibilityHint(isOpen ? "Hides its foods" : "Shows its foods")
        .accessibilityAddTraits(.isButton)
    }

    /// An open day: its other macros and its hours, its four meals with
    /// their foods, and the way to change it. All four, always, as on the
    /// Meals card, so a meal left out reads as not logged.
    private func dayDetail(_ day: LoggedDay) -> some View {
        let summary = day.summary
        let sections = summary.sections
        let line = [
            // Protein is on the line above.
            "\(grams(summary.carbs)) carbs · \(grams(summary.fat)) fat",
            timeSpan(summary.entries),
        ].compactMap { $0 }.joined(separator: " · ")
        return VStack(alignment: .leading, spacing: 0) {
            Text(line)
                .slMeta()
                .slNumerals()
                .foregroundStyle(SL.Ink.secondary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, SL.Space.s4)
                .padding(.bottom, SL.Space.s1)
            ForEach(sections) { section in
                SLHairline()
                    .padding(.horizontal, SL.Space.s4)
                mealBlock(section)
            }
            SLHairline()
                .padding(.horizontal, SL.Space.s4)
            editButton(day)
        }
        .transition(.opacity)
    }

    private func grams(_ value: Double) -> String { "\(app.display.whole(Decimal(value.rounded()))) g" }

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

    /// How a day landed, in words, in its colour: lime only on target.
    private func fitLabel(_ chip: Chip) -> some View {
        HStack(spacing: 3) {
            if chip.check { SLGlyph(name: .check, size: 10, fixed: true) }
            Text(chip.text).slMeta(SL.Weight.semibold).slNumerals()
        }
        .foregroundStyle(chip.ink)
    }

    /// A meal as the Meals card draws it: its icon, name and what it came
    /// to, then its foods under the name. One with nothing in it is a quiet
    /// line of its own.
    private func mealBlock(_ section: MealSection) -> some View {
        let empty = section.isEmpty
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: SL.Space.s3) {
                Image(systemName: Self.mealSymbol(section.meal))
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(empty ? SL.Ink.tertiary : SL.Ink.secondary)
                    .frame(width: Self.mealIconWidth)
                    .accessibilityHidden(true)
                Text(section.title)
                    .slBody(SL.Weight.semibold)
                    .foregroundStyle(empty ? SL.Ink.secondary : SL.Ink.primary)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: SL.Space.s2)
                if empty {
                    Text("Nothing logged")
                        .slMeta()
                        .foregroundStyle(SL.Ink.tertiary)
                        .fixedSize()
                } else {
                    Text(app.display.kcal(Decimal(section.calories.rounded())))
                        .slBody(SL.Weight.semibold)
                        .slNumerals()
                        .foregroundStyle(SL.Ink.primary)
                        .fixedSize()
                }
            }
            .padding(.top, SL.Space.s3)
            .padding(.bottom, empty ? SL.Space.s2 : SL.Space.s1)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            ForEach(section.entries) { entry in
                item(entry)
            }
        }
        .padding(.horizontal, SL.Space.s4)
        .padding(.bottom, empty ? SL.Space.s1 : SL.Space.s2)
    }

    private static let mealIconWidth: CGFloat = 22

    private static func mealSymbol(_ meal: Meal) -> String {
        switch meal {
        case .ontbijt: return "sunrise.fill"
        case .lunch: return "sun.max.fill"
        case .avondeten: return "moon.fill"
        default: return "carrot.fill"
        }
    }

    /// One food, under its meal's name: what and how much, when, and what
    /// it came to.
    private func item(_ entry: NutritionEntry) -> some View {
        let at = time(entry)
        let detail = [entry.portion, at.map { "at \($0)" }].compactMap { $0 }.joined(separator: " · ")
        return HStack(alignment: .firstTextBaseline, spacing: SL.Space.s3) {
            VStack(alignment: .leading, spacing: 1) {
                Text(entry.name)
                    .slBody()
                    .foregroundStyle(SL.Ink.primary)
                    .fixedSize(horizontal: false, vertical: true)
                if !detail.isEmpty {
                    Text(detail.slUnbroken)
                        .slMeta()
                        .slNumerals()
                        .foregroundStyle(SL.Ink.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(app.display.whole(Decimal(entry.calories.rounded())))
                .slMeta()
                .slNumerals()
                .foregroundStyle(SL.Ink.secondary)
                .fixedSize()
        }
        .padding(.leading, Self.mealIconWidth + SL.Space.s3)
        .padding(.vertical, 5)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([entry.name, entry.portion, at.map { "at \($0)" }, app.display.kcal(Decimal(entry.calories.rounded()))]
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
