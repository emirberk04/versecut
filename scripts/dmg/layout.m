// Writes the Finder layout (.DS_Store) of the installer image, without opening Finder:
// window size, background picture, icon size and positions.
//   layout <mounted volume>     (expects .background/background.tiff, Versecut.app, Applications)
//
// .DS_Store = a "buddy" block file holding one B-tree of records (name, code, type, data),
// sorted by name then code. Everything fits in a single leaf node here.
#import <Foundation/Foundation.h>
#import <dlfcn.h>

static const int W = 660, H = 440, TITLE_BAR = 32, ICON = 128;

static void u32(NSMutableData *d, uint32_t v) { v = CFSwapInt32HostToBig(v); [d appendBytes:&v length:4]; }

static void record(NSMutableData *d, NSString *name, const char *code, const char *type, NSData *value) {
  u32(d, (uint32_t)name.length);
  [d appendData:[name dataUsingEncoding:NSUTF16BigEndianStringEncoding]];
  [d appendBytes:code length:4];
  [d appendBytes:type length:4];
  if (!strcmp(type, "blob")) u32(d, (uint32_t)value.length);
  [d appendData:value];
}

static NSData *plist(NSDictionary *p) {
  return [NSPropertyListSerialization dataWithPropertyList:p format:NSPropertyListBinaryFormat_v1_0 options:0 error:nil];
}

static NSData *position(uint32_t x, uint32_t y) {
  NSMutableData *d = [NSMutableData data];
  u32(d, x); u32(d, y); u32(d, 0xffffffff); u32(d, 0xffff0000);
  return d;
}

/// Finder stores the background as a classic alias record; the calls are gone from the SDK, not from the system.
static NSData *aliasTo(NSString *path) {
  typedef int32_t (*NewAlias)(const char *from, const char *target, uint32_t options, void ***alias, Boolean *isDir);
  typedef long (*AliasSize)(void **alias);
  NewAlias make = (NewAlias)dlsym(RTLD_DEFAULT, "FSNewAliasFromPath");
  AliasSize size = (AliasSize)dlsym(RTLD_DEFAULT, "GetAliasSize");
  void **alias = NULL;
  if (!make || !size || make(NULL, path.fileSystemRepresentation, 0, &alias, NULL) != 0 || !alias) return nil;
  return [NSData dataWithBytes:*alias length:(NSUInteger)size(alias)];
}

int main(int argc, char **argv) {
  @autoreleasepool {
    if (argc != 2) { fprintf(stderr, "usage: layout <volume>\n"); return 2; }
    dlopen("/System/Library/Frameworks/CoreServices.framework/CoreServices", RTLD_NOW);
    NSString *vol = @(argv[1]), *picture = [vol stringByAppendingPathComponent:@".background/background.tiff"];
    NSError *err = nil;
    NSData *bookmark = [[NSURL fileURLWithPath:picture] bookmarkDataWithOptions:0 includingResourceValuesForKeys:nil relativeToURL:nil error:&err];
    NSData *alias = aliasTo(picture);
    if (!bookmark || !alias) { fprintf(stderr, "no alias for %s: %s\n", picture.UTF8String, err.description.UTF8String); return 1; }

    NSData *window = plist(@{
      @"WindowBounds": [NSString stringWithFormat:@"{{240, 260}, {%d, %d}}", W, H + TITLE_BAR],
      @"ShowSidebar": @NO, @"ContainerShowSidebar": @NO, @"ShowToolbar": @NO, @"ShowStatusBar": @NO,
      @"ShowPathbar": @NO, @"ShowTabView": @NO, @"PreviewPaneVisibility": @NO, @"SidebarWidth": @0,
    });
    NSData *view = plist(@{
      @"viewOptionsVersion": @1, @"arrangeBy": @"none", @"iconSize": @(ICON), @"textSize": @13.0, @"labelOnBottom": @YES,
      @"gridSpacing": @100.0, @"gridOffsetX": @0.0, @"gridOffsetY": @0.0, @"showIconPreview": @NO, @"showItemInfo": @NO,
      @"scrollPositionX": @0.0, @"scrollPositionY": @0.0,
      @"backgroundType": @2, @"backgroundImageAlias": alias,
      @"backgroundColorRed": @0.95, @"backgroundColorGreen": @0.35, @"backgroundColorBlue": @0.15,
    });
    uint32_t one = CFSwapInt32HostToBig(1);

    NSMutableData *node = [NSMutableData data];
    u32(node, 0); u32(node, 7);
    record(node, @".", "bwsp", "blob", window);
    record(node, @".", "icvp", "blob", view);
    record(node, @".", "pBBk", "blob", bookmark);
    record(node, @".", "vSrn", "long", [NSData dataWithBytes:&one length:4]);
    record(node, @".background", "Iloc", "blob", position(W + 400, 120)); // off the window when hidden files are shown
    record(node, @"Applications", "Iloc", "blob", position(480, 278));
    record(node, @"Versecut.app", "Iloc", "blob", position(180, 278));
    if (node.length > 4096) { fprintf(stderr, "layout too big (%lu bytes)\n", node.length); return 1; }

    // blocks (offsets count from byte 4): header 0x0/32 · tree info 0x20/32 · root 0x800/2048 · node 0x1000/4096
    const uint32_t ROOT = 0x800, INFO = 0x20, NODE = 0x1000;
    NSMutableData *root = [NSMutableData data];
    u32(root, 3); u32(root, 0);
    u32(root, ROOT | 11); u32(root, INFO | 5); u32(root, NODE | 12);
    for (int i = 3; i < 256; i++) u32(root, 0);
    u32(root, 1);
    [root appendBytes:"\x04" "DSDB" length:5];
    u32(root, 1);
    for (int w = 0; w < 32; w++) { // the free list of every power of two
      BOOL isFree = (w >= 6 && w <= 10) || (w >= 13 && w <= 30);
      u32(root, isFree ? 1 : 0);
      if (isFree) u32(root, 1u << w);
    }
    NSMutableData *info = [NSMutableData data];
    u32(info, 2); u32(info, 0); u32(info, 7); u32(info, 1); u32(info, 0x1000);
    NSMutableData *head = [NSMutableData data];
    u32(head, 1);
    [head appendBytes:"Bud1" length:4];
    u32(head, ROOT); u32(head, 2048); u32(head, ROOT);

    NSMutableData *file = [NSMutableData dataWithLength:4 + NODE + 4096];
    [file replaceBytesInRange:NSMakeRange(0, head.length) withBytes:head.bytes];
    [file replaceBytesInRange:NSMakeRange(4 + INFO, info.length) withBytes:info.bytes];
    [file replaceBytesInRange:NSMakeRange(4 + ROOT, root.length) withBytes:root.bytes];
    [file replaceBytesInRange:NSMakeRange(4 + NODE, node.length) withBytes:node.bytes];
    if (![file writeToFile:[vol stringByAppendingPathComponent:@".DS_Store"] options:0 error:&err]) {
      fprintf(stderr, "%s\n", err.description.UTF8String);
      return 1;
    }
    printf("layout written: alias %lu, bookmark %lu, node %lu bytes\n", alias.length, bookmark.length, node.length);
  }
  return 0;
}
