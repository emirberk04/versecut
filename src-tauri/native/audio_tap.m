// Core Audio process tap (macOS 14.2+): captures the audio another process plays, without a
// virtual device and without touching the system output. Thin C surface for src/audio_tap.rs.
//
//   CATapDescription (stereo mixdown of the given processes, or of everything but us; unmuted,
//   private) → AudioHardwareCreateProcessTap → private aggregate device that holds only the tap
//   → IOProc → mono downmix into a lock-free ring → sg_tap_read() from a normal thread.
//
// The real-time callback never locks or allocates. Everything is weak-linked / looked up at run
// time so the binary still loads on macOS 12–14.1 (sg_tap_supported() == 0 there).
#import <CoreAudio/CoreAudio.h>
#import <CoreAudio/AudioHardwareTapping.h>
#import <CoreAudio/CATapDescription.h>
#import <Foundation/Foundation.h>
#import <dispatch/dispatch.h>
#import <dlfcn.h>
#import <mach-o/dyld.h>
#import <crt_externs.h>
#import <spawn.h>
#import <stdatomic.h>
#import <sys/param.h>
#import <time.h>
#import <unistd.h>

#define SG_RING_FRAMES 65536u // 1.36 s at 48 kHz; power of two
#define SG_RING_MASK (SG_RING_FRAMES - 1u)

typedef struct {
  uint32_t object_id;
  int32_t pid;
  uint8_t running_output;
  char bundle_id[256];
} SGTapProcess;

typedef struct {
  AudioObjectID tap;
  AudioObjectID aggregate;
  AudioDeviceIOProcID proc;
  double sample_rate;
  uint32_t channels;
  // ring: written by the IOProc only, read by sg_tap_read only
  float *ring;
  // the same frames in stereo (interleaved L R, same indices as `ring`): clip export (clip.rs)
  float *ring_st;
  _Atomic uint64_t seq;         // seqlock around (written, end_epoch_ns)
  _Atomic uint64_t written;     // total mono frames written
  _Atomic uint64_t end_epoch_ns; // wall clock at which the last written frame was delivered
  _Atomic uint64_t callbacks;
  uint64_t read;                // total frames handed out
  dispatch_semaphore_t wake;
} SGTap;

