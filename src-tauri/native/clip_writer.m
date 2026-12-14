// Clip export, file side (package 10): an .mp4 written by AVFoundation from
//   • H.264 access units the page encoded with WebCodecs (AVCC framing, passed through untouched),
//   • interleaved 16-bit PCM (the process tap's stereo, or a synthetic track) encoded to AAC here.
// Nothing is rendered or decoded in this file. Thin C surface for src/clip.rs; every call comes
// from one worker thread, in order: open → (audio | video)* → finish | abort.
#import <AVFoundation/AVFoundation.h>
#import <AppKit/AppKit.h>
#import <CoreMedia/CoreMedia.h>
#import <Foundation/Foundation.h>
#import <WebKit/WebKit.h>
#import <unistd.h>

@interface SGClipWriter : NSObject
@property(nonatomic, strong) AVAssetWriter *writer;
@property(nonatomic, strong) AVAssetWriterInput *video;
@property(nonatomic, strong) AVAssetWriterInput *audio;
@property(nonatomic) CMVideoFormatDescriptionRef videoFormat;
@property(nonatomic) CMAudioFormatDescriptionRef audioFormat;
@property(nonatomic) int32_t timescale;
@property(nonatomic) double audioRate;
@property(nonatomic) int32_t audioChannels;
@property(nonatomic) BOOL videoEnded;
@property(nonatomic) BOOL audioEnded;
@end

@implementation SGClipWriter
- (void)dealloc {
  if (_videoFormat) CFRelease(_videoFormat);
  if (_audioFormat) CFRelease(_audioFormat);
}
@end

static void clip_err(char *err, int32_t len, NSString *msg) {
  if (!err || len <= 0) return;
  strlcpy(err, msg.UTF8String ?: "error", (size_t)len);
}

/// The writer applies back pressure between its inputs; samples are fed interleaved (clip.rs), so
/// an input that is not ready becomes ready within a few milliseconds.
static BOOL wait_ready(AVAssetWriter *writer, AVAssetWriterInput *input) {
  for (int i = 0; i < 5000; i++) {
    if (input.readyForMoreMediaData) return YES;
    if (writer.status != AVAssetWriterStatusWriting) return NO;
    usleep(2000);
  }
  return NO;
}

