//
//  TimerSoundService.swift
//  NembusClip
//

import AVFoundation
import AudioToolbox
import Foundation

final class TimerSoundService: NSObject, AVAudioPlayerDelegate {
    static let shared = TimerSoundService()

    private var audioPlayer: AVAudioPlayer?
    private var registeredSoundID: SystemSoundID = 0

    override init() {
        super.init()
        if let url = findAudioURL() {
            AudioServicesCreateSystemSoundID(url as CFURL, &registeredSoundID)
        }
    }

    func findAudioURL() -> URL? {
        if let url = Bundle.main.url(forResource: "complete", withExtension: "caf") {
            return url
        }
        if let libDir = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first {
            let soundPath = libDir.appendingPathComponent("Sounds/complete.caf")
            if FileManager.default.fileExists(atPath: soundPath.path) {
                return soundPath
            }
        }
        return nil
    }

    func registerNotificationSoundInLibrary() {
        guard let srcURL = Bundle.main.url(forResource: "complete", withExtension: "caf"),
              let libraryDir = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first
        else { return }

        let soundsDir = libraryDir.appendingPathComponent("Sounds", isDirectory: true)
        try? FileManager.default.createDirectory(at: soundsDir, withIntermediateDirectories: true)
        let destURL = soundsDir.appendingPathComponent("complete.caf")
        if !FileManager.default.fileExists(atPath: destURL.path) {
            try? FileManager.default.copyItem(at: srcURL, to: destURL)
        }
    }

    func playReadySound() {
        if let soundURL = findAudioURL() {
            do {
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.playback, mode: .default, options: [.duckOthers])
                try session.setActive(true)
                audioPlayer = try AVAudioPlayer(contentsOf: soundURL)
                audioPlayer?.delegate = self
                audioPlayer?.prepareToPlay()
                if audioPlayer?.play() == true {
                    return
                }
            } catch {
                print("TimerSoundService AVAudioPlayer error: \(error.localizedDescription)")
            }
        }

        if registeredSoundID != 0 {
            AudioServicesPlayAlertSound(registeredSoundID)
        } else {
            AudioServicesPlayAlertSound(SystemSoundID(1304))
            AudioServicesPlayAlertSound(SystemSoundID(kSystemSoundID_Vibrate))
        }
    }
}
