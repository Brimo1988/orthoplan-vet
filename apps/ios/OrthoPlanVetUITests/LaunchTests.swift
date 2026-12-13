import XCTest

final class LaunchTests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    private func launch(_ extra: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-uitest"] + extra
        app.launch()
        return app
    }

    func testAppLaunchesOnCases() throws {
        let app = launch()
        XCTAssertTrue(app.navigationBars["Cas"].waitForExistence(timeout: 10) || app.staticTexts["OrthoPlan Vet"].waitForExistence(timeout: 5))
    }

    /// Flux complet : exemple réel → calibration → TPLO → résultats.
    func testSampleCaseFullFlow() throws {
        let app = launch()
        let sample = app.buttons["open-sample"]
        guard sample.waitForExistence(timeout: 10) else { return XCTFail("Bouton d'exemple absent") }
        sample.tap()
        let canvas = app.otherElements["workshop-canvas"].firstMatch
        XCTAssertTrue(canvas.waitForExistence(timeout: 10))
        // Calibration : deux points à 40 % de distance horizontale.
        canvas.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.8)).tap()
        canvas.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.8)).tap()
        app.buttons["validate-calibration"].tap()
        // TPLO : plateau, axe, centre.
        for (x, y) in [(0.45, 0.35), (0.6, 0.4), (0.52, 0.37), (0.48, 0.9), (0.52, 0.42)] {
            canvas.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)).tap()
        }
        XCTAssertTrue(app.otherElements["tplo-results"].waitForExistence(timeout: 5) || app.staticTexts["Angle du plateau tibial (TPA)"].exists)
        app.buttons["open-results"].tap()
        XCTAssertTrue(app.staticTexts["TPLO"].waitForExistence(timeout: 10))
    }

    func testCreateCase() throws {
        let app = launch()
        let new = app.buttons["new-case"].firstMatch
        XCTAssertTrue(new.waitForExistence(timeout: 10))
        new.tap()
        let title = app.textFields["case-title"]
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        title.tap()
        title.typeText("Fracture tibia")
        app.buttons["create-case"].tap()
        XCTAssertTrue(app.buttons["import-photos"].waitForExistence(timeout: 10))
    }

    /// Phase 8 : essai terminé → lecture seule (bandeau, création désactivée), données intactes.
    func testReadOnlyAfterTrial() throws {
        let app = launch(["-readonly"])
        XCTAssertTrue(app.otherElements["entitlement-banner"].waitForExistence(timeout: 10)
            || app.staticTexts["Lecture seule : vos cas restent consultables."].waitForExistence(timeout: 5))
        let new = app.buttons["new-case"].firstMatch
        XCTAssertTrue(new.waitForExistence(timeout: 5))
        XCTAssertFalse(new.isEnabled)
    }
}