static AudioObjectPropertyAddress kGlobal(AudioObjectPropertySelector sel) {
  AudioObjectPropertyAddress a = { sel, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
  return a;
}

static uint64_t epoch_ns(void) { return clock_gettime_nsec_np(CLOCK_REALTIME); }

static void set_err(char *err, int32_t len, NSString *msg) {
  if (!err || len <= 0) return;
  strlcpy(err, msg.UTF8String ?: "error", (size_t)len);
}

int32_t sg_tap_supported(void) {
  if (@available(macOS 14.2, *)) return NSClassFromString(@"CATapDescription") != nil ? 1 : 0;
  return 0;
}

// ---- permission (TCC "System Audio Recording Only") ---------------------------------------
// There is no public API to ask whether audio capture is allowed; the tap simply delivers
// silence when it is not. The TCC framework's own entry points answer it (the same ones Apple's
// frameworks call); when they are missing the caller falls back to "undetermined" and infers the
// state from the samples.
typedef int (*TCCPreflightFn)(CFStringRef service, CFDictionaryRef options);
typedef void (*TCCRequestFn)(CFStringRef service, CFDictionaryRef options, void (^completion)(Boolean granted));

static void *tcc_symbol(const char *name) {
  static void *handle;
  static dispatch_once_t once;
  dispatch_once(&once, ^{ handle = dlopen("/System/Library/PrivateFrameworks/TCC.framework/TCC", RTLD_NOW); });
  return handle ? dlsym(handle, name) : NULL;
}

/// 0 granted · 1 denied · 2 not determined · -1 cannot tell
int32_t sg_tap_permission(void) {
  TCCPreflightFn preflight = (TCCPreflightFn)tcc_symbol("TCCAccessPreflight");
  if (!preflight) return -1;
  int r = preflight(CFSTR("kTCCServiceAudioCapture"), NULL);
  return (r >= 0 && r <= 2) ? r : -1;
}

/// Shows the system prompt when the state is "not determined" (the system never shows it twice).
/// `done(granted, ctx)` is called on an arbitrary queue. Returns 0 when the request entry point is
/// missing (nothing was asked; `done` is not called).
int32_t sg_tap_request_permission(void (*done)(int32_t granted, void *ctx), void *ctx) {
  TCCRequestFn request = (TCCRequestFn)tcc_symbol("TCCAccessRequest");
  if (!request) return 0;
  request(CFSTR("kTCCServiceAudioCapture"), NULL, ^(Boolean granted) {
    if (done) done(granted ? 1 : 0, ctx);
  });
  return 1;
}

// ---- our own TCC identity -----------------------------------------------------------------
// TCC charges a permission to the *responsible* process: for a binary started from a terminal,
// an IDE or an agent session (`pnpm tauri dev`) that is the app that started it, not us. Such a
// launcher has no NSAudioCaptureUsageDescription, so the system cannot show the audio prompt on
// its behalf: the request fails at once and the state stays "not determined" for ever (seen on
// 9 Dec 2026: tccd "AUTHREQ_PROMPTING … subject=<launcher>" → authReason 8, missing usage string).
// Re-executing ourselves with the responsibility disclaimed (what browsers and IDEs do for their
// children) makes this process its own subject: the prompt is shown under our name with our
// usage string (embedded in the dev binary, Info.plist in the bundle). A no-op when we already
// are responsible (app launched by Finder / `open`).

/// pid of the process TCC holds responsible for us (our own pid when that is us; -1 unknown)
int32_t sg_responsible_pid(void) {
  pid_t (*resp)(pid_t) = (pid_t (*)(pid_t))dlsym(RTLD_DEFAULT, "responsibility_get_pid_responsible_for_pid");
  return resp ? (int32_t)resp(getpid()) : -1;
}

/// Replace this process image by itself with the TCC responsibility disclaimed. Returns only when
/// nothing was done: 0 = not needed / not possible, -1 = the exec failed. Same pid, same
/// arguments, same stdio; SARKI_DISCLAIMED marks the second run (never loops).
int32_t sg_disclaim_and_reexec(void) {
  if (getenv("SARKI_DISCLAIMED") || getenv("SARKI_NO_DISCLAIM")) return 0;
  int (*disclaim)(posix_spawnattr_t *, int) = (int (*)(posix_spawnattr_t *, int))dlsym(RTLD_DEFAULT, "responsibility_spawnattrs_setdisclaim");
  if (!disclaim) return 0;
  char path[MAXPATHLEN];
  uint32_t len = sizeof(path);
  if (_NSGetExecutablePath(path, &len) != 0) return 0;
  // "responsible == us" proves our own identity only for an app bundle started by the system.
  // A bare binary whose launcher has exited also reports itself, yet TCC keeps charging the
  // launcher's identity (seen with `tauri dev` left running by a finished session).
  if (sg_responsible_pid() == (int32_t)getpid() && strstr(path, ".app/Contents/MacOS/")) return 0;
  posix_spawnattr_t attr;
  if (posix_spawnattr_init(&attr) != 0) return 0;
  if (posix_spawnattr_setflags(&attr, POSIX_SPAWN_SETEXEC) != 0 || disclaim(&attr, 1) != 0) {
    posix_spawnattr_destroy(&attr);
    return 0;
  }
  setenv("SARKI_DISCLAIMED", "1", 1);
  posix_spawn(NULL, path, NULL, &attr, *_NSGetArgv(), *_NSGetEnviron());
  // still here: the exec did not happen
  posix_spawnattr_destroy(&attr);
  unsetenv("SARKI_DISCLAIMED");
  return -1;
}

// ---- input devices ---------------------------------------------------------------------------
/// Is there an audio device with input channels whose name contains `needle` (case-insensitive)?
/// Reading the device list needs no permission — unlike the page's enumerateDevices(), whose
/// labels stay empty until microphone access was granted.
int32_t sg_input_device_present(const char *needle) {
  if (!needle) return 0;
  AudioObjectPropertyAddress list = kGlobal(kAudioHardwarePropertyDevices);
  UInt32 size = 0;
  if (AudioObjectGetPropertyDataSize(kAudioObjectSystemObject, &list, 0, NULL, &size) != noErr || size == 0) return 0;
  AudioObjectID *ids = malloc(size);
  if (!ids) return 0;
  if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &list, 0, NULL, &size, ids) != noErr) { free(ids); return 0; }
  int32_t n = (int32_t)(size / sizeof(AudioObjectID));
  int32_t found = 0;
  NSString *want = [NSString stringWithUTF8String:needle];
  for (int32_t i = 0; i < n && !found; i++) {
    AudioObjectPropertyAddress streams = { kAudioDevicePropertyStreams, kAudioObjectPropertyScopeInput, kAudioObjectPropertyElementMain };
    UInt32 s = 0;
    if (AudioObjectGetPropertyDataSize(ids[i], &streams, 0, NULL, &s) != noErr || s == 0) continue;
    AudioObjectPropertyAddress name = kGlobal(kAudioObjectPropertyName);
    CFStringRef cf = NULL;
    s = sizeof(cf);
    if (AudioObjectGetPropertyData(ids[i], &name, 0, NULL, &s, &cf) != noErr || !cf) continue;
    if (want && [(__bridge NSString *)cf rangeOfString:want options:NSCaseInsensitiveSearch].location != NSNotFound) found = 1;
    CFRelease(cf);
  }
  free(ids);
  return found;
}

