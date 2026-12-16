// Desktop wallpaper surface (desktop.rs): a borderless window at the desktop level of the main
// display that the app's ONE webview is moved into while the main window cannot be seen.
//
// There is no second webview and no second renderer: the WKWebView is re-parented (the same
// AppKit move wry's own `reparent` does) between the main window's content view and this
// window, so the engine, its song state and its GPU resources exist once.
//
//   level      kCGDesktopWindowLevel: above the system wallpaper, below the desktop icons
//              (kCGDesktopIconWindowLevel) and every normal window — what Plash-style apps use.
//   behaviour  joins all Spaces, stationary (Mission Control leaves it in place), ignores window
//              cycling, never key / main, ignores the mouse, is not hidden with the app (⌘H).
//   surface    WINDOW     the main window is visible → it shows the picture (wallpaper hidden)
//              WALLPAPER  the main window is closed, minimized or hidden, or it is out of sight (other
//                         Space, covered) AND the desktop in front of the user is mostly free, and
//                         the wallpaper is wanted → the webview lives here. Switching to a Space
//                         another app fills leaves the picture in its window: nobody would see it.
//              NONE       the main window is closed and no wallpaper is wanted → nothing draws
//   fullscreen one window covers the display (below the camera housing on a notched display), or
//              the wallpaper is not on the active Space (a fullscreen app's Space) → the page stops.
//   coverage   while the wallpaper is on screen, once a second: the share of the display that
//              normal windows (layer 0) cover, from CGWindowListCopyWindowInfo — bounds and layer
//              only, which need no Screen Recording permission. The page lowers its frame rate and
//              resolution when it is mostly covered and stops when a window covers the display.
//   lock/sleep CGSessionCopyCurrentDictionary / CGDisplayIsAsleep, same timer.
//
// Everything here runs on the main thread; the exported functions hop to it.
#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
#import <QuartzCore/QuartzCore.h>
#import <ServiceManagement/ServiceManagement.h>

typedef struct {
  int32_t surface;      // 0 window, 1 wallpaper, 2 none
  int32_t shown;        // the wallpaper window is on screen (fading in or in)
  float coverage;       // 0..1
  int32_t fullscreen;   // one window covers the whole display
  int32_t locked;
  int32_t asleep;
  int32_t main_visible;
} SGDesktopState;

typedef void (*SGDesktopCallback)(const SGDesktopState *);

enum { SURFACE_WINDOW = 0, SURFACE_WALLPAPER = 1, SURFACE_NONE = 2 };

/// the main window must be out of sight this long before the picture leaves it (window shuffling)
static const NSTimeInterval kLeaveWindowAfter = 1.2;
/// ... and this long when it is only on another Space or covered: the user is likely to come back, and
/// every move of the webview costs a resize and up to two seconds of frozen picture
static const NSTimeInterval kLeaveCoveredAfter = 3.0;
/// the wallpaper is worth that move only while less than this share of the display is covered
/// (= DESKTOP.lowEnter in renderMode.ts)
static const float kWorthMoving = 0.6f;
static const NSTimeInterval kFade = 0.8;
/// the page needs a moment to draw at the display's size before the window fades in
static const NSTimeInterval kFadeInDelay = 0.35;
static const NSTimeInterval kPoll = 1.0;
#define GRID_W 48
#define GRID_H 30

@interface SGDesktopWindow : NSWindow
@end
@implementation SGDesktopWindow
- (BOOL)canBecomeKeyWindow { return NO; }
- (BOOL)canBecomeMainWindow { return NO; }
@end

static NSWindow *gMain;
static NSView *gWeb;
static NSView *gHome;
static SGDesktopWindow *gWall;
static SGDesktopCallback gCallback;
static NSTimer *gTimer;
static BOOL gWanted, gMainClosed, gPresent;
static int gSurface = SURFACE_WINDOW;
static BOOL gShown;
static CFAbsoluteTime gMainHiddenSince;
static SGDesktopState gLast = { -1, 0, 0, 0, 0, 0, 0 };
static NSUInteger gFadeSeq;
/// the main window has been on screen at least once (before that it is still loading, not "out of sight")
static BOOL gMainSeen;
/// the main window was just reopened: it owns the picture at once, before the window server reports it visible
static CFAbsoluteTime gReopenedUntil;

