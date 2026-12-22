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

struct MetalSubjectStroke: Codable {
    let enabled: Bool?
    let color: String?
    let width: Double?
    let style: String?
    let opacity: Double?
    let maskPath: String?
}

struct MetalRetouchSpec: Codable {
    let enabled: Bool?
    let smooth: Double?
    let brighten: Double?
    let glow: Double?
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
    let liftR: Double?
    let liftG: Double?
    let liftB: Double?
    let gammaR: Double?
    let gammaG: Double?
    let gammaB: Double?
    let gainR: Double?
    let gainG: Double?
    let gainB: Double?
    let lutCubePath: String?
    let lutIntensity: Double?
    let subjectStroke: MetalSubjectStroke?
    let retouch: MetalRetouchSpec?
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
    let codec = (manifest.codec ?? "h264").lowercased()
    let useProRes = codec == "prores"
    let videoCodec: AVVideoCodecType = useProRes ? .proRes422 : (codec == "hevc" ? .hevc : .h264)
    let bitrateBps = max(1_000_000, (manifest.bitrateKbps ?? 12_000) * 1000)

    let outUrl = URL(fileURLWithPath: outputPath)
    if FileManager.default.fileExists(atPath: outputPath) {
        try FileManager.default.removeItem(at: outUrl)
    }

    let writer = try AVAssetWriter(outputURL: outUrl, fileType: useProRes ? .mov : .mp4)
    var writerSettings: [String: Any] = [
        AVVideoCodecKey: videoCodec,
        AVVideoWidthKey: width,
        AVVideoHeightKey: height
    ]
    if !useProRes {
        writerSettings[AVVideoCompressionPropertiesKey] = [
            AVVideoAverageBitRateKey: bitrateBps,
            AVVideoExpectedSourceFrameRateKey: Float(fps),
            AVVideoMaxKeyFrameIntervalKey: Int(fps * 2)
        ] as [String: Any]
    }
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

    func colorCoefficients(_ lift: Double, _ gamma: Double, _ gain: Double) -> CIVector {
        let mid = gamma * 0.45
        let slope = 1.0 + gain * 0.6 + mid
        return CIVector(x: CGFloat(lift * 0.25), y: CGFloat(slope), z: CGFloat(-mid), w: 0)
    }

    func renderMetalFrame(_ frameIdx: Int) throws {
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

            // v11 Color Wheels (Lift / Gamma / Gain) GPU pass
            let liftR = clip.liftR ?? 0.0, liftG = clip.liftG ?? 0.0, liftB = clip.liftB ?? 0.0
            let gamR = clip.gammaR ?? 0.0, gamG = clip.gammaG ?? 0.0, gamB = clip.gammaB ?? 0.0
            let gainR = clip.gainR ?? 0.0, gainG = clip.gainG ?? 0.0, gainB = clip.gainB ?? 0.0
            let liftAmount = abs(liftR) + abs(liftG) + abs(liftB)
            let gammaAmount = abs(gamR) + abs(gamG) + abs(gamB)
            let gainAmount = abs(gainR) + abs(gainG) + abs(gainB)
            if liftAmount + gammaAmount + gainAmount > 0.002 {
                if let poly = CIFilter(name: "CIColorPolynomial") {
                    poly.setValue(layer, forKey: kCIInputImageKey)
                    // Approximate Lift/Gamma/Gain via cubic polynomial per channel: c0=lift, c1=gain, c2=midtone curve
                    poly.setValue(colorCoefficients(liftR, gamR, gainR), forKey: "inputRedCoefficients")
                    poly.setValue(colorCoefficients(liftG, gamG, gainG), forKey: "inputGreenCoefficients")
                    poly.setValue(colorCoefficients(liftB, gamB, gainB), forKey: "inputBlueCoefficients")
                    poly.setValue(CIVector(x: 0, y: 1, z: 0, w: 0), forKey: "inputAlphaCoefficients")
                    if let out = poly.outputImage { layer = out }
                }
            }

            // v11 Portrait Retouch GPU pass (bilateral smooth + brighten + soft glow)
            if let ret = clip.retouch, ret.enabled == true {
                let smoothAmt = max(0.0, min(1.0, ret.smooth ?? 0.0))
                let brightenAmt = max(0.0, min(1.0, ret.brighten ?? 0.0))
                let glowAmt = max(0.0, min(1.0, ret.glow ?? 0.0))
                if smoothAmt > 0.02, let blur = CIFilter(name: "CIGaussianBlur"), let blend = CIFilter(name: "CIDissolveTransition") {
                    blur.setValue(layer.clampedToExtent(), forKey: kCIInputImageKey)
                    blur.setValue(CGFloat(2.0 + smoothAmt * 6.0), forKey: kCIInputRadiusKey)
                    if let blurred = blur.outputImage?.cropped(to: layer.extent) {
                        blend.setValue(layer, forKey: kCIInputImageKey)
                        blend.setValue(blurred, forKey: kCIInputTargetImageKey)
                        blend.setValue(CGFloat(smoothAmt * 0.42), forKey: kCIInputTimeKey)
                        if let out = blend.outputImage { layer = out }
                    }
                }
                if brightenAmt > 0.02, let expF = CIFilter(name: "CIExposureAdjust") {
                    expF.setValue(layer, forKey: kCIInputImageKey)
                    expF.setValue(CGFloat(brightenAmt * 0.35), forKey: kCIInputEVKey)
                    if let out = expF.outputImage { layer = out }
                }
                if glowAmt > 0.02, let bloom = CIFilter(name: "CIBloom") {
                    bloom.setValue(layer, forKey: kCIInputImageKey)
                    bloom.setValue(CGFloat(6.0 + glowAmt * 12.0), forKey: kCIInputRadiusKey)
                    bloom.setValue(CGFloat(glowAmt * 0.45), forKey: kCIInputIntensityKey)
                    if let out = bloom.outputImage { layer = out.cropped(to: layer.extent) }
                }
            }

            // v11 Subject Stroke GPU outline pass (dilated mask ring behind subject)
            if let stroke = clip.subjectStroke, stroke.enabled == true {
                let strokeRadius = max(1.0, min(48.0, stroke.width ?? 8.0))
                let strokeOpacity = max(0.0, min(1.0, stroke.opacity ?? 1.0))
                let sc = parseHexColor(stroke.color, fallback: (1, 1, 1, 1))
                if let morph = CIFilter(name: "CIMorphologyMaximum") {
                    let baseExtent = layer.extent.insetBy(dx: -CGFloat(strokeRadius * 2), dy: -CGFloat(strokeRadius * 2))
                    morph.setValue(layer, forKey: kCIInputImageKey)
                    morph.setValue(CGFloat(strokeRadius), forKey: kCIInputRadiusKey)
                    if var dilated = morph.outputImage {
                        if (stroke.style ?? "solid") == "glow", let glowBlur = CIFilter(name: "CIGaussianBlur") {
                            glowBlur.setValue(dilated, forKey: kCIInputImageKey)
                            glowBlur.setValue(CGFloat(strokeRadius * 0.8), forKey: kCIInputRadiusKey)
                            if let gb = glowBlur.outputImage { dilated = gb }
                        }
                        let solidCol = CIImage(color: CIColor(red: sc.0, green: sc.1, blue: sc.2, alpha: CGFloat(strokeOpacity))).cropped(to: baseExtent)
                        if let maskFilter = CIFilter(name: "CISourceInCompositing") {
                            maskFilter.setValue(solidCol, forKey: kCIInputImageKey)
                            maskFilter.setValue(dilated, forKey: kCIInputBackgroundImageKey)
                            if let outlineImg = maskFilter.outputImage {
                                layer = layer.composited(over: outlineImg)
                            }
                        }
                    }
                }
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
            guard writer.status == .writing else {
                throw writer.error ?? NSError(domain: "tcapcut-vision", code: 42)
            }
            Thread.sleep(forTimeInterval: 0.001)
        }
        var dstBuf: CVPixelBuffer?
        guard let pool = adaptor.pixelBufferPool,
              CVPixelBufferPoolCreatePixelBuffer(nil, pool, &dstBuf) == kCVReturnSuccess,
              let dst = dstBuf else {
            throw NSError(domain: "tcapcut-vision", code: 43)
        }
        ciContext.render(composed, to: dst, bounds: canvasRect, colorSpace: rgbColorSpace)
        let pts = CMTime(value: CMTimeValue(round(playheadSec * Double(timescale))), timescale: timescale)
        guard adaptor.append(dst, withPresentationTime: pts) else {
            throw writer.error ?? NSError(domain: "tcapcut-vision", code: 44)
        }
        renderedFrames += 1
    }

