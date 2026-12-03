import XCTest

final class LaunchTests: XCTestCase {
    func testAppLaunchesOnHome() throws {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.otherElements["home"].waitForExistence(timeout: 10) || app.staticTexts["OrthoPlan Vet"].waitForExistence(timeout: 5))
    }
}
