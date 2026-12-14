// Focus move registry (Stage 3b). Ids are CameraMoveIds; a cue whose id is registered here is
// resolved by the CameraLayer through cue.focus (it is skipped by the additive composer).
import { createRegistry } from '../../registry';
import {
  flyTo, flyToMeta, holdOrbit, holdOrbitMeta, holdPush, holdPushMeta, letterSnap, letterSnapMeta,
  reveal, revealMeta, track, trackMeta,
} from './moves';
import type { FocusMove, FocusMoveMeta } from './types';

export * from './types';

const registry = createRegistry<FocusMove, FocusMoveMeta>('focus move');

export const registerFocusMove = registry.register;
export const getFocusMove = registry.get;
export const getFocusMoveMeta = registry.meta;
export const listFocusMoves = registry.list;
export const isFocusMove = (id: string) => registry.has(id);

registerFocusMove('track', track, trackMeta);
registerFocusMove('fly-to', flyTo, flyToMeta);
registerFocusMove('reveal', reveal, revealMeta);
registerFocusMove('hold-push', holdPush, holdPushMeta);
registerFocusMove('hold-orbit', holdOrbit, holdOrbitMeta);
registerFocusMove('letter-snap', letterSnap, letterSnapMeta);