    for frameIdx in 0..<totalFrames {
        try autoreleasepool { try renderMetalFrame(frameIdx) }
    }

    writerInput.markAsFinished()
    let finishSem = DispatchSemaphore(value: 0)
    writer.finishWriting { finishSem.signal() }
    finishSem.wait()
    guard writer.status == .completed else {
        throw writer.error ?? NSError(domain: "tcapcut-vision", code: 45)
    }

    let elapsedMs = Int(Date().timeIntervalSince(t0) * 1000.0)
    let devName = mtlDevice?.name ?? "Software"
    print("{\"ok\":true,\"frames\":\(renderedFrames),\"durationMs\":\(elapsedMs),\"codec\":\"\(codec)\",\"metalDevice\":\"\(devName)\",\"output\":\"\(outputPath)\"}")
}

// MARK: - v11 CLI Flag Helpers

func parseFlagValue(_ args: [String], _ flag: String) -> String? {
    if let idx = args.firstIndex(of: flag), idx + 1 < args.count {
        return args[idx + 1]
    }
    return nil
}

// MARK: - v11 P1: Apple Vision Hardsub Subtitle OCR Extractor

struct OcrSubtitleLineOut: Codable {
    let startSec: Double
    let endSec: Double
    let text: String
    let confidence: Double
}

struct OcrSubtitleReport: Codable {
    let ok: Bool
    let engine: String
    let lineCount: Int
    let lines: [OcrSubtitleLineOut]
}

func normalizeOcrText(_ s: String) -> String {
    let trimmed = s.trimmingCharacters(in: .whitespacesAndNewlines)
    let parts = trimmed.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }
    return parts.joined(separator: " ")
}

func ocrTextSimilarity(_ a: String, _ b: String) -> Double {
    let la = a.lowercased()
    let lb = b.lowercased()
    if la == lb { return 1.0 }
    if la.isEmpty || lb.isEmpty { return 0.0 }
    let setA = Set(la.unicodeScalars.map { Character($0) })
    let setB = Set(lb.unicodeScalars.map { Character($0) })
    let inter = Double(setA.intersection(setB).count)
    let union = Double(max(1, setA.union(setB).count))
    let charJaccard = inter / union
    let wordsA = Set(la.split(separator: " "))
    let wordsB = Set(lb.split(separator: " "))
    let wInter = Double(wordsA.intersection(wordsB).count)
    let wUnion = Double(max(1, wordsA.union(wordsB).count))
    let wordJaccard = wInter / wUnion
    return max(charJaccard * 0.45 + wordJaccard * 0.55, (la.contains(lb) || lb.contains(la)) ? 0.85 : 0.0)
}

