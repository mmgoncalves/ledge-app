import XCTest
@testable import Ledge

final class CalendarDateTests: XCTestCase {
    private let saoPaulo = TimeZone(identifier: "America/Sao_Paulo")!

    /// 10/03/2026 à meia-noite UTC, como a API envia.
    private let apiDate = Date(timeIntervalSince1970: 1_773_100_800)

    func test_format_keepsTheDaySentByTheAPI() {
        XCTAssertEqual(CalendarDate.format(apiDate, "dd/MM/yyyy"), "10/03/2026")
    }

    func test_localDate_keepsTheSameDayWestOfUTC() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = saoPaulo

        let local = CalendarDate.localDate(from: apiDate, calendar: calendar)

        XCTAssertEqual(CalendarDate.apiString(from: local, timeZone: saoPaulo), "2026-03-10")
    }
}
