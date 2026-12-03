import SwiftUI
import UIKit

extension Color {
    /// Couleur dynamique clair/sombre à partir de composantes RVB (0…1), utilisée par les jetons générés.
    init(light: (Double, Double, Double), dark: (Double, Double, Double)) {
        self.init(uiColor: UIColor { traits in
            let c = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: c.0, green: c.1, blue: c.2, alpha: 1)
        })
    }
}