func runOcrSubtitles(inputPath: String, languages: [String], region: String, sampleFps: Double) throws {
    let ext = URL(fileURLWithPath: inputPath).pathExtension.lowercased()
    let isImage = ["png", "jpg", "jpeg", "webp", "heic", "tiff", "bmp"].contains(ext)

    let roi: CGRect
    switch region.lowercased() {
    case "top":
        roi = CGRect(x: 0.03, y: 0.64, width: 0.94, height: 0.34)
    case "full":
        roi = CGRect(x: 0.0, y: 0.0, width: 1.0, height: 1.0)
    default: // "bottom" — Vision origin is bottom-left
        roi = CGRect(x: 0.03, y: 0.02, width: 0.94, height: 0.38)
    }

    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .fast
    req.usesLanguageCorrection = false
    req.regionOfInterest = roi
    if !languages.isEmpty {
        req.recognitionLanguages = languages
    }

    func recognizeOnImage(_ cgImg: CGImage) -> (String, Double) {
        let handler = VNImageRequestHandler(cgImage: cgImg, options: [:])
        try? handler.perform([req])
        let obsList = (req.results ?? []).sorted { a, b in
            // Sort top-to-bottom (higher Vision Y first), then left-to-right
            if abs(a.boundingBox.midY - b.boundingBox.midY) > 0.03 {
                return a.boundingBox.midY > b.boundingBox.midY
            }
            return a.boundingBox.minX < b.boundingBox.minX
        }
        var chunks: [String] = []
        var confSum: Double = 0
        var count = 0
        for obs in obsList {
            if let top = obs.topCandidates(1).first {
                let txt = normalizeOcrText(top.string)
                if txt.count >= 1 && top.confidence >= 0.25 {
                    chunks.append(txt)
                    confSum += Double(top.confidence)
                    count += 1
                }
            }
        }
        let joined = normalizeOcrText(chunks.joined(separator: " "))
        let avgConf = count > 0 ? (confSum / Double(count)) : 0.0
        return (joined, avgConf)
    }

    var merged: [OcrSubtitleLineOut] = []

    if isImage {
        if let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: inputPath) as CFURL, nil),
           let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) {
            let (text, conf) = recognizeOnImage(cg)
            if !text.isEmpty {
                merged.append(OcrSubtitleLineOut(startSec: 0, endSec: 3.0, text: text, confidence: (conf * 1000).rounded() / 1000))
            }
        }
        printJson(OcrSubtitleReport(ok: true, engine: "apple-vision-ocr", lineCount: merged.count, lines: merged))
        return
    }

    let asset = AVURLAsset(url: URL(fileURLWithPath: inputPath))
    let sem = DispatchSemaphore(value: 0)
    var durationSec: Double = 0
    Task {
        let dur = try? await asset.load(.duration)
        durationSec = dur?.seconds ?? 0
        sem.signal()
    }
    sem.wait()

    let fps = max(0.5, min(6.0, sampleFps))
    let step = 1.0 / fps
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.requestedTimeToleranceBefore = CMTime(seconds: step * 0.35, preferredTimescale: 600)
    generator.requestedTimeToleranceAfter = CMTime(seconds: step * 0.35, preferredTimescale: 600)
    generator.maximumSize = CGSize(width: 1280, height: 1280)

    var currentStart: Double = 0
    var currentEnd: Double = 0
    var currentText: String = ""
    var currentConfSum: Double = 0
    var currentHits: Int = 0

    func flushCurrent() {
        if !currentText.isEmpty {
            let avgConf = currentHits > 0 ? currentConfSum / Double(currentHits) : 0.8
            merged.append(OcrSubtitleLineOut(
                startSec: (currentStart * 1000).rounded() / 1000,
                endSec: (max(currentStart + step, currentEnd) * 1000).rounded() / 1000,
                text: currentText,
                confidence: (avgConf * 1000).rounded() / 1000
            ))
        }
        currentText = ""
        currentConfSum = 0
        currentHits = 0
    }

    var t: Double = 0
    let maxDuration = min(durationSec, 1800.0)
    while t <= maxDuration + 0.001 {
        autoreleasepool {
            let cm = CMTime(seconds: min(durationSec, t), preferredTimescale: 600)
            if let cg = try? generator.copyCGImage(at: cm, actualTime: nil) {
                let (txt, conf) = recognizeOnImage(cg)
                if txt.isEmpty {
                    if !currentText.isEmpty && (t - currentEnd) >= step * 1.1 {
                        flushCurrent()
                    }
                } else if currentText.isEmpty {
                    currentStart = t
                    currentEnd = t + step
                    currentText = txt
                    currentConfSum = conf
                    currentHits = 1
                } else if ocrTextSimilarity(currentText, txt) >= 0.72 {
                    currentEnd = t + step
                    if txt.count > currentText.count {
                        currentText = txt
                    }
                    currentConfSum += conf
                    currentHits += 1
                } else {
                    flushCurrent()
                    currentStart = t
                    currentEnd = t + step
                    currentText = txt
                    currentConfSum = conf
                    currentHits = 1
                }
            }
        }
        t += step
    }
    flushCurrent()

    printJson(OcrSubtitleReport(ok: true, engine: "apple-vision-ocr", lineCount: merged.count, lines: merged))
}

// MARK: - v11 P1: 3D Face Mesh & Body Pose Retouch Landmarks Analyzer

struct RetouchPoint2D: Codable {
    let x: Double
    let y: Double
}

struct RetouchFaceSample: Codable {
    let boxX: Double
    let boxY: Double
    let boxW: Double
    let boxH: Double
    let leftEye: RetouchPoint2D?
    let rightEye: RetouchPoint2D?
    let nose: RetouchPoint2D?
    let lips: RetouchPoint2D?
    let jawWidth: Double
    let contour: [RetouchPoint2D]
}

struct RetouchBodySample: Codable {
    let neck: RetouchPoint2D?
    let leftShoulder: RetouchPoint2D?
    let rightShoulder: RetouchPoint2D?
    let rootHip: RetouchPoint2D?
    let leftAnkle: RetouchPoint2D?
    let rightAnkle: RetouchPoint2D?
}

struct RetouchFrameSample: Codable {
    let timeUs: Int64
    let faces: [RetouchFaceSample]
    let bodies: [RetouchBodySample]
}

struct RetouchAnalysisFile: Codable {
    let width: Int
    let height: Int
    let durationUs: Int64
    let fps: Double
    let samples: [RetouchFrameSample]
}

