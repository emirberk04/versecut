// Camera move registry. To add a move:
//   1. create ./myMove.ts exporting a `CameraMove` + `CameraMoveMeta` (copy zoomPunch.ts);
//   2. register it below with a stable kebab-case id (= CameraMoveId; never rename);
//   3. camera.test.ts covers the generic contract (pure, rest at 0 / 1, capped) automatically.
import { createRegistry } from '../../registry';
import { arc, arcMeta } from './arc';
import { ascension, ascensionMeta } from './ascension';
import { boom, boomMeta } from './boom';
import { carousel, carouselMeta } from './carousel';
import { crashZoom, crashZoomMeta } from './crashZoom';
import { drift, driftMeta } from './drift';
import { dollyZoom, dollyZoomMeta } from './dollyZoom';
import { dutchIn, dutchInMeta } from './dutchIn';
import { fisheyePush, fisheyePushMeta } from './fisheyePush';
import { handheld, handheldMeta } from './handheld';
import { oner, onerMeta } from './oner';
import { overhead, overheadMeta } from './overhead';
import { pullBack, pullBackMeta } from './pullBack';
import { pushIn, pushInMeta } from './pushIn';
import { rackFocus, rackFocusMeta } from './rackFocus';
import { roll, rollMeta } from './roll';
import { snapZoom, snapZoomMeta } from './snapZoom';
import { splitDiopter, splitDiopterMeta } from './splitDiopter';
import { stepZoom, stepZoomMeta } from './stepZoom';
import type { CameraMove, CameraMoveMeta } from './types';
import { whipPan, whipPanMeta } from './whipPan';
import { wideReveal, wideRevealMeta } from './wideReveal';
import { zoomPunch, zoomPunchMeta } from './zoomPunch';

export * from './types';

const registry = createRegistry<CameraMove, CameraMoveMeta>('camera move');

export const registerCameraMove = registry.register;
export const getCameraMove = registry.get;
export const getCameraMoveMeta = registry.meta;
export const listCameraMoves = registry.list;

registerCameraMove('handheld', handheld, handheldMeta);
registerCameraMove('zoom-punch', zoomPunch, zoomPunchMeta);
registerCameraMove('push-in', pushIn, pushInMeta);
registerCameraMove('pull-back', pullBack, pullBackMeta);
registerCameraMove('crash-zoom', crashZoom, crashZoomMeta);
registerCameraMove('whip-pan', whipPan, whipPanMeta);
registerCameraMove('roll', roll, rollMeta);
// Stage 6: camera language expansion (6 → 13). Every move carries `families` (styleKit).
registerCameraMove('arc', arc, arcMeta);
registerCameraMove('drift', drift, driftMeta);
registerCameraMove('boom', boom, boomMeta);
registerCameraMove('dolly-zoom', dollyZoom, dollyZoomMeta);
registerCameraMove('step-zoom', stepZoom, stepZoomMeta);
registerCameraMove('dutch-in', dutchIn, dutchInMeta);
registerCameraMove('rack-focus', rackFocus, rackFocusMeta);
// Package 11C: 13 → 21 (docs/genisletme-hareket.md §3). `oner` is the always-on path of the
// `oner` camera language; the others are scheduled by cameraCues.ts ("Package 11C" table).
registerCameraMove('snap-zoom', snapZoom, snapZoomMeta);
registerCameraMove('fisheye-push', fisheyePush, fisheyePushMeta);
registerCameraMove('wide-reveal', wideReveal, wideRevealMeta);
registerCameraMove('ascension', ascension, ascensionMeta);
registerCameraMove('carousel', carousel, carouselMeta);
registerCameraMove('split-diopter', splitDiopter, splitDiopterMeta);
registerCameraMove('overhead', overhead, overheadMeta);
registerCameraMove('oner', oner, onerMeta);