// ---- process objects -------------------------------------------------------------------------
int32_t sg_tap_list_processes(SGTapProcess *out, int32_t max) {
  AudioObjectPropertyAddress list = kGlobal(kAudioHardwarePropertyProcessObjectList);
  UInt32 size = 0;
  if (AudioObjectGetPropertyDataSize(kAudioObjectSystemObject, &list, 0, NULL, &size) != noErr || size == 0) return 0;
  AudioObjectID *ids = malloc(size);
  if (!ids) return 0;
  if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &list, 0, NULL, &size, ids) != noErr) { free(ids); return 0; }
  int32_t n = (int32_t)(size / sizeof(AudioObjectID));
  int32_t count = 0;
  for (int32_t i = 0; i < n && count < max; i++) {
    SGTapProcess *p = &out[count];
    memset(p, 0, sizeof(*p));
    p->object_id = ids[i];
    AudioObjectPropertyAddress a = kGlobal(kAudioProcessPropertyPID);
    pid_t pid = -1;
    UInt32 s = sizeof(pid);
    if (AudioObjectGetPropertyData(ids[i], &a, 0, NULL, &s, &pid) != noErr) continue;
    p->pid = pid;
    a = kGlobal(kAudioProcessPropertyIsRunningOutput);
    UInt32 running = 0;
    s = sizeof(running);
    if (AudioObjectGetPropertyData(ids[i], &a, 0, NULL, &s, &running) == noErr) p->running_output = running ? 1 : 0;
    a = kGlobal(kAudioProcessPropertyBundleID);
    CFStringRef bundle = NULL;
    s = sizeof(bundle);
    if (AudioObjectGetPropertyData(ids[i], &a, 0, NULL, &s, &bundle) == noErr && bundle) {
      CFStringGetCString(bundle, p->bundle_id, sizeof(p->bundle_id), kCFStringEncodingUTF8);
      CFRelease(bundle);
    }
    count++;
  }
  free(ids);
  return count;
}

static AudioObjectID own_process_object(void) {
  AudioObjectPropertyAddress a = kGlobal(kAudioHardwarePropertyTranslatePIDToProcessObject);
  pid_t pid = getpid();
  AudioObjectID obj = kAudioObjectUnknown;
  UInt32 s = sizeof(obj);
  if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &a, sizeof(pid), &pid, &s, &obj) != noErr) return kAudioObjectUnknown;
  return obj;
}