func runAnalyzeRetouch(inputPath: String, outputJsonPath: String, targetFps: Double) throws {
    let asset = AVURLAsset(url: URL(fileURLWithPath: inputPath))
    let sem = DispatchSemaphore(value: 0)
    var videoTrack: AVAssetTrack?
    var durationSec: Double = 0
    var naturalSize = CGSize(width: 1920, height: 1080)
    Task {
        let tracks = try? await asset.loadTracks(withMediaType: .video)
        videoTrack = tracks?.first
        let dur = try? await asset.load(.duration)
        durationSec = dur?.seconds ?? 0
        if let vt = videoTrack {
            naturalSize = (try? await vt.load(.naturalSize)) ?? naturalSize
        }
        sem.signal()
    }
    sem.wait()

    let fps = max(1.0, min(30.0, targetFps))
    let step = 1.0 / fps
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.requestedTimeToleranceBefore = CMTime(seconds: step * 0.4, preferredTimescale: 600)
    generator.requestedTimeToleranceAfter = CMTime(seconds: step * 0.4, preferredTimescale: 600)
    generator.maximumSize = CGSize(width: 720, height: 720)

    func landmarkCenter(_ region: VNFaceLandmarkRegion2D?, in box: CGRect) -> RetouchPoint2D? {
        guard let r = region, r.pointCount > 0 else { return nil }
        let pts = r.normalizedPoints
        var sx = 0.0, sy = 0.0
        for p in pts {
            sx += Double(box.origin.x + p.x * box.width)
            sy += Double(1.0 - (box.origin.y + p.y * box.height))
        }
        let n = Double(pts.count)
        return RetouchPoint2D(x: (sx / n * 10000).rounded() / 10000, y: (sy / n * 10000).rounded() / 10000)
    }

    func bodyPt(_ obs: VNHumanBodyPoseObservation, _ key: VNHumanBodyPoseObservation.JointName) -> RetouchPoint2D? {
        guard let p = try? obs.recognizedPoint(key), p.confidence > 0.25 else { return nil }
        return RetouchPoint2D(
            x: (Double(p.location.x) * 10000).rounded() / 10000,
            y: (Double(1.0 - p.location.y) * 10000).rounded() / 10000
        )
    }

    var samples: [RetouchFrameSample] = []
    var facesDetected = 0
    var bodiesDetected = 0

    let faceReq = VNDetectFaceLandmarksRequest()
    let bodyReq = VNDetectHumanBodyPoseRequest()

    var t = 0.0
    let maxDur = min(durationSec, 600.0)
    while t <= maxDur + 0.001 {
        autoreleasepool {
            let cm = CMTime(seconds: min(durationSec, t), preferredTimescale: 600)
            if let cg = try? generator.copyCGImage(at: cm, actualTime: nil) {
                let handler = VNImageRequestHandler(cgImage: cg, options: [:])
                try? handler.perform([faceReq, bodyReq])

                var faceSamples: [RetouchFaceSample] = []
                for f in faceReq.results ?? [] {
                    let b = f.boundingBox
                    let lm = f.landmarks
                    var contourPts: [RetouchPoint2D] = []
                    if let c = lm?.faceContour {
                        for p in c.normalizedPoints {
                            contourPts.append(RetouchPoint2D(
                                x: (Double(b.origin.x + p.x * b.width) * 10000).rounded() / 10000,
                                y: (Double(1.0 - (b.origin.y + p.y * b.height)) * 10000).rounded() / 10000
                            ))
                        }
                    }
                    faceSamples.append(RetouchFaceSample(
                        boxX: Double(b.origin.x),
                        boxY: Double(1.0 - b.origin.y - b.height),
                        boxW: Double(b.width),
                        boxH: Double(b.height),
                        leftEye: landmarkCenter(lm?.leftEye, in: b),
                        rightEye: landmarkCenter(lm?.rightEye, in: b),
                        nose: landmarkCenter(lm?.nose, in: b),
                        lips: landmarkCenter(lm?.outerLips, in: b),
                        jawWidth: Double(b.width),
                        contour: contourPts
                    ))
                }
                if !faceSamples.isEmpty { facesDetected += faceSamples.count }

                var bodySamples: [RetouchBodySample] = []
                for bp in bodyReq.results ?? [] {
                    bodySamples.append(RetouchBodySample(
                        neck: bodyPt(bp, .neck),
                        leftShoulder: bodyPt(bp, .leftShoulder),
                        rightShoulder: bodyPt(bp, .rightShoulder),
                        rootHip: bodyPt(bp, .root),
                        leftAnkle: bodyPt(bp, .leftAnkle),
                        rightAnkle: bodyPt(bp, .rightAnkle)
                    ))
                }
                if !bodySamples.isEmpty { bodiesDetected += bodySamples.count }

                samples.append(RetouchFrameSample(
                    timeUs: Int64((t * 1_000_000.0).rounded()),
                    faces: faceSamples,
                    bodies: bodySamples
                ))
            }
        }
        t += step
    }

    let report = RetouchAnalysisFile(
        width: Int(naturalSize.width),
        height: Int(naturalSize.height),
        durationUs: Int64((durationSec * 1_000_000.0).rounded()),
        fps: fps,
        samples: samples
    )
    let data = try JSONEncoder().encode(report)
    try data.write(to: URL(fileURLWithPath: outputJsonPath))
    print("{\"ok\":true,\"sampleCount\":\(samples.count),\"facesDetected\":\(facesDetected),\"bodiesDetected\":\(bodiesDetected),\"output\":\"\(outputJsonPath)\"}")
}

// MARK: - v11 P1: Interactive Multi-Point Object Cutout & Temporal Instance Tracking

struct InteractivePointPrompt: Codable {
    let x: Double
    let y: Double
    let positive: Bool?
}