static void evaluate(void);

static NSScreen *targetScreen(void) {
  // the primary display (the one with the menu bar); other displays: see desktop.rs
  return NSScreen.screens.firstObject;
}

static BOOL mainShows(void) {
  if (gMainClosed || !gMain) return NO;
  if (!gMain.isVisible || gMain.isMiniaturized || NSApp.isHidden) return NO;
  return (gMain.occlusionState & NSWindowOcclusionStateVisible) != 0;
}

static void ensureWall(void) {
  if (gWall) return;
  NSScreen *screen = targetScreen();
  NSRect frame = screen ? screen.frame : NSMakeRect(0, 0, 1280, 800);
  gWall = [[SGDesktopWindow alloc] initWithContentRect:frame
                                             styleMask:NSWindowStyleMaskBorderless
                                               backing:NSBackingStoreBuffered
                                                 defer:NO];
  gWall.releasedWhenClosed = NO;
  gWall.level = CGWindowLevelForKey(kCGDesktopWindowLevelKey);
  gWall.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorStationary
    | NSWindowCollectionBehaviorIgnoresCycle | NSWindowCollectionBehaviorFullScreenNone;
  gWall.ignoresMouseEvents = YES;
  gWall.hasShadow = NO;
  gWall.opaque = YES;
  gWall.backgroundColor = NSColor.blackColor;
  gWall.hidesOnDeactivate = NO;
  gWall.canHide = NO;
  gWall.excludedFromWindowsMenu = YES;
  gWall.animationBehavior = NSWindowAnimationBehaviorNone;
  gWall.movable = NO;
  gWall.alphaValue = 0;
  gWall.title = @"";
}

static void moveWeb(NSView *host) {
  if (!gWeb || !host || gWeb.superview == host) return;
  [gWeb removeFromSuperview];
  gWeb.frame = host.bounds;
  gWeb.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  [host addSubview:gWeb];
}

static void fitWall(void) {
  NSScreen *screen = targetScreen();
  if (gWall && screen && !NSEqualRects(gWall.frame, screen.frame)) [gWall setFrame:screen.frame display:YES];
}

/// Share of the wallpaper's display covered by normal windows; *full = one window covers it all.
static float measureCoverage(BOOL *full) {
  *full = NO;
  NSScreen *screen = targetScreen();
  if (!screen) return 0;
  CGDirectDisplayID display = [screen.deviceDescription[@"NSScreenNumber"] unsignedIntValue];
  CGRect bounds = CGDisplayBounds(display);
  if (bounds.size.width < 1 || bounds.size.height < 1) return 0;
  CGFloat safeTop = 0;
  if (@available(macOS 12.0, *)) safeTop = screen.safeAreaInsets.top;
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID);
  if (!list) return 0;
  static uint8_t grid[GRID_W * GRID_H];
  memset(grid, 0, sizeof grid);
  for (NSDictionary *w in (__bridge NSArray *)list) {
    if ([w[(id)kCGWindowLayer] intValue] != 0) continue;
    if ([w[(id)kCGWindowAlpha] doubleValue] < 0.05) continue;
    CGRect r;
    if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)w[(id)kCGWindowBounds], &r)) continue;
    if (r.size.width < 40 || r.size.height < 40) continue;
    r = CGRectIntersection(r, bounds);
    if (CGRectIsNull(r) || CGRectIsEmpty(r)) continue;
    // (a display with a camera housing: a fullscreen window starts below it)
    if (r.size.width >= bounds.size.width - 1 && r.size.height >= bounds.size.height - safeTop - 1) *full = YES;
    // cell centres inside the window
    double cw = bounds.size.width / GRID_W, ch = bounds.size.height / GRID_H;
    int x0 = (int)ceil((r.origin.x - bounds.origin.x) / cw - 0.5), x1 = (int)floor((CGRectGetMaxX(r) - bounds.origin.x) / cw - 0.5);
    int y0 = (int)ceil((r.origin.y - bounds.origin.y) / ch - 0.5), y1 = (int)floor((CGRectGetMaxY(r) - bounds.origin.y) / ch - 0.5);
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > GRID_W - 1) x1 = GRID_W - 1;
    if (y1 > GRID_H - 1) y1 = GRID_H - 1;
    for (int y = y0; y <= y1; y++) memset(grid + y * GRID_W + x0, 1, x1 >= x0 ? (size_t)(x1 - x0 + 1) : 0);
  }
  CFRelease(list);
  int n = 0;
  for (int i = 0; i < GRID_W * GRID_H; i++) n += grid[i];
  return (float)n / (GRID_W * GRID_H);
}