// ---- capture ---------------------------------------------------------------------------------
static OSStatus sg_ioproc(AudioObjectID device, const AudioTimeStamp *now, const AudioBufferList *input,
                          const AudioTimeStamp *inputTime, AudioBufferList *output, const AudioTimeStamp *outputTime, void *client) {
  (void)device; (void)now; (void)inputTime; (void)output; (void)outputTime;
  SGTap *tap = (SGTap *)client;
  atomic_fetch_add_explicit(&tap->callbacks, 1, memory_order_relaxed);
  if (!input || input->mNumberBuffers == 0) return noErr;
  const AudioBuffer *first = &input->mBuffers[0];
  if (!first->mData || first->mNumberChannels == 0) return noErr;
  uint64_t w = atomic_load_explicit(&tap->written, memory_order_relaxed);
  uint32_t frames;
  if (input->mNumberBuffers == 1) {
    // interleaved
    uint32_t ch = first->mNumberChannels;
    frames = first->mDataByteSize / (uint32_t)(sizeof(float) * ch);
    const float *src = (const float *)first->mData;
    float k = 1.0f / (float)ch;
    for (uint32_t i = 0; i < frames; i++) {
      float sum = 0;
      for (uint32_t c = 0; c < ch; c++) sum += src[i * ch + c];
      uint64_t at = (w + i) & SG_RING_MASK;
      tap->ring[at] = sum * k;
      tap->ring_st[at * 2] = src[i * ch];
      tap->ring_st[at * 2 + 1] = src[i * ch + (ch > 1 ? 1 : 0)];
    }
  } else {
    // one buffer per channel
    uint32_t ch = input->mNumberBuffers;
    frames = first->mDataByteSize / (uint32_t)sizeof(float);
    float k = 1.0f / (float)ch;
    for (uint32_t i = 0; i < frames; i++) {
      float sum = 0, lr[2] = {0, 0};
      for (uint32_t c = 0; c < ch; c++) {
        const AudioBuffer *b = &input->mBuffers[c];
        if (b->mData && b->mDataByteSize >= (i + 1) * sizeof(float)) {
          float v = ((const float *)b->mData)[i];
          sum += v;
          if (c < 2) lr[c] = v;
        }
      }
      uint64_t at = (w + i) & SG_RING_MASK;
      tap->ring[at] = sum * k;
      tap->ring_st[at * 2] = lr[0];
      tap->ring_st[at * 2 + 1] = ch > 1 ? lr[1] : lr[0];
    }
  }
  atomic_fetch_add_explicit(&tap->seq, 1, memory_order_release);
  atomic_store_explicit(&tap->written, w + frames, memory_order_release);
  atomic_store_explicit(&tap->end_epoch_ns, epoch_ns(), memory_order_release);
  atomic_fetch_add_explicit(&tap->seq, 1, memory_order_release);
  dispatch_semaphore_signal(tap->wake);
  return noErr;
}

static void sg_teardown(SGTap *tap) {
  if (!tap) return;
  if (@available(macOS 14.2, *)) {
    if (tap->aggregate != kAudioObjectUnknown) {
      if (tap->proc) {
        AudioDeviceStop(tap->aggregate, tap->proc);
        AudioDeviceDestroyIOProcID(tap->aggregate, tap->proc);
      }
      AudioHardwareDestroyAggregateDevice(tap->aggregate);
    }
    if (tap->tap != kAudioObjectUnknown) AudioHardwareDestroyProcessTap(tap->tap);
  }
  // an IOProc call that was already running finishes well within this
  usleep(30 * 1000);
  free(tap->ring);
  free(tap->ring_st);
  tap->wake = nil;
  free(tap);
}

