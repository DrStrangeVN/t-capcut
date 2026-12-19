import Foundation
import AVFoundation
import Vision
import CoreImage
import CoreGraphics
import CoreText
import ImageIO
import Metal
import Speech
import UniformTypeIdentifiers

struct FaceTrackPoint: Codable {
    let timeUs: Int64
    let centerX: Double
    let centerY: Double
    let width: Double
    let height: Double
    let confidence: Float
    let mouthActivity: Double?
    let faceCount: Int?
    let speakerIndex: Int?
}

struct FaceTrackReport: Codable {
    let width: Int
    let height: Int
    let durationUs: Int64
    let points: [FaceTrackPoint]
}

struct BenchmarkReport: Codable {
    let metalDevice: String
    let supportsAppleFamily: Bool
    let visionPersonSegmentation: Bool
    let visionFaceDetection: Bool
    let speechRecognitionAvailable: Bool
}

struct SpeechWord: Codable {
    let text: String
    let startUs: Int64
    let endUs: Int64
    let confidence: Float
}

struct SpeechSegment: Codable {
    let id: String
    let startUs: Int64
    let endUs: Int64
    let text: String
    let words: [SpeechWord]
}

struct SpeechReport: Codable {
    let engine: String
    let locale: String
    let segments: [SpeechSegment]
}

func printJson<T: Encodable>(_ value: T) {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted]
    if let data = try? encoder.encode(value), let str = String(data: data, encoding: .utf8) {
        print(str)
    }
}

func runBenchmark() {
    let device = MTLCreateSystemDefaultDevice()
    let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    let report = BenchmarkReport(
        metalDevice: device?.name ?? "Unavailable",
        supportsAppleFamily: device?.supportsFamily(.apple7) ?? false,
        visionPersonSegmentation: true,
        visionFaceDetection: true,
        speechRecognitionAvailable: recognizer?.isAvailable ?? false
    )
    printJson(report)
}

func runFaceTrack(inputPath: String, outputPath: String, sampleIntervalSec: Double = 0.25) throws {
    let url = URL(fileURLWithPath: inputPath)
    let asset = AVURLAsset(url: url)
    let sem = DispatchSemaphore(value: 0)
    var videoTrack: AVAssetTrack?
    var durationSec: Double = 0

    Task {
        let tracks = try? await asset.loadTracks(withMediaType: .video)
        videoTrack = tracks?.first
        let dur = try? await asset.load(.duration)
        durationSec = dur?.seconds ?? 0
        sem.signal()
    }
    sem.wait()

    guard let track = videoTrack else {
        throw NSError(domain: "tcapcut-vision", code: 1, userInfo: [NSLocalizedDescriptionKey: "No video track found"])
    }

    var naturalSize = CGSize(width: 1920, height: 1080)
    let sem2 = DispatchSemaphore(value: 0)
    Task {
        if let sz = try? await track.load(.naturalSize) {
            naturalSize = sz
        }
        sem2.signal()
    }
    sem2.wait()

    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.requestedTimeToleranceBefore = CMTime(seconds: 0.05, preferredTimescale: 600)
    generator.requestedTimeToleranceAfter = CMTime(seconds: 0.05, preferredTimescale: 600)
    generator.maximumSize = CGSize(width: 640, height: 640)

    var points: [FaceTrackPoint] = []
    let faceRequest = VNDetectFaceRectanglesRequest()

    var t: Double = 0
    while t <= durationSec {
        let cmTime = CMTime(seconds: t, preferredTimescale: 600)
        if let cgImg = try? generator.copyCGImage(at: cmTime, actualTime: nil) {
            let handler = VNImageRequestHandler(cgImage: cgImg, options: [:])
            try? handler.perform([faceRequest])
            if let best = faceRequest.results?.max(by: { ($0.boundingBox.width * $0.boundingBox.height) < ($1.boundingBox.width * $1.boundingBox.height) }) {
                let box = best.boundingBox
                // Vision boundingBox origin is bottom-left; convert Y to top-left normalized [0..1]
                points.append(FaceTrackPoint(
                    timeUs: Int64(t * 1_000_000.0),
                    centerX: Double(box.midX),
                    centerY: Double(1.0 - box.midY),
                    width: Double(box.width),
                    height: Double(box.height),
                    confidence: best.confidence,
                    mouthActivity: nil,
                    faceCount: faceRequest.results?.count ?? 1,
                    speakerIndex: 0
                ))
            }
        }
        t += sampleIntervalSec
    }

    let report = FaceTrackReport(
        width: Int(naturalSize.width),
        height: Int(naturalSize.height),
        durationUs: Int64(durationSec * 1_000_000.0),
        points: points
    )

    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted]
    let data = try encoder.encode(report)
    try data.write(to: URL(fileURLWithPath: outputPath))
    print("{\"ok\":true,\"points\":\(points.count)}")
}

/// Active Speaker Tracking for Long-to-Shorts 9:16 Auto-Reframe:
/// Uses Apple Vision VNDetectFaceLandmarksRequest to measure lip aperture motion across multiple faces
/// with temporal hysteresis so 9:16 crop follows whoever is actively speaking without camera jitter.
func runActiveSpeakerTrack(
    inputPath: String,
    outputPath: String,
    startSec: Double = 0,
    endSec: Double? = nil,
    sampleIntervalSec: Double = 0.20
) throws {
    let url = URL(fileURLWithPath: inputPath)
    let asset = AVURLAsset(url: url)
    let sem = DispatchSemaphore(value: 0)
    var videoTrack: AVAssetTrack?
    var durationSec: Double = 0

    Task {
        let tracks = try? await asset.loadTracks(withMediaType: .video)
        videoTrack = tracks?.first
        let dur = try? await asset.load(.duration)
        durationSec = dur?.seconds ?? 0
        sem.signal()
    }
    sem.wait()

    guard let track = videoTrack else {
        throw NSError(domain: "tcapcut-vision", code: 1, userInfo: [NSLocalizedDescriptionKey: "No video track found"])
    }

    var naturalSize = CGSize(width: 1920, height: 1080)
    let sem2 = DispatchSemaphore(value: 0)
    Task {
        if let sz = try? await track.load(.naturalSize) {
            naturalSize = sz
        }
        sem2.signal()
    }
    sem2.wait()

    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.requestedTimeToleranceBefore = CMTime(seconds: 0.06, preferredTimescale: 600)
    generator.requestedTimeToleranceAfter = CMTime(seconds: 0.06, preferredTimescale: 600)
    generator.maximumSize = CGSize(width: 640, height: 640)

    let clampedStart = max(0, min(durationSec, startSec))
    let clampedEnd = max(clampedStart, min(durationSec, endSec ?? durationSec))
    let interval = max(0.08, min(1.0, sampleIntervalSec))

    let landmarksReq = VNDetectFaceLandmarksRequest()
    var prevApertures: [(x: Double, aperture: Double)] = []
    var lastChosenX: Double? = nil
    var switchVotes = 0
    var points: [FaceTrackPoint] = []

    func computeMouthAperture(_ face: VNFaceObservation) -> Double {
        let lips = face.landmarks?.innerLips ?? face.landmarks?.outerLips
        guard let region = lips, region.pointCount >= 4 else { return 0.0 }
        let pts = region.normalizedPoints
        var minY = Double.greatestFiniteMagnitude
        var maxY = -Double.greatestFiniteMagnitude
        var minX = Double.greatestFiniteMagnitude
        var maxX = -Double.greatestFiniteMagnitude
        for p in pts {
            minY = min(minY, Double(p.y))
            maxY = max(maxY, Double(p.y))
            minX = min(minX, Double(p.x))
            maxX = max(maxX, Double(p.x))
        }
        let w = max(0.01, maxX - minX)
        let h = max(0.0, maxY - minY)
        return h / w
    }

    var t = clampedStart
    while t <= clampedEnd + 0.001 {
        let cmTime = CMTime(seconds: min(durationSec, t), preferredTimescale: 600)
        if let cgImg = try? generator.copyCGImage(at: cmTime, actualTime: nil) {
            let handler = VNImageRequestHandler(cgImage: cgImg, options: [:])
            try? handler.perform([landmarksReq])
            let faces = landmarksReq.results ?? []
            if !faces.isEmpty {
                var curApertures: [(x: Double, aperture: Double)] = []
                var scored: [(idx: Int, face: VNFaceObservation, activity: Double, score: Double)] = []

                for (fi, face) in faces.enumerated() {
                    let box = face.boundingBox
                    let cx = Double(box.midX)
                    let aperture = computeMouthAperture(face)
                    curApertures.append((x: cx, aperture: aperture))

                    // Find closest face in previous frame to compute lip motion delta
                    let prevMatch = prevApertures.min(by: { abs($0.x - cx) < abs($1.x - cx) })
                    let lipDelta = (prevMatch != nil && abs(prevMatch!.x - cx) < 0.22)
                        ? abs(aperture - prevMatch!.aperture)
                        : 0.0
                    let activity = min(1.0, lipDelta * 4.5 + max(0.0, aperture - 0.14) * 1.4)
                    let area = Double(box.width * box.height)
                    let centrality = 1.0 - min(1.0, abs(cx - 0.5) * 1.5)
                    let continuityBonus = (lastChosenX != nil && abs(lastChosenX! - cx) < 0.18) ? 0.14 : 0.0
                    let score = activity * 2.4 + area * 1.3 + centrality * 0.12 + continuityBonus
                    scored.append((idx: fi, face: face, activity: activity, score: score))
                }
                prevApertures = curApertures

                if let winner = scored.max(by: { $0.score < $1.score }) {
                    var chosen = winner
                    if let prevX = lastChosenX, abs(Double(winner.face.boundingBox.midX) - prevX) > 0.18 {
                        // Hysteresis: hold current speaker for 1 tick unless winner is decisively louder/moving
                        if let currentHold = scored.first(where: { abs(Double($0.face.boundingBox.midX) - prevX) <= 0.18 }) {
                            if winner.score < currentHold.score * 1.25 && switchVotes < 1 {
                                chosen = currentHold
                                switchVotes += 1
                            } else {
                                switchVotes = 0
                            }
                        } else {
                            switchVotes = 0
                        }
                    } else {
                        switchVotes = 0
                    }

                    let box = chosen.face.boundingBox
                    lastChosenX = Double(box.midX)
                    points.append(FaceTrackPoint(
                        timeUs: Int64(t * 1_000_000.0),
                        centerX: Double(box.midX),
                        centerY: Double(1.0 - box.midY),
                        width: Double(box.width),
                        height: Double(box.height),
                        confidence: chosen.face.confidence,
                        mouthActivity: chosen.activity,
                        faceCount: faces.count,
                        speakerIndex: chosen.idx
                    ))
                }
            }
        }
        t += interval
    }

    let report = FaceTrackReport(
        width: Int(naturalSize.width),
        height: Int(naturalSize.height),
        durationUs: Int64(durationSec * 1_000_000.0),
        points: points
    )
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted]
    let data = try encoder.encode(report)
    try data.write(to: URL(fileURLWithPath: outputPath))
    print("{\"ok\":true,\"points\":\(points.count)}")
}