func runSegmentObjectInteractive(
    inputPath: String,
    outputPath: String,
    points: [InteractivePointPrompt],
    refTimeSec: Double
) throws {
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
        throw NSError(domain: "tcapcut-vision", code: 50, userInfo: [NSLocalizedDescriptionKey: "No video track found"])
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
        throw NSError(domain: "tcapcut-vision", code: 51, userInfo: [NSLocalizedDescriptionKey: "Cannot add reader output"])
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
        throw NSError(domain: "tcapcut-vision", code: 52, userInfo: [NSLocalizedDescriptionKey: "Cannot add writer input"])
    }
    writer.add(writerInput)
    guard reader.startReading() else {
        throw NSError(domain: "tcapcut-vision", code: 53, userInfo: [NSLocalizedDescriptionKey: "Reader failed"])
    }
    writer.startWriting()
    writer.startSession(atSourceTime: .zero)

    let posPts = points.filter { $0.positive != false }
    let negPts = points.filter { $0.positive == false }
    let primaryPt = posPts.first ?? InteractivePointPrompt(x: 0.5, y: 0.5, positive: true)
    var trackedCentroid = CGPoint(x: primaryPt.x, y: primaryPt.y)

    let ciContext = CIContext(options: [.useSoftwareRenderer: false])
    let blackFrame = CIImage(color: CIColor(red: 0, green: 0, blue: 0, alpha: 1)).cropped(to: CGRect(x: 0, y: 0, width: width, height: height))
    var frameCount = 0

    while reader.status == .reading {
        guard let sampleBuffer = readerOutput.copyNextSampleBuffer() else { break }
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { continue }
        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
        let ptsSec = pts.seconds

        var renderedMask: CIImage = blackFrame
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
                var chosenInstances = IndexSet()
                var negLabels = Set<Int>()
                var centroids: [Int: (sx: Double, sy: Double, count: Int)] = [:]

                if let base = CVPixelBufferGetBaseAddress(instanceMap) {
                    // Sample centroids of all detected foreground instances (stride 2 for speed)
                    for py in stride(from: 0, to: mh, by: 2) {
                        let row = base.advanced(by: py * bpr)
                        for px in stride(from: 0, to: mw, by: 2) {
                            let lbl = Int(row.advanced(by: px).load(as: UInt8.self))
                            if lbl > 0 {
                                let cur = centroids[lbl] ?? (0.0, 0.0, 0)
                                centroids[lbl] = (cur.sx + Double(px) / Double(max(1, mw - 1)), cur.sy + Double(1.0 - Double(py) / Double(max(1, mh - 1))), cur.count + 1)
                            }
                        }
                    }

                    // Collect negative labels
                    for np in negPts {
                        let px = min(mw - 1, max(0, Int(round(np.x * Double(mw - 1)))))
                        let py = min(mh - 1, max(0, Int(round((1.0 - np.y) * Double(mh - 1)))))
                        let lbl = Int(base.advanced(by: py * bpr + px).load(as: UInt8.self))
                        if lbl > 0 { negLabels.insert(lbl) }
                    }

                    // On first frame or near refTimeSec, honor exact positive prompts; otherwise track closest centroid
                    if frameCount == 0 || abs(ptsSec - refTimeSec) < 0.08 {
                        for pp in posPts {
                            let cx = min(mw - 1, max(0, Int(round(pp.x * Double(mw - 1)))))
                            let cy = min(mh - 1, max(0, Int(round((1.0 - pp.y) * Double(mh - 1)))))
                            var hitLbl = Int(base.advanced(by: cy * bpr + cx).load(as: UInt8.self))
                            if hitLbl == 0 {
                                // Small spiral search +-12px in case user clicked right on edge
                                outer: for r in 1...12 {
                                    for dy in [-r, 0, r] {
                                        for dx in [-r, 0, r] {
                                            let nx = min(mw - 1, max(0, cx + dx))
                                            let ny = min(mh - 1, max(0, cy + dy))
                                            let l = Int(base.advanced(by: ny * bpr + nx).load(as: UInt8.self))
                                            if l > 0 && !negLabels.contains(l) {
                                                hitLbl = l
                                                break outer
                                            }
                                        }
                                    }
                                }
                            }
                            if hitLbl > 0 && obs.allInstances.contains(hitLbl) && !negLabels.contains(hitLbl) {
                                chosenInstances.insert(hitLbl)
                            }
                        }
                    }

                    // Temporal tracking fallback: match instance closest to trackedCentroid
                    if chosenInstances.isEmpty && !centroids.isEmpty {
                        var bestLbl: Int?
                        var bestDist = Double.greatestFiniteMagnitude
                        for (lbl, st) in centroids where obs.allInstances.contains(lbl) && !negLabels.contains(lbl) && st.count > 4 {
                            let cx = st.sx / Double(st.count)
                            let cy = st.sy / Double(st.count)
                            let dist = hypot(cx - Double(trackedCentroid.x), cy - Double(trackedCentroid.y))
                            if dist < bestDist {
                                bestDist = dist
                                bestLbl = lbl
                            }
                        }
                        if let bl = bestLbl {
                            chosenInstances.insert(bl)
                        }
                    }

                    // Update tracked centroid from selected instance(s)
                    var sumX = 0.0, sumY = 0.0, sumN = 0
                    for lbl in chosenInstances {
                        if let st = centroids[lbl] {
                            sumX += st.sx
                            sumY += st.sy
                            sumN += st.count
                        }
                    }
                    if sumN > 0 {
                        trackedCentroid = CGPoint(x: sumX / Double(sumN), y: sumY / Double(sumN))
                    }
                }
                CVPixelBufferUnlockBaseAddress(instanceMap, .readOnly)

                if chosenInstances.isEmpty {
                    chosenInstances = obs.allInstances
                }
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
        if let pool = adaptor.pixelBufferPool {
            var outBuffer: CVPixelBuffer?
            CVPixelBufferPoolCreatePixelBuffer(nil, pool, &outBuffer)
            if let dst = outBuffer {
                ciContext.render(renderedMask, to: dst)
                adaptor.append(dst, withPresentationTime: pts)
                frameCount += 1
            }
        }
    }

    writerInput.markAsFinished()
    let finishSem = DispatchSemaphore(value: 0)
    writer.finishWriting { finishSem.signal() }
    finishSem.wait()
    print("{\"ok\":true,\"engine\":\"apple-vision-foreground-instance\",\"frames\":\(frameCount),\"output\":\"\(outputPath)\"}")
}

// MARK: - v11 P2: Metal GPU Block-Motion Optical Flow Slow-Mo Compute Pipeline

private let OPTICAL_FLOW_MSL = """
#include <metal_stdlib>
using namespace metal;

inline float luma(float4 c) {
    return dot(c.rgb, float3(0.299f, 0.587f, 0.114f));
}

kernel void compute_block_flow(
    texture2d<float, access::read> texA [[texture(0)]],
    texture2d<float, access::read> texB [[texture(1)]],
    texture2d<float, access::write> flowOut [[texture(2)]],
    uint2 gid [[thread_position_in_grid]]
) {
    uint fw = flowOut.get_width();
    uint fh = flowOut.get_height();
    if (gid.x >= fw || gid.y >= fh) return;

    int w = int(texA.get_width());
    int h = int(texA.get_height());
    int bx = int(gid.x) * 8;
    int by = int(gid.y) * 8;

    float bestSad = 1e9f;
    float2 bestVec = float2(0.0f, 0.0f);

    // Coarse search (step 2, radius +-8)
    for (int dy = -8; dy <= 8; dy += 2) {
        for (int dx = -8; dx <= 8; dx += 2) {
            float sad = 0.0f;
            for (int py = 0; py < 8; py += 2) {
                int ay = clamp(by + py, 0, h - 1);
                int b_y = clamp(ay + dy, 0, h - 1);
                for (int px = 0; px < 8; px += 2) {
                    int ax = clamp(bx + px, 0, w - 1);
                    int b_x = clamp(ax + dx, 0, w - 1);
                    float la = luma(texA.read(uint2(ax, ay)));
                    float lb = luma(texB.read(uint2(b_x, b_y)));
                    sad += fabs(la - lb);
                }
            }
            // Mild regularization toward zero motion to prevent flat-region jitter
            sad += (abs(dx) + abs(dy)) * 0.004f;
            if (sad < bestSad) {
                bestSad = sad;
                bestVec = float2(float(dx), float(dy));
            }
        }
    }

    // Fine 1px refinement around coarse winner
    int cx = int(bestVec.x);
    int cy = int(bestVec.y);
    for (int dy = cy - 1; dy <= cy + 1; dy++) {
        for (int dx = cx - 1; dx <= cx + 1; dx++) {
            float sad = 0.0f;
            for (int py = 0; py < 8; py += 2) {
                int ay = clamp(by + py, 0, h - 1);
                int b_y = clamp(ay + dy, 0, h - 1);
                for (int px = 0; px < 8; px += 2) {
                    int ax = clamp(bx + px, 0, w - 1);
                    int b_x = clamp(ax + dx, 0, w - 1);
                    float la = luma(texA.read(uint2(ax, ay)));
                    float lb = luma(texB.read(uint2(b_x, b_y)));
                    sad += fabs(la - lb);
                }
            }
            sad += (abs(dx) + abs(dy)) * 0.004f;
            if (sad < bestSad) {
                bestSad = sad;
                bestVec = float2(float(dx), float(dy));
            }
        }
    }

    flowOut.write(float4(bestVec.x, bestVec.y, 0.0f, 1.0f), gid);
}

kernel void warp_interpolate_frame(
    texture2d<float, access::sample> texA [[texture(0)]],
    texture2d<float, access::sample> texB [[texture(1)]],
    texture2d<float, access::sample> flowTex [[texture(2)]],
    texture2d<float, access::write> outTex [[texture(3)]],
    constant float &alpha [[buffer(0)]],
    constant uint &mode [[buffer(1)]],
    uint2 gid [[thread_position_in_grid]]
) {
    uint w = outTex.get_width();
    uint h = outTex.get_height();
    if (gid.x >= w || gid.y >= h) return;

    constexpr sampler s(coord::normalized, address::clamp_to_edge, filter::linear);
    float2 uv = (float2(gid) + 0.5f) / float2(float(w), float(h));

    if (mode == 1u) {
        // Pure frame blend
        float4 a = texA.sample(s, uv);
        float4 b = texB.sample(s, uv);
        outTex.write(mix(a, b, alpha), gid);
        return;
    }

    float2 flowPx = flowTex.sample(s, uv).xy;
    float2 flowUv = flowPx / float2(float(w), float(h));

    float2 uvA = clamp(uv - flowUv * alpha, float2(0.0f), float2(1.0f));
    float2 uvB = clamp(uv + flowUv * (1.0f - alpha), float2(0.0f), float2(1.0f));

    float4 colA = texA.sample(s, uvA);
    float4 colB = texB.sample(s, uvB);
    float4 warped = mix(colA, colB, alpha);

    // Occlusion confidence fallback: if warped endpoints diverge strongly, blend softly with linear cross-fade
    float diff = length(colA.rgb - colB.rgb);
    float occWeight = smoothstep(0.18f, 0.55f, diff);
    float4 linearBlend = mix(texA.sample(s, uv), texB.sample(s, uv), alpha);
    float4 finalCol = mix(warped, linearBlend, occWeight * 0.65f);
    finalCol.a = 1.0f;
    outTex.write(finalCol, gid);
}
"""