/// `objects` = process objects to tap; n == 0 taps the whole output mix except this process.
/// Returns NULL and fills `err` on failure. Never changes the output device, volume or mute.
void *sg_tap_start(const uint32_t *objects, int32_t n, char *err, int32_t err_len) {
  if (!sg_tap_supported()) { set_err(err, err_len, @"process taps need macOS 14.2 or later"); return NULL; }
  if (@available(macOS 14.2, *)) {
    @autoreleasepool {
      CATapDescription *desc;
      if (n > 0) {
        NSMutableArray<NSNumber *> *list = [NSMutableArray arrayWithCapacity:(NSUInteger)n];
        for (int32_t i = 0; i < n; i++) [list addObject:@(objects[i])];
        desc = [[CATapDescription alloc] initStereoMixdownOfProcesses:list];
      } else {
        AudioObjectID own = own_process_object();
        desc = [[CATapDescription alloc] initStereoGlobalTapButExcludeProcesses:(own != kAudioObjectUnknown ? @[@(own)] : @[])];
      }
      desc.UUID = [NSUUID UUID];
      desc.name = @"Visualizer tap";
      desc.privateTap = YES;
      desc.muteBehavior = CATapUnmuted; // the listener keeps hearing the music

      SGTap *tap = calloc(1, sizeof(SGTap));
      if (!tap) { set_err(err, err_len, @"out of memory"); return NULL; }
      tap->tap = kAudioObjectUnknown;
      tap->aggregate = kAudioObjectUnknown;
      tap->ring = calloc(SG_RING_FRAMES, sizeof(float));
      tap->ring_st = calloc(SG_RING_FRAMES * 2u, sizeof(float));
      tap->wake = dispatch_semaphore_create(0);
      if (!tap->ring || !tap->ring_st) { free(tap->ring); free(tap->ring_st); free(tap); set_err(err, err_len, @"out of memory"); return NULL; }

      OSStatus st = AudioHardwareCreateProcessTap(desc, &tap->tap);
      if (st != noErr || tap->tap == kAudioObjectUnknown) {
        set_err(err, err_len, [NSString stringWithFormat:@"AudioHardwareCreateProcessTap failed (%d)", (int)st]);
        tap->tap = kAudioObjectUnknown;
        sg_teardown(tap);
        return NULL;
      }

      AudioStreamBasicDescription fmt = {0};
      UInt32 size = sizeof(fmt);
      AudioObjectPropertyAddress fa = kGlobal(kAudioTapPropertyFormat);
      st = AudioObjectGetPropertyData(tap->tap, &fa, 0, NULL, &size, &fmt);
      if (st != noErr || fmt.mSampleRate <= 0) {
        set_err(err, err_len, [NSString stringWithFormat:@"tap format unavailable (%d)", (int)st]);
        sg_teardown(tap);
        return NULL;
      }
      if (fmt.mFormatID != kAudioFormatLinearPCM || !(fmt.mFormatFlags & kAudioFormatFlagIsFloat) || fmt.mBitsPerChannel != 32) {
        set_err(err, err_len, @"tap format is not 32-bit float PCM");
        sg_teardown(tap);
        return NULL;
      }
      tap->sample_rate = fmt.mSampleRate;
      tap->channels = fmt.mChannelsPerFrame;

      // A private aggregate device whose only member is the tap: nothing appears in the user's
      // device lists, no existing device is reconfigured, and it does not depend on which output
      // device is selected (a multi-output device cannot be nested in an aggregate).
      NSDictionary *aggregate = @{
        @kAudioAggregateDeviceNameKey: @"Visualizer tap",
        @kAudioAggregateDeviceUIDKey: [NSString stringWithFormat:@"visualizer-tap-%@", NSUUID.UUID.UUIDString],
        @kAudioAggregateDeviceIsPrivateKey: @YES,
        @kAudioAggregateDeviceIsStackedKey: @NO,
        @kAudioAggregateDeviceTapAutoStartKey: @YES,
        @kAudioAggregateDeviceSubDeviceListKey: @[],
        @kAudioAggregateDeviceTapListKey: @[@{
          @kAudioSubTapUIDKey: desc.UUID.UUIDString,
          @kAudioSubTapDriftCompensationKey: @YES,
        }],
      };
      st = AudioHardwareCreateAggregateDevice((__bridge CFDictionaryRef)aggregate, &tap->aggregate);
      if (st != noErr || tap->aggregate == kAudioObjectUnknown) {
        set_err(err, err_len, [NSString stringWithFormat:@"AudioHardwareCreateAggregateDevice failed (%d)", (int)st]);
        tap->aggregate = kAudioObjectUnknown;
        sg_teardown(tap);
        return NULL;
      }
      st = AudioDeviceCreateIOProcID(tap->aggregate, sg_ioproc, tap, &tap->proc);
      if (st != noErr || !tap->proc) {
        set_err(err, err_len, [NSString stringWithFormat:@"AudioDeviceCreateIOProcID failed (%d)", (int)st]);
        tap->proc = NULL;
        sg_teardown(tap);
        return NULL;
      }
      st = AudioDeviceStart(tap->aggregate, tap->proc);
      if (st != noErr) {
        set_err(err, err_len, [NSString stringWithFormat:@"AudioDeviceStart failed (%d)", (int)st]);
        sg_teardown(tap);
        return NULL;
      }
      return tap;
    }
  }
  return NULL;
}