func runPersonMatting(inputPath: String, outputPath: String, quality: String = "balanced") throws {
    let url = URL(fileURLWithPath: inputPath)
    let asset = AVURLAsset(url: url)

    let sem = DispatchSemaphore(value: 0)
    var videoTrack: AVAssetTrack?
    var naturalSize = CGSize(width: 1280, height: 720)
    var nominalFps: Float = 30.0
    var preferredTransform = CGAffineTransform.identity

    Task {
        let tracks = try? await asset.loadTracks(withMediaType: .video)
        videoTrack = tracks?.first
        if let vt = videoTrack {
            naturalSize = (try? await vt.load(.naturalSize)) ?? naturalSize
            nominalFps = (try? await vt.load(.nominalFrameRate)) ?? 30.0
            preferredTransform = (try? await vt.load(.preferredTransform)) ?? .identity
        }
        sem.signal()
    }
    sem.wait()

    guard let track = videoTrack else {
        throw NSError(domain: "tcapcut-vision", code: 2, userInfo: [NSLocalizedDescriptionKey: "No video track found"])
    }

    let width = max(2, Int(abs(naturalSize.width)) & ~1)
    let height = max(2, Int(abs(naturalSize.height)) & ~1)

    let reader = try AVAssetReader(asset: asset)
    let readerSettings: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
    ]
    let readerOutput = AVAssetReaderTrackOutput(track: track, outputSettings: readerSettings)
    readerOutput.alwaysCopiesSampleData = false
    guard reader.canAdd(readerOutput) else {
        throw NSError(domain: "tcapcut-vision", code: 3, userInfo: [NSLocalizedDescriptionKey: "Cannot add reader output"])
    }
    reader.add(readerOutput)

    let outUrl = URL(fileURLWithPath: outputPath)
    if FileManager.default.fileExists(atPath: outputPath) {
        try FileManager.default.removeItem(at: outUrl)
    }

    let writer = try AVAssetWriter(outputURL: outUrl, fileType: .mp4)
    let writerSettings: [String: Any] = [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: width,
        AVVideoHeightKey: height,
        AVVideoCompressionPropertiesKey: [
            AVVideoAverageBitRateKey: 4_000_000,
            AVVideoExpectedSourceFrameRateKey: nominalFps
        ]
    ]
    let writerInput = AVAssetWriterInput(mediaType: .video, outputSettings: writerSettings)
    writerInput.expectsMediaDataInRealTime = false
    writerInput.transform = preferredTransform

    let adaptorAttrs: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: width,
        kCVPixelBufferHeightKey as String: height
    ]
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: writerInput, sourcePixelBufferAttributes: adaptorAttrs)

    guard writer.canAdd(writerInput) else {
        throw NSError(domain: "tcapcut-vision", code: 4, userInfo: [NSLocalizedDescriptionKey: "Cannot add writer input"])
    }
    writer.add(writerInput)

    guard reader.startReading() else {
        throw NSError(domain: "tcapcut-vision", code: 5, userInfo: [NSLocalizedDescriptionKey: "Reader failed to start"])
    }
    writer.startWriting()
    writer.startSession(atSourceTime: .zero)

    let segRequest = VNGeneratePersonSegmentationRequest()
    segRequest.qualityLevel = quality == "accurate" ? .accurate : .balanced
    segRequest.outputPixelFormat = kCVPixelFormatType_OneComponent8

    let ciContext = CIContext(options: [.useSoftwareRenderer: false])
    var frameCount = 0

    while reader.status == .reading {
        guard let sampleBuffer = readerOutput.copyNextSampleBuffer() else { break }
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { continue }
        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)

        let handler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, options: [:])
        try handler.perform([segRequest])

        while !writerInput.isReadyForMoreMediaData {
            Thread.sleep(forTimeInterval: 0.002)
        }

        if let maskBuffer = segRequest.results?.first?.pixelBuffer {
            let maskCI = CIImage(cvPixelBuffer: maskBuffer)
            let scaleX = CGFloat(width) / maskCI.extent.width
            let scaleY = CGFloat(height) / maskCI.extent.height
            let scaledMask = maskCI.transformed(by: CGAffineTransform(scaleX: scaleX, y: scaleY))

            var outBuffer: CVPixelBuffer?
            if let pool = adaptor.pixelBufferPool {
                CVPixelBufferPoolCreatePixelBuffer(nil, pool, &outBuffer)
            }
            if let dst = outBuffer {
                ciContext.render(scaledMask, to: dst)
                adaptor.append(dst, withPresentationTime: pts)
                frameCount += 1
            }
        }
    }

    writerInput.markAsFinished()
    let finishSem = DispatchSemaphore(value: 0)
    writer.finishWriting {
        finishSem.signal()
    }
    finishSem.wait()

    print("{\"ok\":true,\"frames\":\(frameCount),\"output\":\"\(outputPath)\"}")
}

struct TextOverlaySpec: Codable {
    let text: String
    let width: Int
    let height: Int
    let fontSize: CGFloat
    let colorHex: String
    let strokeHex: String
    let strokeWidth: CGFloat
    let activeWordIndex: Int?
    let activeColorHex: String?
}