/// `avcc`: the AVCDecoderConfigurationRecord of the stream (VideoEncoder's decoderConfig.description).
/// `audio_channels` 0 = no audio track. Returns NULL and fills `err` on failure.
void *sg_clip_open(const char *path, int32_t width, int32_t height, const uint8_t *avcc, int32_t avcc_len, int32_t timescale,
                   int32_t full_range, double audio_rate, int32_t audio_channels, int32_t audio_bitrate, char *err, int32_t err_len) {
  @autoreleasepool {
    if (!path || !avcc || avcc_len < 7 || width <= 0 || height <= 0 || timescale <= 0) {
      clip_err(err, err_len, @"bad clip parameters");
      return NULL;
    }
    NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
    [NSFileManager.defaultManager removeItemAtURL:url error:nil];
    NSError *error = nil;
    AVAssetWriter *writer = [AVAssetWriter assetWriterWithURL:url fileType:AVFileTypeMPEG4 error:&error];
    if (!writer) {
      clip_err(err, err_len, [NSString stringWithFormat:@"cannot create the file: %@", error.localizedDescription]);
      return NULL;
    }
    writer.shouldOptimizeForNetworkUse = YES; // moov first: plays while uploading / streaming

    SGClipWriter *w = [SGClipWriter new];
    w.writer = writer;
    w.timescale = timescale;
    w.audioRate = audio_rate;
    w.audioChannels = audio_channels;

    // BT.709 tags: what the encoder converted the sRGB canvas with (colr atom; players and
    // the re-encoders of social apps read it instead of guessing from the resolution)
    NSDictionary *ext = @{
      (__bridge NSString *)kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms: @{@"avcC": [NSData dataWithBytes:avcc length:(NSUInteger)avcc_len]},
      (__bridge NSString *)kCMFormatDescriptionExtension_ColorPrimaries: (__bridge NSString *)kCMFormatDescriptionColorPrimaries_ITU_R_709_2,
      (__bridge NSString *)kCMFormatDescriptionExtension_TransferFunction: (__bridge NSString *)kCMFormatDescriptionTransferFunction_ITU_R_709_2,
      (__bridge NSString *)kCMFormatDescriptionExtension_YCbCrMatrix: (__bridge NSString *)kCMFormatDescriptionYCbCrMatrix_ITU_R_709_2,
      (__bridge NSString *)kCMFormatDescriptionExtension_FullRangeVideo: full_range ? @YES : @NO,
    };
    CMVideoFormatDescriptionRef vf = NULL;
    OSStatus st = CMVideoFormatDescriptionCreate(kCFAllocatorDefault, kCMVideoCodecType_H264, width, height, (__bridge CFDictionaryRef)ext, &vf);
    if (st != noErr || !vf) {
      clip_err(err, err_len, [NSString stringWithFormat:@"video format description failed (%d)", (int)st]);
      return NULL;
    }
    w.videoFormat = vf;
    // nil settings = pass the compressed samples through
    AVAssetWriterInput *video = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo outputSettings:nil sourceFormatHint:vf];
    video.expectsMediaDataInRealTime = NO;
    video.mediaTimeScale = timescale;
    if (![writer canAddInput:video]) { clip_err(err, err_len, @"the writer refused the video track"); return NULL; }
    [writer addInput:video];
    w.video = video;

    if (audio_channels > 0 && audio_rate > 0) {
      AudioStreamBasicDescription asbd = {0};
      asbd.mSampleRate = audio_rate;
      asbd.mFormatID = kAudioFormatLinearPCM;
      asbd.mFormatFlags = kLinearPCMFormatFlagIsSignedInteger | kLinearPCMFormatFlagIsPacked;
      asbd.mChannelsPerFrame = (UInt32)audio_channels;
      asbd.mBitsPerChannel = 16;
      asbd.mBytesPerFrame = 2 * (UInt32)audio_channels;
      asbd.mBytesPerPacket = asbd.mBytesPerFrame;
      asbd.mFramesPerPacket = 1;
      CMAudioFormatDescriptionRef af = NULL;
      st = CMAudioFormatDescriptionCreate(kCFAllocatorDefault, &asbd, 0, NULL, 0, NULL, NULL, &af);
      if (st != noErr || !af) { clip_err(err, err_len, [NSString stringWithFormat:@"audio format description failed (%d)", (int)st]); return NULL; }
      w.audioFormat = af;
      NSDictionary *settings = @{
        AVFormatIDKey: @(kAudioFormatMPEG4AAC),
        AVSampleRateKey: @(audio_rate),
        AVNumberOfChannelsKey: @(audio_channels),
        AVEncoderBitRateKey: @(audio_bitrate),
      };
      if (![writer canApplyOutputSettings:settings forMediaType:AVMediaTypeAudio]) {
        clip_err(err, err_len, @"the writer refused the audio settings");
        return NULL;
      }
      AVAssetWriterInput *audio = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeAudio outputSettings:settings sourceFormatHint:af];
      audio.expectsMediaDataInRealTime = NO;
      if (![writer canAddInput:audio]) { clip_err(err, err_len, @"the writer refused the audio track"); return NULL; }
      [writer addInput:audio];
      w.audio = audio;
    }

    if (![writer startWriting]) {
      clip_err(err, err_len, [NSString stringWithFormat:@"cannot start writing: %@", writer.error.localizedDescription]);
      return NULL;
    }
    [writer startSessionAtSourceTime:kCMTimeZero];
    return (void *)CFBridgingRetain(w);
  }
}