double sg_tap_sample_rate(void *handle) { return handle ? ((SGTap *)handle)->sample_rate : 0; }

/// IOProc invocations so far (a tap that stopped being called is dead: device change, coreaudiod restart).
uint64_t sg_tap_callbacks(void *handle) {
  return handle ? atomic_load_explicit(&((SGTap *)handle)->callbacks, memory_order_relaxed) : 0;
}

/// The tap's sample rate as the system reports it now (0 on error); differs from
/// sg_tap_sample_rate() after the output format changed.
double sg_tap_current_rate(void *handle) {
  if (!handle) return 0;
  if (@available(macOS 14.2, *)) {
    AudioStreamBasicDescription fmt = {0};
    UInt32 size = sizeof(fmt);
    AudioObjectPropertyAddress fa = kGlobal(kAudioTapPropertyFormat);
    if (AudioObjectGetPropertyData(((SGTap *)handle)->tap, &fa, 0, NULL, &size, &fmt) != noErr) return 0;
    return fmt.mSampleRate;
  }
  return 0;
}

/// Waits up to `timeout_ms` for new audio and copies everything available (at most `max`
/// frames, mono float) to `out`. `end_epoch_ns` = wall clock at which the last returned frame
/// was delivered by the system; `first_frame` = its running index of out[0] (a jump means the
/// reader fell more than the ring behind). Returns the number of frames (0 on timeout).
/// `stereo` (optional, 2 × max floats): the same frames interleaved L R, for the clip recorder.
int32_t sg_tap_read2(void *handle, float *out, float *stereo, int32_t max, int32_t timeout_ms, uint64_t *end_epoch_ns, uint64_t *first_frame) {
  SGTap *tap = (SGTap *)handle;
  if (!tap || max <= 0) return 0;
  uint64_t w, t, s0, s1;
  for (int attempt = 0; attempt < 2; attempt++) {
    do {
      s0 = atomic_load_explicit(&tap->seq, memory_order_acquire);
      w = atomic_load_explicit(&tap->written, memory_order_acquire);
      t = atomic_load_explicit(&tap->end_epoch_ns, memory_order_acquire);
      s1 = atomic_load_explicit(&tap->seq, memory_order_acquire);
    } while (s0 != s1 || (s0 & 1));
    if (w != tap->read || attempt == 1) break;
    dispatch_semaphore_wait(tap->wake, dispatch_time(DISPATCH_TIME_NOW, (int64_t)timeout_ms * NSEC_PER_MSEC));
  }
  uint64_t avail = w - tap->read;
  if (avail == 0) return 0;
  if (avail > SG_RING_FRAMES / 2) { tap->read = w - SG_RING_FRAMES / 2; avail = SG_RING_FRAMES / 2; }
  uint64_t n = avail > (uint64_t)max ? (uint64_t)max : avail;
  for (uint64_t i = 0; i < n; i++) out[i] = tap->ring[(tap->read + i) & SG_RING_MASK];
  if (stereo) {
    for (uint64_t i = 0; i < n; i++) {
      uint64_t at = (tap->read + i) & SG_RING_MASK;
      stereo[i * 2] = tap->ring_st[at * 2];
      stereo[i * 2 + 1] = tap->ring_st[at * 2 + 1];
    }
  }
  if (first_frame) *first_frame = tap->read;
  tap->read += n;
  if (end_epoch_ns) {
    uint64_t behind_ns = (uint64_t)((double)(w - tap->read) / tap->sample_rate * 1e9);
    *end_epoch_ns = t > behind_ns ? t - behind_ns : t;
  }
  return (int32_t)n;
}

int32_t sg_tap_read(void *handle, float *out, int32_t max, int32_t timeout_ms, uint64_t *end_epoch_ns, uint64_t *first_frame) {
  return sg_tap_read2(handle, out, NULL, max, timeout_ms, end_epoch_ns, first_frame);
}

void sg_tap_stop(void *handle) { sg_teardown((SGTap *)handle); }
