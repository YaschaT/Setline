import XCTest
@testable import SetlineCore

/// The direct reader and writer must agree with the `Codable` path they
/// replaced, value for value and byte for byte.
final class JSONTextTests: XCTestCase {

    private func codableRead(_ text: String) throws -> JSONValue {
        try JSONDecoder().decode(JSONValue.self, from: Data(text.utf8))
    }

    private func codableWrite(_ value: JSONValue) throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return try encoder.encode(value)
    }

    private let samples = [
        #"{"a":1,"b":-2,"c":82.4,"d":"47,5","e":true,"f":false,"g":null,"h":[],"i":{}}"#,
        #"{"weight":"80","reps":"8","rir":1,"pause":"","kcal":2250.5,"tiny":0.000123,"big":12345678901234567890123}"#,
        #"[1e3, 2.5E-2, -0, 0, -0.5, 100, 9007199254740993, 123456789012345678]"#,
        #"{"note":"line\nbreak \"quoted\" back\\slash /path tab\t é 🏋️ é 😀 \u0001"}"#,
        #"  { "spaced" : [ 1 , { "x" : "y" } ] , "z" : "" }  "#,
        #"{"2026-10-11":"push","2026-10-09":"rest","B":1,"a":2,"_x":3,"a10":4,"a9":5}"#,
        #""just a string""#,
        "42",
    ]

    func testReadsWhatTheDecoderReads() throws {
        for sample in samples {
            let direct = try JSONValue(jsonText: Data(sample.utf8))
            XCTAssertEqual(direct, try codableRead(sample), sample)
        }
    }

    func testWritesWhatTheEncoderWrites() throws {
        for sample in samples {
            let value = try codableRead(sample)
            XCTAssertEqual(
                String(decoding: value.jsonText(), as: UTF8.self),
                String(decoding: try codableWrite(value), as: UTF8.self),
                sample
            )
        }
    }

    func testControlCharactersAreEscapedLikeTheEncoder() throws {
        let value = JSONValue.object(["s": .string("\u{0}\u{1}\u{8}\u{b}\u{c}\u{1f}\u{7f}")])
        XCTAssertEqual(value.jsonText(), try codableWrite(value))
    }

    func testNumbersAreWrittenAsDescriptionWritesThem() {
        var numbers: [Decimal] = [0, 1, -1, 10, 100, 2250, -40, Decimal(UInt64.max), Decimal(Int64.min)]
        numbers += ["0.5", "-0.5", "82.4", "47.5", "0.000123", "180.5", "1e3", "2.5E-2", "12345678901234567890123", "0.1", "99.99", "-0.001", "1234567.891"]
            .compactMap { Decimal(string: $0) }
        numbers += [Decimal(475) / 10, Decimal(1) / 3, Decimal(string: "0.1")! + Decimal(string: "0.2")!, Decimal(2250) * Decimal(string: "0.4")!,
                    Decimal(sign: .plus, exponent: -2, significand: 4750), Decimal(sign: .minus, exponent: 3, significand: 12), Decimal.nan]
        for _ in 0..<2_000 {
            numbers.append(Decimal(Int.random(in: -1_000_000...1_000_000)) / Decimal([1, 10, 100, 1000].randomElement()!))
            numbers.append(Decimal(string: String(format: "%.2f", Double.random(in: 0...500)))!)
        }
        for number in numbers {
            var writer = JSONTextWriter()
            writer.write(number: number)
            XCTAssertEqual(String(decoding: writer.bytes, as: UTF8.self), number.description, "\(number)")
        }
    }

    func testRejectsBrokenText() {
        for broken in [#"{"a":1"#, #"{"a" 1}"#, #"[1,]"#, #"{"a":01}"#, #"{"a":"x}"#, #"tru"#, #"{"a":1} x"#, #""\ud800""#, "{\"a\":\"\u{1}\"}"] {
            XCTAssertThrowsError(try JSONValue(jsonText: Data(broken.utf8)), broken)
        }
    }

    func testLegacyStateRoundTripsThroughText() throws {
        let state = LegacyState(raw: [
            "sessions": .array([.object(["id": .string("s1"), "date": .string("2026-10-11T08:00:00.000Z"), "completion": .number(100)])]),
            "targets": .object(["calories": .number(2250), "protein": .number(Decimal(string: "180.5")!)]),
        ])
        let reread = try LegacyState(data: state.encoded())
        XCTAssertEqual(JSONValue.object(reread.raw), JSONValue.object(state.raw))
    }

    func testRealBackupReadsAndWritesLikeCodable() throws {
        guard let data = Fixtures.backupData else {
            throw XCTSkip("PRIVATE-DATA/yascha-training-backup.json not present")
        }
        let direct = try JSONValue(jsonText: data)
        let codable = try JSONDecoder().decode(JSONValue.self, from: data)
        XCTAssertEqual(direct, codable)
        XCTAssertEqual(direct.jsonText(), try codableWrite(codable))
    }
}
