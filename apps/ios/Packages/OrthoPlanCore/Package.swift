// swift-tools-version: 5.10
// Port Swift de @orthoplan/core. Validé avec les MÊMES cas de référence JSON que la version TypeScript.
import PackageDescription

let package = Package(
    name: "OrthoPlanCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "OrthoPlanCore", targets: ["OrthoPlanCore"])],
    targets: [
        .target(name: "OrthoPlanCore"),
        .testTarget(name: "OrthoPlanCoreTests", dependencies: ["OrthoPlanCore"]),
    ]
)