/// One access unit. `pts`, `dts`, `duration` in the clip's timescale. Returns 0 on success.
int32_t sg_clip_video(void *handle, const uint8_t *data, int32_t len, int64_t pts, int64_t dts, int64_t duration, int32_t key, char *err, int32_t err_len) {
  @autoreleasepool {
    SGClipWriter *w = (__bridge SGClipWriter *)handle;
    if (!w || !data || len <= 0) { clip_err(err, err_len, @"bad video sample"); return -1; }
    CMBlockBufferRef block = NULL;
    OSStatus st = CMBlockBufferCreateWithMemoryBlock(kCFAllocatorDefault, NULL, (size_t)len, kCFAllocatorDefault, NULL, 0, (size_t)len, kCMBlockBufferAssureMemoryNowFlag, &block);
    if (st == noErr) st = CMBlockBufferReplaceDataBytes(data, block, 0, (size_t)len);
    if (st != noErr || !block) { if (block) CFRelease(block); clip_err(err, err_len, [NSString stringWithFormat:@"video block failed (%d)", (int)st]); return -1; }
    CMSampleTimingInfo timing = { CMTimeMake(duration, w.timescale), CMTimeMake(pts, w.timescale), CMTimeMake(dts, w.timescale) };
    size_t size = (size_t)len;
    CMSampleBufferRef sample = NULL;
    st = CMSampleBufferCreateReady(kCFAllocatorDefault, block, w.videoFormat, 1, 1, &timing, 1, &size, &sample);
    CFRelease(block);
    if (st != noErr || !sample) { clip_err(err, err_len, [NSString stringWithFormat:@"video sample failed (%d)", (int)st]); return -1; }
    if (!key) {
      CFArrayRef atts = CMSampleBufferGetSampleAttachmentsArray(sample, true);
      if (atts && CFArrayGetCount(atts) > 0) {
        CFMutableDictionaryRef d = (CFMutableDictionaryRef)CFArrayGetValueAtIndex(atts, 0);
        CFDictionarySetValue(d, kCMSampleAttachmentKey_NotSync, kCFBooleanTrue);
        CFDictionarySetValue(d, kCMSampleAttachmentKey_DependsOnOthers, kCFBooleanTrue);
      }
    }
    BOOL ok = wait_ready(w.writer, w.video) && [w.video appendSampleBuffer:sample];
    CFRelease(sample);
    if (!ok) {
      clip_err(err, err_len, [NSString stringWithFormat:@"video append failed: %@", w.writer.error.localizedDescription ?: @"writer not ready"]);
      return -1;
    }
    return 0;
  }
}

/// `frames` frames of interleaved int16 starting at frame `start` of the clip. Returns 0 on success.
int32_t sg_clip_audio(void *handle, const int16_t *pcm, int32_t frames, int64_t start, char *err, int32_t err_len) {
  @autoreleasepool {
    SGClipWriter *w = (__bridge SGClipWriter *)handle;
    if (!w || !w.audio || !pcm || frames <= 0) { clip_err(err, err_len, @"bad audio block"); return -1; }
    size_t bytes = (size_t)frames * 2u * (size_t)w.audioChannels;
    CMBlockBufferRef block = NULL;
    OSStatus st = CMBlockBufferCreateWithMemoryBlock(kCFAllocatorDefault, NULL, bytes, kCFAllocatorDefault, NULL, 0, bytes, kCMBlockBufferAssureMemoryNowFlag, &block);
    if (st == noErr) st = CMBlockBufferReplaceDataBytes(pcm, block, 0, bytes);
    if (st != noErr || !block) { if (block) CFRelease(block); clip_err(err, err_len, [NSString stringWithFormat:@"audio block failed (%d)", (int)st]); return -1; }
    CMSampleBufferRef sample = NULL;
    st = CMAudioSampleBufferCreateReadyWithPacketDescriptions(kCFAllocatorDefault, block, w.audioFormat, frames, CMTimeMake(start, (int32_t)llround(w.audioRate)), NULL, &sample);
    CFRelease(block);
    if (st != noErr || !sample) { clip_err(err, err_len, [NSString stringWithFormat:@"audio sample failed (%d)", (int)st]); return -1; }
    BOOL ok = wait_ready(w.writer, w.audio) && [w.audio appendSampleBuffer:sample];
    CFRelease(sample);
    if (!ok) {
      clip_err(err, err_len, [NSString stringWithFormat:@"audio append failed: %@", w.writer.error.localizedDescription ?: @"writer not ready"]);
      return -1;
    }
    return 0;
  }
}

