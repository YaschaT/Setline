import XCTest
@testable import SetlineCore

/// The date helpers every read goes through no longer build a formatter per
/// call; they must still write exactly what those formatters wrote.
final class HotPathDateTests: XCTestCase {

    private var dates: [Date] {
        let start = Date(timeIntervalSince1970: 1_700_000_000)
        // Every 7 h 13 min for two years: every weekday, both DST switches, midnights.
        return (0..<2_500).map { start.addingTimeInterval(Double($0) * 26_000) }
    }

    func testDateKeyMatchesTheFormatter() {
        for zone in ["Europe/Brussels", "America/Los_Angeles", "Pacific/Auckland", "UTC"] {
            for identifier in [Calendar.Identifier.gregorian, .iso8601] {
                var calendar = Calendar(identifier: identifier)
                calendar.timeZone = TimeZone(identifier: zone)!
                let formatter = DateFormatter()
                formatter.calendar = calendar
                formatter.locale = Locale(identifier: "en_US_POSIX")
                formatter.timeZone = calendar.timeZone
                formatter.dateFormat = "yyyy-MM-dd"
                for date in dates {
                    XCTAssertEqual(Schedule.dateKey(date, calendar: calendar), formatter.string(from: date))
                }
            }
        }
    }

    /// The hand-read ISO dates must be the very same `Date` the formatter
    /// returns, not merely close: dates are compared and used as keys.
    func testHandReadISODatesAreTheFormattersDates() throws {
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let whole = ISO8601DateFormatter()
        whole.formatOptions = [.withInternetDateTime]
        var generator = SystemRandomNumberGenerator()
        var strings: [String] = ["2024-02-29T23:59:59.999Z", "2000-01-01T00:00:00.000Z", "1999-12-31T23:59:59Z", "2100-03-01T00:00:00.001Z"]
        for _ in 0..<4_000 {
            let date = Date(timeIntervalSince1970: Double.random(in: 0...4_102_444_800, using: &generator))
            strings.append(fractional.string(from: date))
            strings.append(whole.string(from: date))
        }
        for string in strings {
            let hand = try XCTUnwrap(ISOFormatters.utcDate(string), string)
            let formatter = try XCTUnwrap(fractional.date(from: string) ?? whole.date(from: string), string)
            XCTAssertEqual(hand.timeIntervalSinceReferenceDate.bitPattern, formatter.timeIntervalSinceReferenceDate.bitPattern, string)
        }
        // Not the two shapes: left to the formatter.
        for other in ["2026-02-30T10:00:00Z", "2026-10-11T08:30:00+02:00", "2026-10-11T08:30:00.25Z", "2026-10-11 08:30:00Z", "2026-10-11T24:00:00Z", "2026-10-11T08:30:00.250Zx"] {
            XCTAssertNil(ISOFormatters.utcDate(other), other)
        }
        XCTAssertEqual(LegacyAdapter.isoDate("2026-10-11T08:30:00+02:00"), whole.date(from: "2026-10-11T06:30:00Z"))
    }

    func testWholeNumberStringsReadAsBefore() {
        for text in ["0", "8", "80", "-5", "007", "123456789012345678", "1234567890123456789", "", "-", "8.5", "47,5", " 8", "8 ", "--1", "1-"] {
            XCTAssertEqual(JSONValue.string(text).decimalValue, Decimal(string: text.replacingOccurrences(of: ",", with: ".")), text)
        }
    }

    func testWeekdayLabelMatchesTheFormatter() {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.dateFormat = "EEEEEE"
        for date in dates {
            XCTAssertEqual(Schedule.weekdayLabel(date), formatter.string(from: date).replacingOccurrences(of: ".", with: ""))
        }
    }

    func testISODatesStillReadBothShapes() throws {
        let withMillis = try XCTUnwrap(LegacyAdapter.isoDate("2026-10-11T08:30:00.250Z"))
        let without = try XCTUnwrap(LegacyAdapter.isoDate("2026-10-11T08:30:00Z"))
        XCTAssertEqual(withMillis.timeIntervalSince(without), 0.25, accuracy: 0.0001)
        XCTAssertEqual(LegacyAdapter.isoString(withMillis), "2026-10-11T08:30:00.250Z")
        XCTAssertNil(LegacyAdapter.isoDate("2026-10-11"))
    }

    func testISODatesAreSafeFromManyThreads() {
        DispatchQueue.concurrentPerform(iterations: 2_000) { index in
            let date = Date(timeIntervalSince1970: Double(index) * 3_600)
            XCTAssertEqual(LegacyAdapter.isoDate(LegacyAdapter.isoString(date)), date)
        }
    }
}
