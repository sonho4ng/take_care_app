// Data format shared by the host web editor and the guest app.
// Angles are radians: yaw 0 = panorama center, positive = right; pitch positive = up.

export type ObjectType =
  | 'remote'
  | 'tv'
  | 'ac'
  | 'washer'
  | 'water_heater'
  | 'wifi'
  | 'breaker'
  | 'lockbox'
  | 'kitchen'
  | 'trash'
  | 'parking'
  | 'other';

export interface Faq {
  id: string;
  question: string;
  answer: string;
}

export interface Hotspot {
  id: string;
  name: string;
  type: ObjectType;
  yaw: number;
  pitch: number;
  faqs: Faq[];
}

export interface SceneLink {
  id: string;
  to: string; // scene id
  yaw: number;
  pitch: number;
}

export interface Scene {
  id: string;
  name: string;
  image: string; // URL of an equirectangular 360 image
  startYaw: number;
  startPitch: number;
  links: SceneLink[];
  hotspots: Hotspot[];
}

export interface Route {
  id: string;
  name: string;
  sceneIds: string[]; // ordered steps
}

export interface Property {
  version: 1;
  code: string; // short code guests type or scan
  name: string;
  address: string;
  welcome: string;
  scenes: Scene[]; // first scene is the starting point
  routes: Route[];
}