func cgColorFromHex(_ hex: String) -> CGColor {
    let clean = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
    var int: UInt64 = 0
    Scanner(string: clean).scanHexInt64(&int)
    let r, g, b, a: CGFloat
    if clean.count == 8 {
        r = CGFloat((int >> 24) & 0xFF) / 255.0
        g = CGFloat((int >> 16) & 0xFF) / 255.0
        b = CGFloat((int >> 8) & 0xFF) / 255.0
        a = CGFloat(int & 0xFF) / 255.0
    } else if clean.count == 6 {
        r = CGFloat((int >> 16) & 0xFF) / 255.0
        g = CGFloat((int >> 8) & 0xFF) / 255.0
        b = CGFloat(int & 0xFF) / 255.0
        a = 1.0
    } else {
        r = 1; g = 1; b = 1; a = 1
    }
    return CGColor(colorSpace: CGColorSpaceCreateDeviceRGB(), components: [r, g, b, a])!
}

func runRenderTextPng(specPath: String, outputPngPath: String) throws {
    let data = try Data(contentsOf: URL(fileURLWithPath: specPath))
    let spec = try JSONDecoder().decode(TextOverlaySpec.self, from: data)
    let w = max(64, spec.width)
    let h = max(64, spec.height)
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: w,
        height: h,
        bitsPerComponent: 8,
        bytesPerRow: w * 4,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
        throw NSError(domain: "tcapcut-vision", code: 6, userInfo: [NSLocalizedDescriptionKey: "Failed to create CGContext"])
    }
    ctx.clear(CGRect(x: 0, y: 0, width: w, height: h))

    let font = CTFontCreateWithName("HelveticaNeue-Bold" as CFString, max(16, spec.fontSize), nil)
    let baseColor = cgColorFromHex(spec.colorHex)
    let activeColor = cgColorFromHex(spec.activeColorHex ?? "#FFD60A")
    let strokeColor = cgColorFromHex(spec.strokeHex)

    let attr = NSMutableAttributedString(string: spec.text, attributes: [
        NSAttributedString.Key(kCTFontAttributeName as String): font,
        NSAttributedString.Key(kCTForegroundColorAttributeName as String): baseColor,
        NSAttributedString.Key(kCTStrokeColorAttributeName as String): strokeColor,
        NSAttributedString.Key(kCTStrokeWidthAttributeName as String): -abs(spec.strokeWidth)
    ])

    if let idx = spec.activeWordIndex {
        let words = spec.text.split(separator: " ", omittingEmptySubsequences: false)
        var offset = 0
        for (wi, word) in words.enumerated() {
            let len = word.count
            if wi == idx && offset + len <= spec.text.count {
                attr.addAttribute(
                    NSAttributedString.Key(kCTForegroundColorAttributeName as String),
                    value: activeColor,
                    range: NSRange(location: offset, length: len)
                )
            }
            offset += len + 1
        }
    }

    let line = CTLineCreateWithAttributedString(attr)
    let bounds = CTLineGetBoundsWithOptions(line, .useOpticalBounds)
    let drawX = max(12.0, (CGFloat(w) - bounds.width) * 0.5)
    let drawY = max(12.0, (CGFloat(h) - bounds.height) * 0.5 - bounds.minY)

    // Subtle dark glass pill behind text
    let pillRect = CGRect(
        x: drawX - 24,
        y: drawY + bounds.minY - 12,
        width: bounds.width + 48,
        height: bounds.height + 24
    )
    let pillPath = CGPath(roundedRect: pillRect, cornerWidth: 16, cornerHeight: 16, transform: nil)
    ctx.setFillColor(CGColor(red: 0.04, green: 0.06, blue: 0.1, alpha: 0.58))
    ctx.addPath(pillPath)
    ctx.fillPath()

    ctx.textPosition = CGPoint(x: drawX, y: drawY)
    CTLineDraw(line, ctx)

    guard let image = ctx.makeImage(),
          let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: outputPngPath) as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        throw NSError(domain: "tcapcut-vision", code: 7, userInfo: [NSLocalizedDescriptionKey: "Failed to encode PNG"])
    }
    CGImageDestinationAddImage(dest, image, nil)
    CGImageDestinationFinalize(dest)
    print("{\"ok\":true,\"output\":\"\(outputPngPath)\"}")
}

func runTranscribeSpeech(inputPath: String, localeId: String, outputJsonPath: String) throws {
    guard Bundle.main.object(forInfoDictionaryKey: "NSSpeechRecognitionUsageDescription") != nil else {
        throw NSError(domain: "tcapcut-vision", code: 9, userInfo: [NSLocalizedDescriptionKey: "NSSpeechRecognitionUsageDescription missing from binary Info.plist"])
    }
    let status = SFSpeechRecognizer.authorizationStatus()
    if status == .notDetermined {
        let authSem = DispatchSemaphore(value: 0)
        var granted = false
        SFSpeechRecognizer.requestAuthorization { s in
            granted = (s == .authorized)
            authSem.signal()
        }
        _ = authSem.wait(timeout: .now() + 8)
        if !granted {
            throw NSError(domain: "tcapcut-vision", code: 10, userInfo: [NSLocalizedDescriptionKey: "Speech recognition authorization denied"])
        }
    } else if status != .authorized {
        throw NSError(domain: "tcapcut-vision", code: 11, userInfo: [NSLocalizedDescriptionKey: "Speech recognition not authorized (status=\(status.rawValue))"])
    }

    let locale = localeId == "vi" ? "vi-VN" : (localeId == "en" ? "en-US" : localeId)
    guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)), recognizer.isAvailable else {
        throw NSError(domain: "tcapcut-vision", code: 12, userInfo: [NSLocalizedDescriptionKey: "SFSpeechRecognizer unavailable for locale \(locale)"])
    }

    let req = SFSpeechURLRecognitionRequest(url: URL(fileURLWithPath: inputPath))
    req.shouldReportPartialResults = false
    if recognizer.supportsOnDeviceRecognition {
        req.requiresOnDeviceRecognition = true
    }

    let recSem = DispatchSemaphore(value: 0)
    var finalText = ""
    var words: [SpeechWord] = []
    var recError: Error?

    let task = recognizer.recognitionTask(with: req) { result, error in
        if let err = error {
            recError = err
            recSem.signal()
            return
        }
        if let res = result, res.isFinal {
            finalText = res.bestTranscription.formattedString
            words = res.bestTranscription.segments.map { seg in
                let startUs = Int64(seg.timestamp * 1_000_000.0)
                let durUs = max(50_000, Int64(seg.duration * 1_000_000.0))
                return SpeechWord(
                    text: seg.substring,
                    startUs: startUs,
                    endUs: startUs + durUs,
                    confidence: seg.confidence
                )
            }
            recSem.signal()
        }
    }

    let waitRes = recSem.wait(timeout: .now() + 60)
    if waitRes == .timedOut {
        task.cancel()
        throw NSError(domain: "tcapcut-vision", code: 13, userInfo: [NSLocalizedDescriptionKey: "Speech recognition timed out"])
    }
    if let err = recError, words.isEmpty {
        throw err
    }

    // Group words into natural caption chunks (max 7 words or >600ms pause)
    var segments: [SpeechSegment] = []
    var chunk: [SpeechWord] = []
    for (idx, w) in words.enumerated() {
        if let prev = chunk.last, (chunk.count >= 7 || (w.startUs - prev.endUs) > 650_000) {
            segments.append(SpeechSegment(
                id: "seg_sf_\(segments.count)",
                startUs: chunk.first!.startUs,
                endUs: chunk.last!.endUs,
                text: chunk.map(\.text).joined(separator: " "),
                words: chunk
            ))
            chunk = []
        }
        chunk.append(w)
        if idx == words.count - 1 && !chunk.isEmpty {
            segments.append(SpeechSegment(
                id: "seg_sf_\(segments.count)",
                startUs: chunk.first!.startUs,
                endUs: chunk.last!.endUs,
                text: chunk.map(\.text).joined(separator: " "),
                words: chunk
            ))
        }
    }
    if segments.isEmpty && !finalText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        segments.append(SpeechSegment(
            id: "seg_sf_0",
            startUs: 0,
            endUs: 3_000_000,
            text: finalText,
            words: []
        ))
    }

    let report = SpeechReport(engine: "apple-speech", locale: locale, segments: segments)
    let data = try JSONEncoder().encode(report)
    try data.write(to: URL(fileURLWithPath: outputJsonPath))
    print("{\"ok\":true,\"segments\":\(segments.count)}")
}

func runListFonts() {
    let cfArr = CTFontManagerCopyAvailableFontFamilyNames() as? [String] ?? []
    let sorted = Array(Set(cfArr)).sorted()
    printJson(["fonts": sorted])
}

