//
//  NembusWidgetLiveActivity.swift
//  NembusWidget
//
//  Created by Suleman Azeem Khan on 10/12/2026.
//

import ActivityKit
import WidgetKit
import SwiftUI

struct NembusWidgetAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        // Dynamic stateful properties about your activity go here!
        var emoji: String
    }

    // Fixed non-changing properties about your activity go here!
    var name: String
}

struct NembusWidgetLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: NembusWidgetAttributes.self) { context in
            // Lock screen/banner UI goes here
            VStack {
                Text("Hello \(context.state.emoji)")
            }
            .activityBackgroundTint(Color.cyan)
            .activitySystemActionForegroundColor(Color.black)

        } dynamicIsland: { context in
            DynamicIsland {
                // Expanded UI goes here.  Compose the expanded UI through
                // various regions, like leading/trailing/center/bottom
                DynamicIslandExpandedRegion(.leading) {
                    Text("Leading")
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text("Trailing")
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text("Bottom \(context.state.emoji)")
                    // more content
                }
            } compactLeading: {
                Text("L")
            } compactTrailing: {
                Text("T \(context.state.emoji)")
            } minimal: {
                Text(context.state.emoji)
            }
            .widgetURL(URL(string: "http://www.apple.com"))
            .keylineTint(Color.red)
        }
    }
}

extension NembusWidgetAttributes {
    fileprivate static var preview: NembusWidgetAttributes {
        NembusWidgetAttributes(name: "World")
    }
}

extension NembusWidgetAttributes.ContentState {
    fileprivate static var smiley: NembusWidgetAttributes.ContentState {
        NembusWidgetAttributes.ContentState(emoji: "😀")
     }
     
     fileprivate static var starEyes: NembusWidgetAttributes.ContentState {
         NembusWidgetAttributes.ContentState(emoji: "🤩")
     }
}

#Preview("Notification", as: .content, using: NembusWidgetAttributes.preview) {
   NembusWidgetLiveActivity()
} contentStates: {
    NembusWidgetAttributes.ContentState.smiley
    NembusWidgetAttributes.ContentState.starEyes
}