static BOOL screenLocked(void) {
  CFDictionaryRef d = CGSessionCopyCurrentDictionary();
  if (!d) return NO;
  id v = ((__bridge NSDictionary *)d)[@"CGSSessionScreenIsLocked"];
  BOOL locked = [v respondsToSelector:@selector(boolValue)] && [v boolValue];
  CFRelease(d);
  return locked;
}

static void setShown(BOOL show) {
  if (show == gShown) return;
  gShown = show;
  NSUInteger seq = ++gFadeSeq;
  if (show) {
    ensureWall();
    fitWall();
    if (!gWall.isVisible) {
      gWall.alphaValue = 0;
      // in front of nothing: its level is under every window; never activates the app
      [gWall orderFrontRegardless];
    }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kFadeInDelay * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
      if (seq != gFadeSeq) return;
      [NSAnimationContext runAnimationGroup:^(NSAnimationContext *ctx) {
        ctx.duration = kFade;
        gWall.animator.alphaValue = 1;
      } completionHandler:nil];
    });
  } else if (gWall) {
    [NSAnimationContext runAnimationGroup:^(NSAnimationContext *ctx) {
      ctx.duration = kFade;
      gWall.animator.alphaValue = 0;
    } completionHandler:^{
      if (seq == gFadeSeq && !gShown) [gWall orderOut:nil];
    }];
  }
}

static void setSurface(int surface) {
  if (surface == gSurface) return;
  gSurface = surface;
  if (surface == SURFACE_WALLPAPER) {
    ensureWall();
    fitWall();
    moveWeb(gWall.contentView);
  } else {
    // back home at once: the main window is in sight (or nothing is to be drawn)
    gFadeSeq++;
    gShown = NO;
    moveWeb(gHome);
    if (gWall) {
      gWall.alphaValue = 0;
      [gWall orderOut:nil];
    }
    if (surface == SURFACE_WINDOW && gMain && gWeb) [gMain makeFirstResponder:gWeb];
  }
}

static void report(float coverage, BOOL full, BOOL locked, BOOL asleep, BOOL visible) {
  SGDesktopState s = { gSurface, gShown, coverage, full, locked, asleep, visible };
  // coverage in steps of 2 %: window dragging does not flood the page
  BOOL same = s.surface == gLast.surface && s.shown == gLast.shown && s.fullscreen == gLast.fullscreen && s.locked == gLast.locked
    && s.asleep == gLast.asleep && s.main_visible == gLast.main_visible && (int)(s.coverage * 50 + 0.5) == (int)(gLast.coverage * 50 + 0.5);
  if (same) return;
  gLast = s;
  if (gCallback) gCallback(&s);
}

static void setTimer(BOOL on) {
  if (on == (gTimer != nil)) return;
  if (on) {
    gTimer = [NSTimer timerWithTimeInterval:kPoll repeats:YES block:^(__unused NSTimer *t) { evaluate(); }];
    gTimer.tolerance = 0.2;
    [NSRunLoop.mainRunLoop addTimer:gTimer forMode:NSRunLoopCommonModes];
  } else {
    [gTimer invalidate];
    gTimer = nil;
  }
}

/// The main window is out of sight for `gone` seconds. May the picture move to the desktop now?
/// `put_away`: the user minimized or hid it (else it is on another Space or covered).
static BOOL mayLeaveWindow(BOOL put_away, NSTimeInterval gone, float coverage, BOOL full) {
  if (put_away) return gone >= kLeaveWindowAfter;
  return gone >= kLeaveCoveredAfter && !full && coverage < kWorthMoving;
}