func runObjectMatting(inputPath: String, outputPath: String, normX: Double, normY: Double) throws {
    let url = URL(fileURLWithPath: inputPath)
    let asset = AVURLAsset(url: url)

    let sem = DispatchSemaphore(value: 0)
    var videoTrack: AVAssetTrack?
    var naturalSize = CGSize(width: 1280, height: 720)
    var nominalFps: Float = 30.0
    var preferredTransform = CGAffineTransform.identity

    Task {
        let tracks = try? await asset.loadTracks(withMediaType: .video)
        videoTrack = tracks?.first
        if let vt = videoTrack {
            naturalSize = (try? await vt.load(.naturalSize)) ?? naturalSize
            nominalFps = (try? await vt.load(.nominalFrameRate)) ?? 30.0
            preferredTransform = (try? await vt.load(.preferredTransform)) ?? .identity
        }
        sem.signal()
    }
    sem.wait()

    guard let track = videoTrack else {
        throw NSError(domain: "tcapcut-vision", code: 20, userInfo: [NSLocalizedDescriptionKey: "No video track found"])
    }

    let width = max(2, Int(abs(naturalSize.width)) & ~1)
    let height = max(2, Int(abs(naturalSize.height)) & ~1)

    let reader = try AVAssetReader(asset: asset)
    let readerOutput = AVAssetReaderTrackOutput(
        track: track,
        outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
    )
    readerOutput.alwaysCopiesSampleData = false
    guard reader.canAdd(readerOutput) else {
        throw NSError(domain: "tcapcut-vision", code: 21, userInfo: [NSLocalizedDescriptionKey: "Cannot add reader output"])
    }
    reader.add(readerOutput)

    let outUrl = URL(fileURLWithPath: outputPath)
    if FileManager.default.fileExists(atPath: outputPath) {
        try FileManager.default.removeItem(at: outUrl)
    }

    let writer = try AVAssetWriter(outputURL: outUrl, fileType: .mp4)
    let writerInput = AVAssetWriterInput(
        mediaType: .video,
        outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: width,
            AVVideoHeightKey: height,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: 4_000_000,
                AVVideoExpectedSourceFrameRateKey: nominalFps
            ]
        ]
    )
    writerInput.expectsMediaDataInRealTime = false
    writerInput.transform = preferredTransform
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(
        assetWriterInput: writerInput,
        sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: width,
            kCVPixelBufferHeightKey as String: height
        ]
    )
    guard writer.canAdd(writerInput) else {
        throw NSError(domain: "tcapcut-vision", code: 22, userInfo: [NSLocalizedDescriptionKey: "Cannot add writer input"])
    }
    writer.add(writerInput)
    guard reader.startReading() else {
        throw NSError(domain: "tcapcut-vision", code: 23, userInfo: [NSLocalizedDescriptionKey: "Reader failed"])
    }
    writer.startWriting()
    writer.startSession(atSourceTime: .zero)

    let ciContext = CIContext(options: [.useSoftwareRenderer: false])
    var frameCount = 0

    while reader.status == .reading {
        guard let sampleBuffer = readerOutput.copyNextSampleBuffer() else { break }
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { continue }
        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)

        var renderedMask: CIImage?
        if #available(macOS 14.0, *) {
            let fgRequest = VNGenerateForegroundInstanceMaskRequest()
            let handler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, options: [:])
            try? handler.perform([fgRequest])
            if let obs = fgRequest.results?.first, !obs.allInstances.isEmpty {
                let instanceMap = obs.instanceMask
                CVPixelBufferLockBaseAddress(instanceMap, .readOnly)
                let mw = CVPixelBufferGetWidth(instanceMap)
                let mh = CVPixelBufferGetHeight(instanceMap)
                let bpr = CVPixelBufferGetBytesPerRow(instanceMap)
                var chosenInstances = obs.allInstances
                if let base = CVPixelBufferGetBaseAddress(instanceMap) {
                    let px = min(mw - 1, max(0, Int(round(normX * Double(mw - 1)))))
                    let py = min(mh - 1, max(0, Int(round((1.0 - normY) * Double(mh - 1)))))
                    let label = base.advanced(by: py * bpr + px).load(as: UInt8.self)
                    if label > 0 && obs.allInstances.contains(Int(label)) {
                        chosenInstances = IndexSet(integer: Int(label))
                    }
                }
                CVPixelBufferUnlockBaseAddress(instanceMap, .readOnly)

                if let maskBuf = try? obs.generateScaledMaskForImage(forInstances: chosenInstances, from: handler) {
                    let mCI = CIImage(cvPixelBuffer: maskBuf)
                    renderedMask = mCI.transformed(by: CGAffineTransform(
                        scaleX: CGFloat(width) / max(1, mCI.extent.width),
                        y: CGFloat(height) / max(1, mCI.extent.height)
                    ))
                }
            }
        }

        while !writerInput.isReadyForMoreMediaData {
            Thread.sleep(forTimeInterval: 0.002)
        }
        if let maskImg = renderedMask, let pool = adaptor.pixelBufferPool {
            var outBuffer: CVPixelBuffer?
            CVPixelBufferPoolCreatePixelBuffer(nil, pool, &outBuffer)
            if let dst = outBuffer {
                ciContext.render(maskImg, to: dst)
                adaptor.append(dst, withPresentationTime: pts)
                frameCount += 1
            }
        }
    }

    writerInput.markAsFinished()
    let finishSem = DispatchSemaphore(value: 0)
    writer.finishWriting { finishSem.signal() }
    finishSem.wait()
    print("{\"ok\":true,\"frames\":\(frameCount),\"output\":\"\(outputPath)\"}")
}

// MARK: - Mũi 2: Real Apple Vision Object Motion Tracker (VNTrackObjectRequest)

struct ObjectTrackPoint: Codable {
    let timeUs: Int64
    let x: Double          // Top-left normalized center [0..1]
    let y: Double          // Top-left normalized center [0..1]
    let width: Double      // Normalized width [0..1]
    let height: Double     // Normalized height [0..1]
    let scale: Double      // Relative scale vs initial box
    let confidence: Float
}

struct ObjectTrackReport: Codable {
    let width: Int
    let height: Int
    let durationUs: Int64
    let fps: Double
    let autoFaceLocked: Bool
    let points: [ObjectTrackPoint]
}