func runMetalOpticalFlowSlowMo(
    inputPath: String,
    outputPath: String,
    rate: Double,
    mode: String,
    targetFps: Double
) throws {
    guard let device = MTLCreateSystemDefaultDevice(),
          let queue = device.makeCommandQueue() else {
        throw NSError(domain: "tcapcut-vision", code: 60, userInfo: [NSLocalizedDescriptionKey: "Metal GPU device unavailable"])
    }

    let library = try device.makeLibrary(source: OPTICAL_FLOW_MSL, options: nil)
    guard let flowFn = library.makeFunction(name: "compute_block_flow"),
          let warpFn = library.makeFunction(name: "warp_interpolate_frame") else {
        throw NSError(domain: "tcapcut-vision", code: 61, userInfo: [NSLocalizedDescriptionKey: "Failed to load Metal optical flow kernels"])
    }
    let flowPipeline = try device.makeComputePipelineState(function: flowFn)
    let warpPipeline = try device.makeComputePipelineState(function: warpFn)

    let asset = AVURLAsset(url: URL(fileURLWithPath: inputPath))
    let sem = DispatchSemaphore(value: 0)
    var videoTrack: AVAssetTrack?
    var naturalSize = CGSize(width: 1280, height: 720)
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
        throw NSError(domain: "tcapcut-vision", code: 62, userInfo: [NSLocalizedDescriptionKey: "No video track found"])
    }

    let width = max(16, Int(abs(naturalSize.width)) & ~1)
    let height = max(16, Int(abs(naturalSize.height)) & ~1)
    let clampedRate = max(0.15, min(0.85, rate))
    let outFps = max(24.0, min(120.0, targetFps))
    let outDurationSec = max(0.1, durationSec / clampedRate)
    let totalOutFrames = max(1, Int(round(outDurationSec * outFps)))
    let useFrameBlend: UInt32 = (mode == "frame_blend") ? 1 : 0

    let reader = try AVAssetReader(asset: asset)
    let readerOut = AVAssetReaderTrackOutput(
        track: track,
        outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
    )
    readerOut.alwaysCopiesSampleData = false
    guard reader.canAdd(readerOut) else {
        throw NSError(domain: "tcapcut-vision", code: 63, userInfo: [NSLocalizedDescriptionKey: "Cannot add reader output"])
    }
    reader.add(readerOut)
    guard reader.startReading() else {
        throw NSError(domain: "tcapcut-vision", code: 64, userInfo: [NSLocalizedDescriptionKey: "Reader failed to start"])
    }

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
                AVVideoAverageBitRateKey: 12_000_000,
                AVVideoExpectedSourceFrameRateKey: Float(outFps)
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
            kCVPixelBufferHeightKey as String: height,
            kCVPixelBufferMetalCompatibilityKey as String: true
        ]
    )
    guard writer.canAdd(writerInput) else {
        throw NSError(domain: "tcapcut-vision", code: 65, userInfo: [NSLocalizedDescriptionKey: "Cannot add writer input"])
    }
    writer.add(writerInput)
    writer.startWriting()
    writer.startSession(atSourceTime: .zero)

    let texDesc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm, width: width, height: height, mipmapped: false)
    texDesc.usage = [.shaderRead, .shaderWrite]
    guard var texA = device.makeTexture(descriptor: texDesc),
          var texB = device.makeTexture(descriptor: texDesc),
          let outTex = device.makeTexture(descriptor: texDesc) else {
        throw NSError(domain: "tcapcut-vision", code: 66, userInfo: [NSLocalizedDescriptionKey: "Failed to allocate Metal textures"])
    }

    let flowW = max(1, (width + 7) / 8)
    let flowH = max(1, (height + 7) / 8)
    let flowDesc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .rgba16Float, width: flowW, height: flowH, mipmapped: false)
    flowDesc.usage = [.shaderRead, .shaderWrite]
    guard let flowTex = device.makeTexture(descriptor: flowDesc) else {
        throw NSError(domain: "tcapcut-vision", code: 67, userInfo: [NSLocalizedDescriptionKey: "Failed to allocate Metal flow texture"])
    }

    func uploadPixelBuffer(_ pb: CVPixelBuffer, to tex: MTLTexture) {
        CVPixelBufferLockBaseAddress(pb, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(pb, .readOnly) }
        if let base = CVPixelBufferGetBaseAddress(pb) {
            let bpr = CVPixelBufferGetBytesPerRow(pb)
            let rw = min(width, CVPixelBufferGetWidth(pb))
            let rh = min(height, CVPixelBufferGetHeight(pb))
            tex.replace(region: MTLRegionMake2D(0, 0, rw, rh), mipmapLevel: 0, withBytes: base, bytesPerRow: bpr)
        }
    }

    func readNextSourceFrame() -> (Double, CVPixelBuffer)? {
        while reader.status == .reading {
            guard let sb = readerOut.copyNextSampleBuffer() else { return nil }
            if let pb = CMSampleBufferGetImageBuffer(sb) {
                let pts = CMSampleBufferGetPresentationTimeStamp(sb).seconds
                return (pts, pb)
            }
        }
        return nil
    }

    guard let first = readNextSourceFrame() else {
        throw NSError(domain: "tcapcut-vision", code: 68, userInfo: [NSLocalizedDescriptionKey: "Source video had zero frames"])
    }
    var ptsA = first.0
    uploadPixelBuffer(first.1, to: texA)

    var ptsB = ptsA
    if let second = readNextSourceFrame() {
        ptsB = second.0
        uploadPixelBuffer(second.1, to: texB)
    } else {
        uploadPixelBuffer(first.1, to: texB)
    }

    var flowDirty = true
    var renderedFrames = 0
    let timescale: CMTimeScale = 600

    for frameIdx in 0..<totalOutFrames {
        autoreleasepool {
            let outSec = Double(frameIdx) / outFps
            let srcTargetSec = outSec * clampedRate

            while srcTargetSec > ptsB {
                if let next = readNextSourceFrame() {
                    swap(&texA, &texB)
                    ptsA = ptsB
                    ptsB = next.0
                    uploadPixelBuffer(next.1, to: texB)
                    flowDirty = true
                } else {
                    break
                }
            }

            let span = max(0.0001, ptsB - ptsA)
            let alpha = Float(max(0.0, min(1.0, (srcTargetSec - ptsA) / span)))

            guard let cmdBuf = queue.makeCommandBuffer() else { return }

            if flowDirty && useFrameBlend == 0 {
                if let enc = cmdBuf.makeComputeCommandEncoder() {
                    enc.setComputePipelineState(flowPipeline)
                    enc.setTexture(texA, index: 0)
                    enc.setTexture(texB, index: 1)
                    enc.setTexture(flowTex, index: 2)
                    let tg = MTLSize(width: 8, height: 8, depth: 1)
                    let grid = MTLSize(width: flowW, height: flowH, depth: 1)
                    enc.dispatchThreads(grid, threadsPerThreadgroup: tg)
                    enc.endEncoding()
                }
                flowDirty = false
            }

            if let enc = cmdBuf.makeComputeCommandEncoder() {
                enc.setComputePipelineState(warpPipeline)
                enc.setTexture(texA, index: 0)
                enc.setTexture(texB, index: 1)
                enc.setTexture(flowTex, index: 2)
                enc.setTexture(outTex, index: 3)
                var aVal = alpha
                var mVal = useFrameBlend
                enc.setBytes(&aVal, length: MemoryLayout<Float>.size, index: 0)
                enc.setBytes(&mVal, length: MemoryLayout<UInt32>.size, index: 1)
                let tg = MTLSize(width: 16, height: 16, depth: 1)
                let grid = MTLSize(width: width, height: height, depth: 1)
                enc.dispatchThreads(grid, threadsPerThreadgroup: tg)
                enc.endEncoding()
            }

            cmdBuf.commit()
            cmdBuf.waitUntilCompleted()

            while !writerInput.isReadyForMoreMediaData {
                Thread.sleep(forTimeInterval: 0.001)
            }
            if let pool = adaptor.pixelBufferPool {
                var dstBuf: CVPixelBuffer?
                CVPixelBufferPoolCreatePixelBuffer(nil, pool, &dstBuf)
                if let dst = dstBuf {
                    CVPixelBufferLockBaseAddress(dst, [])
                    if let dstBase = CVPixelBufferGetBaseAddress(dst) {
                        let dstBpr = CVPixelBufferGetBytesPerRow(dst)
                        outTex.getBytes(dstBase, bytesPerRow: dstBpr, from: MTLRegionMake2D(0, 0, width, height), mipmapLevel: 0)
                    }
                    CVPixelBufferUnlockBaseAddress(dst, [])
                    let pts = CMTime(value: CMTimeValue(round(outSec * Double(timescale))), timescale: timescale)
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

    let engineLabel = useFrameBlend == 1 ? "metal-frame-blend" : "metal-block-motion-optical-flow"
    print("{\"ok\":true,\"engine\":\"\(engineLabel)\",\"frames\":\(renderedFrames),\"rate\":\(clampedRate),\"targetFps\":\(Int(outFps)),\"metalDevice\":\"\(device.name)\",\"output\":\"\(outputPath)\"}")
}

// MARK: - v11 Single-Frame Metal GPU Visual QA Renderer

func runRenderFramePng(manifestPath: String, timeSec: Double, outputPngPath: String) throws {
    let data = try Data(contentsOf: URL(fileURLWithPath: manifestPath))
    let manifest = try JSONDecoder().decode(MetalRenderManifest.self, from: data)
    let width = max(2, manifest.width & ~1)
    let height = max(2, manifest.height & ~1)
    let playheadUs = Int64(round(max(0.0, timeSec) * 1_000_000.0))

    let mtlDevice = MTLCreateSystemDefaultDevice()
    let ciContext = mtlDevice != nil
        ? CIContext(mtlDevice: mtlDevice!, options: [.workingColorSpace: CGColorSpaceCreateDeviceRGB()])
        : CIContext(options: [.useSoftwareRenderer: false])
    let bgCol = parseHexColor(manifest.backgroundHex, fallback: (0, 0, 0, 1))
    let canvasRect = CGRect(x: 0, y: 0, width: width, height: height)
    var composed = CIImage(color: CIColor(red: bgCol.0, green: bgCol.1, blue: bgCol.2, alpha: 1.0)).cropped(to: canvasRect)
    let rgbColorSpace = CGColorSpaceCreateDeviceRGB()

    let sortedClips = manifest.videoClips.sorted { ($0.zIndex ?? 0) < ($1.zIndex ?? 0) }
    for clip in sortedClips {
        if playheadUs < clip.timelineStartUs || playheadUs >= clip.timelineStartUs + clip.durationUs { continue }
        let localSec = Double(playheadUs - clip.timelineStartUs) / 1_000_000.0
        let srcSec = Double(clip.sourceStartUs) / 1_000_000.0 + localSec * max(0.1, clip.speedRate ?? 1.0)
        var layerOpt: CIImage?
        if clip.kind == "image" {
            layerOpt = CIImage(contentsOf: URL(fileURLWithPath: clip.sourcePath))
        } else {
            let gen = AVAssetImageGenerator(asset: AVURLAsset(url: URL(fileURLWithPath: clip.sourcePath)))
            gen.appliesPreferredTrackTransform = true
            gen.requestedTimeToleranceBefore = CMTime(seconds: 0.04, preferredTimescale: 600)
            gen.requestedTimeToleranceAfter = CMTime(seconds: 0.04, preferredTimescale: 600)
            if let cg = try? gen.copyCGImage(at: CMTime(seconds: srcSec, preferredTimescale: 600), actualTime: nil) {
                layerOpt = CIImage(cgImage: cg)
            }
        }
        guard var layer = layerOpt, layer.extent.width > 0, layer.extent.height > 0 else { continue }
        let fitScale = (clip.fillMode == "cover")
            ? max(CGFloat(width) / layer.extent.width, CGFloat(height) / layer.extent.height)
            : min(CGFloat(width) / layer.extent.width, CGFloat(height) / layer.extent.height)
        let sx = fitScale * CGFloat(clip.scaleX ?? 1.0)
        let sy = fitScale * CGFloat(clip.scaleY ?? 1.0)
        let rotRad = -CGFloat(clip.rotationDeg ?? 0.0) * .pi / 180.0
        let cx = (0.5 + CGFloat(clip.x ?? 0.0) * 0.5) * CGFloat(width)
        let cy = CGFloat(height) - (0.5 + CGFloat(clip.y ?? 0.0) * 0.5) * CGFloat(height)
        var xform = CGAffineTransform(translationX: -layer.extent.midX, y: -layer.extent.midY)
        xform = xform.concatenating(CGAffineTransform(scaleX: sx, y: sy))
        if abs(rotRad) > 0.0001 { xform = xform.concatenating(CGAffineTransform(rotationAngle: rotRad)) }
        xform = xform.concatenating(CGAffineTransform(translationX: cx, y: cy))
        layer = layer.transformed(by: xform)
        composed = layer.composited(over: composed).cropped(to: canvasRect)
    }

    for ov in manifest.textOverlays ?? [] {
        if playheadUs < ov.timelineStartUs || playheadUs >= ov.timelineStartUs + ov.durationUs { continue }
        if let txtImg = renderMetalTextOverlayImage(overlay: ov, playheadUs: playheadUs, canvasW: width, canvasH: height) {
            composed = txtImg.composited(over: composed).cropped(to: canvasRect)
        }
    }

    guard let cgOut = ciContext.createCGImage(composed, from: canvasRect, format: .RGBA8, colorSpace: rgbColorSpace),
          let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: outputPngPath) as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        throw NSError(domain: "tcapcut-vision", code: 70, userInfo: [NSLocalizedDescriptionKey: "Failed to encode rendered Metal frame PNG"])
    }
    CGImageDestinationAddImage(dest, cgOut, nil)
    CGImageDestinationFinalize(dest)
    print("{\"ok\":true,\"width\":\(width),\"height\":\(height),\"timeSec\":\(timeSec),\"output\":\"\(outputPngPath)\"}")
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
    case "render-frame":
        guard args.count >= 5 else {
            fputs("Usage: tcapcut-vision render-frame <manifest.json> <timeSec> <output.png>\n", stderr)
            exit(1)
        }
        try runRenderFramePng(manifestPath: args[2], timeSec: Double(args[3]) ?? 0.0, outputPngPath: args[4])
    case "ocr-subtitles":
        guard args.count >= 3 else {
            fputs("Usage: tcapcut-vision ocr-subtitles <input> [--langs vi-VN,en-US] [--region bottom|top|full] [--fps 2]\n", stderr)
            exit(1)
        }
        let langsStr = parseFlagValue(args, "--langs") ?? "vi-VN,en-US"
        let langs = langsStr.split(separator: ",").map { String($0).trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        let region = parseFlagValue(args, "--region") ?? "bottom"
        let sampleFps = Double(parseFlagValue(args, "--fps") ?? "2.0") ?? 2.0
        try runOcrSubtitles(inputPath: args[2], languages: langs, region: region, sampleFps: sampleFps)
    case "analyze-retouch":
        guard args.count >= 4 else {
            fputs("Usage: tcapcut-vision analyze-retouch <input> <output.json> [--fps 10]\n", stderr)
            exit(1)
        }
        let fpsVal = Double(parseFlagValue(args, "--fps") ?? "10.0") ?? 10.0
        try runAnalyzeRetouch(inputPath: args[2], outputJsonPath: args[3], targetFps: fpsVal)
    case "segment-object":
        guard args.count >= 4 else {
            fputs("Usage: tcapcut-vision segment-object <input> <output_mask.mp4> [--points <json>] [--time 0]\n", stderr)
            exit(1)
        }
        let ptsRaw = parseFlagValue(args, "--points") ?? "[{\"x\":0.5,\"y\":0.5,\"positive\":true}]"
        let decodedPts = (try? JSONDecoder().decode([InteractivePointPrompt].self, from: Data(ptsRaw.utf8)))
            ?? [InteractivePointPrompt(x: 0.5, y: 0.5, positive: true)]
        let refTime = Double(parseFlagValue(args, "--time") ?? "0.0") ?? 0.0
        try runSegmentObjectInteractive(inputPath: args[2], outputPath: args[3], points: decodedPts, refTimeSec: refTime)
    case "optical-flow-slowmo":
        guard args.count >= 4 else {
            fputs("Usage: tcapcut-vision optical-flow-slowmo <input> <output.mp4> [--rate 0.5] [--mode optical_flow|frame_blend] [--fps 60]\n", stderr)
            exit(1)
        }
        let rateVal = Double(parseFlagValue(args, "--rate") ?? "0.5") ?? 0.5
        let modeVal = parseFlagValue(args, "--mode") ?? "optical_flow"
        let fpsVal = Double(parseFlagValue(args, "--fps") ?? "60") ?? 60.0
        try runMetalOpticalFlowSlowMo(inputPath: args[2], outputPath: args[3], rate: rateVal, mode: modeVal, targetFps: fpsVal)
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