static void evaluate(void) {
  if (!gMain || !gWeb) return;
  BOOL visible = mainShows();
  CFAbsoluteTime now = CFAbsoluteTimeGetCurrent();
  if (visible) gMainHiddenSince = 0;
  else if (gMainHiddenSince == 0) gMainHiddenSince = now;

  if (visible || gMainClosed) gMainSeen = YES;
  int want = visible ? SURFACE_WINDOW : gWanted ? SURFACE_WALLPAPER : gMainClosed ? SURFACE_NONE : SURFACE_WINDOW;
  if (!gMainClosed && (!gMainSeen || now < gReopenedUntil)) want = SURFACE_WINDOW;
  BOOL waiting = NO;
  if (want == SURFACE_WALLPAPER && gSurface == SURFACE_WINDOW && !gMainClosed) {
    // out of sight, not closed: the picture stays in its window until the desktop is worth it
    // (the poll timer looks again: the windows on this Space may go away later)
    BOOL putAway = gMain.isMiniaturized || NSApp.isHidden || !gMain.isVisible;
    NSTimeInterval gone = now - gMainHiddenSince;
    BOOL covered = NO;
    float share = !putAway && gone >= kLeaveCoveredAfter ? measureCoverage(&covered) : 0;
    if (!mayLeaveWindow(putAway, gone, share, covered)) {
      want = SURFACE_WINDOW;
      waiting = YES;
      if (gone < kLeaveWindowAfter) {
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)((kLeaveWindowAfter - gone + 0.05) * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{ evaluate(); });
      }
    }
  }
  setSurface(want);

  BOOL locked = NO, asleep = NO, full = NO;
  float coverage = 0;
  if (gSurface == SURFACE_WALLPAPER) {
    locked = screenLocked();
    NSScreen *screen = targetScreen();
    asleep = screen ? CGDisplayIsAsleep([screen.deviceDescription[@"NSScreenNumber"] unsignedIntValue]) : NO;
    setShown(gPresent && !locked && !asleep);
    if (gShown) {
      coverage = measureCoverage(&full);
      // a fullscreen app has its own Space, which this window does not join (FullScreenNone)
      if (gWall.isVisible && !gWall.isOnActiveSpace) full = YES;
    }
  }
  // polling only while the wallpaper surface exists (coverage, lock, sleep) or waits for its turn; otherwise events drive this
  setTimer(gSurface == SURFACE_WALLPAPER || waiting);
  report(coverage, full, locked, asleep, visible);
  if (getenv("SARKI_DESKTOP_DEBUG")) {
    NSLog(@"desktop: surface %d shown %d wallVisible %d occl %lu alpha %.2f level %ld appHidden %d policy %ld active %d web.window %@ frame %@",
          gSurface, gShown, gWall.isVisible, (unsigned long)gWall.occlusionState, gWall.alphaValue, (long)gWall.level, NSApp.isHidden,
          (long)NSApp.activationPolicy, NSApp.isActive, gWeb.window == gWall ? @"wall" : gWeb.window == gMain ? @"main" : @"?", NSStringFromRect(gWall.frame));
  }
}

/// Notifications arrive in bursts (a Space switch sends hundreds): one evaluation per 60 ms.
static BOOL gPending;
static void evaluateSoon(void) {
  if (gPending) return;
  gPending = YES;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.06 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
    gPending = NO;
    evaluate();
  });
}

static void onMain(dispatch_block_t block) {
  if (NSThread.isMainThread) block();
  else dispatch_async(dispatch_get_main_queue(), block);
}