func runObjectTrack(
    inputPath: String,
    outputPath: String,
    boxX: Double,
    boxY: Double,
    boxW: Double,
    boxH: Double,
    startSec: Double = 0,
    endSec: Double? = nil,
    targetFps: Double = 15.0
) throws {
    let url = URL(fileURLWithPath: inputPath)
    let asset = AVURLAsset(url: url)

    let sem = DispatchSemaphore(value: 0)
    var videoTrack: AVAssetTrack?
    var naturalSize = CGSize(width: 1920, height: 1080)
    var durationSec: Double = 0
    var preferredTransform = CGAffineTransform.identity

    Task {
        let tracks = try? await asset.loadTracks(withMediaType: .video)
        videoTrack = tracks?.first
        let dur = try? await asset.load(.duration)
        durationSec = dur?.seconds ?? 0
        if let vt = videoTrack {
            naturalSize = (try? await vt.load(.naturalSize)) ?? naturalSize
            preferredTransform = (try? await vt.load(.preferredTransform)) ?? .identity
        }
        sem.signal()
    }
    sem.wait()

    guard let track = videoTrack else {
        throw NSError(domain: "tcapcut-vision", code: 30, userInfo: [NSLocalizedDescriptionKey: "No video track found"])
    }

    let clampedStart = max(0.0, min(startSec, max(0.0, durationSec - 0.05)))
    let clampedEnd = min(durationSec, max(clampedStart + 0.05, endSec ?? durationSec))
    let fps = max(4.0, min(30.0, targetFps))
    let minStepSec = 1.0 / fps

    let reader = try AVAssetReader(asset: asset)
    reader.timeRange = CMTimeRange(
        start: CMTime(seconds: clampedStart, preferredTimescale: 600),
        duration: CMTime(seconds: clampedEnd - clampedStart, preferredTimescale: 600)
    )
    let readerOutput = AVAssetReaderTrackOutput(
        track: track,
        outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
    )
    readerOutput.alwaysCopiesSampleData = false
    guard reader.canAdd(readerOutput) else {
        throw NSError(domain: "tcapcut-vision", code: 31, userInfo: [NSLocalizedDescriptionKey: "Cannot add reader output"])
    }
    reader.add(readerOutput)
    guard reader.startReading() else {
        throw NSError(domain: "tcapcut-vision", code: 32, userInfo: [NSLocalizedDescriptionKey: "Reader failed to start"])
    }

    let seqHandler = VNSequenceRequestHandler()
    var lastObservation: VNDetectedObjectObservation?
    var initArea: Double = 0.09
    var autoFaceLocked = false
    var points: [ObjectTrackPoint] = []
    var lastRecordedSec: Double = -999.0

    let transformedSize = naturalSize.applying(preferredTransform)
    let outW = max(2, Int(abs(transformedSize.width)))
    let outH = max(2, Int(abs(transformedSize.height)))

    while reader.status == .reading {
        guard let sampleBuffer = readerOutput.copyNextSampleBuffer() else { break }
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { continue }
        let ptsSec = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
        if ptsSec - lastRecordedSec < minStepSec * 0.85 && lastObservation != nil {
            continue
        }

        if lastObservation == nil {
            var initialVisionRect: CGRect
            if boxW > 0.01 && boxH > 0.01 {
                // Convert top-left normalized (x, y, w, h) to Vision bottom-left CGRect
                let vx = max(0.0, min(0.98, boxX))
                let vw = max(0.02, min(1.0 - vx, boxW))
                let vyTop = max(0.0, min(0.98, boxY))
                let vh = max(0.02, min(1.0 - vyTop, boxH))
                initialVisionRect = CGRect(x: vx, y: max(0.0, 1.0 - vyTop - vh), width: vw, height: vh)
            } else {
                // Auto-lock onto largest face in the first frame
                let faceReq = VNDetectFaceRectanglesRequest()
                let imgHandler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, options: [:])
                try? imgHandler.perform([faceReq])
                if let bestFace = faceReq.results?.max(by: { ($0.boundingBox.width * $0.boundingBox.height) < ($1.boundingBox.width * $1.boundingBox.height) }) {
                    initialVisionRect = bestFace.boundingBox
                    autoFaceLocked = true
                } else {
                    initialVisionRect = CGRect(x: 0.35, y: 0.35, width: 0.30, height: 0.30)
                }
            }
            initArea = max(0.0004, Double(initialVisionRect.width * initialVisionRect.height))
            lastObservation = VNDetectedObjectObservation(boundingBox: initialVisionRect)
            points.append(ObjectTrackPoint(
                timeUs: Int64(max(0.0, ptsSec - clampedStart) * 1_000_000.0),
                x: Double(initialVisionRect.midX),
                y: Double(1.0 - initialVisionRect.midY),
                width: Double(initialVisionRect.width),
                height: Double(initialVisionRect.height),
                scale: 1.0,
                confidence: 1.0
            ))
            lastRecordedSec = ptsSec
            continue
        }

        if let prevObs = lastObservation {
            let trackReq = VNTrackObjectRequest(detectedObjectObservation: prevObs)
            trackReq.trackingLevel = .accurate
            do {
                try seqHandler.perform([trackReq], on: pixelBuffer)
                if let res = trackReq.results?.first as? VNDetectedObjectObservation {
                    let bb = res.boundingBox
                    if res.confidence >= 0.25 && bb.width > 0.005 && bb.height > 0.005 {
                        lastObservation = res
                        let area = max(0.0004, Double(bb.width * bb.height))
                        let relScale = max(0.25, min(4.0, sqrt(area / initArea)))
                        points.append(ObjectTrackPoint(
                            timeUs: Int64(max(0.0, ptsSec - clampedStart) * 1_000_000.0),
                            x: Double(bb.midX),
                            y: Double(1.0 - bb.midY),
                            width: Double(bb.width),
                            height: Double(bb.height),
                            scale: (relScale * 1000.0).rounded() / 1000.0,
                            confidence: res.confidence
                        ))
                        lastRecordedSec = ptsSec
                    } else if autoFaceLocked {
                        // Re-acquire face if tracking lost confidence
                        let faceReq = VNDetectFaceRectanglesRequest()
                        let imgHandler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, options: [:])
                        try? imgHandler.perform([faceReq])
                        if let bestFace = faceReq.results?.max(by: { ($0.boundingBox.width * $0.boundingBox.height) < ($1.boundingBox.width * $1.boundingBox.height) }) {
                            let bb2 = bestFace.boundingBox
                            lastObservation = VNDetectedObjectObservation(boundingBox: bb2)
                            let area = max(0.0004, Double(bb2.width * bb2.height))
                            let relScale = max(0.25, min(4.0, sqrt(area / initArea)))
                            points.append(ObjectTrackPoint(
                                timeUs: Int64(max(0.0, ptsSec - clampedStart) * 1_000_000.0),
                                x: Double(bb2.midX),
                                y: Double(1.0 - bb2.midY),
                                width: Double(bb2.width),
                                height: Double(bb2.height),
                                scale: (relScale * 1000.0).rounded() / 1000.0,
                                confidence: bestFace.confidence
                            ))
                            lastRecordedSec = ptsSec
                        }
                    }
                }
            } catch {
                // Skip isolated frame decode glitches
            }
        }
    }

    let report = ObjectTrackReport(
        width: outW,
        height: outH,
        durationUs: Int64((clampedEnd - clampedStart) * 1_000_000.0),
        fps: fps,
        autoFaceLocked: autoFaceLocked,
        points: points
    )
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted]
    let data = try encoder.encode(report)
    try data.write(to: URL(fileURLWithPath: outputPath))
    let avgConf = points.isEmpty ? 0.0 : points.reduce(0.0) { $0 + Double($1.confidence) } / Double(points.count)
    print("{\"ok\":true,\"points\":\(points.count),\"autoFaceLocked\":\(autoFaceLocked ? "true" : "false"),\"avgConfidence\":\(String(format: "%.3f", avgConf))}")
}

// MARK: - Mũi 3: Native Apple Metal / CoreImage + AVAssetWriter Headless GPU Renderer

struct MetalRenderWord: Codable {
    let text: String
    let startUs: Int64
    let endUs: Int64
}

struct MetalRenderVideoClip: Codable {
    let sourcePath: String
    let kind: String // "video" | "image"
    let timelineStartUs: Int64
    let durationUs: Int64
    let sourceStartUs: Int64
    let speedRate: Double?
    let x: Double?
    let y: Double?
    let scaleX: Double?
    let scaleY: Double?
    let rotationDeg: Double?
    let opacity: Double?
    let fillMode: String?
    let brightness: Double?
    let contrast: Double?
    let saturation: Double?
    let exposure: Double?
    let lutCubePath: String?
    let lutIntensity: Double?
    let zIndex: Int?
}

struct MetalRenderTextOverlay: Codable {
    let text: String
    let timelineStartUs: Int64
    let durationUs: Int64
    let x: Double?
    let y: Double?
    let scaleX: Double?
    let scaleY: Double?
    let fontSize: Double?
    let fontFamily: String?
    let colorHex: String?
    let strokeColorHex: String?
    let strokeWidth: Double?
    let bgColorHex: String?
    let bgRadius: Double?
    let karaokeEnabled: Bool?
    let karaokeActiveColorHex: String?
    let words: [MetalRenderWord]?
}

struct MetalRenderManifest: Codable {
    let width: Int
    let height: Int
    let fps: Double
    let durationUs: Int64
    let codec: String?
    let bitrateKbps: Int?
    let backgroundHex: String?
    let videoClips: [MetalRenderVideoClip]
    let textOverlays: [MetalRenderTextOverlay]?
}

func parseHexColor(_ hex: String?, fallback: (CGFloat, CGFloat, CGFloat, CGFloat) = (1, 1, 1, 1)) -> (CGFloat, CGFloat, CGFloat, CGFloat) {
    guard let raw = hex?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
        return fallback
    }
    if raw.hasPrefix("rgba(") && raw.hasSuffix(")") {
        let inner = raw.dropFirst(5).dropLast(1).split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
        if inner.count >= 4,
           let r = Double(inner[0]), let g = Double(inner[1]), let b = Double(inner[2]), let a = Double(inner[3]) {
            return (CGFloat(r / 255.0), CGFloat(g / 255.0), CGFloat(b / 255.0), CGFloat(a))
        }
    }
    let clean = raw.hasPrefix("#") ? String(raw.dropFirst()) : raw
    var val: UInt64 = 0
    guard Scanner(string: clean).scanHexInt64(&val) else { return fallback }
    if clean.count == 6 {
        return (
            CGFloat((val >> 16) & 0xFF) / 255.0,
            CGFloat((val >> 8) & 0xFF) / 255.0,
            CGFloat(val & 0xFF) / 255.0,
            1.0
        )
    }
    if clean.count == 8 {
        return (
            CGFloat((val >> 24) & 0xFF) / 255.0,
            CGFloat((val >> 16) & 0xFF) / 255.0,
            CGFloat((val >> 8) & 0xFF) / 255.0,
            CGFloat(val & 0xFF) / 255.0
        )
    }
    return fallback
}

