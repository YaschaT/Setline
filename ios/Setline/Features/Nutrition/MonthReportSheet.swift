import SwiftUI
import UIKit
import SetlineCore

/// A month of eating, to take to a dietitian.
///
/// It opens on the verdict — "You're doing well", or the few things worth a
/// look, in the month's own numbers — with the way to share it right under
/// it: the share sheet, or the same as plain text to paste anywhere. Under
/// that the month as a dietitian reads it: kcal, protein, carbs and fat a
/// day against the targets, how many days were logged and how many in full,
/// then week by week. Only complete days count in an average, as they do
/// everywhere else, and the page says so.
struct MonthReportSheet: View {
    @Environment(AppState.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// Any day of the month to show.
    let month: Date
    let onClose: () -> Void

    /// The text was just copied: the button says so for a moment.
    @State private var copied = false

    var body: some View {
        let report = MonthReport.make(entries: app.nutritionEntries, targets: app.targets, month: month)
        return SLSheet(title: report.title, subtitle: subtitle(report), onClose: onClose) {
            VStack(alignment: .leading, spacing: SL.Space.s5) {
                if report.logged == 0 {
                    nothingLogged(report)
                } else {
                    VStack(alignment: .leading, spacing: SL.Space.s3) {
                        verdict(report)
                        actions(report)
                    }
                    averagesCard(report)
                    daysCard(report)
                    weeksCard(report)
                    if report.hasTargets {
                        Text("Averages count complete days only: a day under half your calorie target is taken as partly logged.")
                            .slMeta()
                            .foregroundStyle(SL.Ink.tertiary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .padding(.top, SL.Space.s2)
        }
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(2.5))
            copied = false
        }
    }

    private func subtitle(_ report: MonthReport) -> String {
        if report.isOngoing, let period = report.period { return "So far · \(period)" }
        return "For your dietitian"
    }

    // MARK: - The verdict

    /// The headline in lime only when the month went well; what to look at
    /// under it, one line each.
    private func verdict(_ report: MonthReport) -> some View {
        let well = report.verdict == .doingWell
        return VStack(alignment: .leading, spacing: SL.Space.s2) {
            HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
                if well {
                    SLGlyph(name: .check, size: 15, fixed: true)
                        .foregroundStyle(SL.Signal.action)
                        .accessibilityHidden(true)
                }
                Text(report.headline)
                    .font(.sl(SL.TypeSize.title, SL.Weight.bold))
                    .foregroundStyle(well ? SL.Signal.action : SL.Ink.primary)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
            }
            Text(report.detail)
                .slBody()
                .slNumerals()
                .foregroundStyle(SL.Ink.secondary)
                .fixedSize(horizontal: false, vertical: true)
            if !report.points.isEmpty {
                VStack(alignment: .leading, spacing: SL.Space.s2) {
                    ForEach(report.points.indices, id: \.self) { index in
                        pointLine(report.points[index])
                    }
                }
                .padding(.top, SL.Space.s1)
            }
        }
        .padding(SL.Space.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .reportWell()
        .accessibilityElement(children: .combine)
    }

    private func pointLine(_ point: MonthReport.Point) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
            Circle()
                .fill(SL.Ink.secondary)
                .frame(width: 5, height: 5)
                .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 }
            Text(point.text(display: app.display))
                .slBody()
                .slNumerals()
                .foregroundStyle(SL.Ink.primary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    // MARK: - Sharing

    /// The share sheet, and the same text to paste into an email or a chat.
    private func actions(_ report: MonthReport) -> some View {
        let text = report.text(display: app.display)
        return VStack(spacing: SL.Space.s1) {
            ShareLink(item: text, subject: Text("Nutrition summary · \(report.title)")) {
                HStack(spacing: 10) {
                    Image(systemName: "square.and.arrow.up")
                        .font(.system(size: 16, weight: .semibold))
                    Text("Share with your dietitian")
                }
            }
            .buttonStyle(SLPrimaryButtonStyle())
            Button {
                UIPasteboard.general.string = text
                withAnimation(.easeOut(duration: SL.Motion.duration(SL.Motion.fast, reduceMotion: reduceMotion))) {
                    copied = true
                }
            } label: {
                HStack(spacing: 6) {
                    if copied { SLGlyph(name: .check, size: 12, fixed: true) }
                    Text(copied ? "Copied" : "Copy as text")
                }
                .font(.sl(SL.TypeSize.body, SL.Weight.semibold))
                .foregroundStyle(SL.Ink.secondary)
                .frame(maxWidth: .infinity, minHeight: SL.Space.hitMin)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Copies the summary to paste into an email or a message")
        }
    }

    // MARK: - A day on average

    /// Kcal and the three macros a day, each against its target, with how
    /// it landed in words: lime on target, amber only well off.
    private func averagesCard(_ report: MonthReport) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            cardHead("Average a day", detail: report.averages.map { "\($0.days) complete \($0.days == 1 ? "day" : "days")" })
            if let averages = report.averages {
                averageRow("Calories", value: averages.calories, target: Double(report.targets?.calories ?? 0), unit: "kcal",
                           fit: kcalFit(averages.calories, report: report))
                ForEach(Macro.allCases, id: \.self) { macro in
                    SLHairline()
                    let target = MacroAverages.target(macro, in: report.targets)
                    averageRow(macro.label, value: averages.value(of: macro), target: target, unit: "g",
                               fit: macroFit(macro, average: averages.value(of: macro), target: target))
                }
            } else {
                Text("No complete days yet.")
                    .slBody()
                    .foregroundStyle(SL.Ink.secondary)
                    .padding(.vertical, SL.Space.s2)
            }
        }
        .padding(.horizontal, SL.Space.s4)
        .padding(.bottom, SL.Space.s2)
        .reportWell()
    }

    private struct Fit {
        let text: String
        let ink: Color
        let check: Bool
    }

    private func kcalFit(_ average: Double, report: MonthReport) -> Fit? {
        guard let target = report.targets?.calories, target > 0 else { return nil }
        let gap = app.display.whole(Decimal(abs(average - Double(target)).rounded()))
        switch NutritionHistory.fit(calories: average, target: target, judgesCompleteness: false) {
        case .onGoal: return Fit(text: "On target", ink: SL.Signal.action, check: true)
        case .over(let meaningful): return Fit(text: "\(gap) over", ink: meaningful ? SL.Signal.attention : SL.Ink.secondary, check: false)
        case .short(let meaningful): return Fit(text: "\(gap) under", ink: meaningful ? SL.Signal.attention : SL.Ink.secondary, check: false)
        default: return nil
        }
    }

    private func macroFit(_ macro: Macro, average: Double, target: Double) -> Fit? {
        guard let fit = MacroFit.judge(macro, average: average, target: target) else { return nil }
        let gap = "\(app.display.whole(Decimal(abs(average - target).rounded()))) g"
        switch fit {
        case .onTarget: return Fit(text: "On target", ink: SL.Signal.action, check: true)
        case .over(let meaningful): return Fit(text: "\(gap) over", ink: meaningful ? SL.Signal.attention : SL.Ink.secondary, check: false)
        case .under(let meaningful):
            // Protein short of its target is the one shortfall worth a word.
            let ink = meaningful || macro == .protein ? SL.Signal.attention : SL.Ink.secondary
            return Fit(text: "\(gap) under", ink: ink, check: false)
        }
    }

    /// "Protein   152 / 165 g   ✓ On target"
    private func averageRow(_ name: String, value: Double, target: Double, unit: String, fit: Fit?) -> some View {
        let figure = (Text(app.display.whole(Decimal(value.rounded())))
            .font(.sl(SL.TypeSize.body, SL.Weight.semibold))
            .foregroundColor(SL.Ink.primary)
            + Text(target > 0 ? " / \(app.display.whole(Decimal(target))) \(unit)" : " \(unit)")
            .font(.sl(SL.TypeSize.meta, SL.Weight.regular))
            .foregroundColor(SL.Ink.secondary))
            .slNumerals()
        let label = fit.map { fit in
            HStack(spacing: 3) {
                if fit.check { SLGlyph(name: .check, size: 10, fixed: true) }
                Text(fit.text).slMeta(SL.Weight.semibold).slNumerals()
            }
            .foregroundStyle(fit.ink)
        }
        return ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
                Text(name).slBody().foregroundStyle(SL.Ink.primary).frame(width: 76, alignment: .leading)
                figure.lineLimit(1)
                Spacer(minLength: SL.Space.s2)
                label?.fixedSize()
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(name).slBody().foregroundStyle(SL.Ink.primary)
                figure.fixedSize(horizontal: false, vertical: true)
                label
            }
        }
        .padding(.vertical, SL.Space.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([
            name,
            target > 0
                ? "\(app.display.whole(Decimal(value.rounded()))) \(unit == "g" ? "grams" : unit) a day, target \(app.display.whole(Decimal(target)))"
                : "\(app.display.whole(Decimal(value.rounded()))) \(unit == "g" ? "grams" : unit) a day",
            fit?.text,
        ].compactMap { $0 }.joined(separator: ", "))
    }

    // MARK: - Days

    /// How much of the month the averages stand on: days logged, the ones
    /// logged in full, and those on the kcal target.
    private func daysCard(_ report: MonthReport) -> some View {
        var stats: [(value: String, label: String)] = [
            ("\(report.logged) of \(report.counted)", "days logged"),
        ]
        if report.hasTargets {
            stats.append(("\(report.complete)", report.complete == 1 ? "complete day" : "complete days"))
            stats.append(("\(report.daysOnCalories)", "on kcal target"))
        }
        return HStack(alignment: .top, spacing: SL.Space.s3) {
            ForEach(stats.indices, id: \.self) { index in
                VStack(alignment: .leading, spacing: 2) {
                    Text(stats[index].value)
                        .font(.sl(SL.TypeSize.lead, SL.Weight.bold))
                        .slNumerals()
                        .foregroundStyle(SL.Ink.primary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                    Text(stats[index].label)
                        .slMeta()
                        .foregroundStyle(SL.Ink.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(SL.Space.s4)
        .reportWell()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(stats.map { "\($0.value) \($0.label)" }.joined(separator: ", "))
    }

    // MARK: - Week by week

    private func weeksCard(_ report: MonthReport) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            cardHead("Week by week", detail: "a day on average")
            ForEach(Array(report.weeks.enumerated()), id: \.element.id) { index, week in
                if index > 0 { SLHairline() }
                weekRow(week)
            }
        }
        .padding(.horizontal, SL.Space.s4)
        .padding(.bottom, SL.Space.s2)
        .reportWell()
    }

    /// "2–8 Nov · 6 days" over "2,310 kcal · 150 g protein · …"
    private func weekRow(_ week: MonthReport.Week) -> some View {
        let days = week.averages.map { "\($0.days) \($0.days == 1 ? "day" : "days")" }
        let line: String = {
            if let averages = week.averages { return MonthReport.line(averages, display: app.display) }
            return week.logged > 0 ? "No complete days · \(week.logged) logged" : "Nothing logged"
        }()
        return VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
                Text(week.label)
                    .slBody(SL.Weight.semibold)
                    .slNumerals()
                    .foregroundStyle(week.averages == nil ? SL.Ink.secondary : SL.Ink.primary)
                Spacer(minLength: SL.Space.s2)
                if let days {
                    Text(days).slMeta().slNumerals().foregroundStyle(SL.Ink.tertiary).fixedSize()
                }
            }
            Text(line)
                .slMeta()
                .slNumerals()
                .foregroundStyle(week.averages == nil ? SL.Ink.tertiary : SL.Ink.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.vertical, SL.Space.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func cardHead(_ title: String, detail: String?) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: SL.Space.s2) {
            Text(title)
                .slBody(SL.Weight.semibold)
                .foregroundStyle(SL.Ink.primary)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: SL.Space.s2)
            if let detail {
                Text(detail).slMeta().slNumerals().foregroundStyle(SL.Ink.tertiary)
            }
        }
        .padding(.top, SL.Space.s4)
        .padding(.bottom, SL.Space.s1)
    }

    private func nothingLogged(_ report: MonthReport) -> some View {
        let name = report.month.formatted(.dateTime.month(.wide))
        return Text(report.isOngoing
                    ? "Nothing logged in \(name) yet. The summary fills in as the days go by."
                    : "Nothing was logged in \(name).")
            .slBody()
            .foregroundStyle(SL.Ink.secondary)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(SL.Space.s4)
            .reportWell()
    }
}

private extension View {
    /// A well on the sheet, as History draws its own.
    func reportWell() -> some View {
        background(RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous).fill(SL.Surface.ground))
            .overlay(
                RoundedRectangle(cornerRadius: SL.Radius.lg, style: .continuous)
                    .strokeBorder(SL.Surface.hairline, lineWidth: SL.Metric.border)
            )
    }
}