/// `ns_window`: the main NSWindow; `webview`: its WKWebView. Call once, on the main thread.
void sg_desktop_init(void *ns_window, void *webview, SGDesktopCallback callback) {
  gMain = (__bridge NSWindow *)ns_window;
  gWeb = (__bridge NSView *)webview;
  gHome = gWeb.superview;
  gCallback = callback;
  NSNotificationCenter *nc = NSNotificationCenter.defaultCenter;
  void (^again)(NSNotification *) = ^(__unused NSNotification *n) { evaluateSoon(); };
  for (NSNotificationName name in @[NSWindowDidChangeOcclusionStateNotification, NSWindowDidMiniaturizeNotification, NSWindowDidDeminiaturizeNotification]) {
    [nc addObserverForName:name object:gMain queue:NSOperationQueue.mainQueue usingBlock:again];
  }
  for (NSNotificationName name in @[NSApplicationDidHideNotification, NSApplicationDidUnhideNotification]) {
    [nc addObserverForName:name object:nil queue:NSOperationQueue.mainQueue usingBlock:again];
  }
  [nc addObserverForName:NSApplicationDidChangeScreenParametersNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(__unused NSNotification *n) {
    fitWall();
    evaluateSoon();
  }];
  NSNotificationCenter *ws = NSWorkspace.sharedWorkspace.notificationCenter;
  for (NSNotificationName name in @[NSWorkspaceActiveSpaceDidChangeNotification, NSWorkspaceScreensDidSleepNotification, NSWorkspaceScreensDidWakeNotification]) {
    [ws addObserverForName:name object:nil queue:NSOperationQueue.mainQueue usingBlock:again];
  }
  for (NSString *name in @[@"com.apple.screenIsLocked", @"com.apple.screenIsUnlocked"]) {
    [NSDistributedNotificationCenter.defaultCenter addObserverForName:name object:nil queue:NSOperationQueue.mainQueue usingBlock:again];
  }
  evaluate();
}

/// `wanted`: the wallpaper may run; `main_closed`: the main window was closed to the menu bar;
/// `present`: the page has something to show (a song is playing). Any thread.
void sg_desktop_configure(int32_t wanted, int32_t main_closed, int32_t present) {
  onMain(^{
    BOOL closedNow = main_closed != 0;
    // a window closed on purpose leaves at once, no out-of-sight wait
    if (closedNow && !gMainClosed) gMainHiddenSince = CFAbsoluteTimeGetCurrent() - kLeaveWindowAfter;
    if (!closedNow && gMainClosed) {
      gReopenedUntil = CFAbsoluteTimeGetCurrent() + 1.5;
      gMainHiddenSince = 0;
      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(1.6 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{ evaluate(); });
    }
    gWanted = wanted != 0;
    gMainClosed = closedNow;
    gPresent = present != 0;
    evaluate();
  });
}

/// Put the webview back and drop the wallpaper window (app exit).
void sg_desktop_shutdown(void) {
  onMain(^{
    gWanted = NO;
    setTimer(NO);
    if (gSurface == SURFACE_WALLPAPER) setSurface(SURFACE_WINDOW);
    [gWall close];
    gWall = nil;
  });
}

/// The user's first preferred language is Turkish (labels of the menu-bar item before the page
/// has sent its own).
int32_t sg_system_lang_tr(void) {
  return [NSLocale.preferredLanguages.firstObject.lowercaseString hasPrefix:@"tr"] ? 1 : 0;
}

// Start at login (macOS 13+ SMAppService: the app itself is the login item; System Settings ›
// General › Login Items shows it and can switch it off). 1 on, 0 off, 2 waits for the user's
// approval in System Settings, -1 not supported. Called on any thread; SMAppService is thread-safe.
int32_t sg_login_item_get(void) {
  if (@available(macOS 13.0, *)) {
    SMAppServiceStatus st = SMAppService.mainAppService.status;
    if (st == SMAppServiceStatusEnabled) return 1;
    if (st == SMAppServiceStatusRequiresApproval) return 2;
    return 0;
  }
  return -1;
}

int32_t sg_login_item_set(int32_t on) {
  if (@available(macOS 13.0, *)) {
    NSError *err = nil;
    SMAppService *svc = SMAppService.mainAppService;
    BOOL ok = on ? [svc registerAndReturnError:&err] : [svc unregisterAndReturnError:&err];
    if (!ok) NSLog(@"login item %s failed: %@", on ? "register" : "unregister", err);
    return sg_login_item_get();
  }
  return -1;
}