struct ParsedCubeLut {
    let dimension: Int
    let data: Data
}

func loadCubeLut(_ path: String) -> ParsedCubeLut? {
    guard let content = try? String(contentsOfFile: path, encoding: .utf8) else { return nil }
    var dim = 0
    var floats: [Float] = []
    for rawLine in content.split(whereSeparator: \.isNewline) {
        let line = rawLine.trimmingCharacters(in: .whitespaces)
        if line.isEmpty || line.hasPrefix("#") { continue }
        if line.hasPrefix("LUT_3D_SIZE") {
            let parts = line.split(whereSeparator: \.isWhitespace)
            if parts.count >= 2, let d = Int(parts[1]) {
                dim = d
                floats.reserveCapacity(d * d * d * 4)
            }
            continue
        }
        if line.hasPrefix("TITLE") || line.hasPrefix("DOMAIN_") || line.hasPrefix("LUT_1D_") {
            continue
        }
        let parts = line.split(whereSeparator: \.isWhitespace)
        if parts.count >= 3, let r = Float(parts[0]), let g = Float(parts[1]), let b = Float(parts[2]) {
            floats.append(max(0, min(1, r)))
            floats.append(max(0, min(1, g)))
            floats.append(max(0, min(1, b)))
            floats.append(1.0)
        }
    }
    guard dim >= 2, floats.count == dim * dim * dim * 4 else { return nil }
    let data = floats.withUnsafeBufferPointer { Data(buffer: $0) }
    return ParsedCubeLut(dimension: dim, data: data)
}

final class FastSequentialVideoReader {
    let sourcePath: String
    private let asset: AVURLAsset
    private var reader: AVAssetReader?
    private var output: AVAssetReaderTrackOutput?
    private var videoTrack: AVAssetTrack?
    private var preferredTransform: CGAffineTransform = .identity
    private var currentPtsSec: Double = -1.0
    private var currentImage: CIImage?
    private var eofReached = false

    init(sourcePath: String) {
        self.sourcePath = sourcePath
        self.asset = AVURLAsset(url: URL(fileURLWithPath: sourcePath))
        let sem = DispatchSemaphore(value: 0)
        Task {
            let tracks = try? await self.asset.loadTracks(withMediaType: .video)
            self.videoTrack = tracks?.first
            if let vt = self.videoTrack {
                self.preferredTransform = (try? await vt.load(.preferredTransform)) ?? .identity
            }
            sem.signal()
        }
        sem.wait()
    }

    private func openReader(fromSec: Double) {
        reader?.cancelReading()
        reader = nil
        output = nil
        eofReached = false
        guard let vt = videoTrack else { return }
        guard let r = try? AVAssetReader(asset: asset) else { return }
        if fromSec > 0.01 {
            r.timeRange = CMTimeRange(start: CMTime(seconds: fromSec, preferredTimescale: 600), duration: .positiveInfinity)
        }
        let out = AVAssetReaderTrackOutput(
            track: vt,
            outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
        )
        out.alwaysCopiesSampleData = false
        guard r.canAdd(out) else { return }
        r.add(out)
        guard r.startReading() else { return }
        self.reader = r
        self.output = out
        self.currentPtsSec = -1.0
    }

    func imageAt(sourceSec: Double) -> CIImage? {
        let target = max(0.0, sourceSec)
        if reader == nil || target < currentPtsSec - 0.15 {
            openReader(fromSec: target)
        }
        while !eofReached, currentPtsSec < target - 0.008 {
            guard let out = output, let sample = out.copyNextSampleBuffer() else {
                eofReached = true
                break
            }
            let pts = CMSampleBufferGetPresentationTimeStamp(sample).seconds
            if let buf = CMSampleBufferGetImageBuffer(sample) {
                var img = CIImage(cvPixelBuffer: buf)
                if !preferredTransform.isIdentity {
                    // Apply video rotation metadata (portrait iPhone clips) cleanly in CoreImage coordinates
                    let oriented = img.transformed(by: preferredTransform.inverted())
                    img = oriented.transformed(by: CGAffineTransform(translationX: -oriented.extent.origin.x, y: -oriented.extent.origin.y))
                }
                currentImage = img
                currentPtsSec = pts
            }
        }
        return currentImage
    }
}

func renderMetalTextOverlayImage(
    overlay: MetalRenderTextOverlay,
    playheadUs: Int64,
    canvasW: Int,
    canvasH: Int
) -> CIImage? {
    let baseScale = CGFloat(min(canvasW, canvasH)) / 1080.0
    let fontSize = max(18.0, CGFloat(overlay.fontSize ?? 52.0) * baseScale * 1.12)
    let fontName = (overlay.fontFamily ?? "Helvetica Neue").split(separator: ",").first.map { String($0).trimmingCharacters(in: CharacterSet(charactersIn: " '\"")) } ?? "Helvetica Neue"
    let baseFont = CTFontCreateWithName(fontName as CFString, fontSize, nil)

    let textColor = parseHexColor(overlay.colorHex, fallback: (1, 1, 1, 1))
    let strokeColor = parseHexColor(overlay.strokeColorHex, fallback: (0, 0, 0, 1))
    let activeColor = parseHexColor(overlay.karaokeActiveColorHex, fallback: (0.98, 0.80, 0.08, 1))
    let bgColor = parseHexColor(overlay.bgColorHex, fallback: (0, 0, 0, 0))
    let strokeW = CGFloat(overlay.strokeWidth ?? 3.0) * baseScale

    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: canvasW,
        height: canvasH,
        bitsPerComponent: 8,
        bytesPerRow: canvasW * 4,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return nil }

    let normX = overlay.x ?? 0.0
    let normY = overlay.y ?? 0.65
    let centerX = (0.5 + CGFloat(normX) * 0.5) * CGFloat(canvasW)
    // CoreGraphics origin is bottom-left; T-CapCut normY=-1 top, +1 bottom
    let centerY = CGFloat(canvasH) - (0.5 + CGFloat(normY) * 0.5) * CGFloat(canvasH)

    let words = (overlay.karaokeEnabled == true && (overlay.words?.isEmpty == false)) ? overlay.words! : nil
    let displayText = overlay.text
    let activeIdx: Int? = words?.firstIndex(where: { playheadUs >= $0.startUs && playheadUs <= $0.endUs })

    let attrStr = NSMutableAttributedString()
    if let wList = words {
        for (idx, w) in wList.enumerated() {
            let isActive = idx == activeIdx
            let c = isActive ? activeColor : textColor
            let cgCol = CGColor(colorSpace: colorSpace, components: [c.0, c.1, c.2, c.3])!
            let f = isActive ? CTFontCreateWithName(fontName as CFString, fontSize * 1.12, nil) : baseFont
            let attrs: [NSAttributedString.Key: Any] = [
                NSAttributedString.Key(kCTFontAttributeName as String): f,
                NSAttributedString.Key(kCTForegroundColorAttributeName as String): cgCol,
            ]
            attrStr.append(NSAttributedString(string: (idx > 0 ? " " : "") + w.text, attributes: attrs))
        }
    } else {
        let cgCol = CGColor(colorSpace: colorSpace, components: [textColor.0, textColor.1, textColor.2, textColor.3])!
        let attrs: [NSAttributedString.Key: Any] = [
            NSAttributedString.Key(kCTFontAttributeName as String): baseFont,
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): cgCol,
        ]
        attrStr.append(NSAttributedString(string: displayText, attributes: attrs))
    }

    let line = CTLineCreateWithAttributedString(attrStr)
    var ascent: CGFloat = 0
    var descent: CGFloat = 0
    var leading: CGFloat = 0
    let lineW = CGFloat(CTLineGetTypographicBounds(line, &ascent, &descent, &leading))
    let lineH = ascent + descent

    let padX = max(14.0, 20.0 * baseScale)
    let padY = max(8.0, 12.0 * baseScale)
    if bgColor.3 > 0.02 {
        let rect = CGRect(
            x: centerX - lineW * 0.5 - padX,
            y: centerY - lineH * 0.5 - padY,
            width: lineW + padX * 2,
            height: lineH + padY * 2
        )
        let rad = CGFloat(overlay.bgRadius ?? 12.0) * baseScale
        let path = CGPath(roundedRect: rect, cornerWidth: rad, cornerHeight: rad, transform: nil)
        ctx.setFillColor(red: bgColor.0, green: bgColor.1, blue: bgColor.2, alpha: bgColor.3)
        ctx.addPath(path)
        ctx.fillPath()
    }

    let drawX = centerX - lineW * 0.5
    let drawY = centerY - lineH * 0.5 + descent
    ctx.setShadow(offset: CGSize(width: 0, height: -2 * baseScale), blur: 6 * baseScale, color: CGColor(red: 0, green: 0, blue: 0, alpha: 0.72))

    if strokeW > 0.5 {
        ctx.saveGState()
        ctx.setTextDrawingMode(.stroke)
        ctx.setLineWidth(strokeW * 2.0)
        ctx.setLineJoin(.round)
        ctx.setStrokeColor(red: strokeColor.0, green: strokeColor.1, blue: strokeColor.2, alpha: strokeColor.3)
        ctx.textPosition = CGPoint(x: drawX, y: drawY)
        CTLineDraw(line, ctx)
        ctx.restoreGState()
    }

    ctx.setTextDrawingMode(.fill)
    ctx.textPosition = CGPoint(x: drawX, y: drawY)
    CTLineDraw(line, ctx)

    guard let cgImg = ctx.makeImage() else { return nil }
    return CIImage(cgImage: cgImg)
}