/// Close the file. `end` (clip timescale) = the clip's length. Releases the handle. 0 on success.
int32_t sg_clip_finish(void *handle, int64_t end, char *err, int32_t err_len) {
  @autoreleasepool {
    if (!handle) return -1;
    SGClipWriter *w = (SGClipWriter *)CFBridgingRelease(handle);
    if (!w.videoEnded) [w.video markAsFinished];
    if (w.audio && !w.audioEnded) [w.audio markAsFinished];
    [w.writer endSessionAtSourceTime:CMTimeMake(end, w.timescale)];
    dispatch_semaphore_t done = dispatch_semaphore_create(0);
    [w.writer finishWritingWithCompletionHandler:^{ dispatch_semaphore_signal(done); }];
    dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 60 * NSEC_PER_SEC));
    if (w.writer.status != AVAssetWriterStatusCompleted) {
      clip_err(err, err_len, [NSString stringWithFormat:@"finishing the file failed: %@", w.writer.error.localizedDescription ?: @"unknown"]);
      [NSFileManager.defaultManager removeItemAtURL:w.writer.outputURL error:nil];
      return -1;
    }
    // the fast-start pass (shouldOptimizeForNetworkUse) can leave its work file "<name>.sb-…" next to the clip
    NSURL *out = w.writer.outputURL;
    NSString *prefix = [out.lastPathComponent stringByAppendingString:@".sb-"];
    NSURL *dir = out.URLByDeletingLastPathComponent;
    w = nil;
    for (NSURL *f in [NSFileManager.defaultManager contentsOfDirectoryAtURL:dir includingPropertiesForKeys:nil options:0 error:nil]) {
      if ([f.lastPathComponent hasPrefix:prefix]) [NSFileManager.defaultManager removeItemAtURL:f error:nil];
    }
    return 0;
  }
}

/// 1 when the input (0 = video, 1 = audio) takes another sample now, 0 when it waits for the
/// other input to catch up, -1 when the writer failed.
int32_t sg_clip_ready(void *handle, int32_t which) {
  SGClipWriter *w = (__bridge SGClipWriter *)handle;
  if (!w || w.writer.status != AVAssetWriterStatusWriting) return -1;
  AVAssetWriterInput *input = which ? w.audio : w.video;
  return input && input.readyForMoreMediaData ? 1 : 0;
}

/// No more samples for that input (the other one no longer waits for it).
void sg_clip_end_input(void *handle, int32_t which) {
  SGClipWriter *w = (__bridge SGClipWriter *)handle;
  if (!w) return;
  if (which) { if (w.audio && !w.audioEnded) { w.audioEnded = YES; [w.audio markAsFinished]; } }
  else if (!w.videoEnded) { w.videoEnded = YES; [w.video markAsFinished]; }
}

/// Give up: cancel and delete the partial file. Releases the handle.
void sg_clip_abort(void *handle) {
  @autoreleasepool {
    if (!handle) return;
    SGClipWriter *w = (SGClipWriter *)CFBridgingRelease(handle);
    NSURL *url = w.writer.outputURL;
    [w.writer cancelWriting];
    [NSFileManager.defaultManager removeItemAtURL:url error:nil];
  }
}

/// ~/Movies of the user (the sandbox-free app writes there directly).
int32_t sg_movies_dir(char *out, int32_t len) {
  @autoreleasepool {
    NSURL *url = [NSFileManager.defaultManager URLsForDirectory:NSMoviesDirectory inDomains:NSUserDomainMask].firstObject;
    if (!url || !out || len <= 0) return 0;
    strlcpy(out, url.path.UTF8String ?: "", (size_t)len);
    return 1;
  }
}

/// Select the file in a Finder window (the user's own "Show in Finder" click).
void sg_reveal_in_finder(const char *path) {
  @autoreleasepool {
    if (!path) return;
    NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
    dispatch_async(dispatch_get_main_queue(), ^{ [NSWorkspace.sharedWorkspace activateFileViewerSelectingURLs:@[url]]; });
  }
}

// A page that is in no window is suspended by WebKit after a few seconds (the app idle in the
// menu bar: wanted). A clip being rendered must go on when its window is closed or hidden:
// `on` lifts the suspension for that time. Main thread.
void sg_webview_keep_running(void *webview, int on) {
  if (!webview) return;
  WKWebView *view = (__bridge WKWebView *)webview;
  if (![view isKindOfClass:[WKWebView class]]) return;
  if (@available(macOS 14.0, *)) {
    view.configuration.preferences.inactiveSchedulingPolicy = on ? WKInactiveSchedulingPolicyNone : WKInactiveSchedulingPolicySuspend;
  }
}