func runMetalRender(manifestPath: String, outputPath: String) throws {
    let t0 = Date()
    let data = try Data(contentsOf: URL(fileURLWithPath: manifestPath))
    let manifest = try JSONDecoder().decode(MetalRenderManifest.self, from: data)

    let width = max(2, manifest.width & ~1)
    let height = max(2, manifest.height & ~1)
    let fps = max(12.0, min(120.0, manifest.fps))
    let totalDurationSec = max(0.1, Double(manifest.durationUs) / 1_000_000.0)
    let totalFrames = max(1, Int(round(totalDurationSec * fps)))
    let useHevc = (manifest.codec ?? "h264").lowercased() == "hevc"
    let bitrateBps = max(1_000_000, (manifest.bitrateKbps ?? 12_000) * 1000)

    let outUrl = URL(fileURLWithPath: outputPath)
    if FileManager.default.fileExists(atPath: outputPath) {
        try FileManager.default.removeItem(at: outUrl)
    }

    let writer = try AVAssetWriter(outputURL: outUrl, fileType: .mp4)
    let writerSettings: [String: Any] = [
        AVVideoCodecKey: useHevc ? AVVideoCodecType.hevc : AVVideoCodecType.h264,
        AVVideoWidthKey: width,
        AVVideoHeightKey: height,
        AVVideoCompressionPropertiesKey: [
            AVVideoAverageBitRateKey: bitrateBps,
            AVVideoExpectedSourceFrameRateKey: Float(fps),
            AVVideoMaxKeyFrameIntervalKey: Int(fps * 2)
        ]
    ]
    let writerInput = AVAssetWriterInput(mediaType: .video, outputSettings: writerSettings)
    writerInput.expectsMediaDataInRealTime = false
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(
        assetWriterInput: writerInput,
        sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: width,
            kCVPixelBufferHeightKey as String: height,
            kCVPixelBufferMetalCompatibilityKey as String: true
        ]
    )
    guard writer.canAdd(writerInput) else {
        throw NSError(domain: "tcapcut-vision", code: 40, userInfo: [NSLocalizedDescriptionKey: "Cannot add AVAssetWriterInput"])
    }
    writer.add(writerInput)
    guard writer.startWriting() else {
        throw NSError(domain: "tcapcut-vision", code: 41, userInfo: [NSLocalizedDescriptionKey: "AVAssetWriter failed to start"])
    }
    writer.startSession(atSourceTime: .zero)

    let mtlDevice = MTLCreateSystemDefaultDevice()
    let ciContext: CIContext
    if let dev = mtlDevice {
        ciContext = CIContext(mtlDevice: dev, options: [.workingColorSpace: CGColorSpaceCreateDeviceRGB()])
    } else {
        ciContext = CIContext(options: [.useSoftwareRenderer: false])
    }

    let bgCol = parseHexColor(manifest.backgroundHex, fallback: (0, 0, 0, 1))
    let canvasRect = CGRect(x: 0, y: 0, width: width, height: height)
    let baseBgImage = CIImage(color: CIColor(red: bgCol.0, green: bgCol.1, blue: bgCol.2, alpha: 1.0)).cropped(to: canvasRect)

    // Preload static images, LUT cubes, and sequential video readers
    var imageCache: [String: CIImage] = [:]
    var lutCache: [String: ParsedCubeLut] = [:]
    var videoReaders: [Int: FastSequentialVideoReader] = [:]
    let sortedClips = manifest.videoClips.enumerated().sorted { ($0.element.zIndex ?? 0) < ($1.element.zIndex ?? 0) }
    for (idx, clip) in sortedClips {
        if clip.kind == "image" {
            if imageCache[clip.sourcePath] == nil, let img = CIImage(contentsOf: URL(fileURLWithPath: clip.sourcePath)) {
                imageCache[clip.sourcePath] = img
            }
        } else {
            videoReaders[idx] = FastSequentialVideoReader(sourcePath: clip.sourcePath)
        }
        if let lp = clip.lutCubePath, !lp.isEmpty, lutCache[lp] == nil, let parsed = loadCubeLut(lp) {
            lutCache[lp] = parsed
        }
    }

    let overlays = manifest.textOverlays ?? []
    let rgbColorSpace = CGColorSpaceCreateDeviceRGB()
    let timescale: CMTimeScale = 600
    var renderedFrames = 0

    for frameIdx in 0..<totalFrames {
        autoreleasepool {
            let playheadSec = Double(frameIdx) / fps
            let playheadUs = Int64(round(playheadSec * 1_000_000.0))
            var composed = baseBgImage

            for (idx, clip) in sortedClips {
                if playheadUs < clip.timelineStartUs || playheadUs >= clip.timelineStartUs + clip.durationUs {
                    continue
                }
                let localSec = Double(playheadUs - clip.timelineStartUs) / 1_000_000.0
                let speed = max(0.1, clip.speedRate ?? 1.0)
                let srcSec = Double(clip.sourceStartUs) / 1_000_000.0 + localSec * speed

                var layerOpt: CIImage?
                if clip.kind == "image" {
                    layerOpt = imageCache[clip.sourcePath]
                } else {
                    layerOpt = videoReaders[idx]?.imageAt(sourceSec: srcSec)
                }
                guard var layer = layerOpt, layer.extent.width > 0, layer.extent.height > 0 else { continue }

                // Fit or Cover scaling to canvas
                let srcW = layer.extent.width
                let srcH = layer.extent.height
                let fitScale = (clip.fillMode == "cover")
                    ? max(CGFloat(width) / srcW, CGFloat(height) / srcH)
                    : min(CGFloat(width) / srcW, CGFloat(height) / srcH)
                let sx = fitScale * CGFloat(clip.scaleX ?? 1.0)
                let sy = fitScale * CGFloat(clip.scaleY ?? 1.0)
                let rotRad = -CGFloat(clip.rotationDeg ?? 0.0) * .pi / 180.0
                let cx = (0.5 + CGFloat(clip.x ?? 0.0) * 0.5) * CGFloat(width)
                let cy = CGFloat(height) - (0.5 + CGFloat(clip.y ?? 0.0) * 0.5) * CGFloat(height)

                var xform = CGAffineTransform(translationX: -layer.extent.midX, y: -layer.extent.midY)
                xform = xform.concatenating(CGAffineTransform(scaleX: sx, y: sy))
                if abs(rotRad) > 0.0001 {
                    xform = xform.concatenating(CGAffineTransform(rotationAngle: rotRad))
                }
                xform = xform.concatenating(CGAffineTransform(translationX: cx, y: cy))
                layer = layer.transformed(by: xform)

                // Color Grade (Metal GPU CoreImage filters)
                let br = clip.brightness ?? 0.0
                let ct = clip.contrast ?? 0.0
                let st = clip.saturation ?? 0.0
                if abs(br) > 0.001 || abs(ct) > 0.001 || abs(st) > 0.001 {
                    if let f = CIFilter(name: "CIColorControls") {
                        f.setValue(layer, forKey: kCIInputImageKey)
                        f.setValue(br * 0.5, forKey: kCIInputBrightnessKey)
                        f.setValue(1.0 + ct * 0.6, forKey: kCIInputContrastKey)
                        f.setValue(max(0.0, 1.0 + st), forKey: kCIInputSaturationKey)
                        if let out = f.outputImage { layer = out }
                    }
                }
                if let exp = clip.exposure, abs(exp) > 0.001, let f = CIFilter(name: "CIExposureAdjust") {
                    f.setValue(layer, forKey: kCIInputImageKey)
                    f.setValue(exp * 2.0, forKey: kCIInputEVKey)
                    if let out = f.outputImage { layer = out }
                }

                // 3D LUT GPU pass (CIColorCubeWithColorSpace)
                if let lp = clip.lutCubePath, let lut = lutCache[lp], let f = CIFilter(name: "CIColorCubeWithColorSpace") {
                    let intensity = max(0.0, min(1.0, clip.lutIntensity ?? 1.0))
                    f.setValue(lut.dimension, forKey: "inputCubeDimension")
                    f.setValue(lut.data, forKey: "inputCubeData")
                    f.setValue(rgbColorSpace, forKey: "inputColorSpace")
                    f.setValue(layer, forKey: kCIInputImageKey)
                    if let lutOut = f.outputImage {
                        if intensity >= 0.99 {
                            layer = lutOut
                        } else if let blend = CIFilter(name: "CIDissolveTransition") {
                            blend.setValue(layer, forKey: kCIInputImageKey)
                            blend.setValue(lutOut, forKey: kCIInputTargetImageKey)
                            blend.setValue(intensity, forKey: kCIInputTimeKey)
                            if let bOut = blend.outputImage { layer = bOut }
                        }
                    }
                }

                // Opacity multiply
                let alpha = max(0.0, min(1.0, clip.opacity ?? 1.0))
                if alpha < 0.999, let f = CIFilter(name: "CIColorMatrix") {
                    f.setValue(layer, forKey: kCIInputImageKey)
                    f.setValue(CIVector(x: 0, y: 0, z: 0, w: CGFloat(alpha)), forKey: "inputAVector")
                    if let out = f.outputImage { layer = out }
                }

                composed = layer.composited(over: composed).cropped(to: canvasRect)
            }

            // Text / Karaoke overlays
            for ov in overlays {
                if playheadUs < ov.timelineStartUs || playheadUs >= ov.timelineStartUs + ov.durationUs {
                    continue
                }
                if let txtImg = renderMetalTextOverlayImage(overlay: ov, playheadUs: playheadUs, canvasW: width, canvasH: height) {
                    composed = txtImg.composited(over: composed).cropped(to: canvasRect)
                }
            }

            while !writerInput.isReadyForMoreMediaData {
                Thread.sleep(forTimeInterval: 0.001)
            }
            if let pool = adaptor.pixelBufferPool {
                var dstBuf: CVPixelBuffer?
                CVPixelBufferPoolCreatePixelBuffer(nil, pool, &dstBuf)
                if let dst = dstBuf {
                    ciContext.render(composed, to: dst, bounds: canvasRect, colorSpace: rgbColorSpace)
                    let pts = CMTime(value: CMTimeValue(round(playheadSec * Double(timescale))), timescale: timescale)
                    if adaptor.append(dst, withPresentationTime: pts) {
                        renderedFrames += 1
                    }
                }
            }
        }
    }

    writerInput.markAsFinished()
    let finishSem = DispatchSemaphore(value: 0)
    writer.finishWriting { finishSem.signal() }
    finishSem.wait()

    let elapsedMs = Int(Date().timeIntervalSince(t0) * 1000.0)
    let devName = mtlDevice?.name ?? "Software"
    print("{\"ok\":true,\"frames\":\(renderedFrames),\"durationMs\":\(elapsedMs),\"codec\":\"\(useHevc ? "hevc" : "h264")\",\"metalDevice\":\"\(devName)\",\"output\":\"\(outputPath)\"}")
}

let args = CommandLine.arguments
if args.count < 2 {
    fputs("Usage: tcapcut-vision <benchmark|face-track|person-matting> ...\n", stderr)
    exit(1)
}

do {
    switch args[1] {
    case "benchmark":
        runBenchmark()
    case "face-track":
        guard args.count >= 4 else {
            fputs("Usage: tcapcut-vision face-track <input> <output.json>\n", stderr)
            exit(1)
        }
        try runFaceTrack(inputPath: args[2], outputPath: args[3])
    case "active-speaker-track":
        guard args.count >= 4 else {
            fputs("Usage: tcapcut-vision active-speaker-track <input> <output.json> [startSec] [endSec] [intervalSec]\n", stderr)
            exit(1)
        }
        let sSec = args.count >= 5 ? (Double(args[4]) ?? 0) : 0
        let eSec = args.count >= 6 ? Double(args[5]) : nil
        let ivSec = args.count >= 7 ? (Double(args[6]) ?? 0.2) : 0.2
        try runActiveSpeakerTrack(inputPath: args[2], outputPath: args[3], startSec: sSec, endSec: eSec, sampleIntervalSec: ivSec)
    case "person-matting":
        guard args.count >= 4 else {
            fputs("Usage: tcapcut-vision person-matting <input> <output_mask.mp4> [balanced|accurate]\n", stderr)
            exit(1)
        }
        let q = args.count >= 5 ? args[4] : "balanced"
        try runPersonMatting(inputPath: args[2], outputPath: args[3], quality: q)
    case "render-text-png":
        guard args.count >= 4 else {
            fputs("Usage: tcapcut-vision render-text-png <spec.json> <output.png>\n", stderr)
            exit(1)
        }
        try runRenderTextPng(specPath: args[2], outputPngPath: args[3])
    case "transcribe-speech":
        guard args.count >= 5 else {
            fputs("Usage: tcapcut-vision transcribe-speech <input> <locale> <output.json>\n", stderr)
            exit(1)
        }
        try runTranscribeSpeech(inputPath: args[2], localeId: args[3], outputJsonPath: args[4])
    case "object-matting":
        guard args.count >= 6 else {
            fputs("Usage: tcapcut-vision object-matting <input> <output_mask.mp4> <normX> <normY>\n", stderr)
            exit(1)
        }
        try runObjectMatting(
            inputPath: args[2],
            outputPath: args[3],
            normX: Double(args[4]) ?? 0.5,
            normY: Double(args[5]) ?? 0.5
        )
    case "track-object":
        guard args.count >= 8 else {
            fputs("Usage: tcapcut-vision track-object <input> <output.json> <x> <y> <w> <h> [startSec] [endSec] [fps]\n", stderr)
            exit(1)
        }
        let sSec = args.count >= 9 ? (Double(args[8]) ?? 0.0) : 0.0
        let eSec = args.count >= 10 ? Double(args[9]) : nil
        let fpsVal = args.count >= 11 ? (Double(args[10]) ?? 15.0) : 15.0
        try runObjectTrack(
            inputPath: args[2],
            outputPath: args[3],
            boxX: Double(args[4]) ?? 0.35,
            boxY: Double(args[5]) ?? 0.35,
            boxW: Double(args[6]) ?? 0.0,
            boxH: Double(args[7]) ?? 0.0,
            startSec: sSec,
            endSec: eSec,
            targetFps: fpsVal
        )
    case "metal-render":
        guard args.count >= 4 else {
            fputs("Usage: tcapcut-vision metal-render <manifest.json> <output.mp4>\n", stderr)
            exit(1)
        }
        try runMetalRender(manifestPath: args[2], outputPath: args[3])
    case "fonts":
        runListFonts()
    default:
        fputs("Unknown command: \(args[1])\n", stderr)
        exit(1)
    }
} catch {
    fputs("Error: \(error.localizedDescription)\n", stderr)
    exit(2)
}
